import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import fr from '../../../../messages/fr.json';
import en from '../../../../messages/en.json';
import type { WhatIfCurve as Curve } from '@/features/reporting/model/types';
import { WhatIfCurve } from './what-if-curve';

afterEach(cleanup);
const txt = (id: string) => screen.getByTestId(id).textContent!.replace(/[\u00a0\u202f]/g, ' ');

const line = (bal: string, date: string) => ({
  points: [
    { date: '2026-11-10', balance: '200000' },
    { date: '2026-11-11', balance: bal },
  ],
  lowest: { date, balance: bal },
});
const renderCurve = (curve: Curve | undefined, locale: 'fr' | 'en' = 'fr') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'fr' ? fr : en}>
      <WhatIfCurve curve={curve} />
    </NextIntlClientProvider>,
  );

describe('WhatIfCurve', () => {
  it('shows only the saved lowest point when nothing is simulated', () => {
    renderCurve({ status: 'ok', saved: line('188000', '2026-11-11'), simulated: null });
    expect(txt('curve-lowest-saved')).toContain('1 880,00');
    expect(screen.queryByTestId('curve-lowest-simulated')).toBeNull();
  });

  it('compares the simulated lowest point with the saved one (amount gap and day when different)', () => {
    renderCurve({ status: 'ok', saved: line('188000', '2026-11-11'), simulated: line('180000', '2026-11-10') });
    expect(txt('curve-lowest-simulated')).toContain('1 800,00');
    expect(txt('curve-lowest-gap')).toContain('80,00');
    expect(screen.getByTestId('curve-lowest-day')).toBeTruthy();
  });

  it('says the lowest point is the same, without a day, when identical', () => {
    renderCurve({ status: 'ok', saved: line('188000', '2026-11-11'), simulated: line('188000', '2026-11-11') });
    expect(txt('curve-lowest-gap')).toBe(fr.WhatIfScreen.curve_same_lowest);
    expect(screen.queryByTestId('curve-lowest-day')).toBeNull();
  });

  it('replaces the curve by a message that says why', () => {
    renderCurve({ status: 'no_end_date' });
    expect(screen.getByTestId('curve-no-end-date').textContent).toBe(fr.WhatIfScreen.curve_no_end_date);
    cleanup();
    renderCurve({ status: 'no_previous' }, 'en');
    expect(screen.getByTestId('curve-no-previous').textContent).toBe(en.WhatIfScreen.curve_no_previous);
  });

  it('labels the lowest point as « with your budgets » in English too', () => {
    renderCurve({ status: 'ok', saved: line('188000', '2026-11-11'), simulated: null }, 'en');
    expect(txt('curve-lowest-saved')).toContain('Lowest point with your saved budgets');
  });
});
