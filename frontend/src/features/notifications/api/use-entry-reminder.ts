import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '@/shared/api/api-client';
import { isPushSupported, toSubscriptionPayload, urlBase64ToUint8Array } from '../model/push';

export type ReminderStatus = 'loading' | 'unsupported' | 'denied' | 'off' | 'on';

const SW_URL = '/sw.js';

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(SW_URL);
  return registration ? registration.pushManager.getSubscription() : null;
}

/** Rappel de saisie de CET appareil : permission du navigateur, abonnement push, enregistrement côté API. */
export function useEntryReminder() {
  const [status, setStatus] = useState<ReminderStatus>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isPushSupported()) return setStatus('unsupported');
      if (Notification.permission === 'denied') return setStatus('denied');
      const subscription = await currentSubscription();
      if (!cancelled) setStatus(subscription ? 'on' : 'off');
    })().catch(() => !cancelled && setStatus('off'));
    return () => {
      cancelled = true;
    };
  }, []);

  const enable = useCallback(async () => {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const registration = await navigator.serviceWorker.register(SW_URL);
      await navigator.serviceWorker.ready;
      const { data } = await apiClient.get<{ publicKey: string }>('/notifications/public-key');
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(data.publicKey),
        }));
      await apiClient.post('/notifications/subscription', toSubscriptionPayload(subscription));
      setStatus('on');
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const subscription = await currentSubscription();
      if (subscription) {
        await apiClient.delete('/notifications/subscription', { data: { endpoint: subscription.endpoint } });
        await subscription.unsubscribe();
      }
      setStatus('off');
    } finally {
      setBusy(false);
    }
  }, []);

  return { status, busy, enable, disable };
}
