import {
  buildPeriodProjection,
  PeriodProjectionInput,
  ProjectionTransaction,
} from './period-projection';

const d = (s: string) => new Date(s);
const t = (
  date: string,
  amount: number,
  categoryId: string | null,
  extra: Partial<ProjectionTransaction> = {},
): ProjectionTransaction => ({
  date: d(date),
  amount: BigInt(amount),
  categoryId,
  pending: false,
  ...extra,
});
const rec = (id: string) => ({ metadata: { recurringId: id } });
const recurring = (
  id: string,
  categoryId: string | null,
  amount: number,
  dayOfMonth: number,
) => ({
  id,
  categoryId,
  description: `rec ${id}`,
  amount: BigInt(amount),
  dayOfMonth,
});

// Jeu de la conception : S = 2026-11-01, E = 2026-11-30, aujourd'hui = 2026-11-05 (n = 4).
const open = () => [t('2026-11-03', -2000, 'A'), t('2026-11-05', -3000, 'B')];
const prevTx = (): ProjectionTransaction[] => [
  t('2026-10-01', 200000, 'Rev'),
  t('2026-10-03', -5000, 'A'),
  t('2026-10-05', -1000, 'A'),
  t('2026-10-07', -4000, 'B'),
  t('2026-10-11', -7000, 'A'),
  t('2026-10-21', -2500, 'B', { pending: true, ...rec('R1') }),
  t('2026-10-31', -1500, 'A'),
];
const base = (
  over: Partial<PeriodProjectionInput> & {
    open?: ProjectionTransaction[];
    prev?: ProjectionTransaction[];
    prevEnd?: string;
    prevStart?: string;
  } = {},
): PeriodProjectionInput => ({
  start: d(over.start ? over.start.toISOString() : '2026-11-01'),
  end: over.end ?? d('2026-11-30'),
  today: over.today ?? d('2026-11-05'),
  startNonPending: BigInt(100000),
  transactions: over.open ?? open(),
  recurringCategoryIds: over.recurringCategoryIds ?? new Set<string>(),
  recurrings: over.recurrings ?? [],
  previous: {
    start: d(over.prevStart ?? '2026-10-01'),
    end: d(over.prevEnd ?? '2026-10-31'),
    startNonPending: BigInt(80000),
    transactions: over.prev ?? prevTx(),
  },
});
const proj = (p: ReturnType<typeof buildPeriodProjection>, day: number) =>
  p.points[day].projected?.toString() ?? null;
const cat = (p: ReturnType<typeof buildPeriodProjection>) =>
  p.byCategory.map((c) => [c.categoryId, Number(c.amount)]);

