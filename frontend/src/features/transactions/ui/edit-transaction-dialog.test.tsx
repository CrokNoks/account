import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditTransactionDialog } from './edit-transaction-dialog';

const del = vi.fn();
const update = vi.fn();
let typedNotes: string | undefined;
let typedRecurring: string | undefined;
const onOpenChange = vi.fn();

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'fr' }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/features/accounts/model/use-account-store', () => ({ useAccountStore: () => ({ activeAccountId: 'acc-1' }) }));
vi.mock('../api/use-update-transaction', () => ({ useUpdateTransaction: () => ({ mutate: update, isPending: false }) }));
vi.mock('../api/use-delete-transaction', () => ({ useDeleteTransaction: () => ({ mutate: del, isPending: false }) }));
vi.mock('../model/use-period-switch-notice', () => ({ usePeriodSwitchNotice: () => vi.fn() }));
vi.mock('./transaction-form', () => ({
  TransactionForm: (p: { initialValues: { notes?: string; recurringId?: string }; onSubmit: (v: unknown) => void }) => (
    <button
      onClick={() =>
        p.onSubmit({
          date: '2026-12-01', description: 'Café', categoryId: '', tagIds: [], amount: '2,50', pending: false,
          notes: typedNotes ?? p.initialValues.notes,
          recurringId: typedRecurring ?? p.initialValues.recurringId,
        })
      }
    >
      save-form
    </button>
  ),
}));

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

describe('commentaire à la modification (CA3, CA6)', () => {
  const withNotes = { ...(tx as object), notes: 'ponctuel' } as never;
  beforeEach(() => { update.mockReset(); typedNotes = undefined; });

  it('modifier un autre champ sans toucher au commentaire n\'envoie pas notes (CA6)', () => {
    render(<EditTransactionDialog transaction={withNotes} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    const { data } = update.mock.calls[0][0];
    expect('notes' in data).toBe(false);
  });

  it('vider le commentaire envoie notes: null et efface (CA3)', () => {
    typedNotes = '';
    render(<EditTransactionDialog transaction={withNotes} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect(update.mock.calls[0][0].data.notes).toBeNull();
  });

  it('modifier le commentaire l\'envoie ; ajouter un commentaire à une opération importée aussi', () => {
    typedNotes = 'c\'est bon';
    render(<EditTransactionDialog transaction={withNotes} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect(update.mock.calls[0][0].data.notes).toBe('c\'est bon');

    update.mockReset();
    const imported = { ...(tx as object), notes: null } as never;
    render(<EditTransactionDialog transaction={imported} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getAllByText('save-form')[1]);
    expect(update.mock.calls[0][0].data.notes).toBe('c\'est bon');
  });

  it('un côté de virement se modifie comme une autre opération (mêmes champs)', () => {
    typedNotes = 'avance';
    const side = { ...(tx as object), notes: null, metadata: { transferId: 't-1' } } as never;
    render(<EditTransactionDialog transaction={side} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect(update.mock.calls[0][0].data.notes).toBe('avance');
  });
});

describe('rattachement à une récurrente à la modification : trois intentions', () => {
  const linked = { ...(tx as object), metadata: { source: 'manual', recurringId: 'rec-1', dueDate: '2026-12-05' } } as never;
  beforeEach(() => { update.mockReset(); typedRecurring = undefined; typedNotes = undefined; });

  it('choix inchangé (autre champ modifié) : recurringId absent, le lien ne bouge pas', () => {
    render(<EditTransactionDialog transaction={linked} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect('recurringId' in update.mock.calls[0][0].data).toBe(false);
  });

  it('transaction non rattachée et rien choisi : recurringId absent', () => {
    render(<EditTransactionDialog transaction={tx} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect('recurringId' in update.mock.calls[0][0].data).toBe(false);
  });

  it('choix retiré : recurringId null (détacher)', () => {
    typedRecurring = '';
    render(<EditTransactionDialog transaction={linked} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect(update.mock.calls[0][0].data.recurringId).toBeNull();
  });

  it('récurrente choisie : son identifiant (rattacher ou changer)', () => {
    typedRecurring = 'rec-2';
    render(<EditTransactionDialog transaction={linked} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByText('save-form'));
    expect(update.mock.calls[0][0].data.recurringId).toBe('rec-2');
  });
});
