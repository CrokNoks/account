import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditTransactionDialog } from './edit-transaction-dialog';

const del = vi.fn();
const onOpenChange = vi.fn();

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'fr' }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/features/accounts/model/use-account-store', () => ({ useAccountStore: () => ({ activeAccountId: 'acc-1' }) }));
vi.mock('../api/use-update-transaction', () => ({ useUpdateTransaction: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock('../api/use-delete-transaction', () => ({ useDeleteTransaction: () => ({ mutate: del, isPending: false }) }));
vi.mock('../model/use-period-switch-notice', () => ({ usePeriodSwitchNotice: () => vi.fn() }));
vi.mock('./transaction-form', () => ({ TransactionForm: () => <span>form</span> }));

const tx = { id: 'tx-1', date: '2026-12-01T00:00:00Z', description: 'Café', amount: -250, pending: false, reconciled: false } as never;

describe('détail d\'une transaction (mobile : seul accès à la suppression)', () => {
  beforeEach(() => { del.mockReset(); vi.restoreAllMocks(); });

  it('propose Supprimer et supprime après confirmation', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<EditTransactionDialog transaction={tx} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'delete' }));
    expect(del).toHaveBeenCalledWith({ accountId: 'acc-1', id: 'tx-1' }, expect.anything());
  });

  it('ne supprime rien si la confirmation est refusée', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<EditTransactionDialog transaction={tx} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'delete' }));
    expect(del).not.toHaveBeenCalled();
  });
});
