import {solve, schedule, validate} from './engine.mjs';
import {parseProject, projectLabels} from './import.mjs';

const $ = id => document.getElementById(id);
const clock = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2,'0');
function add(parent, tag, cls = '', label = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = label;
  parent.append(el);
  return el;
}

const projects = examples.map(x => parseProject(JSON.stringify(x)));
Object.assign(projects[1], {name:'GNSS Engine · #52159697007', target:60, unmapped:false});
let project, base, plan, rows, selected;
const percent = t => (100 * t / base.elapsed) + '%';

function openProject(index) {
  project = projects[index];
  $('example').replaceChildren(...projectLabels(projects).map((label,i) => new Option(label, i)));
  $('example').value = index;
  base = schedule(project.jobs);
  $('baseline').textContent = clock(base.elapsed);
  $('observed').textContent = project.observed ? 'Observed job span ' + clock(project.observed) + '.' : '';
  $('warning').hidden = !project.unmapped;
  $('warning').textContent = 'Assuming parallel jobs. Use Edit jobs to confirm dependencies before trusting the plan.';
  $('axis').replaceChildren();
  const ticks = Math.min(5, base.elapsed);
  for (let i=0; i<=ticks; i++) {
    const tick = add($('axis'), 'span', '', clock(Math.round(i * base.elapsed / ticks)));
    tick.style.left = 100*i/ticks + '%';
  }
  $('chart').style.setProperty('--step', 100/ticks + '%');
  $('tracks').replaceChildren();
  rows = project.jobs.map(makeRow);
  setTarget(project.target);
}

function makeRow(job, i) {
  const line = add($('tracks'), 'div', 'line track');
  const label = add(line, 'div', 'name', job.name);
  label.title = job.name;
  if (job.needs.length) {
    add(label, 'small', '', '↳ ' + job.needs.join(', '));
    label.title += ' after ' + job.needs.join(', ');
  }
  const lane = add(line, 'div', 'lane');
  const ghost = add(lane, 'div', 'original');
  ghost.style.left = percent(base.starts[i]);
  ghost.style.width = percent(job.seconds);
  const bar = add(lane, 'div', 'bar');
  const slider = add(bar, 'button', 'handle');
  slider.setAttribute('role','slider');
  slider.setAttribute('aria-label',job.name);
  slider.setAttribute('aria-valuemin',1);
  slider.setAttribute('aria-valuemax',job.seconds);
  add(lane, 'div', 'deadline');
  const time = add(line, 'button', 'time');
  time.onclick = () => {
    selected = i;
    $('jobTitle').textContent = job.name;
    $('seconds').value = project.durations[i];
    $('seconds').max = job.seconds;
    $('duration').showModal();
    $('seconds').select();
  };
  function change(value) {
    project.durations[i] = Math.max(1, Math.min(job.seconds, Math.round(value)));
    update();
  }
  let drag;
  bar.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    bar.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId, x:event.clientX, seconds:project.durations[i]};
  };
  bar.onpointermove = event => {
    if (drag?.id === event.pointerId)
      change(drag.seconds + (event.clientX - drag.x) * base.elapsed / lane.clientWidth);
  };
  bar.onlostpointercapture = () => { drag = null; };
  slider.onkeydown = e => {
    const step = e.shiftKey ? 10 : 1;
    const value = project.durations[i];
    const next = {ArrowLeft:value-step, ArrowDown:value-step, ArrowUp:value+step,
      ArrowRight:value+step, Home:1, End:job.seconds};
    if (Object.hasOwn(next,e.key)) { e.preventDefault(); change(next[e.key]); }
  };
  return {bar, slider, time};
}

function update() {
  const {jobs, durations, target} = project;
  const model = schedule(jobs, durations);
  $('now').textContent = clock(model.elapsed);
  $('saved').textContent = clock(base.elapsed - model.elapsed);
  $('runner').textContent = clock(model.runner);
  $('runner').title = 'Sum of all simulated job durations. Original ' + clock(base.runner);
  const diff = model.elapsed - target;
  $('gap').textContent = diff === 0 ? 'On target' :
    clock(Math.abs(diff)) + (diff > 0 ? ' over target' : ' under target');
  $('gap').classList.toggle('good', diff <= 0);
  rows.forEach(({bar,slider,time}, i) => {
    bar.style.left = percent(model.starts[i]);
    bar.style.width = percent(durations[i]);
    bar.classList.toggle('critical', model.critical[i]);
    bar.title = clock(model.starts[i]) + ' → ' + clock(model.ends[i]);
    slider.setAttribute('aria-valuenow', durations[i]);
    slider.setAttribute('aria-valuetext', durations[i] + ' seconds');
    time.textContent = clock(durations[i]);
    time.setAttribute('aria-label', 'Edit ' + jobs[i].name + ' duration, ' + durations[i] + ' seconds');
  });
  const applied = durations.every((v,i) => v === plan.durations[i]);
  $('apply').disabled = applied;
  $('apply').textContent = applied ? 'Showing plan' : plan.feasible ? 'Apply plan →' : 'Try fastest →';
}

