import { anomalyKey, isIgnored } from './anomaly-keys';

describe('anomalyKey', () => {
  it('builds code + target type + id', () => {
    expect(anomalyKey('duplicate', 'x')).toBe('DUP-TRS-x');
    expect(anomalyKey('outlier', 'x')).toBe('OUT-TRS-x');
  });

  it('lowercases the id so a uuid has one key whatever its case', () => {
    const id = 'ABCDEF01-2345-6789-ABCD-EF0123456789';
    expect(anomalyKey('duplicate', id)).toBe(
      'DUP-TRS-abcdef01-2345-6789-abcd-ef0123456789',
    );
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
