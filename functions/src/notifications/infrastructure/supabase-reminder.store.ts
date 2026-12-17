import { SupabaseClient } from '@supabase/supabase-js';
import {
  ReminderCandidate,
  ReminderStore,
} from '../domain/reminder-store.interface';

interface CandidateRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at: string;
  last_run_at: string | null;
  latest_creation_at: string | null;
}

/** Client « service » : n'appelle que les trois fonctions SQL réservées à `service_role`. */
export class SupabaseReminderStore implements ReminderStore {
  constructor(private readonly supabase: SupabaseClient) {}

  async findCandidates(): Promise<ReminderCandidate[]> {
    const { data, error } = (await this.supabase.rpc(
      'push_reminder_candidates',
    )) as {
      data: CandidateRow[] | null;
      error: { message: string } | null;
    };
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: r.id,
      endpoint: r.endpoint,
      p256dh: r.p256dh,
      auth: r.auth,
      activatedAt: new Date(r.created_at),
      lastRunAt: r.last_run_at ? new Date(r.last_run_at) : null,
      latestCreationAt: r.latest_creation_at
        ? new Date(r.latest_creation_at)
        : null,
    }));
  }

  async markRun(ids: string[], at: Date): Promise<void> {
    const { error } = await this.supabase.rpc('mark_push_reminders_run', {
      p_ids: ids,
      p_at: at.toISOString(),
    });
    if (error) throw new Error(error.message);
  }

  async deleteSubscriptions(ids: string[]): Promise<void> {
    const { error } = await this.supabase.rpc('delete_push_subscriptions', {
      p_ids: ids,
    });
    if (error) throw new Error(error.message);
  }
}
