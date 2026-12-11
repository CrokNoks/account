import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import type { WhatIfNext } from '@/features/reporting/model/types';
import type { SavedBudget } from '../model/budget-draft';
import { SIMULATION_DEBOUNCE_MS, useDebounced } from './use-forecast-simulation';

const toBody = (budgets: SavedBudget[]) => budgets.map((b) => ({ categoryId: b.categoryId, amount: b.amountAllocated }));

/**
 * Période suivante simulée (lecture seule). `activeBudgets` / `nextBudgets` : null = clé absente de la requête
 * (enregistrés pour l'active, défauts pour la suivante) ; `[]` = aucun budget : les deux cas sont distincts.
 */
export function useWhatIfNext(params: {
  accountId: string | null;
  periodId: string | null;
  activeBudgets: SavedBudget[] | null;
  nextBudgets: SavedBudget[] | null;
  enabled: boolean;
}) {
  const { accountId, periodId, activeBudgets, nextBudgets, enabled } = params;
  const key = JSON.stringify({
    ...(activeBudgets === null ? {} : { activeBudgets: toBody(activeBudgets) }),
    ...(nextBudgets === null ? {} : { nextBudgets: toBody(nextBudgets) }),
  });
  const debouncedKey = useDebounced(key, SIMULATION_DEBOUNCE_MS);
  const query = useQuery<WhatIfNext>({
    queryKey: ['reporting', 'what-if-next', accountId, periodId, debouncedKey],
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.post(`/${accountId}/periods/${periodId}/reporting/what-if-next`, JSON.parse(debouncedKey), { signal });
      return data;
    },
    enabled: enabled && debouncedKey === key && !!accountId && !!periodId,
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: false,
  });
  return {
    data: query.data,
    isError: query.isError,
    isStale: debouncedKey !== key || query.isFetching || query.isPlaceholderData,
  };
}
