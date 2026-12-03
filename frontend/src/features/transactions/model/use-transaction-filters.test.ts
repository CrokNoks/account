import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useTransactionFilters } from './use-transaction-filters';

function setup(initial?: Parameters<typeof useTransactionFilters>[0]) {
  const onChange = vi.fn();
  const hook = renderHook(() => useTransactionFilters(initial, onChange));
  return { ...hook, onChange };
}

describe('useTransactionFilters', () => {
  it('sends no filter without a link', () => {
    const { result } = setup();

    expect(result.current.queryOptions).toEqual({
      ids: undefined,
      search: undefined,
      categoryId: undefined,
      tagIds: undefined,
      minAmount: undefined,
      maxAmount: undefined,
      startDate: undefined,
      endDate: undefined,
    });
    expect(result.current.stateFilter).toBe('all');
    expect(result.current.activeFiltersCount).toBe(0);
  });

  it('starts filtered on the ids, the category and the state of a link', () => {
    const { result } = setup({ ids: ['t1', 't2'], categoryId: 'c1', state: 'a_pointer' });

    expect(result.current.queryOptions).toMatchObject({ ids: 't1,t2', categoryId: 'c1', reconciled: false, pending: false });
    expect(result.current.stateFilter).toBe('a_pointer');
    expect(result.current.selectedCategoryId).toBe('c1');
    expect(result.current.activeFiltersCount).toBe(3);
  });

  it('does not change the sent filters while typing', () => {
    const { result, onChange } = setup();

    act(() => {
      result.current.setSearch('loyer');
      result.current.setSelectedCategoryId('c2');
      result.current.setSelectedTagIds(['g1']);
      result.current.setMinAmount('10');
      result.current.setMaxAmount('20');
      result.current.setStartDate('2026-01-01');
      result.current.setEndDate('2026-01-31');
    });

    expect(result.current.search).toBe('loyer');
    expect(result.current.queryOptions.search).toBeUndefined();
    expect(result.current.queryOptions.categoryId).toBeUndefined();
    expect(result.current.activeFiltersCount).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('sends the typed values on apply and signals the change', () => {
    const { result, onChange } = setup();
    act(() => {
      result.current.setSearch('loyer');
      result.current.setSelectedCategoryId('c2');
      result.current.setSelectedTagIds(['g1', 'g2']);
      result.current.setMinAmount('10');
      result.current.setMaxAmount('20,50');
      result.current.setStartDate('2026-01-01');
      result.current.setEndDate('2026-01-31');
    });

    act(() => result.current.apply());

    expect(result.current.queryOptions).toEqual({
      ids: undefined,
      search: 'loyer',
      categoryId: 'c2',
      tagIds: 'g1,g2',
      minAmount: '1000',
      maxAmount: '2050',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
    });
    expect(result.current.activeFiltersCount).toBe(7);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('keeps the ids of a link when applying other filters', () => {
    const { result } = setup({ ids: ['t1'] });
    act(() => result.current.setSearch('x'));

    act(() => result.current.apply());

    expect(result.current.queryOptions.ids).toBe('t1');
    expect(result.current.queryOptions.search).toBe('x');
  });

  it('applies the state filter at once and signals the change', () => {
    const { result, onChange } = setup();
    act(() => result.current.setSearch('x'));
    act(() => result.current.apply());
    onChange.mockClear();

    act(() => result.current.changeState('pointee'));

    expect(result.current.stateFilter).toBe('pointee');
    expect(result.current.queryOptions).toMatchObject({ search: 'x', reconciled: true });
    expect(result.current.activeFiltersCount).toBe(2);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('maps each state to its query', () => {
    const { result } = setup();

    act(() => result.current.changeState('a_venir'));
    expect(result.current.queryOptions).toMatchObject({ reconciled: false, pending: true });

    act(() => result.current.changeState('all'));
    expect(result.current.queryOptions.reconciled).toBeUndefined();
    expect(result.current.activeFiltersCount).toBe(0);
  });

  it('resets the typed values, the applied filters, the link ids and the state', () => {
    const { result, onChange } = setup({ ids: ['t1'], categoryId: 'c1', state: 'a_pointer' });
    act(() => {
      result.current.setSearch('loyer');
      result.current.setMinAmount('5');
      result.current.setSelectedTagIds(['g1']);
    });
    act(() => result.current.apply());
    onChange.mockClear();

    act(() => result.current.reset());

    expect(result.current.search).toBe('');
    expect(result.current.minAmount).toBe('');
    expect(result.current.selectedTagIds).toEqual([]);
    expect(result.current.selectedCategoryId).toBe('all');
    expect(result.current.stateFilter).toBe('all');
    expect(result.current.queryOptions).toEqual({
      ids: undefined,
      search: undefined,
      categoryId: undefined,
      tagIds: undefined,
      minAmount: undefined,
      maxAmount: undefined,
      startDate: undefined,
      endDate: undefined,
    });
    expect(result.current.activeFiltersCount).toBe(0);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('returns the same query object while nothing changes (stable for the data hook)', () => {
    const { result, rerender } = setup();
    const first = result.current.queryOptions;

    rerender();

    expect(result.current.queryOptions).toBe(first);
  });
});
