'use client';

import { useEffect, useId } from 'react';
import { useTranslations } from 'next-intl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRecurringTransactions } from '@/features/recurring/api/use-recurring-transactions';
import { recurringsOfCategory } from '../model/recurring-choice';

const NONE = '__none__';

interface RecurringSelectorProps {
  accountId: string;
  /** Catégorie choisie dans le formulaire ('' = aucune) : seules les récurrentes de cette catégorie sont proposées. */
  categoryId: string;
  /** Récurrente choisie ('' = aucune). */
  value: string;
  onChange: (recurringId: string) => void;
}

/**
 * Choix de la récurrente que la transaction règle. Même catégorie obligatoire (l'API refuse sinon) :
 * un choix devenu incompatible après un changement de catégorie est retiré (détachement).
 */
export function RecurringSelector({ accountId, categoryId, value, onChange }: RecurringSelectorProps) {
  const t = useTranslations('Transactions');
  const id = useId();
  const { data: recurrings } = useRecurringTransactions(accountId);
  const options = recurringsOfCategory(recurrings, categoryId);

  useEffect(() => {
    const chosen = recurrings?.find((r) => r.id === value);
    if (value && chosen && !options.some((r) => r.id === value)) onChange('');
  }, [recurrings, value, options, onChange]);

  if (options.length === 0 && !value) return null;

  const label = (r: { description: string; dayOfMonth: number }) =>
    t('form.recurring_option', { description: r.description, day: r.dayOfMonth });
  const chosen = options.find((r) => r.id === value);

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">{t('fields.recurring')}</label>
      <Select value={value || NONE} onValueChange={(v) => onChange(!v || v === NONE ? '' : v)}>
        <SelectTrigger id={id} className="h-11">
          <SelectValue>{chosen ? label(chosen) : t('form.recurring_none')}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{t('form.recurring_none')}</SelectItem>
          {options.map((r) => (
            <SelectItem key={r.id} value={r.id}>{label(r)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{t('form.recurring_hint')}</p>
    </div>
  );
}
