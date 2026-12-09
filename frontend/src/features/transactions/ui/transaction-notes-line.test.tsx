import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TransactionNotesLine } from './transaction-notes-line';

describe('ligne de commentaire de la liste (CA4)', () => {
  it('affiche le commentaire', () => {
    render(<TransactionNotesLine notes="c'est ponctuel" />);
    expect(screen.getByText("c'est ponctuel")).toBeTruthy();
  });

  it.each([null, undefined, '', '   '])('sans commentaire (%j), aucune ligne', (notes) => {
    const { container } = render(<TransactionNotesLine notes={notes} />);
    expect(container.firstChild).toBeNull();
  });
});
