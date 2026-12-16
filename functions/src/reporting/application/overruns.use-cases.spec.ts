import { Logger } from '@nestjs/common';
import { GetOverrunsByPeriodUseCase } from './get-overruns-by-period.use-case';
import { GetCategoryOverrunsChartUseCase } from './get-category-overruns-chart.use-case';
import { Period } from '../../periods/domain/period.entity';
import {
  Category,
  CategoryType,
} from '../../categories/domain/category.entity';
import { BudgetInstance } from '../../budgets/domain/budget-instance.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';
import { toDateOnly } from '../../shared/domain/date-only';
import { computeOverrunsForPeriod } from '../domain/category-overrun';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';

const category = (id: string, type: CategoryType) =>
  new Category({
    id,
    name: `Nom ${id}`,
    color: '#000000',
    type,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

const period = (id: string, start: string, end: string, isActive = false) =>
  Period.create({
    id,
    accountId: 'acc-1',
    startDate: new Date(start),
    endDate: new Date(end),
    isActive,
  });

const tx = (
  amount: number,
  categoryId: string | null,
  date: string,
  periodId?: string,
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

const budget = (periodId: string, categoryId: string, amount: number) =>
  BudgetInstance.create({
    periodId,
    categoryId,
    amountAllocated: BigInt(amount),
  });

describe('Overruns use cases', () => {
  let p1: Period;
  let p2: Period;
  let p3: Period;
  let active: Period;
  let foreign: Period;

  let periods: { findById: jest.Mock; findAllByAccount: jest.Mock };
  let transactions: { findAllByAccountUnpaginated: jest.Mock };
  let budgets: { findAllByPeriod: jest.Mock; findAllByPeriods: jest.Mock };
  let categories: { findAllByAccount: jest.Mock };
  let allTx: Transaction[];
  let allBudgets: BudgetInstance[];
  let list: GetOverrunsByPeriodUseCase;
  let chart: GetCategoryOverrunsChartUseCase;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    p1 = period('p1', '2026-01-01', '2026-01-31');
    p2 = period('p2', '2026-02-01', '2026-02-28');
    p3 = period('p3', '2026-03-01', '2026-03-31');
    active = period('p4', '2026-04-01', '2026-04-30', true);
    foreign = Period.create({
      id: 'px',
      accountId: 'autre',
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-01-31'),
      isActive: false,
    });
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    allTx = [];
    allBudgets = [];
    // Volontairement désordonnées : le tri est du ressort du cas d'usage.
    const all = [p2, active, p1, p3, foreign];
    periods = {
      findById: jest
        .fn()
        .mockImplementation((id: string) =>
          Promise.resolve(all.find((p) => p.id === id) ?? null),
        ),
      findAllByAccount: jest
        .fn()
        .mockResolvedValue(all.filter((p) => p.accountId === 'acc-1')),
    };
    categories = {
      findAllByAccount: jest
        .fn()
        .mockResolvedValue([
          category('salaire', CategoryType.INCOME),
          category('courses', CategoryType.EXPENSE),
          category('livret', CategoryType.SAVINGS),
        ]),
    };
    // Les transactions sont filtrées par dates, comme le dépôt réel.
    transactions = {
      findAllByAccountUnpaginated: jest
        .fn()
        .mockImplementation(
          (_: string, f: { startDate: Date; endDate?: Date }) =>
            Promise.resolve(
              allTx.filter(
                (t) =>
                  toDateOnly(t.date) >= toDateOnly(f.startDate) &&
                  (!f.endDate || toDateOnly(t.date) <= toDateOnly(f.endDate)),
              ),
            ),
        ),
    };
    budgets = {
      findAllByPeriod: jest
        .fn()
        .mockImplementation((pid: string) =>
          Promise.resolve(allBudgets.filter((b) => b.periodId === pid)),
        ),
      findAllByPeriods: jest
        .fn()
        .mockImplementation((pids: string[]) =>
          Promise.resolve(allBudgets.filter((b) => pids.includes(b.periodId))),
        ),
    };
    const repos = [categories, transactions, budgets, periods] as never[];
    list = new GetOverrunsByPeriodUseCase(
      repos[0],
      repos[1],
      repos[2],
      repos[3],
    );
    chart = new GetCategoryOverrunsChartUseCase(
      repos[0],
      repos[1],
      repos[2],
      repos[3],
    );
  });

  afterEach(() => jest.restoreAllMocks());

  describe('liste par période', () => {
    it('ne renvoie que les périodes fermées, la plus récente en premier', async () => {
      const res = await list.execute('acc-1');
      expect(res.periods.map((p) => p.periodId)).toEqual(['p3', 'p2', 'p1']);
    });

    it('renvoie une liste vide sans période fermée', async () => {
      periods.findAllByAccount.mockResolvedValue([active]);
      expect((await list.execute('acc-1')).periods).toEqual([]);
    });

    it('garde une période sans dépassement avec une liste vide', async () => {
      allBudgets.push(budget('p1', 'courses', 10000));
      allTx.push(tx(-5000, 'courses', '2026-01-10'));
      const res = await list.execute('acc-1');
      expect(res.periods.find((p) => p.periodId === 'p1')?.overruns).toEqual(
        [],
      );
    });

    it('liste le dépassement avec budget, réel et excédent en chaîne', async () => {
      allBudgets.push(budget('p1', 'courses', -10000));
      allTx.push(tx(-12000, 'courses', '2026-01-10'));
      const res = await list.execute('acc-1');
      expect(res.periods[2].overruns).toEqual([
        {
          categoryId: 'courses',
          name: 'Nom courses',
          budget: '10000',
          real: '-12000',
          overrun: '2000',
        },
      ]);
    });

    it('rattache les transactions par dates, pas par period_id', async () => {
      allBudgets.push(budget('p2', 'courses', 10000));
      // period_id = p1 mais date dans p2
      allTx.push(tx(-15000, 'courses', '2026-02-10', 'p1'));
      const res = await list.execute('acc-1');
      expect(res.periods.find((p) => p.periodId === 'p2')?.overruns).toEqual([
        expect.objectContaining({ overrun: '5000' }),
      ]);
      expect(res.periods.find((p) => p.periodId === 'p1')?.overruns).toEqual(
        [],
      );
    });

    it('trace overruns_report_built sans montant ni libellé', async () => {
      allBudgets.push(budget('p1', 'courses', 10000));
      allTx.push(tx(-12000, 'courses', '2026-01-10'));
      await list.execute('acc-1');
      expect(logSpy).toHaveBeenCalledWith({
        event: 'overruns_report_built',
        accountId: 'acc-1',
        periodCount: 3,
        overrunCount: 1,
      });
    });
  });

  describe('graphique', () => {
    beforeEach(() => {
      allBudgets.push(
        budget('p1', 'courses', -10000),
        budget('p3', 'courses', 8000),
      );
      allTx.push(
        tx(-12000, 'courses', '2026-01-10'),
        tx(-99000, 'courses', '2026-02-10'),
        tx(-8000, 'courses', '2026-03-10'),
      );
    });

    it('renvoie une barre par période de P1 à P2, en ordre chronologique, budget en valeur absolue', async () => {
      const res = await chart.execute('acc-1', 'courses', 'p1', 'p3');
      expect(res.points.map((p) => p.periodId)).toEqual(['p1', 'p2', 'p3']);
      expect(res.points.map((p) => p.budget)).toEqual(['10000', '0', '8000']);
    });

    it('période sans budget : budget 0 et dépassement 0, barre présente', async () => {
      const res = await chart.execute('acc-1', 'courses', 'p1', 'p3');
      expect(res.points[1]).toMatchObject({ budget: '0', overrun: '0' });
      expect(res.points[2].overrun).toBe('0'); // égalité exacte
    });

    it('P1 = P2 : une seule barre', async () => {
      const res = await chart.execute('acc-1', 'courses', 'p2', 'p2');
      expect(res.points).toHaveLength(1);
    });

    it('une seule période fermée : une barre', async () => {
      periods.findAllByAccount.mockResolvedValue([p1, active]);
      const res = await chart.execute('acc-1', 'courses', 'p1', 'p1');
      expect(res.points).toHaveLength(1);
    });

    it('porte le réel signé de chaque période, pending exclues, 0 sans transaction', async () => {
      allTx.push(tx(-5000, 'courses', '2026-03-12', undefined, true));
      const res = await chart.execute('acc-1', 'courses', 'p1', 'p3');
      expect(res.points.map((p) => p.real)).toEqual([
        '-12000',
        '-99000',
        '-8000',
      ]);
      const livret = await chart.execute('acc-1', 'livret', 'p1', 'p3');
      expect(livret.points.map((p) => p.real)).toEqual(['0', '0', '0']);
    });

    it('même dépassement que la liste', async () => {
      const l = await list.execute('acc-1');
      const c = await chart.execute('acc-1', 'courses', 'p1', 'p3');
      for (const point of c.points) {
        const fromList = l.periods
          .find((p) => p.periodId === point.periodId)
          ?.overruns.find((o) => o.categoryId === 'courses');
        expect(point.overrun).toBe(fromList?.overrun ?? '0');
      }
    });

    it('refuse P1 après P2 sans permuter', async () => {
      await expect(
        chart.execute('acc-1', 'courses', 'p3', 'p1'),
      ).rejects.toBeInstanceOf(DomainValidationError);
    });

    it('refuse une période active', async () => {
      await expect(
        chart.execute('acc-1', 'courses', 'p1', 'p4'),
      ).rejects.toBeInstanceOf(DomainValidationError);
    });

    it("refuse une période d'un autre compte (404)", async () => {
      await expect(
        chart.execute('acc-1', 'courses', 'px', 'p3'),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        chart.execute('acc-1', 'courses', 'p1', 'px'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuse une catégorie inconnue (404) ou de revenu (400)', async () => {
      await expect(
        chart.execute('acc-1', 'inconnue', 'p1', 'p3'),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        chart.execute('acc-1', 'salaire', 'p1', 'p3'),
      ).rejects.toBeInstanceOf(DomainValidationError);
    });

    it("garde l'ordre des erreurs malgré les lectures parallèles", async () => {
      // période inconnue + catégorie inconnue : la période d'abord
      await expect(
        chart.execute('acc-1', 'inconnue', 'nope', 'p3'),
      ).rejects.toThrow('Period not found');
      // période active + catégorie inconnue : « fermées » avant « catégorie »
      await expect(
        chart.execute('acc-1', 'inconnue', 'p1', 'p4'),
      ).rejects.toThrow('Periods must be closed');
      // ordre inversé + catégorie inconnue : l'ordre des périodes avant la catégorie
      await expect(
        chart.execute('acc-1', 'inconnue', 'p3', 'p1'),
      ).rejects.toThrow('Start period must not be after end period');
    });

    it('trace overruns_chart_built sans montant ni libellé', async () => {
      await chart.execute('acc-1', 'courses', 'p1', 'p3');
      expect(logSpy).toHaveBeenCalledWith({
        event: 'overruns_chart_built',
        accountId: 'acc-1',
        categoryId: 'courses',
        startPeriodId: 'p1',
        endPeriodId: 'p3',
        periodCount: 3,
      });
    });
  });

  describe("équivalence avec l'ancien calcul (une lecture par période)", () => {
    let cats: Category[];
    let open: Period;
    let set: Period[];

    // Copie de l'ancien chargement (une lecture budgets + transactions par période).
    async function oldLoad(p: Period) {
      const [b, t] = await Promise.all([
        budgets.findAllByPeriod(p.id) as Promise<BudgetInstance[]>,
        transactions.findAllByAccountUnpaginated('acc-1', {
          startDate: p.startDate,
          endDate: p.endDate || undefined,
        }) as Promise<Transaction[]>,
      ]);
      return computeOverrunsForPeriod(
        cats,
        new Map(b.map((x) => [x.categoryId, x.amountAllocated])),
        t,
      );
    }
    const closedSet = () => set.filter((p) => !p.isActive);

    beforeEach(() => {
      cats = [
        category('salaire', CategoryType.INCOME),
        category('courses', CategoryType.EXPENSE),
        category('livret', CategoryType.SAVINGS),
        category('loisirs', CategoryType.EXPENSE), // sans budget
      ];
      open = Period.create({
        id: 'po',
        accountId: 'acc-1',
        startDate: new Date('2026-02-20'),
        endDate: null,
        isActive: false,
      });
      set = [
        period('a', '2026-01-01', '2026-01-31'),
        period('b', '2026-01-31', '2026-02-10'), // partage le 31/01 avec a
        period('c', '2026-03-01', '2026-03-31'), // trou du 11 au 28/02
        open, // fermée sans fin, avant d'autres périodes
        period('e', '2026-04-01', '2026-04-30'),
      ];
      periods.findAllByAccount.mockResolvedValue(set);
      periods.findById.mockImplementation((id: string) =>
        Promise.resolve(set.find((p) => p.id === id) ?? null),
      );
      categories.findAllByAccount.mockResolvedValue(cats);
      allBudgets.push(
        budget('a', 'courses', -10000),
        budget('a', 'livret', 5000),
        budget('b', 'courses', 7000),
        budget('c', 'courses', 3000),
        budget('po', 'courses', 2000),
        budget('e', 'livret', 1000),
      );
      allTx.push(
        tx(-12000, 'courses', '2026-01-10'),
        tx(-4000, 'courses', '2026-01-31'), // jour de borne partagé
        tx(-9000, 'courses', '2026-02-05'),
        tx(-6000, 'courses', '2026-02-15'), // dans le trou
        tx(-3500, 'courses', '2026-03-10'),
        tx(-800, 'courses', '2026-03-12', undefined, true), // pending
        tx(-2500, 'livret', '2026-04-02'),
        tx(-1500, 'loisirs', '2026-04-03'), // catégorie sans budget
        tx(-700, null, '2026-04-04'), // sans catégorie
        tx(-5000, 'courses', '2026-06-01'), // après tout : seulement la période sans fin
        tx(2000, 'courses', '2026-03-20'), // remboursement
      );
    });

    it("liste : même réponse que l'ancien calcul", async () => {
      const names = new Map(cats.map((c) => [c.id, c.name]));
      const expected: unknown[] = [];
      for (const p of closedSet().sort(
        (x, y) => y.startDate.getTime() - x.startDate.getTime(),
      )) {
        expected.push({
          periodId: p.id,
          startDate: p.startDate.toISOString(),
          endDate: (p.endDate ?? p.startDate).toISOString(),
          overruns: (await oldLoad(p))
            .filter((e) => e.overrun > 0n)
            .map((e) => ({
              categoryId: e.categoryId,
              name: names.get(e.categoryId) ?? '',
              budget: e.budget.toString(),
              real: e.real.toString(),
              overrun: e.overrun.toString(),
            })),
        });
      }
      const res = await list.execute('acc-1');
      expect(res.periods.some((p) => p.overruns.length > 0)).toBe(true);
      expect(res).toEqual({ periods: expected });
    });

    it.each(['courses', 'livret'])(
      "graphique %s : mêmes points que l'ancien calcul",
      async (cat) => {
        const expected: unknown[] = [];
        for (const p of closedSet().sort(
          (x, y) => x.startDate.getTime() - y.startDate.getTime(),
        )) {
          const e = (await oldLoad(p)).find((x) => x.categoryId === cat);
          expected.push({
            periodId: p.id,
            startDate: p.startDate.toISOString(),
            endDate: (p.endDate ?? p.startDate).toISOString(),
            budget: (e?.budget ?? 0n).toString(),
            real: (e?.real ?? 0n).toString(),
            overrun: (e?.overrun ?? 0n).toString(),
          });
        }
        const res = await chart.execute('acc-1', cat, 'a', 'e');
        expect(res).toEqual({ categoryId: cat, points: expected });
      },
    );

    it('la période sans fin garde toutes les transactions depuis son début', async () => {
      const res = await chart.execute('acc-1', 'courses', 'a', 'e');
      const po = res.points.find((p) => p.periodId === 'po');
      // 10/03 -3500, 20/03 +2000, 01/06 -5000 (le pending est exclu)
      expect(po?.real).toBe('-6500');
    });

    it('2 lectures quel que soit le nombre de périodes', async () => {
      for (const n of [1, 12, 40]) {
        const many = Array.from({ length: n }, (_, i) =>
          period(
            `m${i}`,
            `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`,
            `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-28`,
          ),
        );
        periods.findAllByAccount.mockResolvedValue(many);
        transactions.findAllByAccountUnpaginated.mockClear();
        budgets.findAllByPeriods.mockClear();
        budgets.findAllByPeriod.mockClear();
        await list.execute('acc-1');
        expect(transactions.findAllByAccountUnpaginated).toHaveBeenCalledTimes(
          1,
        );
        expect(budgets.findAllByPeriods).toHaveBeenCalledTimes(1);
        expect(budgets.findAllByPeriod).not.toHaveBeenCalled();
      }
    });

    it('graphique : 2 lectures quel que soit le nombre de périodes', async () => {
      transactions.findAllByAccountUnpaginated.mockClear();
      budgets.findAllByPeriods.mockClear();
      await chart.execute('acc-1', 'courses', 'a', 'e');
      expect(transactions.findAllByAccountUnpaginated).toHaveBeenCalledTimes(1);
      expect(budgets.findAllByPeriods).toHaveBeenCalledTimes(1);
    });

    it("la plage lue va du plus petit début au plus grand fin, sans borne haute si une période n'a pas de fin", async () => {
      await list.execute('acc-1');
      expect(
        (
          transactions.findAllByAccountUnpaginated.mock.calls[0] as unknown[]
        )[1],
      ).toEqual({ startDate: new Date('2026-01-01'), endDate: undefined });

      transactions.findAllByAccountUnpaginated.mockClear();
      periods.findAllByAccount.mockResolvedValue(
        set.filter((p) => p.id !== 'po'),
      );
      await list.execute('acc-1');
      expect(
        (
          transactions.findAllByAccountUnpaginated.mock.calls[0] as unknown[]
        )[1],
      ).toEqual({
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-04-30'),
      });
    });

    it('0 période fermée : aucune lecture', async () => {
      periods.findAllByAccount.mockResolvedValue([active]);
      await list.execute('acc-1');
      expect(transactions.findAllByAccountUnpaginated).not.toHaveBeenCalled();
      expect(budgets.findAllByPeriods).not.toHaveBeenCalled();
    });

    it('erreurs de contrôle : aucune lecture de budgets ni de transactions', async () => {
      await expect(
        chart.execute('acc-1', 'inconnue', 'a', 'e'),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        chart.execute('acc-1', 'salaire', 'a', 'e'),
      ).rejects.toBeInstanceOf(DomainValidationError);
      await expect(
        chart.execute('acc-1', 'courses', 'e', 'a'),
      ).rejects.toBeInstanceOf(DomainValidationError);
      expect(transactions.findAllByAccountUnpaginated).not.toHaveBeenCalled();
      expect(budgets.findAllByPeriods).not.toHaveBeenCalled();
    });
  });
});
