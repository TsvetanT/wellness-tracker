// What a pop-up says. Used by the app and by the service worker, which wakes up without the app.
const HOURS = [10, 14, 18, 22];
const slotOf = h => Math.max(0, HOURS.findLastIndex(x => x <= h));
const slotNumber = (date, h) => dayNo(date) * 4 + slotOf(h);

function noticeFor(db, date, hour) {
  const other = { title: 'Wellness check-in', body: 'Open the app to see your day.' };
  if (!db?.person || !db.plan) return other;
  const slot = slotOf(hour), p = db.plan, week = weighWeek(p, date);
  if (slot === 0 && week) return { title: 'Weigh-in day', body: `This week's goal is ${planned(p, dueDay(p, week)).toFixed(1)} kg. Log your weight in the app.` };
  const habits = db.habits || [], pick = habits.length ? randomPick(habits, slotNumber(date, hour)).name : '';
  const w = (db.workouts || {})[date], n = db.split && !(w && (w.finished || w.skipped || w.moved)) ? plannedDay(db.split, db.workouts, date, date) : null;
  const items = n === null ? [] : db.split.days[n].items;
  if (items.length && (slot >= 2 || !pick)) return slot >= 2
    ? { title: 'Did you do your workout today?', body: `Day ${n + 1}: ${items.join(', ')}. Tick it, or it moves to tomorrow.` }
    : { title: `Today is day ${n + 1}`, body: items.join(', ') };
  return pick ? { title: 'Remember', body: pick } : other;
}

// A copy of the data that the service worker can read. It stays on this phone like the original.
function openCopy() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('wellness', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('copy');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function saveCopy(data) {
  const d = await openCopy();
  await new Promise((ok, no) => { const t = d.transaction('copy', 'readwrite'); t.objectStore('copy').put(data, 'db'); t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
  d.close();
}
async function readCopy() {
  const d = await openCopy();
  const data = await new Promise((ok, no) => { const r = d.transaction('copy').objectStore('copy').get('db'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  d.close(); return data;
}
if (typeof module !== 'undefined') module.exports = { noticeFor };
