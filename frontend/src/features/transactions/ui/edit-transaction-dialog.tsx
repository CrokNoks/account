'use client';

import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { useUpdateTransaction } from '../api/use-update-transaction';
import { toCents, centsToInputString, isUnreadableAmount } from '@/shared/lib/format';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { usePeriodSwitchNotice } from '../model/use-period-switch-notice';
import { TransactionForm, TransactionFormValues } from './transaction-form';
import { Transaction } from '../model/types';

export function EditTransactionDialog({ transaction, open, onOpenChange }: { transaction: Transaction, open: boolean, onOpenChange: (o: boolean) => void }) {
  const t = useTranslations('Transactions');
  const tc = useTranslations('Common');
  const locale = useLocale();
  const { activeAccountId } = useAccountStore();
  const { mutate: updateTransaction, isPending } = useUpdateTransaction();
  const notifyPeriodSwitch = usePeriodSwitchNotice();

  const handleSubmit = (values: TransactionFormValues) => {
    if (!activeAccountId) return;
    if (isUnreadableAmount(values.amount)) {
      toast.error(tc('invalid_amount'));
      return;
    }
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
            }}
            reconciled={transaction.reconciled}
            onSubmit={handleSubmit}
            isPending={isPending}
            submitLabel={tc('save')}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
