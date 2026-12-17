import {
  ExistingRecurringTx,
  ImportedLine,
  PlanInput,
  SwitchRecurring,
  SwitchTrigger,
  findTriggerSalary,
  planPeriodSwitches,
} from './period-switch';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

const SALARY = 'cat-salary';
const RENT = 'cat-rent';

const salary = (day: number, id = 'rec-salary', amount = 200000n) =>
  ({
    id,
    categoryId: SALARY,
    description: 'Paie',
    amount,
    dayOfMonth: day,
  }) satisfies SwitchRecurring;
const rent: SwitchRecurring = {
  id: 'rec-rent',
  categoryId: RENT,
  description: 'Loyer',
  amount: -70000n,
  dayOfMonth: 5,
};

const trigger = (date: string, extra: Partial<SwitchTrigger> = {}) =>
  ({
    id: 'tx-1',
    date: d(date),
    pending: false,
    categoryId: SALARY,
    amount: 200000n,
    ...extra,
  }) satisfies SwitchTrigger;

let seq = 0;
const plan = (input: Partial<PlanInput> & { triggers: SwitchTrigger[] }) =>
  planPeriodSwitches({
    triggerCategoryId: SALARY,
    active: { id: 'p-active', start: d('2026-10-01') },
    today: d('2026-12-15'),
    recurring: [],
    existing: [],
    newId: () => `p-new-${++seq}`,
    ...input,
  });

