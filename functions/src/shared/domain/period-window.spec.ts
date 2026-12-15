import {
  filterPeriodWindow,
  isInPeriodWindow,
  isNextPaie,
  periodLoadEndDate,
  toWindowPeriod,
  WindowPeriod,
  WindowTransaction,
} from './period-window';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('isInPeriodWindow : table de cas de la conception', () => {
  const T = 'paie';
  const P = (
    o: Partial<WindowPeriod> & { closed?: boolean } = {},
  ): WindowPeriod => ({
    startDate: d('2026-11-01'),
    endDate: d('2026-11-30'),
    isActive: !o.closed,
    triggerCategoryId: T,
    ...o,
  });
  const W = (
    date: string,
    o: Partial<WindowTransaction> = {},
  ): WindowTransaction => ({
    date: d(date),
    pending: false,
    categoryId: 'courses',
    metadata: {},
    ...o,
  });
  const paie = (date: string, o: Partial<WindowTransaction> = {}) =>
    W(date, {
      pending: true,
      categoryId: T,
      metadata: { recurringId: 'rec-1' },
      ...o,
    });

  it.each<[string, () => WindowTransaction, () => WindowPeriod, boolean]>([
    [
      'fermée, date = début',
      () => W('2026-11-01'),
      () => P({ closed: true }),
      true,
    ],
    [
      'fermée, date = fin',
      () => W('2026-11-30'),
      () => P({ closed: true }),
      true,
    ],
    [
      'fermée, veille du début',
      () => W('2026-10-31'),
      () => P({ closed: true }),
      false,
    ],
    [
      'fermée, lendemain de la fin',
      () => W('2026-12-01'),
      () => P({ closed: true }),
      false,
    ],
    [
      'fermée, revenu pointé après la fin',
      () => W('2026-12-05', { categoryId: 'revenus' }),
      () => P({ closed: true }),
      false,
    ],
    ['active, dépense après la fin', () => W('2026-12-05'), () => P(), true],
    [
      'active, revenu non pointé après la fin (sans catégorie déclencheuse)',
      () => W('2026-12-05', { categoryId: 'revenus' }),
      () => P(),
      true,
    ],
    [
      'active, revenu pointé après la fin',
      () => W('2026-12-05', { categoryId: 'revenus' }),
      () => P(),
      true,
    ],
    [
      'active, paie pending + recurringId à fin + 1',
      () => paie('2026-12-01'),
      () => P(),
      false,
    ],
    ['active, même paie à la fin', () => paie('2026-11-30'), () => P(), true],
    [
      'active, paie pending dans la période',
      () => paie('2026-11-15'),
      () => P(),
      true,
    ],
    [
      'active, paie pointée après la fin',
      () => paie('2026-12-05', { pending: false }),
      () => P(),
      true,
    ],
    [
      'active, paie pending sans recurringId après la fin',
      () => paie('2026-12-05', { metadata: {} }),
      () => P(),
      true,
    ],
    [
      'active, paie pending avec recurringId vide',
      () => paie('2026-12-05', { metadata: { recurringId: '' } }),
      () => P(),
      true,
    ],
    [
      'active, pending + recurringId d’une autre catégorie après la fin',
      () => paie('2026-12-05', { categoryId: 'loyer' }),
      () => P(),
      true,
    ],
    [
      'active sans fin, paie pending + recurringId à J+60',
      () => paie('2027-01-29'),
      () => P({ endDate: null }),
      true,
    ],
    [
      'active sans catégorie déclencheuse, paie pending après la fin',
      () => paie('2026-12-05'),
      () => P({ triggerCategoryId: null }),
      true,
    ],
    ['active, date < début', () => W('2026-10-31'), () => P(), false],
    [
      'fermée sans fin : tout ce qui suit le début compte (comportement gardé, documenté)',
      () => W('2027-01-10'),
      () => P({ closed: true, endDate: null }),
      true,
    ],
  ])('%s', (_l, t, period, expected) => {
    expect(isInPeriodWindow(t(), period())).toBe(expected);
  });

  it('isNextPaie : pas de condition sur le montant ni sur le pointage, période fermée jamais', () => {
    expect(isNextPaie(paie('2026-12-01'), P())).toBe(true);
    expect(isNextPaie(paie('2026-12-01'), P({ closed: true }))).toBe(false);
    expect(isNextPaie(paie('2026-12-01', { pending: false }), P())).toBe(false);
  });

  it('filterPeriodWindow sur 3 périodes consécutives fermées : chaque transaction dans une seule', () => {
    const periods: WindowPeriod[] = [
      P({ closed: true, startDate: d('2026-09-01'), endDate: d('2026-09-30') }),
      P({ closed: true, startDate: d('2026-10-01'), endDate: d('2026-10-31') }),
      P({ closed: true, startDate: d('2026-11-01'), endDate: d('2026-11-30') }),
    ];
    const txs = [
      '2026-09-01',
      '2026-09-30',
      '2026-10-01',
      '2026-10-31',
      '2026-11-01',
      '2026-11-30',
    ].map((x) => W(x));
    const counts = txs.map(
      (t) => periods.filter((p) => filterPeriodWindow([t], p).length).length,
    );
    expect(counts).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('periodLoadEndDate : active sans borne haute, fermée avec sa fin, fermée sans fin sans borne', () => {
    expect(periodLoadEndDate(P())).toBeUndefined();
    expect(periodLoadEndDate(P({ closed: true }))).toEqual(d('2026-11-30'));
    expect(
      periodLoadEndDate(P({ closed: true, endDate: null })),
    ).toBeUndefined();
  });

  it('toWindowPeriod prend la catégorie déclencheuse du compte', () => {
    const cats = [
      { id: 'courses', isPeriodTrigger: false },
      { id: 'paie', isPeriodTrigger: true },
    ];
    const per = {
      startDate: d('2026-11-01'),
      endDate: d('2026-11-30'),
      isActive: true,
    };
    expect(toWindowPeriod(per, cats).triggerCategoryId).toBe('paie');
    expect(toWindowPeriod(per, cats.slice(0, 1)).triggerCategoryId).toBeNull();
  });
});
