// Daily list, key points, and reminders through the phone's calendar. Uses the helpers in app.js.
const clock = h => `${String(h).padStart(2, '0')}:00`;
const remindHours = () => [0, 4, 8, 12].map(n => db.firstHour + n);

// The reminder for this moment. `again` moves on to another one when you ask for it.
let again = 0;
function slotNow() {
  const h = new Date().getHours();
  return dayNo(today()) * 4 + clamp(Math.floor((h - db.firstHour) / 4), 0, 3);
}
function habitCard() {
  if (!db.habits.length) return '<div class="note"><h2>Reminders</h2><p>Add the things you want to be reminded of. The app picks one at random every 4 hours.</p><button id="tolist" class="wide">Make your list</button></div>';
  const h = randomPick(db.habits, slotNow() + again), done = (db.ticks[today()] || []).includes(h.id);
  return `<div class="note"><h2>Remember now</h2><p class="now-item">${esc(h.name)}</p><div class="row"><button id="hdone" class="${done ? '' : 'main'}" data-id="${Number(h.id)}">${done ? 'Done today. Undo' : 'Done'}</button>${db.habits.length > 1 ? '<button id="hnext">Another one</button>' : ''}</div></div>`;
}
function bindHabits() {
  const redraw = () => { const y = scrollY; render(); scrollTo(0, y); };
  if ($('tolist')) $('tolist').onclick = () => go('more');
  if ($('hnext')) $('hnext').onclick = () => { again++; redraw(); };
  if ($('hdone')) $('hdone').onclick = () => {
    const id = +$('hdone').dataset.id, t = db.ticks[today()] || [];
    db.ticks[today()] = t.includes(id) ? t.filter(x => x !== id) : [...t, id]; save(); redraw();
  };
  if ($('seen')) $('seen').onclick = () => { db.seen.push(...keyPoints(db.plan, db.workouts).filter(k => k.done).map(k => k.key)); db.seen = [...new Set(db.seen)]; save(); render(); };
}

function reachedNote() {
  const fresh = keyPoints(db.plan, db.workouts).filter(k => k.done && !db.seen.includes(k.key));
  return fresh.length ? `<div class="note" role="status"><h2>Key point reached</h2><p>${fresh.map(k => k.name + (k.kg ? `, ${kg(k.kg)} kg` : '')).join('. ')}.</p><button id="seen">Got it</button></div>` : '';
}
function keyPointList() {
  return `<section><h2>Key points</h2><ul>${keyPoints(db.plan, db.workouts).map(k => `<li class="${k.done ? 'ok' : ''}"><span>${k.name}${k.kg ? `, ${kg(k.kg)} kg` : ''}</span><b>${k.date ? (k.done ? '' : 'Planned ') + day(k.date) : `${k.workouts} so far`}</b></li>`).join('')}</ul></section>`;
}

function remindersSection() {
  const first = db.firstHour, hours = remindHours(), iPhone = /iPhone|iPad/.test(navigator.userAgent);
  const file = `reminders-${String(first).padStart(2, '0')}.ics`;
  const google = h => 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: 'Wellness check-in', details: 'Did you do your workout today? Open Wellness to see your reminder.',
    dates: `${today().replaceAll('-', '')}T${clock(h).replace(':', '')}00/${today().replaceAll('-', '')}T${clock(h).slice(0, 2)}1000`, recur: 'RRULE:FREQ=DAILY' });
  return `<section><h2>Your reminders</h2><p>Add anything you want to be reminded of. Every 4 hours Today shows one of them, picked at random.</p>
<ul>${db.habits.map((h, i) => `<li><span>${esc(h.name)}</span><button data-rm="${i}" aria-label="Remove ${esc(h.name)}">Remove</button></li>`).join('')}</ul>
<form id="addhabit" class="row" style="margin-top:10px"><input id="hname" placeholder="For example, drink water" aria-label="New item" maxlength="60" autocomplete="off"><button class="main" style="flex:none">Add</button></form></section>
<section><h2>Reminders every 4 hours</h2><p>Your phone's calendar does the reminding, so it works offline. The reminder only says "Wellness check-in". Open the app to see your workout and the reminder picked for that moment.</p>
<label>First reminder of the day<select id="hour">${[7, 8, 9, 10, 11].map(h => `<option value="${h}" ${h === first ? 'selected' : ''}>${clock(h)}, then ${[4, 8, 12].map(n => clock(h + n)).join(', ')}</option>`).join('')}</select></label>
${PREVIEW ? '<p class="soft">Adding them to your calendar works in the installed app, not in this preview.</p>'
    : iPhone ? `<a class="file" target="_blank" rel="noopener" href="${file}">Add all 4 to my calendar</a><button id="copyics" class="wide" style="margin-top:10px">Copy the link</button><p class="soft" style="margin-top:10px">Needs internet this one time. If nothing opens, copy the link and paste it into Safari.</p>`
    : `${hours.map(h => `<a class="file" target="_blank" rel="noopener" href="${esc(google(h))}">Add ${clock(h)} to Google Calendar</a>`).join('')}<p class="soft" style="margin-top:10px">Needs internet this one time. Press Save on each, and set its notification to "At time of event".</p>`}
<p class="soft">To change the times later, delete the old events from your calendar first.</p></section>`;
}
function bindReminders() {
  const at = act => { const y = scrollY; act(); save(); render(); scrollTo(0, y); };
  $('addhabit').onsubmit = e => { e.preventDefault(); const name = $('hname').value.trim(); if (name) at(() => db.habits.push({ id: db.habits.reduce((m, h) => Math.max(m, h.id), Date.now()) + 1, name })); };
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    const i = +b.dataset.rm; let gone; at(() => [gone] = db.habits.splice(i, 1));
    toast('Removed', 'Undo', () => at(() => db.habits.splice(i, 0, gone)));
  });
  $('hour').onchange = e => at(() => db.firstHour = +e.target.value);
  if ($('copyics')) $('copyics').onclick = () => navigator.clipboard.writeText(new URL(`reminders-${String(db.firstHour).padStart(2, '0')}.ics`, location.href).href).then(() => toast('Link copied'), () => toast('Could not copy the link.'));
}
function validReminders(d) {
  return (d.habits || []).every(h => Number.isFinite(h.id) && typeof h.name === 'string') && Object.values(d.ticks || {}).every(Array.isArray)
    && Array.isArray(d.seen || []) && (d.firstHour === undefined || [7, 8, 9, 10, 11].includes(d.firstHour));
}
