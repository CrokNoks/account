import { describe, expect, it } from 'vitest';
import { pageNumbers } from './page-numbers';

describe('pageNumbers', () => {
  it('lists every page up to 5', () => {
    expect(pageNumbers(1, 0)).toEqual([]);
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(3, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('shortens the start, the middle and the end of a long list', () => {
    expect(pageNumbers(1, 10)).toEqual([1, 2, 'ellipsis', 10]);
    expect(pageNumbers(5, 10)).toEqual([1, 'ellipsis', 4, 5, 6, 'ellipsis', 10]);
    expect(pageNumbers(10, 10)).toEqual([1, 'ellipsis', 9, 10]);
  });

  it('has no gap near the edges', () => {
    expect(pageNumbers(3, 10)).toEqual([1, 2, 3, 4, 'ellipsis', 10]);
    expect(pageNumbers(8, 10)).toEqual([1, 'ellipsis', 7, 8, 9, 10]);
  });
});
