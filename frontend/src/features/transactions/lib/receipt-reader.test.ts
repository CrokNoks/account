import { describe, expect, it } from 'vitest';
import { parseReceiptText } from './receipt-reader';

const TODAY = '2026-12-17';
const parse = (text: string) => parseReceiptText(text, TODAY);
const NONE = { amountCents: null, date: null, merchant: null };

describe('parseReceiptText', () => {
  it('reads a complete ticket as an expense in integer cents', () => {
    const text = ['CARREFOUR MARKET', '12 RUE DE LA PAIX', 'CARTE BANCAIRE', 'MONTANT 12,50 EUR', '17/12/2026 12:34:56'].join('\n');
    expect(parse(text)).toEqual({ amountCents: '-1250', date: '2026-12-17', merchant: 'CARREFOUR MARKET' });
  });

  describe('amount', () => {
    it('reads a thousands separator', () => {
      expect(parse('TOTAL 1 234,56').amountCents).toBe('-123456');
      expect(parse('TOTAL 1.234,56 EUR').amountCents).toBe('-123456');
    });
    it('ignores card number, time, terminal, transaction and authorisation numbers', () => {
      const text = 'XXXX XXXX XXXX 1234\n12:34:56\nTERM 004512\nTRANS 778899\nAUTO 123456\nMONTANT 8,90';
      expect(parse(text).amountCents).toBe('-890');
    });
    it('falls back on a 2-decimals number next to EUR or the euro sign', () => {
      expect(parse('45,00 EUR').amountCents).toBe('-4500');
      expect(parse('EUR 45,00').amountCents).toBe('-4500');
      expect(parse('€ 45,00').amountCents).toBe('-4500');
      expect(parse('45.00€').amountCents).toBe('-4500');
    });
    it('prefers the MONTANT/TOTAL line over another number next to EUR', () => {
      expect(parse('REMISE 2,00 EUR\nTOTAL 20,00').amountCents).toBe('-2000');
    });
    it('takes the first of several TOTAL lines', () => {
      expect(parse('TOTAL 10,00\nTOTAL 12,00').amountCents).toBe('-1000');
    });
    it('reads the number on the line after the label', () => {
      expect(parse('MONTANT\n23,40 EUR').amountCents).toBe('-2340');
    });
    it('is case and accent insensitive', () => {
      expect(parse('Montant : 3,20').amountCents).toBe('-320');
    });
    it('ignores SOUS-TOTAL lines and reads the TOTAL', () => {
      expect(parse('SOUS-TOTAL 20,00\nREMISE 2,00\nTOTAL 18,00').amountCents).toBe('-1800');
      expect(parse('SOUS TOTAL 20,00\nTOTAL 18,00').amountCents).toBe('-1800');
    });
    it('never guesses: no label, no currency, or not 2 decimals gives null', () => {
      expect(parse('12 EUR').amountCents).toBeNull();
      expect(parse('MONTANT 12,505').amountCents).toBeNull();
      expect(parse('ARTICLE 12,50\nQTE 2').amountCents).toBeNull();
    });
    it('accepts the maximum entry amount and refuses one cent more', () => {
      expect(parse('MONTANT 9999999999,99 EUR').amountCents).toBe('-999999999999');
      expect(parse('MONTANT 10000000000,00 EUR').amountCents).toBeNull();
    });
    it('reads the amount on an A PAYER line rather than a number next to EUR', () => {
      expect(parse('REMISE 2,00 EUR\nA PAYER 7,00').amountCents).toBe('-700');
    });
    it('refuses zero and absurd amounts', () => {
      expect(parse('MONTANT 0,00 EUR').amountCents).toBeNull();
      expect(parse('MONTANT 99999999999,00 EUR').amountCents).toBeNull();
    });
  });

  describe('sign', () => {
    it.each(['ANNULATION', 'REMBOURSEMENT', 'CREDIT', 'Remboursément', 'AVOIR'])('%s is a positive amount', (word) => {
      expect(parse(`${word}\nMONTANT 12,50 EUR`).amountCents).toBe('1250');
    });
    it('DEBIT is an expense even if CREDIT appears elsewhere (CREDIT AGRICOLE)', () => {
      expect(parse('CREDIT AGRICOLE\nDEBIT\nMONTANT 12,50 EUR').amountCents).toBe('-1250');
    });
    it('ANNULATION or REMBOURSEMENT wins over DEBIT', () => {
      expect(parse('ANNULATION\nDEBIT\nMONTANT 12,50 EUR').amountCents).toBe('1250');
      expect(parse('REMBOURSEMENT DEBIT\nMONTANT 12,50 EUR').amountCents).toBe('1250');
    });
    it('is a negative amount otherwise', () => {
      expect(parse('MONTANT 12,50 EUR').amountCents).toBe('-1250');
    });
  });

  describe('date', () => {
    it.each([
      ['17/12/26', '2026-12-17'],
      ['17/12/2026', '2026-12-17'],
      ['03.04.25', '2025-04-03'],
      ['03-04-2025', '2025-04-03'],
      ['1/2/2026', '2026-02-01'],
    ])('reads %s', (raw, iso) => {
      expect(parse(`LE ${raw} A 10:00`).date).toBe(iso);
    });
    it('refuses impossible dates, keeps looking for a valid one', () => {
      expect(parse('31/02/2026').date).toBeNull();
      expect(parse('32/13/2026').date).toBeNull();
      expect(parse('31/02/2026 puis 03/04/2026').date).toBe('2026-04-03');
      expect(parse('29/02/2024').date).toBe('2024-02-29');
      expect(parse('29/02/2025').date).toBeNull();
    });
    it('refuses a future date (misread digits)', () => {
      expect(parse('18/12/2026').date).toBeNull();
      expect(parse('17/12/2026').date).toBe('2026-12-17');
    });
    it('does not take an amount for a date', () => {
      expect(parse('MONTANT 12.50').date).toBeNull();
    });
  });

  describe('merchant', () => {
    it('skips noise lines and lines of digits', () => {
      const text = ['CARTE BANCAIRE', 'TICKET CLIENT', 'A CONSERVER', '0123456789', 'CB', 'Boulangerie  Dupont', 'MONTANT 2,10'].join('\n');
      expect(parse(text).merchant).toBe('Boulangerie Dupont');
    });
    it('skips masked card, date, time, amount and phone lines', () => {
      const text = 'XXXX XXXX XXXX 1234\n17/12/2026\n12:34:56\n12,50 EUR\nTEL 01 02 03 04 05\nLE PETIT BISTROT';
      expect(parse(text).merchant).toBe('LE PETIT BISTROT');
    });
    it('is null when nothing is significant', () => {
      expect(parse('CARTE BANCAIRE\n12345\n***').merchant).toBeNull();
    });
    it('is cut to 100 characters', () => {
      expect(parse('A'.repeat(150)).merchant).toBe('A'.repeat(100));
    });
  });

  describe('unreadable text', () => {
    it.each(['', '   \n  ', '###', '\u00e9\u00e9'])('gives three nulls for %j', (text) => {
      expect(parse(text)).toEqual(NONE);
    });
    it('keeps fields independent', () => {
      expect(parse('MONTANT 5,00')).toEqual({ amountCents: '-500', date: null, merchant: null });
    });
  });
});
