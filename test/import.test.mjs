import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProject, projectLabels} from '../src/import.mjs';

const parse = data => parseProject(JSON.stringify(data));
const build = {name:'Build', seconds:15, floor:8, cost:1, needs:[]};
const check = {name:'Check', seconds:8, floor:5, cost:2, needs:['Build']};
const project = {name:'Release', target:16, jobs:[build, check]};
const gh = {
  name:'Build', status:'completed', conclusion:'success',
  startedAt:'2026-06-01T11:00:00Z', completedAt:'2026-06-01T11:00:15Z',
  databaseId:123, steps:[{name:'Install'}], url:'https://example.com/'
};

test('gh preserves job order and wall time without guessing edges or retaining metadata', () => {
  const earlier = {...gh, name:'Lint', startedAt:'2026-06-01T12:59:30+02:00',
    completedAt:'2026-06-01T12:59:38+02:00'};
  const result = parse({jobs:[gh, earlier], databaseId:123});
  assert.deepEqual(result, {
    name:'GitHub Actions run', target:12, observed:45, unmapped:true, durations:[15, 8],
    jobs:[build, {name:'Lint', seconds:8, floor:4, cost:1, needs:[]}]
  });
  assert.deepEqual(parse(result), result);
});

test('a subsecond gh job has a usable minimum and target', () => {
  const result = parse({jobs:[{...gh, completedAt:'2026-06-01T11:00:00.300Z'}]});
  assert.deepEqual(result.durations, [1]);
  assert.equal(result.jobs[0].floor, 1);
  assert.equal(result.target, 1);
  assert.equal(result.observed, 1);
});

test('a single failed, skipped or incomplete job rejects the entire run', () => {
  for (const conclusion of ['failure', 'skipped', 'cancelled', null, undefined])
    assert.throws(() => parse({jobs:[gh, {...gh, name:'Lint', conclusion}]}), /Lint.*success/);
  assert.throws(() => parse({jobs:[{...gh, status:'in_progress'}]}), /success/);
});

test('gh timestamps must be real dates with zones and chronological order', () => {
  for (const completedAt of [null, 123, 'yesterday', '2026-06-01T12:00:00', '2026-06-01T10:00:00Z'])
    assert.throws(() => parse({jobs:[{...gh, completedAt}]}), /timestamp/);
  assert.throws(() => parse({jobs:[{...gh, startedAt:'2026-02-30T00:00:00Z',
    completedAt:'2026-03-02T00:01:00Z'}]}), /timestamp/);
});

test('native projects default optional fields and preserve saved scenarios', () => {
  assert.deepEqual(parse({...project, extra:1, jobs:[{...build, steps:[]}, check]}),
    {...project, durations:[15, 8], observed:null, unmapped:false});
  const saved = {...project, durations:[5, 8], observed:38, unmapped:true};
  assert.deepEqual(parse(saved), saved);
});

test('reject invalid document shapes, scalar types and durations', () => {
  assert.throws(() => parseProject('{'), /JSON/);
  for (const data of [null, [], {}, {jobs:[]}, {jobs:[null]}, {jobs:[gh, build]}])
    assert.throws(() => parse(data));
  for (const override of [{name:2}, {name:' '}, {target:0}, {target:1.2}, {target:'3'},
    {observed:false}, {observed:0}, {unmapped:'false'}])
    assert.throws(() => parse({...project, ...override}));
  for (const durations of [null, '33', [5], [3, 9], [0, 8], [5.1, 6], ['5', 8]])
    assert.throws(() => parse({...project, durations}), /array|simulated/);
});

test('both formats enforce engine bounds and graph invariants', () => {
  assert.throws(() => parse({jobs:[gh, gh]}), /Duplicate/);
  assert.throws(() => parse({jobs:Array(17).fill(gh)}), /16/);
  assert.throws(() => parse({...project, jobs:[check]}), /Unknown/);
  assert.throws(() => parse({...project, jobs:[{...build, needs:['Check']}, check]}), /cycle/);
  for (const override of [{seconds:'15'}, {seconds:604801}, {floor:16}, {cost:1000}, {needs:null}])
    assert.throws(() => parse({...project, jobs:[{...build, ...override}]}));
});

test('repeat gh imports get distinct selector labels and keep their exported names', () => {
  const runs = [parse({jobs:[gh]}), parse({jobs:[gh]})];
  assert.deepEqual(projectLabels(runs), ['GitHub Actions run', 'GitHub Actions run (2)']);
  assert.deepEqual(runs.map(run => run.name), ['GitHub Actions run', 'GitHub Actions run']);
});

test('selector labels skip existing suffixes and stay stable as projects are added', () => {
  const projects = ['Release', 'Release (2)', ' Release ', 'Release'].map(name => parse({...project, name}));
  const labels = ['Release', 'Release (2)', 'Release (3)', 'Release (4)'];
  assert.deepEqual(projectLabels(projects), labels);
  projects.push(parse({...project, name:'Release (3)'}));
  assert.deepEqual(projectLabels(projects), [...labels, 'Release (3) (2)']);
});

test('rejects sub-millisecond data instead of silently rounding it down', () => {
  const run = completedAt => parse({jobs:[{...gh, completedAt}]});
  assert.throws(() => run('2026-06-01T11:00:02.0001Z'), /timestamp/);
  assert.deepEqual(run('2026-06-01T11:00:02.001000Z').durations, [3]);
});
