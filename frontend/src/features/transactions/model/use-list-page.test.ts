import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useListPage } from './use-list-page';

describe('useListPage', () => {
  it('starts on page 1', () => {
    const { result } = renderHook(() => useListPage('p1'));

    expect(result.current.page).toBe(1);
  });

  it('changes page', () => {
    const { result } = renderHook(() => useListPage('p1'));

    act(() => result.current.setPage(3));
    expect(result.current.page).toBe(3);

    act(() => result.current.setPage((p) => p - 1));
    expect(result.current.page).toBe(2);
  });

  it('goes back to page 1 on demand', () => {
    const { result } = renderHook(() => useListPage('p1'));
    act(() => result.current.setPage(4));

    act(() => result.current.resetPage());

    expect(result.current.page).toBe(1);
  });

  it('keeps the page while the period does not change', () => {
    const { result, rerender } = renderHook(({ period }) => useListPage(period), { initialProps: { period: 'p1' } });
    act(() => result.current.setPage(2));

    rerender({ period: 'p1' });

    expect(result.current.page).toBe(2);
  });

  it('goes back to page 1 when the period changes', () => {
    const { result, rerender } = renderHook(({ period }) => useListPage(period), { initialProps: { period: 'p1' } });
    act(() => result.current.setPage(3));

    rerender({ period: 'p2' });

    expect(result.current.page).toBe(1);
  });

  it('goes back to page 1 when the period goes to « all » and when it comes back', () => {
    const { result, rerender } = renderHook(({ period }) => useListPage(period), { initialProps: { period: 'p1' } });
    act(() => result.current.setPage(2));
    rerender({ period: 'all' });
    expect(result.current.page).toBe(1);

    act(() => result.current.setPage(2));
    rerender({ period: 'p1' });
    expect(result.current.page).toBe(1);
  });
});
