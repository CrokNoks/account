import { useMemo, useState } from 'react';
import { toOptionalCents } from '@/shared/lib/format';
import { stateFilterToQuery, type StateFilter } from './operation-state';

/** Filtres venus d'un lien (identifiants exacts, catégorie, état). */
export interface InitialTransactionFilters {
  ids?: string[];
  categoryId?: string;
  state?: 'a_pointer';
}

const emptyApplied = {
  ids: [] as string[],
  search: '',
  categoryId: 'all',
  selectedTagIds: [] as string[],
  minAmount: '',
  maxAmount: '',
  startDate: '',
  endDate: '',
};

/**
 * Filtres de l'écran Opérations : valeurs saisies (sans effet sur la liste), filtres appliqués, filtre
 * d'état (appliqué tout de suite). `onChange` est appelé quand les filtres envoyés changent
 * (appliquer, réinitialiser, changer d'état) : l'écran y revient à la première page.
 */
export function useTransactionFilters(initial: InitialTransactionFilters | undefined, onChange: () => void) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | 'all'>(initial?.categoryId ?? 'all');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  // Filtre d'état : appliqué tout de suite (hors panneau), il se combine avec les autres filtres.
  const [stateFilter, setStateFilter] = useState<StateFilter>(initial?.state ?? 'all');
  const [applied, setApplied] = useState({
    ...emptyApplied,
    ids: initial?.ids ?? emptyApplied.ids,
    categoryId: initial?.categoryId ?? 'all',
  });

  // Sans la page ni la période (propres à l'écran) : tout ce que les filtres envoient à la liste.
  const queryOptions = useMemo(() => ({
    ids: applied.ids.length > 0 ? applied.ids.join(',') : undefined,
    search: applied.search || undefined,
    categoryId: applied.categoryId === 'all' ? undefined : applied.categoryId,
    tagIds: applied.selectedTagIds.length > 0 ? applied.selectedTagIds.join(',') : undefined,
    minAmount: toOptionalCents(applied.minAmount),
    maxAmount: toOptionalCents(applied.maxAmount),
    startDate: applied.startDate || undefined,
    endDate: applied.endDate || undefined,
    ...stateFilterToQuery(stateFilter),
  }), [applied, stateFilter]);

  const activeFiltersCount = useMemo(() => [
    applied.ids.length > 0,
    applied.search,
    applied.categoryId !== 'all',
    applied.selectedTagIds.length > 0,
    toOptionalCents(applied.minAmount),
    toOptionalCents(applied.maxAmount),
    applied.startDate,
    applied.endDate,
    stateFilter !== 'all',
  ].filter(Boolean).length, [applied, stateFilter]);

  const apply = () => {
    onChange();
    setApplied({
      // Les identifiants d'un lien ne s'éditent pas ici : ils tiennent jusqu'à la réinitialisation.
      ids: applied.ids,
      search,
      categoryId: selectedCategoryId,
      selectedTagIds,
      minAmount,
      maxAmount,
      startDate,
      endDate,
    });
  };

  const reset = () => {
    setSearch('');
    setSelectedCategoryId('all');
    setSelectedTagIds([]);
    setMinAmount('');
    setMaxAmount('');
    setStartDate('');
    setEndDate('');
    setStateFilter('all');
    onChange();
    setApplied(emptyApplied);
  };

  const changeState = (value: StateFilter) => {
    onChange();
    setStateFilter(value);
  };

  return {
    search, setSearch,
    selectedCategoryId, setSelectedCategoryId,
    selectedTagIds, setSelectedTagIds,
    minAmount, setMinAmount,
    maxAmount, setMaxAmount,
    startDate, setStartDate,
    endDate, setEndDate,
    stateFilter, changeState,
    queryOptions, activeFiltersCount,
    apply, reset,
  };
}