function setTarget(value) {
  project.target = value;
  $('target').value = clock(value);
  $('scrub').max = Math.max(base.elapsed, value);
  $('scrub').value = value;
  $('chart').style.setProperty('--goal', value > base.elapsed ? '-200%' : percent(value));
  const {jobs} = project;
  plan = solve(jobs, value);
  const end = schedule(jobs, plan.durations).elapsed;
  const points = plan.cost + (plan.cost === 1 ? ' point' : ' points');
  $('verdict').textContent = plan.feasible
    ? plan.cost ? 'Best plan · ' + clock(end) + ' for ' + points : 'Baseline meets target'
    : 'Out of reach · fastest ' + clock(plan.fastest);
  $('changes').replaceChildren();
  jobs.forEach((j,i) => {
    if (j.seconds === plan.durations[i]) return;
    const chip = add($('changes'), 'span', 'chip', j.name + '  ' + clock(j.seconds) + ' → ' + clock(j.floor));
    if (plan.required.includes(i)) add(chip,'b','','required');
  });
  $('explain').textContent = !plan.feasible
    ? 'Even with every upgrade, you need another ' + clock(end-value) + '. Adjust the faster times in Edit jobs or relax the target.'
    : !plan.cost ? 'No upgrades needed. Lower the target to compare options.'
    : 'Lowest effort from the original times. ' + (plan.required.length ?
      'Every feasible plan includes the required jobs.' : 'Other combinations can also reach the target.') +
      ' Edit jobs to set your own estimates.';
  update();
}

$('example').onchange = e => openProject(Number(e.target.value));
$('reset').onclick = () => { project.durations = project.jobs.map(j => j.seconds); update(); };
$('apply').onclick = () => { project.durations = plan.durations.slice(); update(); };
$('scrub').oninput = e => setTarget(Number(e.target.value));
$('target').oninput = e => e.target.setCustomValidity('');
$('target').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('target').onchange = e => {
  const input = e.target;
  const match = /^(\d+):([0-5]\d)$/.exec(input.value.trim());
  const value = match ? Number(match[1])*60 + Number(match[2]) : Number(input.value);
  if (Number.isSafeInteger(value) && value > 0) setTarget(value);
  else {
    input.value = clock(project.target);
    input.setCustomValidity('Enter minutes and seconds like 7:00, or total seconds like 420.');
    input.reportValidity();
    input.setCustomValidity('');
  }
};
$('durationForm').onsubmit = e => {
  e.preventDefault();
  project.durations[selected] = $('seconds').valueAsNumber;
  $('duration').close();
  update();
};
for (const button of document.querySelectorAll('.cancel'))
  button.onclick = () => button.closest('dialog').close();

$('edit').onclick = () => {
  $('fields').replaceChildren();
  $('editForm').querySelector('[role=alert]').textContent = '';
  const forms = project.jobs.map((job,i) => {
    const box = add($('fields'), 'fieldset');
    add(box, 'legend', '', job.name);
    const nums = add(box,'div','nums');
    const values = ['Original (s)','Faster (s)','Effort'].map((name,n) => {
      const field = add(add(nums,'label','',name),'input');
      Object.assign(field, {type:'number', min:1, max:n===2 ? 999 : 604800, required:true,
        value:[job.seconds, job.floor, job.cost][n]});
      return field;
    });
    const checks = add(box,'div','checks');
    if (project.jobs.length > 1) add(checks,'span','','After');
    const deps = project.jobs.flatMap((other,k) => {
      if (i === k) return [];
      const label = add(checks,'label');
      const field = add(label,'input');
      field.type = 'checkbox';
      field.checked = job.needs.includes(other.name);
      label.append(other.name);
      return [{field,name:other.name}];
    });
    return () => ({name:job.name, seconds:values[0].valueAsNumber, floor:values[1].valueAsNumber,
      cost:values[2].valueAsNumber, needs:deps.filter(d=>d.field.checked).map(d=>d.name)});
  });
  $('editForm').onsubmit = event => {
    event.preventDefault();
    const jobs = forms.map(read => read());
    try { validate(jobs); }
    catch (err) { $('editForm').querySelector('[role=alert]').textContent = err.message; return; }
    jobs.forEach((j,i) => {
      if (j.seconds !== project.jobs[i].seconds) project.durations[i] = j.seconds;
    });
    project.jobs = jobs;
    project.unmapped = false;
    $('editor').close();
    openProject(projects.indexOf(project));
  };
  $('editor').showModal();
};

// Discard pending reads when a user pastes data, picks a different file or reopens.
let readVersion = 0;
$('raw').oninput = () => { readVersion++; };
$('import').onclick = () => {
  readVersion++;
  $('importForm').reset();
  $('importForm').querySelector('[role=alert]').textContent = '';
  $('loader').showModal();
};
$('file').onchange = async e => {
  const version = ++readVersion;
  const file = e.target.files[0];
  if (!file) return;
  $('raw').value = '';
  const error = $('importForm').querySelector('[role=alert]');
  error.textContent = '';
  if (file.size > 5000000) { error.textContent = 'Choose a file under 5 MB.'; return; }
  try {
    const content = await file.text();
    if (version === readVersion) $('raw').value = content;
  }
  catch { if (version === readVersion) error.textContent = 'Could not read this file. Try pasting the JSON.'; }
};
$('importForm').onsubmit = e => {
  e.preventDefault();
  let data;
  try { data = parseProject($('raw').value); }
  catch (err) { $('importForm').querySelector('[role=alert]').textContent = err.message; return; }
  projects.push(data);
  openProject(projects.length-1);
  $('loader').close();
};
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ci-scenario.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
openProject(0);
