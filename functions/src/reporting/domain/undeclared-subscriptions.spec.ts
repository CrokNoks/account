import {
  findUndeclaredSubscriptions,
  normalizeLabel,
  SubscriptionRecurring,
  SubscriptionTransaction,
} from './undeclared-subscriptions';
import { subscriptionKey } from './anomaly-keys';

// Aujourd'hui : 15 décembre 2026
const today = new Date('2026-12-15T00:00:00Z');

let seq = 0;
const tx = (
  date: string,
  description = 'Netflix',
  amount = -1399,
  extra: Partial<SubscriptionTransaction> = {},
): SubscriptionTransaction => ({
  id: `t${++seq}`,
  date: new Date(`${date}T00:00:00Z`),
  description,
  amount: BigInt(amount),
  categoryId: 'cat-1',
  pending: false,
  metadata: undefined,
  ...extra,
});

const recurring = (
  description: string,
  amount: number,
): SubscriptionRecurring => ({ description, amount: BigInt(amount) });

const run = (
  transactions: SubscriptionTransaction[],
  recurrings: SubscriptionRecurring[] = [],
  ignoredKeys: ReadonlySet<string> = new Set(),
) =>
  findUndeclaredSubscriptions({
    transactions,
    recurrings,
    ignoredKeys,
    today,
  });

// Trois mois consécutifs se terminant en novembre
const three = (description = 'Netflix', amount = -1399) => [
  tx('2026-09-05', description, amount),
  tx('2026-10-06', description, amount),
  tx('2026-11-05', description, amount),
];

describe('normalizeLabel', () => {
  it('lowercases, drops accents, digits and punctuation, collapses spaces', () => {
    expect(normalizeLabel('PRLV 4521 NETFLIX')).toBe('prlv netflix');
    expect(normalizeLabel('  prlv   8830  netflix ')).toBe('prlv netflix');
    expect(normalizeLabel('Électricité-EDF 12')).toBe('electricite edf');
    expect(normalizeLabel('12345')).toBe('');
  });
});

