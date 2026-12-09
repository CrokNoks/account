import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceEntryScreen } from './voice-entry-screen';

const state = vi.hoisted(() => ({
  activeAccountId: 'a-perso' as string | null,
  accounts: [
    { id: 'a-perso', name: 'Perso' },
    { id: 'a-joint', name: 'Joint', permission: 'read' },
  ] as Array<{ id: string; name: string; permission?: string }>,
  speech: 'unsupported' as string,
  start: vi.fn(),
  transcript: undefined as ((text: string) => void) | undefined,
  analysis: undefined as unknown,
  analyzeCalls: [] as Array<{ accountId: string; phrase: string }>,
  createCalls: [] as unknown[],
  creating: false,
}));

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'fr' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/features/accounts/model/use-account-store', () => ({
  useAccountStore: () => ({ activeAccountId: state.activeAccountId }),
}));
vi.mock('@/features/accounts/api/use-accounts', () => ({ useAccounts: () => ({ data: state.accounts }) }));
vi.mock('@/features/categories/api/use-categories', () => ({
  useCategories: () => ({ data: [{ id: 'cat-1', name: 'Courses' }] }),
}));
vi.mock('../model/use-speech-recognition', () => ({
  useSpeechRecognition: (onTranscript: (text: string) => void) => {
    state.transcript = onTranscript;
    return { status: state.speech, start: state.start, stop: vi.fn() };
  },
}));
vi.mock('../api/use-analyze-spoken-expense', () => ({
  useAnalyzeSpokenExpense: () => ({
    isPending: false,
    mutate: (vars: { accountId: string; phrase: string }, opts: { onSuccess: (r: unknown) => void }) => {
      state.analyzeCalls.push(vars);
      opts.onSuccess(state.analysis);
    },
  }),
}));
vi.mock('../api/use-create-transaction', () => ({
  useCreateTransaction: () => ({
    isPending: state.creating,
    mutate: (command: unknown) => state.createCalls.push(command),
  }),
}));

const ok = (extra: Record<string, unknown> = {}) => ({
  status: 'ok',
  amountCents: 2340,
  label: 'Carrefour',
  accountId: null,
  accountCandidates: [],
  categoryId: 'cat-1',
  ...extra,
});

const type = (phrase: string) => {
  fireEvent.change(screen.getByLabelText('phrase_label'), { target: { value: phrase } });
  fireEvent.click(screen.getByText('analyze'));
};

describe('Saisie vocale d’une dépense', () => {
  beforeEach(() => {
    state.activeAccountId = 'a-perso';
    state.speech = 'unsupported';
    state.start.mockReset();
    state.analysis = ok();
    state.analyzeCalls = [];
    state.createCalls = [];
    state.creating = false;
  });

  it('CA1 : lance la dictée à l’ouverture quand le navigateur sait dicter', () => {
    state.speech = 'idle';
    render(<VoiceEntryScreen />);
    expect(state.start).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unsupported', 'unsupported'],
    ['denied', 'denied'],
  ])('CA1 : repli sur la saisie texte quand la dictée est %s', (status, message) => {
    state.speech = status;
    render(<VoiceEntryScreen />);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('phrase_label')).toBeEnabled();
  });

  it('CA2 : affiche le récapitulatif modifiable et ne crée rien avant la confirmation', () => {
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour');

    expect(state.analyzeCalls).toEqual([{ accountId: 'a-perso', phrase: '23,40 Carrefour' }]);
    expect(screen.getByDisplayValue('23,40')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Carrefour')).toBeInTheDocument();
    expect(state.createCalls).toEqual([]);
  });

  it('une phrase dictée est analysée sans clic', () => {
    state.speech = 'idle';
    render(<VoiceEntryScreen />);
    state.transcript?.('23 euros 40 Carrefour');
    expect(state.analyzeCalls[0].phrase).toBe('23 euros 40 Carrefour');
  });

  it('CA4 : un refus affiche le message et ne propose aucun récapitulatif', () => {
    state.analysis = { status: 'refused', reason: 'multiple_amounts' };
    render(<VoiceEntryScreen />);
    type('12 pain 3 croissants');

    expect(screen.getByRole('alert')).toHaveTextContent('refusal.multiple_amounts');
    expect(screen.queryByText('confirm')).not.toBeInTheDocument();
  });

  it('CA7 : la confirmation envoie une dépense négative, du jour, marquée voice, avec les valeurs modifiées', () => {
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour');
    fireEvent.change(screen.getByDisplayValue('23,40'), { target: { value: '19,99' } });
    fireEvent.click(screen.getByText('confirm'));

    expect(state.createCalls).toEqual([
      expect.objectContaining({
        accountId: 'a-perso',
        categoryId: 'cat-1',
        description: 'Carrefour',
        amount: '-1999',
        reconciled: false,
        pending: false,
        metadata: { source: 'voice' },
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
    ]);
  });

  it('commentaire (CA2) : saisi dans le récapitulatif, il est porté par l\'opération créée', () => {
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour');
    const notes = screen.getByLabelText('notes') as HTMLInputElement;
    expect(notes.maxLength).toBe(200);
    fireEvent.change(notes, { target: { value: 'ponctuel' } });
    fireEvent.click(screen.getByText('confirm'));

    expect(state.createCalls).toEqual([expect.objectContaining({ notes: 'ponctuel' })]);
  });

  it('CA5 : sans compte cité ni compte actif, la confirmation reste bloquée jusqu’au choix', () => {
    state.activeAccountId = null;
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour');

    expect(screen.getByText('confirm')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('account'), { target: { value: 'a-perso' } });
    expect(screen.getByText('confirm')).toBeEnabled();
  });

  it('CA6 : un compte actif en lecture seule est refusé dès le récapitulatif', () => {
    state.activeAccountId = 'a-joint';
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour');

    expect(screen.getByText('account_read_only')).toBeInTheDocument();
    expect(screen.getByText('confirm')).toBeDisabled();
    fireEvent.click(screen.getByText('confirm'));
    expect(state.createCalls).toEqual([]);
  });

  it('un compte cité ambigu demande un choix parmi les candidats', () => {
    state.analysis = ok({ accountCandidates: ['a-perso', 'a-joint'] });
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour Perso');

    expect(screen.getByLabelText('account')).toHaveValue('');
    expect(screen.getByText('confirm')).toBeDisabled();
  });

  it('le bouton de confirmation est désactivé pendant l’envoi', () => {
    render(<VoiceEntryScreen />);
    type('23,40 Carrefour');
    state.creating = true;
    fireEvent.change(screen.getByDisplayValue('Carrefour'), { target: { value: 'Carrefour Market' } });

    expect(screen.getByText('sending')).toBeDisabled();
  });
});
