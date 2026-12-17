import { Logger } from '@nestjs/common';
import { ApplyPeriodSwitchService } from './apply-period-switch.service';
import {
  Category,
  CategoryType,
} from '../../categories/domain/category.entity';
import { RecurringTransaction } from '../../recurring/domain/recurring-transaction.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';
import { Period } from '../domain/period.entity';
import { PeriodSwitchWrite } from '../domain/period.repository.interface';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

const ACC = 'acc-1';
const SALARY = 'cat-salary';
const BILLS = 'cat-bills';

describe('ApplyPeriodSwitchService', () => {
  let categories: { findAllByAccount: jest.Mock };
  let periods: { findAllByAccount: jest.Mock; applyPeriodSwitches: jest.Mock };
  let recurring: { findAllByAccount: jest.Mock };
  let budgets: { findTemplatesByAccount: jest.Mock };
  let transactions: {
    findAllByAccountUnpaginated: jest.Mock;
    saveRemovingPending: jest.Mock;
  };
  let service: ApplyPeriodSwitchService;
  let log: jest.SpyInstance;

  const category = (id: string, isPeriodTrigger: boolean) =>
    Category.create({
      id,
      name: id,
      color: '#112233',
      type: CategoryType.INCOME,
      accountId: ACC,
      isPeriodTrigger,
    });
  const active = (start: string) =>
    Period.create({
      id: 'p-active',
      accountId: ACC,
      startDate: d(start),
      endDate: null,
      isActive: true,
    });
  const tx = (id: string, extra: Partial<Transaction> = {}) =>
    Transaction.create({
      id,
      accountId: ACC,
      categoryId: SALARY,
      date: d('2026-11-28'),
      description: 'Paie',
      amount: 200000n,
      reconciled: false,
      pending: false,
      ...extra,
    });
  let salaryRecurring: RecurringTransaction;
  const makeSalaryRecurring = () =>
    RecurringTransaction.create({
      id: 'rec-salary',
      accountId: ACC,
      categoryId: SALARY,
      description: 'Paie',
      amount: 200000n,
      dayOfMonth: 28,
    });

  const lastWrite = () =>
    periods.applyPeriodSwitches.mock.calls[0] as [
      string,
      string,
      PeriodSwitchWrite[],
      Transaction[],
      Transaction[],
      string[],
      boolean,
    ];
  /** Les transactions écrites à titre de générées (récurrentes injectées, prochaine paie). */
  const generatedWrite = () => lastWrite()[4];

  beforeEach(() => {
    salaryRecurring = makeSalaryRecurring();
    // 1er déc. 2026 (fuseau métier)
    jest.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    categories = {
      findAllByAccount: jest
        .fn()
        .mockResolvedValue([category(SALARY, true), category(BILLS, false)]),
    };
    periods = {
      findAllByAccount: jest.fn().mockResolvedValue([active('2026-10-28')]),
      applyPeriodSwitches: jest
        .fn()
        .mockResolvedValue({ switched: true, removed: 0 }),
    };
    recurring = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    budgets = {
      findTemplatesByAccount: jest.fn().mockResolvedValue([
        { categoryId: BILLS, amount: -30000n },
        { categoryId: 'cat-zero', amount: 0n },
      ]),
    };
    transactions = {
      saveRemovingPending: jest.fn().mockResolvedValue(undefined),
      findAllByAccountUnpaginated: jest
        .fn()
        .mockImplementation((_acc: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? lastWrite()[3].filter((t) => options.ids!.includes(t.id))
              : [],
          ),
        ),
    };
    service = new ApplyPeriodSwitchService(
      categories as never,
      periods as never,
      recurring as never,
      budgets as never,
      transactions as never,
    );
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    log.mockRestore();
  });

  it('does nothing and reads nothing else when no category is a trigger (default setting)', async () => {
    categories.findAllByAccount.mockResolvedValue([category(SALARY, false)]);
    const input = [tx('t1')];

    const result = await service.process({
      accountId: ACC,
      mode: 'create',
      transactions: input,
    });

    expect(result).toEqual({
      transactions: input,
      written: false,
      periodSwitch: null,
    });
    expect(periods.findAllByAccount).not.toHaveBeenCalled();
    expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
  });

  it('switches on a salary created today or in the past: one atomic call with closure, opening, default budgets and the transaction', async () => {
    periods.findAllByAccount.mockResolvedValue([
      Period.create({
        id: 'p-active',
        accountId: ACC,
        startDate: d('2026-10-28'),
        endDate: d('2026-11-30'),
        isActive: true,
      }),
    ]);
    const salary = tx('t1', { date: d('2026-11-28') });

    const result = await service.process({
      accountId: ACC,
      mode: 'create',
      transactions: [salary],
    });

    const [accountId, expectedActive, switches] = lastWrite();
    expect(accountId).toBe(ACC);
    expect(expectedActive).toBe('p-active');
    expect(switches).toHaveLength(1);
    expect(iso(switches[0].closeEnd)).toBe('2026-11-27');
    expect(switches[0].closedId).toBe('p-active');
    // mémoire de bascule : la fin que l'active avait avant la clôture
    expect(iso(switches[0].closedPrevEnd!)).toBe('2026-11-30');
    expect(iso(switches[0].opened.startDate)).toBe('2026-11-28');
    expect(iso(switches[0].opened.endDate!)).toBe('2026-12-27');
    // montants par défaut du compte, un montant à 0 n'est pas écrit
    expect(
      switches[0].budgets.map((b) => [b.categoryId, b.amountAllocated]),
    ).toEqual([[BILLS, -30000n]]);
    expect(result.written).toBe(true);
    expect(result.periodSwitch).toMatchObject({
      closed: { endDate: '2026-11-27' },
      opened: { startDate: '2026-11-28' },
      count: 1,
      dateChanged: false,
    });
  });

  it("rattachement : les pending de l'occurrence passent par la liste à supprimer de la même écriture atomique", async () => {
    const salary = tx('t1', { date: d('2026-11-28') });

    await service.process({
      accountId: ACC,
      mode: 'create',
      transactions: [salary],
      removePendingIds: ['pending-1'],
    });

    expect(periods.applyPeriodSwitches).toHaveBeenCalledTimes(1);
    expect(lastWrite()[5]).toEqual(['pending-1']);
    expect(transactions.saveRemovingPending).not.toHaveBeenCalled();
  });

  it("rattachement, bascule perdue (concurrente) : la pending est quand même supprimée avec l'écriture de la ligne", async () => {
    periods.applyPeriodSwitches.mockResolvedValue({
      switched: false,
      removed: 0,
    });
    const salary = tx('t1', { date: d('2026-11-28') });

    await service.process({
      accountId: ACC,
      mode: 'create',
      transactions: [salary],
      removePendingIds: ['pending-1'],
    });

    expect(transactions.saveRemovingPending).toHaveBeenCalledWith(salary, [
      'pending-1',
    ]);
  });

  it.each([
    ['pending', { pending: true }],
    ['dated in the future', { date: d('2026-12-02') }],
    ['dated before the start', { date: d('2026-10-20') }],
    ['of another category', { categoryId: BILLS }],
    ['of -5000 cents', { amount: -5000n }],
    ['of 0 cents', { amount: 0n }],
  ] as const)(
    'creating a transaction %s: no switch, plain save',
    async (_label, extra) => {
      const input = [tx('t1', extra)];

      const result = await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: input,
      });

      expect(result).toEqual({
        transactions: input,
        written: false,
        periodSwitch: null,
      });
      expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
    },
  );

  it('with no active period: no switch, plain save', async () => {
    periods.findAllByAccount.mockResolvedValue([]);
    const input = [tx('t1')];

    const result = await service.process({
      accountId: ACC,
      mode: 'create',
      transactions: input,
    });

    expect(result).toEqual({
      transactions: input,
      written: false,
      periodSwitch: null,
    });
    expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
  });

  it('switches for a trigger exactly 15 days after the start of the active period', async () => {
    periods.findAllByAccount.mockResolvedValue([active('2026-11-13')]);
    recurring.findAllByAccount.mockResolvedValue([salaryRecurring]);

    const result = await service.process({
      accountId: ACC,
      mode: 'create',
      transactions: [tx('t1', { date: d('2026-11-28') })],
    });

    expect(result.periodSwitch).not.toBeNull();
    // les récurrentes ont été lues : la prochaine paie est générée
    expect(generatedWrite().map((t) => iso(t.date))).toEqual(['2026-12-28']);
  });

  describe('leaving pending', () => {
    it('salary planned 28 Nov taken out 1 Dec: date becomes today, closes 30 Nov, opens 1 Dec to 27 Dec, next salary 28 Dec pending once', async () => {
      recurring.findAllByAccount.mockResolvedValue([salaryRecurring]);
      const pendingSalary = tx('t1', {
        date: d('2026-11-28'),
        pending: false,
        metadata: { recurringId: 'rec-salary' },
      });
      transactions.findAllByAccountUnpaginated.mockImplementation(
        (_a: string, options?: { ids?: string[]; startDate?: Date }) =>
          Promise.resolve(
            options?.ids
              ? lastWrite()[3].filter((t) => options.ids!.includes(t.id))
              : [
                  // la paie qu'on sort, encore datée du 28 nov. en base
                  tx('t1', {
                    pending: true,
                    metadata: { recurringId: 'rec-salary' },
                  }),
                ],
          ),
      );

      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [pendingSalary],
        leavingPendingIds: new Set(['t1']),
      });

      const [, , switches, written, generated] = lastWrite();
      expect(iso(switches[0].closeEnd)).toBe('2026-11-30');
      expect(iso(switches[0].opened.startDate)).toBe('2026-12-01');
      expect(iso(switches[0].opened.endDate!)).toBe('2026-12-27');
      expect(iso(written.find((t) => t.id === 't1')!.date)).toBe('2026-12-01');
      const next = generated.filter(
        (t) =>
          t.pending &&
          (t.metadata as { recurringId?: string }).recurringId === 'rec-salary',
      );
      expect(next.map((t) => iso(t.date))).toEqual(['2026-12-28']);
      expect(result.periodSwitch?.dateChanged).toBe(true);
    });

    it('two pending salaries leaving together: the other one is read in its final state, so the next salary is still created once', async () => {
      recurring.findAllByAccount.mockResolvedValue([salaryRecurring]);
      const stored = (id: string, date: string) =>
        tx(id, {
          date: d(date),
          pending: true,
          metadata: { recurringId: 'rec-salary' },
        });
      transactions.findAllByAccountUnpaginated.mockImplementation(
        (_a: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? lastWrite()[3].filter((t) => options.ids!.includes(t.id))
              : [stored('t1', '2026-11-28'), stored('t2', '2026-12-28')],
          ),
      );
      const leaving = (id: string, date: string) =>
        tx(id, {
          date: d(date),
          pending: false,
          metadata: { recurringId: 'rec-salary' },
        });

      await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [
          leaving('t1', '2026-11-28'),
          leaving('t2', '2026-12-28'),
        ],
        leavingPendingIds: new Set(['t1', 't2']),
      });

      const next = generatedWrite().filter(
        (t) =>
          t.pending &&
          (t.metadata as { recurringId?: string }).recurringId === 'rec-salary',
      );
      expect(next.map((t) => iso(t.date))).toEqual(['2026-12-28']);
    });

    it('tells the base which mode it is: rows must exist in update mode, new in create mode', async () => {
      await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [tx('t1')],
        leavingPendingIds: new Set(['t1']),
      });
      expect(lastWrite()[6]).toBe(true);

      periods.applyPeriodSwitches.mockClear();
      await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [tx('t2')],
      });
      expect(lastWrite()[6]).toBe(false);
    });

    it('salary planned in the future taken out today: date is today and it switches', async () => {
      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [tx('t1', { date: d('2026-12-20') })],
        leavingPendingIds: new Set(['t1']),
      });

      const [, , switches, written] = lastWrite();
      expect(iso(written.find((t) => t.id === 't1')!.date)).toBe('2026-12-01');
      expect(iso(switches[0].opened.startDate)).toBe('2026-12-01');
      expect(result.periodSwitch).not.toBeNull();
    });

    it('under the threshold: no switch but the date still becomes today', async () => {
      periods.findAllByAccount.mockResolvedValue([active('2026-11-20')]);

      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [tx('t1', { date: d('2026-11-28') })],
        leavingPendingIds: new Set(['t1']),
      });

      expect(result.written).toBe(false);
      expect(result.periodSwitch).toBeNull();
      expect(iso(result.transactions[0].date)).toBe('2026-12-01');
      expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
    });

    it('a bill (not the trigger category) leaving pending keeps its date and never switches', async () => {
      const bill = tx('t1', { categoryId: BILLS, date: d('2026-11-28') });

      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [bill],
        leavingPendingIds: new Set(['t1']),
      });

      expect(result.transactions[0]).toBe(bill);
      expect(iso(result.transactions[0].date)).toBe('2026-11-28');
      expect(result.written).toBe(false);
      expect(periods.findAllByAccount).not.toHaveBeenCalled();
    });

    it('an update that does not leave pending (e.g. category only) never switches', async () => {
      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [tx('t1')],
        leavingPendingIds: new Set(),
      });

      expect(result.written).toBe(false);
      expect(periods.findAllByAccount).not.toHaveBeenCalled();
      expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
    });

    it('a batch of two salaries leaving pending: both take today, a single switch', async () => {
      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [
          tx('t1', { date: d('2026-11-28') }),
          tx('t2', { date: d('2026-12-20') }),
          tx('t3', { categoryId: BILLS, date: d('2026-11-15') }),
        ],
        leavingPendingIds: new Set(['t1', 't2', 't3']),
      });

      const [, , switches, written] = lastWrite();
      expect(switches).toHaveLength(1);
      expect(iso(written.find((t) => t.id === 't1')!.date)).toBe('2026-12-01');
      expect(iso(written.find((t) => t.id === 't2')!.date)).toBe('2026-12-01');
      expect(iso(written.find((t) => t.id === 't3')!.date)).toBe('2026-11-15');
      expect(result.periodSwitch?.count).toBe(1);
    });
  });

  describe('import (several salaries)', () => {
    it('chains the switches in date order in one atomic call, each line in the period containing its date', async () => {
      periods.findAllByAccount.mockResolvedValue([active('2026-08-28')]);
      recurring.findAllByAccount.mockResolvedValue([salaryRecurring]);

      const result = await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [
          tx('t3', { date: d('2026-11-28') }),
          tx('t1', { date: d('2026-09-28') }),
          tx('t2', { date: d('2026-10-28') }),
        ],
      });

      expect(periods.applyPeriodSwitches).toHaveBeenCalledTimes(1);
      const [, , switches] = lastWrite();
      expect(switches.map((s) => iso(s.opened.startDate))).toEqual([
        '2026-09-28',
        '2026-10-28',
        '2026-11-28',
      ]);
      expect(result.periodSwitch?.count).toBe(3);
    });
  });

  describe('import : nettoyage des pending récurrentes', () => {
    const BILLS_LINE = (id: string, date: string) =>
      tx(id, {
        categoryId: BILLS,
        amount: -5000n,
        description: 'Facture secrète',
        date: d(date),
      });
    const pendingRecurring = (id: string, date: string) =>
      tx(id, {
        categoryId: BILLS,
        amount: -5000n,
        description: 'Facture secrète',
        date: d(date),
        pending: true,
        metadata: { source: 'recurring', recurringId: `rec-${id}` },
      });
    const storedList = (list: Transaction[]) =>
      transactions.findAllByAccountUnpaginated.mockImplementation(
        (_acc: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? lastWrite()[3].filter((t) => options.ids!.includes(t.id))
              : list,
          ),
      );
    const importing = (lines: Transaction[]) =>
      service.process({
        accountId: ACC,
        mode: 'create',
        cleanup: true,
        transactions: lines,
      });

    it('passes the ids to remove to the atomic write, reads pending from the start of the active period, and reports them', async () => {
      periods.applyPeriodSwitches.mockResolvedValue({
        switched: true,
        removed: 1,
      });
      storedList([
        pendingRecurring('old-pending', '2026-10-30'),
        pendingRecurring('kept-pending', '2026-11-20'),
      ]);

      const result = await importing([
        tx('paie', { date: d('2026-11-28') }),
        BILLS_LINE('l1', '2026-10-30'),
      ]);

      expect(lastWrite()[5]).toEqual(['old-pending']);
      expect(
        (
          transactions.findAllByAccountUnpaginated.mock.calls[0] as [
            string,
            { startDate: Date },
          ]
        )[1].startDate,
      ).toEqual(d('2026-10-28'));
      expect(result.periodSwitch).toEqual(
        expect.objectContaining({ removedPending: 1, remainingPending: 1 }),
      );
    });

    it('removes nothing for a simple entry (no cleanup flag)', async () => {
      storedList([pendingRecurring('p1', '2026-11-12')]);

      const result = await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [tx('paie', { date: d('2026-11-28') })],
      });

      expect(lastWrite()[5]).toEqual([]);
      expect(result.periodSwitch?.removedPending).toBeUndefined();
    });
  });

  describe('atomicity and concurrency', () => {
    it('a lost concurrent switch: the line is already written without switch, and no extra removal without attachment', async () => {
      periods.applyPeriodSwitches.mockResolvedValue({ switched: false });

      const result = await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [tx('t1')],
      });

      expect(result.written).toBe(true);
      expect(result.periodSwitch).toBeNull();
      expect(transactions.saveRemovingPending).not.toHaveBeenCalled();
    });

    it('keeps the generated lines (recurring, next salary) apart from the request lines, so a lost switch cannot write them', async () => {
      const rent = RecurringTransaction.create({
        id: 'rec-rent',
        accountId: ACC,
        categoryId: BILLS,
        description: 'Loyer',
        amount: -70000n,
        dayOfMonth: 5,
      });
      recurring.findAllByAccount.mockResolvedValue([rent, salaryRecurring]);

      await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [tx('t1')],
      });

      const [, , , lines, generated] = lastWrite();
      expect(lines.map((t) => t.id)).toEqual(['t1']);
      expect(generated.length).toBeGreaterThan(0);
      expect(
        generated.map(
          (t) => (t.metadata as { recurringId?: string }).recurringId,
        ),
      ).toEqual(expect.arrayContaining(['rec-rent', 'rec-salary']));
    });
  });

  describe('échéance d’origine, paie déclenchante, montant', () => {
    /** Transaction relue comme l'ORM la renvoie : `metadata` vient d'une ligne JSON. */
    const fromRow = (row: {
      id: string;
      categoryId: string;
      date: string;
      pending: boolean;
      amount: bigint;
      metadata: string;
    }) =>
      new Transaction({
        id: row.id,
        accountId: ACC,
        categoryId: row.categoryId,
        date: d(row.date),
        description: 'Ligne',
        amount: row.amount,
        reconciled: false,
        pending: row.pending,
        tagIds: [],
        metadata: JSON.parse(row.metadata) as Record<string, unknown>,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    const secondSalary = () =>
      RecurringTransaction.create({
        id: 'rec-second',
        accountId: ACC,
        categoryId: SALARY,
        description: 'Prime',
        amount: 150000n,
        dayOfMonth: 2,
      });
    const meta = (t: Transaction) =>
      t.metadata as { recurringId?: string; dueDate?: string };

    it('CA5/CA7 : paies 28 et 2, déclencheuse liée à la paie 28 : paie du 2 injectée avec son échéance, prochaine paie avec la sienne', async () => {
      recurring.findAllByAccount.mockResolvedValue([
        salaryRecurring,
        secondSalary(),
      ]);

      await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [
          tx('t1', {
            date: d('2026-11-28'),
            metadata: { recurringId: 'rec-salary' },
          }),
        ],
      });

      const generated = generatedWrite();
      const second = generated.find(
        (t) => meta(t).recurringId === 'rec-second',
      );
      expect(iso(second!.date)).toBe('2026-12-02');
      expect(second!.pending).toBe(true);
      expect(meta(second!).dueDate).toBe('2026-12-02');
      const next = generated.find((t) => meta(t).recurringId === 'rec-salary');
      expect(iso(next!.date)).toBe('2026-12-28');
      expect(meta(next!).dueDate).toBe('2026-12-28');
    });

    it('CA4 : loyer du 30/11 payé et daté 01/12 (lu comme l’ORM), bascule du 15/12 : 30/12 injectée avec dueDate', async () => {
      jest.setSystemTime(new Date('2026-12-15T10:00:00Z'));
      periods.findAllByAccount.mockResolvedValue([active('2026-11-01')]);
      const loyer = RecurringTransaction.create({
        id: 'rec-rent',
        accountId: ACC,
        categoryId: BILLS,
        description: 'Loyer',
        amount: -80000n,
        dayOfMonth: 30,
      });
      recurring.findAllByAccount.mockResolvedValue([loyer]);
      const stored = fromRow({
        id: 'old-rent',
        categoryId: BILLS,
        date: '2026-12-01',
        pending: false,
        amount: -80000n,
        metadata:
          '{"source":"recurring","recurringId":"rec-rent","dueDate":"2026-11-30"}',
      });
      transactions.findAllByAccountUnpaginated.mockImplementation(
        (_a: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? lastWrite()[3].filter((t) => options.ids!.includes(t.id))
              : [stored],
          ),
      );

      await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [tx('t1', { date: d('2026-12-15') })],
      });

      const rents = generatedWrite().filter(
        (t) => meta(t).recurringId === 'rec-rent',
      );
      expect(rents.map((t) => iso(t.date))).toEqual(['2026-12-30']);
      expect(meta(rents[0]).dueDate).toBe('2026-12-30');
      expect(rents[0].pending).toBe(true);
    });

    it('saisie vocale : une dépense de 23,40 € proposée dans la catégorie déclencheuse, datée du jour, ne bascule pas et garde son marqueur', async () => {
      const voice = tx('t1', {
        amount: -2340n,
        date: d('2026-12-01'),
        metadata: { source: 'voice' },
      });

      const result = await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [voice],
      });

      expect(result).toEqual({
        transactions: [voice],
        written: false,
        periodSwitch: null,
      });
      expect(result.transactions[0].metadata).toEqual({ source: 'voice' });
      expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
    });

    it('pointage d’une paie à 0 : la date du jour est posée, dateChanged vrai, pas de bascule', async () => {
      recurring.findAllByAccount.mockResolvedValue([salaryRecurring]);
      const zero = tx('t1', {
        amount: 0n,
        date: d('2026-11-28'),
        metadata: { recurringId: 'rec-salary' },
      });

      const result = await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [zero],
        leavingPendingIds: new Set(['t1']),
      });

      expect(periods.applyPeriodSwitches).not.toHaveBeenCalled();
      expect(iso(result.transactions[0].date)).toBe('2026-12-01');
    });

    it('le pointage d’une paie conserve dueDate : la date devient celle du jour, l’échéance reste', async () => {
      recurring.findAllByAccount.mockResolvedValue([salaryRecurring]);
      const row = fromRow({
        id: 't1',
        categoryId: SALARY,
        date: '2026-12-28',
        pending: false,
        amount: 200000n,
        metadata:
          '{"source":"recurring","recurringId":"rec-salary","dueDate":"2026-12-28"}',
      });

      await service.process({
        accountId: ACC,
        mode: 'update',
        transactions: [row],
        leavingPendingIds: new Set(['t1']),
      });

      const written = lastWrite()[3].find((t) => t.id === 't1')!;
      expect(iso(written.date)).toBe('2026-12-01');
      expect(meta(written).dueDate).toBe('2026-12-28');
      expect(meta(written).recurringId).toBe('rec-salary');
    });

    it('ne pose pas dueDate sur la ligne saisie (sans recurringId)', async () => {
      await service.process({
        accountId: ACC,
        mode: 'create',
        transactions: [tx('t1')],
      });

      expect(meta(lastWrite()[3][0]).dueDate).toBeUndefined();
    });
  });
});
