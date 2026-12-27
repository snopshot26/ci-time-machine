// Compile names once so inner-loop scheduling uses only integer indices.
function graph(jobs) {
  if (!Array.isArray(jobs) || jobs.length < 1 || jobs.length > 16)
    throw Error('Choose between 1 and 16 jobs.');
  const index = new Map();
  for (const [i, job] of jobs.entries()) {
    if (typeof job?.name !== 'string' || !job.name.trim() || job.name.length > 120 ||
        /[\u0000-\u001f]/.test(job.name)) throw Error('Use job names of 1–120 printable characters.');
    const {name, seconds, floor, cost, needs} = job;
    if (index.has(name)) throw Error('Duplicate job name “' + name + '”. Use unique names.');
    index.set(name, i);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 604800)
      throw Error(name + ' needs a duration of 1–604800 seconds.');
    if (!Number.isInteger(floor) || floor < 1 || floor > seconds)
      throw Error(name + ' needs a minimum between 1 and its original duration.');
    if (!Number.isInteger(cost) || cost < 1 || cost > 999)
      throw Error(name + ' needs an effort of 1–999 points.');
    if (!Array.isArray(needs) || new Set(needs).size !== needs.length)
      throw Error(name + ' needs a list of unique dependencies.');
  }
  const parents = jobs.map(j => j.needs.map(name => {
    if (!index.has(name)) throw Error('Unknown dependency for ' + j.name + '.');
    return index.get(name);
  }));
  const order = [], visited = new Set(), active = new Set();
  function visit(i) {
    if (active.has(i)) throw Error('Dependency cycle at ' + jobs[i].name + '.');
    if (visited.has(i)) return;
    active.add(i);
    parents[i].forEach(visit);
    active.delete(i);
    visited.add(i);
    order.push(i);
  }
  jobs.forEach((_, i) => visit(i));
  return {order, parents};
}

export function validate(jobs) {
  graph(jobs);
}

// Earliest finish time on unlimited runners, with zero dispatch delay.
function finish(durations, {order, parents}, ends) {
  let elapsed = 0;
  for (const i of order) {
    let start = 0;
    for (const p of parents[i]) start = Math.max(start, ends[p]);
    ends[i] = start + durations[i];
    elapsed = Math.max(elapsed, ends[i]);
  }
  return elapsed;
}

export function schedule(jobs, durations = jobs.map(j => j.seconds)) {
  const dag = graph(jobs);
  if (durations.length !== jobs.length || jobs.some((j,i) =>
    !Number.isInteger(durations[i]) || durations[i] < 1 || durations[i] > j.seconds))
    throw Error('Each simulated time must be between 1 and the original duration.');
  const ends = [];
  const elapsed = finish(durations, dag, ends);
  const starts = ends.map((t,i) => t - durations[i]);
  const critical = ends.map(t => t === elapsed);
  // Walk tight edges backwards. This includes every tied critical path.
  for (const i of dag.order.reverse()) {
    if (critical[i]) for (const p of dag.parents[i])
      if (ends[p] === starts[i]) critical[p] = true;
  }
  return {elapsed, starts, ends, critical, runner: durations.reduce((a,b) => a+b, 0)};
}

export function solve(jobs, target) {
  const dag = graph(jobs);
  if (!Number.isSafeInteger(target) || target < 1) throw Error('Use a positive target in seconds.');
  const trial = jobs.map(j => j.floor);
  const ends = [];
  const fastest = finish(trial, dag, ends);
  const required = [];
  if (fastest > target)
    return {feasible:false, fastest, cost:null, required, durations:trial};
  // A change is mandatory iff even all other upgrades together fall short.
  for (const [i, j] of jobs.entries()) {
    trial[i] = j.seconds;
    if (finish(trial, dag, ends) > target) required.push(i);
    trial[i] = j.floor;
  }
  let cost = Infinity, elapsed = Infinity, durations;
  // Exact binary search tree, at most 2^16 leaves. Explore free choices first.
  function search(i, points) {
    if (points > cost) return;
    if (i === jobs.length) {
      const t = finish(trial, dag, ends);
      if (t <= target && (points < cost || t < elapsed)) {
        cost = points;
        elapsed = t;
        durations = trial.slice();
      }
      return;
    }
    const j = jobs[i];
    if (!required.includes(i)) {
      trial[i] = j.seconds;
      search(i+1, points);
    }
    if (j.floor < j.seconds) {
      trial[i] = j.floor;
      search(i+1, points+j.cost);
    }
  }
  search(0, 0);
  return {feasible:true, fastest, cost, required, durations};
}
