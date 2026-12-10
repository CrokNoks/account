import { WebPushSender } from './web-push.sender';

describe('WebPushSender', () => {
  it('traite des clés invalides (refusées avant tout envoi HTTP) comme un abonnement expiré', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const keys = (
      require('web-push') as typeof import('web-push')
    ).generateVAPIDKeys();
    const sender = new WebPushSender({
      subject: 'mailto:test@example.com',
      ...keys,
    });
    await expect(
      sender.send(
        {
          endpoint: 'https://fcm.googleapis.com/x',
          p256dh: 'bad',
          auth: 'bad',
        },
        { type: 'reminder' },
      ),
    ).resolves.toBe('expired');
  });
});
