import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, schedule, validate } from '../src/engine.mjs';

function job(name, seconds, floor = 1, cost = 1, needs = []) {
  return { name, seconds, floor, cost, needs };
}

test('GNSS run #52159697007: reducing backend time alone cannot meet a 60s target', () => {
  // Baseline times are measured. The floors and costs are planning assumptions.
  const jobs = [job('backend', 24, 12, 1), job('frontend', 98, 55, 4)];
  const baseline = schedule(jobs);
  assert.equal(baseline.elapsed, 98);
  assert.equal(baseline.runner, 122);
  assert.deepEqual(baseline.critical, [false, true]);
  assert.equal(schedule(jobs, [12, 98]).elapsed, 98);

  const plan = solve(jobs, 60);
  assert.equal(plan.feasible, true);
  assert.equal(plan.fastest, 55);
  assert.equal(plan.cost, 4);
  assert.deepEqual(plan.durations, [24, 55]);
  assert.deepEqual(plan.required, [1]);
});

test('schedule handles unordered jobs and every tied critical path through a join', () => {
  const jobs = [
    job('ship', 2, 1, 1, ['linux', 'mac', 'docs']),
    job('linux', 6, 2, 1, ['build']),
    job('mac', 6, 3, 1, ['build']),
    job('docs', 8),
    job('build', 4),
  ];
  const initial = schedule(jobs);
  assert.deepEqual(initial.starts, [10, 4, 4, 0, 0]);
  assert.deepEqual(initial.ends, [12, 10, 10, 8, 4]);
  assert.deepEqual(initial.critical, [true, true, true, false, true]);
  assert.equal(initial.runner, 26);
  assert.equal(initial.elapsed, 12);

  const revised = schedule(jobs, [2, 2, 3, 8, 4]);
  assert.equal(revised.elapsed, 10);
  assert.equal(revised.runner, 19);
  assert.deepEqual(revised.critical, [true, false, false, true, false]);
});

test('equal-cost alternatives favor the faster plan and neither job is mandatory', () => {
  const jobs = [job('build', 10, 6, 3), job('test', 9, 2, 3, ['build'])];
  const plan = solve(jobs, 15);
  assert.deepEqual(plan.durations, [10, 2]);
  assert.equal(plan.cost, 3);
  assert.equal(plan.fastest, 8);
  assert.deepEqual(plan.required, []);
});

test('a cheaper target match outranks a faster plan and solving always starts from baseline', () => {
  const jobs = [job('a', 10, 6, 2), job('b', 9, 2, 3, ['a'])];
  const original = structuredClone(jobs);
  assert.deepEqual(solve(jobs, 8).required, [0, 1]);
  const exact = solve(jobs, 15);
  assert.equal(exact.cost, 2);
  assert.deepEqual(exact.durations, [6, 9]);
  const unchanged = solve(jobs, 19);
  assert.equal(unchanged.cost, 0);
  assert.deepEqual(unchanged.durations, [10, 9]);
  assert.deepEqual(unchanged.required, []);
  assert.deepEqual(jobs, original);
});

test('infeasible targets report all floors without claiming a usable plan', () => {
  const jobs = [job('fixed', 7, 7), job('parallel', 10, 3)];
  const plan = solve(jobs, 6);
  assert.equal(plan.feasible, false);
  assert.equal(plan.fastest, 7);
  assert.equal(plan.cost, null);
  assert.deepEqual(plan.durations, [7, 3]);
  assert.deepEqual(plan.required, []);
});

