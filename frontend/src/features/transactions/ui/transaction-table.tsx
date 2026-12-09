'use client';

import { TransactionNotesLine } from './transaction-notes-line';
import { tintedBadgeStyle } from '@/shared/lib/badge-color';

import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from '@/components/ui/badge';
import { Button } from "@/components/ui/button";
import { CheckCircle2, Circle, Pencil, Trash2, Repeat } from 'lucide-react';
import { groupByDay } from '../model/group-by-day';
import { DayHeading } from './day-heading';
import { Fragment } from 'react';
import { usePresentAmount } from '@/features/reporting/lib/signed-amount';
import { cn } from "@/lib/utils";
import { AnomalyBadges } from './anomaly-badges';
import { OperationStateLabel } from './operation-state-label';
import { operationState } from '../model/operation-state';
import { AnomalyMark } from '../model/anomaly-marks';
import { Transaction } from '../model/types';
import { Category } from '@/features/categories/model/types';
import { Tag } from '@/features/tags/model/types';
import { useTranslations } from 'next-intl';

interface TransactionTableProps {
  transactions: Transaction[];
  categories?: Category[];
  tags?: Tag[];
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onEdit: (transaction: Transaction) => void;
  onDelete: (id: string) => void;
  /** Pointer ou dépointer, selon l'état de la ligne. */
  onTogglePointage: (transaction: Transaction) => void;
  onMakeRecurring?: (transaction: Transaction) => void;
  onTagClick: (tagId: string) => void;
  compact?: boolean;
  isUpdating?: boolean;
  /** Marques d'anomalie par identifiant de transaction. */
  anomalyMarks?: Record<string, AnomalyMark[]>;
  t: ReturnType<typeof useTranslations>; // Translation function
}

export function TransactionTable({
  transactions,
  categories,
  tags,
  selectedIds,
  onToggleSelect,
  onEdit,
  onDelete,
  onTogglePointage,
  onMakeRecurring,
  onTagClick,
  compact,
  isUpdating,
  anomalyMarks,
  t
}: TransactionTableProps) {
  const present = usePresentAmount();
  const days = groupByDay(transactions);
  return (
    <div className="hidden lg:block border rounded-xl overflow-hidden bg-card shadow-sm">
      <Table>
        <TableHeader>
          <TableRow>
            {!compact && <TableHead className="w-[40px]"></TableHead>}
            <TableHead className="w-[50px]"></TableHead>
            <TableHead className="min-w-[200px] max-w-[400px]">{t('fields.description')}</TableHead>
            <TableHead className="w-[180px]">{t('fields.category')}</TableHead>
            <TableHead className="text-right w-[150px]">{t('fields.amount')}</TableHead>
            <TableHead className="w-[120px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {transactions.length === 0 ? (
            <TableRow>
              <TableCell colSpan={compact ? 5 : 6} className="h-32 text-center text-muted-foreground">
                {t('empty')}
              </TableCell>
            </TableRow>
          ) : (
            days.map((day, dayIndex) => (
              <Fragment key={`${day.date}-${dayIndex}`}>
              <TableRow data-testid="day-row" className="bg-muted/30 hover:bg-muted/30">
                <TableCell colSpan={compact ? 5 : 6} className="py-2">
                  <DayHeading date={day.date} />
                </TableCell>
              </TableRow>
              {day.rows.map((transaction) => (
              <TableRow 
                key={transaction.id} 
                className={cn(
                  "group cursor-pointer",
                  operationState(transaction) === 'a_venir' && "bg-muted/20 opacity-80",
                  selectedIds.includes(transaction.id) && "bg-primary/5"
                )}
                onClick={() => selectedIds.length > 0 ? onToggleSelect(transaction.id) : onEdit(transaction)}
              >
                {!compact && (
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox 
                      checked={selectedIds.includes(transaction.id)} 
                      onCheckedChange={() => onToggleSelect(transaction.id)}
                    />
                  </TableCell>
                )}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <button 
                    onClick={() => onTogglePointage(transaction)}
                    disabled={isUpdating}
                    aria-label={operationState(transaction) === 'pointee' ? t('unpoint') : t('point')}
                    className="hover:scale-110 transition-transform"
                  >
                    {operationState(transaction) === 'pointee' ? (
                      <CheckCircle2 className="w-5 h-5 text-green-500 fill-green-500/10" />
                    ) : (
                      <Circle className="w-5 h-5 text-muted-foreground/30" />
                    )}
                  </button>
                </TableCell>
                <TableCell className="max-w-[400px]">
                  <div className="truncate max-w-full" title={transaction.description}>
                    <div className="flex flex-col gap-1">
                      <span className="truncate font-bold">{transaction.description}</span>
                      <TransactionNotesLine notes={transaction.notes} />
                      <div className="flex gap-1 flex-wrap">
                        <AnomalyBadges marks={anomalyMarks?.[transaction.id]} t={t} />
                        {transaction.tagIds?.map(tagId => {
                          const tag = tags?.find(t => t.id === tagId);
                          return (
                            <Badge 
                              key={tagId} 
                              variant="secondary" 
                              className="h-4 max-lg:h-5 px-1 text-[9px] max-lg:text-xs py-0 font-normal text-foreground cursor-pointer hover:brightness-90 transition-all"
                              style={tintedBadgeStyle(tag?.color)}
                              onClick={(e) => {
                                e.stopPropagation();
                                onTagClick(tagId);
                              }}
                            >
                              {tag?.name || t('tag_fallback')}
                            </Badge>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="truncate max-w-full">
                    {transaction.categoryId ? (
                      <Badge variant="outline" className="gap-1.5 text-foreground" style={tintedBadgeStyle(categories?.find(c => c.id === transaction.categoryId)?.color)}>
                        <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: categories?.find(c => c.id === transaction.categoryId)?.color }} />
                        {categories?.find(c => c.id === transaction.categoryId)?.name}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground/50">-</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className={cn(
                  "text-right font-black tracking-tight",
                  present(transaction.amount, 'flow').className
                )}>
                  <div className="flex flex-col items-end gap-0.5">
                    {present(transaction.amount, 'flow').text}
                    <OperationStateLabel state={operationState(transaction)} t={t} />
                  </div>
                </TableCell>
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {!compact && onMakeRecurring && (
                      <Button variant="ghost" size="icon-xs" onClick={() => onMakeRecurring(transaction)} title={t('make_recurring')}>
                        <Repeat className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon-xs" onClick={() => onEdit(transaction)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon-xs" className="text-destructive" onClick={() => onDelete(transaction.id)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
              ))}
              </Fragment>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
