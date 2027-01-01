// Turning pop-ups on and off. The sender only learns this phone's push address and time zone.
const SENDER = window.SENDER ?? ''; // address of the reminder service, empty until it is set up
const PUSH_KEY = 'wellness-popups';
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const popupsOn = () => { try { return localStorage.getItem(PUSH_KEY) === 'on' && canPush() && Notification.permission === 'granted'; } catch { return false; } };

async function tell(path, sub) {
  const r = await fetch(SENDER + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
  if (!r.ok) throw new Error(`sender ${r.status}`);
  return r.json();
}
// Get this phone's push address, making a new one if it was lost, and hand it to the sender.
async function connect() {
  const ready = await navigator.serviceWorker.ready;
  const { key } = await (await fetch(SENDER + '/key')).json();
  const opts = { userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)) };
  let sub;
  try { sub = await ready.pushManager.subscribe(opts); }
  catch { await (await ready.pushManager.getSubscription())?.unsubscribe(); sub = await ready.pushManager.subscribe(opts); }
  await tell('/on', sub); return sub;
}
async function popupsStart() {
  const permission = await Notification.requestPermission(); // must come first, straight from the tap
  if (permission !== 'granted') return toast('Notifications are not allowed. Turn them on for this app in the phone settings.');
  toast('Turning on...');
  try { await connect(); localStorage.setItem(PUSH_KEY, 'on'); await saveCopy(db); toast('Pop-ups are on. Send a test to see one.'); }
  catch (e) { console.warn(e); toast('That did not work. Check the internet connection and try again.'); }
  keepPlace();
}
async function popupsStop() {
  try { localStorage.removeItem(PUSH_KEY); } catch {}
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await sub.unsubscribe(); await tell('/off', sub); } // once unsubscribed, nothing arrives even if the sender is offline
  } catch (e) { console.warn(e); }
}
const keepPlace = () => { const y = scrollY; render(); scrollTo(0, y); };

function popupSection() {
  const title = '<section><h2>Pop-ups at 10:00, 14:00, 18:00 and 22:00</h2>';
  const iPhone = /iPhone|iPad/.test(navigator.userAgent);
  if (popupsOn()) return `${title}<p>On. The phone needs internet at those times. If you added the calendar reminders before, delete them so you don't get both.</p><div class="row"><button id="ptest" class="main">Send a test</button><button id="poff">Turn off</button></div></section>`;
  if (!canPush()) return `${title}<p>${iPhone ? 'Open the app from its Home Screen icon to turn these on. They need iOS 16.4 or newer.' : 'This browser can\'t show pop-ups. Use the installed app in Chrome.'}</p></section>`;
  if (Notification.permission === 'denied') return `${title}<p>Notifications are blocked for this app. Allow them in the phone settings, then come back here.</p></section>`;
  return `${title}<p>The app asks about your workout or shows a reminder from your list. Your data stays on this phone. The reminder service only gets an anonymous address and your time zone.</p><button id="pon" class="main wide">Turn on reminders</button></section>`;
}
function bindPopups() {
  if ($('pon')) $('pon').onclick = popupsStart;
  if ($('poff')) $('poff').onclick = async () => { await popupsStop(); toast('Pop-ups are off'); keepPlace(); };
  if ($('ptest')) $('ptest').onclick = async () => {
    toast('Sending...');
    try { const sub = await connect(), r = await tell('/test', sub); toast(r.ok ? 'Sent. It should show in a few seconds.' : `The push service refused it (${r.status}).`); }
    catch (e) { console.warn(e); toast('That did not work. Check the internet connection and try again.'); }
  };
}
