// Workout screen, split builder and calendar. Uses the helpers in app.js.
const closed = w => !!(w && (w.finished || w.skipped));
const nextId = days => Math.max(0, ...days.map(d => d.id)) + 1;

// Everything the screens need to know about one date.
function dateInfo(d) {
  const now = today(), w = db.workouts[d];
  if (w && (d < now || closed(w) || w.moved)) return { kind: w.finished ? 'done' : w.skipped ? 'skipped' : 'missed', n: w.n, items: w.items, done: w.done };
  if (!db.split) return { kind: 'none' };
  if (d < now) {
    const p = splitDays(db.split, db.workouts, now).past[d];
    return !p ? { kind: 'none' } : { kind: p.rest ? 'rest' : 'missed', n: p.idx + 1, items: db.split.days[p.idx].items, done: [] };
  }
  const i = plannedDay(db.split, db.workouts, now, d);
  if (i === null) return { kind: 'none' };
  const items = db.split.days[i].items;
  return { kind: items.length ? 'plan' : 'rest', n: i + 1, items, done: d === now && w ? w.done : [] };
}
function workoutCard() {
  if (!db.split) return '<div class="note"><h2>Workouts</h2><p>Build your split and see what to do each day.</p><button id="towork" class="wide">Open workouts</button></div>';
  const t = dateInfo(today());
  if (t.kind === 'plan') return `<div class="note"><h2>Did you do your workout today?</h2><p>Day ${t.n}: ${t.items.map(esc).join(', ')}</p><div class="row"><button id="wyes" class="main">Yes, done</button><button id="wno">Not today</button></div><button id="towork" class="wide" style="margin-top:10px">Tick exercises one by one</button></div>`;
  const line = { rest: 'Rest day today.', done: 'Done for today.', skipped: 'Skipped today.', missed: 'Moved to tomorrow. The days after it move too.', none: `Your split starts ${day(db.split.anchor.date)}.` }[t.kind];
  return `<div class="note"><h2>${t.n ? `Workout, day ${t.n}` : 'Workouts'}</h2><p>${line}</p><button id="towork" class="wide">Open workouts</button></div>`;
}
// Record today's answer. `change` sets finished, skipped or moved.
function answer(change, text) {
  const now = today(), old = structuredClone(db.workouts[now]), t = dateInfo(now);
  Object.assign(db.workouts[now] ||= { n: t.n, items: [...t.items], done: [], finished: false, skipped: false }, change);
  save(); render();
  toast(text, 'Undo', () => { old ? db.workouts[now] = old : delete db.workouts[now]; save(); render(); });
}
const saidYes = () => {
  const t = dateInfo(today()); // a plain yes means all of it, otherwise keep what was ticked
  answer({ finished: true, done: t.done.length ? t.done : [...t.items] }, 'Workout done. Nice work.');
};
const saidNo = () => answer({ moved: true }, 'Moved to tomorrow');

