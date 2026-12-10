import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import { UndeclaredSubscription } from '../model/types';

export const undeclaredSubscriptionsKey = (accountId: string | null) =>
  ['undeclared-subscriptions', accountId] as const;

/** `accountId` nul : rien n'est lu (compte en lecture seule ou aucun compte actif). */
export function useUndeclaredSubscriptions(accountId: string | null) {
  return useQuery<UndeclaredSubscription[]>({
    queryKey: undeclaredSubscriptionsKey(accountId),
    queryFn: async () => {
      const { data } = await apiClient.get(`/${accountId}/reporting/subscriptions`);
      return data;
    },
    enabled: !!accountId,
    staleTime: 5 * 60 * 1000,
  });
}
