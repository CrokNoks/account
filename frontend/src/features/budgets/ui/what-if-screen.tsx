'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { toast } from 'sonner';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { usePeriodBudgets } from '@/features/periods/api/use-period-budgets';
import { useBudgetBreakdown } from '@/features/reporting/api/use-budget-breakdown';
import { useCategories } from '@/features/categories/api/use-categories';
import { CategoryType } from '@/features/categories/model/types';
import type { BudgetBreakdownResponse, BudgetCategoryBreakdown } from '@/features/reporting/model/types';
import { useBudgetTemplates } from '@/features/periods/api/use-budget-templates';
import { useSaveBudgetTemplates } from '@/features/periods/api/use-save-budget-templates';
import { useReportingStats } from '@/features/reporting/api/use-reporting-stats';
import { PeriodSubtitle } from '@/features/reporting/ui/period-subtitle';
import { Button } from '@/components/ui/button';
import { AmountInput } from '@/components/ui/amount-input';
import { Card, CardContent } from '@/components/ui/card';
import { FigureTile } from '@/components/ui/figure-tile';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatShortRange } from '@/shared/lib/date-only';
import { useFormatCurrency } from '@/shared/lib/use-format-currency';
import { usePeriods } from '../api/use-periods';
import { useForecastSimulation } from '../api/use-forecast-simulation';
import { useWhatIfCurve } from '../api/use-what-if-curve';
import { useWhatIfNext } from '../api/use-what-if-next';
import { WhatIfCurve } from './what-if-curve';
import {
  Drafts,
  SavedBudget,
  buildBudgets,
  buildTemplateItems,
  changedDrafts,
  directionsOf,
  type Directions,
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

  // Saisies locales : jamais persistées, perdues en quittant l'écran. Une par vue, toutes deux gardées
  // en mémoire quand on change de vue.
  const [view, setView] = useState<'active' | 'next'>('active');
  const [drafts, setDrafts] = useState<Drafts>({});
  const [nextDrafts, setNextDrafts] = useState<Drafts>({});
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

  // Période suivante : saisies de l'active envoyées seulement si elles sont valides ET modifiées (absent ≠ liste vide).
  const activeInvalid = dirty && hasErrors;
  const activeBudgets = dirty && !hasErrors ? full : null;
  const [nextDefaults, setNextDefaults] = useState<SavedBudget[] | undefined>(undefined);
  const nextReference = nextDefaults ?? NO_BUDGETS;
  // Vue suivante : les catégories viennent des montants par défaut. Une catégorie avec un défaut mais sans budget
  // ni réel sur l'active (donc absente du détail de l'active) y est ajoutée ; celles de l'active restent modifiables.
  const { data: allCategories } = useCategories(activeAccountId);
  const nextBreakdown = useMemo<BudgetBreakdownResponse | undefined>(() => {
    if (!breakdown) return undefined;
    const known = new Set([...breakdown.income, ...breakdown.expenses, ...breakdown.savings, ...breakdown.transfers].map((l) => l.categoryId));
    const out: BudgetBreakdownResponse = { ...breakdown };
    for (const b of nextReference) {
      if (known.has(b.categoryId) || BigInt(b.amountAllocated) === BigInt(0)) continue;
      const category = Array.isArray(allCategories) ? allCategories.find((c) => c.id === b.categoryId) : undefined;
      if (!category) continue;
      const row: BudgetCategoryBreakdown = {
        categoryId: category.id,
        name: category.name,
        real: '0',
        budget: b.amountAllocated,
        remaining: b.amountAllocated,
        percentage: 0,
      };
      if (category.type === CategoryType.INCOME) out.income = [...out.income, row];
      else if (category.type === CategoryType.SAVINGS) out.savings = [...out.savings, row];
      else if (category.type === CategoryType.TRANSFER)
        out.transfers = [...out.transfers, { ...row, direction: BigInt(b.amountAllocated) < BigInt(0) ? 'outgoing' : 'incoming' }];
      else out.expenses = [...out.expenses, row];
    }
    return out;
  }, [breakdown, nextReference, allCategories]);
  // Sens des virements de la vue suivante : toutes ses lignes virement (celles de l'active comme celles ajoutées
  // depuis les défauts), selon le signe du défaut.
  const nextDirections = useMemo<Directions>(() => {
    const table: Directions = {};
    const ids = new Set([...Object.keys(directions), ...(nextBreakdown?.transfers ?? []).map((l) => l.categoryId)]);
    for (const id of ids) {
      const d = nextReference.find((b) => b.categoryId === id);
      table[id] = d && BigInt(d.amountAllocated) < BigInt(0) ? 'outgoing' : 'incoming';
    }
    return table;
  }, [directions, nextBreakdown, nextReference]);
  const nextDirty = Object.keys(changedDrafts(nextReference, nextDrafts)).length > 0;
  const nextErrors = useMemo(() => draftErrors(nextReference, nextDrafts, nextDirections), [nextReference, nextDrafts, nextDirections]);
  const nextHasErrors = Object.keys(nextErrors).length > 0;
  const nextFull = useMemo(() => buildBudgets(nextReference, nextDrafts, nextDirections), [nextReference, nextDrafts, nextDirections]);
  const nextBudgets = nextDirty && !nextHasErrors && nextDefaults ? nextFull : null;
  const next = useWhatIfNext({
    accountId: activeAccountId,
    periodId,
    activeBudgets,
    nextBudgets,
    enabled: view === 'next' && !activeInvalid && !(nextDirty && nextHasErrors),
  });
  const nextData = next.data;
  const nextDefaultsKey = JSON.stringify(nextData?.defaults ?? null);
  useEffect(() => {
    if (nextData?.defaults) setNextDefaults(nextData.defaults.map((d) => ({ categoryId: d.categoryId, amountAllocated: d.amount })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextDefaultsKey]);
  const nextActive = nextDirty && !nextHasErrors;
  const onNext = view === 'next';

  const lines = (view === 'next' ? nextBreakdown : breakdown) ? sortBudgetRows((view === 'next' ? nextBreakdown : breakdown)!) : [];
  const spendingRows = lines.filter((row) => !row.isRevenue);
  const revenueRows = lines.filter((row) => row.isRevenue);
  const ready = onNext ? nextDefaults !== undefined : savedBudgets !== undefined;
  const curReference = onNext ? nextReference : reference;
  const curDrafts = onNext ? nextDrafts : drafts;
  const curErrors = onNext ? nextErrors : errors;
  const savedOf = (categoryId: string) => curReference.find((b) => b.categoryId === categoryId)?.amountAllocated ?? '0';
  const abs = (cents: string) => (BigInt(cents) < BigInt(0) ? (-BigInt(cents)).toString() : cents);

  // Copie la simulation (liste complète `full`) vers les montants par défaut : une ligne par catégorie du compte,
  // 0 si absente. Rien d'autre n'est écrit ; la simulation reste affichée.
  const onApply = async () => {
    const canApply = onNext ? nextActive && !!nextDefaults : active;
    if (submitting.current || !activeAccountId || !canApply || !templateLines) return;
    if (!confirm(t('apply_confirm'))) return;
    submitting.current = true;
    setApplyError(false);
    try {
      await saveTemplates({ accountId: activeAccountId, items: buildTemplateItems(templateLines.map((l) => l.categoryId), onNext ? nextFull : full) });
      toast.success(t('applied'));
    } catch {
      setApplyError(true);
    } finally {
      submitting.current = false;
    }
  };

  const onEdit = (categoryId: string, text: string) =>
    (onNext ? setNextDrafts : setDrafts)((d) => ({ ...d, [categoryId]: text }));
  const resetView = () => (onNext ? setNextDrafts({}) : setDrafts({}));

  const renderNext = () => {
    if (activeInvalid) {
      return <p role="alert" data-testid="next-active-invalid" className="text-sm text-destructive">{t('next_active_invalid')}</p>;
    }
    if (next.isError) return <p role="alert" className="text-sm text-destructive">{t('simulation_error')}</p>;
    if (!nextData) return <div data-testid="curve-loading" className="h-64 animate-pulse rounded-xl bg-muted" />;
    if (nextData.status === 'no_end_date') return <p data-testid="next-no-end-date" className="text-sm italic text-muted-foreground">{t('next_no_end_date')}</p>;
    if (nextData.status === 'no_previous') return <p data-testid="next-no-previous" className="text-sm italic text-muted-foreground">{t('next_no_previous')}</p>;
    const savedLine = nextData.saved;
    if (!savedLine) return null;
    const anyModified = !!activeBudgets || nextActive;
    const simLine = !next.isStale ? nextData.simulated ?? null : null;
    const startShown = simLine ? simLine.startBalance : anyModified ? undefined : savedLine.startBalance;
    const delta = simLine ? (BigInt(simLine.forecastBalance) - BigInt(savedLine.forecastBalance)).toString() : null;
    return (
      <>
        <Card data-testid="next-figures" className="grid grid-cols-2 gap-3 border-2 p-4 shadow-sm max-lg:p-3 lg:flex lg:flex-row lg:gap-x-8">
          {startShown !== undefined && (
            <FigureTile label={t('next_start')} value={formatCurrency(startShown)} amountProps={{ 'data-testid': 'next-start-figure' }} />
          )}
          <FigureTile label={t('saved_forecast')} value={formatCurrency(savedLine.forecastBalance)} amountProps={{ 'data-testid': 'saved-figure' }} />
          {simLine && delta !== null && (
            <FigureTile
              label={t('simulated_forecast')}
              value={formatCurrency(simLine.forecastBalance)}
              amountProps={{ 'data-testid': 'simulated-figure' }}
              subtext={
                <span data-testid="forecast-delta">
                  {BigInt(delta) === BigInt(0) ? t('same_as_saved') : t('vs_saved', { amount: signed(delta) })}
                </span>
              }
            />
          )}
          {anyModified && !simLine && (
            <span data-testid="calculating" className="self-center text-sm text-muted-foreground">{t('calculating')}</span>
          )}
        </Card>
        <p data-testid="next-saved-legend" className="text-xs text-muted-foreground">{t('next_saved_legend')}</p>
        <WhatIfCurve curve={nextData} stale={anyModified && next.isStale} />
      </>
    );
  };

  const renderRow = ({ line }: BudgetRow) => {
    const id = line.categoryId;
    const error = curErrors[id];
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
            value={displayValue(curReference, curDrafts, id, locale)}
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
                <TableHead className="text-right">{onNext ? t('default_budget') : t('saved_budget')}</TableHead>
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
      <div role="group" aria-label={t('view_label')} className="flex gap-2">
        {(['active', 'next'] as const).map((v) => (
          <Button key={v} variant={view === v ? 'default' : 'outline'} aria-pressed={view === v} className="min-h-11 flex-1 sm:flex-none" onClick={() => setView(v)}>
            {v === 'active' ? t('view_active') : t('view_next')}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {onNext ? (
          nextData?.status === 'ok' && nextData.startDate && nextData.endDate && (
            <span data-testid="next-range" className="text-sm text-muted-foreground">
              {formatShortRange(nextData.startDate, nextData.endDate, locale)}
            </span>
          )
        ) : (
          <PeriodSubtitle period={period} className="text-sm text-muted-foreground" />
        )}
        <Button variant="outline" className="min-h-11" onClick={resetView} disabled={Object.keys(curDrafts).length === 0}>
          {t('reset')}
        </Button>
        <Button className="min-h-11" onClick={onApply} disabled={!(onNext ? nextActive : active) || !ready || !templateLines || isApplying}>
          {isApplying ? t('applying') : t('apply')}
        </Button>
      </div>

      {applyError && (
        <p role="alert" data-testid="apply-error" className="text-sm text-destructive">
          {t('apply_error')}
        </p>
      )}

      {!onNext && stats && (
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

      {onNext && renderNext()}

      {!onNext && !curve.isError && <WhatIfCurve curve={curve.data} stale={active && curve.isStale} />}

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
