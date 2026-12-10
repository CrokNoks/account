export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Abonnements de l'utilisateur connecté (client avec son jeton, RLS). */
export abstract class PushSubscriptionRepository {
  abstract subscribe(subscription: PushSubscriptionKeys): Promise<void>;
  abstract unsubscribe(endpoint: string): Promise<void>;
}
