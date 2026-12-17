import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TransactionForm } from './transaction-form';

const recognize = vi.fn();
vi.mock('../lib/receipt-ocr', () => ({ recognizeReceiptText: (f: File) => recognize(f) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/shared/lib/use-is-desktop', () => ({ useIsDesktop: () => false }));
vi.mock('@/features/tags/ui/tag-selector', () => ({ TagSelector: () => null }));
vi.mock('@/features/categories/ui/category-selector', () => ({ CategorySelector: () => null }));
vi.mock('@/features/accounts/api/use-accounts', () => ({ useAccounts: () => ({ data: [] }) }));
vi.mock('../api/use-predict-category', () => ({ usePredictCategory: () => ({ mutate: vi.fn() }) }));

const photo = new File(['x'], 'ticket.jpg', { type: 'image/jpeg' });

describe('TransactionForm receipt reader (mobile : le sens porte le signe)', () => {
  it('puts the absolute amount in the field and Dépense as direction', async () => {
    recognize.mockResolvedValue('MAGASIN\nMONTANT 12,50 EUR');
    render(<TransactionForm accountId="a1" onSubmit={vi.fn()} isPending={false} submitLabel="ok" />);
    await userEvent.upload(screen.getByTestId('receipt-input'), photo);
    const amount = screen.getByPlaceholderText('amount_placeholder') as HTMLInputElement;
    await waitFor(() => expect(amount.value).toBe('12,50'));
    expect(screen.getByRole('button', { name: 'direction_expense' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('switches to Revenu for a refund', async () => {
    recognize.mockResolvedValue('MAGASIN\nREMBOURSEMENT\nMONTANT 12,50 EUR');
    render(<TransactionForm accountId="a1" onSubmit={vi.fn()} isPending={false} submitLabel="ok" />);
    await userEvent.upload(screen.getByTestId('receipt-input'), photo);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'direction_income' }).getAttribute('aria-pressed')).toBe('true'),
    );
    expect((screen.getByPlaceholderText('amount_placeholder') as HTMLInputElement).value).toBe('12,50');
  });
});
