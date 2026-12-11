'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent } from '@/components/ui/card';
import { formatShortDate } from '@/shared/lib/date-only';
import { formatCurrency } from '@/shared/lib/format';
import { formatAxisTick } from '@/features/reporting/ui/projection-screen';
import type { WhatIfCurve as WhatIfCurveData } from '@/features/reporting/model/types';

const SAVED_COLOR = '#94a3b8';
const SIMULATED_COLOR = 'var(--color-primary, #6366f1)';

/**
 * Courbe du solde À venir jour par jour. Lecture seule : l'API calcule tout, on ne fait qu'afficher.
 * Le point bas est écrit en texte (lisible sans survol, sur téléphone).
 */
export function WhatIfCurve({ curve, stale }: { curve: WhatIfCurveData | undefined; stale?: boolean }) {
  const t = useTranslations('WhatIfScreen');
  const locale = useLocale();
  if (!curve) return <div data-testid="curve-loading" className="h-64 animate-pulse rounded-xl bg-muted" />;
  if (curve.status === 'no_end_date') {
    return <p data-testid="curve-no-end-date" className="text-sm italic text-muted-foreground">{t('curve_no_end_date')}</p>;
  }
  if (curve.status === 'no_previous') {
    return <p data-testid="curve-no-previous" className="text-sm italic text-muted-foreground">{t('curve_no_previous')}</p>;
  }
  const saved = curve.saved;
  if (curve.status !== 'ok' || !saved) return null;
  const simulated = curve.simulated ?? null;

  const money = (cents: string) => formatCurrency(BigInt(cents), locale);
  const date = (d: string) => formatShortDate(d, locale);
  const data = saved.points.map((p, i) => ({
    date: p.date,
    saved: Number(p.balance),
    simulated: simulated?.points[i] ? Number(simulated.points[i].balance) : undefined,
    cents: { saved: p.balance, simulated: simulated?.points[i]?.balance },
  }));
  const labels = { saved: t('curve_saved'), simulated: t('curve_simulated') } as const;
  const gap = simulated ? BigInt(simulated.lowest.balance) - BigInt(saved.lowest.balance) : null;
  const gapText = gap === null ? '' : `${gap > BigInt(0) ? '+' : ''}${money(gap.toString())}`;

  return (
    <Card data-testid="what-if-curve" className={`overflow-hidden border-2 shadow-sm ${stale ? 'opacity-60' : ''}`}>
      <CardContent className="flex flex-col gap-2 pt-4">
        <h3 className="text-sm font-semibold">{t('curve_title')}</h3>
        <div className="h-56 w-full sm:h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" tickFormatter={date} tick={{ fontSize: 10 }} padding={{ left: 20, right: 20 }} minTickGap={24} />
              <YAxis domain={['auto', 'auto']} width={56} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatAxisTick(v, locale)} />
              <Tooltip
                formatter={(_v, name, item) => {
                  const key = name as keyof typeof labels;
                  const cents = (item.payload as (typeof data)[number]).cents[key];
                  return [cents ? money(cents) : '', labels[key]];
                }}
                labelFormatter={(d) => date(String(d))}
              />
              <Line type="monotone" dataKey="saved" stroke={SAVED_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
              {simulated && <Line type="monotone" dataKey="simulated" stroke={SIMULATED_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />}
              <ReferenceDot x={(simulated ?? saved).lowest.date} y={Number((simulated ?? saved).lowest.balance)} r={4} fill={simulated ? SIMULATED_COLOR : SAVED_COLOR} stroke="none" />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0.5 w-4" style={{ background: SAVED_COLOR }} />
            {t('curve_saved')}
          </li>
          {simulated && (
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-0.5 w-4 bg-primary" />
              {t('curve_simulated')}
            </li>
          )}
        </ul>
        <div data-testid="curve-lowest" className="flex flex-col gap-0.5 text-sm">
          <p data-testid="curve-lowest-saved">
            {t('curve_lowest_saved', { amount: money(saved.lowest.balance), date: date(saved.lowest.date) })}
          </p>
          {simulated && (
            <p data-testid="curve-lowest-simulated" className="font-medium">
              {t('curve_lowest_simulated', { amount: money(simulated.lowest.balance), date: date(simulated.lowest.date) })}
              {' · '}
              <span data-testid="curve-lowest-gap">{gap === BigInt(0) ? t('curve_same_lowest') : t('curve_lowest_gap', { amount: gapText })}</span>
              {simulated.lowest.date !== saved.lowest.date && (
                <span data-testid="curve-lowest-day">{' · '}{t('curve_lowest_day', { date: date(saved.lowest.date) })}</span>
              )}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
