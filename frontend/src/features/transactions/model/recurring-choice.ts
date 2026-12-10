import type { RecurringTransaction } from '@/features/recurring/model/types';

/** Récurrentes proposables pour une catégorie ('' = sans catégorie) : égalité stricte, absence = absence. */
export function recurringsOfCategory(
  recurrings: RecurringTransaction[] | undefined,
  categoryId: string,
): RecurringTransaction[] {
  return (recurrings ?? []).filter((r) => (r.categoryId ?? '') === categoryId);
}

/**
 * Trois intentions envoyées à la modification : `undefined` = ne pas toucher (choix inchangé),
 * `null` = détacher, identifiant = rattacher.
 */
export function recurringUpdate(chosen: string | undefined, initial: string): string | null | undefined {
  const value = chosen ?? '';
  if (value === initial) return undefined;
  return value || null;
}

/** Récurrente actuelle d'une transaction (`metadata.recurringId`), '' sinon. */
export function currentRecurringId(metadata: Record<string, unknown> | null | undefined): string {
  const value = metadata?.recurringId;
  return typeof value === 'string' ? value : '';
}