describe('buildPeriodProjection', () => {
  it('1 base : rejeu après J+n, pending de la précédente comptée, borne lastDay', () => {
    const p = buildPeriodProjection(base());
    expect(p.todayDay).toBe(4);
    expect(p.lastDay).toBe(29);
    expect(p.upcomingToday).toBe(BigInt(95000));
    expect([0, 1, 2, 3, 4].map((j) => p.points[j].actual?.toString())).toEqual([
      '100000',
      '100000',
      '98000',
      '98000',
      '95000',
    ]);
    expect(p.points[5].actual).toBeNull();
    expect([4, 5, 6, 10, 20, 29].map((j) => proj(p, j))).toEqual([
      '95000',
      '95000',
      '91000',
      '84000',
      '81500',
      '81500',
    ]);
    expect(proj(p, 3)).toBeNull();
    expect(p.finalBalance).toBe(BigInt(81500));
    expect(cat(p)).toEqual([
      ['A', -7000],
      ['B', -6500],
    ]);
    // courbe précédente : vrais soldes, pending exclue
    expect(
      [0, 2, 4, 6, 10, 20, 30].map((j) => p.points[j].previous?.toString()),
    ).toEqual([
      '280000',
      '275000',
      '274000',
      '270000',
      '263000',
      '263000',
      '261500',
    ]);
    expect(p.points).toHaveLength(31);
    expect(p.points[30].projected).toBeNull();
    expect(p.points[5].date).toBe('2026-11-06');
  });

  it('2 pending non récurrente comptée à sa date', () => {
    const p = buildPeriodProjection(
      base({
        open: [...open(), t('2026-11-12', -9000, 'A', { pending: true })],
      }),
    );
    expect(proj(p, 10)).toBe('84000');
    expect(proj(p, 11)).toBe('75000');
    expect(p.finalBalance).toBe(BigInt(72500));
  });

  it('3 pending récurrente déjà dans la précédente : exclue', () => {
    const p = buildPeriodProjection(
      base({
        open: [
          ...open(),
          t('2026-11-21', -2500, 'B', { pending: true, ...rec('R1') }),
        ],
      }),
    );
    expect(p.finalBalance).toBe(BigInt(81500));
  });

  it('4 pending récurrente absente de la précédente : comptée', () => {
    const p = buildPeriodProjection(
      base({
        open: [
          ...open(),
          t('2026-11-25', -1200, 'C', { pending: true, ...rec('R2') }),
        ],
      }),
    );
    expect(p.finalBalance).toBe(BigInt(80300));
  });

  it('5 pending ancienne placée à n+1', () => {
    const p = buildPeriodProjection(
      base({
        open: [...open(), t('2026-11-02', -800, 'A', { pending: true })],
      }),
    );
    expect(proj(p, 4)).toBe('95000');
    expect(proj(p, 5)).toBe('94200');
    expect(p.finalBalance).toBe(BigInt(80700));
  });

  const short = () => prevTx().filter((x) => x.date <= d('2026-10-20'));

  it('6 précédente plus courte : lastDay = durée', () => {
    const p = buildPeriodProjection(
      base({ prev: short(), prevEnd: '2026-10-20' }),
    );
    expect(p.lastDay).toBe(19);
    expect(proj(p, 6)).toBe('91000');
    expect(proj(p, 10)).toBe('84000');
    expect(proj(p, 19)).toBe('84000');
    expect(p.finalBalance).toBe(BigInt(84000));
    expect(p.points).toHaveLength(20);
    expect(p.points[19].previous).not.toBeNull();
  });

  it('7 retenue au-delà de l’horizon ramenée à lastDay', () => {
    const p = buildPeriodProjection(
      base({
        prev: short(),
        prevEnd: '2026-10-20',
        open: [...open(), t('2026-11-25', -1200, 'C', { pending: true })],
      }),
    );
    expect(proj(p, 18)).toBe('84000');
    expect(proj(p, 19)).toBe('82800');
    expect(p.finalBalance).toBe(BigInt(82800));
  });

  it('8 aujourd’hui au-delà de la durée : réel seul', () => {
    const p = buildPeriodProjection(
      base({ prev: short(), prevEnd: '2026-10-20', today: d('2026-11-22') }),
    );
    expect(p.todayDay).toBe(21);
    expect(p.points.every((x) => x.projected === null)).toBe(true);
    expect(p.upcomingToday).toBe(BigInt(95000));
    expect(p.finalBalance).toBe(BigInt(95000));
    expect(p.byCategory).toEqual([]);
  });

  it('9 période ouverte plus courte', () => {
    const p = buildPeriodProjection(base({ end: d('2026-11-20') }));
    expect(p.lastDay).toBe(19);
    expect(p.finalBalance).toBe(BigInt(84000));
  });

  it('10 récurrente arrêtée rejouée', () => {
    const p = buildPeriodProjection(
      base({
        prev: [...prevTx(), t('2026-10-16', -999, 'C', rec('R3'))],
      }),
    );
    expect(p.finalBalance).toBe(BigInt(80501));
    expect(cat(p)).toContainEqual(['C', -999]);
  });

  it('11 sans catégorie et revenus rejoués', () => {
    const p = buildPeriodProjection(
      base({ prev: [...prevTx(), t('2026-10-09', 1500, null)] }),
    );
    expect(p.finalBalance).toBe(BigInt(83000));
    expect(cat(p)).toContainEqual([null, 1500]);
  });

  it('12 rien à rejouer : projeté plat', () => {
    const p = buildPeriodProjection(
      base({ prev: prevTx().filter((x) => x.date <= d('2026-10-05')) }),
    );
    expect(p.finalBalance).toBe(BigInt(95000));
    expect(proj(p, 29)).toBe('95000');
    expect(p.byCategory).toEqual([]);
  });

  it('13 non pending future comptée à sa date, absente du réel', () => {
    const p = buildPeriodProjection(
      base({ open: [...open(), t('2026-11-10', -500, 'A')] }),
    );
    expect(p.upcomingToday).toBe(BigInt(95000));
    expect(proj(p, 8)).toBe('91000');
    expect(proj(p, 9)).toBe('90500');
    expect(p.finalBalance).toBe(BigInt(81000));
  });

  it('14 rejeu borné à la fin de la précédente', () => {
    const p = buildPeriodProjection(
      base({
        prevStart: '2026-10-20',
        prevEnd: '2026-11-03',
        prev: [t('2026-10-25', -1000, 'A'), t('2026-11-04', -777, 'B')],
      }),
    );
    expect(p.lastDay).toBe(14);
    expect(p.finalBalance).toBe(BigInt(94000));
  });

  it('15 période commençant après aujourd’hui : n = 0', () => {
    const p = buildPeriodProjection(
      base({
        start: d('2026-11-10'),
        end: d('2026-12-09'),
        today: d('2026-11-05'),
        open: [],
      }),
    );
    expect(p.todayDay).toBe(0);
    expect(p.upcomingToday).toBe(BigInt(100000));
  });

  describe('catégorie à récurrente avec saisie dans la période ouverte', () => {
    it('16 saisie manuelle pending : pas de rejeu de la catégorie', () => {
      const p = buildPeriodProjection(
        base({
          recurringCategoryIds: new Set(['A']),
          open: [...open(), t('2026-11-12', -9000, 'A', { pending: true })],
        }),
      );
      // A rejouée (-7000) retirée ; B rejouée (-4000, -2500) conservée
      expect(p.finalBalance).toBe(BigInt(79500));
      expect(cat(p)).toEqual([
        ['A', -9000],
        ['B', -6500],
      ]);
    });

    it('17 sans saisie : rejeu inchangé', () => {
      const p = buildPeriodProjection(
        base({ recurringCategoryIds: new Set(['A', 'B']) }),
      );
      expect(p.finalBalance).toBe(BigInt(81500));
    });

    it('18 pending récurrente + saisie manuelle : les deux comptées, pas de rejeu', () => {
      const p = buildPeriodProjection(
        base({
          recurringCategoryIds: new Set(['B']),
          open: [
            ...open(),
            t('2026-11-21', -2500, 'B', { pending: true, ...rec('R1') }),
            t('2026-11-22', -800, 'B', { pending: true }),
          ],
        }),
      );
      // A rejouée -7000 ; B : -2500 - 800, rien rejoué
      expect(p.finalBalance).toBe(BigInt(84700));
    });

    it('19 pending récurrente seule dans la catégorie : retenue, sans rejeu (R1 compté une fois)', () => {
      const p = buildPeriodProjection(
        base({
          recurringCategoryIds: new Set(['B']),
          open: [
            ...open(),
            t('2026-11-21', -2500, 'B', { pending: true, ...rec('R1') }),
          ],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(85500));
    });

    it('20 catégorie sans récurrente : inchangé (rejeu + saisie)', () => {
      const p = buildPeriodProjection(
        base({
          recurringCategoryIds: new Set(['Z']),
          open: [...open(), t('2026-11-12', -9000, 'A', { pending: true })],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(72500));
    });
  });
  describe('récurrentes actives du compte non réglées dans la période ouverte', () => {
    const R1 = recurring('R1', 'B', -2500, 21);
    const R2 = recurring('R2', 'C', -1500, 20);

    it('21 nouvelle récurrente jamais saisie : comptée à sa date', () => {
      const p = buildPeriodProjection(
        base({ recurrings: [R2], recurringCategoryIds: new Set(['C']) }),
      );
      expect(p.finalBalance).toBe(BigInt(80000));
      expect(proj(p, 18)).toBe('84000');
      expect(proj(p, 19)).toBe('82500');
      expect(cat(p)).toContainEqual(['C', -1500]);
    });

    it('22 même récurrente avec pending liée : comptée une seule fois', () => {
      const p = buildPeriodProjection(
        base({
          recurrings: [R2],
          recurringCategoryIds: new Set(['C']),
          open: [
            ...open(),
            t('2026-11-20', -1500, 'C', {
              pending: true,
              metadata: { recurringId: 'R2', dueDate: '2026-11-20' },
            }),
          ],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(80000));
    });

    it('23 saisie manuelle équivalente (même catégorie, même signe, <= 7 j) : pas de doublon', () => {
      const p = buildPeriodProjection(
        base({
          recurrings: [R2],
          recurringCategoryIds: new Set(['C']),
          open: [...open(), t('2026-11-26', -1700, 'C', { pending: true })],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(79800));
    });

    it('24 présente dans la précédente, catégorie rejouée : pas comptée en plus', () => {
      const p = buildPeriodProjection(
        base({ recurrings: [R1], recurringCategoryIds: new Set(['B']) }),
      );
      expect(p.finalBalance).toBe(BigInt(81500));
    });

    it('25 présente dans la précédente, catégorie noReplay, non saisie : comptée', () => {
      const p = buildPeriodProjection(
        base({
          recurrings: [R1],
          recurringCategoryIds: new Set(['B']),
          open: [...open(), t('2026-11-29', -800, 'B', { pending: true })],
        }),
      );
      // A rejouée -7000 ; B : R1 -2500 à sa date + saisie -800, pas de rejeu de B
      expect(p.finalBalance).toBe(BigInt(84700));
    });

    it('27 présente dans la précédente sans recurringId (import bancaire) : pas comptée en double', () => {
      const p = buildPeriodProjection(
        base({
          recurrings: [R1],
          recurringCategoryIds: new Set(['B']),
          prev: [
            ...prevTx().filter((x) => !x.pending),
            t('2026-10-21', -2500, 'B'),
          ],
        }),
      );
      // rejeu de B : -4000 (10-07) et -2500 (10-21) ; R1 déjà réglée dans la précédente
      expect(cat(p).find((c) => c[0] === 'B')).toEqual(['B', -6500]);
    });

    it('28 pending récurrente, précédente réglée sans recurringId : comptée une seule fois', () => {
      const p = buildPeriodProjection(
        base({
          recurrings: [R1],
          open: [
            ...open(),
            t('2026-11-21', -2500, 'B', { pending: true, ...rec('R1') }),
          ],
          prev: [
            ...prevTx().filter((x) => !x.pending),
            t('2026-10-21', -2500, 'B'),
          ],
        }),
      );
      // rejeu de B : -4000 et -2500 ; la pending R1 déjà réglée dans la précédente est exclue
      expect(cat(p).find((c) => c[0] === 'B')).toEqual(['B', -6500]);
    });

    it('29 période future : récurrente datée du premier jour comptée (décalée à n+1)', () => {
      const p = buildPeriodProjection(
        base({
          start: d('2026-11-10'),
          end: d('2026-12-09'),
          today: d('2026-11-05'),
          open: [],
          prev: [],
          recurrings: [recurring('R6', 'C', -1500, 10)],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(98500));
      expect(proj(p, 1)).toBe('98500');
    });

    it('30 période future : occurrence avant le début (marge d’équivalence) non comptée', () => {
      const p = buildPeriodProjection(
        base({
          start: d('2026-11-10'),
          end: d('2026-12-05'),
          today: d('2026-11-05'),
          open: [],
          prev: [],
          recurrings: [recurring('R7', 'C', -1500, 8)],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(100000));
    });

    it('26 occurrence aujourd’hui ou après lastDay : non comptée', () => {
      const p = buildPeriodProjection(
        base({
          end: d('2026-11-20'),
          recurrings: [
            recurring('R4', 'C', -100, 5),
            recurring('R5', 'C', -200, 25),
          ],
        }),
      );
      expect(p.finalBalance).toBe(BigInt(84000));
    });
  });
});
