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
  { id: 'b9', categoryId: 'x9', amountAllocated: '7000' }, // catégorie archivée : absente de la liste des défauts
];
const templateLines = ['e1', 'e3', 'i1', 't1'].map((categoryId) => ({ categoryId, name: categoryId, amount: '1' }));
const line = (low: string) => ({
  points: [{ date: '2026-11-10', balance: '200000' }, { date: '2026-11-11', balance: low }],
  lowest: { date: '2026-11-11', balance: low },
});
const curveResult = (simulated: boolean) => ({ status: 'ok', saved: line('188000'), simulated: simulated ? line('180000') : null });
const simResult = { forecastBalance: '100000', savedForecastBalance: '123456', delta: '-23456' };

const state = {
  periods: [
    { id: 'p0', startDate: '2026-10-01', endDate: '2026-10-31', isActive: false },
    { id: 'p1', startDate: '2026-11-01', endDate: '2026-11-30', isActive: true },
  ] as unknown[],
  simulationFails: false,
  curveStatus: 'ok' as 'ok' | 'no_end_date' | 'no_previous',
  putFails: false,
  putGate: null as Promise<void> | null,
  nextStatus: 'ok' as 'ok' | 'no_end_date' | 'no_previous',
};
const toastSuccess = vi.fn();
const confirmMock = vi.fn();
const calls: Array<{ method: string; url: string; body?: { budgets: Array<{ categoryId: string; amountAllocated: string }>; items: Array<{ categoryId: string; amount: string }> } }> = [];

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
      if (url.endsWith('/budget-templates')) return { data: templateLines };
      if (url.endsWith('/categories')) return { data: [{ id: 'x1', name: 'Vacances', type: 'savings', color: '#000' }, { id: 'e1', name: 'Loisirs', type: 'expense', color: '#000' }, { id: 't2', name: 'Vers projet', type: 'transfer', color: '#000' }] };
    }
    if (method === 'put' && url.endsWith('/budget-templates')) {
      if (state.putGate) await state.putGate;
      if (state.putFails) throw new Error('403');
      return { data: {} };
    }
    if (method === 'post' && url.endsWith('/what-if-curve')) {
      if (state.curveStatus !== 'ok') return { data: { status: state.curveStatus } };
      return { data: curveResult(!!(body as { budgets?: unknown } | undefined)?.budgets) };
    }
    if (method === 'post' && url.endsWith('/what-if-next')) {
      if (state.nextStatus !== 'ok') return { data: { status: state.nextStatus } };
      const b = (body ?? {}) as { activeBudgets?: unknown; nextBudgets?: unknown };
      const modified = b.activeBudgets !== undefined || b.nextBudgets !== undefined;
      const nextLine = (start: string, fc: string) => ({ startBalance: start, forecastBalance: fc, ...line('150000') });
      return {
        data: {
          status: 'ok',
          startDate: '2026-12-01',
          endDate: '2026-12-30',
          defaults: [
            { categoryId: 'e1', amount: '8000' },
            { categoryId: 'e3', amount: '0' },
            { categoryId: 'i1', amount: '250000' },
            { categoryId: 't1', amount: '-4000' },
            { categoryId: 't2', amount: '-3000' }, // virement sortant à défaut négatif, absent de l'active
            { categoryId: 'x1', amount: '6000' }, // défaut sans budget ni réel sur l'active : absente de son détail
          ],
          saved: nextLine('120000', '300000'),
          simulated: modified ? nextLine('110000', '280000') : null,
        },
      };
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

vi.mock('sonner', () => ({ toast: { success: (m: string) => toastSuccess(m) } }));

const nbsp = (s: string) => s.replace(/[  ]/g, ' ');
const simulations = () => calls.filter((c) => c.method === 'post' && c.url.endsWith('/forecast-simulation'));

describe('WhatIfScreen', () => {
  beforeEach(() => {
    calls.length = 0;
    state.simulationFails = false;
    state.curveStatus = 'ok';
    state.putFails = false;
    state.putGate = null;
    state.nextStatus = 'ok';
    toastSuccess.mockReset();
    confirmMock.mockReset().mockReturnValue(true);
    vi.stubGlobal('confirm', confirmMock);
    state.periods = [
      { id: 'p0', startDate: '2026-10-01', endDate: '2026-10-31', isActive: false },
      { id: 'p1', startDate: '2026-11-01', endDate: '2026-11-30', isActive: true },
    ];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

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

  it('règle critique : sans appui sur « Appliquer aux défauts », aucune écriture, seule la simulation est appelée, aucun bouton d’enregistrement', async () => {
    renderScreen();
    await type('Loisirs', '50');
    await type('Cadeaux', '20');
    await type('Salaire', '');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    await type('Loisirs', '60');
    await waitFor(() => expect(simulations().length).toBeGreaterThan(1));

    const writes = calls.filter((c) => c.method !== 'get' && !(c.method === 'post' && /\/reporting\/(forecast-simulation|what-if-curve)$/.test(c.url)));
    expect(writes).toEqual([]);
    expect(screen.queryByRole('button', { name: /enregistrer/i })).toBeNull();
    expect(calls.filter((c) => c.method === 'get').every((c) => !c.url.includes('/p0/'))).toBe(true);
  });

  const curveCalls = () => calls.filter((c) => c.url.endsWith('/what-if-curve'));

  it('CA1/CA5 : la courbe enregistrée s’affiche seule, puis la simulée avec son point bas comparé', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByTestId('curve-lowest-saved')).toBeTruthy());
    expect(screen.queryByTestId('curve-lowest-simulated')).toBeNull();
    expect(curveCalls()[0].body).toEqual({});
    await type('Loisirs', '50');
    await waitFor(() => expect(screen.getByTestId('curve-lowest-simulated')).toBeTruthy());
    expect(curveCalls().at(-1)!.body).toEqual({ budgets: expect.any(Array) });
    expect(nbsp(screen.getByTestId('curve-lowest-gap').textContent!)).toContain('80,00');
  });

  it('CA7 : sans date de fin ou sans précédente, un message remplace la courbe et le prévu reste affiché', async () => {
    state.curveStatus = 'no_end_date';
    renderScreen();
    await waitFor(() => expect(screen.getByTestId('curve-no-end-date')).toBeTruthy());
    expect(screen.getByTestId('saved-figure')).toBeTruthy();
    cleanup();
    state.curveStatus = 'no_previous';
    renderScreen();
    await waitFor(() => expect(screen.getByTestId('curve-no-previous')).toBeTruthy());
    expect(screen.getByTestId('saved-figure')).toBeTruthy();
  });

  const apply = () => screen.getByRole('button', { name: /^(Appliquer aux montants par défaut|Application…)$/ }) as HTMLButtonElement;
  const writes = () => calls.filter((c) => c.method !== 'get' && c.method !== 'post');
  const simulate = async () => {
    await type('Loisirs', '50');
    await type('Cadeaux', '20');
    await type('Salaire', '');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
  };

  it('règle critique CA1/CA2 : confirmé, seul PUT budget-templates part, une ligne par catégorie du compte', async () => {
    renderScreen();
    await simulate();
    fireEvent.click(apply());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].method).toBe('put');
    expect(writes()[0].url).toBe('/a/budget-templates');
    // Loisirs simulé, Cadeaux ajouté, Salaire vidé = 0, virement non touché = montant de la période (signe compris),
    // catégorie archivée x9 non envoyée.
    expect(writes()[0].body).toEqual({
      items: [
        { categoryId: 'e1', amount: '5000' },
        { categoryId: 'e3', amount: '2000' },
        { categoryId: 'i1', amount: '0' },
        { categoryId: 't1', amount: '-5000' },
      ],
    });
    expect(calls.some((c) => c.url.includes('/periods/') && c.method !== 'get' && !/\/(forecast-simulation|what-if-curve)$/.test(c.url))).toBe(false);
  });

  it('CA2 : une catégorie non touchée reprend le montant de la période, pas le défaut actuel', async () => {
    renderScreen();
    await type('Cadeaux', '20');
    await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
    fireEvent.click(apply());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body!.items).toContainEqual({ categoryId: 'e1', amount: '10000' });
    expect(writes()[0].body!.items).toContainEqual({ categoryId: 'i1', amount: '250000' });
  });

  it('CA3 : confirmation refusée, rien n’est écrit et la simulation reste', async () => {
    confirmMock.mockReturnValue(false);
    renderScreen();
    await simulate();
    fireEvent.click(apply());
    await new Promise((r) => setTimeout(r, 50));
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(writes()).toEqual([]);
    expect(screen.getByTestId('simulated-figure')).toBeTruthy();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('CA5 : bouton inactif sans simulation, ou avec un champ illisible ou négatif', async () => {
    renderScreen();
    await field('Loisirs');
    expect(apply().disabled).toBe(true);
    await type('Loisirs', 'abc');
    await waitFor(() => expect(screen.getByTestId('row-error')).toBeTruthy());
    expect(apply().disabled).toBe(true);
    await type('Loisirs', '-5');
    expect(apply().disabled).toBe(true);
    await type('Loisirs', '50');
    await waitFor(() => expect(apply().disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect(apply().disabled).toBe(true);
    expect(writes()).toEqual([]);
  });

  it('CA6 : succès annoncé, simulation conservée', async () => {
    renderScreen();
    await simulate();
    fireEvent.click(apply());
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Montants par défaut mis à jour'));
    expect(screen.getByTestId('simulated-figure')).toBeTruthy();
    expect((await field('Loisirs')).value).toBe('50');
    expect(apply().disabled).toBe(false);
  });

  it('CA6 : échec (lecture seule, réseau) : erreur, pas de succès, simulation conservée pour réessayer', async () => {
    state.putFails = true;
    renderScreen();
    await simulate();
    fireEvent.click(apply());
    const alert = await screen.findByTestId('apply-error');
    expect(alert.textContent).toContain('pas été mis à jour');
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByTestId('simulated-figure')).toBeTruthy();
    expect((await field('Loisirs')).value).toBe('50');
    state.putFails = false;
    fireEvent.click(apply());
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    expect(screen.queryByTestId('apply-error')).toBeNull();
  });

  it('deuxième appui pendant l’envoi : bouton bloqué, une seule écriture', async () => {
    let release!: () => void;
    state.putGate = new Promise<void>((r) => (release = r));
    renderScreen();
    await simulate();
    fireEvent.click(apply());
    await waitFor(() => expect(apply().disabled).toBe(true));
    fireEvent.click(apply());
    release();
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
    expect(confirmMock).toHaveBeenCalledTimes(1);
  });

  it('CA7 : bouton en anglais, vocabulaire « montants par défaut »', async () => {
    renderScreen('en');
    await field('Loisirs');
    expect(screen.getByRole('button', { name: 'Apply to default amounts' })).toBeTruthy();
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

  describe('période suivante', () => {
    const nexts = () => calls.filter((c) => c.method === 'post' && c.url.endsWith('/what-if-next'));
    const lastBody = () => nexts().at(-1)!.body as unknown as { activeBudgets?: Array<{ categoryId: string; amount: string }>; nextBudgets?: Array<{ categoryId: string; amount: string }> };
    const goNext = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Période suivante' }));
      await screen.findByTestId('next-figures');
    };
    const goActive = () => fireEvent.click(screen.getByRole('button', { name: 'Période active' }));

    it('sans saisie : clés absentes, départ et prévu enregistrés, défauts dans les champs', async () => {
      renderScreen();
      await field('Loisirs');
      await goNext();
      expect(nexts()[0].body).toEqual({});
      expect(nbsp(screen.getByTestId('next-start-figure').textContent!)).toContain('1 200,00');
      expect(nbsp(screen.getByTestId('saved-figure').textContent!)).toContain('3 000,00');
      expect(screen.queryByTestId('simulated-figure')).toBeNull();
      await waitFor(async () => expect((await field('Loisirs')).value).toBe('80,00'));
    });

    it('catégories de la suivante tirées des défauts : un défaut sans budget sur l’active est visible, absente de la vue active ; légende de la référence', async () => {
      renderScreen();
      await field('Loisirs');
      expect(screen.queryByLabelText('Budget Vacances')).toBeNull();
      await goNext();
      await waitFor(async () => expect((await field('Vacances')).value).toBe('60,00'));
      expect(screen.getByTestId('next-saved-legend').textContent).toContain('période active telle qu’enregistrée + montants par défaut');
      await type('Vacances', '10');
      await waitFor(() => expect(lastBody().nextBudgets).toContainEqual({ categoryId: 'x1', amount: '1000' }));
      goActive();
      expect(screen.queryByLabelText('Budget Vacances')).toBeNull();
    });

    it('virement sortant à défaut négatif absent de l’active : saisie positive envoyée et appliquée en négatif', async () => {
      templateLines.push({ categoryId: 't2', name: 't2', amount: '1' });
      try {
        renderScreen();
        await field('Loisirs');
        await goNext();
        await waitFor(async () => expect((await field('Vers projet')).value).not.toBe(''));
        await type('Vers projet', '20');
        await waitFor(() => expect(lastBody().nextBudgets).toContainEqual({ categoryId: 't2', amount: '-2000' }));
        await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
        fireEvent.click(apply());
        await waitFor(() => expect(writes()).toHaveLength(1));
        expect(writes()[0].body!.items).toContainEqual({ categoryId: 't2', amount: '-2000' });
      } finally {
        templateLines.pop();
      }
    });

    it('après « Appliquer aux défauts » depuis la suivante, les défauts sont relus (what-if-next relancé)', async () => {
      renderScreen();
      await field('Loisirs');
      await goNext();
      await waitFor(async () => expect((await field('Loisirs')).value).toBe('80,00'));
      await type('Loisirs', '20');
      await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
      const before = nexts().length;
      fireEvent.click(apply());
      await waitFor(() => expect(writes()).toHaveLength(1));
      await waitFor(() => expect(nexts().length).toBeGreaterThan(before));
    });

    it('saisies de l’active envoyées en activeBudgets ; liste vide distincte d’absent ; saisies gardées au changement de vue', async () => {
      renderScreen();
      await type('Loisirs', '50');
      await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
      await goNext();
      await waitFor(() => expect(lastBody().activeBudgets).toContainEqual({ categoryId: 'e1', amount: '5000' }));
      expect(lastBody().nextBudgets).toBeUndefined();
      await waitFor(() => expect(screen.getByTestId('simulated-figure')).toBeTruthy());
      expect(nbsp(screen.getByTestId('next-start-figure').textContent!)).toContain('1 100,00');
      goActive();
      expect((await field('Loisirs')).value).toBe('50');
    });

    it('CA6 : saisies de la suivante séparées ; « Réinitialiser » n’efface que la vue affichée', async () => {
      renderScreen();
      await type('Loisirs', '50');
      await goNext();
      await waitFor(async () => expect((await field('Loisirs')).value).toBe('80,00'));
      await type('Loisirs', '20');
      await waitFor(() => expect(lastBody().nextBudgets).toContainEqual({ categoryId: 'e1', amount: '2000' }));
      fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
      expect((await field('Loisirs')).value).toBe('80,00');
      goActive();
      expect((await field('Loisirs')).value).toBe('50');
      await type('Loisirs', '70');
      goNext();
      await type('Loisirs', '30');
      fireEvent.click(screen.getByRole('button', { name: 'Période active' }));
      fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
      expect((await field('Loisirs')).value).toBe('100,00');
      goNext();
      expect((await field('Loisirs')).value).toBe('30');
    });

    it('saisies de l’active invalides : aucun départ affiché, aucune requête chiffrée', async () => {
      renderScreen();
      await type('Loisirs', 'abc');
      fireEvent.click(screen.getByRole('button', { name: 'Période suivante' }));
      await screen.findByTestId('next-active-invalid');
      expect(screen.queryByTestId('next-start-figure')).toBeNull();
      expect(nexts()).toEqual([]);
    });

    it('CA7 : « Appliquer » grisé si seule l’active est modifiée ; sinon n’écrit que les budgets de la suivante', async () => {
      renderScreen();
      await type('Loisirs', '50');
      await goNext();
      await waitFor(async () => expect((await field('Loisirs')).value).toBe('80,00'));
      expect(apply().disabled).toBe(true);
      await type('Cadeaux', '20');
      await waitFor(() => expect(apply().disabled).toBe(false));
      fireEvent.click(apply());
      await waitFor(() => expect(writes()).toHaveLength(1));
      expect(writes()[0].body).toEqual({
        items: [
          { categoryId: 'e1', amount: '8000' },
          { categoryId: 'e3', amount: '2000' },
          { categoryId: 'i1', amount: '250000' },
          { categoryId: 't1', amount: '-4000' },
        ],
      });
    });

    it('CA8 : sans fin ou sans précédente, un message et aucun chiffre', async () => {
      state.nextStatus = 'no_end_date';
      renderScreen();
      await field('Loisirs');
      fireEvent.click(screen.getByRole('button', { name: 'Période suivante' }));
      await screen.findByTestId('next-no-end-date');
      expect(screen.queryByTestId('saved-figure')).toBeNull();
      cleanup();
      state.nextStatus = 'no_previous';
      renderScreen();
      await field('Loisirs');
      fireEvent.click(screen.getByRole('button', { name: 'Période suivante' }));
      await screen.findByTestId('next-no-previous');
    });

    it('en anglais', async () => {
      renderScreen('en');
      await field('Loisirs');
      fireEvent.click(screen.getByRole('button', { name: 'Next period' }));
      await screen.findByTestId('next-figures');
      expect(screen.getByText('Starting balance')).toBeTruthy();
    });
  });
});
