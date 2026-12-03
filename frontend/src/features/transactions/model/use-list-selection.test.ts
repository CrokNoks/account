import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useListSelection } from './use-list-selection';

const displayed = ['a', 'b', 'c'];

function setup(initialScope = 'acc|page1') {
  return renderHook(({ scope, ids }) => useListSelection(scope, ids), {
    initialProps: { scope: initialScope, ids: displayed },
  });
}

describe('useListSelection', () => {
  it('starts empty', () => {
    const { result } = setup();
    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.bulkIds).toEqual([]);
  });

  it('toggles an id on and off', () => {
    const { result } = setup();

    act(() => result.current.toggle('a'));
    act(() => result.current.toggle('b'));
    expect(result.current.selectedIds).toEqual(['a', 'b']);

    act(() => result.current.toggle('a'));
    expect(result.current.selectedIds).toEqual(['b']);
  });

  it('keeps the selection while the scope does not change', () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle('a'));

    rerender({ scope: 'acc|page1', ids: displayed });

    expect(result.current.selectedIds).toEqual(['a']);
  });

  it('empties the selection as soon as the scope changes', () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle('a'));

    rerender({ scope: 'acc|page2', ids: ['d'] });

    expect(result.current.selectedIds).toEqual([]);
  });

  it('stays empty when coming back to a scope already visited', () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle('a'));

    rerender({ scope: 'acc|page2', ids: ['d'] });
    rerender({ scope: 'acc|page1', ids: displayed });

    expect(result.current.selectedIds).toEqual([]);
  });

  it('selects in the new scope after a change (no stale ids mixed in)', () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle('a'));
    rerender({ scope: 'acc|page2', ids: ['d'] });

    act(() => result.current.toggle('d'));

    expect(result.current.selectedIds).toEqual(['d']);
  });

  it('toggleAll selects every displayed id, then clears when all are selected', () => {
    const { result } = setup();

    act(() => result.current.toggleAll());
    expect(result.current.selectedIds).toEqual(['a', 'b', 'c']);

    act(() => result.current.toggleAll());
    expect(result.current.selectedIds).toEqual([]);
  });

  it('clear empties the selection', () => {
    const { result } = setup();
    act(() => result.current.toggle('a'));

    act(() => result.current.clear());

    expect(result.current.selectedIds).toEqual([]);
  });

  it('only sends the ids of the displayed page to bulk actions', () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle('a'));
    act(() => result.current.toggle('b'));

    // La liste affichée ne contient plus « b » (rafraîchie, même scope) : il ne part pas en lot.
    rerender({ scope: 'acc|page1', ids: ['a', 'c'] });

    expect(result.current.selectedIds).toEqual(['a', 'b']);
    expect(result.current.bulkIds).toEqual(['a']);
  });
});
