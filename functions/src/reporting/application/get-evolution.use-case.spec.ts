import { Logger } from '@nestjs/common';
import {
  GetEvolutionUseCase,
  EvolutionDataPoint,
} from './get-evolution.use-case';
import * as periodWindow from '../../shared/domain/period-window';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Account } from '../../accounts/domain/account.entity';
import { Period } from '../../periods/domain/period.entity';
import {
  Category,
  CategoryType,
} from '../../categories/domain/category.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';

// Compte des évaluations de la règle de fenêtre (CA6) ; comportement inchangé.
jest.mock('../../shared/domain/period-window', () => {
  const actual = jest.requireActual<typeof periodWindow>(
    '../../shared/domain/period-window',
  );
  return {
    ...actual,
    isInPeriodWindow: jest.fn(actual.isInPeriodWindow),
    filterPeriodWindow: jest.fn(actual.filterPeriodWindow),
  };
});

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
  reconciled = false,
) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId,
    date: new Date(date),
    description: 'tx',
    amount: BigInt(amount),
    reconciled,
    pending: false,
  });

describe('GetEvolutionUseCase', () => {
  let march: Period;
  let april: Period;

  let accounts: { findById: jest.Mock };
  let periods: { findAllByAccount: jest.Mock };
  let transactions: { findAllByAccountUnpaginated: jest.Mock };
  let categories: { findAllByAccount: jest.Mock };
  let useCase: GetEvolutionUseCase;

  beforeEach(() => {
    march = Period.create({
      id: 'mars',
      accountId: 'acc-1',
      startDate: new Date('2026-03-01'),
      endDate: new Date('2026-03-31'),
      isActive: false,
    });
    april = Period.create({
      id: 'avril',
      accountId: 'acc-1',
      startDate: new Date('2026-04-01'),
      endDate: null,
      isActive: true,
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
    periods = { findAllByAccount: jest.fn().mockResolvedValue([april, march]) };
    transactions = {
      findAllByAccountUnpaginated: jest
        .fn()
        .mockResolvedValue([
          tx('2026-02-15', -10000, 'courses', true),
          tx('2026-03-02', 250000, 'salaire', true),
          tx('2026-03-10', -40000, 'courses', true),
          tx('2026-03-20', -5000, null),
          tx('2026-04-02', 250000, 'salaire'),
          tx('2027-01-01', -1000, 'courses'),
        ]),
    };
    categories = {
      findAllByAccount: jest
        .fn()
        .mockResolvedValue([
          category('salaire', CategoryType.INCOME),
          category('courses', CategoryType.EXPENSE),
        ]),
    };
    useCase = new GetEvolutionUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      categories as unknown as CategoryRepository,
    );
  });

  it('returns one point per period, in chronological order', async () => {
    const points = await useCase.execute('acc-1');

    expect(points.map((p) => p.periodId)).toEqual(['mars', 'avril']);
    expect(points[0]).toMatchObject({
      startDate: march.startDate.toISOString(),
      endDate: march.endDate!.toISOString(),
      isActive: false,
    });
    expect(points[1]).toMatchObject({ endDate: '', isActive: true });
  });

  it('computes income, expenses and per-category totals of each period', async () => {
    const [mars, avril] = await useCase.execute('acc-1');

    expect(mars).toMatchObject({
      realIncome: '250000',
      realExpenses: '-40000',
      categories: { salaire: '250000', courses: '-40000' },
    });
    // période ouverte : tout ce qui suit le début compte, y compris le futur
    expect(avril).toMatchObject({
      realIncome: '250000',
      realExpenses: '-1000',
    });
  });

  it('computes bank balance (reconciled) and forecast (all transactions) from the start balance', async () => {
    const [mars] = await useCase.execute('acc-1');

    // départ : 100000 - 10000 = 90000
    expect(mars.realBankBalance).toBe(String(90000 + 250000 - 40000));
    expect(mars.forecastBalance).toBe(String(90000 + 250000 - 40000 - 5000));
  });

  it('keeps only closed periods when onlyClosed is true', async () => {
    const points = await useCase.execute('acc-1', true);

    expect(points.map((p) => p.periodId)).toEqual(['mars']);
  });

  it('rejects an unknown account', async () => {
    accounts.findById.mockResolvedValue(null);

    await expect(useCase.execute('acc-1')).rejects.toThrow('Account not found');
  });
});

describe('GetEvolutionUseCase : fenêtre de période (factures réservées)', () => {
  const run = async (
    list: Transaction[],
    periodsList: Period[],
    onlyClosed = false,
  ) =>
    new GetEvolutionUseCase(
      {
        findById: jest.fn().mockResolvedValue(
          new Account({
            id: 'acc-1',
            name: 'Courant',
            ownerId: 'u-1',
            initialBalance: BigInt(100000),
          }),
        ),
      } as unknown as AccountRepository,
      {
        findAllByAccount: jest.fn().mockResolvedValue(periodsList),
      } as unknown as PeriodRepository,
      {
        findAllByAccountUnpaginated: jest.fn().mockResolvedValue(list),
      } as unknown as TransactionRepository,
      {
        findAllByAccount: jest
          .fn()
          .mockResolvedValue([
            category('salaire', CategoryType.INCOME),
            category('courses', CategoryType.EXPENSE),
          ]),
      } as unknown as CategoryRepository,
    ).execute('acc-1', onlyClosed);

  let oct: Period;
  let nov: Period;

  beforeEach(() => {
    oct = Period.create({
      id: 'oct',
      accountId: 'acc-1',
      startDate: new Date('2026-10-01'),
      endDate: new Date('2026-10-31'),
      isActive: false,
    });
    nov = Period.create({
      id: 'nov',
      accountId: 'acc-1',
      startDate: new Date('2026-11-01'),
      endDate: new Date('2026-11-30'),
      isActive: true,
    });
  });

  it('active period: counts what is dated after the end, expense or income (CA2)', async () => {
    const [, novPoint] = await run(
      [
        tx('2026-11-10', -30000, 'courses', true),
        tx('2026-12-05', -12000, 'courses'),
        tx('2026-12-06', 50000, 'salaire'),
      ],
      [nov, oct],
    );

    expect(novPoint).toMatchObject({
      realExpenses: '-42000',
      realIncome: '50000',
      forecastBalance: '108000',
      realBankBalance: '70000',
    });
  });

  it('closed period keeps its end; the start balance of a period does not double count a dated-after expense', async () => {
    const [octPoint, novPoint] = await run(
      [
        tx('2026-10-10', -10000, 'courses', true),
        tx('2026-11-05', -5000, 'courses'),
      ],
      [nov, oct],
    );

    expect(octPoint.realExpenses).toBe('-10000');
    expect(octPoint.forecastBalance).toBe('90000');
    // le départ de novembre = 100000 - 10000 ; -5000 compté une seule fois
    expect(novPoint.forecastBalance).toBe('85000');
  });
});

describe('GetEvolutionUseCase : départs séparés et revenu tardif (CA8)', () => {
  const at = (
    date: string,
    amount: number,
    categoryId: string | null,
    flags: { reconciled?: boolean; pending?: boolean } = {},
  ) =>
    Transaction.create({
      accountId: 'acc-1',
      categoryId,
      date: new Date(date),
      description: 'tx',
      amount: BigInt(amount),
      reconciled: flags.reconciled ?? false,
      pending: flags.pending ?? false,
    });

  const run = async (list: Transaction[], periodsList: Period[]) =>
    new GetEvolutionUseCase(
      {
        findById: jest.fn().mockResolvedValue(
          new Account({
            id: 'acc-1',
            name: 'Courant',
            ownerId: 'u-1',
            initialBalance: BigInt(0),
          }),
        ),
      } as unknown as AccountRepository,
      {
        findAllByAccount: jest.fn().mockResolvedValue(periodsList),
      } as unknown as PeriodRepository,
      {
        findAllByAccountUnpaginated: jest.fn().mockResolvedValue(list),
      } as unknown as TransactionRepository,
      {
        findAllByAccount: jest
          .fn()
          .mockResolvedValue([
            category('salaire', CategoryType.INCOME),
            category('courses', CategoryType.EXPENSE),
          ]),
      } as unknown as CategoryRepository,
    ).execute('acc-1');

  let p1: Period;
  let p2: Period;

  beforeEach(() => {
    p1 = Period.create({
      id: 'p1',
      accountId: 'acc-1',
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-28'),
      isActive: false,
    });
    p2 = Period.create({
      id: 'p2',
      accountId: 'acc-1',
      startDate: new Date('2026-03-01'),
      endDate: new Date('2026-03-31'),
      isActive: true,
    });
  });

  // Exemple A (centimes) : avant P2 : salaire +2000 pointé, loyer -800 pointé, CB -60, facture -90 pending.
  const exampleA = () => [
    at('2026-02-01', 200000, 'salaire', { reconciled: true }),
    at('2026-02-02', -80000, 'courses', { reconciled: true }),
    at('2026-02-20', -6000, 'courses'),
    at('2026-02-25', -9000, 'courses', { pending: true }),
    at('2026-03-05', 200000, 'salaire', { reconciled: true }),
    at('2026-03-10', -30000, 'courses', { reconciled: true }),
    at('2026-03-12', -4000, 'courses'),
    at('2026-03-20', -80000, 'courses', { pending: true }),
  ];

  it('E1 : exemple A, realBankBalance de P2 = 2 900 (pointées seules), forecastBalance inchangé', async () => {
    const [, point2] = await run(exampleA(), [p2, p1]);

    expect(point2.realBankBalance).toBe('290000');
    // départ complet 1050 + toute la fenêtre (2000 - 300 - 40 - 800)
    expect(point2.forecastBalance).toBe(
      String(105000 + 200000 - 30000 - 4000 - 80000),
    );
  });

  it('E2 : exemple F, la prime pointée datée après la fin est dans la fenêtre : realBankBalance 3 200 et forecastBalance', async () => {
    const [, point2] = await run(
      [...exampleA(), at('2026-04-02', 30000, 'salaire', { reconciled: true })],
      [p2, p1],
    );

    expect(point2.realBankBalance).toBe('320000');
    expect(point2.forecastBalance).toBe(
      String(105000 + 200000 + 30000 - 30000 - 4000 - 80000),
    );
    expect(point2.realIncome).toBe('230000');
  });

  it('E3 : période fermée, la CB non pointée avant le début n’entre pas dans le départ de la banque', async () => {
    const [point1, point2] = await run(
      [
        at('2026-01-10', 100000, 'salaire', { reconciled: true }),
        at('2026-01-20', -6000, 'courses'),
        at('2026-02-10', 50000, 'salaire', { reconciled: true }),
      ],
      [p2, p1],
    );

    expect(point1.realBankBalance).toBe('150000'); // 1000 + 500, la CB -60 est ignorée
    expect(point1.forecastBalance).toBe('144000'); // départ complet 940 + 500
    expect(point2.realBankBalance).toBe('150000');
  });

  it('un revenu non pointé daté après la fin reste ignoré', async () => {
    const [, point2] = await run(
      [...exampleA(), at('2026-04-02', 30000, 'salaire', { pending: true })],
      [p2, p1],
    );

    expect(point2.realBankBalance).toBe('290000');
  });
});

/**
 * Ancien calcul, copié tel quel (get-evolution.use-case.ts avant perf-evolution) :
 * une boucle par période qui refiltre tout l'historique. Sert de référence (CA1).
 */
function referenceEvolution(
  account: Account,
  allPeriods: Period[],
  allTransactions: Transaction[],
  categories: Category[],
  onlyClosed = false,
): EvolutionDataPoint[] {
  let periods = [...allPeriods];
  if (onlyClosed) periods = periods.filter((p) => !p.isActive);
  periods.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  const result: EvolutionDataPoint[] = [];
  for (const period of periods) {
    const transactionsBeforeStart = allTransactions.filter(
      (t) => t.date < period.startDate,
    );
    const sumBeforeStart = transactionsBeforeStart.reduce(
      (sum, t) => sum + t.amount,
      BigInt(0),
    );
    const startBalance = account.initialBalance + sumBeforeStart;
    const startReconciled =
      account.initialBalance +
      transactionsBeforeStart
        .filter((t) => t.reconciled)
        .reduce((sum, t) => sum + t.amount, BigInt(0));
    const periodTransactions = periodWindow.filterPeriodWindow(
      allTransactions,
      periodWindow.toWindowPeriod(period, categories),
    );
    const realByCategory = new Map<string, bigint>();
    for (const t of periodTransactions) {
      if (t.categoryId) {
        const current = realByCategory.get(t.categoryId) || BigInt(0);
        realByCategory.set(t.categoryId, current + t.amount);
      }
    }
    let realIncome = BigInt(0);
    let realExpenses = BigInt(0);
    const categoriesJson: Record<string, string> = {};
    for (const cat of categories) {
      const catReal = realByCategory.get(cat.id) || BigInt(0);
      const isIncome =
        cat.type === CategoryType.INCOME || cat.type === CategoryType.TRANSFER;
      if (isIncome) realIncome += catReal;
      else realExpenses += catReal;
      categoriesJson[cat.id] = catReal.toString();
    }
    const reconciledInPeriod = periodTransactions
      .filter((t) => t.reconciled)
      .reduce((sum, t) => sum + t.amount, BigInt(0));
    const allInPeriod = periodTransactions.reduce(
      (sum, t) => sum + t.amount,
      BigInt(0),
    );
    result.push({
      periodId: period.id,
      startDate: period.startDate.toISOString(),
      endDate: period.endDate ? period.endDate.toISOString() : '',
      isActive: period.isActive,
      realIncome: realIncome.toString(),
      realExpenses: realExpenses.toString(),
      forecastBalance: (startBalance + allInPeriod).toString(),
      realBankBalance: (startReconciled + reconciledInPeriod).toString(),
      categories: categoriesJson,
    });
  }
  return result;
}

describe('GetEvolutionUseCase : nouveau calcul = ancien calcul (perf-evolution)', () => {
  const account = new Account({
    id: 'acc-1',
    name: 'Courant',
    ownerId: 'u-1',
    initialBalance: BigInt(100000),
  });
  const cats = (withTrigger = true) => [
    new Category({
      id: 'salaire',
      name: 'salaire',
      color: '#000000',
      type: CategoryType.INCOME,
      isPeriodTrigger: withTrigger,
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
    category('virement', CategoryType.TRANSFER),
    category('courses', CategoryType.EXPENSE),
    category('loisirs', CategoryType.EXPENSE),
  ];
  const day = (d: string) => new Date(d);
  const mk = (
    date: string,
    amount: number,
    categoryId: string | null,
    o: { reconciled?: boolean; pending?: boolean; recurring?: boolean } = {},
  ) =>
    Transaction.create({
      accountId: 'acc-1',
      categoryId,
      date: day(date),
      description: 'LIBELLE-SECRET',
      amount: BigInt(amount),
      reconciled: o.reconciled ?? false,
      pending: o.pending ?? false,
      metadata: o.recurring ? { recurringId: 'rec-1' } : {},
    });
  const per = (
    id: string,
    start: string,
    end: string | null,
    isActive = false,
  ) =>
    Period.create({
      id,
      accountId: 'acc-1',
      startDate: day(start),
      endDate: end ? day(end) : null,
      isActive,
    });

  const build = (
    periodsList: Period[],
    list: Transaction[],
    categoriesList: Category[],
  ) => {
    const periodsRepo = {
      findAllByAccount: jest.fn().mockResolvedValue([...periodsList]),
    };
    const txRepo = {
      findAllByAccountUnpaginated: jest.fn().mockResolvedValue(list),
    };
    return {
      txRepo,
      useCase: new GetEvolutionUseCase(
        {
          findById: jest.fn().mockResolvedValue(account),
        } as unknown as AccountRepository,
        periodsRepo as unknown as PeriodRepository,
        txRepo as unknown as TransactionRepository,
        {
          findAllByAccount: jest.fn().mockResolvedValue(categoriesList),
        } as unknown as CategoryRepository,
      ),
    };
  };

  const expectSame = async (
    periodsList: Period[],
    list: Transaction[],
    categoriesList: Category[] = cats(),
  ) => {
    for (const onlyClosed of [false, true]) {
      const { useCase } = build(periodsList, list, categoriesList);
      const actual = await useCase.execute('acc-1', onlyClosed);
      const expected = referenceEvolution(
        account,
        periodsList,
        list,
        categoriesList,
        onlyClosed,
      );
      expect(actual).toEqual(expected);
      expect(Object.keys(actual[0] ?? {})).toEqual(
        Object.keys(expected[0] ?? {}),
      );
    }
  };

  // Périodes données dans le désordre ; fin = veille du début suivant, puis
  // fin = jour du début suivant (tolérés par le code TS), un trou, une active.
  const variedPeriods = () => [
    per('p4', '2026-04-01', '2026-04-30', true),
    per('p2', '2026-02-01', '2026-02-28'),
    per('p1', '2026-01-01', '2026-01-31'),
    per('p3', '2026-03-10', '2026-03-31'),
  ];

  const variedTransactions = () => [
    mk('2025-12-15', -7000, 'courses', { reconciled: true }), // avant la 1re
    mk('2025-12-31', 5000, null),
    mk('2026-01-01', 300000, 'salaire', { reconciled: true }), // début p1
    mk('2026-01-31', -2500, 'loisirs'), // fin p1
    mk('2026-01-31', -1500, 'courses', { pending: true }), // même jour
    mk('2026-02-01', -9000, 'courses'), // début p2
    mk('2026-02-14', 1200, 'virement', { reconciled: true }),
    mk('2026-02-28', -300, 'courses', { reconciled: true }), // fin p2
    mk('2026-03-05', -4000, 'courses'), // dans le trou p2/p3
    mk('2026-03-10', -100, null, { reconciled: true }), // début p3
    mk('2026-03-31', -8000, 'loisirs', { reconciled: true }), // fin p3
    mk('2026-04-01', 310000, 'salaire', { reconciled: true }), // début p4
    mk('2026-04-20', -6000, null),
    mk('2026-04-30', -50, 'courses'), // fin de l'active
    mk('2026-05-02', -12000, 'courses', { pending: true }), // après la fin, comptée
    mk('2026-05-03', 4000, 'loisirs', { reconciled: true }),
    mk('2026-05-04', 320000, 'salaire', { pending: true, recurring: true }), // prochaine paie
    mk('2026-05-05', 1000, 'salaire', { pending: true }), // pas récurrente : comptée
    mk('2026-06-01', 320000, 'salaire', { recurring: true }), // non pending : comptée
  ];

  it('CA1 : jeu varié (fermées, active, pending, pointées, sans catégorie, prochaine paie, avant/après)', async () => {
    await expectSame(variedPeriods(), variedTransactions());
  });

  it('CA2 : transactions après la fin de l’active comptées dans l’active, prochaine paie exclue, absentes des départs antérieurs', async () => {
    const { useCase } = build(variedPeriods(), variedTransactions(), cats());
    const points = await useCase.execute('acc-1');
    const active = points[points.length - 1];

    // départ 100000 + tout avant le 2026-04-01 ; fenêtre : sans la prochaine paie du 05-04
    expect(active.categories.loisirs).toBe(String(4000));
    expect(active.categories.salaire).toBe(String(310000 + 1000 + 320000));
    // départ des fermées inchangé par ce qui est après
    expect(points[0].forecastBalance).toBe(
      referenceEvolution(
        account,
        variedPeriods(),
        variedTransactions(),
        cats(),
      )[0].forecastBalance,
    );
  });

  it('CA3 : bornes incluses, fin = veille ou jour du début suivant', async () => {
    const periodsList = [
      per('a', '2026-01-01', '2026-01-31'),
      per('b', '2026-02-01', '2026-02-28'),
      per('c', '2026-02-28', '2026-03-31'), // fin de b = début de c (tolérée par le TS)
      per('d', '2026-04-01', '2026-04-30', true),
    ];
    const list = [
      mk('2026-01-01', 100, 'courses'),
      mk('2026-01-31', 200, 'courses'),
      mk('2026-02-01', 400, 'courses'),
      mk('2026-02-28', 800, 'courses', { reconciled: true }),
      mk('2026-03-31', 1600, 'loisirs'),
      mk('2026-04-01', 3200, 'loisirs', { reconciled: true }),
      mk('2026-04-30', 6400, 'loisirs'),
    ];
    await expectSame(periodsList, list);
  });

  it('deux transactions le même jour, dont une à la date de début : toutes comptées', async () => {
    const periodsList = [per('a', '2026-01-01', '2026-01-31', true)];
    const list = [
      mk('2026-01-01', 100, 'courses', { reconciled: true }),
      mk('2026-01-01', 250, 'courses'),
      mk('2026-01-15', 1, 'courses'),
      mk('2026-01-15', 2, 'courses', { reconciled: true }),
    ];
    const { useCase } = build(periodsList, list, cats());
    const [point] = await useCase.execute('acc-1');
    expect(point.forecastBalance).toBe(String(100000 + 100 + 250 + 1 + 2));
    expect(point.realBankBalance).toBe(String(100000 + 100 + 2));
    await expectSame(periodsList, list);
  });

  it('CA4 : onlyClosed ne renvoie que les fermées, mêmes valeurs qu’avec l’active', async () => {
    const { useCase } = build(variedPeriods(), variedTransactions(), cats());
    const all = await useCase.execute('acc-1');
    const closed = await useCase.execute('acc-1', true);
    expect(closed.map((p) => p.periodId)).toEqual(['p1', 'p2', 'p3']);
    expect(closed).toEqual(all.filter((p) => !p.isActive));
  });

  it('CA5 : sans période, sans transaction, sans catégorie', async () => {
    await expectSame([], variedTransactions());
    await expectSame(variedPeriods(), []);
    await expectSame(variedPeriods(), variedTransactions(), []);
    await expectSame([], [], []);
    const { useCase } = build(variedPeriods(), [], []);
    const [first] = await useCase.execute('acc-1');
    expect(first).toMatchObject({
      forecastBalance: '100000',
      realBankBalance: '100000',
      categories: {},
    });
  });

  it('cas limites : fermée d’un seul jour, fermée sans fin, sans catégorie déclencheuse', async () => {
    await expectSame(
      [
        per('un-jour', '2026-02-10', '2026-02-10'),
        per('ouverte', '2026-03-01', null),
      ],
      variedTransactions(),
    );
    await expectSame(variedPeriods(), variedTransactions(), cats(false));
  });

  it('transactions en désordre : même résultat, liste du dépôt non mutée', async () => {
    const list = variedTransactions().reverse();
    const before = list.map((t) => t.id);
    await expectSame(variedPeriods(), list);
    expect(list.map((t) => t.id)).toEqual(before);
  });

  it('jeu pseudo-aléatoire (24 périodes, 3000 transactions, bornes et prochaines paies)', async () => {
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const dayStr = (off: number) =>
      new Date(Date.UTC(2024, 0, 1 + off)).toISOString().slice(0, 10);
    const periodsList: Period[] = [];
    let cursor = 60;
    for (let i = 0; i < 24; i++) {
      const len = 20 + rnd(12);
      const last = i === 23;
      const gap = rnd(3); // 0 = fin la veille du suivant
      periodsList.push(
        per(`p${i}`, dayStr(cursor), dayStr(cursor + len - 1), last),
      );
      cursor += len + gap;
    }
    const ids = ['salaire', 'virement', 'courses', 'loisirs', null];
    const list: Transaction[] = [];
    for (let i = 0; i < 3000; i++) {
      const categoryId = ids[rnd(ids.length)];
      const reconciled = rnd(2) === 0;
      list.push(
        mk(dayStr(rnd(cursor + 90)), rnd(200000) - 100000, categoryId, {
          reconciled,
          pending: !reconciled && rnd(3) === 0,
          recurring: categoryId === 'salaire' && rnd(2) === 0,
        }),
      );
    }
    await expectSame(periodsList, list);
  });

  it('CA6 : 120 périodes, 20 000 transactions, le nombre d’évaluations de la règle ne dépend pas du nombre de périodes', async () => {
    const periodsList: Period[] = [];
    for (let i = 0; i < 120; i++) {
      const start = new Date(Date.UTC(2016, 0, 1 + i * 30));
      const end = new Date(Date.UTC(2016, 0, 1 + i * 30 + 29));
      periodsList.push(
        Period.create({
          id: `p${i}`,
          accountId: 'acc-1',
          startDate: start,
          endDate: end,
          isActive: i === 119,
        }),
      );
    }
    const list: Transaction[] = [];
    for (let i = 0; i < 20000; i++) {
      list.push(
        Transaction.create({
          accountId: 'acc-1',
          categoryId: i % 3 === 0 ? 'courses' : i % 3 === 1 ? 'salaire' : null,
          date: new Date(Date.UTC(2016, 0, 1 + ((i * 7) % 3700))),
          description: 'tx',
          amount: BigInt((i % 500) - 250),
          reconciled: i % 2 === 0,
          pending: false,
        }),
      );
    }
    const { useCase } = build(periodsList, list, cats());

    const isIn = periodWindow.isInPeriodWindow as jest.Mock<boolean, unknown[]>;
    const filter = periodWindow.filterPeriodWindow as jest.Mock<
      unknown[],
      [unknown[]]
    >;
    isIn.mockClear();
    filter.mockClear();
    const started = Date.now();
    const actual = await useCase.execute('acc-1');
    const elapsed = Date.now() - started;

    const evaluations =
      isIn.mock.calls.length +
      filter.mock.calls.reduce((sum, c) => sum + c[0].length, 0);
    expect(evaluations).toBeLessThanOrEqual(2 * list.length);
    expect(elapsed).toBeLessThan(3000);
    expect(actual).toEqual(
      referenceEvolution(account, periodsList, list, cats()),
    );
  }, 60000);

  describe('CA7 : journal evolution_built', () => {
    let logSpy: jest.SpyInstance<
      void,
      [message: unknown, ...optionalParams: unknown[]]
    >;
    beforeEach(() => {
      logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    });
    afterEach(() => logSpy.mockRestore());

    it('écrit accountId, durationMs, periods et transactions, sans libellé ni montant', async () => {
      const list = [
        ...variedTransactions(),
        mk('2026-01-10', 123456789, 'courses'),
      ];
      const { useCase } = build(variedPeriods(), list, cats());
      await useCase.execute('acc-1');

      const entries = logSpy.mock.calls
        .map((c) => c[0] as Record<string, unknown>)
        .filter((e) => e?.event === 'evolution_built');
      expect(entries).toHaveLength(1);
      expect(Object.keys(entries[0]).sort()).toEqual(
        ['accountId', 'durationMs', 'event', 'periods', 'transactions'].sort(),
      );
      expect(entries[0]).toMatchObject({
        accountId: 'acc-1',
        periods: 4,
        transactions: list.length,
      });
      expect(entries[0].durationMs as number).toBeGreaterThanOrEqual(0);
      const serialised = JSON.stringify(logSpy.mock.calls);
      expect(serialised).not.toContain('LIBELLE-SECRET');
      expect(serialised).not.toContain('123456789');
    });

    it('n’écrit rien quand le compte est inconnu', async () => {
      const { useCase } = build(variedPeriods(), [], cats());
      (
        useCase as unknown as { accountRepository: { findById: jest.Mock } }
      ).accountRepository.findById.mockResolvedValue(null);
      await expect(useCase.execute('acc-1')).rejects.toThrow(
        'Account not found',
      );
      expect(
        logSpy.mock.calls.filter(
          (c) => (c[0] as { event?: string })?.event === 'evolution_built',
        ),
      ).toHaveLength(0);
    });
  });
});
