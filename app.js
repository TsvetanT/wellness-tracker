const KEY = 'weekly-weight-v1';
const PREVIEW = !!window.PREVIEW;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = s => { const n = parseFloat(String(s).trim().replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const fmt = n => Math.round(n).toLocaleString('en-US');
const kg = n => (Math.round(n * 10) / 10).toFixed(1);
const day = (s, o = { day: 'numeric', month: 'short' }) => new Date(...s.split('-').map((v, i) => v - (i === 1))).toLocaleDateString('en-GB', o);

const fresh = () => ({ v: 1, person: null, plan: null, past: [], log: {}, split: null, workouts: {}, habits: [], ticks: {}, seen: [], theme: '', backedUp: null });
let db = fresh(), storageOk = true, skip = 0;
try { db = { ...db, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { storageOk = false; }
if (PREVIEW) skip = db.skip || 0;
const today = () => addDays(isoDate(), skip);
function save() {
  if (PREVIEW) db.skip = skip;
  try { localStorage.setItem(KEY, JSON.stringify(db)); storageOk = true; if (!PREVIEW) saveCopy(db).catch(() => {}); }
  catch { storageOk = false; if (!PREVIEW) toast('Could not save on this phone. Free some space or leave private mode.'); }
}

let picked = null, month = null, draft = null; // workout screen: chosen date, month shown, split being edited
let tab = 'today', shown = today(), lastDate = today(), result = null, editing = null, installEvent = null, toastTimer;
function toast(text, label, act) {
  clearTimeout(toastTimer);
  $('toast').innerHTML = `<span>${esc(text)}</span>` + (label ? `<button>${esc(label)}</button>` : '');
  $('toast').className = 'on';
  if (label) $('toast').lastChild.onclick = () => { $('toast').className = ''; act(); };
  if (label !== 'Update') toastTimer = setTimeout(() => $('toast').className = '', 6000);
}
function ask(text, yes, act) {
  $('ask-text').textContent = text; $('ask-yes').textContent = yes;
  $('ask-no').onclick = () => $('ask').close();
  $('ask-yes').onclick = () => { $('ask').close(); act(); };
  $('ask').showModal();
}

// Open the calendar from anywhere on a date field. Phones do it by themselves, computers only from the small icon.
document.addEventListener('click', e => { if (e.target.type === 'date') try { e.target.showPicker(); } catch {} });

// The browser's own date field orders dates by its language, so it lies invisible over our DD.MM.YYYY text.
const dmy = s => s ? s.split('-').reverse().join('.') : '';
const calIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14v12H3zM3 9h14M7 2.5V6M13 2.5V6"/></svg>';
const dateField = (id, label, value, min, max = '') => `<label>${label}<span class="datebox"><span>${dmy(value) || 'Pick a date'}</span>${calIcon}<input id="${id}" type="date" required value="${esc(value)}" min="${min}" max="${max}"></span></label>`;
const paintDate = el => { const box = el.closest('.datebox'); if (box) box.firstElementChild.textContent = dmy(el.value) || 'Pick a date'; };
for (const ev of ['input', 'change']) document.addEventListener(ev, e => { if (e.target.type === 'date') paintDate(e.target); });

/* ---------- setup and goal form ---------- */
const personFields = p => `
<fieldset class="pick two"><legend>Sex, used in the calorie formula</legend>
${['male', 'female'].map(s => `<label><input type="radio" name="sex" value="${s}" ${p.sex === s ? 'checked' : ''} required>${s === 'male' ? 'Male' : 'Female'}</label>`).join('')}</fieldset>
<div class="row"><label>Age<input id="age" inputmode="numeric" required value="${esc(p.age ?? '')}"></label><label>Height, cm<input id="height" inputmode="decimal" required value="${esc(p.height ?? '')}"></label></div>
<fieldset class="pick"><legend>How active are you?</legend>
${ACTIVITY.map((a, i) => `<label><input type="radio" name="activity" value="${i + 1}" ${p.activity === i + 1 ? 'checked' : ''} required><span>${i + 1}. ${a.name}<small>${a.hint}</small></span></label>`).join('')}</fieldset>`;
const goalFields = g => `
<div class="row"><label>Weight now, kg<input id="from" inputmode="decimal" required value="${esc(g.from ?? '')}"></label><label>Goal weight, kg<input id="goal" inputmode="decimal" required value="${esc(g.goal ?? '')}"></label></div>
${dateField('until', 'Goal date', '', addDays(today(), 7), addDays(today(), 728))}
<div class="chips" style="margin:-4px 0 16px">${[4, 8, 12, 16].map(w => `<button type="button" data-weeks="${w}">${w} weeks</button>`).join('')}</div>`;

const howLong = n => { const w = Math.floor(n / 7), d = n % 7; return `${w} week${w === 1 ? '' : 's'}${d ? ` and ${d} day${d === 1 ? '' : 's'}` : ''}`; };
const readPerson = f => ({ sex: f.sex.value, age: num(f.age.value), height: num(f.height.value), activity: +f.activity.value });
const readGoal = f => ({ from: num(f.from.value), goal: num(f.goal.value), days: f.until.value ? daysBetween(today(), f.until.value) : NaN });
function personError(p) {
  if (!p.sex) return 'Pick male or female.';
  if (!(p.age >= 18 && p.age <= 100)) return 'Age must be between 18 and 100. The formula is for adults.';
  if (!(p.height >= 120 && p.height <= 230)) return 'Height must be between 120 and 230 cm.';
  if (!p.activity) return 'Pick how active you are.';
  return '';
}
function goalError(g) {
  if (!(g.from >= 35 && g.from <= 300)) return 'Enter your weight now in kg.';
  if (!(g.goal >= 35 && g.goal <= 300)) return 'Enter your goal weight in kg.';
  if (!(g.days >= 7 && g.days <= 728)) return 'Pick a goal date at least a week from now and within two years.';
  return '';
}
function installHint() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (PREVIEW || standalone) return '';
  if (/iPhone|iPad/.test(navigator.userAgent)) return `<div class="note"><h2>Add it to your Home Screen first</h2><p>In Safari tap Share, then "Add to Home Screen", and open it from the new icon before you enter anything. The icon keeps its own data, separate from this page.</p></div>`;
  return `<div class="note"><h2>Install it first</h2><p>${installEvent ? '' : 'In Chrome open the menu and tap "Add to Home screen", then "Install".'}</p>${installEvent ? '<button id="install" class="main wide">Install on this phone</button>' : ''}</div>`;
}
const learned = () => db.plan ? db.plan.burn - maintenance(db.person, lastPoint(db.plan).weight) : 0;

function setupView() {
  const first = !db.person, g = first ? {} : { from: lastPoint(db.plan).weight };
  const p = db.person || {};
  $('view').innerHTML = `<div class="hero"><h1>${first ? 'Set your goal' : 'New goal'}</h1><p>You get a goal weight for every week and a daily calorie limit that adjusts to your weigh-ins.</p></div>
<section>${first ? installHint() : ''}<form id="setup" novalidate>${first ? personFields(p) : ''}${goalFields(g)}
<div class="note" id="outcome" aria-live="polite"></div><p class="err" id="err" role="alert"></p>
<button class="main wide">Start today</button>${first ? '' : '<button type="button" id="cancel" class="wide">Cancel</button>'}</form>
${first ? '<label class="file wide" style="display:block">Restore a backup<input id="restore" type="file" accept=".json,application/json" hidden></label>' : ''}</section>`;
  const f = $('setup');
  const read = () => [first ? readPerson(f) : db.person, readGoal(f)];
  const show = () => {
    const [person, goal] = read(), bad = (first && personError(person)) || goalError(goal);
    $('err').textContent = '';
    if (bad) { $('outcome').innerHTML = '<p class="soft">Fill in the numbers to see your plan.</p>'; return; }
    const plan = startPlan(person, { ...goal, start: today() }, first ? 0 : learned());
    const issues = checkPlan(person, goal), pace = (goal.from - goal.goal) / (goal.days / 7);
    $('outcome').innerHTML = (issues[0]?.block ? '' : `<h2>${fmt(plan.limit)} kcal a day to start</h2><p>${pace === 0 ? 'Hold your weight' : `${pace > 0 ? 'Lose' : 'Gain'} ${Math.round(Math.abs(pace) * 1000)} g a week`} until ${day(planEnd(plan), { weekday: 'long' })}, ${dmy(planEnd(plan))}. That is ${howLong(goal.days)}. You burn about ${fmt(plan.burn)} kcal a day.</p>`)
      + issues.map(i => `<p class="err">${esc(i.text)}</p>${i.weeks ? `<button type="button" id="usew">Use ${i.weeks} weeks</button>` : ''}`).join('');
    if ($('usew')) $('usew').onclick = () => { f.until.value = addDays(today(), issues[0].weeks * 7); paintDate(f.until); show(); };
  };
  f.oninput = show; f.until.onchange = show; show();
  document.querySelectorAll('[data-weeks]').forEach(b => b.onclick = () => { f.until.value = addDays(today(), b.dataset.weeks * 7); paintDate(f.until); show(); });
  f.onsubmit = e => {
    e.preventDefault();
    const [person, goal] = read();
    const bad = (first && personError(person)) || goalError(goal) || checkPlan(person, goal).find(i => i.block)?.text;
    if (bad) { $('err').textContent = bad; return; }
    const extra = first ? 0 : learned();
    if (db.plan) db.past.push(db.plan);
    db.person = person; db.plan = startPlan(person, { ...goal, start: today() }, extra);
    save(); navigator.storage?.persist?.().catch(() => {});
    editing = result = null; go('today');
  };
  if ($('cancel')) $('cancel').onclick = () => { editing = null; render(); };
  if ($('install')) $('install').onclick = () => { installEvent.prompt(); installEvent = null; };
  if ($('restore')) $('restore').onchange = restore;
}

/* ---------- today ---------- */
function favourites() { // foods used in the last 60 days, most used first
  const seen = new Map(), from = addDays(today(), -60);
  for (const d of Object.keys(db.log).sort()) if (d >= from) for (const e of db.log[d]) if (e.name) {
    const k = e.name.toLowerCase(), o = seen.get(k) || { n: 0 };
    seen.set(k, { name: e.name, kcal: e.kcal, n: o.n + 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 12);
}
function addFood(e) {
  const d = shown; (db.log[d] ||= []).push(e); save(); render();
  toast(`Added ${fmt(e.kcal)} kcal`, 'Undo', () => { const l = db.log[d] || [], i = l.lastIndexOf(e); if (i >= 0) l.splice(i, 1); save(); render(); });
}
// The limit that applied on a given day, so older days keep the limit they had.
function limitOn(d) {
  const p = [...db.past, db.plan].findLast(p => p.start <= d) || db.past[0] || db.plan;
  return p.checkins.findLast(c => c.date <= d)?.after ?? p.startLimit;
}
function resultNote(c) {
  const p = db.plan, diff = c.weight - c.target, ch = c.after - c.before;
  const where = Math.abs(diff) <= ON_TRACK_KG ? 'Right on track' : `${kg(Math.abs(diff))} kg ${diff < 0 ? 'under' : 'over'} this week's goal`;
  const then = c.atFloor ? `Your limit is at ${fmt(c.after)} kcal, the lowest the app will set. Give the goal more weeks instead of eating less.`
    : ch ? `Your daily limit goes ${ch > 0 ? 'up' : 'down'} by ${Math.abs(ch)} kcal to ${fmt(c.after)}.` : `Your daily limit stays at ${fmt(c.after)} kcal.`;
  const before = p.checkins.at(-2)?.weight ?? p.from;
  const fast = before - c.weight > Math.max(1, before * 0.01) && c.week > 2 ? ' That was a fast drop, so eat up to your limit.' : '';
  return `<h2>${where}</h2><p>${then}${fast}</p>`;
}
function todayView() {
  const p = db.plan, now = today(), list = db.log[shown] || [], eaten = list.reduce((a, e) => a + e.kcal, 0);
  const limit = limitOn(shown), left = limit - eaten, isToday = shown === now, week = weighWeek(p, now), done = lastPoint(p).week >= p.weeks;
  const title = isToday ? 'Today' : day(shown, { weekday: 'short', day: 'numeric', month: 'short' });
  $('view').innerHTML = `<div class="hero"><div class="row between"><button id="prev" aria-label="Previous day">Back</button><label class="jump">${calIcon}${title}<input type="date" id="jump" aria-label="Go to a date" max="${now}" value="${shown}"></label><button id="next" aria-label="Next day" ${isToday ? 'disabled' : ''}>Next</button></div>
<div class="big">${fmt(Math.abs(left))}</div><strong>kcal ${left < 0 ? 'over the limit' : 'left'}</strong>
<div class="bar"><i style="width:${clamp(eaten / limit * 100, 0, 100)}%"></i></div><div>${fmt(eaten)} eaten of ${fmt(limit)}</div></div>
<section>
${result && isToday ? `<div class="note" role="status">${resultNote(result)}</div>` : ''}
${week && isToday ? `<form class="note" id="weigh" novalidate><h2>Week ${week} weigh-in</h2><p>The goal for this week is ${kg(planned(p, dueDay(p, week)))} kg. Weigh yourself in the morning, before eating.</p>
<div class="row"><input id="w" inputmode="decimal" aria-label="Weight in kg" placeholder="Weight in kg"><button class="main">Save</button></div><p class="err" id="werr" role="alert"></p></form>` : ''}
${done && isToday ? `<div class="note"><h2>Your plan is done</h2><p>Set a new goal, or use the same weight as now and as your goal to stay where you are.</p><button id="newgoal" class="main wide">Set a new goal</button></div>` : ''}
${isToday ? reachedNote() : ''}<h2>Add food</h2><form id="food" novalidate><div class="row"><input id="kcal" inputmode="numeric" aria-label="Calories" placeholder="kcal" style="flex:0 1 110px"><input id="name" aria-label="Food name, optional" placeholder="Food, optional" maxlength="60" autocomplete="off"></div><p class="err" id="ferr" role="alert"></p><button class="main wide" style="margin-top:10px">Add</button></form>
<div class="chips">${favourites().map((e, i) => `<button data-fav="${i}">${esc(e.name)} ${fmt(e.kcal)}</button>`).join('')}</div></section>
${isToday ? `<section style="padding-block:0">${workoutCard()}${habitCard()}</section>` : ''}
<section><h2>${isToday ? 'Eaten today' : 'Eaten that day'}</h2>${list.length ? `<ul>${list.map((e, i) => `<li><span>${esc(e.name || 'Food')}</span><b>${fmt(e.kcal)}</b><button data-del="${i}" aria-label="Remove ${esc(e.name || 'food')}">Remove</button></li>`).join('')}</ul>` : '<p class="soft">Nothing yet. Foods you name show up as buttons, so next time is one tap.</p>'}</section>`;
  if ($('wyes')) { $('wyes').onclick = saidYes; $('wno').onclick = saidNo; }
  bindHabits();
  if ($('towork')) $('towork').onclick = () => go('workout');
  $('jump').onchange = e => { const d = e.target.value; if (d) { shown = d > now ? now : d; render(); } };
  $('prev').onclick = () => { shown = addDays(shown, -1); render(); };
  $('next').onclick = () => { shown = addDays(shown, 1); render(); };
  $('food').onsubmit = e => {
    e.preventDefault(); const k = Math.round(num($('kcal').value));
    if (!(k > 0 && k <= 10000)) { $('ferr').textContent = 'Enter the calories, from 1 to 10,000.'; $('kcal').focus(); return; }
    addFood({ name: $('name').value.trim(), kcal: k });
  };
  const favs = favourites();
  document.querySelectorAll('[data-fav]').forEach(b => b.onclick = () => { const { name, kcal } = favs[b.dataset.fav]; addFood({ name, kcal }); });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const i = +b.dataset.del, d = shown, [e] = db.log[d].splice(i, 1); save(); render();
    toast('Removed', 'Undo', () => { (db.log[d] ||= []).splice(i, 0, e); save(); render(); });
  });
  if ($('newgoal')) $('newgoal').onclick = () => { editing = 'goal'; render(); };
  if ($('weigh')) $('weigh').onsubmit = e => {
    e.preventDefault(); const w = Math.round(num($('w').value) * 10) / 10, last = lastPoint(p).weight;
    if (!(w >= 35 && w <= 300)) { $('werr').textContent = 'Enter your weight in kg.'; return; }
    const log = () => {
      db.plan = weighIn(db.person, p, { weight: w, date: now, eaten: averageEaten(db.log, p, now) });
      result = db.plan.checkins.at(-1); save(); render(); scrollTo(0, 0);
    };
    Math.abs(w - last) > 5 ? ask(`${kg(w)} kg is ${kg(Math.abs(w - last))} kg away from your last weight. Is that right?`, 'Yes, save it', log) : log();
  };
}

/* ---------- weight ---------- */
function weightView() {
  const p = db.plan, last = lastPoint(p), moved = Math.abs(last.weight - p.from), next = nextWeighDate(p), open = last.week < p.weeks;
  const rows = Array.from({ length: p.weeks }, (_, i) => ({ w: i + 1, goal: planned(p, dueDay(p, i + 1)), c: p.checkins.find(c => c.week === i + 1) }));
  $('view').innerHTML = `<div class="hero"><strong>Last weigh-in, ${day(last.date)}</strong><div class="big">${kg(last.weight)}</div><strong>kg, ${moved < 0.05 ? 'starting weight' : `${kg(moved)} ${last.weight < p.from ? 'lost' : 'gained'} since ${day(p.start)}`}</strong>
<p style="margin:14px 0 0">${open ? `Next goal is ${kg(planned(p, dueDay(p, last.week + 1)))} kg on ${day(next, { weekday: 'long', day: 'numeric', month: 'short' })}.` : 'This plan is finished.'}</p></div>
<section><h2>Path to ${kg(p.goal)} kg</h2><svg id="chart" role="img" aria-label="Your weigh-ins against the planned weight. The same numbers are in the table below."></svg><div id="tip" class="soft">Tap the chart to read a week.</div></section>
${keyPointList()}
<section><table><thead><tr><th>Week</th><th>Goal kg</th><th>You kg</th><th>Daily kcal after</th></tr></thead><tbody>
${rows.map(r => `<tr><td>${r.w}, ${day(addDays(p.start, dueDay(p, r.w)))}</td><td>${kg(r.goal)}</td><td><b>${r.c ? kg(r.c.weight) : ''}</b></td><td>${r.c ? fmt(r.c.after) : ''}</td></tr>`).join('')}</tbody></table>
${p.checkins.length ? '<button id="undo" class="wide">Undo last weigh-in</button>' : ''}<button id="newgoal" class="wide">Set a new goal</button></section>`;
  if ($('undo')) $('undo').onclick = () => ask(`Remove the ${kg(last.weight)} kg weigh-in? Your limit goes back to ${fmt(last.before)} kcal, and you can enter it again on Today.`, 'Remove', () => { db.plan = undoWeighIn(p); result = null; save(); render(); });
  $('newgoal').onclick = () => { editing = 'goal'; render(); };
  drawChart();
}
function drawChart() {
  const svg = $('chart'); if (!svg) return;
  const p = db.plan, W = svg.clientWidth, H = 250, L = 38, R = 44, T = 16, B = 28;
  const pts = [{ week: 0, date: p.start, weight: p.from }, ...p.checkins];
  const all = [...pts.map(c => c.weight), p.goal], lo = Math.floor(Math.min(...all) - 0.5), hi = Math.ceil(Math.max(...all) + 0.5);
  const total = dueDay(p, p.weeks) / 7, x = w => L + (W - L - R) * Math.min(w / total, 1), y = v => T + (H - T - B) * (hi - v) / (hi - lo);
  const wk = c => c.week && daysBetween(p.start, c.date) / 7, step = Math.ceil((hi - lo) / 4), ticks = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  const every = Math.ceil(p.weeks / 8), end = pts.at(-1);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')
    + Array.from({ length: Math.floor(total) + 1 }, (_, i) => i).filter(i => i % every === 0).map(i => `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i ? i : 'Start'}</text>`).join('')
    + `<line x1="${x(0)}" y1="${y(p.from)}" x2="${x(total)}" y2="${y(p.goal)}" stroke="var(--soft)" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/><text x="${W - R + 8}" y="${y(p.goal) + 4}">Goal</text>`
    + `<polyline points="${pts.map(c => `${x(wk(c))},${y(c.weight)}`).join(' ')}" fill="none" stroke="var(--mark)" stroke-width="2.5" stroke-linejoin="round"/>`
    + pts.map(c => `<circle cx="${x(wk(c))}" cy="${y(c.weight)}" r="5" fill="var(--mark)" stroke="var(--bg)" stroke-width="2"/>`).join('')
    + (end.week && end.week < p.weeks ? `<text x="${x(wk(end)) + 2}" y="${Math.min(y(end.weight) + 22, H - B - 4)}" text-anchor="middle" style="fill:var(--ink);font-weight:700">You</text>` : '')
    + `<line id="cross" y1="${T}" y2="${H - B}" stroke="var(--ink)" visibility="hidden"/>`;
  svg.onpointermove = svg.onpointerdown = e => {
    const w = clamp(Math.round((e.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * total), 0, p.weeks), at = x(dueDay(p, w) / 7), c = pts.find(c => c.week === w);
    $('cross').setAttribute('x1', at); $('cross').setAttribute('x2', at); $('cross').setAttribute('visibility', 'visible');
    $('tip').textContent = `${w ? 'Week ' + w : 'Start'}: goal ${kg(planned(p, dueDay(p, w)))} kg${c ? `, you ${kg(c.weight)} kg` : ''}`;
  };
}

/* ---------- more ---------- */
function moreView() {
  const p = db.person;
  $('view').innerHTML = `<div class="hero"><h1>More</h1><p>Everything you log stays on this phone.</p></div>
${remindersSection()}
<section><h2>Colors</h2><select id="theme" aria-label="Colors">${[['', 'Same as phone'], ['light', 'Light'], ['dark', 'Dark']].map(([v, n]) => `<option value="${v}" ${db.theme === v ? 'selected' : ''}>${n}</option>`).join('')}</select></section>
<section><h2>Backup</h2><p>${db.backedUp ? `Last backup ${day(db.backedUp)}.` : 'No backup yet.'} Deleting the app deletes your history, so save a copy now and then.</p>
${PREVIEW ? '<p class="soft">Backup works in the installed app, not in this preview.</p>' : '<button id="backup" class="main wide">Save a backup</button><label class="file wide" style="display:block">Restore a backup<input id="restore" type="file" accept=".json,application/json" hidden></label>'}</section>
<section><h2>About you</h2><form id="me" novalidate>${personFields(p)}<p class="err" id="err" role="alert"></p><button class="main wide">Save changes</button></form></section>
<section><details><summary>How the calories are worked out</summary>
<p>Your starting burn comes from the Mifflin-St Jeor formula (weight, height, age, sex) times your activity level. One kilo of body weight counts as ${fmt(KCAL_PER_KG)} kcal.</p>
<p>At each weigh-in the app compares you with that week's goal. Within ${ON_TRACK_KG} kg, the limit stays. Lighter than the goal keeps or raises it, heavier keeps or lowers it, by at most ${MAX_STEP} kcal a week. If you log food on most days, it uses what you really ate to learn what you burn.</p>
<p>The limit never goes under ${fmt(MIN_LIMIT.female)} kcal for women or ${fmt(MIN_LIMIT.male)} for men. These are estimates, not medical advice, and they don't fit pregnancy or breastfeeding.</p></details></section>
<section><button id="wipe" class="wide">Erase everything</button></section>`;
  bindReminders();
  $('theme').onchange = e => { db.theme = e.target.value; save(); applyTheme(); };
  $('me').onsubmit = e => {
    e.preventDefault(); const n = readPerson($('me')), bad = personError(n);
    if (bad) { $('err').textContent = bad; return; }
    const w = lastPoint(db.plan).weight, d = maintenance(n, w) - maintenance(p, w), old = db.plan.limit;
    const limit = d ? Math.max(MIN_LIMIT[n.sex], round10(old + d)) : old;
    db.person = n; db.plan.burn += d; db.plan.limit = limit;
    // Keep the limit history in step, so today shows the new number.
    const c = db.plan.checkins.at(-1); if (c) c.after = limit; else db.plan.startLimit = limit;
    for (const k of db.plan.checkins) { k.burnBefore += d; k.before = Math.max(MIN_LIMIT[n.sex], round10(k.before + d)); }
    save(); render(); toast(limit !== old ? `Saved. Your daily limit is now ${fmt(limit)} kcal.` : 'Saved');
  };
  if ($('backup')) $('backup').onclick = backup;
  if ($('restore')) $('restore').onchange = restore;
  $('wipe').onclick = () => ask('Erase your goal, weigh-ins and food log from this phone? This cannot be undone.', 'Erase', () => { if (popupsOn()) popupsStop(); db = fresh(); skip = 0; draft = null; result = null; save(); shown = today(); go('today'); });
}
async function backup() {
  const copy = { ...db, backedUp: today() };
  const file = new File([JSON.stringify(copy)], `weight-backup-${today()}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
    db.backedUp = today(); save(); render();
  } catch (e) { if (e.name !== 'AbortError') toast('The backup could not be saved. Please try again.'); }
}
function validBackup(d) {
  const n = (...v) => v.every(Number.isFinite), date = s => /^\d{4}-\d\d-\d\d$/.test(s);
  const plan = p => n(p.from, p.goal, p.weeks, p.burn, p.limit, p.startLimit) && p.weeks >= 1 && p.weeks <= 104 && (p.days === undefined || (p.days >= 7 && p.days <= 728)) && date(p.start)
    && p.checkins.every(c => n(c.week, c.weight, c.target, c.before, c.after, c.burnBefore) && date(c.date));
  return d.v === 1 && !personError(d.person) && n(d.person.activity) && ACTIVITY[d.person.activity - 1] && MIN_LIMIT[d.person.sex] && plan(d.plan) && d.past.every(plan)
    && Object.entries(d.log).every(([k, l]) => date(k) && l.every(e => n(e.kcal) && typeof e.name === 'string'))
    && validWorkouts(d) && validReminders(d);
}
async function restore(e) {
  const f = e.target.files[0]; if (!f) return;
  let d = null; try { d = JSON.parse(await f.text()); if (!validBackup(d)) d = null; } catch { d = null; }
  e.target.value = '';
  if (!d) return toast('That file is not a backup from this app.');
  const put = () => { db = { ...fresh(), ...d }; result = null; save(); go('today'); toast('Backup restored'); };
  db.plan ? ask('Replace everything on this phone with the backup?', 'Replace', put) : put();
}

/* ---------- start ---------- */
const hostTheme = document.documentElement.dataset.theme || '';
function applyTheme() {
  const t = db.theme || hostTheme, root = document.documentElement;
  t ? root.dataset.theme = t : delete root.dataset.theme;
  const dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#393939' : '#edd3c0');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
function render() {
  applyTheme();
  const setup = !db.person || editing;
  $('tabs').hidden = setup;
  document.querySelectorAll('#tabs button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  !db.person || editing === 'goal' ? setupView() : editing ? splitView() : { today: todayView, workout: workoutView, weight: weightView, more: moreView }[tab]();
  if ($('skip')) $('skip').hidden = setup;
}
function go(t) { tab = t; shown = today(); picked = month = null; if ($('toast').lastChild?.textContent !== 'Update') $('toast').className = ''; render(); scrollTo(0, 0); }
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { if (tab !== b.dataset.tab) result = null; go(b.dataset.tab); });
addEventListener('resize', () => drawChart());
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (!db.person) render(); });
addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (today() !== lastDate) { lastDate = today(); result = null; if (!editing) go('today'); }
  if (tab === 'today' && !editing && db.person && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) render(); // the 4-hour reminder may have changed
  reg?.update().catch(() => {});
});
let reg = null;
if (!PREVIEW && 'serviceWorker' in navigator) {
  const offer = w => toast('A new version is ready.', 'Update', () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('update'); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => {
    reg = r; if (r.waiting && navigator.serviceWorker.controller) offer(r.waiting);
    r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
  }).catch(() => {});
  if (db.plan) saveCopy(db).catch(() => {});
  if (SENDER && popupsOn()) connect().catch(() => {}); // keeps the address and time zone fresh
}
if (PREVIEW) {
  const box = document.createElement('div'); box.id = 'skip';
  box.innerHTML = '<button>Next day</button><button>Next week</button>';
  const jump = n => { skip += n; result = null; save(); go(tab); };
  box.firstChild.onclick = () => jump(1);
  box.lastChild.onclick = () => { const due = lastPoint(db.plan).week < db.plan.weeks ? daysBetween(today(), nextWeighDate(db.plan)) : 7; jump(due > 0 ? due : 7); };
  document.body.append(box);
}
render();
