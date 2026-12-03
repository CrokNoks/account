import { useMemo, useState } from 'react';

/**
 * Sélection de lignes d'une liste paginée, rattachée à un « scope » (compte, page, période, filtres,
 * recherche, état : tout ce qui change la liste affichée). Dès que le scope change elle est vidée
 * (réinitialisation pendant le rendu, comme le recommande React) : jamais de sélection invisible,
 * même en revenant sur une page déjà visitée.
 *
 * `displayedIds` : ids de la liste affichée ; seuls ceux-là partent aux actions en lot (`bulkIds`),
 * l'API répond 404 pour tout id inconnu du compte.
 */
export function useListSelection(scope: string, displayedIds: string[]) {
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  if (selection.scope !== scope) {
    setSelection({ scope, ids: [] });
  }
  const selectedIds = useMemo(() => (selection.scope === scope ? selection.ids : []), [selection, scope]);

  const setSelectedIds = (update: string[] | ((prev: string[]) => string[])) =>
    setSelection((prev) => ({
      scope,
      ids: typeof update === 'function' ? update(prev.scope === scope ? prev.ids : []) : update,
    }));

  const displayed = useMemo(() => new Set(displayedIds), [displayedIds]);
  const bulkIds = useMemo(() => selectedIds.filter((id) => displayed.has(id)), [selectedIds, displayed]);

  return {
    selectedIds,
    bulkIds,
    toggle: (id: string) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id])),
    toggleAll: () => setSelectedIds(selectedIds.length === displayedIds.length ? [] : displayedIds),
    clear: () => setSelectedIds([]),
  };
}
