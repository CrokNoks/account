import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '../../../../messages/fr.json';
import en from '../../../../messages/en.json';
import { WhatIfScreen } from './what-if-screen';

const breakdown = {
  expenses: [
    { categoryId: 'e1', name: 'Loisirs', real: '-3000', budget: '10000', remaining: '7000', percentage: 30 },
    { categoryId: 'e3', name: 'Cadeaux', real: '0', budget: '0', remaining: '0', percentage: 0 },
  ],
  income: [{ categoryId: 'i1', name: 'Salaire', real: '260000', budget: '250000', remaining: '-10000', percentage: 104 }],
  savings: [] as unknown[],
  transfers: [
    { categoryId: 't1', name: 'Vers livret', real: '0', budget: '-5000', remaining: '-5000', percentage: 0, direction: 'outgoing' },
  ],
};
const stats = { forecastBalance: '123456', plannedIncome: '250000', plannedExpenses: '70000' };
const saved = [
  { id: 'b1', categoryId: 'e1', amountAllocated: '10000' },
  { id: 'b4', categoryId: 'i1', amountAllocated: '250000' },
  { id: 'b5', categoryId: 't1', amountAllocated: '-5000' },
];
const simResult = { forecastBalance: '100000', savedForecastBalance: '123456', delta: '-23456' };

const state = {
  periods: [
    { id: 'p0', startDate: '2026-10-01', endDate: '2026-10-31', isActive: false },
    { id: 'p1', startDate: '2026-11-01', endDate: '2026-11-30', isActive: true },
  ] as unknown[],
  simulationFails: false,
};
const calls: Array<{ method: string; url: string; body?: { budgets: Array<{ categoryId: string; amountAllocated: string }> } }> = [];

vi.mock('@/features/accounts/model/use-account-store', () => ({
  useAccountStore: () => ({ activeAccountId: 'a', activePeriodId: 'p0', setActivePeriodId: vi.fn() }),
}));
vi.mock('@/shared/api/api-client', () => {
  const record = (method: string) => async (url: string, body?: never) => {
    calls.push({ method, url, body });
    if (method === 'get') {
      if (url.endsWith('/periods')) return { data: state.periods };
      if (url.endsWith('/budgets')) return { data: saved };
      if (url.endsWith('/budget-breakdown')) return { data: breakdown };
      if (url.endsWith('/stats')) return { data: stats };
    }
    if (method === 'post' && url.endsWith('/forecast-simulation')) {
      if (state.simulationFails) throw new Error('boom');
      return { data: simResult };
    }
    return { data: {} };
  };
  return {
    apiClient: {
      get: record('get'),
      post: record('post'),
      put: record('put'),
      patch: record('patch'),
      delete: record('delete'),
    },
  };
});

const nbsp = (s: string) => s.replace(/[  ]/g, ' ');
const simulations = () => calls.filter((c) => c.method === 'post' && c.url.endsWith('/forecast-simulation'));

