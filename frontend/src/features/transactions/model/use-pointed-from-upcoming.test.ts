import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePointedFromUpcoming } from './use-pointed-from-upcoming';

describe('usePointedFromUpcoming', () => {
  it('remembers nothing at first', () => {
    const { result } = renderHook(() => usePointedFromUpcoming());

    expect(result.current.wasPointed('t1')).toBe(false);
  });

  it('remembers a line pointed from « Facture à venir »', () => {
    const { result } = renderHook(() => usePointedFromUpcoming());

    act(() => result.current.remember(['t1']));

    expect(result.current.wasPointed('t1')).toBe(true);
    expect(result.current.wasPointed('t2')).toBe(false);
  });

  it('remembers several lines at once (bulk) and keeps the previous ones', () => {
    const { result } = renderHook(() => usePointedFromUpcoming());

    act(() => result.current.remember(['t1']));
    act(() => result.current.remember(['t2', 't3']));

    expect(['t1', 't2', 't3'].map(result.current.wasPointed)).toEqual([true, true, true]);
  });

  it('forgets a line once it has been unpointed', () => {
    const { result } = renderHook(() => usePointedFromUpcoming());
    act(() => result.current.remember(['t1', 't2']));

    act(() => result.current.forget('t1'));

    expect(result.current.wasPointed('t1')).toBe(false);
    expect(result.current.wasPointed('t2')).toBe(true);
  });

  it('ignores an empty list', () => {
    const { result } = renderHook(() => usePointedFromUpcoming());

    act(() => result.current.remember([]));

    expect(result.current.wasPointed('t1')).toBe(false);
  });

  it('returns the same functions between two renders without change', () => {
    const { result, rerender } = renderHook(() => usePointedFromUpcoming());
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
    expect(result.current.remember).toBe(first.remember);
    expect(result.current.forget).toBe(first.forget);
    expect(result.current.wasPointed).toBe(first.wasPointed);
  });
});
