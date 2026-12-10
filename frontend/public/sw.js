// Service worker : rappel de saisie (Web Push). Aucun cache, aucune interception réseau.
const TEXTS = {
  fr: { title: 'Account', body: 'Rien saisi depuis hier : pensez à noter vos transactions.' },
  en: { title: 'Account', body: 'Nothing entered since yesterday: remember to add your transactions.' },
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  const lang = (self.navigator.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
  const { title, body } = TEXTS[lang];
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/piggy-bank.svg',
      tag: 'entry-reminder',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = new URL('/transactions', self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('navigate' in client) {
          await client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});
