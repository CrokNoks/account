export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** `expired` : le service push ne connaît plus l'abonnement (404/410). Les autres erreurs sont levées. */
export abstract class PushSender {
  abstract send(
    target: PushTarget,
    payload: { type: 'reminder' },
  ): Promise<'sent' | 'expired'>;
}
