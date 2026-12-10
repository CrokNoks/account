import { recurringOccurrences } from '../../shared/domain/recurring-day';
import { daysBetween } from '../../shared/domain/recurring-equivalence';
import {
  readDueDate,
  readRecurringId,
} from '../../shared/domain/recurring-due-date';
import { toDateOnly } from '../../shared/domain/date-only';
import {
  isInPeriodWindow,
  WindowPeriod,
} from '../../reporting/domain/period-window';

/**
 * Rattachement d'une transaction à une récurrente (règles pures).
 * Montants non concernés.
 */

/**
 * Échéance d'origine : l'occurrence de la récurrente la plus proche de `date`
 * (mois précédent, courant ou suivant), à égalité la plus ancienne.
 */
export function nearestOccurrence(dayOfMonth: number, date: Date): Date {
  const from = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1),
  );
  const to = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 0),
  );
  // Croissant : à écart égal, `<` garde la plus ancienne.
  return recurringOccurrences(dayOfMonth, from, to).reduce((best, o) =>
    Math.abs(daysBetween(o, date)) < Math.abs(daysBetween(best, date))
      ? o
      : best,
  );
}

export interface AttachCandidate {
  id: string;
  date: Date;
  pending: boolean;
  reconciled: boolean;
  categoryId: string | null;
  metadata?: Record<string, any>;
}

/**
 * Ids des factures à supprimer quand `txId` règle l'occurrence (`recurringId`,
 * `dueDate`) : même récurrente, même échéance d'origine, `pending` non pointée,
 * dans la fenêtre de la période active (aucune sans période active), jamais la
 * transaction elle-même.
 */
export function pendingIdsOfOccurrence(
  candidates: AttachCandidate[],
  occurrence: { recurringId: string; dueDate: Date; txId: string },
  active: WindowPeriod | null,
): string[] {
  if (!active) return [];
  const due = toDateOnly(occurrence.dueDate);
  return candidates
    .filter((c) => {
      const candidateDue = readDueDate(c.metadata);
      return (
        c.id !== occurrence.txId &&
        c.pending &&
        !c.reconciled &&
        readRecurringId(c.metadata) === occurrence.recurringId &&
        candidateDue !== undefined &&
        toDateOnly(candidateDue) === due &&
        isInPeriodWindow(c, active)
      );
    })
    .map((c) => c.id);
}
