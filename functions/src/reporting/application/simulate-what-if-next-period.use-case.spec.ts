import { SimulateWhatIfNextPeriodUseCase } from './simulate-what-if-next-period.use-case';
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
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';

const SAL = 'SAL';
const LOY = 'LOY';
const COU = 'COU';
const LIV = 'LIV';

const category = (id: string, type: CategoryType) =>
  new Category({
    id,
    name: id,
    color: '#000000',
    type,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

const tx = (date: string, amount: number, categoryId: string | null) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId,
    date: new Date(date),
    description: 'tx',
    amount: BigInt(amount),
    reconciled: false,
    pending: false,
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

const tpl = (categoryId: string, amount: number) => ({
  categoryId,
  amount: BigInt(amount),
});

interface Fixture {
  activeStart: string;
  activeEnd: string | null;
  previousStart: string;
  previousEnd: string | null;
  activeTx: Transaction[];
  previousTx: Transaction[];
  templates: Array<{ categoryId: string; amount: bigint }>;
}

/**
 * Exemple de la conception : active du 01/12 au 10/12 (10 jours), départ 250 000 ; budgets enregistrés
 * Salaire 200 000, Loyer 80 000, Courses 50 000 ; réel Loyer -80 000, Courses -20 000. Suivante du 11/12
 * au 20/12. Défauts : Salaire +200 000, Loyer 80 000, Courses 50 000, Livret -30 000.
 * Dernière fermée (21/11 au 30/11) : Loyer jour 0, Courses jour 1 (20 000) et jour 4 (10 000),
 * Salaire jour 4, aucun virement.
 */
const example = (): Fixture => ({
  activeStart: '2026-12-01',
  activeEnd: '2026-12-10',
  previousStart: '2026-11-21',
  previousEnd: '2026-11-30',
  activeTx: [tx('2026-12-01', -80000, LOY), tx('2026-12-02', -20000, COU)],
  previousTx: [
    tx('2026-11-21', -80000, LOY),
    tx('2026-11-22', -20000, COU),
    tx('2026-11-25', -10000, COU),
    tx('2026-11-25', 200000, SAL),
  ],
  templates: [
    tpl(SAL, 200000),
    tpl(LOY, 80000),
    tpl(COU, 50000),
    tpl(LIV, -30000),
  ],
});

describe('SimulateWhatIfNextPeriodUseCase', () => {
  let fx: Fixture;
  let active: Period;
  let previous: Period;
  let allPeriods: Period[];
  let budgets: {
    findAllByPeriod: jest.Mock;
    findTemplatesByAccount: jest.Mock;
  };
  let refs: { ensureCategories: jest.Mock };
  let accounts: { findById: jest.Mock };
  let periods: { findById: jest.Mock; findAllByAccount: jest.Mock };
  let transactions: {
    sumAmountsBeforeDateByBalance: jest.Mock;
    findAllByAccountUnpaginated: jest.Mock;
  };
  let categories: { findAllByAccount: jest.Mock };
  let useCase: SimulateWhatIfNextPeriodUseCase;

  const build = (f: Fixture) => {
    fx = f;
    active = Period.create({
      id: 'per-1',
      accountId: 'acc-1',
      startDate: new Date(f.activeStart),
      endDate: f.activeEnd ? new Date(f.activeEnd) : undefined,
    });
    previous = Period.create({
      id: 'per-0',
      accountId: 'acc-1',
      startDate: new Date(f.previousStart),
      endDate: f.previousEnd ? new Date(f.previousEnd) : undefined,
      isActive: false,
    });
    allPeriods = [previous, active];
    accounts = {
      findById: jest.fn().mockResolvedValue(
        new Account({
          id: 'acc-1',
          name: 'Courant',
          ownerId: 'u-1',
          initialBalance: BigInt(250000),
        }),
      ),
    };
    periods = {
      findById: jest.fn().mockImplementation(() => active),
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
        .mockImplementation((_a: string, filter: { startDate: Date }) =>
          filter.startDate.getTime() === previous.startDate.getTime()
            ? fx.previousTx
            : fx.activeTx,
        ),
    };
    budgets = {
      findAllByPeriod: jest
        .fn()
        .mockResolvedValue([
          saved(SAL, 200000),
          saved(LOY, 80000),
          saved(COU, 50000),
        ]),
      findTemplatesByAccount: jest.fn().mockImplementation(() => fx.templates),
    };
    categories = {
      findAllByAccount: jest
        .fn()
        .mockResolvedValue([
          category(SAL, CategoryType.INCOME),
          category(LOY, CategoryType.EXPENSE),
          category(COU, CategoryType.EXPENSE),
          category(LIV, CategoryType.TRANSFER),
        ]),
    };
    refs = { ensureCategories: jest.fn().mockResolvedValue(undefined) };
    useCase = new SimulateWhatIfNextPeriodUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      budgets as unknown as BudgetRepository,
      categories as unknown as CategoryRepository,
      refs as unknown as AccountReferencesService,
    );
  };

  const run = (
    activeBudgets: Array<{ categoryId: string; amount: bigint }> | null,
    nextBudgets: Array<{ categoryId: string; amount: bigint }> | null,
  ) =>
    useCase.execute({
      accountId: 'acc-1',
      periodId: 'per-1',
      activeBudgets,
      nextBudgets,
    });
  const balances = (line?: { points: Array<{ balance: string }> } | null) =>
    line?.points.map((p) => p.balance);

  beforeEach(() => build(example()));

  it('exemple à la main : départ 300 000 = premier point, dernier point = prévu 340 000, point bas 174 667 le 14/12, référence 360 000 / 194 667', async () => {
    // Courses de l'active simulé à 70 000 : prévu simulé 250 000 + 200 000 - 80 000 - 70 000 = 300 000.
    const r = await run(
      [body(SAL, 200000), body(LOY, 80000), body(COU, 70000)],
      null,
    );
    expect(r.status).toBe('ok');
    expect(r.startDate).toBe('2026-12-11');
    expect(r.endDate).toBe('2026-12-20');
    expect(r.simulated?.startBalance).toBe('300000');
    expect(r.simulated?.forecastBalance).toBe('340000');
    expect(r.simulated?.points).toEqual([
      { date: '2026-12-10', balance: '300000' },
      { date: '2026-12-11', balance: '217000' },
      { date: '2026-12-12', balance: '180667' },
      { date: '2026-12-13', balance: '177667' },
      { date: '2026-12-14', balance: '174667' },
      { date: '2026-12-15', balance: '355001' },
      { date: '2026-12-16', balance: '352001' },
      { date: '2026-12-17', balance: '349001' },
      { date: '2026-12-18', balance: '346001' },
      { date: '2026-12-19', balance: '343001' },
      { date: '2026-12-20', balance: '340000' },
    ]);
    expect(r.simulated?.lowest).toEqual({
      date: '2026-12-14',
      balance: '174667',
    });
    // Référence : active enregistrée (prévu 320 000) + défauts, tout décalé de 20 000.
    expect(r.saved?.startBalance).toBe('320000');
    expect(r.saved?.forecastBalance).toBe('360000');
    expect(r.saved?.lowest).toEqual({ date: '2026-12-14', balance: '194667' });
    expect(balances(r.saved)).toEqual(
      balances(r.simulated)?.map((b) => String(Number(b) + 20000)),
    );
  });

  it('défauts exposés : une ligne par catégorie existante, 0 si non configuré, signe conservé', async () => {
    const r = await run(null, null);
    expect(r.defaults).toEqual([
      { categoryId: SAL, amount: '200000' },
      { categoryId: LOY, amount: '80000' },
      { categoryId: COU, amount: '50000' },
      { categoryId: LIV, amount: '-30000' },
    ]);
  });

  it('prévu de départ = prévu des stats (même règle, pas un second calcul)', async () => {
    const stats = new GetPeriodStatsUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      budgets as unknown as BudgetRepository,
      categories as unknown as CategoryRepository,
    );
    const forecast = (await stats.execute('acc-1', 'per-1')).forecastBalance;
    const r = await run(null, null);
    expect(String(forecast)).toBe('320000');
    expect(r.saved?.startBalance).toBe(String(forecast));
    expect(r.saved?.points[0].balance).toBe(String(forecast));
  });

  it('activeBudgets null : départ = prévu enregistré ; simulated null si nextBudgets aussi null', async () => {
    const r = await run(null, null);
    expect(r.saved?.startBalance).toBe('320000');
    expect(r.simulated).toBeNull();
    const r2 = await run(null, [body(COU, 10000)]);
    expect(r2.simulated?.startBalance).toBe('320000');
    expect(r2.simulated?.forecastBalance).toBe('310000');
  });

  it('activeBudgets [] ≠ null : départ sans aucun budget (réel seul)', async () => {
    const r = await run([], null);
    // 250 000 - 80 000 - 20 000 (dépensé, sans budget) = 150 000.
    expect(r.simulated?.startBalance).toBe('150000');
    expect(r.saved?.startBalance).toBe('320000');
  });

  it('nextBudgets [] : prévu = départ, courbe plate', async () => {
    const r = await run(
      [body(COU, 70000), body(LOY, 80000), body(SAL, 200000)],
      [],
    );
    expect(r.simulated?.forecastBalance).toBe('300000');
    expect(balances(r.simulated)).toEqual(Array(11).fill('300000'));
    expect(r.simulated?.lowest).toEqual({
      date: '2026-12-10',
      balance: '300000',
    });
  });

  it('aucun défaut configuré, nextBudgets null : prévu = départ, courbe plate, défauts à 0', async () => {
    fx.templates = [];
    const r = await run(
      [body(COU, 70000), body(LOY, 80000), body(SAL, 200000)],
      null,
    );
    expect(r.simulated?.forecastBalance).toBe('300000');
    expect(balances(r.simulated)).toEqual(Array(11).fill('300000'));
    expect(r.defaults?.every((d) => d.amount === '0')).toBe(true);
  });

  it('virement : défaut négatif = sortie (le prévu baisse), positif = entrée (le prévu monte)', async () => {
    fx.templates = [tpl(LIV, -30000)];
    const out = await run(null, null);
    expect(out.saved?.forecastBalance).toBe('290000');
    expect(out.saved?.lowest).toEqual({
      date: '2026-12-20',
      balance: '290000',
    });

    fx.templates = [tpl(LIV, 30000)];
    const inn = await run(null, null);
    expect(inn.saved?.forecastBalance).toBe('350000');
    // Rien ne sort : le point bas est le départ.
    expect(inn.saved?.lowest).toEqual({
      date: '2026-12-10',
      balance: '320000',
    });
  });

  it('budget non divisible par les poids : Σ répartie = budget, reliquat au jour 9', async () => {
    const r = await run(null, [body(COU, 50000)]);
    // Poids 20 000 (jour 1) et 10 000 (jour 4) : 33 333 / 16 666, reliquat 1 au jour 9.
    expect(balances(r.simulated)).toEqual([
      '320000',
      '320000',
      '286667',
      '286667',
      '286667',
      '270001',
      '270001',
      '270001',
      '270001',
      '270001',
      '270000',
    ]);
  });

  it('active en retard de plusieurs mois : mêmes chiffres, mêmes écarts, dates inchangées par rapport au début', async () => {
    const base = await run(null, null);
    build({
      ...example(),
      activeStart: '2025-01-01',
      activeEnd: '2025-01-10',
      previousStart: '2024-12-22',
      previousEnd: '2024-12-31',
      activeTx: [tx('2025-01-01', -80000, LOY), tx('2025-01-02', -20000, COU)],
      previousTx: [
        tx('2024-12-22', -80000, LOY),
        tx('2024-12-23', -20000, COU),
        tx('2024-12-26', -10000, COU),
        tx('2024-12-26', 200000, SAL),
      ],
    });
    const late = await run(null, null);
    expect(balances(late.saved)).toEqual(balances(base.saved));
    expect(late.startDate).toBe('2025-01-11');
    expect(late.saved?.points[0]).toEqual({
      date: '2025-01-10',
      balance: '320000',
    });
    expect(late.saved?.points.at(-1)).toEqual({
      date: '2025-01-20',
      balance: '360000',
    });
  });

  it('précédente plus courte (8 jours) : poids 0 au-delà, reliquat au dernier jour, dernier point = prévu', async () => {
    build({
      ...example(),
      previousStart: '2026-11-23',
      previousEnd: '2026-11-30',
      // Courses uniquement au dernier jour de la précédente (jour 7).
      previousTx: [tx('2026-11-30', -10000, COU)],
    });
    const r = await run(null, [body(COU, 50000)]);
    // Tout le poids au jour 7 : les jours 8 et 9 n'ont pas de poids, reliquat 0.
    expect(balances(r.simulated)).toEqual([
      '320000',
      ...Array(7).fill('320000'),
      '270000',
      '270000',
      '270000',
    ]);
    expect(r.simulated?.points.at(-1)?.balance).toBe(
      r.simulated?.forecastBalance,
    );
  });

  it('précédente plus longue (14 jours) : poids des jours 10 à 13 ignorés, Σ = budget', async () => {
    build({
      ...example(),
      previousStart: '2026-11-17',
      previousEnd: '2026-11-30',
      // Jour 1 (20 000) dans la période suivante, jour 12 (30 000) hors période.
      previousTx: [
        tx('2026-11-18', -20000, COU),
        tx('2026-11-29', -30000, COU),
      ],
    });
    const r = await run(null, [body(COU, 50000)]);
    expect(balances(r.simulated)).toEqual([
      '320000',
      '320000',
      '270000',
      ...Array(8).fill('270000'),
    ]);
  });

  it('toute la dépense passée hors de la période suivante : égalité sur les 10 jours', async () => {
    build({
      ...example(),
      previousStart: '2026-11-17',
      previousEnd: '2026-11-30',
      previousTx: [tx('2026-11-29', -30000, COU)],
    });
    const r = await run(null, [body(COU, 50000)]);
    expect(balances(r.simulated)).toEqual([
      '320000',
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => String(320000 - 5000 * i)),
    ]);
  });

  it('précédente sans dépense dans la catégorie : égalité sur les 10 jours', async () => {
    fx.previousTx = [];
    const r = await run(null, [body(COU, 50000)]);
    expect(balances(r.simulated)).toEqual([
      '320000',
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => String(320000 - 5000 * i)),
    ]);
  });

  it('défaut d’une catégorie supprimée : ignoré sans erreur', async () => {
    fx.templates = [...fx.templates, tpl('GONE', 99999)];
    const r = await run(null, null);
    expect(r.saved?.forecastBalance).toBe('360000');
    expect(r.defaults?.map((d) => d.categoryId)).not.toContain('GONE');
  });

  it('saisie sur une catégorie inconnue : erreur, aucun départ chiffré', async () => {
    refs.ensureCategories.mockRejectedValue(
      new NotFoundError('Category not found'),
    );
    await expect(run([body('GONE', 1)], null)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(run(null, [body('GONE', 1)])).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('doublon dans l’une ou l’autre liste : erreur de validation', async () => {
    await expect(
      run([body(COU, 1), body(COU, 2)], null),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      run(null, [body(COU, 1), body(COU, 2)]),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });

  it('les catégories des deux listes sont vérifiées pour le compte', async () => {
    await run([body(COU, 1)], [body(LOY, 2)]);
    expect(refs.ensureCategories).toHaveBeenCalledWith('acc-1', [COU, LOY]);
  });

  it('active sans fin : no_end_date, sans courbe', async () => {
    build({ ...example(), activeEnd: null });
    expect(await run(null, null)).toEqual({ status: 'no_end_date' });
  });

  it('pas de période fermée avant : no_previous', async () => {
    allPeriods = [active];
    expect(await run(null, null)).toEqual({ status: 'no_previous' });
  });

  it('précédente sans fin : no_end_date', async () => {
    build({ ...example(), previousEnd: null });
    expect(await run(null, null)).toEqual({ status: 'no_end_date' });
  });

  it('période qui n’est pas l’active : NotFoundError', async () => {
    periods.findById.mockResolvedValue(previous);
    await expect(
      useCase.execute({
        accountId: 'acc-1',
        periodId: 'per-0',
        activeBudgets: null,
        nextBudgets: null,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lecture seule : aucune écriture demandée aux dépôts', async () => {
    await run([body(COU, 30000)], [body(LOY, 1)]);
    expect(Object.keys(budgets).sort()).toEqual([
      'findAllByPeriod',
      'findTemplatesByAccount',
    ]);
  });
});
