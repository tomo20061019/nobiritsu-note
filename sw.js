/* 中身を更新したら V を変える */
const V = 'note-v13', CORE = ['./', './index.html', './app.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('note-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url); if (q.method !== 'GET') return;
  const font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (u.origin !== location.origin && !font) return;
  const keep = r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); e.waitUntil(caches.open(V).then(x => x.put(q, c))); } return r; };
  if (font) e.respondWith(caches.match(q).then(m => m || fetch(q).then(keep)));
  else e.respondWith(fetch(q).then(keep).catch(async () => (await caches.match(q, { ignoreSearch: true })) || (q.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
