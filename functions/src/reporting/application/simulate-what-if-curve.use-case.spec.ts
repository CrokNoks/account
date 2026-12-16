import { SimulateWhatIfCurveUseCase } from './simulate-what-if-curve.use-case';
import { GetPeriodStatsUseCase } from './get-period-stats.use-case';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import { Account } from '../../accounts/domain/account.entity';
import { Period } from '../../periods/domain/period.entity';
import {
  Category,
  CategoryType,
} from '../../categories/domain/category.entity';
import { BudgetInstance } from '../../budgets/domain/budget-instance.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';
import { DomainValidationError } from '../../shared/domain/errors';

const category = (id: string, type: CategoryType) =>
  new Category({
    id,
    name: id,
    color: '#000000',
    type,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

const tx = (
  date: string,
  amount: number,
  categoryId: string | null,
  pending = false,
) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId,
    date: new Date(date),
    description: 'tx',
    amount: BigInt(amount),
    reconciled: false,
    pending,
  });

const saved = (categoryId: string, amount: number) =>
  BudgetInstance.create({
    periodId: 'per-1',
    categoryId,
    amountAllocated: BigInt(amount),
  });

const body = (categoryId: string, amount: number) => ({
  categoryId,
  amount: BigInt(amount),
});

/**
 * Période du 1er au 5 mars (jours 0 à 4), aujourd'hui = 2 mars (jour 1).
 * Précédente : du 22 au 26 février (jours 0 à 4).
 */
