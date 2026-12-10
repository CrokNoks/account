'use client';

import { AlertTriangle, CalendarClock, CheckCircle2, CreditCard, ListChecks, TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Link } from '@/i18n/routing';
import { useFormatCurrency } from '@/shared/lib/use-format-currency';
import { formatDateOnly } from '@/shared/lib/date-only';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { useCategories } from '@/features/categories/api/use-categories';
import { usePeriods } from '@/features/budgets/api/use-periods';
import { useTransactions } from '@/features/transactions/api/use-transactions';
import { useAccounts } from '@/features/accounts/api/use-accounts';
import { useAnomalies } from '../api/use-anomalies';
import { useUndeclaredSubscriptions } from '../api/use-undeclared-subscriptions';
import { useBudgetBreakdown } from '../api/use-budget-breakdown';
import { useReportingStats } from '../api/use-reporting-stats';
import { operationsHref } from '@/features/transactions/model/operations-link';
import { currentOverruns } from '../model/current-overruns';
import { AnomaliesWidget } from './anomalies-widget';
import { SubscriptionsToHandle } from './subscriptions-to-handle';

const rowClass =
  'flex items-center justify-between gap-3 p-3 rounded-lg bg-background border shadow-sm text-sm font-medium hover:bg-muted/50 transition-colors';

/**
 * Bloc « À traiter » de l'écran Aujourd'hui : anomalies, CB à pointer (nombre et total des stats) et dépassements en cours (même calcul que la répartition du budget). Chaque ligne mène à
 * l'écran concerné ; sinon « tout est à jour ». S'y ajoute la prochaine paie (catégorie déclencheuse de période) en attente, datée après la
 * fin de la période active : elle n'entre dans aucun total, la ligne mène à Opérations, toutes périodes, pour la pointer.
 */
export function ToHandle() {
  const formatCurrency = useFormatCurrency();
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const { activeAccountId, activePeriodId } = useAccountStore();
  const { data: anomalies, isLoading: loadingAnomalies, isError: errorAnomalies } = useAnomalies(activeAccountId, activePeriodId);
  // Propositions d'abonnements : masquées (rien n'est lu) tant que les comptes ne sont pas chargés et en lecture seule ; elles ne bloquent pas le reste du bloc.
  const { data: accounts } = useAccounts();
  const canWrite = !!accounts && accounts.find((a) => a.id === activeAccountId)?.permission !== 'read';
  const { data: subscriptions, isLoading: loadingSubs, isError: errorSubs } = useUndeclaredSubscriptions(
    canWrite ? activeAccountId : null,
  );
  const { data: breakdown, isLoading: loadingBreakdown, isError: errorBreakdown } = useBudgetBreakdown(activeAccountId, activePeriodId);
  const { data: stats, isLoading: loadingStats, isError: errorStats } = useReportingStats(activeAccountId, activePeriodId);

  // Prochaine paie : transaction `pending` de la catégorie déclencheuse (liste existante, sans fenêtre de période)
  // datée après la fin de la période active. Rien n'est lu tant qu'aucune catégorie n'est déclencheuse.
  const { data: categories, isLoading: loadingCategories, isError: errorCategories } = useCategories(activeAccountId);
  const { data: periods } = usePeriods(activeAccountId);
  const triggerCategory = categories?.find((c) => c.isPeriodTrigger);
  const { data: pendingPays, isLoading: loadingPays, isError: errorPays } = useTransactions(
    triggerCategory ? activeAccountId : null,
    { categoryId: triggerCategory?.id, pending: true, limit: 100 },
  );
  const activeEnd = periods?.find((p) => p.isActive)?.endDate?.slice(0, 10);
  const nextPay = triggerCategory && activeEnd
    ? (pendingPays?.data ?? [])
        .filter((tx) => tx.date.slice(0, 10) > activeEnd)
        .sort((a, b) => a.date.localeCompare(b.date))[0]
    : undefined;

  const isLoading = loadingAnomalies || loadingBreakdown || loadingStats || loadingCategories || (canWrite && loadingSubs) || (!!triggerCategory && loadingPays);
  const isError = errorAnomalies || errorBreakdown || errorStats || errorCategories || (canWrite && errorSubs) || (!!triggerCategory && errorPays);

  // Nombre et total des CB à pointer : fournis par les stats (mêmes données que la composition du prévu).
  const cardCount = stats?.cardCount ?? 0;
  const cardTotal = stats?.cardTotal ?? '0';
  const overruns = currentOverruns(breakdown);
  const hasAnomalies = (anomalies?.length ?? 0) > 0;
  const subscriptionRows = canWrite ? (subscriptions ?? []) : [];
  // « Tout est à jour » seulement quand les trois sources ont répondu sans erreur.
  const allGood = !isLoading && !isError && !hasAnomalies && subscriptionRows.length === 0 && cardCount === 0 && overruns.length === 0 && !nextPay;

  return (
    <Card className="border-2 shadow-sm h-full overflow-hidden flex flex-col">
      <CardHeader className="bg-muted/10 pb-3 shrink-0">
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <ListChecks className="w-4 h-4 text-primary" />
          {t('todo_title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-2 flex-1 min-h-0 overflow-y-auto space-y-3">
        {isLoading && !isError && (
          <p className="text-sm text-muted-foreground">{t('todo_loading')}</p>
        )}
        {isError && (
          <div role="alert" className="flex items-center gap-2 text-sm font-medium text-warn">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            {t('todo_error')}
          </div>
        )}
        {allGood && (
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <CheckCircle2 className="w-5 h-5" />
            {t('todo_all_good')}
          </div>
        )}
        <AnomaliesWidget embedded />
        {activeAccountId && <SubscriptionsToHandle accountId={activeAccountId} subscriptions={subscriptionRows} />}
        {cardCount > 0 && (
          <Link href={operationsHref({ state: 'a_pointer' })} className={rowClass}>
            <span className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-primary" />
              {t('todo_card', { count: cardCount })}
            </span>
            <span className="font-black shrink-0 whitespace-nowrap">{formatCurrency(cardTotal)}</span>
          </Link>
        )}
        {nextPay && (
          <Link href={operationsHref({ ids: [nextPay.id], allPeriods: true })} className={rowClass}>
            <span className="flex items-center gap-2 min-w-0">
              <CalendarClock className="w-4 h-4 shrink-0 text-primary" />
              <span className="truncate">
                {t('todo_next_pay', { label: nextPay.description, date: formatDateOnly(nextPay.date, locale) })}
              </span>
            </span>
            <span className="font-black shrink-0 whitespace-nowrap">{formatCurrency(nextPay.amount)}</span>
          </Link>
        )}
        {overruns.map((overrun) => (
          <Link key={overrun.categoryId} href={operationsHref({ categoryId: overrun.categoryId })} className={rowClass}>
            <span className="flex items-center gap-2 min-w-0 text-warn">
              <TrendingUp className="w-4 h-4 shrink-0" />
              {t('todo_overrun', { name: overrun.name, amount: formatCurrency(overrun.amount) })}
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
