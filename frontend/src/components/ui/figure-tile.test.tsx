import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FigureTile } from './figure-tile';

describe('FigureTile', () => {
  it('applique le style commun au libellé et au montant, avec le testId', () => {
    render(<FigureTile testId="t" label="En banque" value="12,00 €" amountClassName="text-warn" />);
    const tile = screen.getByTestId('t');
    const label = screen.getByText('En banque');
    const amount = tile.querySelector('[data-amount]')!;
    for (const c of ['text-sm', 'font-medium', 'text-muted-foreground']) expect(label.className).toContain(c);
    for (const c of ['text-2xl', 'lg:text-lg', 'font-black', 'tracking-tight', 'tabular-nums', 'whitespace-nowrap', 'text-warn']) {
      expect(amount.className).toContain(c);
    }
    expect(amount.textContent).toBe('12,00 €');
  });

  it('affiche un sous-texte optionnel et une icône dans le libellé', () => {
    render(<FigureTile testId="t" label={<span data-testid="icon">i</span>} value="3" subtext="2 à pointer" />);
    expect(screen.getByText('2 à pointer')).toBeTruthy();
    expect(screen.getByTestId('icon')).toBeTruthy();
  });

  it("n'ajoute pas de sous-texte quand il n'est pas fourni", () => {
    render(<FigureTile testId="t" label="x" value="3" />);
    expect(screen.getByTestId('t').querySelectorAll('p').length).toBe(2);
  });
});