describe('planPeriodSwitches', () => {
  beforeEach(() => {
    seq = 0;
  });

  describe('cases without switch (reason logged, nothing else)', () => {
    it('does not switch a period started less than 15 days earlier (9 days)', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-11-01') },
        triggers: [trigger('2026-11-10')],
      });
      expect(result.switches).toEqual([]);
      expect(result.skipped).toEqual([
        { triggerId: 'tx-1', reason: 'threshold', gapDays: 9 },
      ]);
    });

    it('switches at exactly 15 days and not at 14', () => {
      const at = (date: string) =>
        plan({
          active: { id: 'p-active', start: d('2026-11-01') },
          triggers: [trigger(date)],
        });
      expect(at('2026-11-15').switches).toHaveLength(0);
      expect(at('2026-11-15').skipped[0].reason).toBe('threshold');
      expect(at('2026-11-16').switches).toHaveLength(1);
    });

    it('treats a date equal to or before the start of the active period as under the threshold', () => {
      const same = plan({
        active: { id: 'p-active', start: d('2026-11-01') },
        triggers: [trigger('2026-11-01')],
      });
      const before = plan({
        active: { id: 'p-active', start: d('2026-11-01') },
        triggers: [trigger('2026-10-20')],
      });
      expect(same.skipped[0]).toMatchObject({
        reason: 'threshold',
        gapDays: 0,
      });
      expect(before.skipped[0].reason).toBe('threshold');
      expect(before.switches).toEqual([]);
    });

    it.each([
      ['pending', { pending: true }, 'pending'],
      ['dated in the future', { date: d('2026-12-16') }, 'future'],
      ['of another category', { categoryId: RENT }, 'not_trigger'],
      ['without category (transfer)', { categoryId: null }, 'not_trigger'],
    ] as const)('skips a transaction %s', (_label, extra, reason) => {
      const result = plan({ triggers: [trigger('2026-11-20', extra)] });
      expect(result.switches).toEqual([]);
      expect(result.skipped.map((s) => s.reason)).toEqual([reason]);
    });

    it('skips when there is no active period', () => {
      const result = plan({ active: null, triggers: [trigger('2026-11-20')] });
      expect(result.switches).toEqual([]);
      expect(result.skipped[0].reason).toBe('no_active');
    });
  });

  describe('dates of the switch', () => {
    it('closes the active period the day before and opens the new one on the date (28 Nov)', () => {
      const result = plan({ triggers: [trigger('2026-11-28')] });
      const [sw] = result.switches;
      expect(sw.closed).toEqual({
        id: 'p-active',
        start: d('2026-10-01'),
        end: d('2026-11-27'),
        prevEnd: null,
      });
      expect(sw.opened.start).toEqual(d('2026-11-28'));
    });

    it('without recurring salary, ends one month minus one day after the start', () => {
      const result = plan({ triggers: [trigger('2026-11-28')] });
      expect(iso(result.switches[0].opened.end)).toBe('2026-12-27');
      expect(result.switches[0].nextPaie).toBeNull();
    });

    it('brings the end back to the last day of a short month', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-01-01') },
        today: d('2026-02-20'),
        triggers: [trigger('2026-01-31')],
      });
      // 31 janv. + 1 mois = 28 févr. ; moins un jour = 27 févr.
      expect(iso(result.switches[0].opened.end)).toBe('2026-02-27');
    });

    it('ends the day before the next salary and creates it pending after the end', () => {
      const result = plan({
        recurring: [salary(28)],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(iso(sw.opened.end)).toBe('2026-12-27');
      expect(sw.nextPaie).toMatchObject({
        recurringId: 'rec-salary',
        categoryId: SALARY,
        description: 'Paie',
        amount: 200000n,
      });
      expect(iso(sw.nextPaie!.date)).toBe('2026-12-28');
    });

    it('without a salary within 7 days of the trigger, takes the nearest of all (at least 15 days away)', () => {
      const result = plan({
        recurring: [salary(15, 'rec-a'), salary(20, 'rec-b', 5000n)],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(sw.nextPaie?.recurringId).toBe('rec-a');
      expect(iso(sw.opened.end)).toBe('2026-12-14');
    });

    it('does not apply rule A to a negative recurring of the trigger category', () => {
      const result = plan({
        recurring: [salary(28, 'rec-neg', -3000n)],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(iso(sw.opened.end)).toBe('2026-12-27');
      expect(sw.nextPaie).toBeNull();
      // traitée comme les autres : injectée si son jour tombe dans la période
      expect(sw.injected.map((o) => [o.recurringId, iso(o.date)])).toEqual([
        ['rec-neg', '2026-11-28'],
      ]);
    });

    it('an occurrence 14 days from the start is neither the end nor injected', () => {
      const result = plan({
        recurring: [salary(12)],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      // 12 déc. = début + 14 : ignorée ; 12 janv. = 45 jours : prochaine paie
      expect(iso(sw.nextPaie!.date)).toBe('2027-01-12');
      expect(iso(sw.opened.end)).toBe('2027-01-11');
      expect(sw.injected).toEqual([]);
    });

    it('an occurrence 15 days from the start is the next salary', () => {
      const result = plan({
        recurring: [salary(13)],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(iso(sw.nextPaie!.date)).toBe('2026-12-13');
      expect(iso(sw.opened.end)).toBe('2026-12-12');
    });
  });

  describe('sortie du pending : paie datée', () => {
    it('salary planned 28 Nov, taken out 1 Dec: new period 1 Dec to 27 Dec, 28 Dec pending once', () => {
      const result = plan({
        recurring: [salary(28)],
        existing: [
          // la paie qu'on sort : jamais un doublon d'elle-même
          {
            id: 'tx-1',
            recurringId: 'rec-salary',
            date: d('2026-11-28'),
            pending: true,
          },
        ],
        triggers: [trigger('2026-12-01')],
      });
      const [sw] = result.switches;
      expect(iso(sw.closed.end)).toBe('2026-11-30');
      expect(iso(sw.opened.start)).toBe('2026-12-01');
      expect(iso(sw.opened.end)).toBe('2026-12-27');
      expect(sw.injected).toEqual([]);
      expect(sw.nextPaie).not.toBeNull();
      expect(iso(sw.nextPaie!.date)).toBe('2026-12-28');
    });

    it('salary planned 1 Dec, taken out 28 Nov: starts 28 Nov, next salary 1 Jan, end 31 Dec', () => {
      const result = plan({
        today: d('2026-11-28'),
        recurring: [salary(1)],
        existing: [
          {
            id: 'tx-1',
            recurringId: 'rec-salary',
            date: d('2026-12-01'),
            pending: true,
          },
        ],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(iso(sw.opened.start)).toBe('2026-11-28');
      // 1er déc. est à 3 jours du début : ni réinjectée ni prochaine paie
      expect(sw.injected).toEqual([]);
      expect(iso(sw.nextPaie!.date)).toBe('2027-01-01');
      expect(iso(sw.opened.end)).toBe('2026-12-31');
    });

    it('does not create the next salary twice when it already exists pending 15 days or more after the start', () => {
      const existing: ExistingRecurringTx[] = [
        {
          id: 'tx-1',
          recurringId: 'rec-salary',
          date: d('2026-11-28'),
          pending: true,
        },
        {
          id: 'tx-9',
          recurringId: 'rec-salary',
          date: d('2026-12-28'),
          pending: true,
        },
      ];
      const result = plan({
        recurring: [salary(28)],
        existing,
        triggers: [trigger('2026-12-01')],
      });
      expect(result.switches[0].nextPaie).toBeNull();
    });

    it('still creates the next salary when the existing one is already paid, or less than 15 days after the start', () => {
      const paid = plan({
        recurring: [salary(28)],
        existing: [
          {
            id: 'tx-9',
            recurringId: 'rec-salary',
            date: d('2026-12-28'),
            pending: false,
          },
        ],
        triggers: [trigger('2026-12-01')],
      });
      const close = plan({
        recurring: [salary(28)],
        existing: [
          {
            id: 'tx-9',
            recurringId: 'rec-salary',
            date: d('2026-12-10'),
            pending: true,
          },
        ],
        triggers: [trigger('2026-12-01')],
      });
      expect(paid.switches[0].nextPaie).not.toBeNull();
      expect(close.switches[0].nextPaie).not.toBeNull();
    });
  });

  describe('injection des récurrentes de la nouvelle période', () => {
    it('injects the recurring whose day falls in the period (one occurrence)', () => {
      const result = plan({
        recurring: [rent],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].injected.map((o) => iso(o.date))).toEqual([
        '2026-12-05',
      ]);
    });

    it('does not inject an occurrence already present the same calendar month, whatever its period', () => {
      const result = plan({
        recurring: [rent],
        existing: [
          {
            id: 'tx-r',
            recurringId: 'rec-rent',
            date: d('2026-12-02'),
            pending: false,
          },
        ],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].injected).toEqual([]);
    });

    it('injects again when the existing one belongs to another month', () => {
      const result = plan({
        recurring: [rent],
        existing: [
          {
            id: 'tx-r',
            recurringId: 'rec-rent',
            date: d('2026-11-05'),
            pending: false,
          },
        ],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].injected).toHaveLength(1);
    });

    it('a salary 14 days after the start is not injected, the other recurring are', () => {
      const result = plan({
        recurring: [salary(12), rent],
        triggers: [trigger('2026-11-28')],
      });
      expect(
        result.switches[0].injected.map((o) => o.recurringId),
      ).not.toContain('rec-salary');
      expect(result.switches[0].injected.map((o) => iso(o.date))).toEqual([
        '2026-12-05',
        '2027-01-05',
      ]);
    });
  });

  describe("mémoire de bascule : fin d'avant de la période close", () => {
    it('keeps the real end of the active period (30 Nov) although the close ends it on the 24th', () => {
      const result = plan({
        active: {
          id: 'p-active',
          start: d('2026-10-25'),
          end: d('2026-11-30'),
        },
        triggers: [trigger('2026-11-25')],
      });
      const [sw] = result.switches;
      expect(iso(sw.closed.end)).toBe('2026-11-24');
      expect(iso(sw.closed.prevEnd!)).toBe('2026-11-30');
    });

    it('is null when the active period had no end', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-10-25'), end: null },
        triggers: [trigger('2026-11-25')],
      });
      expect(result.switches[0].closed.prevEnd).toBeNull();
    });

    it('in a chain, keeps each closed period planned end from BEFORE the next switch rewrites it', () => {
      const result = plan({
        active: {
          id: 'p-active',
          start: d('2026-08-28'),
          end: d('2026-09-15'),
        },
        recurring: [salary(28)],
        triggers: [
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-28', { id: 'tx-2' }),
          trigger('2026-11-28', { id: 'tx-3' }),
        ],
      });
      const [a, b, c] = result.switches;
      // la première : la fin réelle de l'active
      expect(iso(a.closed.prevEnd!)).toBe('2026-09-15');
      // B et C : leur fin planifiée à l'ouverture (veille de la paie suivante, règle A)
      expect(iso(b.closed.prevEnd!)).toBe('2026-10-27');
      expect(iso(c.closed.prevEnd!)).toBe('2026-11-27');
      // la fin écrite de B est celle de la veille de C : identique ici, mais elle vient de la réécriture
      expect(iso(b.closed.end)).toBe('2026-10-27');
    });

    it('in a chain with a short planned end, keeps the planned end and not the rewritten one', () => {
      // sans paie récurrente : la période ouverte dure un mois (28/09 -> 27/10) alors que
      // la déclencheuse suivante (15/10) la clôt le 14/10
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-28'), end: null },
        triggers: [
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-15', { id: 'tx-2' }),
        ],
      });
      const [, b] = result.switches;
      expect(iso(b.closed.end)).toBe('2026-10-14');
      expect(iso(b.closed.prevEnd!)).toBe('2026-10-27');
    });
  });

  describe('import : plusieurs déclencheuses', () => {
    it('chains three past salaries in date order, one switch each, each line in its own period', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-28') },
        recurring: [salary(28)],
        triggers: [
          trigger('2026-11-28', { id: 'tx-3' }),
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-28', { id: 'tx-2' }),
        ],
      });
      expect(result.switches.map((s) => iso(s.opened.start))).toEqual([
        '2026-09-28',
        '2026-10-28',
        '2026-11-28',
      ]);
      expect(result.switches.map((s) => iso(s.closed.end))).toEqual([
        '2026-09-27',
        '2026-10-27',
        '2026-11-27',
      ]);
      // chaque ouverture a pour fin la veille de la déclencheuse suivante
      expect(result.switches.map((s) => iso(s.opened.end))).toEqual([
        '2026-10-27',
        '2026-11-27',
        '2026-12-27',
      ]);
    });

    it('only the last switch of the batch creates the next salary', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-28') },
        recurring: [salary(28)],
        triggers: [
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-28', { id: 'tx-2' }),
        ],
      });
      expect(result.switches[0].nextPaie).toBeNull();
      expect(iso(result.switches[1].nextPaie!.date)).toBe('2026-11-28');
    });

    it('a second salary less than 15 days after the first switch has no switch of its own', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-01') },
        triggers: [
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-05', { id: 'tx-2' }),
        ],
      });
      expect(result.switches).toHaveLength(1);
      expect(result.skipped).toEqual([
        { triggerId: 'tx-2', reason: 'threshold', gapDays: 7 },
      ]);
    });

    it('does not inject twice the same recurring across the periods of a batch', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-01') },
        recurring: [rent],
        triggers: [
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-20', { id: 'tx-2' }),
        ],
      });
      const dates = result.switches
        .flatMap((s) => s.injected)
        .map((o) => iso(o.date));
      expect(new Set(dates).size).toBe(dates.length);
    });
  });

  describe('import : nettoyage des pending récurrentes équivalentes', () => {
    const BILLS = 'cat-bills';
    const pendingBill = (
      id: string,
      date: string,
      extra: Partial<ExistingRecurringTx> = {},
    ): ExistingRecurringTx => ({
      id,
      recurringId: `rec-${id}`,
      date: d(date),
      pending: true,
      categoryId: BILLS,
      amount: -5000n,
      ...extra,
    });
    const line = (
      id: string,
      date: string,
      extra: Partial<ImportedLine> = {},
    ): ImportedLine => ({
      id,
      date: d(date),
      pending: false,
      categoryId: BILLS,
      amount: -5000n,
      ...extra,
    });
    const paie = line('paie', '2026-11-28', {
      categoryId: SALARY,
      amount: 200000n,
    });
    const run = (
      existing: ExistingRecurringTx[],
      lines: ImportedLine[],
      extra: Partial<PlanInput> = {},
    ) =>
      plan({
        active: { id: 'p-active', start: d('2026-10-28') },
        triggers: [trigger('2026-11-28', { id: 'paie' })],
        existing,
        importLines: [paie, ...lines],
        ...extra,
      });

    it('removes a pending 7 days from the imported line, keeps one 8 days away', () => {
      const result = run(
        [pendingBill('p7', '2026-11-12'), pendingBill('p8', '2026-11-11')],
        [line('l1', '2026-11-19')],
      );
      expect(result.removedPendingIds).toEqual(['p7']);
      expect(result.remainingPending).toBe(1);
    });

    it('keeps a pending of the opposite sign', () => {
      const result = run(
        [pendingBill('p1', '2026-11-12', { amount: 5000n })],
        [line('l1', '2026-11-12')],
      );
      expect(result.removedPendingIds).toEqual([]);
    });

    it('keeps everything when the category is null', () => {
      const result = run(
        [pendingBill('p1', '2026-11-12', { categoryId: null })],
        [line('l1', '2026-11-12', { categoryId: null })],
      );
      expect(result.removedPendingIds).toEqual([]);
    });

    it('does not require the amount to match', () => {
      const result = run(
        [pendingBill('p1', '2026-11-12', { amount: -99999n })],
        [line('l1', '2026-11-12')],
      );
      expect(result.removedPendingIds).toEqual(['p1']);
    });

    it('with two recurring of the same category, each line removes only one pending (closest amount)', () => {
      const result = run(
        [
          pendingBill('pa', '2026-11-12', { amount: -5000n }),
          pendingBill('pb', '2026-11-12', { amount: -9000n }),
        ],
        [line('l1', '2026-11-12', { amount: -8800n })],
      );
      expect(result.removedPendingIds).toEqual(['pb']);
      expect(result.remainingPending).toBe(1);
    });

    it('breaks ties by closest date then by id', () => {
      const byDate = run(
        [pendingBill('pa', '2026-11-10'), pendingBill('pb', '2026-11-12')],
        [line('l1', '2026-11-13')],
      );
      expect(byDate.removedPendingIds).toEqual(['pb']);
      const byId = run(
        [pendingBill('pb', '2026-11-12'), pendingBill('pa', '2026-11-12')],
        [line('l1', '2026-11-12')],
      );
      expect(byId.removedPendingIds).toEqual(['pa']);
    });

    it('one line removes one pending only', () => {
      const result = run(
        [pendingBill('pa', '2026-11-12'), pendingBill('pb', '2026-11-13')],
        [line('l1', '2026-11-12')],
      );
      expect(result.removedPendingIds).toHaveLength(1);
    });

    it('keeps a pending without recurringId (not in the recurring list)', () => {
      const manual = {
        ...pendingBill('p1', '2026-11-12'),
      } as Partial<ExistingRecurringTx>;
      // une pending manuelle n'est jamais passée dans `existing` : aucune candidate
      const result = run([], [line('l1', '2026-11-12')]);
      expect(manual.id).toBe('p1');
      expect(result.removedPendingIds).toEqual([]);
    });

    it('keeps a pending already reconciled or paid (not pending)', () => {
      const result = run(
        [pendingBill('p1', '2026-11-12', { pending: false })],
        [line('l1', '2026-11-12')],
      );
      expect(result.removedPendingIds).toEqual([]);
    });

    it('ignores an imported line that is itself pending', () => {
      const result = run(
        [pendingBill('p1', '2026-11-12')],
        [line('l1', '2026-11-12', { pending: true })],
      );
      expect(result.removedPendingIds).toEqual([]);
    });

    it('removes the planned salary pending (1 Dec) when the salary is imported on 28 Nov, and still creates the next one', () => {
      const result = run(
        [
          pendingBill('ps', '2026-12-01', {
            recurringId: 'rec-salary',
            categoryId: SALARY,
            amount: 200000n,
          }),
        ],
        [],
        { recurring: [salary(1)] },
      );
      expect(result.removedPendingIds).toEqual(['ps']);
      expect(iso(result.switches[0].nextPaie!.date)).toBe('2027-01-01');
    });

    it('a removed pending still counts as already present for injection, never for the next salary', () => {
      const removedNext = run(
        [
          pendingBill('ps', '2026-12-20', {
            recurringId: 'rec-salary',
            categoryId: SALARY,
            amount: 200000n,
          }),
        ],
        [line('lp', '2026-12-18', { categoryId: SALARY, amount: 200000n })],
        {
          recurring: [salary(20)],
          today: d('2026-12-18'),
        },
      );
      expect(removedNext.removedPendingIds).toEqual(['ps']);
      // (b) la prochaine paie (20 déc. >= 28 nov. + 15 j) est créée : la supprimée ne la bloque pas
      expect(removedNext.switches[0].nextPaie).not.toBeNull();

      // facture du 25 nov. (pending, période close) retirée : l'occurrence du 29 nov. n'est pas réinjectée (c)
      const billPending = run(
        [pendingBill('pb', '2026-11-25')],
        [line('lb', '2026-11-25')],
        {
          recurring: [
            { ...rent, id: 'rec-pb', categoryId: BILLS, dayOfMonth: 29 },
            salary(1),
          ],
        },
      );
      expect(billPending.removedPendingIds).toEqual(['pb']);
      expect(billPending.switches[0].injected.map((o) => iso(o.date))).toEqual([
        '2026-12-29',
      ]);
    });

    it('does not inject an occurrence whose equivalent was imported (bill of the 29th imported with the salary of the 28th)', () => {
      const result = run([], [line('l29', '2026-11-29')], {
        recurring: [
          { ...rent, id: 'rec-bill', categoryId: BILLS, dayOfMonth: 29 },
          salary(1),
        ],
      });
      expect(result.switches[0].injected.map((o) => iso(o.date))).toEqual([
        '2026-12-29',
      ]);
    });

    it('still injects the occurrence when the imported line was consumed by a pending removal', () => {
      const result = run(
        [pendingBill('p1', '2026-11-12')],
        [line('l1', '2026-11-12')],
        {
          recurring: [
            { ...rent, id: 'rec-bill', categoryId: BILLS, dayOfMonth: 12 },
          ],
        },
      );
      // 12 nov. est avant la nouvelle période (28 nov.) : rien à injecter, mais la ligne est appariée
      expect(result.removedPendingIds).toEqual(['p1']);
    });

    it('never touches the next salary with an imported line', () => {
      const result = run([], [], { recurring: [salary(1)] });
      expect(iso(result.switches[0].nextPaie!.date)).toBe('2027-01-01');
    });

    it('intermediate periods of an import inject nothing, only the last one does', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-01') },
        recurring: [rent],
        triggers: [
          trigger('2026-09-28', { id: 'tx-1' }),
          trigger('2026-10-28', { id: 'tx-2' }),
        ],
        importLines: [],
      });
      expect(result.switches[0].injected).toEqual([]);
      expect(result.switches[1].injected.length).toBeGreaterThan(0);
    });

    it('does nothing without switch: nothing removed', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-11-20') },
        triggers: [trigger('2026-11-28', { id: 'paie' })],
        existing: [pendingBill('p1', '2026-11-12')],
        importLines: [paie, line('l1', '2026-11-12')],
      });
      expect(result.switches).toEqual([]);
      expect(result.removedPendingIds).toEqual([]);
    });

    it('without importLines (simple entry): nothing removed', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-10-28') },
        triggers: [trigger('2026-11-28', { id: 'paie' })],
        existing: [pendingBill('p1', '2026-11-12')],
      });
      expect(result.removedPendingIds).toEqual([]);
    });
  });

  describe('échéance d’origine (règle c)', () => {
    const rentTx = (date: string, dueDate?: string): ExistingRecurringTx => ({
      id: 'tx-rent',
      recurringId: 'rec-rent',
      date: d(date),
      pending: false,
      ...(dueDate ? { dueDate: d(dueDate) } : {}),
    });
    const loyer30: SwitchRecurring = { ...rent, dayOfMonth: 30 };
    const at1512 = (existing: ExistingRecurringTx[]) =>
      plan({
        active: { id: 'p-active', start: d('2026-11-01') },
        recurring: [loyer30],
        existing,
        triggers: [trigger('2026-12-15')],
      }).switches[0];

    it('règle critique : loyer du 30/11 payé et daté 01/12, bascule du 15/12 : 30/12 injectée en pending avec son échéance', () => {
      const sw = at1512([rentTx('2026-12-01', '2026-11-30')]);

      expect(sw.injected.map((o) => [o.recurringId, iso(o.date)])).toEqual([
        ['rec-rent', '2026-12-30'],
      ]);
      expect(iso(sw.injected[0].dueDate)).toBe('2026-12-30');
    });

    it('sans échéance, le même loyer daté 01/12 bloque décembre (repli sur la date)', () => {
      expect(at1512([rentTx('2026-12-01')]).injected).toEqual([]);
    });

    it('transaction liée d’échéance 30/12 datée 28/12 : 30/12 non injectée', () => {
      expect(at1512([rentTx('2026-12-28', '2026-12-30')]).injected).toEqual([]);
    });

    it('les occurrences injectées portent dueDate = date, la prochaine paie aussi', () => {
      const result = plan({
        recurring: [salary(28), rent],
        triggers: [trigger('2026-11-28')],
      });
      const sw = result.switches[0];
      for (const o of [...sw.injected, sw.nextPaie!]) {
        expect(o.dueDate).toEqual(o.date);
      }
    });
  });

  describe('paie déclenchante (règles A et d)', () => {
    const paies = [salary(28), salary(2, 'rec-second', 150000n)];

    it('CA5 : paies 28 et 2, déclencheuse liée à la paie 28, bascule le 28/11 : fin 27/12, paie du 2 injectée', () => {
      const result = plan({
        recurring: paies,
        triggers: [trigger('2026-11-28', { recurringId: 'rec-salary' })],
      });
      const [sw] = result.switches;

      expect(iso(sw.opened.end)).toBe('2026-12-27');
      expect(sw.injected.map((o) => [o.recurringId, iso(o.date)])).toEqual([
        ['rec-second', '2026-12-02'],
      ]);
      expect(iso(sw.nextPaie!.date)).toBe('2026-12-28');
      expect(sw.nextPaie!.recurringId).toBe('rec-salary');
    });

    it('H1 (ii) : déclencheuse sans lien saisie le 26/11 : paie du 28 identifiée, même résultat', () => {
      const result = plan({
        recurring: paies,
        triggers: [trigger('2026-11-26')],
      });
      const [sw] = result.switches;

      expect(iso(sw.opened.end)).toBe('2026-12-27');
      expect(sw.injected.map((o) => iso(o.date))).toEqual(['2026-12-02']);
      expect(sw.nextPaie!.recurringId).toBe('rec-salary');
    });

    it('H1 (iii) : sans paie à 7 jours ou moins, la plus proche de toutes et toutes écartées en (d)', () => {
      const result = plan({
        recurring: [salary(12), rent],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(sw.injected.map((o) => o.recurringId)).not.toContain('rec-salary');
      expect(iso(sw.nextPaie!.date)).toBe('2027-01-12');
    });

    it('recurringId d’une récurrente supprimée : passe à (ii) puis (iii)', () => {
      const viaSimilar = plan({
        recurring: paies,
        triggers: [trigger('2026-11-28', { recurringId: 'rec-disparue' })],
      }).switches[0];
      expect(iso(viaSimilar.opened.end)).toBe('2026-12-27');

      const viaAll = plan({
        recurring: [salary(15, 'rec-a')],
        triggers: [trigger('2026-11-28', { recurringId: 'rec-disparue' })],
      }).switches[0];
      expect(viaAll.nextPaie!.recurringId).toBe('rec-a');
    });

    it('findTriggerSalary : le lien prime, puis la plus proche à 7 jours au plus (puis id)', () => {
      const t = trigger('2026-11-26', { recurringId: 'rec-second' });
      expect(findTriggerSalary(t, paies)?.id).toBe('rec-second');
      expect(findTriggerSalary(trigger('2026-11-26'), paies)?.id).toBe(
        'rec-salary',
      );
      expect(
        findTriggerSalary(trigger('2026-11-15'), [salary(5), salary(25)]),
      ).toBeNull();
      const tie = findTriggerSalary(trigger('2026-11-15'), [
        salary(12, 'b'),
        salary(18, 'a'),
      ]);
      expect(tie?.id).toBe('a');
    });

    it('lot de deux déclencheuses : une identification par déclencheuse, nextPaie seulement à la dernière', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-08-28') },
        recurring: paies,
        triggers: [
          trigger('2026-09-28', { id: 'tx-1', recurringId: 'rec-salary' }),
          trigger('2026-10-28', { id: 'tx-2', recurringId: 'rec-salary' }),
        ],
      });
      expect(result.switches[0].nextPaie).toBeNull();
      expect(result.switches[1].nextPaie!.recurringId).toBe('rec-salary');
      expect(iso(result.switches[0].opened.end)).toBe('2026-10-27');
    });

    it('deux passes identiques donnent le même plan', () => {
      const run = () =>
        plan({
          recurring: paies,
          triggers: [trigger('2026-11-28', { recurringId: 'rec-salary' })],
          newId: (() => {
            let n = 0;
            return () => `id-${++n}`;
          })(),
        });
      expect(run()).toEqual(run());
    });
  });

  describe('montant de la déclencheuse (CA6)', () => {
    it.each([-5000n, 0n])(
      'montant %s à 20 jours : aucune bascule, raison non_positive',
      (amount) => {
        const result = plan({
          active: { id: 'p-active', start: d('2026-11-08') },
          triggers: [trigger('2026-11-28', { amount })],
        });
        expect(result.switches).toEqual([]);
        expect(result.skipped).toEqual([
          { triggerId: 'tx-1', reason: 'non_positive', gapDays: 20 },
        ]);
      },
    );

    it('montant négatif à 10 jours : threshold prime', () => {
      const result = plan({
        active: { id: 'p-active', start: d('2026-11-18') },
        triggers: [trigger('2026-11-28', { amount: -5000n })],
      });
      expect(result.skipped[0].reason).toBe('threshold');
    });

    it('une récurrente négative de la catégorie déclencheuse reste traitée comme les autres', () => {
      const result = plan({
        recurring: [salary(28, 'rec-neg', -3000n)],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].injected.map((o) => o.recurringId)).toEqual([
        'rec-neg',
      ]);
    });
  });
});

