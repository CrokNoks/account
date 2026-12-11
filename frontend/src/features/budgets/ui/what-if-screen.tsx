'use client';

import { useMemo, useRef, useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { toast } from 'sonner';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { usePeriodBudgets } from '@/features/periods/api/use-period-budgets';
import { useBudgetBreakdown } from '@/features/reporting/api/use-budget-breakdown';
import { useBudgetTemplates } from '@/features/periods/api/use-budget-templates';
import { useSaveBudgetTemplates } from '@/features/periods/api/use-save-budget-templates';
import { useReportingStats } from '@/features/reporting/api/use-reporting-stats';
import { PeriodSubtitle } from '@/features/reporting/ui/period-subtitle';
import { Button } from '@/components/ui/button';
import { AmountInput } from '@/components/ui/amount-input';
import { Card, CardContent } from '@/components/ui/card';
import { FigureTile } from '@/components/ui/figure-tile';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useFormatCurrency } from '@/shared/lib/use-format-currency';
import { usePeriods } from '../api/use-periods';
import { useForecastSimulation } from '../api/use-forecast-simulation';
import { useWhatIfCurve } from '../api/use-what-if-curve';
import { WhatIfCurve } from './what-if-curve';
import {
  Drafts,
  SavedBudget,
  buildBudgets,
  buildTemplateItems,
  changedDrafts,
  directionsOf,
  displayValue,
  draftErrors,
} from '../model/budget-draft';
import { sortBudgetRows, type BudgetRow } from '../model/sort-budget-lines';

const NO_BUDGETS: SavedBudget[] = [];

/**
 * Espace « Et si » : simulation de budgets sur la période active, jetée en quittant l'écran.
 * Les budgets de période ne sont jamais écrits. Seule écriture possible : « Appliquer aux montants par défaut »,
 * sur action confirmée (PUT budget-templates). Le calcul simulé est fait par l'API (`forecast-simulation`).
 */
