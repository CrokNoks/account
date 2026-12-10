import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import { Transaction } from '../model/types';
import { extractPeriodSwitch } from '../model/period-switch';

/** `recurringId` : absent = rattachement inchangé, `null` = détacher, identifiant = rattacher. */
export type UpdateTransactionData = Partial<Transaction> & { recurringId?: string | null };

export function useUpdateTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ accountId, id, data }: { accountId: string, id: string, data: UpdateTransactionData }) => {
      const { data: result } = await apiClient.patch(`/${accountId}/transactions/${id}`, data);
      return result;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['transactions', variables.accountId] });
      queryClient.invalidateQueries({ queryKey: ['reporting'] });
      queryClient.invalidateQueries({ queryKey: ['anomalies', variables.accountId] });
      // Une bascule de période (déclencheur) change aussi les périodes et le budget affichés.
      if (extractPeriodSwitch(data)) {
        queryClient.invalidateQueries({ queryKey: ['periods', variables.accountId] });
      }
    },
  });
}
