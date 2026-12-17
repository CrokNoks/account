import { GetPeriodStatsUseCase } from './get-period-stats.use-case';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Account } from '../../accounts/domain/account.entity';
import { Period } from '../../periods/domain/period.entity';
import {
  Category,
  CategoryType,
} from '../../categories/domain/category.entity';
import { BudgetInstance } from '../../budgets/domain/budget-instance.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';

const category = (id: string, type: CategoryType, isPeriodTrigger = false) =>
  new Category({
    id,
    name: id,
    color: '#000000',
    type,
    isPeriodTrigger,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

const tx = (
  amount: number,
  categoryId: string | null,
  flags: { reconciled?: boolean; pending?: boolean } = {},
) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId,
    date: new Date('2026-03-10'),
    description: 'tx',
    amount: BigInt(amount),
    reconciled: flags.reconciled ?? false,
    pending: flags.pending ?? false,
  });

/** Trois départs identiques par défaut ; `all`, `reconciled`, `nonPending` se surchargent. */
const starts = (
  all: number,
  o: { reconciled?: number; nonPending?: number } = {},
) => ({
  all: BigInt(all),
  reconciled: BigInt(o.reconciled ?? all),
  nonPending: BigInt(o.nonPending ?? all),
});

describe('GetPeriodStatsUseCase', () => {
  let period: Period;

  let accounts: { findById: jest.Mock };
  let periods: { findById: jest.Mock };
  let transactions: {
    sumAmountsBeforeDateByBalance: jest.Mock;
    findAllByAccountUnpaginated: jest.Mock;
  };
  let budgets: { findAllByPeriod: jest.Mock };
  let categories: { findAllByAccount: jest.Mock };
  let useCase: GetPeriodStatsUseCase;

  beforeEach(() => {
    period = Period.create({
      id: 'per-1',
      accountId: 'acc-1',
      startDate: new Date('2026-03-01'),
      endDate: new Date('2026-03-31'),
    });
    accounts = {
      findById: jest.fn().mockResolvedValue(
        new Account({
          id: 'acc-1',
          name: 'Courant',
          ownerId: 'u-1',
          initialBalance: BigInt(100000),
        }),
      ),
    };
    periods = { findById: jest.fn().mockResolvedValue(period) };
    transactions = {
      sumAmountsBeforeDateByBalance: jest.fn().mockResolvedValue(starts(20000)),
      findAllByAccountUnpaginated: jest
        .fn()
        .mockResolvedValue([
          tx(250000, 'salaire', { reconciled: true }),
          tx(-30000, 'courses', { reconciled: true }),
          tx(-15000, 'courses', { pending: true }),
          tx(-5000, null),
          tx(10000, 'virement'),
        ]),
    };
    budgets = {
      findAllByPeriod: jest.fn().mockResolvedValue([
        BudgetInstance.create({
          periodId: 'per-1',
          categoryId: 'salaire',
          amountAllocated: BigInt(250000),
        }),
        BudgetInstance.create({
          periodId: 'per-1',
          categoryId: 'courses',
          amountAllocated: BigInt(40000),
        }),
      ]),
    };
    categories = {
      findAllByAccount: jest
        .fn()
        .mockResolvedValue([
          category('salaire', CategoryType.INCOME),
          category('courses', CategoryType.EXPENSE),
          category('virement', CategoryType.TRANSFER),
          category('epargne', CategoryType.SAVINGS),
        ]),
    };
    useCase = new GetPeriodStatsUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      budgets as unknown as BudgetRepository,
      categories as unknown as CategoryRepository,
    );
  });

  it('computes the start balance from the initial balance and transactions before the period', async () => {
    const stats = await useCase.execute('acc-1', 'per-1');

    expect(transactions.sumAmountsBeforeDateByBalance).toHaveBeenCalledWith(
      'acc-1',
      period.startDate,
    );
    expect(stats.startBalance).toBe('120000');
  });

  it('assemble les totaux, soldes et prévu de la période', async () => {
    const stats = await useCase.execute('acc-1', 'per-1');

    expect(stats).toMatchObject({
      realIncome: '260000',
      plannedIncome: '250000',
      realExpenses: '-45000',
      plannedExpenses: '40000',
      realBankBalance: '340000',
      upcomingBalance: '345000',
      forecastBalance: '330000',
    });
  });

  it('returns only zeros on top of the start balance for an empty period', async () => {
    transactions.findAllByAccountUnpaginated.mockResolvedValue([]);
    budgets.findAllByPeriod.mockResolvedValue([]);

    expect(await useCase.execute('acc-1', 'per-1')).toEqual({
      startBalance: '120000',
      realIncome: '0',
      plannedIncome: '0',
      realExpenses: '0',
      plannedExpenses: '0',
      plannedExpensesExTransfers: '0',
      realBankBalance: '120000',
      upcomingBalance: '120000',
      forecastBalance: '120000',
      cardTotal: '0',
      cardCount: 0,
      billsTotal: '0',
      reportsTotal: '0',
      budgetRemaining: '0',
      expectedIncome: '0',
      budgetRemainingDetail: [],
    });
  });

  describe('départs séparés et revenu tardif (CA1-CA4, CA7)', () => {
    const b = (categoryId: string, amount: number) =>
      BudgetInstance.create({
        periodId: 'per-1',
        categoryId,
        amountAllocated: BigInt(amount),
      });
    const at = (
      date: string,
      amount: number,
      categoryId: string | null,
      flags: {
        reconciled?: boolean;
        pending?: boolean;
        metadata?: Record<string, any>;
      } = {},
    ) =>
      Transaction.create({
        accountId: 'acc-1',
        categoryId,
        date: new Date(`${date}T00:00:00.000Z`),
        description: 'tx',
        amount: BigInt(amount),
        reconciled: flags.reconciled ?? false,
        pending: flags.pending ?? false,
        metadata: flags.metadata,
      });
    const sixLines = (
      s: Awaited<ReturnType<GetPeriodStatsUseCase['execute']>>,
    ) =>
      (
        BigInt(s.realBankBalance) +
        BigInt(s.cardTotal) +
        BigInt(s.billsTotal) +
        BigInt(s.reportsTotal) +
        BigInt(s.budgetRemaining) +
        BigInt(s.expectedIncome)
      ).toString();

    // Exemple A (centimes) : compte initial 0, P2 = mars active (fin 31/03).
    // Avant : salaire +2000 pointé, loyer -800 pointé, CB -60, facture -90 pending.
    const exampleA = () => {
      accounts.findById.mockResolvedValue(
        new Account({
          id: 'acc-1',
          name: 'Courant',
          ownerId: 'u-1',
          initialBalance: BigInt(0),
        }),
      );
      // tout 1050 ; pointées 1200 ; non pending 1200 - 60 = 1140
      transactions.sumAmountsBeforeDateByBalance.mockResolvedValue({
        all: 105000n,
        reconciled: 120000n,
        nonPending: 114000n,
      });
      transactions.findAllByAccountUnpaginated.mockResolvedValue([
        at('2026-03-05', 200000, 'salaire', { reconciled: true }),
        at('2026-03-10', -30000, 'courses', { reconciled: true }),
        at('2026-03-12', -4000, 'resto'),
        at('2026-03-20', -80000, 'loyer', { pending: true }),
      ]);
      budgets.findAllByPeriod.mockResolvedValue([
        b('salaire', 200000),
        b('courses', 40000),
        b('resto', 10000),
        b('loyer', 80000),
      ]);
      categories.findAllByAccount.mockResolvedValue([
        category('salaire', CategoryType.INCOME),
        category('courses', CategoryType.EXPENSE),
        category('resto', CategoryType.EXPENSE),
        category('loyer', CategoryType.EXPENSE),
        category('prime', CategoryType.INCOME),
      ]);
    };

    it('F5 : la prochaine paie (pending, recurringId, après la fin) est exclue ; pointée ou sans recurringId elle compte (CA3)', async () => {
      exampleA();
      categories.findAllByAccount.mockResolvedValue([
        category('salaire', CategoryType.INCOME, true),
        category('courses', CategoryType.EXPENSE),
        category('resto', CategoryType.EXPENSE),
        category('loyer', CategoryType.EXPENSE),
      ]);
      const txs =
        (await transactions.findAllByAccountUnpaginated()) as Transaction[];
      const recurring = { metadata: { recurringId: 'rec-1' } };
      transactions.findAllByAccountUnpaginated.mockResolvedValue([
        ...txs,
        at('2026-04-01', 200000, 'salaire', { pending: true, ...recurring }),
      ]);
      const excluded = await useCase.execute('acc-1', 'per-1');
      expect(excluded.forecastBalance).toBe('175000');
      expect(excluded.upcomingBalance).toBe('280000');

      transactions.findAllByAccountUnpaginated.mockResolvedValue([
        ...txs,
        at('2026-04-01', 200000, 'salaire', { pending: true }),
      ]);
      const counted = await useCase.execute('acc-1', 'per-1');
      // salaire budgété 2 000 déjà reçu 2 000 : le réel passe à 4 000, prévu + 2 000
      expect(counted.forecastBalance).toBe('375000');
      expect(sixLines(counted)).toBe(counted.forecastBalance);
    });
  });

  describe('budgetRemainingDetail', () => {
    const named = (id: string, name: string, type: CategoryType) =>
      new Category({
        id,
        name,
        color: '#000000',
        type,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    const budget = (categoryId: string, amount: number) =>
      BudgetInstance.create({
        periodId: 'per-1',
        categoryId,
        amountAllocated: BigInt(amount),
      });

    const setup = (
      cats: Category[],
      budgetList: BudgetInstance[],
      txs: Transaction[],
    ) => {
      categories.findAllByAccount.mockResolvedValue(cats);
      budgets.findAllByPeriod.mockResolvedValue(budgetList);
      transactions.findAllByAccountUnpaginated.mockResolvedValue(txs);
    };

    const expectSum = (stats: {
      budgetRemaining: string;
      budgetRemainingDetail: Array<{ remaining: string }>;
    }) =>
      expect(
        stats.budgetRemainingDetail.reduce(
          (s, l) => s + BigInt(l.remaining),
          BigInt(0),
        ),
      ).toBe(-BigInt(stats.budgetRemaining));

    it('jeu mixte : trié par reste décroissant, Σ = -budgetRemaining', async () => {
      setup(
        [
          named('c', 'Courses', CategoryType.EXPENSE),
          named('r', 'Resto', CategoryType.EXPENSE),
          named('o', 'Dépassée', CategoryType.EXPENSE),
          named('e', 'Épargne', CategoryType.SAVINGS),
          named('v', 'Virement sortant', CategoryType.TRANSFER),
          named('vi', 'Virement entrant', CategoryType.TRANSFER),
          named('s', 'Salaire', CategoryType.INCOME),
        ],
        [
          budget('c', 40000),
          budget('r', 10000),
          budget('o', 5000),
          budget('e', 5001),
          budget('v', -20000),
          budget('vi', 20000),
          budget('s', 250000),
        ],
        [
          tx(-15000, 'c'),
          tx(2000, 'r'),
          tx(-9000, 'o'),
          tx(-5001, 'v'),
          tx(100, 'vi'),
        ],
      );

      const stats = await useCase.execute('acc-1', 'per-1');

      expect(stats.budgetRemainingDetail).toEqual([
        { categoryId: 'c', name: 'Courses', remaining: '25000' },
        { categoryId: 'v', name: 'Virement sortant', remaining: '14999' },
        { categoryId: 'r', name: 'Resto', remaining: '10000' },
        { categoryId: 'e', name: 'Épargne', remaining: '5001' },
      ]);
      expectSum(stats);
    });

    it('même reste : ordre par nom, insensible à la casse', async () => {
      setup(
        [
          named('1', 'zèbre', CategoryType.EXPENSE),
          named('2', 'Abeille', CategoryType.EXPENSE),
          named('3', 'chat', CategoryType.EXPENSE),
        ],
        [budget('1', 1000), budget('2', 1000), budget('3', 1000)],
        [],
      );

      const stats = await useCase.execute('acc-1', 'per-1');

      expect(stats.budgetRemainingDetail.map((l) => l.name)).toEqual([
        'Abeille',
        'chat',
        'zèbre',
      ]);
      expectSum(stats);
    });

    it('même reste et même nom : ordre par categoryId, stable', async () => {
      setup(
        [
          named('b', 'Doublon', CategoryType.EXPENSE),
          named('a', 'Doublon', CategoryType.EXPENSE),
        ],
        [budget('b', 1000), budget('a', 1000)],
        [],
      );

      const stats = await useCase.execute('acc-1', 'per-1');

      expect(stats.budgetRemainingDetail.map((l) => l.categoryId)).toEqual([
        'a',
        'b',
      ]);
    });
  });

  it('rejects a period of another account like an unknown one', async () => {
    await expect(useCase.execute('acc-1', 'per-1')).resolves.toBeDefined();
    accounts.findById.mockResolvedValue({ id: 'acc-other' });

    await expect(useCase.execute('acc-other', 'per-1')).rejects.toThrow(
      'Account or Period not found',
    );
  });

  it.each([
    ['account', 'accounts'],
    ['period', 'periods'],
  ])('rejects an unknown %s', async (_, repo) => {
    (repo === 'accounts' ? accounts : periods).findById.mockResolvedValue(null);

    await expect(useCase.execute('acc-1', 'per-1')).rejects.toThrow(
      'Account or Period not found',
    );
  });
});
