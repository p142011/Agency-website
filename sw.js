'use strict';
/* Cutline Studio service worker: sirf push notifications (koi caching nahi) */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Cutline Studio', {
    body:d.body || 'You have a new update.', tag:d.tag, renotify:!!d.tag, vibrate:[200, 100, 200], data:{ url:d.url || './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type:'window' })).find(c => new URL(c.url).pathname === url.pathname);
    if (open) { await open.focus(); open.postMessage({ openUrl:url.href }); }
    else await self.clients.openWindow(url.href);
  })());
});
