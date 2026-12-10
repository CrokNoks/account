import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import { undeclaredSubscriptionsKey } from './use-undeclared-subscriptions';

interface IgnoreSubscriptionPayload {
  accountId: string;
  normalizedLabel: string;
  amount: string;
}

export function useIgnoreSubscription() {
  const queryClient = useQueryClient();

  return useMutation({
    meta: { skipGlobalErrorToast: true }, // l'appelant gère l'erreur
    mutationFn: async ({ accountId, normalizedLabel, amount }: IgnoreSubscriptionPayload) => {
      const { data } = await apiClient.post(`/${accountId}/reporting/subscriptions/ignore`, {
        normalizedLabel,
        amount,
      });
      return data;
    },
    onSuccess: (_, { accountId }) => {
      queryClient.invalidateQueries({ queryKey: undeclaredSubscriptionsKey(accountId) });
    },
  });
}
