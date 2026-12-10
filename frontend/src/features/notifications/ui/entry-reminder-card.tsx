'use client';

import { Bell, BellOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useEntryReminder } from '../api/use-entry-reminder';

export function EntryReminderCard() {
  const t = useTranslations('EntryReminder');
  const { status, busy, enable, disable } = useEntryReminder();

  if (status === 'loading') return null;

  const run = (action: () => Promise<void>) => action().catch(() => toast.error(t('error')));

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        {status === 'on' ? (
          <Bell className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        ) : (
          <BellOff className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        )}
        <span className="flex flex-col gap-1">
          <span className="font-medium">{t('title')}</span>
          <span className="text-sm text-muted-foreground">
            {status === 'unsupported' && t('unsupported')}
            {status === 'denied' && t('denied')}
            {status === 'off' && t('description')}
            {status === 'on' && t('enabled')}
          </span>
        </span>
      </div>
      {status === 'off' && (
        <Button onClick={() => run(enable)} disabled={busy}>
          {t('enable')}
        </Button>
      )}
      {status === 'on' && (
        <Button variant="outline" onClick={() => run(disable)} disabled={busy}>
          {t('disable')}
        </Button>
      )}
    </div>
  );
}
