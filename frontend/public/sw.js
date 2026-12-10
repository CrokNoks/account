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

// Ouvre /transactions sans jamais lever : focus d'abord (l'activation utilisateur
// ne survit pas aux await), navigate si la fenêtre sait le faire, sinon openWindow.
async function openTransactions() {
  const target = new URL('/transactions', self.location.origin).href;
  let windows = [];
  try {
    windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  } catch {
    windows = [];
  }
  const client = windows.find((c) => c.url && c.url.startsWith(self.location.origin)) || windows[0];
  if (client) {
    let focused = true;
    try {
      await client.focus();
    } catch {
      focused = false;
    }
    if (focused && 'navigate' in client) {
      try {
        await client.navigate(target);
        return;
      } catch {
        // client non contrôlé : navigate refusé, repli ci-dessous
      }
    }
  }
  try {
    await self.clients.openWindow(target);
  } catch {
    // rien de plus à tenter
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openTransactions());
});