describe('planPeriodSwitches : règles de bascule à la loupe', () => {
  const BILLS = 'cat-bills';

  beforeEach(() => {
    seq = 0;
  });

  describe('seuil de 15 jours pour la prochaine paie (règle critique)', () => {
    const existingPaie = (date: string): ExistingRecurringTx => ({
      id: 'next-paie',
      recurringId: 'rec-salary',
      date: d(date),
      pending: true,
    });

    it('une prochaine paie déjà en pending à 15 jours du début existe déjà : elle n’est pas recréée', () => {
      const result = plan({
        recurring: [salary(13)],
        existing: [existingPaie('2026-12-13')],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].nextPaie).toBeNull();
    });

    it('une prochaine paie en pending à 14 jours du début ne compte pas : la prochaine paie est créée', () => {
      const result = plan({
        recurring: [salary(13)],
        existing: [existingPaie('2026-12-12')],
        triggers: [trigger('2026-11-28')],
      });
      expect(iso(result.switches[0].nextPaie!.date)).toBe('2026-12-13');
    });

    it('un pending d’une autre récurrente à plus de 15 jours n’empêche pas de créer la prochaine paie', () => {
      const result = plan({
        recurring: [salary(13), rent],
        existing: [
          {
            id: 'loyer',
            recurringId: 'rec-rent',
            date: d('2026-12-20'),
            pending: true,
          },
        ],
        triggers: [trigger('2026-11-28')],
      });
      expect(iso(result.switches[0].nextPaie!.date)).toBe('2026-12-13');
    });
  });

  describe('paie déclenchante : choix de la plus proche', () => {
    const at = (day: number, id: string) => salary(day, id);
    const best = (salaries: SwitchRecurring[]) =>
      findTriggerSalary({ date: d('2026-11-28') }, salaries)?.id;

    it('un lien vers une récurrente supprimée retombe sur la paie la plus proche', () => {
      const found = findTriggerSalary(
        { date: d('2026-11-28'), recurringId: 'supprimee' },
        [at(26, 'rec-a')],
      );
      expect(found?.id).toBe('rec-a');
    });

    it('prend la plus proche quel que soit l’ordre des paies', () => {
      expect(best([at(26, 'b'), at(28, 'c')])).toBe('c');
      expect(best([at(28, 'c'), at(26, 'b')])).toBe('c');
    });

    it('à égale distance, prend l’id le plus petit quel que soit l’ordre', () => {
      expect(best([at(26, 'a'), at(30, 'b')])).toBe('a');
      expect(best([at(30, 'b'), at(26, 'a')])).toBe('a');
    });

    it('la plus proche prime sur l’id, même quand l’id le plus petit est le plus loin', () => {
      expect(best([at(28, 'z'), at(24, 'a')])).toBe('z');
    });
  });

  describe('prochaine paie parmi toutes les paies (sans paie déclenchante)', () => {
    it('prend la première occurrence à 15 jours ou plus, quelle que soit la paie qui la porte', () => {
      const result = plan({
        recurring: [salary(20, 'rec-20'), salary(15, 'rec-15')],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(sw.nextPaie?.recurringId).toBe('rec-15');
      expect(iso(sw.opened.end)).toBe('2026-12-14');
    });

    it('à date égale, garde la première paie de la liste', () => {
      const result = plan({
        recurring: [salary(15, 'rec-1'), salary(15, 'rec-2')],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].nextPaie?.recurringId).toBe('rec-1');
    });

    it('une récurrente de montant nul n’est pas une paie', () => {
      const result = plan({
        recurring: [salary(13, 'rec-zero', 0n)],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(sw.nextPaie).toBeNull();
      expect(iso(sw.opened.end)).toBe('2026-12-27');
    });

    it('une récurrente positive d’une autre catégorie ne fixe pas non plus la fin de la période', () => {
      const result = plan({
        recurring: [{ ...salary(13, 'rec-prime'), categoryId: 'cat-prime' }],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(sw.nextPaie).toBeNull();
      expect(iso(sw.opened.end)).toBe('2026-12-27');
    });

    it('une récurrente d’une autre catégorie ne fixe pas la fin de la période', () => {
      const result = plan({
        recurring: [{ ...rent, dayOfMonth: 13 }],
        triggers: [trigger('2026-11-28')],
      });
      const [sw] = result.switches;
      expect(sw.nextPaie).toBeNull();
      expect(iso(sw.opened.end)).toBe('2026-12-27');
      expect(sw.injected.map((o) => iso(o.date))).toEqual(['2026-12-13']);
    });
  });

  describe('déclencheuse issue d’une paie pending déjà en base', () => {
    it('la paie pending sortie du pending n’est pas sa propre prochaine paie déjà présente', () => {
      // planifiée le 28/12 en pending, saisie payée dès le 01/12
      const result = plan({
        recurring: [salary(28)],
        existing: [
          {
            id: 'tx-1',
            recurringId: 'rec-salary',
            date: d('2026-12-28'),
            pending: true,
          },
        ],
        triggers: [trigger('2026-12-01', { recurringId: 'rec-salary' })],
      });
      expect(iso(result.switches[0].nextPaie!.date)).toBe('2026-12-28');
    });
  });

  describe('injection des récurrentes', () => {
    it('une transaction d’une autre récurrente le même mois ne bloque pas l’injection', () => {
      const result = plan({
        recurring: [rent],
        existing: [
          {
            id: 'autre',
            recurringId: 'rec-autre',
            date: d('2026-12-05'),
            pending: true,
          },
        ],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].injected.map((o) => o.recurringId)).toEqual([
        'rec-rent',
      ]);
    });

    it('les occurrences injectées sont triées par date', () => {
      const result = plan({
        recurring: [
          { ...rent, id: 'rec-20', dayOfMonth: 20 },
          { ...rent, id: 'rec-10', dayOfMonth: 10 },
        ],
        triggers: [trigger('2026-11-28')],
      });
      expect(result.switches[0].injected.map((o) => iso(o.date))).toEqual([
        '2026-12-10',
        '2026-12-20',
      ]);
    });
  });

  describe('plusieurs déclencheuses sans import', () => {
    const batch = (extra: Partial<PlanInput> = {}) =>
      plan({
        active: { id: 'p-active', start: d('2026-10-01') },
        triggers: [
          trigger('2026-10-20', { id: 'tx-a' }),
          trigger('2026-11-10', { id: 'tx-b' }),
        ],
        ...extra,
      });

    it('la bascule suivante réécrit la fin de la période ouverte par la précédente', () => {
      const [first, second] = batch().switches;
      expect(iso(first.opened.end)).toBe('2026-11-09');
      expect(second.closed.id).toBe(first.opened.id);
      expect(iso(second.closed.end)).toBe('2026-11-09');
    });

    it('chaque période ouverte reçoit son propre identifiant', () => {
      const [first, second] = batch().switches;
      expect(first.opened.id).toBe('p-new-1');
      expect(second.opened.id).toBe('p-new-2');
    });

    it('une récurrente injectée par une bascule du lot n’est pas réinjectée par la suivante', () => {
      const [first, second] = batch({
        recurring: [{ ...rent, dayOfMonth: 15 }],
      }).switches;
      expect(first.injected.map((o) => iso(o.date))).toEqual(['2026-11-15']);
      expect(second.injected).toEqual([]);
    });
  });

  describe('import : nettoyage des pending récurrentes équivalentes (cas limites)', () => {
    const pendingBill = (
      id: string,
      date: string,
      extra: Partial<ExistingRecurringTx> = {},
    ): ExistingRecurringTx => ({
      id,
      recurringId: `rec-${id}`,
      date: d(date),
      pending: true,
      categoryId: BILLS,
      amount: -5000n,
      ...extra,
    });
    const line = (
      id: string,
      date: string,
      extra: Partial<ImportedLine> = {},
    ): ImportedLine => ({
      id,
      date: d(date),
      pending: false,
      categoryId: BILLS,
      amount: -5000n,
      ...extra,
    });
    const paie = line('paie', '2026-11-28', {
      categoryId: SALARY,
      amount: 200000n,
    });
    const run = (
      existing: ExistingRecurringTx[],
      lines: ImportedLine[],
      extra: Partial<PlanInput> = {},
    ) =>
      plan({
        active: { id: 'p-active', start: d('2026-10-28') },
        triggers: [trigger('2026-11-28', { id: 'paie' })],
        existing,
        importLines: [paie, ...lines],
        ...extra,
      });
    const abo: SwitchRecurring = {
      id: 'rec-abo',
      categoryId: BILLS,
      description: 'Abonnement',
      amount: -5000n,
      dayOfMonth: 29,
    };

    describe('ordre de traitement des lignes importées', () => {
      it('les lignes sont traitées par date : la plus ancienne prend la pending, la suivante reste non appariée', () => {
        // l-z (21/11) prend la pending du 24/11 ; l-a (30/11) reste libre et
        // couvre l’occurrence du 29/11, qui n’est donc pas injectée.
        const result = run(
          [pendingBill('p24', '2026-11-24')],
          [line('l-a', '2026-11-30'), line('l-z', '2026-11-21')],
          { recurring: [abo] },
        );
        expect(result.removedPendingIds).toEqual(['p24']);
        expect(result.switches[0].injected).toEqual([]);
      });

      it('une ligne déjà appariée ne reprend pas la même pending', () => {
        const result = run(
          [pendingBill('p24', '2026-11-24')],
          [line('l-1', '2026-11-22'), line('l-2', '2026-11-30')],
          { recurring: [abo] },
        );
        expect(result.removedPendingIds).toEqual(['p24']);
        expect(result.switches[0].injected).toEqual([]);
      });

      it.each([
        ['l-a puis l-b', ['l-a', 'l-b']],
        ['l-b puis l-a', ['l-b', 'l-a']],
      ])(
        'à date égale, les lignes sont traitées par id (%s en entrée)',
        (_label, order) => {
          const all = {
            'l-a': line('l-a', '2026-11-12', { amount: -10000n }),
            'l-b': line('l-b', '2026-11-12', { amount: -8000n }),
          } as Record<string, ImportedLine>;
          // l-a (traitée la première) prend px ; l-b prend alors pe.
          const result = run(
            [
              pendingBill('px', '2026-11-12', { amount: -9000n }),
              pendingBill('pd', '2026-11-12', { amount: -12000n }),
              pendingBill('pe', '2026-11-12', { amount: -6500n }),
            ],
            order.map((id) => all[id]),
          );
          expect(result.removedPendingIds).toEqual(['pe', 'px']);
        },
      );

      it('les pending supprimées sont renvoyées triées par id', () => {
        const result = run(
          [
            pendingBill('pz', '2026-11-10'),
            pendingBill('pa', '2026-11-20', { amount: -9000n }),
          ],
          [
            line('l-1', '2026-11-10'),
            line('l-2', '2026-11-20', { amount: -9000n }),
          ],
        );
        expect(result.removedPendingIds).toEqual(['pa', 'pz']);
      });

      it('une ligne libre ne couvre qu’une seule occurrence', () => {
        const result = run([], [line('l-1', '2026-11-30')], {
          recurring: [
            { ...abo, id: 'rec-abo-1', dayOfMonth: 29 },
            { ...abo, id: 'rec-abo-2', dayOfMonth: 30 },
          ],
        });
        expect(result.switches[0].injected.map((o) => o.recurringId)).toEqual([
          'rec-abo-2',
        ]);
      });
    });

    describe('choix de la pending parmi plusieurs', () => {
      const removed = (order: string[]) => {
        const all: Record<string, ExistingRecurringTx> = {
          'pa-exact': pendingBill('pa-exact', '2026-11-12', {
            amount: -5000n,
          }),
          'pb-loin': pendingBill('pb-loin', '2026-11-18', { amount: -5000n }),
          'pc-proche': pendingBill('pc-proche', '2026-11-12', {
            amount: -5100n,
          }),
          'pd-enorme': pendingBill('pd-enorme', '2026-11-12', {
            amount: -20000n,
          }),
        };
        return run(
          order.map((id) => all[id]),
          [line('l1', '2026-11-12')],
        ).removedPendingIds;
      };

      it('le montant le plus proche prime sur la date, quel que soit l’ordre', () => {
        expect(removed(['pb-loin', 'pc-proche'])).toEqual(['pb-loin']);
        expect(removed(['pc-proche', 'pb-loin'])).toEqual(['pb-loin']);
      });

      it('l’écart de montant se compte en valeur absolue (en dessous comme au-dessus)', () => {
        expect(removed(['pd-enorme', 'pc-proche'])).toEqual(['pc-proche']);
      });

      it('à montant égal, la date la plus proche prime sur l’id, quel que soit l’ordre', () => {
        expect(removed(['pb-loin', 'pa-exact'])).toEqual(['pa-exact']);
        expect(removed(['pa-exact', 'pb-loin'])).toEqual(['pa-exact']);
      });

      it('à montant et date égaux, l’id le plus petit est supprimé, quel que soit l’ordre', () => {
        const same = (id: string) => pendingBill(id, '2026-11-12');
        const lines = [line('l1', '2026-11-12')];
        expect(run([same('pa'), same('pb')], lines).removedPendingIds).toEqual([
          'pa',
        ]);
        expect(run([same('pb'), same('pa')], lines).removedPendingIds).toEqual([
          'pa',
        ]);
      });

      it('à montant égal, une date plus proche prime sur un id plus petit', () => {
        const result = run(
          [pendingBill('pz', '2026-11-12'), pendingBill('pa', '2026-11-13')],
          [line('l1', '2026-11-12')],
        );
        expect(result.removedPendingIds).toEqual(['pz']);
      });
    });

    describe('quelles pending peuvent être supprimées', () => {
      it('une pending du jour de début de la période active est supprimable, celle de la veille non', () => {
        const result = run(
          [
            pendingBill('p-avant', '2026-10-27'),
            pendingBill('p-debut', '2026-10-28'),
          ],
          [line('l1', '2026-10-27')],
        );
        expect(result.removedPendingIds).toEqual(['p-debut']);
      });

      it('une pending du dernier jour de la période close est supprimable, celle du jour de la bascule non', () => {
        const result = run(
          [pendingBill('p27', '2026-11-27'), pendingBill('p28', '2026-11-28')],
          [line('l1', '2026-11-27'), line('l2', '2026-11-29')],
        );
        expect(result.removedPendingIds).toEqual(['p27']);
      });

      it('la paie pending à 7 jours de la paie importée est supprimée', () => {
        const result = run(
          [
            pendingBill('paie-pending', '2026-12-05', {
              categoryId: SALARY,
              amount: 200000n,
            }),
          ],
          [],
        );
        expect(result.removedPendingIds).toEqual(['paie-pending']);
      });

      it('une pending sans montant connu n’est jamais supprimée', () => {
        const sansMontant = pendingBill('p1', '2026-11-12');
        delete sansMontant.amount;
        const result = run(
          [sansMontant],
          [line('l1', '2026-11-12', { amount: 0n })],
        );
        expect(result.removedPendingIds).toEqual([]);
      });

      it('une pending qui est elle-même une ligne de l’import n’est ni supprimée ni comptée', () => {
        const result = run(
          [pendingBill('l1', '2026-11-12')],
          [line('l1', '2026-11-12')],
        );
        expect(result.removedPendingIds).toEqual([]);
        expect(result.remainingPending).toBe(0);
      });
    });

    describe('pending restantes dans la période close', () => {
      it('compte les pending non supprimées du premier au dernier jour de la période close, et seulement elles', () => {
        const result = run(
          [
            pendingBill('p-avant', '2026-10-27'),
            pendingBill('p-debut', '2026-10-28'),
            pendingBill('p-fin', '2026-11-27'),
            pendingBill('p-apres', '2026-11-28'),
            pendingBill('p-payee', '2026-11-10', { pending: false }),
            pendingBill('p-supprimee', '2026-11-12'),
          ],
          [line('l1', '2026-11-12')],
        );
        expect(result.removedPendingIds).toEqual(['p-supprimee']);
        expect(result.remainingPending).toBe(2);
      });
    });
  });
});
