import { PushSender } from '../domain/push-sender.interface';
import { ReminderStore } from '../domain/reminder-store.interface';
import { decideReminder } from '../domain/reminder-decision';

export interface ReminderRunSummary {
  reminded: number;
  entered: number;
  skipped: number;
  expired: number;
  failed: number;
}

/** Tâche quotidienne : notifie les appareils abonnés qui n'ont rien saisi dans la fenêtre. */
export class SendEntryRemindersUseCase {
  constructor(
    private readonly store: ReminderStore,
    private readonly sender: PushSender,
  ) {}

  async execute(now: Date = new Date()): Promise<ReminderRunSummary> {
    const summary: ReminderRunSummary = {
      reminded: 0,
      entered: 0,
      skipped: 0,
      expired: 0,
      failed: 0,
    };
    const done: string[] = [];
    const expired: string[] = [];

    for (const c of await this.store.findCandidates()) {
      const decision = decideReminder({
        now,
        activatedAt: c.activatedAt,
        lastRunAt: c.lastRunAt,
        latestCreationAt: c.latestCreationAt,
      });
      if (decision === 'already-run-today') {
        summary.skipped++;
      } else if (decision === 'entered') {
        summary.entered++;
        done.push(c.id);
      } else {
        try {
          const result = await this.sender.send(c, { type: 'reminder' });
          if (result === 'expired') {
            summary.expired++;
            expired.push(c.id);
          } else {
            summary.reminded++;
            done.push(c.id);
          }
        } catch (error) {
          // Pas de marquage : une relance de la tâche réessaiera cet appareil.
          summary.failed++;
          console.error(
            `[reminder] envoi impossible (abonnement ${c.id}) : ${error instanceof Error ? error.message : error}`,
          );
        }
      }
    }

    if (done.length) await this.store.markRun(done, now);
    if (expired.length) await this.store.deleteSubscriptions(expired);
    return summary;
  }
}
