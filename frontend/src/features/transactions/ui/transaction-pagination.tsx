'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';
import { pageNumbers } from '../model/page-numbers';

interface TransactionPaginationProps {
  meta: { page: number; total: number; totalPages: number };
  setPage: (update: (page: number) => number) => void;
  /** Numéro de page choisi directement. */
  goToPage: (page: number) => void;
}

export function TransactionPagination({ meta, setPage, goToPage }: TransactionPaginationProps) {
  const t = useTranslations('Transactions');
  const tc = useTranslations('Common');

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between px-4 py-4 border-t bg-muted/5 rounded-b-xl mt-4 gap-4">
      <div className="flex items-center gap-6">
        <div className="text-[10px] max-lg:text-xs font-bold text-muted-foreground uppercase tracking-widest whitespace-nowrap">
          {meta.total} {t('title').toLowerCase()}
        </div>
      </div>

      <Pagination aria-label={t('pagination')} className="mx-0 w-auto">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              label={tc('back')}
              className={cn("h-8 text-[10px] max-lg:text-xs font-bold uppercase tracking-widest cursor-pointer", meta.page === 1 && "pointer-events-none opacity-50")}
              onClick={(e) => { e.preventDefault(); setPage(p => Math.max(1, p - 1)); }}
            />
          </PaginationItem>
          {pageNumbers(meta.page, meta.totalPages).map((p, i) => (
            <PaginationItem key={i}>
              {p === 'ellipsis' ? <PaginationEllipsis label={t('more_pages')} /> : (
                <PaginationLink
                  className="h-8 w-8 text-xs font-bold cursor-pointer"
                  isActive={p === meta.page}
                  onClick={(e) => { e.preventDefault(); goToPage(p); }}
                >
                  {p}
                </PaginationLink>
              )}
            </PaginationItem>
          ))}
          <PaginationItem>
            <PaginationNext
              label={tc('next')}
              className={cn("h-8 text-[10px] max-lg:text-xs font-bold uppercase tracking-widest cursor-pointer", (meta.page === meta.totalPages || meta.totalPages === 0) && "pointer-events-none opacity-50")}
              onClick={(e) => { e.preventDefault(); setPage(p => Math.min(meta.totalPages, p + 1)); }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}
