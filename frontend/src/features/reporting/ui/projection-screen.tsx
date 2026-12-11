'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useFormatCurrency } from '@/shared/lib/use-format-currency';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { usePeriods } from '@/features/budgets/api/use-periods';
import { useCategories } from '@/features/categories/api/use-categories';
import { formatShortDate } from '@/shared/lib/date-only';
import { formatCurrency } from '@/shared/lib/format';
import { useLocale, useTranslations } from 'next-intl';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePeriodProjection } from '../api/use-period-projection';
import type { PeriodProjectionPoint } from '../model/types';

const ACTUAL_COLOR = 'var(--color-primary, #6366f1)';
const PREVIOUS_COLOR = '#94a3b8';

/** Position tracée (nombre) ; le texte des montants vient toujours des centimes en chaîne. */
const plot = (cents: string | null) => (cents === null ? null : Number(cents));

/** Graduation de l'axe des soldes : euros compacts sans décimales (« 1 k€ »), à partir des centimes. */
export function formatAxisTick(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : locale, {
    style: 'currency',
    currency: 'EUR',
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(cents / 100);
}

/**
 * Projection de fin de période : réel en trait continu jusqu'à aujourd'hui, projection en pointillé de la même
 * couleur, période précédente en pointillé d'une autre couleur. Le calcul est fait côté serveur.
 */
export function ProjectionScreen() {
  const t = useTranslations('Projection');
  const locale = useLocale();
  const formatCurrencyLocale = useFormatCurrency();
  const { activeAccountId, activePeriodId } = useAccountStore();
  const { data: periods } = usePeriods(activeAccountId);
  const { data: categories } = useCategories(activeAccountId);
  const closed = !!periods?.find((p) => p.id === activePeriodId && !p.isActive);
  const { data: projection, isLoading } = usePeriodProjection(closed ? null : activeAccountId, closed ? null : activePeriodId);

  if (closed) return <p data-testid="projection-closed" className="text-sm text-muted-foreground italic">{t('closed')}</p>;
  if (isLoading || !projection) return <div className="h-64 bg-muted animate-pulse rounded-xl border-2" />;
  if (projection.status === 'no_previous') {
    return <p data-testid="projection-no-previous" className="text-sm text-muted-foreground italic">{t('no_previous')}</p>;
  }
  if (projection.status === 'no_end_date') {
    return <p data-testid="projection-no-end-date" className="text-sm text-muted-foreground italic">{t('no_end_date')}</p>;
  }

  const data = projection.points.map((p: PeriodProjectionPoint) => ({
    day: p.day,
    date: p.date,
    actual: plot(p.actual),
    projected: plot(p.projected),
    previous: plot(p.previous),
    cents: { actual: p.actual, projected: p.projected, previous: p.previous },
  }));
  const dateOf = (day: number) => {
    const date = data.find((p) => p.day === day)?.date;
    return date ? formatShortDate(date, locale) : String(day);
  };
  const categoryName = (id: string | null) =>
    id === null ? t('uncategorized') : (categories?.find((c) => c.id === id)?.name ?? id);
  const labels = { actual: t('actual'), projected: t('projected'), previous: t('previous') } as const;

  return (
    <div className="flex flex-col gap-4">
      <Card data-testid="projection-final" className="border-2 shadow-sm">
        <CardHeader className="bg-muted/10 pb-3">
          <CardTitle className="text-base font-semibold">{t('title')}</CardTitle>
        </CardHeader>
        <CardContent className="pt-3 flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{t('final')}</p>
          <p data-testid="projection-final-amount" className="text-2xl font-bold">
            {formatCurrencyLocale(BigInt(projection.finalBalance))}
          </p>
          <p data-testid="projection-today" className="text-xs text-muted-foreground">
            {t('today')} : {formatCurrencyLocale(BigInt(projection.upcomingToday))}
          </p>
        </CardContent>
      </Card>

      <Card className="border-2 shadow-sm overflow-hidden">
        <CardContent className="pt-4 flex flex-col gap-2">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tickFormatter={dateOf} tick={{ fontSize: 10 }} padding={{ left: 20, right: 20 }} />
                <YAxis domain={['auto', 'auto']} width={56} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatAxisTick(v, locale)} />
                <Tooltip
                  formatter={(_value, name, item) => {
                    const key = name as keyof typeof labels;
                    const cents = (item.payload as (typeof data)[number]).cents[key];
                    return [cents === null ? '' : formatCurrency(BigInt(cents), locale), labels[key]];
                  }}
                  labelFormatter={(day) => t('day', { day: String(day) })}
                />
                <Line type="monotone" dataKey="previous" stroke={PREVIOUS_COLOR} strokeWidth={2} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="projected" stroke={ACTUAL_COLOR} strokeWidth={2} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="actual" stroke={ACTUAL_COLOR} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <ul data-testid="projection-legend" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-0.5 w-4 bg-primary" />
              {t('actual')}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block w-4 border-t-2 border-dashed border-primary" />
              {t('projected')}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block w-4 border-t-2 border-dashed border-slate-400" />
              {t('previous')}
            </li>
          </ul>
        </CardContent>
      </Card>

      {projection.byCategory.length > 0 && (
        <Card className="border-2 shadow-sm">
          <CardHeader className="bg-muted/10 pb-3">
            <CardTitle className="text-base font-semibold">{t('by_category')}</CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            <ul data-testid="projection-categories" className="flex flex-col gap-1 text-sm">
              {projection.byCategory.map((c) => (
                <li key={c.categoryId ?? 'none'} className="flex justify-between gap-2">
                  <span>{categoryName(c.categoryId)}</span>
                  <span className="font-medium">{formatCurrencyLocale(BigInt(c.amount))}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