function workoutView() {
  const now = today();
  if (!db.split) {
    $('view').innerHTML = `<div class="hero"><h1>Build your split</h1><p>Set up day 1, day 2, day 3 and so on. When the last day is done it starts again, whatever day of the week it is.</p><button id="edit" class="main">Start building</button></div>`;
    $('edit').onclick = editSplit; return;
  }
  const t = dateInfo(now), d = picked && picked !== now ? picked : null;
  const sub = { rest: 'Rest day', done: 'Done', skipped: 'Skipped', missed: 'Moved to tomorrow', none: `Starts ${day(db.split.anchor.date)}`, plan: 'To do today' }[t.kind];
  month ||= now.slice(0, 7);
  const first = month + '-01', lead = (new Date(...first.split('-').map((v, i) => v - (i === 1))).getDay() + 6) % 7;
  const [y, m] = month.split('-').map(Number), count = new Date(y, m, 0).getDate();
  const cells = Array.from({ length: count }, (_, i) => {
    const date = addDays(first, i), x = dateInfo(date);
    const word = { done: 'Done', missed: 'Missed', skipped: 'Skip', rest: 'Rest', plan: `Day ${x.n}`, none: '' }[x.kind];
    return `<button data-date="${date}" class="${x.kind}${date === now ? ' now' : ''}" aria-pressed="${date === (picked || now)}" aria-label="${day(date)}${word ? ', ' + word : ''}">${i + 1}<small>${word || '&nbsp;'}</small></button>`;
  }).join('');
  $('view').innerHTML = `<div class="hero"><strong>${day(now, { weekday: 'long', day: 'numeric', month: 'short' })}</strong><div class="big" style="font-size:72px">${t.n ? `Day ${t.n}` : 'Soon'}</div><strong>${sub}${t.kind === 'plan' ? `, ${t.done.length} of ${t.items.length} done` : ''}</strong></div>
${t.items?.length ? `<section class="ticks">${t.items.map((e, i) => `<label><input type="checkbox" id="x${i}" data-x="${i}" ${t.done.includes(e) ? 'checked' : ''} ${t.kind === 'skipped' || t.kind === 'missed' ? 'disabled' : ''}><span>${esc(e)}</span></label>`).join('')}
${t.kind === 'plan' ? '<button id="finish" class="main wide">Finish workout</button><div class="row" style="margin-top:14px"><button id="wno">Not today, move it</button><button id="skipday">Skip it for good</button></div>' : '<button id="reopen" class="wide">Reopen workout</button>'}</section>` : ''}
<section><div class="row between"><button id="mprev" aria-label="Previous month">Back</button><h2 style="margin:0">${new Date(y, m - 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2><button id="mnext" aria-label="Next month">Next</button></div>
<div class="cal" style="margin-top:12px">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<small class="soft">${x}</small>`).join('')}${'<i></i>'.repeat(lead)}${cells}</div>
<div id="detail">${d ? detail(d) : '<p class="soft" style="margin-top:12px">Tap a date to see its workout. A missed workout moves to the next day, and the rest follows.</p>'}</div></section>
<section><button id="edit" class="wide" style="margin:0">Edit split</button></section>`;
  $('edit').onclick = editSplit;
  const shift = n => { const q = new Date(y, m - 1 + n, 1); month = isoDate(q).slice(0, 7); const at = scrollY; render(); scrollTo(0, at); };
  $('mprev').onclick = () => shift(-1); $('mnext').onclick = () => shift(1);
  const keep = act => { const at = scrollY; act(); save(); render(); scrollTo(0, at); };
  const entry = () => db.workouts[now] ||= { n: t.n, items: [...t.items], done: [], finished: false, skipped: false };
  document.querySelectorAll('[data-date]').forEach(b => b.onclick = () => keep(() => picked = b.dataset.date));
  document.querySelectorAll('[data-x]').forEach(b => b.onchange = () => keep(() => {
    const w = entry(), name = w.items[b.dataset.x];
    w.done = b.checked ? [...w.done, name] : w.done.filter(x => x !== name);
    w.finished = w.done.length === w.items.length; if (w.finished) toast('Workout done. Nice work.');
  }));
  if ($('finish')) $('finish').onclick = saidYes;
  if ($('wno')) $('wno').onclick = saidNo;
  if ($('skipday')) $('skipday').onclick = () => answer({ skipped: true }, 'Skipped. Tomorrow is the next day of your split.');
  if ($('reopen')) $('reopen').onclick = () => keep(() => { const w = db.workouts[now]; w.finished = w.skipped = w.moved = false; if (w.done.length === w.items.length) w.done = []; });
  if ($('did')) $('did').onclick = () => keep(() => { const x = dateInfo(d); db.workouts[d] = { n: x.n, items: [...x.items], done: [...x.items], finished: true, skipped: false }; });
}
function detail(d) {
  const x = dateInfo(d), head = { done: 'done', missed: 'not done, so it moved on a day', skipped: 'skipped', rest: 'rest day', plan: 'planned', none: 'nothing planned' }[x.kind];
  const canFix = x.kind === 'missed' && d < today() && db.split && d >= db.split.anchor.date;
  return `<div class="note" style="margin:14px 0 0"><h2>${day(d, { weekday: 'long', day: 'numeric', month: 'short' })}</h2><p>${x.n ? `Day ${x.n}, ` : ''}${head}</p>${x.items?.length ? `<ul>${x.items.map(e => `<li><span>${esc(e)}</span>${x.done.includes(e) ? '<small>Done</small>' : ''}</li>`).join('')}</ul>` : ''}${canFix ? '<button id="did" class="wide">I did this workout</button>' : ''}</div>`;
}

/* ---------- split builder ---------- */
function editSplit() {
  draft = db.split ? { days: db.split.days.map(d => ({ id: d.id, items: [...d.items] })) } : { days: [{ id: 1, items: [] }], start: today() };
  draft.start ||= today();
  editing = 'split'; render(); scrollTo(0, 0);
}
function splitView() {
  const keep = () => { const at = scrollY; splitView(); scrollTo(0, at); };
  const startField = `<label style="margin-top:20px">Day 1 is on<input type="date" id="start" value="${esc(draft.start)}" min="${today()}"></label>`;
  $('view').innerHTML = `<div class="hero"><h1>${db.split ? 'Edit split' : 'Build your split'}</h1><p>${draft.days.length}-day split. A day with no exercises is a rest day.</p></div>
