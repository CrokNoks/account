import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import { PeriodProjection } from '../model/types';

export function usePeriodProjection(accountId: string | null, periodId: string | null) {
  return useQuery<PeriodProjection>({
    queryKey: ['reporting', 'period-projection', accountId, periodId],
    queryFn: async () => {
      if (!accountId || !periodId) throw new Error('Missing accountId or periodId');
      const { data } = await apiClient.get(`/${accountId}/periods/${periodId}/reporting/projection`);
      return data;
    },
    enabled: !!accountId && !!periodId,
  });
}
