import { useMutation } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/api-client';
import type { VoiceAnalysis } from '../model/voice-entry';

export type SpokenRefusalReason =
  | 'empty_phrase'
  | 'no_amount'
  | 'multiple_amounts'
  | 'invalid_amount'
  | 'zero_amount'
  | 'amount_too_large';

export type SpokenAnalysisResult =
  | ({ status: 'ok' } & VoiceAnalysis)
  | { status: 'refused'; reason: SpokenRefusalReason };

/**
 * Analyse d'une phrase dictée ou tapée : rien n'est créé. `accountId` ne sert qu'à
 * porter l'URL (la route lit tous les comptes visibles pour reconnaître un compte cité).
 */
export function useAnalyzeSpokenExpense() {
  return useMutation({
    mutationFn: async ({ accountId, phrase }: { accountId: string; phrase: string }) => {
      const { data } = await apiClient.post(`/${accountId}/transactions/analyze-spoken`, { phrase });
      return data as SpokenAnalysisResult;
    },
    meta: { skipGlobalErrorToast: true }, // l'écran affiche lui-même l'échec
  });
}
