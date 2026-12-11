import { buildWhatIfCurve, type WhatIfCurveInput } from './what-if-curve';

const B = (n: number | string) => BigInt(n);
const weights = (...entries: Array<[number, number]>) =>
  new Map(entries.map(([d, w]) => [d, B(w)]));
const balances = (r: ReturnType<typeof buildWhatIfCurve>) =>
  r.points.map((p) => p.balance);
const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, B(0));

/** Exemple de la conception (centimes) : période de 5 jours, aujourd'hui = jour 1. */
const example = (): WhatIfCurveInput => ({
  todayIndex: 1,
  endIndex: 4,
  todayBalance: B(200000),
  targetBalance: B(335499),
  known: [{ day: 3, amount: B(-4500) }],
  buckets: [
    {
      amount: B(10001),
      sign: -1,
      weights: weights([2, 3000], [3, 0], [4, 1000]),
    },
    { amount: B(150000), sign: 1, weights: weights([4, 1]) },
  ],
});

describe('buildWhatIfCurve', () => {
  it("calcule l'exemple à la main : dernier point = prévu, point bas au jour 3", () => {
    const r = buildWhatIfCurve(example());
    expect(r.points.map((p) => p.day)).toEqual([1, 2, 3, 4]);
    expect(balances(r)).toEqual([B(200000), B(192500), B(188000), B(335499)]);
    expect(r.lowest).toEqual({ day: 3, balance: B(188000) });
    expect(r.anchorGap).toBe(B(0));
  });

  it('est déterministe : mêmes entrées, même courbe', () => {
    expect(buildWhatIfCurve(example())).toEqual(buildWhatIfCurve(example()));
  });

  it('même courbe quand les buckets sont ceux de l’enregistré (aucun budget modifié)', () => {
    const saved = buildWhatIfCurve(example());
    const simulated = buildWhatIfCurve({
      ...example(),
      buckets: example().buckets,
    });
    expect(simulated).toEqual(saved);
    expect(saved.points[saved.points.length - 1].balance).toBe(B(335499));
  });

  it('reste simulé 5000 : j2 -3750, j4 -1250, dernier = cible 340500', () => {
    const input = example();
    input.buckets[0].amount = B(5000);
    input.targetBalance = B(340500);
    const r = buildWhatIfCurve(input);
    expect(balances(r)).toEqual([B(200000), B(196250), B(191750), B(340500)]);
    expect(r.anchorGap).toBe(B(0));
  });

  it('rythme nul sur les jours restants : égalité, reliquat au dernier jour', () => {
    const r = buildWhatIfCurve({
      todayIndex: 1,
      endIndex: 4,
      todayBalance: B(0),
      targetBalance: B(-10001),
      known: [],
      buckets: [
        {
          amount: B(10001),
          sign: -1,
          weights: weights([2, 0], [3, 0], [4, 0]),
        },
      ],
    });
    expect(balances(r)).toEqual([B(0), B(-3333), B(-6666), B(-10001)]);
  });

  it('catégorie absente de la précédente (aucun poids) : égalité', () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(0),
      targetBalance: B(-10),
      known: [],
      buckets: [{ amount: B(10), sign: -1, weights: new Map() }],
    });
    expect(balances(r)).toEqual([B(0), B(-3), B(-6), B(-10)]);
  });

  it('un seul jour restant : tout sur ce jour, dernier = prévu', () => {
    const r = buildWhatIfCurve({
      todayIndex: 3,
      endIndex: 4,
      todayBalance: B(1000),
      targetBalance: B(1000 - 777 + 50),
      known: [],
      buckets: [
        { amount: B(777), sign: -1, weights: weights([4, 5]) },
        { amount: B(50), sign: 1, weights: new Map() },
      ],
    });
    expect(r.points).toEqual([
      { day: 3, balance: B(1000) },
      { day: 4, balance: B(273) },
    ]);
  });

  it('montant non divisible (10, poids 1/1/1) : 3 / 3 / 4, somme 10', () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(0),
      targetBalance: B(-10),
      known: [],
      buckets: [
        { amount: B(10), sign: -1, weights: weights([1, 1], [2, 1], [3, 1]) },
      ],
    });
    const flows = r.points
      .slice(1)
      .map((p, i) => p.balance - r.points[i].balance);
    expect(flows).toEqual([B(-3), B(-3), B(-4)]);
    expect(sum(flows)).toBe(B(-10));
  });

  it('poids nul sur le dernier jour : le reliquat y va quand même', () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(0),
      targetBalance: B(-10),
      known: [],
      buckets: [
        { amount: B(10), sign: -1, weights: weights([1, 1], [2, 2], [3, 0]) },
      ],
    });
    // 10*1/3 = 3, 10*2/3 = 6, 0 ; reliquat 1 au jour 3
    expect(balances(r)).toEqual([B(0), B(-3), B(-9), B(-10)]);
  });

  it('catégorie dépassée (aucun bucket) : rien ajouté, dernier = prévu', () => {
    const r = buildWhatIfCurve({
      todayIndex: 1,
      endIndex: 3,
      todayBalance: B(500),
      targetBalance: B(500),
      known: [],
      buckets: [],
    });
    expect(balances(r)).toEqual([B(500), B(500), B(500)]);
    expect(r.anchorGap).toBe(B(0));
  });

  it('période en retard (aujourd’hui >= fin) : un seul point = prévu, bas = ce point', () => {
    const r = buildWhatIfCurve({
      todayIndex: 6,
      endIndex: 4,
      todayBalance: B(1000),
      targetBalance: B(1000 - 300 - 40),
      known: [{ day: 5, amount: B(-40) }],
      buckets: [{ amount: B(300), sign: -1, weights: weights([5, 1]) }],
    });
    expect(r.points).toEqual([{ day: 6, balance: B(660) }]);
    expect(r.lowest).toEqual({ day: 6, balance: B(660) });
    expect(r.anchorGap).toBe(B(0));
  });

  it('transaction connue avant demain ou après la fin : ramenée sur demain / le dernier jour', () => {
    const r = buildWhatIfCurve({
      todayIndex: 1,
      endIndex: 3,
      todayBalance: B(1000),
      targetBalance: B(1000 - 100 - 20),
      known: [
        { day: 0, amount: B(-100) },
        { day: 9, amount: B(-20) },
      ],
      buckets: [],
    });
    expect(balances(r)).toEqual([B(1000), B(900), B(880)]);
    expect(r.anchorGap).toBe(B(0));
  });

  it('connues seules, sans bucket : à leur date, dernier = prévu', () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(100),
      targetBalance: B(100 - 30 + 5),
      known: [
        { day: 2, amount: B(-30) },
        { day: 3, amount: B(5) },
      ],
      buckets: [],
    });
    expect(balances(r)).toEqual([B(100), B(100), B(70), B(75)]);
  });

  it('cible ≠ départ + flux (+300) : écart au premier jour restant, dernier = prévu', () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 2,
      todayBalance: B(100),
      targetBalance: B(400),
      known: [],
      buckets: [],
    });
    expect(r.anchorGap).toBe(B(300));
    expect(balances(r)).toEqual([B(100), B(400), B(400)]);
  });

  it('égalité de soldes minimaux : le jour le plus tôt', () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(100),
      targetBalance: B(100),
      known: [
        { day: 1, amount: B(-50) },
        { day: 2, amount: B(50) },
        { day: 3, amount: B(0) },
      ],
      buckets: [],
    });
    // 100, 50, 100, 100 -> bas 50 au jour 1 ; puis test d'égalité ci-dessous
    expect(r.lowest).toEqual({ day: 1, balance: B(50) });
    const tie = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(100),
      targetBalance: B(100),
      known: [
        { day: 1, amount: B(-50) },
        { day: 2, amount: B(50) },
        { day: 3, amount: B(-50) },
        { day: 3, amount: B(50) },
      ],
      buckets: [],
    });
    expect(tie.lowest.day).toBe(1);
  });

  it("le point bas compte aujourd'hui", () => {
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 2,
      todayBalance: B(10),
      targetBalance: B(500),
      known: [],
      buckets: [],
    });
    expect(r.lowest).toEqual({ day: 0, balance: B(10) });
  });

  it('gros montants (10^12) : aucune perte, somme des parts = montant', () => {
    const amount = B('1000000000000') + B(7);
    const r = buildWhatIfCurve({
      todayIndex: 0,
      endIndex: 3,
      todayBalance: B(0),
      targetBalance: -amount,
      known: [],
      buckets: [
        { amount, sign: -1, weights: weights([1, 3], [2, 5], [3, 11]) },
      ],
    });
    expect(r.points[r.points.length - 1].balance).toBe(-amount);
    expect(r.anchorGap).toBe(B(0));
  });

  describe("jour d'ancrage -1 (période suivante : départ = veille du début, sans known)", () => {
    const fromEve = (): WhatIfCurveInput => ({
      todayIndex: -1,
      endIndex: 3,
      todayBalance: B(300000),
      targetBalance: B(300000 - 80000 - 4001 + 200000),
      known: [],
      buckets: [
        { amount: B(80000), sign: -1, weights: weights([0, 1]) },
        { amount: B(200000), sign: 1, weights: weights([3, 7]) },
        // Aucun poids : égalité sur 0..3, 4001 = 1000 x 4 + reliquat 1 au jour 3.
        { amount: B(4001), sign: -1, weights: weights() },
      ],
    });

    it('le premier point est le jour -1 au départ ; les jours restants vont de 0 à endIndex', () => {
      const r = buildWhatIfCurve(fromEve());
      expect(r.points.map((p) => p.day)).toEqual([-1, 0, 1, 2, 3]);
      expect(balances(r)).toEqual([
        B(300000),
        B(300000 - 80000 - 1000),
        B(300000 - 80000 - 2000),
        B(300000 - 80000 - 3000),
        B(300000 - 80000 - 4001 + 200000),
      ]);
      expect(r.anchorGap).toBe(B(0));
    });

    it('le dernier point égale la cible', () => {
      const input = fromEve();
      const r = buildWhatIfCurve(input);
      expect(r.points[r.points.length - 1].balance).toBe(input.targetBalance);
    });

    it('le point bas peut être le jour -1 (rien ne sort avant la fin)', () => {
      const r = buildWhatIfCurve({
        todayIndex: -1,
        endIndex: 2,
        todayBalance: B(100),
        targetBalance: B(400),
        known: [],
        buckets: [{ amount: B(300), sign: 1, weights: weights([2, 1]) }],
      });
      expect(r.lowest).toEqual({ day: -1, balance: B(100) });
    });

    it('à égalité, le point bas est le plus tôt (le départ)', () => {
      const r = buildWhatIfCurve({
        todayIndex: -1,
        endIndex: 1,
        todayBalance: B(500),
        targetBalance: B(500),
        known: [],
        buckets: [],
      });
      expect(balances(r)).toEqual([B(500), B(500), B(500)]);
      expect(r.lowest.day).toBe(-1);
    });

    it('un budget non divisible : la somme répartie = le budget (reliquat au dernier jour)', () => {
      const r = buildWhatIfCurve({
        todayIndex: -1,
        endIndex: 3,
        todayBalance: B(0),
        targetBalance: B(-10),
        known: [],
        buckets: [
          { amount: B(10), sign: -1, weights: weights([0, 1], [1, 1], [2, 1]) },
        ],
      });
      // 3, 3, 3 puis reliquat 1 au jour 3 (poids nul).
      expect(balances(r)).toEqual([B(0), B(-3), B(-6), B(-9), B(-10)]);
    });
  });
});
