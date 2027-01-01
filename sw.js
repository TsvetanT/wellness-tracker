// Keeps a full copy of the app on the phone. Change VERSION with every release.
const VERSION = '1.6.0';
importScripts('logic.js', 'notice.js');
const CACHE = 'weekly-weight-' + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'logic.js', 'exercises.js', 'workout.js', 'notice.js', 'push.js', 'reminders.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('weekly-weight-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});

// An empty wake-up from the reminder service. Every one must show something, or the phone withdraws the permission.
self.addEventListener('push', e => e.waitUntil((async () => {
  let n = { title: 'Wellness check-in', body: 'Open the app to see your day.' };
  try { n = noticeFor(await readCopy(), isoDate(), new Date().getHours()); } catch {}
  await self.registration.showNotification(n.title, { body: n.body, icon: 'icon-192.png', tag: 'reminder', renotify: true });
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus() : self.clients.openWindow('./')));
});
