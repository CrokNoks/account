import { createClient } from '@supabase/supabase-js';
import {
  ReminderRunSummary,
  SendEntryRemindersUseCase,
} from '../application/send-entry-reminders.use-case';
import { SupabaseReminderStore } from './supabase-reminder.store';
import { WebPushSender } from './web-push.sender';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be provided`);
  return value;
}

/** Assemble et lance la tâche quotidienne (hors Nest : pas de requête, pas de token utilisateur). */
export async function runEntryReminderJob(
  secrets: { serviceRoleKey?: string; vapidPrivateKey?: string } = {},
): Promise<ReminderRunSummary> {
  const supabase = createClient(
    required('SUPABASE_URL'),
    secrets.serviceRoleKey || required('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const useCase = new SendEntryRemindersUseCase(
    new SupabaseReminderStore(supabase),
    new WebPushSender({
      subject: required('VAPID_SUBJECT'),
      publicKey: required('VAPID_PUBLIC_KEY'),
      privateKey: secrets.vapidPrivateKey || required('VAPID_PRIVATE_KEY'),
    }),
  );
  return useCase.execute();
}
