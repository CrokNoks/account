import { useCallback, useMemo, useState } from 'react';

/**
 * Lignes pointées depuis « Facture à venir » pendant la session de l'écran : seules elles proposent
 * « Remettre en facture à venir » au dépointage (une ligne pointée avant, ou un pointage en échec, non).
 * L'objet renvoyé ne change que lorsque la mémoire change (utilisable dans les dépendances d'un useCallback).
 */
export function usePointedFromUpcoming() {
  const [ids, setIds] = useState<Set<string>>(() => new Set());

  const wasPointed = useCallback((id: string) => ids.has(id), [ids]);
  const remember = useCallback((newIds: string[]) => {
    if (newIds.length > 0) setIds((prev) => new Set([...prev, ...newIds]));
  }, []);
  const forget = useCallback((id: string) => {
    setIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  return useMemo(() => ({ wasPointed, remember, forget }), [wasPointed, remember, forget]);
}
