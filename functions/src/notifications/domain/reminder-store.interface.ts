export interface ReminderCandidate {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  activatedAt: Date;
  lastRunAt: Date | null;
  latestCreationAt: Date | null;
}

/** Accès « service » de la tâche planifiée (hors requête authentifiée). */
export abstract class ReminderStore {
  abstract findCandidates(): Promise<ReminderCandidate[]>;
  abstract markRun(ids: string[], at: Date): Promise<void>;
  abstract deleteSubscriptions(ids: string[]): Promise<void>;
}