describe('findUndeclaredSubscriptions', () => {
  it('proposes a series of 3 consecutive months with the last occurrence data (CA1)', () => {
    const ok = run([tx('2026-09-05'), tx('2026-10-06'), tx('2026-11-05')]);
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({
      normalizedLabel: 'netflix',
      label: 'Netflix',
      amount: -1399n,
      categoryId: 'cat-1',
      dayOfMonth: 5,
      occurrences: 3,
    });
    expect(ok[0].key).toBe(subscriptionKey('netflix', 1399n));
  });

  it('keeps the sign of the last occurrence', () => {
    const [p] = run(three('Assurance', -4500));
    expect(p.amount).toBe(-4500n);
  });

  it('groups labels differing by case, spaces and variable digits (CA2)', () => {
    const result = run([
      tx('2026-09-05', 'PRLV 4521 NETFLIX'),
      tx('2026-10-05', 'prlv 8830  netflix'),
      tx('2026-11-05', 'Prlv 12 Netflix'),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].label).toBe('Prlv 12 Netflix');
    expect(result[0].normalizedLabel).toBe('prlv netflix');
  });

  describe('series not proposed (CA3)', () => {
    it('two occurrences in the last month', () => {
      expect(run([...three(), tx('2026-11-20')])).toEqual([]);
    });
    it('two occurrences in an earlier month breaks the run', () => {
      expect(
        run([
          tx('2026-09-05'),
          tx('2026-09-06'),
          tx('2026-10-05'),
          tx('2026-11-05'),
        ]),
      ).toEqual([]);
    });
    it('an amount different by one cent', () => {
      expect(
        run([
          tx('2026-09-05'),
          tx('2026-10-05'),
          tx('2026-11-05', 'Netflix', -1400),
        ]),
      ).toEqual([]);
    });
    it('a day gap above 3 days', () => {
      expect(
        run([tx('2026-09-05'), tx('2026-10-05'), tx('2026-11-09')]),
      ).toEqual([]);
    });
    it('a day gap of exactly 3 days is accepted', () => {
      expect(
        run([tx('2026-09-05'), tx('2026-10-05'), tx('2026-11-08')]),
      ).toHaveLength(1);
    });
    it('only 2 months', () => {
      expect(run([tx('2026-10-05'), tx('2026-11-05')])).toEqual([]);
    });
    it('a missing month in the middle', () => {
      expect(
        run([tx('2026-08-05'), tx('2026-09-05'), tx('2026-11-05')]),
      ).toEqual([]);
    });
    it('a label made of digits only', () => {
      expect(run(three('12345'))).toEqual([]);
    });
  });

  describe('end of the series (CA4)', () => {
    it('proposed when the last occurrence is in the previous month, even if the current month has none', () => {
      expect(run(three())).toHaveLength(1);
    });
    it('proposed when the last occurrence is in the current month', () => {
      expect(
        run([tx('2026-10-05'), tx('2026-11-05'), tx('2026-12-05')]),
      ).toHaveLength(1);
    });
    it('not proposed when the last occurrence is two months before the current one', () => {
      expect(
        run([tx('2026-08-05'), tx('2026-09-05'), tx('2026-10-05')]),
      ).toEqual([]);
    });
    it('uses the previous month across a year boundary', () => {
      const jan = new Date('2027-01-10T00:00:00Z');
      const result = findUndeclaredSubscriptions({
        transactions: [tx('2026-10-05'), tx('2026-11-05'), tx('2026-12-05')],
        recurrings: [],
        ignoredKeys: new Set(),
        today: jan,
      });
      expect(result).toHaveLength(1);
    });
  });

  describe('exclusions (CA5)', () => {
    it('a recurring with the same label and amount covers the series', () => {
      expect(run(three(), [recurring('Netflix', -1399)])).toEqual([]);
    });
    it('a short recurring label included in the series label covers it (whole words)', () => {
      expect(
        run(three('PRLV 4521 NETFLIX'), [recurring('Netflix', -1399)]),
      ).toEqual([]);
    });
    it('a series label included in the recurring label covers it', () => {
      expect(
        run(three('Netflix'), [recurring('Abonnement Netflix', -1399)]),
      ).toEqual([]);
    });
    it('compares the absolute amount of the recurring', () => {
      expect(run(three(), [recurring('Netflix', 1399)])).toEqual([]);
    });
    it('a recurring with another amount does not cover the series', () => {
      expect(run(three(), [recurring('Netflix', -1599)])).toHaveLength(1);
    });
    it('a partial word is not a match (« net » vs « netflix »)', () => {
      expect(run(three(), [recurring('Net', -1399)])).toHaveLength(1);
    });
    it('a recurring whose label is empty once normalized covers nothing', () => {
      expect(run(three(), [recurring('1234', -1399)])).toHaveLength(1);
    });
    it('ignores transactions coming from a recurring (source and recurringId)', () => {
      const fromSource = three().map((t) => ({
        ...t,
        metadata: { source: 'recurring' },
      }));
      const fromId = three().map((t) => ({
        ...t,
        metadata: { recurringId: 'r1' },
      }));
      expect(run(fromSource)).toEqual([]);
      expect(run(fromId)).toEqual([]);
    });
    it('ignores pending transactions, transfers and incomes', () => {
      const pending = three().map((t) => ({ ...t, pending: true }));
      const transfer = three().map((t) => ({
        ...t,
        metadata: { transferId: 'x' },
      }));
      const income = three('Salaire', 250000);
      expect(run(pending)).toEqual([]);
      expect(run(transfer)).toEqual([]);
      expect(run(income)).toEqual([]);
    });
  });

  describe('ignored series (CA7)', () => {
    it('is not proposed once its key is ignored', () => {
      const ignored = new Set([subscriptionKey('netflix', 1399n)]);
      expect(run(three(), [], ignored)).toEqual([]);
    });
    it('comes back when the amount changes', () => {
      const ignored = new Set([subscriptionKey('netflix', 1399n)]);
      expect(run(three('Netflix', -1599), [], ignored)).toHaveLength(1);
    });
    it('other series are unaffected', () => {
      const ignored = new Set([subscriptionKey('netflix', 1399n)]);
      expect(
        run([...three(), ...three('Spotify', -999)], [], ignored),
      ).toHaveLength(1);
    });
  });

  describe('end of month', () => {
    it('31st, 28th (February), 31st is one series', () => {
      const result = findUndeclaredSubscriptions({
        transactions: [tx('2027-01-31'), tx('2027-02-28'), tx('2027-03-31')],
        recurrings: [],
        ignoredKeys: new Set(),
        today: new Date('2027-04-10T00:00:00Z'),
      });
      expect(result).toHaveLength(1);
      expect(result[0].dayOfMonth).toBe(31);
    });
    it('30th, 28th, 29th is one series (last day 29)', () => {
      const result = findUndeclaredSubscriptions({
        transactions: [tx('2027-01-30'), tx('2027-02-28'), tx('2027-03-29')],
        recurrings: [],
        ignoredKeys: new Set(),
        today: new Date('2027-04-10T00:00:00Z'),
      });
      expect(result).toHaveLength(1);
      expect(result[0].dayOfMonth).toBe(29);
    });
    it('does not wrap between the end and the start of a month (30th and 2nd)', () => {
      expect(
        run([tx('2026-09-30'), tx('2026-10-02'), tx('2026-11-30')]),
      ).toEqual([]);
    });
  });

  it('sorts proposals by day of month then label', () => {
    const result = run([
      tx('2026-09-10', 'Zed', -100),
      tx('2026-10-10', 'Zed', -100),
      tx('2026-11-10', 'Zed', -100),
      ...three('Alpha', -200),
    ]);
    expect(result.map((p) => p.normalizedLabel)).toEqual(['alpha', 'zed']); // alpha : jour 5, zed : jour 10;
  });
});
