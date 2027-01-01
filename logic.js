// All calorie and weight maths. Pure functions, no screen or storage code.
const KCAL_PER_KG = 7700;
const ACTIVITY = [
  { f: 1.2, name: 'Mostly sitting', hint: 'Desk job, little or no exercise' },
  { f: 1.375, name: 'Lightly active', hint: 'Exercise 1 to 3 days a week' },
  { f: 1.55, name: 'Active', hint: 'Exercise 3 to 5 days a week' },
  { f: 1.725, name: 'Very active', hint: 'Hard exercise 6 to 7 days a week' },
  { f: 1.9, name: 'Super active', hint: 'Physical job plus hard training' },
];
const ON_TRACK_KG = 0.2;   // closer than this to the week's goal counts as on track
const MAX_STEP = 150;      // largest change to the daily limit in one week
const LEARN = 0.25;        // how much one week's result changes the estimate of what you burn
const MIN_LIMIT = { male: 1500, female: 1200 };

const round10 = n => Math.round(n / 10) * 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// Dates are 'YYYY-MM-DD' in local time; day maths goes through UTC so clock changes don't matter.
const isoDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayNo = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const addDays = (s, n) => new Date((dayNo(s) + n) * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => dayNo(b) - dayNo(a);

// Mifflin-St Jeor resting calories times an activity factor.
function maintenance({ sex, age, height, activity }, kg) {
  return (10 * kg + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161)) * ACTIVITY[activity - 1].f;
}

// A plan runs for any number of days. `weeks` is its number of weigh-ins: one a week, and the last one
// on the goal date itself, 4 to 10 days after the one before. Plans saved before 1.4.0 have no `days`.
const span = p => p.days ?? p.weeks * 7;
const dueDay = (p, week) => week >= p.weeks ? span(p) : week * 7;
const planEnd = p => addDays(p.start, span(p));
// Planned weight a number of days into the plan: a straight line from start to goal.
const planned = (p, day) => p.from + (p.goal - p.from) * clamp(day / span(p), 0, 1);

// Problems with a plan. `block` stops it, otherwise it is only a warning.
function checkPlan(person, p) {
  const out = [], m = person.height / 100, pace = (p.from - p.goal) / (span(p) / 7);
  const lowest = Math.ceil(18.5 * m * m * 10) / 10;
  if (p.goal < p.from && p.goal < lowest)
    out.push({ block: true, text: `${p.goal} kg is under the healthy range for your height. The lowest goal is ${lowest} kg.` });
  const maxPace = pace > 0 ? Math.min(1, p.from * 0.01) : 0.5;
  const room = maintenance(person, p.from) - MIN_LIMIT[person.sex];
  const maxByFood = pace > 0 ? room * 7 / KCAL_PER_KG : Infinity;
  const safe = Math.min(maxPace, maxByFood);
  if (pace !== 0 && Math.abs(pace) > safe + 1e-9 && !out.length) {
    const need = safe > 0.05 ? Math.ceil(Math.abs(p.from - p.goal) / safe - 1e-9) : null;
    const usable = need && need <= 104 ? need : null;
    out.push({ weeks: usable, text:
      maxByFood < maxPace && pace > 0
        ? `This needs fewer than ${MIN_LIMIT[person.sex]} kcal a day, which is the lowest the app will set.`
        : `${Math.abs(pace).toFixed(2)} kg a week is faster than usually advised.` });
  }
  return out;
}

// `learned` is how far your real burn was from the formula in an earlier plan.
const startPlan = (person, { from, goal, weeks, days = weeks * 7, start }, learned = 0) => {
  const burn = maintenance(person, from) + learned;
  const limit = Math.max(MIN_LIMIT[person.sex], round10(burn - (from - goal) * KCAL_PER_KG / days));
  return { from, goal, days, weeks: Math.max(1, Math.round(days / 7)), start, burn, startLimit: limit, limit, checkins: [] };
};

const lastPoint = p => p.checkins.at(-1) || { week: 0, date: p.start, weight: p.from };
// Which weekly weigh-in `date` belongs to. It opens one day early. 0 = nothing to log yet.
function weighWeek(p, date) {
  const day = daysBetween(p.start, date) + 1;
  const w = day >= span(p) ? p.weeks : Math.min(p.weeks - 1, Math.floor(day / 7));
  return w > lastPoint(p).week ? w : 0;
}
const nextWeighDate = p => addDays(p.start, dueDay(p, lastPoint(p).week + 1));

// One weigh-in: compare with the goal for that week and set the next daily limit.
// `eaten` is the average logged calories, or null if too few days were logged.
function weighIn(person, p, { weight, date, eaten = null }) {
  const prev = lastPoint(p), week = weighWeek(p, date);
  const day = daysBetween(p.start, date), days = Math.max(1, daysBetween(prev.date, date));
  const target = planned(p, Math.max(dueDay(p, week), day > dueDay(p, week) + 1 ? day : 0));
  const gap = weight - target; // above zero = heavier than planned

  // What this week says you really burn, blended in slowly since early changes are partly water.
  const seen = (eaten ?? p.limit) - (weight - prev.weight) * KCAL_PER_KG / days;
  const guess = maintenance(person, weight);
  const burn = clamp(p.burn + LEARN * (seen - p.burn), guess * 0.75, guess * 1.25);

  const daysLeft = Math.max(7, span(p) - day);
  const ideal = burn - (weight - p.goal) * KCAL_PER_KG / daysLeft;
  let change = clamp(ideal - p.limit, -MAX_STEP, MAX_STEP);
  if (Math.abs(gap) <= ON_TRACK_KG) change = 0;
  else if (gap > 0) change = Math.min(0, change);  // over the goal: never add
  else change = Math.max(0, change);               // under the goal: never cut
  const floor = MIN_LIMIT[person.sex];
  const limit = Math.max(floor, round10(p.limit + change));
  const entry = { week, date, weight, target: Math.round(target * 100) / 100, eaten,
    before: p.limit, after: limit, burnBefore: p.burn, atFloor: gap > ON_TRACK_KG && limit === floor };
  return { ...p, burn, limit, checkins: [...p.checkins, entry] };
}

