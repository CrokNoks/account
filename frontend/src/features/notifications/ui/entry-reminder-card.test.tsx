import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '../../../../messages/fr.json';
import { EntryReminderCard } from './entry-reminder-card';

const enable = vi.fn();
const disable = vi.fn();
let state: { status: string; busy: boolean };

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('../api/use-entry-reminder', () => ({
  useEntryReminder: () => ({ ...state, enable, disable }),
}));

function renderCard() {
  render(
    <NextIntlClientProvider locale="fr" messages={fr}>
      <EntryReminderCard />
    </NextIntlClientProvider>,
  );
}

describe('EntryReminderCard', () => {
  beforeEach(() => {
    enable.mockReset().mockResolvedValue(undefined);
    disable.mockReset().mockResolvedValue(undefined);
  });

  it('propose d’activer le rappel quand il est éteint (CA4)', () => {
    state = { status: 'off', busy: false };
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: fr.EntryReminder.enable }));
    expect(enable).toHaveBeenCalledTimes(1);
  });

  it('propose de le désactiver quand il est actif', () => {
    state = { status: 'on', busy: false };
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: fr.EntryReminder.disable }));
    expect(disable).toHaveBeenCalledTimes(1);
  });

  it('explique le blocage du navigateur sans bouton', () => {
    state = { status: 'denied', busy: false };
    renderCard();
    expect(screen.getByText(fr.EntryReminder.denied)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('explique l’absence de support sans bouton', () => {
    state = { status: 'unsupported', busy: false };
    renderCard();
    expect(screen.getByText(fr.EntryReminder.unsupported)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