test('validate rejects invalid durations, costs, names and dependencies', () => {
  const valid = job('build', 8, 3, 2);
  for (const patch of [
    { seconds: 0 }, { seconds: 1.5 }, { seconds: '8' },
    { floor: 0 }, { floor: 9 }, { floor: 2.5 },
    { cost: 0 }, { cost: 1.5 }, { cost: '1' },
    { name: '' }, { name: 42 }, { needs: 'build' },
    { needs: ['missing'] }, { needs: ['build'] },
  ]) {
    assert.throws(() => validate([{ ...valid, ...patch }]), JSON.stringify(patch));
  }
  assert.throws(() => validate([]));
  assert.throws(() => validate([valid, { ...valid }]));
  assert.throws(() => validate([valid, job('deploy', 4, 1, 1, ['build', 'build'])]));
  assert.throws(() => validate([
    valid, job('a', 5, 1, 1, ['b']), job('b', 3, 1, 1, ['c']), job('c', 1, 1, 1, ['a']),
  ]));
  const limit = Array.from({ length: 16 }, (_, i) => job(`job-${i}`, 1));
  assert.doesNotThrow(() => validate(limit));
  assert.throws(() => validate([...limit, valid]));
});

test('invalid scenario overrides and targets do not reach the optimizer', () => {
  const jobs = [job('build', 10, 4)];
  for (const overrides of [[], [10, 2], [0], [11], [2.5], [NaN]]) {
    assert.throws(() => schedule(jobs, overrides));
  }
  for (const target of [0, -1, 1.5, '8', Infinity]) {
    assert.throws(() => solve(jobs, target));
  }
});

// Independent oracle: enumerate dependency paths and every subset of upgrades.
// Intersect all feasible subsets to find mandatory jobs, even if they cost more.
function oracle(jobs, target) {
  const paths = [];
  function walk(i, suffix) {
    const path = [i, ...suffix];
    if (!jobs[i].needs.length) paths.push(path);
    for (const name of jobs[i].needs) walk(jobs.findIndex(j => j.name === name), path);
  }
  jobs.forEach((_, i) => walk(i, []));
  const candidates = [];
  function enumerate(durations, cost) {
    const next = jobs[durations.length];
    if (next) {
      enumerate([...durations, next.seconds], cost);
      if (next.floor !== next.seconds) enumerate([...durations, next.floor], cost + next.cost);
      return;
    }
    const elapsed = Math.max(...paths.map(path => path.reduce((sum, i) => sum + durations[i], 0)));
    candidates.push({ durations, cost, elapsed });
  }
  enumerate([], 0);
  const feasible = candidates.filter(c => c.elapsed <= target);
  feasible.sort((a, b) => a.cost - b.cost || a.elapsed - b.elapsed);
  const best = feasible[0];
  const required = best ? jobs.flatMap((j, i) =>
    feasible.every(c => c.durations[i] < j.seconds) ? [i] : []) : [];
  const winners = feasible.filter(c => c.cost === best.cost && c.elapsed === best.elapsed);
  return { fastest: Math.min(...candidates.map(c => c.elapsed)), best, required, winners };
}

test('solver agrees with exhaustive path and subset enumeration across small DAGs', () => {
  let seed = 412;
  function pick(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  for (let trial = 0; trial < 20; trial++) {
    const jobs = [];
    for (let i = 0; i < 2 + trial % 5; i++) {
      const seconds = 1 + pick(8);
      const needs = jobs.filter(() => pick(3) === 0).map(j => j.name);
      jobs.push(job(`step-${i}`, seconds, 1 + pick(seconds), 1 + pick(5), needs));
    }
    if (trial % 2) jobs.reverse();
    const max = jobs.reduce((total, j) => total + j.seconds, 0);
    for (let target = 1; target <= max; target++) {
      const context = JSON.stringify({ jobs, target });
      const expected = oracle(jobs, target);
      const actual = solve(jobs, target);
      assert.equal(actual.fastest, expected.fastest, context);
      assert.equal(actual.feasible, Boolean(expected.best), context);
      assert.equal(actual.cost, expected.best?.cost ?? null, context);
      assert.deepEqual([...actual.required].sort((a, b) => a - b), expected.required, context);
      assert.equal(actual.durations.length, jobs.length, context);
      if (expected.best) {
        assert.ok(expected.winners.some(c => c.durations.every((v, i) => v === actual.durations[i])), context);
      } else {
        assert.deepEqual(actual.durations, jobs.map(j => j.floor), context);
      }
    }
  }
});