describe('SimulateWhatIfCurveUseCase', () => {
  const today = new Date('2026-03-02');
  let current: Period;
  let previous: Period;

  let currentTx: Transaction[];
  let previousTx: Transaction[];
  let allPeriods: Period[];
  let budgets: { findAllByPeriod: jest.Mock };
  let refs: { ensureCategories: jest.Mock };
  let accounts: { findById: jest.Mock };
  let periods: { findById: jest.Mock; findAllByAccount: jest.Mock };
  let transactions: {
    sumAmountsBeforeDateByBalance: jest.Mock;
    findAllByAccountUnpaginated: jest.Mock;
  };
  let categories: { findAllByAccount: jest.Mock };
  let useCase: SimulateWhatIfCurveUseCase;

  const run = (b: Array<{ categoryId: string; amount: bigint }> | null) =>
    useCase.execute(
      { accountId: 'acc-1', periodId: 'per-1', budgets: b },
      today,
    );
  const balances = (line?: { points: Array<{ balance: string }> }) =>
    line?.points.map((p) => p.balance);

  beforeEach(() => {
    current = Period.create({
      id: 'per-1',
      accountId: 'acc-1',
      startDate: new Date('2026-03-01'),
      endDate: new Date('2026-03-05'),
    });
    previous = Period.create({
      id: 'per-0',
      accountId: 'acc-1',
      startDate: new Date('2026-02-22'),
      endDate: new Date('2026-02-26'),
      isActive: false,
    });
    currentTx = [
      tx('2026-03-01', 200000, 'I'),
      tx('2026-03-02', -30000, 'A'),
      tx('2026-03-04', -4500, 'B', true),
    ];
    // Rythme passé : A sort 2000 au jour 2 et 1000 au jour 4 ; I rentre au jour 4.
    previousTx = [
      tx('2026-02-24', -2000, 'A'),
      tx('2026-02-26', -1000, 'A'),
      tx('2026-02-26', 1, 'I'),
    ];
    allPeriods = [previous, current];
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
    periods = {
      findById: jest.fn().mockResolvedValue(current),
      findAllByAccount: jest.fn().mockImplementation(() => allPeriods),
    };
    transactions = {
      sumAmountsBeforeDateByBalance: jest.fn().mockResolvedValue({
        all: BigInt(0),
        reconciled: BigInt(0),
        nonPending: BigInt(0),
      }),
      findAllByAccountUnpaginated: jest
        .fn()
        .mockImplementation((_a: string, f: { startDate: Date }) =>
          f.startDate.getTime() === previous.startDate.getTime()
            ? previousTx
            : currentTx,
        ),
    };
    budgets = {
      findAllByPeriod: jest
        .fn()
        .mockResolvedValue([
          saved('A', 50000),
          saved('B', 4500),
          saved('I', 250000),
        ]),
    };
    categories = {
      findAllByAccount: jest
        .fn()
        .mockResolvedValue([
          category('A', CategoryType.EXPENSE),
          category('B', CategoryType.EXPENSE),
          category('I', CategoryType.INCOME),
        ]),
    };
    refs = { ensureCategories: jest.fn().mockResolvedValue(undefined) };
    useCase = new SimulateWhatIfCurveUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      budgets as unknown as BudgetRepository,
      categories as unknown as CategoryRepository,
      refs as unknown as AccountReferencesService,
    );
  });

  it('budgets enregistrés : réel jusqu’à aujourd’hui puis répartition au rythme passé, calculé à la main', async () => {
    const r = await run(null);
    // Réel : 100000 + 200000 = 300000 (1er), - 30000 = 270000 (2). Reste A = 20000 sur j2/j3/j4
    // au poids 2000/0/1000 : 13333 / 0 / 6667 ; B pending -4500 au jour 3 ; I attendu 50000 au jour 4.
    expect(r.status).toBe('ok');
    expect(r.simulated).toBeNull();
    expect(r.saved?.points).toEqual([
      { date: '2026-03-01', balance: '300000' },
      { date: '2026-03-02', balance: '270000' },
      { date: '2026-03-03', balance: '256667' },
      { date: '2026-03-04', balance: '252167' },
      { date: '2026-03-05', balance: '295500' },
    ]);
    expect(r.saved?.lowest).toEqual({ date: '2026-03-04', balance: '252167' });
  });

  it('le dernier point égale le prévu des stats (aucun budget modifié : simulée = enregistrée)', async () => {
    const stats = new GetPeriodStatsUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      budgets as unknown as BudgetRepository,
      categories as unknown as CategoryRepository,
    );
    const forecast = (await stats.execute('acc-1', 'per-1')).forecastBalance;
    const r = await run([body('A', 50000), body('B', 4500), body('I', 250000)]);
    expect(r.simulated).toEqual(r.saved);
    expect(r.saved?.points.at(-1)?.balance).toBe(String(forecast));
  });

  it('budgets simulés : même passé, dernier point = prévu simulé, point bas recalculé', async () => {
    const r = await run([body('A', 30000), body('B', 4500), body('I', 250000)]);
    // A sans reste : prévu = 100000 + 200000 - 30000 - 4500 + 50000 = 315500
    expect(balances(r.simulated ?? undefined)).toEqual([
      '300000',
      '270000',
      '270000',
      '265500',
      '315500',
    ]);
    expect(r.simulated?.lowest).toEqual({
      date: '2026-03-04',
      balance: '265500',
    });
    expect(r.simulated?.points.slice(0, 2)).toEqual(
      r.saved?.points.slice(0, 2),
    );
  });

  it('catégorie sans rythme passé : répartie à égalité, reliquat au dernier jour', async () => {
    previousTx = [];
    const r = await run(null);
    // Reste A 20000 / 3 jours = 6666, 6666, 6668 ; I 50000 / 3 = 16666, 16666, 16668.
    expect(balances(r.saved)).toEqual([
      '300000',
      '270000',
      String(270000 - 6666 + 16666),
      String(270000 - 6666 + 16666 - 4500 - 6666 + 16666),
      '295500',
    ]);
  });

  it('transaction future d’une catégorie disparue : ignorée, dernier point = prévu', async () => {
    currentTx.push(tx('2026-03-04', -999, 'X', true));
    const r = await run(null);
    expect(r.saved?.points.at(-1)?.balance).toBe('295500');
  });

  it('période en retard : un seul point pour aujourd’hui, égal au prévu', async () => {
    const late = new Date('2026-03-09');
    const r = await useCase.execute(
      { accountId: 'acc-1', periodId: 'per-1', budgets: null },
      late,
    );
    expect(r.saved?.points.at(-1)).toEqual({
      date: '2026-03-09',
      balance: '295500',
    });
    expect(r.saved?.lowest).toEqual({ date: '2026-03-09', balance: '295500' });
  });

  it('période sans fin : no_end_date, sans courbe', async () => {
    const open = Period.create({
      id: 'per-1',
      accountId: 'acc-1',
      startDate: new Date('2026-03-01'),
    });
    periods.findById.mockResolvedValue(open);
    allPeriods = [previous, open];
    expect(await run(null)).toEqual({ status: 'no_end_date' });
  });

  it('pas de période fermée avant : no_previous', async () => {
    allPeriods = [current];
    expect(await run(null)).toEqual({ status: 'no_previous' });
  });

  it('précédente sans fin : no_end_date', async () => {
    const noEnd = Period.create({
      id: 'per-0',
      accountId: 'acc-1',
      startDate: new Date('2026-02-22'),
      isActive: false,
    });
    allPeriods = [noEnd, current];
    expect(await run(null)).toEqual({ status: 'no_end_date' });
  });

  it('catégorie en double dans les budgets : erreur', async () => {
    await expect(run([body('A', 1), body('A', 2)])).rejects.toBeInstanceOf(
      DomainValidationError,
    );
  });

  it('lecture seule : aucune écriture demandée aux dépôts', async () => {
    await run([body('A', 30000)]);
    expect(Object.keys(budgets)).toEqual(['findAllByPeriod']);
  });
});
