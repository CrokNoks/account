import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import { extractPeriodSwitch } from '../model/period-switch';

export interface CreateTransactionCommand {
  accountId: string;
  categoryId: string | null;
  date: string;
  description: string;
  amount: string;
  notes?: string | null;
  metadata?: Record<string, unknown> | null;
  reconciled?: boolean;
  pending?: boolean;
  tagIds?: string[];
  /** Récurrente réglée par la transaction (le serveur pose le lien et l'échéance). */
  recurringId?: string;
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (command: CreateTransactionCommand) => {
      const { accountId, ...body } = command;
      const { data } = await apiClient.post(`/${accountId}/transactions`, body);
      return data;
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
