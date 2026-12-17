import { generateVAPIDKeys } from 'web-push';
import { WebPushSender } from './web-push.sender';

describe('WebPushSender', () => {
  it('traite des clés invalides (refusées avant tout envoi HTTP) comme un abonnement expiré', async () => {
    const keys = generateVAPIDKeys();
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
