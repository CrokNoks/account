'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { toast } from 'sonner';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { usePeriods } from '../api/use-periods';
import { PeriodSelect } from '@/features/periods/ui/period-select';
import { usePeriodBudgets } from '@/features/periods/api/use-period-budgets';
import { useUpdatePeriodBudgets } from '@/features/periods/api/use-update-period-budgets';
import { useBudgetTemplates } from '@/features/periods/api/use-budget-templates';
import { useSaveBudgetTemplates } from '@/features/periods/api/use-save-budget-templates';
import { useBudgetBreakdown } from '@/features/reporting/api/use-budget-breakdown';
import { useReportingStats } from '@/features/reporting/api/use-reporting-stats';
import { overrunAmount } from '@/features/reporting/model/current-overruns';
import { Button } from '@/components/ui/button';
import { AmountInput } from '@/components/ui/amount-input';
import { Card, CardContent } from '@/components/ui/card';
import { FigureTile } from '@/components/ui/figure-tile';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TONE_CLASS } from '@/features/reporting/lib/signed-amount';
import { useFormatCurrency } from '@/shared/lib/use-format-currency';
import { confirmLeave, registerLeaveGuard } from '@/shared/model/leave-guard';
import { useForecastSimulation } from '../api/use-forecast-simulation';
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
import { ClosedPeriodWarning } from './closed-period-warning';
import { PeriodSubtitle } from '@/features/reporting/ui/period-subtitle';
import { Link } from '@/i18n/routing';
import { presentUnallocated } from '../model/unallocated';

const NO_BUDGETS: SavedBudget[] = [];

/**
 * Budgets de la période choisie : saisie des montants avec simulation immédiate du prévu.
 * Rien n'est écrit avant « Enregistrer » ni avant « Montants par défaut » (après confirmation). Le calcul du prévu est fait par l'API (pas de formule ici).
 */