describe('WhatIfScreen', () => {
  beforeEach(() => {
    calls.length = 0;
    state.simulationFails = false;
    state.periods = [
      { id: 'p0', startDate: '2026-10-01', endDate: '2026-10-31', isActive: false },
      { id: 'p1', startDate: '2026-11-01', endDate: '2026-11-30', isActive: true },
    ];
  });
  afterEach(cleanup);

  const renderScreen = (locale: 'fr' | 'en' = 'fr') =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? fr : en}>
          <WhatIfScreen />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
  const field = (name: string) => screen.findByLabelText(`Budget ${name}`) as Promise<HTMLInputElement>;
  const type = async (name: string, value: string) => fireEvent.change(await field(name), { target: { value } });

  it('règle critique : aucune écriture, seule la simulation est appelée, aucun bouton d’enregistrement', async () => {
    renderScreen();
    await type('Loisirs', '50');
    await type('Cadeaux', '20');
    await type('Salaire', '');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    await type('Loisirs', '60');
    await waitFor(() => expect(simulations().length).toBeGreaterThan(1));

    const writes = calls.filter((c) => c.method !== 'get' && !(c.method === 'post' && c.url === '/a/periods/p1/reporting/forecast-simulation'));
    expect(writes).toEqual([]);
    expect(screen.queryByRole('button', { name: /enregistrer/i })).toBeNull();
    expect(calls.filter((c) => c.method === 'get').every((c) => !c.url.includes('/p0/'))).toBe(true);
  });

  it('CA2 : le prévu simulé s’affiche à côté de l’enregistré, avec l’écart', async () => {
    renderScreen();
    await type('Loisirs', '50');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
    expect(nbsp(screen.getByTestId('saved-figure').textContent!)).toContain('1 234,56 €');
    expect(nbsp(screen.getByTestId('simulated-figure').textContent!)).toContain('1 000,00 €');
    expect(nbsp(screen.getByTestId('forecast-delta').textContent!)).toContain('-234,56 €');
    expect(simulations()[0].body!.budgets).toContainEqual({ categoryId: 'e1', amountAllocated: '5000' });
  });

  it('CA2 : ajout (catégorie sans budget) et suppression (vide) partent dans la liste complète', async () => {
    renderScreen();
    await type('Cadeaux', '20');
    await type('Salaire', '');
    await waitFor(() => expect(simulations().length).toBeGreaterThan(0));
    const last = simulations().at(-1)!.body!.budgets;
    expect(last).toContainEqual({ categoryId: 'e3', amountAllocated: '2000' });
    expect(last).toContainEqual({ categoryId: 'i1', amountAllocated: '0' });
    expect(last).toContainEqual({ categoryId: 'e1', amountAllocated: '10000' });
  });

  it('CA4 : sans modification, seul l’enregistré apparaît et aucune simulation n’est lancée', async () => {
    renderScreen();
    await field('Loisirs');
    await screen.findByTestId('saved-figure');
    expect(screen.queryByTestId('simulated-figure')).toBeNull();
    expect(screen.queryByTestId('forecast-delta')).toBeNull();
    expect(simulations()).toEqual([]);
  });

  it('CA3 : « Réinitialiser » rend les montants enregistrés et retire le simulé', async () => {
    renderScreen();
    await type('Loisirs', '50');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect((await field('Loisirs')).value).toBe('100,00');
    expect(screen.queryByTestId('simulated-figure')).toBeNull();
    expect(screen.queryByTestId('forecast-delta')).toBeNull();
  });

  it('CA3 : quitter puis revenir repart de l’enregistré', async () => {
    const first = renderScreen();
    await type('Loisirs', '50');
    first.unmount();
    renderScreen();
    expect((await field('Loisirs')).value).toBe('100,00');
    expect(screen.queryByTestId('simulated-figure')).toBeNull();
  });

  it('CA5 : montant illisible ou négatif signalé, simulation non lancée', async () => {
    renderScreen();
    await type('Loisirs', 'abc');
    await type('Cadeaux', '-5');
    await waitFor(() => expect(screen.getAllByTestId('row-error')).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 450));
    expect(simulations()).toEqual([]);
    expect(screen.queryByTestId('simulated-figure')).toBeNull();
  });

  it('virement : un montant négatif tapé est gardé (sortant), un positif garde le sens enregistré', async () => {
    renderScreen();
    await type('Vers livret', '80');
    await waitFor(() => expect(simulations().length).toBeGreaterThan(0));
    expect(simulations().at(-1)!.body!.budgets).toContainEqual({ categoryId: 't1', amountAllocated: '-8000' });
    await type('Vers livret', '-30');
    await waitFor(() => expect(simulations().at(-1)!.body!.budgets).toContainEqual({ categoryId: 't1', amountAllocated: '-3000' }));
    expect(screen.queryByTestId('row-error')).toBeNull();
  });

  it('échec de la simulation : message, ni faux prévu simulé ni faux écart', async () => {
    state.simulationFails = true;
    renderScreen();
    await type('Loisirs', '50');
    await screen.findByRole('alert');
    expect(screen.queryByTestId('simulated-figure')).toBeNull();
    expect(screen.queryByTestId('forecast-delta')).toBeNull();
  });

  it('avant la réponse : « calcul en cours », pas de prévu simulé', async () => {
    renderScreen();
    await type('Loisirs', '50');
    expect(screen.getByTestId('calculating')).toBeTruthy();
    expect(screen.queryByTestId('simulated-figure')).toBeNull();
  });

  it('période active sans date de fin : l’espace fonctionne', async () => {
    state.periods = [{ id: 'p1', startDate: '2026-11-01', endDate: null, isActive: true }];
    renderScreen();
    await type('Loisirs', '50');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
  });

  it('aucune période active : message et aucun appel de simulation', async () => {
    state.periods = [{ id: 'p0', startDate: '2026-10-01', endDate: '2026-10-31', isActive: false }];
    renderScreen();
    await screen.findByText(fr.WhatIfScreen.no_active_period);
    expect(simulations()).toEqual([]);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('en anglais', async () => {
    renderScreen('en');
    await type('Loisirs', '50');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy();
    expect(nbsp(screen.getByTestId('simulated-figure').textContent!)).toContain('€1,000.00');
  });
});
