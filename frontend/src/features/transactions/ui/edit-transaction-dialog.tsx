'use client';

import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { useUpdateTransaction } from '../api/use-update-transaction';
import { useDeleteTransaction } from '../api/use-delete-transaction';
import { Button } from '@/components/ui/button';
import { toCents, centsToInputString, isUnreadableAmount } from '@/shared/lib/format';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { usePeriodSwitchNotice } from '../model/use-period-switch-notice';
import { TransactionForm, TransactionFormValues } from './transaction-form';
import { Transaction } from '../model/types';
import { notesUpdate } from '../model/notes';
import { currentRecurringId, recurringUpdate } from '../model/recurring-choice';

export function EditTransactionDialog({ transaction, open, onOpenChange }: { transaction: Transaction, open: boolean, onOpenChange: (o: boolean) => void }) {
  const t = useTranslations('Transactions');
  const tc = useTranslations('Common');
  const locale = useLocale();
  const { activeAccountId } = useAccountStore();
  const { mutate: updateTransaction, isPending } = useUpdateTransaction();
  const { mutate: deleteTransaction, isPending: isDeleting } = useDeleteTransaction();
  const notifyPeriodSwitch = usePeriodSwitchNotice();

  // Seul accès à la suppression sur mobile (la liste allégée n'a pas de colonne d'actions).
  const handleDelete = () => {
    if (!activeAccountId || !confirm(t('delete_confirm'))) return;
    deleteTransaction({ accountId: activeAccountId, id: transaction.id }, {
      onSuccess: () => {
        toast.success(t('deleted'));
        onOpenChange(false);
      },
    });
  };

  const handleSubmit = (values: TransactionFormValues) => {
    if (!activeAccountId) return;
    if (isUnreadableAmount(values.amount)) {
      toast.error(tc('invalid_amount'));
      return;
    }
    const notes = notesUpdate(values.notes, transaction.notes);
    // Trois intentions : absent (choix inchangé), null (détacher), identifiant (rattacher).
    const recurringId = recurringUpdate(values.recurringId, currentRecurringId(transaction.metadata));
    updateTransaction({
      accountId: activeAccountId,
      id: transaction.id,
      data: {
        date: values.date,
        description: values.description,
        categoryId: values.categoryId || null,
        tagIds: values.tagIds,
        amount: toCents(values.amount),
        pending: values.pending,
        // Absent tant que le champ n'a pas été touché : le commentaire existant n'est jamais écrasé.
        ...(notes !== undefined && { notes }),
        ...(recurringId !== undefined && { recurringId }),
      }
    }, {
      onSuccess: (result) => {
        notifyPeriodSwitch(result);
        toast.success(tc('success'));
        onOpenChange(false);
      }
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex flex-col gap-0 p-0">
        <SheetHeader className="p-6 border-b">
          <SheetTitle>{t('edit_title')}</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-6">
          <TransactionForm 
            accountId={activeAccountId}
            initialValues={{
              date: transaction.date.split('T')[0],
              description: transaction.description,
              categoryId: transaction.categoryId || '',
              tagIds: transaction.tagIds || [],
              amount: centsToInputString(BigInt(transaction.amount), locale),
              pending: transaction.pending,
              notes: transaction.notes || '',
              recurringId: currentRecurringId(transaction.metadata),
            }}
            reconciled={transaction.reconciled}
            onSubmit={handleSubmit}
            isPending={isPending}
            submitLabel={tc('save')}
          />
          <Button type="button" variant="ghost" className="mt-4 w-full text-destructive" onClick={handleDelete} disabled={isDeleting}>
            {tc('delete')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
