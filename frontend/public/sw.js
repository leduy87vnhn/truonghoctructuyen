self.addEventListener('push', event => {
  const data = event.data?.json() || {};
  event.waitUntil(self.registration.showNotification(data.title || 'Lớp Học Trực Tuyến', { body: data.body || '', icon: '/icon-192.png', badge: '/icon-96.png', data: { url: data.url || '/notifications' } }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { const target = new URL(event.notification.data?.url || '/', self.location.origin).href; const open = list.find(x => x.url === target); return open ? open.focus() : clients.openWindow(target); }));
});
