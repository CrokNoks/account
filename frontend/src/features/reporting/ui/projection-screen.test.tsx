import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '../../../../messages/fr.json';
import en from '../../../../messages/en.json';
import { ProjectionScreen, formatAxisTick } from './projection-screen';

const state = vi.hoisted(() => ({
  projection: undefined as unknown,
  isActive: true,
  calls: [] as Array<[string | null, string | null]>,
}));

vi.mock('@/features/accounts/model/use-account-store', () => ({
  useAccountStore: () => ({ activeAccountId: 'a1', activePeriodId: 'p1' }),
}));
vi.mock('@/features/budgets/api/use-periods', () => ({
  usePeriods: () => ({ data: [{ id: 'p1', isActive: state.isActive }] }),
}));
vi.mock('@/features/categories/api/use-categories', () => ({
  useCategories: () => ({ data: [{ id: 'cA', name: 'Courses' }] }),
}));
vi.mock('../api/use-period-projection', () => ({
  usePeriodProjection: (account: string | null, period: string | null) => {
    state.calls.push([account, period]);
    return { isLoading: false, data: state.projection };
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const show = (locale: 'fr' | 'en' = 'fr') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? fr : en}>
      <ProjectionScreen />
    </NextIntlClientProvider>,
  );
const text = (el: HTMLElement) => el.textContent!.replace(/\s/g, '');

const ok = {
  status: 'ok',
  previousPeriodId: 'p0',
  todayDay: 1,
  lastDay: 3,
  upcomingToday: '95000',
  finalBalance: '81500',
  points: [
    { day: 0, date: '2026-11-01', actual: '100000', projected: null, previous: '280000' },
    { day: 1, date: '2026-11-02', actual: '95000', projected: '95000', previous: '275000' },
    { day: 2, date: '2026-11-03', actual: null, projected: '88000', previous: '274000' },
  ],
  byCategory: [
    { categoryId: 'cA', amount: '-7000' },
    { categoryId: null, amount: '1500' },
  ],
};

describe('Projection de fin de période', () => {
  beforeEach(() => {
    state.projection = ok;
    state.isActive = true;
    state.calls = [];
  });

  it('affiche le solde final projeté et le À venir d\'aujourd\'hui (CA1)', () => {
    show();
    expect(text(screen.getByTestId('projection-final-amount'))).toBe('815,00€');
    expect(text(screen.getByTestId('projection-today'))).toContain('950,00€');
  });

  it('affiche la légende réel / projeté / précédente (CA6)', () => {
    show();
    const legend = screen.getByTestId('projection-legend').textContent!;
    expect(legend).toContain('Réel');
    expect(legend).toContain('Projeté');
    expect(legend).toContain('Période précédente');
  });

  it('liste les flux par catégorie, « Sans catégorie » pour null', () => {
    show();
    const list = screen.getByTestId('projection-categories').textContent!;
    expect(list).toContain('Courses');
    expect(list).toContain('Sans catégorie');
  });

  it('sans période précédente : message et aucune courbe (CA7)', () => {
    state.projection = { status: 'no_previous', previousPeriodId: null };
    show();
    expect(screen.getByTestId('projection-no-previous').textContent).toBe('Pas encore de période précédente pour projeter');
    expect(screen.queryByTestId('projection-legend')).toBeNull();
    expect(screen.queryByTestId('projection-final-amount')).toBeNull();
  });

  it('sans date de fin : message, aucune courbe', () => {
    state.projection = { status: 'no_end_date', previousPeriodId: 'p0' };
    show();
    expect(screen.getByTestId('projection-no-end-date')).toBeTruthy();
    expect(screen.queryByTestId('projection-legend')).toBeNull();
  });

  it('période clôturée : non proposée, aucun appel au calcul', () => {
    state.isActive = false;
    show();
    expect(screen.getByTestId('projection-closed')).toBeTruthy();
    expect(state.calls.every(([a, p]) => a === null && p === null)).toBe(true);
  });

  it('formate les graduations de l\'axe des soldes en euros compacts', () => {
    expect(formatAxisTick(100000, 'fr').replace(/\s/g, '')).toBe('1k€');
    expect(formatAxisTick(-250000, 'fr').replace(/\s/g, '')).toContain('2,5k€');
    expect(formatAxisTick(150000, 'fr').replace(/\s/g, '')).toBe('1,5k€');
    expect(formatAxisTick(100000, 'en')).toBe('€1K');
    expect(formatAxisTick(50000, 'en')).toBe('€500');
  });

  it('existe en anglais', () => {
    state.projection = { status: 'no_previous', previousPeriodId: null };
    show('en');
    expect(screen.getByTestId('projection-no-previous').textContent).toBe(en.Projection.no_previous);
  });
});