function undoWeighIn(p) {
  const c = p.checkins.at(-1);
  if (!c) return p;
  const checkins = p.checkins.slice(0, -1), back = { ...p, burn: c.burnBefore, limit: c.before, checkins };
  // `before` may have moved since, if the profile was edited, so keep the history in step.
  if (checkins.length) checkins[checkins.length - 1] = { ...checkins.at(-1), after: c.before };
  else back.startLimit = c.before;
  return back;
}

// Average of logged days since the last weigh-in. Half-logged days are ignored; needs 5 good days in 7.
function averageEaten(log, p, date) {
  const prev = lastPoint(p).date, n = daysBetween(prev, date), sums = [];
  for (let i = 0; i < n; i++) {
    const s = (log[addDays(prev, i)] || []).reduce((a, e) => a + e.kcal, 0);
    if (s >= p.limit * 0.5) sums.push(s);
  }
  return n && sums.length / n >= 5 / 7 - 1e-9 ? Math.round(sums.reduce((a, b) => a + b, 0) / sums.length) : null;
}

/* ---------- workout split ----------
   split = { anchor: { date, idx }, days: [{ id, items: [names] }] }. A day with no exercises is a rest day.
   workouts[date] = { n, items, done, finished, skipped, moved }. Rest days pass by themselves; a workout
   that was neither finished nor skipped stays next in line, so the rest of the split moves with it. */
function splitDays(split, workouts, today) { // what happened on each date from the anchor up to yesterday, and the split day due now
  let idx = split.anchor.idx; const past = {};
  for (let d = split.anchor.date; d < today; d = addDays(d, 1)) {
    const rest = !split.days[idx].items.length, w = workouts[d], passed = rest || w?.finished || w?.skipped;
    past[d] = { idx, rest, missed: !passed };
    if (passed) idx = (idx + 1) % split.days.length;
  }
  const from = split.anchor.date > today ? split.anchor.date : today;
  return { past, idx, from: workouts[from]?.moved ? addDays(from, 1) : from }; // "not today" pushes everything by a day
}
// The split day planned for a date from today on, or null before the split starts.
function plannedDay(split, workouts, today, date) {
  const { idx, from } = splitDays(split, workouts, today);
  return date < from ? null : (idx + daysBetween(from, date)) % split.days.length;
}
// Replace the days of a split without losing your place in it.
function changeSplit(split, workouts, today, days) {
  const { idx, from } = splitDays(split, workouts, today), closed = workouts[today]?.finished || workouts[today]?.skipped;
  const order = split.days.map((_, i) => split.days[(idx + (closed ? 1 : 0) + i) % split.days.length].id);
  const next = order.map(id => days.findIndex(d => d.id === id)).find(i => i >= 0) ?? 0;
  return { anchor: { date: closed ? addDays(today, 1) : from, idx: next }, days };
}

// Key points: quarters of the way to the goal weight, and workout counts.
function keyPoints(p, workouts) {
  const out = [], down = p.goal < p.from, total = Math.abs(p.goal - p.from);
  if (total >= 1) for (const [q, name] of [[0.25, 'A quarter of the way'], [0.5, 'Halfway'], [0.75, 'Three quarters'], [1, 'Goal weight']]) {
    const kg = p.from + (p.goal - p.from) * q, hit = p.checkins.find(c => down ? c.weight <= kg + 1e-9 : c.weight >= kg - 1e-9);
    out.push({ key: `${p.start}:${p.goal}:${q}`, name, kg, date: hit ? hit.date : addDays(p.start, Math.round(span(p) * q)), done: !!hit });
  }
  const dates = Object.keys(workouts).filter(d => workouts[d].finished).sort();
  for (const n of [1, 10, 25, 50, 100, 200, 365]) {
    const done = dates.length >= n;
    out.push({ key: `w${n}`, name: n === 1 ? 'First workout' : `${n} workouts`, workouts: dates.length, date: done ? dates[n - 1] : null, done });
    if (!done) break;
  }
  return out;
}

// One item from a list for each 4-hour slot. The order is shuffled, and every item comes up once before any repeats.
function randomPick(list, slot) {
  const n = list.length, round = Math.floor(slot / n), order = [...list];
  let s = (round * 48271 + 12345) % 2147483647;
  for (let i = n - 1; i > 0; i--) { s = s * 16807 % 2147483647; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  return order[slot % n];
}

if (typeof module !== 'undefined') module.exports = { maintenance, planned, checkPlan, startPlan, weighWeek, nextWeighDate, weighIn, undoWeighIn, averageEaten, addDays, daysBetween, isoDate, planEnd, dueDay, splitDays, plannedDay, changeSplit, keyPoints, randomPick };
