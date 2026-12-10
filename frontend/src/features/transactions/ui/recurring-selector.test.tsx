import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '../../../../messages/fr.json';
import en from '../../../../messages/en.json';
import { RecurringSelector } from './recurring-selector';
import { TransactionForm } from './transaction-form';

const recurrings = vi.hoisted(() => ({
  data: [
    { id: 'rec-loyer', accountId: 'acc-1', categoryId: 'cat-logement', description: 'Loyer', amount: '-80000', dayOfMonth: 5 },
    { id: 'rec-abo', accountId: 'acc-1', categoryId: 'cat-loisirs', description: 'Abonnement', amount: '-1000', dayOfMonth: 12 },
  ],
}));
let permission: 'owner' | 'write' | 'read' | undefined;

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key),
}));
vi.mock('@/features/recurring/api/use-recurring-transactions', () => ({ useRecurringTransactions: () => ({ data: recurrings.data }) }));
vi.mock('@/features/accounts/api/use-accounts', () => ({
  useAccounts: () => ({ data: [{ id: 'acc-1', name: 'Courant', permission }] }),
}));
vi.mock('@/features/tags/ui/tag-selector', () => ({ TagSelector: () => <div /> }));
vi.mock('@/features/categories/ui/category-selector', () => ({
  CategorySelector: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input data-testid="category" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../api/use-predict-category', () => ({ usePredictCategory: () => ({ mutate: vi.fn() }) }));

beforeEach(() => { permission = 'owner'; });

describe('RecurringSelector', () => {
  it('ne propose que les récurrentes de la catégorie choisie', () => {
    render(<RecurringSelector accountId="acc-1" categoryId="cat-logement" value="" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getByText(/Loyer/)).toBeTruthy();
    expect(screen.queryByText(/Abonnement/)).toBeNull();
  });

  it('rien à afficher sans récurrente de cette catégorie', () => {
    const { container } = render(<RecurringSelector accountId="acc-1" categoryId="cat-autre" value="" onChange={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('une catégorie changée rend le choix incompatible : il est retiré (détachement)', () => {
    const onChange = vi.fn();
    render(<RecurringSelector accountId="acc-1" categoryId="cat-loisirs" value="rec-loyer" onChange={onChange} />);
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('un choix compatible n\'est pas touché', () => {
    const onChange = vi.fn();
    render(<RecurringSelector accountId="acc-1" categoryId="cat-logement" value="rec-loyer" onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('TransactionForm : rattachement', () => {
  const renderForm = (props: Partial<React.ComponentProps<typeof TransactionForm>> = {}) =>
    render(<TransactionForm accountId="acc-1" onSubmit={vi.fn()} isPending={false} submitLabel="ok" {...props} />);

  it('bureau : le choix est proposé après la catégorie et renvoyé à l\'envoi', () => {
    const onSubmit = vi.fn();
    renderForm({
      onSubmit,
      initialValues: { description: 'Loyer', amount: '-800', categoryId: 'cat-logement', recurringId: 'rec-loyer' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^ok/ }));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ categoryId: 'cat-logement', recurringId: 'rec-loyer' });
  });

  it('compte en lecture seule : aucun choix de récurrente', () => {
    permission = 'read';
    renderForm({ initialValues: { categoryId: 'cat-logement', recurringId: '' } });
    expect(screen.queryByText('fields.recurring')).toBeNull();
  });

  it('compte en écriture : le champ est présent', () => {
    permission = 'write';
    renderForm({ initialValues: { categoryId: 'cat-logement' } });
    expect(screen.getByText('fields.recurring')).toBeTruthy();
  });
});

describe('textes', () => {
  it('les clés existent en français et en anglais', () => {
    for (const m of [fr, en]) {
      expect(m.Transactions.fields.recurring).toBeTruthy();
      expect(m.Transactions.form.recurring_none).toBeTruthy();
      expect(m.Transactions.form.recurring_hint).toBeTruthy();
      expect(m.Transactions.form.recurring_option).toContain('{day}');
    }
  });
});
