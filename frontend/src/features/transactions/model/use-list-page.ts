import { useState } from 'react';

/** Page courante d'une liste paginée ; changer de période ramène à la première page (réinitialisation pendant le rendu). */
export function useListPage(periodKey: string | null) {
  const [page, setPage] = useState(1);
  const [pageOfPeriod, setPageOfPeriod] = useState<string | null>(periodKey);
  if (pageOfPeriod !== periodKey) {
    setPageOfPeriod(periodKey);
    setPage(1);
  }
  return { page, setPage, resetPage: () => setPage(1) };
}
