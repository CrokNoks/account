export interface ReportingStats {
  startBalance: string;
  realIncome: string;
  plannedIncome: string;
  realExpenses: string;
  plannedExpenses: string;
  /** Σ |budget| des dépenses et de l'épargne, sans les virements (rythme de dépense). Absent d'un back plus ancien : `plannedExpenses` en tenait lieu. */
  plannedExpensesExTransfers?: string;
  realBankBalance: string;
  upcomingBalance: string;
  forecastBalance: string;
  /** Composition du prévu : lignes signées en centimes (voir docs/reporting.md). */
  cardTotal: string;
  cardCount: number;
  billsTotal: string;
  /** CB non pointées et factures `pending` datées avant le début de la période (signé). */
  /** Absent d'un back plus ancien : lu comme 0. */
  reportsTotal?: string;
  budgetRemaining: string;
  /** Reste par catégorie du « budget restant » (centimes, positif), tel que fourni par le back. Absent d'un back plus ancien. */
  budgetRemainingDetail?: { categoryId: string; name: string; remaining: string }[];
  expectedIncome: string;
}

export interface SpendingPacePoint {
  day: number;
  date: string;
  cumulative: string;
  previousCumulative: string | null;
}

export interface SpendingPace {
  points: SpendingPacePoint[];
  previousPeriodId: string | null;
  gap: string | null;
}

/** Prévu que donneraient les stats si les budgets saisis étaient enregistrés (centimes, texte). */
export interface ForecastSimulation {
  forecastBalance: string;
  savedForecastBalance: string;
  delta: string;
  incomeEffect: string;
  expensesEffect: string;
  plannedIncome: string;
  plannedExpenses: string;
  realIncome: string;
  realExpenses: string;
}

export interface BudgetCategoryBreakdown {
  categoryId: string;
  name: string;
  real: string;
  budget: string;
  remaining: string;
  percentage: number;
  color?: string;
  /** Virements seulement : sens calculé par le back. Absent d'un back plus ancien : lu comme entrant. */
  direction?: 'outgoing' | 'incoming';
}

export interface BudgetBreakdownResponse {
  income: BudgetCategoryBreakdown[];
  expenses: BudgetCategoryBreakdown[];
  savings: BudgetCategoryBreakdown[];
  transfers: BudgetCategoryBreakdown[];
}

export interface EvolutionDataPoint {
  periodId: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  realIncome: string;
  realExpenses: string;
  forecastBalance: string;
  realBankBalance: string;
  categories?: Record<string, string>;
}

export interface CashflowEvent {
  date: string;
  description: string;
  amount: string;
  projectedBalance: string;
  type: 'current_balance' | 'recurring';
}

export interface CashflowForecastResponse {
  currentBalance: string;
  events: CashflowEvent[];
  /** Jour 0 de la courbe, donné par le back (fuseau métier) ; le front n'utilise pas la date du navigateur. */
  startDate: string;
  /** Plus bas solde de fin de journée de l'horizon, calculé par le back (le front ne le recalcule pas). */
  lowPoint: { date: string; balance: string };
}

export interface CalendarEvent {
  id: string;
  date: string;
  description: string;
  amount: string;
  type: 'actual' | 'recurring';
  categoryId: string | null;
  /** Facture en attente (transaction `pending`) ; toujours fourni par le back (faux pour une récurrence projetée). */
  pending: boolean;
}

export interface Anomaly {
  id: string;
  type: 'duplicate' | 'outlier';
  title?: string;
  description: string;
  severity: 'low' | 'medium' | 'high';
  transactionIds: string[];
  metadata?: Record<string, unknown>;
}

export interface ComparisonPoint {
  categoryId: string;
  name: string;
  period1Real: string;
  period2Real: string;
  diff: string;
  percentageDiff: number;
}

export interface PeriodComparisonResponse {
  income: ComparisonPoint[];
  expenses: ComparisonPoint[];
  savings: ComparisonPoint[];
  transfers: ComparisonPoint[];
}

export interface CategoryOverrunItem {
  categoryId: string;
  name: string;
  budget: string;
  real: string;
  overrun: string;
}

export interface PeriodOverruns {
  periodId: string;
  startDate: string;
  endDate: string;
  overruns: CategoryOverrunItem[];
}

export interface OverrunsByPeriodResponse {
  periods: PeriodOverruns[];
}

export interface CategoryOverrunChartPoint {
  periodId: string;
  startDate: string;
  endDate: string;
  budget: string;
  /** Réel signé en centimes (dépense négative), `pending` exclues. */
  real: string;
  overrun: string;
}

export interface CategoryOverrunsChartResponse {
  categoryId: string;
  points: CategoryOverrunChartPoint[];
}

export interface PeriodProjectionPoint {
  day: number;
  date: string;
  actual: string | null;
  projected: string | null;
  previous: string | null;
}

/** Réponse de la projection de fin de période (montants en centimes, chaînes). Sans `ok`, aucune courbe ni montant. */
export type PeriodProjection =
  | { status: 'no_previous'; previousPeriodId: string | null }
  | { status: 'no_end_date'; previousPeriodId: string | null }
  | {
      status: 'ok';
      previousPeriodId: string;
      points: PeriodProjectionPoint[];
      todayDay: number;
      lastDay: number;
      upcomingToday: string;
      finalBalance: string;
      byCategory: Array<{ categoryId: string | null; amount: string }>;
    };

/** Série de dépenses qui revient chaque mois sans être déclarée en récurrente. `amount` : centimes, signe de la dernière occurrence. */
export interface UndeclaredSubscription {
  normalizedLabel: string;
  label: string;
  amount: string;
  categoryId: string | null;
  dayOfMonth: number;
  occurrences: number;
}

/** Courbe « Et si » : solde À venir jour par jour (centimes en texte, dates `YYYY-MM-DD`). */
export interface WhatIfCurvePoint {
  date: string;
  balance: string;
}
export interface WhatIfCurveLine {
  points: WhatIfCurvePoint[];
  /** Point bas d'aujourd'hui à la fin de la période. */
  lowest: WhatIfCurvePoint;
}
export interface WhatIfCurve {
  status: 'ok' | 'no_end_date' | 'no_previous';
  saved?: WhatIfCurveLine;
  /** Absent tant qu'aucun budget n'est simulé. */
  simulated?: WhatIfCurveLine | null;
}

export interface WhatIfNextLine extends WhatIfCurveLine {
  startBalance: string;
  forecastBalance: string;
}
/** Période suivante simulée (route `what-if-next`) : seul `status` est présent hors `ok`. */
export interface WhatIfNext {
  status: 'ok' | 'no_end_date' | 'no_previous';
  startDate?: string;
  endDate?: string;
  /** Montants par défaut des nouvelles périodes, signés (un virement sortant est négatif). */
  defaults?: Array<{ categoryId: string; amount: string }>;
  saved?: WhatIfNextLine;
  /** Null tant que ni l'active ni la suivante ne sont modifiées. */
  simulated?: WhatIfNextLine | null;
}
