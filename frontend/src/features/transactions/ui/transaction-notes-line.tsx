/** Petite ligne de commentaire sous le libellé ; rien n'est rendu sans commentaire (pas de ligne vide). */
export function TransactionNotesLine({ notes }: { notes: string | null | undefined }) {
  if (!notes || notes.trim() === '') return null;
  return (
    <span data-testid="transaction-notes" className="text-xs italic text-muted-foreground max-lg:line-clamp-2 lg:truncate" title={notes}>
      {notes}
    </span>
  );
}
