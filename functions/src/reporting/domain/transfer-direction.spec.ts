import { transferDirection } from './transfer-direction';

const B = (n: number) => BigInt(n);

describe('transferDirection', () => {
  it.each([
    ['budget négatif, réel nul', -203248, 0, 'outgoing'],
    ['budget négatif, réel négatif', -203248, -203248, 'outgoing'],
    ['budget négatif, réel positif', -203248, 300, 'outgoing'],
    ['budget positif, réel nul', 203300, 0, 'incoming'],
    ['budget positif, réel négatif (décision 1)', 203300, -5000, 'incoming'],
    ['sans budget, réel négatif', 0, -50000, 'outgoing'],
    ['sans budget, réel positif', 0, 50000, 'incoming'],
    ['sans budget ni opération', 0, 0, 'incoming'],
  ])('%s', (_label, budget, real, expected) => {
    expect(transferDirection(B(budget), B(real))).toBe(expected);
  });
});
