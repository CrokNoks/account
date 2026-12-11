import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import type { WhatIfCurve } from '@/features/reporting/model/types';
import type { SavedBudget } from '../model/budget-draft';

/**
 * Courbe du solde À venir (budgets enregistrés, et simulés si `budgets` est fourni). Lecture seule.
 * `budgets` = null : seule la courbe enregistrée est demandée.
 */
export function useWhatIfCurve(params: { accountId: string | null; periodId: string | null; budgets: SavedBudget[] | null }) {
  const { accountId, periodId, budgets } = params;
  const query = useQuery<WhatIfCurve>({
    queryKey: ['reporting', 'what-if-curve', accountId, periodId, budgets === null ? null : JSON.stringify(budgets)],
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.post(
        `/${accountId}/periods/${periodId}/reporting/what-if-curve`,
        budgets === null ? {} : { budgets },
        { signal },
      );
      return data;
    },
    enabled: !!accountId && !!periodId,
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: false,
  });
  return { data: query.data, isError: query.isError, isStale: query.isPlaceholderData || query.isFetching };
}
