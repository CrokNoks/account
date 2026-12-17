import { isEquivalent } from './recurring-equivalence';

const at = (date: string, categoryId: string | null, amount: bigint) => ({
  categoryId,
  amount,
  date: new Date(date),
});

describe('isEquivalent', () => {
  it('même catégorie, même signe, 7 jours d’écart : équivalentes, le montant ne compte pas', () => {
    expect(
      isEquivalent(
        at('2026-12-01', 'cat-1', -80000n),
        at('2026-12-08', 'cat-1', -81000n),
      ),
    ).toBe(true);
  });

  it('8 jours d’écart : pas équivalentes', () => {
    expect(
      isEquivalent(
        at('2026-12-01', 'cat-1', -80000n),
        at('2026-12-09', 'cat-1', -80000n),
      ),
    ).toBe(false);
  });

  it('autre catégorie ou signe opposé : pas équivalentes', () => {
    const a = at('2026-12-01', 'cat-1', -80000n);
    expect(isEquivalent(a, at('2026-12-01', 'cat-2', -80000n))).toBe(false);
    expect(isEquivalent(a, at('2026-12-01', 'cat-1', 80000n))).toBe(false);
  });

  it('une catégorie nulle n’est jamais équivalente, même à une autre sans catégorie', () => {
    expect(
      isEquivalent(
        at('2026-12-01', null, -80000n),
        at('2026-12-01', null, -80000n),
      ),
    ).toBe(false);
  });
});