<section>${draft.days.map((d, i) => `<div class="day"><h2>Day ${i + 1}</h2><p class="${d.items.length ? '' : 'soft'}">${d.items.length ? d.items.map(esc).join(', ') : 'Rest day'}</p><div class="row"><button data-pick="${i}">${d.items.length ? 'Change exercises' : 'Add exercises'}</button><button data-drop="${i}" style="flex:none" ${draft.days.length === 1 ? 'disabled' : ''} aria-label="Remove day ${i + 1}">Remove</button></div></div>`).join('')}
<button id="addday" class="wide" ${draft.days.length >= 31 ? 'disabled' : ''}>Add day ${draft.days.length + 1}</button>
${db.split ? '<label class="ticks" style="margin-top:20px;display:flex;gap:12px;align-items:center;font-weight:500"><input type="checkbox" id="again"><span style="text-decoration:none">Start again from day 1</span></label>' + (draft.again ? startField : '') : startField}
<p class="err" id="err" role="alert"></p><button id="savesplit" class="main wide">Save split</button><button id="cancelsplit" class="wide">Cancel</button></section>
<dialog id="picker"><h2 id="ptitle"></h2><input id="find" placeholder="Search or type your own" aria-label="Search exercises" maxlength="60" autocomplete="off"><div id="list" class="ticks"></div><button id="pdone" class="main wide">Done</button></dialog>`;
  if (draft.again) $('again').checked = true;
  if ($('again')) $('again').onchange = e => { draft.again = e.target.checked; keep(); };
  if ($('start')) $('start').onchange = e => draft.start = e.target.value;
  document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => pick(draft.days[b.dataset.pick], +b.dataset.pick + 1, keep));
  document.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => {
    const i = +b.dataset.drop, [gone] = draft.days.splice(i, 1); keep();
    toast(`Day ${i + 1} removed`, 'Undo', () => { if (editing === 'split') { draft.days.splice(i, 0, gone); keep(); } });
  });
  $('addday').onclick = () => { draft.days.push({ id: nextId([...draft.days, ...(db.split?.days || [])]), items: [] }); keep(); };
  $('cancelsplit').onclick = () => { editing = draft = null; $('toast').className = ''; go('workout'); };
  $('savesplit').onclick = () => {
    if (!draft.days.some(d => d.items.length)) { $('err').textContent = 'Add exercises to at least one day.'; return; }
    const now = today(), days = draft.days;
    if (!db.split || draft.again) {
      const date = draft.start >= now ? draft.start : now;
      db.split = { anchor: { date, idx: 0 }, days };
      if (draft.again && date === now) delete db.workouts[now];
    } else db.split = changeSplit(db.split, db.workouts, now, days);
    if (db.workouts[now] && !closed(db.workouts[now]) && !db.workouts[now].moved) delete db.workouts[now];
    editing = draft = null; $('toast').className = ''; save(); go('workout');
  };
}
function pick(d, n, after) {
  const own = [...new Set([...(db.split?.days || []), ...draft.days].flatMap(x => x.items))].filter(x => !EXERCISES.includes(x));
  const all = [...EXERCISES, ...own].sort((a, b) => a.localeCompare(b));
  const show = () => {
    const q = $('find').value.trim(), low = q.toLowerCase(), hits = all.filter(x => x.toLowerCase().includes(low));
    $('ptitle').textContent = `Day ${n}, ${d.items.length} picked`;
    $('list').innerHTML = hits.map(x => `<label><input type="checkbox" value="${esc(x)}" ${d.items.includes(x) ? 'checked' : ''}><span style="text-decoration:none;color:inherit">${esc(x)}</span></label>`).join('')
      + (q && !all.some(x => x.toLowerCase() === low) ? `<button type="button" id="own" class="wide">Add "${esc(q)}"</button>` : '');
    $('list').querySelectorAll('input').forEach(b => b.onchange = () => {
      d.items = b.checked ? [...d.items, b.value] : d.items.filter(x => x !== b.value);
      $('ptitle').textContent = `Day ${n}, ${d.items.length} picked`;
    });
    if ($('own')) $('own').onclick = () => { all.push(q); all.sort((a, b) => a.localeCompare(b)); d.items.push(q); $('find').value = ''; show(); };
  };
  $('find').value = ''; $('find').oninput = show; show();
  $('pdone').onclick = () => $('picker').close();
  $('picker').onclose = after;
  $('picker').showModal(); $('list').scrollTop = 0;
}
function validWorkouts(d) {
  const date = s => /^\d{4}-\d\d-\d\d$/.test(s), names = a => Array.isArray(a) && a.every(x => typeof x === 'string');
  const s = d.split;
  return (!s || (date(s.anchor.date) && s.days.length > 0 && Number.isInteger(s.anchor.idx) && s.anchor.idx >= 0 && s.anchor.idx < s.days.length && s.days.every(x => Number.isFinite(x.id) && names(x.items))))
    && Object.entries(d.workouts || {}).every(([k, w]) => date(k) && Number.isFinite(w.n) && names(w.items) && names(w.done));
}
