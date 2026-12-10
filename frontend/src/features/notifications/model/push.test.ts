import { describe, expect, it } from 'vitest';
import { toSubscriptionPayload, urlBase64ToUint8Array } from './push';

describe('urlBase64ToUint8Array', () => {
  it('décode du base64 url-safe sans remplissage', () => {
    // "hello?>" en base64 url-safe : aGVsbG8_Pg
    expect(Array.from(urlBase64ToUint8Array('aGVsbG8_Pg'))).toEqual([...'hello?>'].map((c) => c.charCodeAt(0)));
  });
});

describe('toSubscriptionPayload', () => {
  it('reprend endpoint et clés de l’abonnement', () => {
    const subscription = {
      toJSON: () => ({ endpoint: 'https://push.example/x', keys: { p256dh: 'p', auth: 'a' } }),
    } as unknown as PushSubscription;
    expect(toSubscriptionPayload(subscription)).toEqual({
      endpoint: 'https://push.example/x',
      keys: { p256dh: 'p', auth: 'a' },
    });
  });

  it('refuse un abonnement sans clés', () => {
    const subscription = { toJSON: () => ({ endpoint: 'https://push.example/x' }) } as unknown as PushSubscription;
    expect(() => toSubscriptionPayload(subscription)).toThrow();
  });
});
