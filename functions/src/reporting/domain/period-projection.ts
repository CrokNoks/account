import { addDaysDateOnly } from '../../shared/domain/date-only';
import { EQUIVALENT_DAYS } from '../../shared/domain/recurring-equivalence';
import { recurringOccurrences } from '../../shared/domain/recurring-day';
import {
  readDueDate,
  readRecurringId,
} from '../../shared/domain/recurring-due-date';
import { occurrenceKey, settleOccurrences } from './recurring-already-paid';

/**
 * Projection de fin de période (spec projection-periode). Fonction pure : aucune
 * lecture de base, aucun `Date.now`. Montants en centimes entiers (`bigint`).
 *
 * Jour j = nombre de jours depuis le début de la période (jour 0 = début).
 * Projeté = « À venir » d'aujourd'hui + ce que la période précédente a fait
 * après son J+n (rejeu), + les transactions de la période ouverte retenues
 * (pending non récurrentes, pending récurrentes absentes de la précédente,
 * non pending datées après aujourd'hui). Exception : une catégorie à récurrente
 * avec une saisie retenue n'est pas rejouée et compte toutes ses saisies pending.
 * Enfin, chaque occurrence d'une récurrente du compte datée après aujourd'hui
 * (jusqu'à lastDay) est comptée à sa date si aucune transaction de la période
 * ouverte ne la règle (`settleOccurrences`) et si sa récurrente est absente de
 * la précédente ou sa catégorie sans rejeu.
 */

export interface ProjectionTransaction {
  date: Date;
  amount: bigint;
  categoryId: string | null;
  pending: boolean;
  metadata?: unknown;
  /** Pour reconnaître les échéances réglées ; à défaut, un identifiant d'ordre. */
  id?: string;
  description?: string;
}

export interface ProjectionRecurring {
  id: string;
  categoryId: string | null;
  description: string;
  amount: bigint;
  dayOfMonth: number;
}

export interface PeriodProjectionInput {
  /** Dates calendaires (minuit UTC). */
  start: Date;
  end: Date;
  today: Date;
  /** Solde initial + non pending avant le début. */
  startNonPending: bigint;
  /** Fenêtre de la période ouverte (`isInPeriodWindow`). */
  transactions: ProjectionTransaction[];
  /** Catégories ayant au moins une récurrente configurée sur le compte. */
  recurringCategoryIds: ReadonlySet<string>;
  /** Récurrentes du compte (une récurrente supprimée n'existe plus : pas d'état « arrêtée »). */
  recurrings: ProjectionRecurring[];
  previous: {
    start: Date;
    end: Date;
    startNonPending: bigint;
    /** Fenêtre de la précédente ; ce qui dépasse `end` est ignoré. */
    transactions: ProjectionTransaction[];
  };
}

export interface ProjectionPoint {
  day: number;
  date: string;
  actual: bigint | null;
  projected: bigint | null;
  previous: bigint | null;
}

