import * as webpush from 'web-push';
import { PushSender, PushTarget } from '../domain/push-sender.interface';

export class WebPushSender implements PushSender {
  constructor(vapid: {
    subject: string;
    publicKey: string;
    privateKey: string;
  }) {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  }

  async send(
    target: PushTarget,
    payload: { type: 'reminder' },
  ): Promise<'sent' | 'expired'> {
    try {
      await webpush.sendNotification(
        {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        JSON.stringify(payload),
        // Un rappel de 9 h n'a plus de sens le soir : le service push l'abandonne après 6 h.
        { TTL: 6 * 60 * 60 },
      );
      return 'sent';
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'expired';
      // Clés p256dh/auth invalides : web-push refuse avant tout envoi HTTP, l'abonnement est inutilisable.
      if (
        status === undefined &&
        error instanceof Error &&
        /^The subscription (p256dh|auth) value/.test(error.message)
      ) {
        return 'expired';
      }
      throw error;
    }
  }
}
