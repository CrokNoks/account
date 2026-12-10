import { subscriptionKey } from './anomaly-keys';

/**
 * Repérage des séries (« abonnements ») non déclarées en récurrentes. Fonction pure,
 * règles dans specs/abonnements-non-declares/conception.md. Montants en centimes (bigint).
 */
export interface SubscriptionTransaction {
  id: string;
  date: Date; // date calendaire à minuit UTC
  description: string;
  amount: bigint;
  categoryId: string | null;
  pending: boolean;
  metadata?: Record<string, any>;
}

export interface SubscriptionRecurring {
  description: string;
  amount: bigint;
}

export interface SubscriptionProposal {
  key: string;
  normalizedLabel: string;
  label: string;
  amount: bigint; // signe de la dernière occurrence
  categoryId: string | null;
  dayOfMonth: number;
  occurrences: number;
}

const MIN_MONTHS = 3;
const DAY_TOLERANCE = 3;

/** Minuscules, sans accents, chiffres et ponctuation remplacés par des espaces. */
export function normalizeLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();
}

const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
const daysInMonth = (index: number) =>
  new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0)).getUTCDate();
const abs = (n: bigint) => (n < 0n ? -n : n);

// Libellé égal ou inclus par mots entiers (dans un sens ou dans l'autre).
function labelsOverlap(a: string, b: string): boolean {
  if (!a || !b) return false;
  return ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `);
}

function isCandidate(t: SubscriptionTransaction): boolean {
  return (
    t.amount < 0n &&
    !t.pending &&
    !t.metadata?.transferId &&
    t.metadata?.source !== 'recurring' &&
    !t.metadata?.recurringId
  );
}

// Dernière série : mois consécutifs se terminant au dernier mois, une occurrence chacun.
function trailingRun(
  occurrences: SubscriptionTransaction[],
): SubscriptionTransaction[] {
  const byMonth = new Map<number, SubscriptionTransaction[]>();
  for (const t of occurrences) {
    const m = monthIndex(t.date);
    byMonth.set(m, [...(byMonth.get(m) ?? []), t]);
  }
  const last = Math.max(...byMonth.keys());
  const run: SubscriptionTransaction[] = [];
  for (let m = last; byMonth.get(m)?.length === 1; m--) {
    run.unshift(byMonth.get(m)![0]);
  }
  return run;
}

export function findUndeclaredSubscriptions(input: {
  transactions: SubscriptionTransaction[];
  recurrings: SubscriptionRecurring[];
  ignoredKeys: ReadonlySet<string>;
  today: Date;
}): SubscriptionProposal[] {
  const currentMonth = monthIndex(input.today);
  const groups = new Map<string, SubscriptionTransaction[]>();
  for (const t of input.transactions) {
    const label = normalizeLabel(t.description);
    if (!label || !isCandidate(t)) continue;
    const k = `${label}|${t.amount}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }

  const declared = input.recurrings.map((r) => ({
    label: normalizeLabel(r.description),
    amount: abs(r.amount),
  }));

  const proposals: SubscriptionProposal[] = [];
  for (const occurrences of groups.values()) {
    const run = trailingRun(occurrences);
    if (run.length < MIN_MONTHS) continue;
    const last = run[run.length - 1];
    if (monthIndex(last.date) < currentMonth - 1) continue;
    const day = last.date.getUTCDate();
    const regular = run.every(
      (t) =>
        Math.abs(
          t.date.getUTCDate() - Math.min(day, daysInMonth(monthIndex(t.date))),
        ) <= DAY_TOLERANCE,
    );
    if (!regular) continue;

    const normalizedLabel = normalizeLabel(last.description);
    const key = subscriptionKey(normalizedLabel, abs(last.amount));
    if (input.ignoredKeys.has(key)) continue;
    if (
      declared.some(
        (r) =>
          r.amount === abs(last.amount) &&
          labelsOverlap(r.label, normalizedLabel),
      )
    )
      continue;

    proposals.push({
      key,
      normalizedLabel,
      label: last.description,
      amount: last.amount,
      categoryId: last.categoryId,
      dayOfMonth: day,
      occurrences: run.length,
    });
  }

  return proposals.sort(
    (a, b) =>
      a.dayOfMonth - b.dayOfMonth ||
      a.normalizedLabel.localeCompare(b.normalizedLabel),
  );
}
