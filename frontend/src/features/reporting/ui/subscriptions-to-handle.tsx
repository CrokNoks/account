'use client';

import { useState } from 'react';
import { Repeat } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/shared/api/mutation-error';
import { useFormatCurrency } from '@/shared/lib/use-format-currency';
import { useCreateRecurringTransaction } from '@/features/recurring/api/use-create-recurring-transaction';
import { useIgnoreSubscription } from '../api/use-ignore-subscription';
import { undeclaredSubscriptionsKey } from '../api/use-undeclared-subscriptions';
import { UndeclaredSubscription } from '../model/types';

const seriesId = (s: UndeclaredSubscription) => `${s.normalizedLabel}|${s.amount}`;

/**
 * Lignes « abonnement probable » du bloc À traiter : créer la récurrente (route existante) ou
 * ignorer la série pour toujours. La ligne disparaît tout de suite ; elle revient si l'appel échoue.
 */
export function SubscriptionsToHandle({
  accountId,
  subscriptions,
}: {
  accountId: string;
  subscriptions: UndeclaredSubscription[];
}) {
  const t = useTranslations('Dashboard');
  const tApi = useTranslations('ApiErrors');
  const formatCurrency = useFormatCurrency();
  const queryClient = useQueryClient();
  const { mutate: ignore } = useIgnoreSubscription();
  const { mutate: create } = useCreateRecurringTransaction();
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const setHiddenFor = (id: string, value: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });

  const visible = subscriptions.filter((s) => !hidden.has(seriesId(s)));
  if (visible.length === 0) return null;

  const handleCreate = (s: UndeclaredSubscription) => {
    const id = seriesId(s);
    setHiddenFor(id, true);
    create(
      { accountId, categoryId: s.categoryId, description: s.label, amount: s.amount, dayOfMonth: s.dayOfMonth },
      {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: undeclaredSubscriptionsKey(accountId) }),
        onError: () => setHiddenFor(id, false), // le toast d'erreur est celui du hook
      },
    );
  };

  const handleIgnore = (s: UndeclaredSubscription) => {
    const id = seriesId(s);
    setHiddenFor(id, true);
    ignore(
      { accountId, normalizedLabel: s.normalizedLabel, amount: s.amount },
      {
        onError: (error) => {
          setHiddenFor(id, false);
          toast.error(getApiErrorMessage(error, t('todo_subscription_ignore_error'), tApi));
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      {visible.map((s) => (
        <div key={seriesId(s)} className="p-3 rounded-lg bg-background border shadow-sm space-y-2">
          <div className="flex items-start justify-between gap-3 text-sm font-medium">
            <span className="flex items-start gap-2 min-w-0">
              <Repeat className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
              <span className="min-w-0 break-words">
                {t('todo_subscription', { label: s.label, day: s.dayOfMonth })}
              </span>
            </span>
            <span className="font-black shrink-0 whitespace-nowrap">{formatCurrency(s.amount)}</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" className="flex-1 h-11 md:h-8" onClick={() => handleCreate(s)}>
              {t('todo_subscription_create')}
            </Button>
            <Button size="sm" variant="ghost" className="h-11 md:h-8" onClick={() => handleIgnore(s)}>
              {t('todo_subscription_ignore')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
