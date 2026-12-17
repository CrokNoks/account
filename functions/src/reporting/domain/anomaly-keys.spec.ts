import { anomalyKey, isIgnored } from './anomaly-keys';

describe('anomalyKey', () => {
  it.each([
    ['duplicate', 'x', 'DUP-TRS-x'],
    ['outlier', 'x', 'OUT-TRS-x'],
    [
      'duplicate',
      'ABCDEF01-2345-6789-ABCD-EF0123456789',
      'DUP-TRS-abcdef01-2345-6789-abcd-ef0123456789',
    ],
  ] as const)('%s + %s -> %s', (type, id, expected) => {
    expect(anomalyKey(type, id)).toBe(expected);
  });
});

describe('isIgnored', () => {
  const ignored = new Set(['OUT-TRS-a', 'DUP-TRS-b']);

  it('only matches the same type and the same transaction', () => {
    expect(isIgnored(ignored, 'outlier', 'a')).toBe(true);
    expect(isIgnored(ignored, 'duplicate', 'a')).toBe(false);
    expect(isIgnored(ignored, 'duplicate', 'b')).toBe(true);
    expect(isIgnored(ignored, 'outlier', 'b')).toBe(false);
    expect(isIgnored(ignored, 'outlier', 'c')).toBe(false);
    expect(isIgnored(ignored, 'outlier', 'A')).toBe(true);
  });
});
