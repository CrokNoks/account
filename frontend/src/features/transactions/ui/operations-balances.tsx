'use client';

import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { FigureTile } from '@/components/ui/figure-tile';
import { usePresentAmount } from '@/features/reporting/lib/signed-amount';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { useReportingStats } from '@/features/reporting/api/use-reporting-stats';

/**
 * Soldes de tête de l'écran Opérations : en banque, à venir et reste à pointer de la période choisie,
 * lus dans les stats (jamais recalculés ici). Ils ne suivent pas les filtres de la liste.
 * Sans période : une explication à la place.
 */
export function OperationsBalances({ hasPeriod }: { hasPeriod: boolean }) {
  const present = usePresentAmount();
  const t = useTranslations('Transactions.balances');
  const { activeAccountId, activePeriodId } = useAccountStore();
  const { data: stats, isLoading } = useReportingStats(activeAccountId, hasPeriod ? activePeriodId : null);

  if (!hasPeriod) {
    return <p data-testid="balances-no-period" className="text-sm text-muted-foreground">{t('no_period')}</p>;
  }
  if (isLoading || !stats) return <div className="h-20 bg-muted animate-pulse rounded-xl border-2" />;

  return (
    <Card className="border-2 shadow-sm p-4 max-lg:p-3 grid grid-cols-2 gap-3 lg:flex lg:flex-row lg:flex-wrap lg:gap-x-8 lg:gap-y-3">
      <FigureTile testId="balance-bank" label={t('bank')} value={present(stats.realBankBalance, 'balance').text} amountClassName={present(stats.realBankBalance, 'balance').className} />
      <FigureTile testId="balance-upcoming" label={t('upcoming')} value={present(stats.upcomingBalance, 'balance').text} amountClassName={present(stats.upcomingBalance, 'balance').className} />
      <FigureTile
        testId="balance-to-reconcile"
        label={t('to_reconcile')}
        value={present(stats.cardTotal, 'balance').text}
        amountClassName={present(stats.cardTotal, 'balance').className}
        subtext={t('to_reconcile_count', { count: stats.cardCount })}
      />
    </Card>
  );
}
