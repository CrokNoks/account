import { toDateOnly, todayDateOnly } from '../../shared/domain/date-only';

const HOUR_MS = 60 * 60 * 1000;
/** Fenêtre maximale quand des exécutions ont sauté. */
export const MAX_WINDOW_MS = 48 * HOUR_MS;

export type ReminderDecision = 'remind' | 'entered' | 'already-run-today';

export interface ReminderInput {
  now: Date;
  /** Activation du rappel sur l'appareil. */
  activatedAt: Date;
  /** Dernier passage de la tâche pour cet appareil (rappel envoyé ou non). */
  lastRunAt: Date | null;
  /** Dernière création non `pending` sur les comptes possédés ou partagés en écriture. */
  latestCreationAt: Date | null;
}

/**
 * Faut-il rappeler à l'appareil de saisir ses transactions ?
 * Fenêtre = depuis le dernier passage (sinon l'activation), bornée à 48 h.
 * Une transaction non `pending` créée dans la fenêtre annule le rappel.
 */
export function decideReminder(input: ReminderInput): ReminderDecision {
  const { now, activatedAt, lastRunAt, latestCreationAt } = input;

  if (
    lastRunAt &&
    toDateOnly(todayDateOnly(lastRunAt)) === toDateOnly(todayDateOnly(now))
  ) {
    return 'already-run-today';
  }

  const windowStart = Math.max(
    now.getTime() - MAX_WINDOW_MS,
    (lastRunAt ?? activatedAt).getTime(),
  );

  if (latestCreationAt && latestCreationAt.getTime() >= windowStart) {
    return 'entered';
  }
  return 'remind';
}
