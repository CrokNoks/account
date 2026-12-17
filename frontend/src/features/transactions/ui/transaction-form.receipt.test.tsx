import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { TransactionForm } from './transaction-form';

const recognize = vi.fn();
const predict = vi.fn();
vi.mock('../lib/receipt-ocr', () => ({ recognizeReceiptText: (f: File) => recognize(f) }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/features/tags/ui/tag-selector', () => ({ TagSelector: () => null }));
vi.mock('@/features/categories/ui/category-selector', () => ({ CategorySelector: () => null }));
vi.mock('@/features/accounts/api/use-accounts', () => ({ useAccounts: () => ({ data: [{ id: 'acc-1', name: 'Courant' }] }) }));
vi.mock('@/features/recurring/api/use-recurring-transactions', () => ({ useRecurringTransactions: () => ({ data: [] }) }));
vi.mock('../api/use-predict-category', () => ({ usePredictCategory: () => ({ mutate: predict }) }));

const TICKET = 'BOULANGERIE DUPONT\nMONTANT 12,50 EUR\n03/04/2025 10:15';
const photo = new File(['x'], 'ticket.jpg', { type: 'image/jpeg' });

const setup = (props: Partial<React.ComponentProps<typeof TransactionForm>> = {}) => {
  const onSubmit = vi.fn();
  const view = render(
    <TransactionForm accountId="acc-1" onSubmit={onSubmit} isPending={false} submitLabel="ok" {...props} />,
  );
  const input = screen.getByTestId('receipt-input') as HTMLInputElement;
  const amount = screen.getByPlaceholderText('amount_placeholder') as HTMLInputElement;
  const description = screen.getByPlaceholderText('form.description_placeholder_standard') as HTMLInputElement;
  const date = view.container.querySelector('input[type="date"]') as HTMLInputElement;
  return { onSubmit, input, amount, description, date };
};

describe('TransactionForm receipt reader (bureau : jsdom sans matchMedia)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('fills amount (signed expense), date and label from the photo, saves nothing', async () => {
    recognize.mockResolvedValue(TICKET);
    const { onSubmit, input, amount, description, date } = setup();
    await userEvent.upload(input, photo);
    await waitFor(() => expect(description.value).toBe('BOULANGERIE DUPONT'));
    expect(amount.value).toBe('-12,50');
    expect(date.value).toBe('2025-04-03');
    expect(recognize).toHaveBeenCalledWith(photo);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(input.getAttribute('accept')).toBe('image/*');
    expect(input.getAttribute('capture')).toBe('environment');
  });

  it('tells the ticket was read when amount, date and label are all found', async () => {
    recognize.mockResolvedValue(TICKET);
    const { input, description } = setup();
    await userEvent.upload(input, photo);
    await waitFor(() => expect(description.value).not.toBe(''));
    expect(toast.info).toHaveBeenCalledWith('form.receipt_read');
  });

  it('triggers the suggested category from the read label like a typed one', async () => {
    recognize.mockResolvedValue(TICKET);
    const { input, description } = setup();
    await userEvent.upload(input, photo);
    await waitFor(() => expect(description.value).not.toBe(''));
    await waitFor(() => expect(predict).toHaveBeenCalledWith({ accountId: 'acc-1', description: 'BOULANGERIE DUPONT' }, expect.anything()));
  });

  it('never overwrites what was already typed', async () => {
    recognize.mockResolvedValue(TICKET);
    const { input, amount, description, date } = setup({
      initialValues: { amount: '-3,00', description: 'Pain', date: '2026-01-02' },
    });
    await userEvent.upload(input, photo);
    await waitFor(() => expect(toast.info).toHaveBeenCalled());
    expect(amount.value).toBe('-3,00');
    expect(description.value).toBe('Pain');
    expect(date.value).toBe('2026-01-02');
  });

  it('keeps a date picked by hand', async () => {
    recognize.mockResolvedValue(TICKET);
    const { input, date, description } = setup();
    await userEvent.clear(date);
    await userEvent.type(date, '2026-02-02');
    await userEvent.upload(input, photo);
    await waitFor(() => expect(description.value).not.toBe(''));
    expect(date.value).toBe('2026-02-02');
  });

  it('fills what it could read and tells the rest is to complete', async () => {
    recognize.mockResolvedValue('MONTANT 5,00');
    const { input, amount, description } = setup();
    await userEvent.upload(input, photo);
    await waitFor(() => expect(amount.value).toBe('-5,00'));
    expect(description.value).toBe('');
    expect(toast.info).toHaveBeenCalledWith('form.receipt_partial');
  });

  it.each([
    ['unreadable text', () => recognize.mockResolvedValue('###')],
    ['an OCR failure', () => recognize.mockRejectedValue(new Error('offline'))],
  ])('leaves the form open and untouched on %s', async (_name, arrange) => {
    arrange();
    const { input, amount, description, onSubmit } = setup();
    await userEvent.upload(input, photo);
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('form.receipt_unreadable'));
    expect(amount.value).toBe('');
    expect(description.value).toBe('');
    expect(onSubmit).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: /receipt/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('is not offered for a transfer', () => {
    render(<TransactionForm accountId="acc-1" onSubmit={vi.fn()} isPending={false} submitLabel="ok" mode="transfer" />);
    expect(screen.queryByTestId('receipt-input')).toBeNull();
  });
});
