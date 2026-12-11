/**
 * Courbe « Et si » : solde À venir de chaque jour restant, ancrée sur le prévu.
 * Fonction pure, centimes entiers (bigint), aucun flottant.
 *
 * Le prévu vaut : départ + Σ réel + Σ revenu attendu - Σ budget restant. La courbe part du
 * réel À venir d'aujourd'hui, pose les transactions connues (pending, datées après aujourd'hui)
 * à leur date, répartit le budget restant et le revenu attendu au rythme passé, et pose ce qui
 * sépare encore le total du prévu (`anchorGap`, 0 en nominal) sur le premier jour restant : le
 * dernier point égale le prévu par construction, sans ajustement final.
 *
 * Jour j = nombre de jours depuis le début de la période (jour 0 = premier jour).
 */
export interface WhatIfCurveInput {
  /** Jour d'aujourd'hui. */
  todayIndex: number;
  /** Dernier jour de la période. */
  endIndex: number;
  /** Réel À venir d'aujourd'hui (jour inclus). */
  todayBalance: bigint;
  /** Prévu de fin (enregistré ou simulé). */
  targetBalance: bigint;
  /** Transactions connues non comptées dans À venir, montant signé. */
  known: Array<{ day: number; amount: bigint }>;
  /** Une par catégorie à répartir : `amount` > 0, `sign` +1 (entrée) ou -1 (sortie). */
  buckets: Array<{
    amount: bigint;
    sign: 1 | -1;
    weights: Map<number, bigint>;
  }>;
}

export interface WhatIfCurveResult {
  /** Du jour d'aujourd'hui au dernier jour restant. */
  points: Array<{ day: number; balance: bigint }>;
  /** Solde minimal d'aujourd'hui (compris) à la fin ; à égalité, le jour le plus tôt. */
  lowest: { day: number; balance: bigint };
  anchorGap: bigint;
}

const ZERO = BigInt(0);

/** Répartit `amount` sur `days` au prorata des poids : division entière, reliquat au dernier jour. */
function spread(
  amount: bigint,
  weights: Map<number, bigint>,
  days: number[],
): Map<number, bigint> {
  const raw = days.map((d) => weights.get(d) ?? ZERO);
  const total = raw.reduce((a, b) => a + b, ZERO);
  const w = total === ZERO ? days.map(() => BigInt(1)) : raw;
  const divisor = total === ZERO ? BigInt(days.length) : total;
  const shares = new Map<number, bigint>();
  let given = ZERO;
  days.forEach((d, i) => {
    const part = (amount * w[i]) / divisor;
    shares.set(d, part);
    given += part;
  });
  const lastDay = days[days.length - 1];
  shares.set(lastDay, (shares.get(lastDay) ?? ZERO) + (amount - given));
  return shares;
}

export function buildWhatIfCurve(input: WhatIfCurveInput): WhatIfCurveResult {
  const { todayIndex: n, endIndex, todayBalance, targetBalance } = input;
  // Période en retard : aucun jour ne reste, tout est posé sur aujourd'hui.
  const late = n >= endIndex;
  const last = Math.max(endIndex, n);
  const days: number[] = [];
  if (late) days.push(n);
  else for (let d = n + 1; d <= last; d++) days.push(d);

  const flux = new Map<number, bigint>();
  const add = (day: number, amount: bigint) =>
    flux.set(day, (flux.get(day) ?? ZERO) + amount);

  for (const b of input.buckets) {
    for (const [day, part] of spread(b.amount, b.weights, days))
      add(day, BigInt(b.sign) * part);
  }
  const first = days[0];
  const lastRemaining = days[days.length - 1];
  for (const k of input.known)
    add(Math.min(Math.max(k.day, first), lastRemaining), k.amount);

  let total = todayBalance;
  for (const v of flux.values()) total += v;
  const anchorGap = targetBalance - total;
  add(first, anchorGap);

  const points: WhatIfCurveResult['points'] = [];
  let balance = todayBalance;
  if (!late) points.push({ day: n, balance });
  for (const day of days) {
    balance += flux.get(day) ?? ZERO;
    points.push({ day, balance });
  }

  let lowest = points[0];
  for (const p of points) if (p.balance < lowest.balance) lowest = p;
  return { points, lowest: { ...lowest }, anchorGap };
}
