import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface FigureTileProps {
  label: ReactNode;
  value: ReactNode;
  /** Couleur du montant (ex. `present(...).className`). */
  amountClassName?: string;
  testId?: string;
  subtext?: ReactNode;
  className?: string;
  /** Attributs supplémentaires posés sur le montant (ex. data-testid, data-stale). */
  amountProps?: Record<string, string | boolean | undefined>;
}

/** Tuile « libellé + chiffre » commune : même style sur Aujourd'hui, Opérations, tiroir d'étiquette et calendrier. */
export function FigureTile({ label, value, amountClassName, testId, subtext, className, amountProps }: FigureTileProps) {
  return (
    <div data-testid={testId} className={cn('min-w-0', className)}>
      <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">{label}</p>
      <p data-amount {...amountProps} className={cn('text-2xl lg:text-lg font-black tracking-tight tabular-nums whitespace-nowrap', amountClassName)}>
        {value}
      </p>
      {subtext != null && <p className="text-xs text-muted-foreground">{subtext}</p>}
    </div>
  );
}
