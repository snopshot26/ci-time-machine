import {validate, schedule} from './engine.mjs';

export function parseProject(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error('Paste a saved project or JSON from gh run view ID --json jobs.');
  }
  if (!Array.isArray(data?.jobs) || !data.jobs.length || data.jobs.length > 16)
    throw Error('Import a JSON object containing 1–16 jobs.');
  if (data.jobs.some(j => !j || typeof j !== 'object' || Array.isArray(j)))
    throw Error('Each job must be a JSON object.');

  // A gh export contains timestamps but no needs graph. Never infer dependencies
  // from start order, since a busy runner could have caused the same delay.
  if (data.jobs.some(j => 'startedAt' in j || 'completedAt' in j || 'conclusion' in j)) {
    let first = Infinity, last = -Infinity;
    const jobs = data.jobs.map((j, i) => {
      const label = typeof j.name === 'string' ? j.name : 'Job ' + (i + 1);
      if (j.conclusion !== 'success' || ('status' in j && j.status !== 'completed'))
        throw Error(label + ' did not finish successfully. Import a run without failed, skipped or unfinished jobs.');
      const start = timestamp(j.startedAt), end = timestamp(j.completedAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
        throw Error(label + ' needs valid startedAt and completedAt timestamps in chronological order.');
      first = Math.min(first, start);
      last = Math.max(last, end);
      const seconds = Math.max(1, Math.ceil((end - start) / 1000));
      return {name:j.name, seconds, floor:Math.ceil(seconds / 2), cost:1, needs:[]};
    });
    const target = Math.max(1, Math.floor(schedule(jobs).elapsed * 0.8));
    const observed = Math.max(1, Math.ceil((last - first) / 1000));
    return {name:'GitHub Actions run', target, observed, jobs,
      durations:jobs.map(j => j.seconds), unmapped:true};
  }

  const {name, target, observed = null, unmapped = false} = data;
  if (typeof name !== 'string' || !name.trim() || name.length > 120 || /[\u0000-\u001f]/.test(name))
    throw Error('Use a project name of 1–120 printable characters.');
  if (!Number.isSafeInteger(target) || target < 1)
    throw Error('Use a positive whole number of seconds for the target.');
  if (observed !== null && (!Number.isSafeInteger(observed) || observed < 1))
    throw Error('Observed time must be a positive whole number of seconds or null.');
  if (typeof unmapped !== 'boolean') throw Error('Set unmapped to true or false.');

  const jobs = data.jobs.map(({name, seconds, floor, cost, needs}) => ({name, seconds, floor, cost, needs}));
  validate(jobs);
  const {durations = jobs.map(j => j.seconds)} = data;
  if (!Array.isArray(durations)) throw Error('Use an array of simulated durations.');
  schedule(jobs, durations);
  return {name, target, observed, jobs, durations, unmapped};

  function timestamp(value) {
    // Date.parse accepts locale-specific inputs and can silently roll February
    // 30 into March. Check the calendar date separately from the UTC offset.
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3}0*)?(Z|[+-]\d\d:\d\d)$/.test(value))
      return NaN;
    const date = value.slice(0, 10);
    const day = Date.parse(date);
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date)
      return NaN;
    // Never silently truncate non-zero sub-millisecond precision.
    return Date.parse(value.replace(/(\.\d{3})0+/, '$1'));
  }
}

// Assign labels in import order so appending a project never renames earlier options.
export function projectLabels(projects) {
  const next = new Map();
  return projects.map(({name}) => {
    const base = name.trim().replace(/ +/g, ' ');
    let label = base;
    if (next.has(base)) {
      let n = next.get(base);
      do { label = base + ' (' + n++ + ')'; } while (next.has(label));
      next.set(base, n);
    }
    next.set(label, 2);
    return label;
  });
}
