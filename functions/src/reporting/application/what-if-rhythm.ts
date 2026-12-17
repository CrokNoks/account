import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { Period } from '../../periods/domain/period.entity';
import { addDaysDateOnly, toDateOnly } from '../../shared/domain/date-only';
import type { PeriodForecast } from '../domain/period-forecast';
import {
  filterPeriodWindow,
  toWindowPeriod,
} from '../../shared/domain/period-window';
import type {
  WhatIfCurveInput,
  WhatIfCurveResult,
} from '../domain/what-if-curve';

/**
 * Rythme passé et mise en forme des courbes « Et si », partagés par la courbe de la période
 * (`simulate-what-if-curve`) et la période suivante (`simulate-what-if-next-period`).
 */

export interface WhatIfCurveLineResponse {
  points: Array<{ date: string; balance: string }>;
  lowest: { date: string; balance: string };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ZERO = BigInt(0);

export const dayIndex = (from: Date, to: Date): number =>
  Math.round((to.getTime() - from.getTime()) / DAY_MS);

/** Période fermée dont le début est le plus proche avant celui de la période (comme la Projection). */
export function findPrevious(period: Period, all: Period[]): Period | null {
  let best: Period | null = null;
  for (const p of all) {
    if (p.isActive || p.startDate >= period.startDate) continue;
    if (!best || p.startDate > best.startDate) best = p;
  }
  return best;
}

/** Flux net de la précédente par catégorie et par jour depuis son début (pending comprises). */
export async function previousNetByCategory(
  transactionRepository: TransactionRepository,
  accountId: string,
  previous: Period,
  categories: Array<{ id: string; isPeriodTrigger: boolean }>,
): Promise<Map<string, Map<number, bigint>>> {
  const loaded = await transactionRepository.findAllByAccountUnpaginated(
    accountId,
    { startDate: previous.startDate, endDate: previous.endDate ?? undefined },
  );
  const window = toWindowPeriod(previous, categories);
  const out = new Map<string, Map<number, bigint>>();
  for (const t of filterPeriodWindow(loaded, window)) {
    if (!t.categoryId) continue;
    const days = out.get(t.categoryId) ?? new Map<number, bigint>();
    const d = dayIndex(previous.startDate, t.date);
    days.set(d, (days.get(d) ?? ZERO) + t.amount);
    out.set(t.categoryId, days);
  }
  return out;
}

/** Poids du jour = ce que la précédente a sorti (-1) ou reçu (+1) dans la catégorie ce jour-là. */
export function pastWeights(
  net: Map<number, bigint> | undefined,
  sign: 1 | -1,
): Map<number, bigint> {
  const out = new Map<number, bigint>();
  if (!net) return out;
  for (const [day, value] of net) {
    const w = sign === 1 ? value : -value;
    if (w > ZERO) out.set(day, w);
  }
  return out;
}

/** Un seau par catégorie à répartir : reste à sortir (-1) et reste à recevoir (+1) du prévu. */
export function bucketsFromForecast(
  forecast: Pick<PeriodForecast, 'remainingByCategory' | 'expectedByCategory'>,
  netByCategory: Map<string, Map<number, bigint>>,
): WhatIfCurveInput['buckets'] {
  return [
    ...forecast.remainingByCategory.map((c) => ({
      amount: c.remaining,
      sign: -1 as const,
      weights: pastWeights(netByCategory.get(c.categoryId), -1),
    })),
    ...forecast.expectedByCategory.map((c) => ({
      amount: c.expected,
      sign: 1 as const,
      weights: pastWeights(netByCategory.get(c.categoryId), 1),
    })),
  ];
}

/**
 * Courbe en dates et en texte. `leading` : points déjà connus avant ceux de la courbe
 * (le réel des jours passés).
 */
export function toLineResponse(
  start: Date,
  curve: Pick<WhatIfCurveResult, 'points' | 'lowest'>,
  leading: Array<{ day: number; balance: bigint }> = [],
): WhatIfCurveLineResponse {
  return {
    points: [...leading, ...curve.points].map((p) => ({
      date: toDateOnly(addDaysDateOnly(start, p.day)),
      balance: p.balance.toString(),
    })),
    lowest: {
      date: toDateOnly(addDaysDateOnly(start, curve.lowest.day)),
      balance: curve.lowest.balance.toString(),
    },
  };
}