export function WhatIfScreen() {
  const formatCurrency = useFormatCurrency();
  const signed = (cents: string) => (BigInt(cents) > BigInt(0) ? `+${formatCurrency(cents)}` : formatCurrency(cents));
  const t = useTranslations('WhatIfScreen');
  const tc = useTranslations('Common');
  const locale = useLocale();
  const { activeAccountId } = useAccountStore();
  const { data: periods, isLoading: periodsLoading } = usePeriods(activeAccountId);
  const period = periods?.find((p) => p.isActive);
  const periodId = period?.id ?? null;

  const { data: stats } = useReportingStats(activeAccountId, periodId);
  const { data: breakdown, isLoading } = useBudgetBreakdown(activeAccountId, periodId);
  const { data: savedBudgets } = usePeriodBudgets(activeAccountId, periodId);

  // Saisies locales : jamais persistées, perdues en quittant l'écran.
  const [drafts, setDrafts] = useState<Drafts>({});
  const [applyError, setApplyError] = useState(false);
  const submitting = useRef(false);
  const { data: templateLines } = useBudgetTemplates(activeAccountId);
  const { mutateAsync: saveTemplates, isPending: isApplying } = useSaveBudgetTemplates();

  const reference: SavedBudget[] = useMemo(
    () => (savedBudgets ?? NO_BUDGETS).map((b) => ({ categoryId: b.categoryId, amountAllocated: b.amountAllocated })),
    [savedBudgets],
  );
  const directions = useMemo(
    () => directionsOf((breakdown?.transfers ?? []).map((l) => ({ categoryId: l.categoryId, direction: l.direction ?? 'incoming' }))),
    [breakdown],
  );
  const dirty = Object.keys(changedDrafts(reference, drafts)).length > 0;
  const errors = useMemo(() => draftErrors(reference, drafts, directions), [reference, drafts, directions]);
  const hasErrors = Object.keys(errors).length > 0;
  const full = useMemo(() => buildBudgets(reference, drafts, directions), [reference, drafts, directions]);

  const simulation = useForecastSimulation({
    accountId: activeAccountId,
    periodId,
    budgets: full,
    enabled: dirty && !hasErrors && savedBudgets !== undefined,
  });
  const active = dirty && !hasErrors;
  // Jamais de chiffre simulé tant que la réponse de la saisie courante n'est pas arrivée, ni après un échec.
  const sim = active && !simulation.isError && !simulation.isStale ? simulation.data : undefined;
  const calculating = active && !simulation.isError && !sim;

  // Courbe : enregistrée seule, puis aussi simulée quand la réponse du prévu simulé de la saisie courante est là.
  const curve = useWhatIfCurve({ accountId: activeAccountId, periodId, budgets: sim ? full : null });

  const lines = breakdown ? sortBudgetRows(breakdown) : [];
  const spendingRows = lines.filter((row) => !row.isRevenue);
  const revenueRows = lines.filter((row) => row.isRevenue);
  const ready = savedBudgets !== undefined;
  const savedOf = (categoryId: string) => reference.find((b) => b.categoryId === categoryId)?.amountAllocated ?? '0';
  const abs = (cents: string) => (BigInt(cents) < BigInt(0) ? (-BigInt(cents)).toString() : cents);

  // Copie la simulation (liste complète `full`) vers les montants par défaut : une ligne par catégorie du compte,
  // 0 si absente. Rien d'autre n'est écrit ; la simulation reste affichée.
  const onApply = async () => {
    if (submitting.current || !activeAccountId || !active || !templateLines) return;
    if (!confirm(t('apply_confirm'))) return;
    submitting.current = true;
    setApplyError(false);
    try {
      await saveTemplates({ accountId: activeAccountId, items: buildTemplateItems(templateLines.map((l) => l.categoryId), full) });
      toast.success(t('applied'));
    } catch {
      setApplyError(true);
    } finally {
      submitting.current = false;
    }
  };

  const onEdit = (categoryId: string, text: string) => setDrafts((d) => ({ ...d, [categoryId]: text }));

  const renderRow = ({ line }: BudgetRow) => {
    const id = line.categoryId;
    const error = errors[id];
    return (
      <TableRow key={id}>
        <TableCell className="font-medium">{line.name}</TableCell>
        <TableCell className="text-right text-xs tabular-nums sm:text-sm">{formatCurrency(abs(savedOf(id)))}</TableCell>
        <TableCell className="min-w-[5.5rem] text-right sm:min-w-40">
          <AmountInput
            aria-label={t('budget_of', { name: line.name })}
            aria-invalid={!!error}
            placeholder={tc('amount_placeholder')}
            disabled={!ready}
            value={displayValue(reference, drafts, id, locale)}
            onChange={(e) => onEdit(id, e.target.value)}
            className="h-11 text-right tabular-nums"
          />
          {error && (
            <p role="alert" data-testid="row-error" className="mt-1 text-xs text-destructive">
              {error === 'negative' ? t('negative_amount') : t('unreadable_amount')}
            </p>
          )}
        </TableCell>
      </TableRow>
    );
  };

  const renderTable = (rows: BudgetRow[], label: string) => (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{label}</h3>
      <Card className="border-2 shadow-sm">
        <CardContent className="overflow-x-auto p-0">
          <Table aria-label={label} className="[&_td]:px-1.5 [&_th]:px-1.5 sm:[&_td]:px-2 sm:[&_th]:px-2">
            <TableHeader>
              <TableRow>
                <TableHead>{t('category')}</TableHead>
                <TableHead className="text-right">{t('saved_budget')}</TableHead>
                <TableHead className="text-right">{t('simulated_budget')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{rows.map(renderRow)}</TableBody>
          </Table>
        </CardContent>
      </Card>
    </section>
  );

  if (periodsLoading || !periods) return <div className="h-64 animate-pulse rounded-xl bg-muted" />;
  if (!period) return <p className="text-muted-foreground">{t('no_active_period')}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <PeriodSubtitle period={period} className="text-sm text-muted-foreground" />
        <Button variant="outline" className="min-h-11" onClick={() => setDrafts({})} disabled={!dirty && Object.keys(drafts).length === 0}>
          {t('reset')}
        </Button>
        <Button className="min-h-11" onClick={onApply} disabled={!active || !ready || !templateLines || isApplying}>
          {isApplying ? t('applying') : t('apply')}
        </Button>
      </div>

      {applyError && (
        <p role="alert" data-testid="apply-error" className="text-sm text-destructive">
          {t('apply_error')}
        </p>
      )}

      {stats && (
        <Card data-testid="what-if-figures" className="grid grid-cols-2 gap-3 border-2 p-4 shadow-sm max-lg:p-3 lg:flex lg:flex-row lg:gap-x-8">
          <FigureTile
            label={t('saved_forecast')}
            value={formatCurrency(stats.forecastBalance)}
            amountProps={{ 'data-testid': 'saved-figure' }}
          />
          {sim && (
            <FigureTile
              label={t('simulated_forecast')}
              value={formatCurrency(sim.forecastBalance)}
              amountProps={{ 'data-testid': 'simulated-figure' }}
              subtext={
                <span data-testid="forecast-delta">
                  {BigInt(sim.delta) === BigInt(0) ? t('same_as_saved') : t('vs_saved', { amount: signed(sim.delta) })}
                </span>
              }
            />
          )}
          {calculating && (
            <span data-testid="calculating" className="self-center text-sm text-muted-foreground">
              {t('calculating')}
            </span>
          )}
          {active && simulation.isError && (
            <span role="alert" className="self-center text-sm text-destructive">
              {t('simulation_error')}
            </span>
          )}
        </Card>
      )}

      {!curve.isError && <WhatIfCurve curve={curve.data} stale={active && curve.isStale} />}

      {isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      ) : lines.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          {spendingRows.length > 0 && renderTable(spendingRows, t('expenses_section'))}
          {revenueRows.length > 0 && renderTable(revenueRows, t('income_section'))}
        </>
      )}
    </div>
  );
}
