// Wakes the phones at reminder time. It stores each phone's push address and time zone, nothing else,
// and the wake-up is empty: the app on the phone decides what the pop-up says.
// The signing key is made here on first use and never leaves Cloudflare, so this code holds no secrets.
import { DurableObject } from 'cloudflare:workers';

const HOURS = [10, 14, 18, 22];
const APP = 'https://tsvetant.github.io';
const ABOUT = APP + '/wellness-tracker/'; // push services want a contact address for the sender
const MAX_PHONES = 20;
// Only real push services, so nobody can use this to send requests elsewhere.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;

const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const text64 = s => b64(new TextEncoder().encode(s));
const localHour = (zone, time) => +new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(time);

function readPhone(data) {
  try {
    const url = new URL(data.endpoint);
    if (url.protocol !== 'https:' || url.port || !PUSH_HOSTS.test(url.hostname) || data.endpoint.length > 1000) return null;
    localHour(data.zone, 0); // throws on an unknown time zone
    return { endpoint: url.href, zone: data.zone };
  } catch { return null; }
}

// One small store for the whole service.
export class Box extends DurableObject {
  async keys() {
    let k = await this.ctx.storage.get('keys');
    if (!k) await this.ctx.blockConcurrencyWhile(async () => {
      k = await this.ctx.storage.get('keys');
      if (k) return;
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      k = { priv: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)) };
      await this.ctx.storage.put('keys', k);
    });
    return k;
  }
  async publicKey() { return (await this.keys()).pub; }

  async add(phone) {
    const all = await this.ctx.storage.list({ prefix: 'phone:' });
    if (!all.has('phone:' + phone.endpoint) && all.size >= MAX_PHONES) return false;
    await this.ctx.storage.put('phone:' + phone.endpoint, phone.zone);
    return true;
  }
  async remove(endpoint) { await this.ctx.storage.delete('phone:' + endpoint); }
  async has(endpoint) { return (await this.ctx.storage.get('phone:' + endpoint)) !== undefined; }

  // Proof of who is sending. Apple asks for it to be reused rather than renewed for every push.
  async token(origin) {
    const now = Math.floor(Date.now() / 1000), saved = await this.ctx.storage.get('token:' + origin);
    if (saved && saved.exp > now + 3600) return saved.jwt;
    const { priv } = await this.keys(), exp = now + 12 * 3600;
    const key = await crypto.subtle.importKey('jwk', priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const body = text64('{"typ":"JWT","alg":"ES256"}') + '.' + text64(JSON.stringify({ aud: origin, exp, sub: ABOUT }));
    const jwt = body + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)));
    await this.ctx.storage.put('token:' + origin, { jwt, exp });
    return jwt;
  }
  async wake(endpoint) {
    const auth = `vapid t=${await this.token(new URL(endpoint).origin)}, k=${await this.publicKey()}`;
    // Kept for 3 hours if the phone is offline. A newer reminder replaces one that is still waiting.
    const r = await fetch(endpoint, { method: 'POST', headers: { Authorization: auth, TTL: '10800', Urgency: 'high', Topic: 'reminder' } });
    await r.body?.cancel();
    if (r.status === 404 || r.status === 410) await this.remove(endpoint); // the app was removed from that phone
    else if (!r.ok) console.warn('push refused', r.status);
    return r.status;
  }
  async wakeAll(time) {
    const all = await this.ctx.storage.list({ prefix: 'phone:' });
    const due = [...all].filter(([, zone]) => HOURS.includes(localHour(zone, time)));
    const done = await Promise.allSettled(due.map(([k]) => this.wake(k.slice(6))));
    for (const d of done) if (d.status === 'rejected') console.warn('push failed', String(d.reason));
    return due.length;
  }
}

export default {
  async fetch(request, env) {
    const headers = { 'Access-Control-Allow-Origin': APP, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST', 'Cache-Control': 'no-store', Vary: 'Origin' };
    const reply = (data, status = 200) => Response.json(data, { status, headers });
    const path = new URL(request.url).pathname, box = env.BOX.getByName('main');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method === 'GET' && path === '/') return reply({ service: 'Wellness reminders', working: true });
    if (request.method === 'GET' && path === '/key') return reply({ key: await box.publicKey() });
    if (request.method !== 'POST' || !['/on', '/off', '/test'].includes(path)) return reply({ error: 'not found' }, 404);
    const phone = readPhone(await request.json().catch(() => null));
    if (!phone) return reply({ error: 'bad request' }, 400);
    if (path === '/on') return await box.add(phone) ? reply({ ok: true }) : reply({ error: 'full' }, 409);
    if (path === '/off') { await box.remove(phone.endpoint); return reply({ ok: true }); }
    if (!await box.has(phone.endpoint)) return reply({ error: 'unknown phone' }, 404);
    const status = await box.wake(phone.endpoint);
    return reply({ ok: status >= 200 && status < 300, status });
  },
  async scheduled(event, env) { await env.BOX.getByName('main').wakeAll(event.scheduledTime); },
};