export interface PeriodProjection {
  points: ProjectionPoint[];
  todayDay: number;
  lastDay: number;
  upcomingToday: bigint;
  finalBalance: bigint;
  /** Flux projetés par catégorie (null = sans catégorie), somme = finalBalance - upcomingToday. */
  byCategory: Array<{ categoryId: string | null; amount: bigint }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayIndex = (from: Date, to: Date): number =>
  Math.round((to.getTime() - from.getTime()) / DAY_MS);

export function buildPeriodProjection(
  input: PeriodProjectionInput,
): PeriodProjection {
  const { start, end, today, previous } = input;
  const n = Math.max(0, dayIndex(start, today));
  const openLength = dayIndex(start, end);
  const prevLength = dayIndex(previous.start, previous.end);
  const lastDay = Math.min(prevLength, openLength);
  const horizon = Math.max(n, prevLength);

  // Une valeur par jour de 0 à `size - 1` : flux du jour, puis cumul.
  const cumulate = (
    startBalance: bigint,
    flows: Map<number, bigint>,
    upTo: number,
  ): bigint[] => {
    const out: bigint[] = [];
    let balance = startBalance;
    for (let j = 0; j <= upTo; j++) {
      balance += flows.get(j) ?? BigInt(0);
      out.push(balance);
    }
    return out;
  };
  const addTo = (m: Map<number, bigint>, day: number, amount: bigint) =>
    m.set(day, (m.get(day) ?? BigInt(0)) + amount);

  // Réel : non pending jusqu'à aujourd'hui.
  const actualFlows = new Map<number, bigint>();
  for (const x of input.transactions) {
    if (x.pending || x.date > today) continue;
    addTo(actualFlows, dayIndex(start, x.date), x.amount);
  }
  const actual = cumulate(input.startNonPending, actualFlows, n);
  const upcomingToday = actual[n];

  // Précédente : ses vrais soldes À venir (non pending).
  const previousFlows = new Map<number, bigint>();
  const previousRecurring = new Set<string>();
  const replay: Array<{ day: number; t: ProjectionTransaction }> = [];
  for (const x of previous.transactions) {
    if (x.date > previous.end) continue;
    const k = dayIndex(previous.start, x.date);
    const prid = readRecurringId(x.metadata);
    if (prid) previousRecurring.add(prid);
    if (!x.pending) addTo(previousFlows, k, x.amount);
    if (k > n && k <= lastDay) replay.push({ day: k, t: x });
  }
  const previousCurve = cumulate(
    previous.startNonPending,
    previousFlows,
    prevLength,
  );

  // Flux projetés : rejeu + retenues de la période ouverte.
  const projecting = lastDay > n;
  const projectedFlows = new Map<number, bigint>();
  const categoryFlows = new Map<string | null, bigint>();
  const project = (day: number, x: ProjectionTransaction) => {
    addTo(projectedFlows, day, x.amount);
    categoryFlows.set(
      x.categoryId,
      (categoryFlows.get(x.categoryId) ?? BigInt(0)) + x.amount,
    );
  };
  if (projecting) {
    // Catégorie à récurrente avec une saisie retenue (pending, ou non pending
    // datée après aujourd'hui) : la saisie remplace le rejeu de la catégorie.
    const entered = (x: ProjectionTransaction) => x.pending || x.date > today;
    const noReplay = new Set<string>();
    for (const x of input.transactions) {
      if (
        x.categoryId &&
        input.recurringCategoryIds.has(x.categoryId) &&
        entered(x)
      )
        noReplay.add(x.categoryId);
    }
    for (const r of replay) {
      if (r.t.categoryId && noReplay.has(r.t.categoryId)) continue;
      project(r.day, r.t);
    }
    const knownIds = new Set(input.recurrings.map((r) => r.id));
    const toSettle = (x: ProjectionTransaction, i: number) => ({
      id: x.id ?? `tx-${i}`,
      date: x.date,
      categoryId: x.categoryId,
      description: x.description ?? '',
      amount: x.amount,
      recurringId: readRecurringId(x.metadata),
      dueDate: readDueDate(x.metadata),
    });
    // Récurrente présente dans la précédente : lien recurringId, ou une de ses
    // occurrences y est réglée (équivalence : transactions importées sans lien).
    const previousPaid = new Set(previousRecurring);
    const previousSettled = settleOccurrences(
      input.recurrings.flatMap((r) =>
        recurringOccurrences(
          r.dayOfMonth,
          addDaysDateOnly(previous.start, -EQUIVALENT_DAYS),
          addDaysDateOnly(previous.end, EQUIVALENT_DAYS),
        ).map((date) => ({
          recurringId: r.id,
          categoryId: r.categoryId,
          description: r.description,
          amount: r.amount,
          date,
        })),
      ),
      previous.transactions.filter((x) => x.date <= previous.end).map(toSettle),
      knownIds,
    );
    for (const key of previousSettled.keys())
      previousPaid.add(key.slice(0, key.lastIndexOf('|')));
    for (const x of input.transactions) {
      const rid = readRecurringId(x.metadata);
      const kept = x.pending
        ? !(rid && previousPaid.has(rid)) ||
          (x.categoryId !== null && noReplay.has(x.categoryId))
        : x.date > today;
      if (!kept) continue;
      const day = Math.min(Math.max(dayIndex(start, x.date), n + 1), lastDay);
      project(day, x);
    }

    // Récurrentes du compte non réglées dans la période ouverte. Occurrences lues
    // avec la marge d'équivalence de chaque côté (une transaction ne règle qu'une
    // occurrence, même voisine), puis bornées à ]aujourd'hui, lastDay].
    const occurrences = input.recurrings.flatMap((r) =>
      recurringOccurrences(
        r.dayOfMonth,
        addDaysDateOnly(start, -EQUIVALENT_DAYS),
        addDaysDateOnly(end, EQUIVALENT_DAYS),
      ).map((date) => ({
        recurringId: r.id,
        categoryId: r.categoryId,
        description: r.description,
        amount: r.amount,
        date,
      })),
    );
    const settled = settleOccurrences(
      occurrences,
      input.transactions.map(toSettle),
      knownIds,
    );
    for (const o of occurrences) {
      const day = dayIndex(start, o.date);
      if (day < 0 || day > lastDay || o.date <= today) continue;
      if (settled.has(occurrenceKey(o.recurringId, o.date))) continue;
      const replayed =
        previousPaid.has(o.recurringId) &&
        !(o.categoryId !== null && noReplay.has(o.categoryId));
      if (replayed) continue;
      // Comme les saisies retenues : jamais avant n+1 (période future, jour 0).
      project(Math.max(day, n + 1), { ...o, pending: true });
    }
  }

  const projected: Array<bigint | null> = [];
  if (projecting) {
    let balance = upcomingToday;
    for (let j = n; j <= lastDay; j++) {
      if (j > n) balance += projectedFlows.get(j) ?? BigInt(0);
      projected[j] = balance;
    }
  }
  const finalBalance = projecting
    ? (projected[lastDay] as bigint)
    : upcomingToday;

  const points: ProjectionPoint[] = [];
  for (let j = 0; j <= horizon; j++) {
    points.push({
      day: j,
      date: new Date(start.getTime() + j * DAY_MS).toISOString().slice(0, 10),
      actual: j <= n ? actual[j] : null,
      projected: projected[j] ?? null,
      previous: j <= prevLength ? previousCurve[j] : null,
    });
  }

  const byCategory = [...categoryFlows.entries()]
    .map(([categoryId, amount]) => ({ categoryId, amount }))
    .sort((a, b) =>
      a.amount === b.amount
        ? (a.categoryId ?? '').localeCompare(b.categoryId ?? '')
        : a.amount < b.amount
          ? -1
          : 1,
    );

  return {
    points,
    todayDay: n,
    lastDay,
    upcomingToday,
    finalBalance,
    byCategory,
  };
}