export function BudgetsScreen() {
  const formatCurrency = useFormatCurrency();
  const signed = (cents: string) => (BigInt(cents) > BigInt(0) ? `+${formatCurrency(cents)}` : formatCurrency(cents));
  const t = useTranslations('BudgetsScreen');
  const tc = useTranslations('Common');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { activeAccountId, activePeriodId, setActivePeriodId } = useAccountStore();
  const { data: periods } = usePeriods(activeAccountId);
  const { data: stats } = useReportingStats(activeAccountId, activePeriodId);
  const { data: breakdown, isLoading } = useBudgetBreakdown(activeAccountId, activePeriodId);
  const { data: savedBudgets } = usePeriodBudgets(activeAccountId, activePeriodId);
  const { mutateAsync: saveBudgets, isPending } = useUpdatePeriodBudgets();
  const { data: templateLines } = useBudgetTemplates(activeAccountId);
  const { mutateAsync: saveTemplates, isPending: isSavingTemplates } = useSaveBudgetTemplates();

  const [drafts, setDrafts] = useState<Drafts>({});
  // Budgets tels que lus à la première saisie : figés tant qu'il y a des saisies (un rechargement en
  // arrière-plan ne doit pas masquer le changement d'une autre personne). Envoyés comme `expectedBudgets`.
  const [frozen, setFrozen] = useState<SavedBudget[] | null>(null);
  const [rejected, setRejected] = useState<Drafts>({});
  const [banner, setBanner] = useState<string | null>(null);
  const submitting = useRef(false);

  // Changement de période ou de compte : l'abandon a déjà été confirmé, on repart de l'enregistré.
  const scope = `${activeAccountId}:${activePeriodId}`;
  const [lastScope, setLastScope] = useState(scope);
  if (scope !== lastScope) {
    setLastScope(scope);
    setDrafts({});
    setFrozen(null);
    setRejected({});
    setBanner(null);
  }

  useEffect(() => {
    if (periods && periods.length > 0 && !activePeriodId) {
      setActivePeriodId((periods.find((p) => p.isActive) ?? periods[0]).id);
    }
  }, [periods, activePeriodId, setActivePeriodId]);

  const reference: SavedBudget[] = useMemo(
    () => frozen ?? (savedBudgets ?? NO_BUDGETS).map((b) => ({ categoryId: b.categoryId, amountAllocated: b.amountAllocated })),
    [frozen, savedBudgets],
  );
  // Sens des virements, tel que calculé par le back (jamais recalculé ici) ; absent d'un back plus ancien : entrant.
  const directions = useMemo(
    () => directionsOf((breakdown?.transfers ?? []).map((l) => ({ categoryId: l.categoryId, direction: l.direction ?? 'incoming' }))),
    [breakdown],
  );
  const changed = useMemo(() => changedDrafts(reference, drafts), [reference, drafts]);
  const errors = useMemo(() => draftErrors(reference, drafts, directions), [reference, drafts, directions]);
  const dirty = Object.keys(changed).length > 0;
  const hasErrors = Object.keys(errors).length > 0;
  const full = useMemo(() => buildBudgets(reference, drafts, directions), [reference, drafts, directions]);

  const simulation = useForecastSimulation({
    accountId: activeAccountId,
    periodId: activePeriodId,
    budgets: full,
    enabled: dirty && !hasErrors,
  });
  const sim = simulation.data;

  // Garde de sortie : changement de compte (sélecteur), navigation interne, fermeture de l'onglet.
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const discardMessage = t('discard_confirm');
  useEffect(() => {
    const off = registerLeaveGuard(() => dirtyRef.current, discardMessage);
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.origin !== window.location.origin) return;
      if (link.pathname === window.location.pathname) return;
      if (!confirmLeave()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      off();
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [discardMessage]);

  const lines = breakdown ? sortBudgetRows(breakdown) : [];
  const period = periods?.find((p) => p.id === activePeriodId);
  const ready = savedBudgets !== undefined;

  const reset = () => {
    setDrafts({});
    setFrozen(null);
    setRejected({});
  };

  const onEdit = (categoryId: string, text: string) => {
    setBanner(null);
    setRejected((r) => {
      if (!(categoryId in r)) return r;
      return Object.fromEntries(Object.entries(r).filter(([id]) => id !== categoryId));
    });
    const base = frozen ?? reference;
    const next = { ...drafts, [categoryId]: text };
    if (!frozen) setFrozen(base);
    // Le texte tapé est toujours gardé : un montant qui redonne l'enregistré après arrondi (« 100,001 » pour
    // 100,00) n'est pas un changement, mais effacer la saisie ferait disparaître le chiffre tapé.
    setDrafts(next);
    // tout est revenu à l'enregistré : on reprend l'enregistré courant
    if (!dirtyAfter(base, next)) setFrozen(null);
  };

  const onPeriodChange = (id: string) => {
    if (id === activePeriodId) return;
    if (!confirmLeave()) return;
    setActivePeriodId(id);
  };

  const onCancel = () => {
    reset();
    setBanner(null);
  };

  // Échec d'enregistrement de la période : 409 BUDGETS_CHANGED = relecture et saisies montrées à côté.
  const onSaveError = async (error: unknown) => {
    if (isAxiosError(error) && error.response?.status === 409 && error.response.data?.code === 'BUDGETS_CHANGED') {
      const mine = changed;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['periods', activePeriodId, 'budgets'] }),
        queryClient.invalidateQueries({ queryKey: ['reporting'] }),
      ]);
      setDrafts({});
      setFrozen(null);
      setRejected(mine);
      setBanner(t('changed_elsewhere'));
    } else {
      setBanner(t('save_error'));
    }
  };

  const onSave = async () => {
    if (submitting.current || !dirty || !activeAccountId || !activePeriodId) return;
    if (hasErrors) {
      setBanner(t('fix_amounts'));
      return;
    }
    submitting.current = true;
    setBanner(null);
    try {
      await saveBudgets({
        accountId: activeAccountId,
        periodId: activePeriodId,
        data: { budgets: full, expectedBudgets: reference },
      });
      reset();
      toast.success(t('saved'));
    } catch (error) {
      await onSaveError(error);
    } finally {
      submitting.current = false;
    }
  };

  // Écrase les montants par défaut du compte avec les budgets de la période, tels qu'enregistrés (saisies
  // comprises). Les saisies sont d'abord enregistrées ; la configuration n'est écrite qu'après ce succès.
  const onOverwrite = async () => {
    if (submitting.current || !activeAccountId || !activePeriodId || !ready || !templateLines || hasErrors) return;
    if (!confirm(t('overwrite_confirm'))) return;
    submitting.current = true;
    setBanner(null);
    try {
      if (dirty) {
        try {
          await saveBudgets({
            accountId: activeAccountId,
            periodId: activePeriodId,
            data: { budgets: full, expectedBudgets: reference },
          });
        } catch (error) {
          await onSaveError(error);
          return;
        }
      }
      // Calculée avant reset() : ce sont les budgets de la période enregistrée, pas l'état relu.
      const items = buildTemplateItems(
        templateLines.map((l) => l.categoryId),
        dirty ? full : reference,
      );
      if (dirty) reset();
      try {
        await saveTemplates({ accountId: activeAccountId, items });
        toast.success(t('overwritten'));
      } catch {
        setBanner(t(dirty ? 'overwrite_partial_error' : 'overwrite_error'));
      }
    } finally {
      submitting.current = false;
    }
  };

  // « Sans effet » : le total prévu du côté change mais le prévu ne bouge pas (le réel est plus haut).
  // Un virement est rangé du côté de son sens (`isIncome`) : modifier CJ agit sur le côté dépenses.
  const touches = (income: boolean) => lines.some((l) => l.isIncome === income && l.line.categoryId in changed);
  const noEffect =
    !!sim &&
    !simulation.isStale &&
    stats !== undefined &&
    ((touches(false) && sim.plannedExpenses !== stats.plannedExpenses && BigInt(sim.expensesEffect) === BigInt(0)) ||
      (touches(true) && sim.plannedIncome !== stats.plannedIncome && BigInt(sim.incomeEffect) === BigInt(0)));

  const forecast = sim?.forecastBalance ?? stats?.forecastBalance;
  const plannedIncome = sim?.plannedIncome ?? stats?.plannedIncome;
  const plannedExpenses = sim?.plannedExpenses ?? stats?.plannedExpenses;
  const grey = dirty && !hasErrors && (simulation.isStale || !sim);

  // « Non réparti » suit les mêmes montants que les cartes voisines (simulation sinon stats) ; absent si un des deux manque.
  const unallocatedFigure = presentUnallocated(plannedIncome, plannedExpenses, locale);

  const spendingRows = lines.filter((row) => !row.isRevenue);
  const revenueRows = lines.filter((row) => row.isRevenue);

  // Une ligne de budget : la colonne « Reste » n'existe que pour les dépenses, l'épargne et les virements sortants (pas pour les revenus).
  const renderRow = ({ line, isIncome }: BudgetRow, withRemaining: boolean) => {
    const over = isIncome ? BigInt(0) : overrunAmount(line);
    const id = line.categoryId;
    const error = errors[id];
    return (
      <TableRow key={id}>
        <TableCell className="font-medium">{line.name}</TableCell>
        <TableCell className="text-right text-xs tabular-nums sm:text-sm">{formatCurrency(line.real)}</TableCell>
        {withRemaining && (
          <TableCell className="whitespace-normal text-right text-xs tabular-nums sm:text-sm">
            {over > BigInt(0) ? (
              <span data-testid="over-budget" className="font-semibold text-warn">
                {t('over', { amount: formatCurrency(over) })}
              </span>
            ) : (
              t('left', { amount: formatCurrency(BigInt(line.remaining) > BigInt(0) ? BigInt(line.remaining) : BigInt(0)) })
            )}
          </TableCell>
        )}
        <TableCell className="min-w-[5.5rem] text-right sm:min-w-40">
          <AmountInput
            aria-label={t('budget_of', { name: line.name })}
            aria-invalid={!!error}
            placeholder={tc('amount_placeholder')}
            disabled={!ready || isPending}
            value={displayValue(reference, drafts, id, locale)}
            onChange={(e) => onEdit(id, e.target.value)}
            className="h-11 text-right tabular-nums"
          />
          {error && (
            <p role="alert" data-testid="row-error" className="mt-1 text-xs text-destructive">
              {error === 'negative' ? t('negative_amount') : t('unreadable_amount')}
            </p>
          )}
          {id in rejected && (
            <p data-testid="rejected-input" className="mt-1 text-xs text-muted-foreground">
              {t('your_input', { value: rejected[id] === '' ? '0' : rejected[id] })}
            </p>
          )}
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <PeriodSelect periods={periods} value={activePeriodId} onChange={onPeriodChange} />
        <PeriodSubtitle period={period} className="text-sm text-muted-foreground" />
        <span className="text-sm text-muted-foreground">{t('budgets_help')}</span>
        <Button
          variant="outline"
          className="min-h-11"
          onClick={onOverwrite}
          disabled={!ready || !templateLines || hasErrors || isPending || isSavingTemplates}
        >
          {isSavingTemplates ? t('overwriting') : t('overwrite')}
        </Button>
        <Link href="/budgets/what-if" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
          {t('what_if_link')}
        </Link>
      </div>

      <ClosedPeriodWarning period={period} />

      {stats && forecast !== undefined && plannedIncome !== undefined && plannedExpenses !== undefined && (
        <Card
          data-testid="budget-figures"
          className="border-2 shadow-sm p-4 max-lg:p-3 grid grid-cols-2 gap-3 lg:flex lg:flex-row lg:flex-wrap lg:gap-x-8 lg:gap-y-3"
        >
          <FigureTile
            label={t('forecast')}
            value={formatCurrency(forecast)}
            amountClassName={grey ? 'opacity-50' : undefined}
            amountProps={{ 'data-testid': 'forecast-figure', 'data-stale': grey }}
            subtext={
              dirty && !hasErrors ? (
                <span className="flex flex-col">
                  {grey && <span data-testid="calculating">{t('calculating')}</span>}
                  {sim && (
                    <span data-testid="forecast-delta">
                      {BigInt(sim.delta) === BigInt(0)
                        ? t('same_as_saved')
                        : t('vs_saved', { amount: signed(sim.delta) })}
                    </span>
                  )}
                  {noEffect && (
                    <span data-testid="no-effect" className="font-semibold">
                      {t('no_effect')}
                    </span>
                  )}
                  {simulation.isError && <span role="alert">{t('simulation_error')}</span>}
                </span>
              ) : null
            }
          />
          <FigureTile
            label={t('planned_income')}
            value={formatCurrency(plannedIncome)}
            amountClassName={grey ? 'opacity-50' : undefined}
            amountProps={{ 'data-stale': grey }}
          />
          <FigureTile
            label={t('total_budgeted')}
            value={formatCurrency(plannedExpenses)}
            amountClassName={grey ? 'opacity-50' : undefined}
            amountProps={{ 'data-stale': grey }}
          />
          {unallocatedFigure && (
            <FigureTile
              label={t('unallocated')}
              value={unallocatedFigure.text}
              amountClassName={`${TONE_CLASS[unallocatedFigure.tone]} ${grey ? 'opacity-50' : ''}`}
              amountProps={{ 'data-testid': 'unallocated-figure', 'data-stale': grey }}
            />
          )}
        </Card>
      )}

      {banner && (
        <div role="alert" data-testid="budgets-banner" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {banner}
        </div>
      )}

      {isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      ) : lines.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          {spendingRows.length > 0 && (
            <Card className="border-2 shadow-sm">
              <CardContent className="overflow-x-auto p-0">
                <Table aria-label={t('expenses_section')} className="[&_td]:px-1.5 [&_th]:px-1.5 sm:[&_td]:px-2 sm:[&_th]:px-2">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('category')}</TableHead>
                      <TableHead className="text-right">{t('real')}</TableHead>
                      <TableHead className="text-right">{t('remaining')}</TableHead>
                      <TableHead className="text-right">{t('budget')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>{spendingRows.map((row) => renderRow(row, true))}</TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          {revenueRows.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('income_section')}</h3>
              <Card className="border-2 shadow-sm">
                <CardContent className="overflow-x-auto p-0">
                  <Table aria-label={t('income_section')} className="[&_td]:px-1.5 [&_th]:px-1.5 sm:[&_td]:px-2 sm:[&_th]:px-2">
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('category')}</TableHead>
                        <TableHead className="text-right">{t('real')}</TableHead>
                        <TableHead className="text-right">{t('budget')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>{revenueRows.map((row) => renderRow(row, false))}</TableBody>
                  </Table>
                </CardContent>
              </Card>
            </section>
          )}
        </>
      )}

      {dirty && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-sm text-muted-foreground">{t('unsaved')}</span>
          <Button variant="outline" className="min-h-11" onClick={onCancel} disabled={isPending}>
            {t('cancel')}
          </Button>
          <Button className="min-h-11" onClick={onSave} disabled={isPending || hasErrors}>
            {isPending ? t('saving') : t('save')}
          </Button>
        </div>
      )}
    </div>
  );
}

const dirtyAfter = (reference: SavedBudget[], drafts: Drafts) => Object.keys(changedDrafts(reference, drafts)).length > 0;
