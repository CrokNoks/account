import {
  proposedAmountForConfigScreen,
  proposedAmountForPeriod,
} from './proposed-amount';

describe('proposedAmountForPeriod', () => {
  it.each([50000n, -8000n])('returns the configured amount %s', (amount) => {
    expect(proposedAmountForPeriod(amount)).toBe(amount);
  });
  it('returns 0 when not configured', () => {
    expect(proposedAmountForPeriod(undefined)).toBe(0n);
  });
  it('returns 0 for a line configured at 0', () => {
    expect(proposedAmountForPeriod(0n)).toBe(0n);
  });
});

describe('proposedAmountForConfigScreen', () => {
  it.each([50000n, -8000n])(
    'configured amount %s wins over recurring, no sum',
    (amount) => {
      expect(proposedAmountForConfigScreen(amount, [12000n])).toBe(amount);
    },
  );
  it('sums recurring when not configured', () => {
    expect(proposedAmountForConfigScreen(undefined, [12000n, 3050n])).toBe(
      15050n,
    );
  });
  it('treats a line at 0 as not configured', () => {
    expect(proposedAmountForConfigScreen(0n, [12000n])).toBe(12000n);
  });
  it('returns 0 when not configured and no recurring', () => {
    expect(proposedAmountForConfigScreen(undefined, [])).toBe(0n);
  });
});
