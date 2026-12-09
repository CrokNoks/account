import { describe, expect, it } from 'vitest';
import { formatDateOnly, formatLongDateOnly, formatShortDate, formatShortRange, todayDateOnly, todayInBusinessZone } from './date-only';

describe('formatDateOnly', () => {
  it('uses the format of the active language', () => {
    expect(formatDateOnly('2026-10-01', 'fr')).toBe('01/10/2026');
    expect(formatDateOnly('2026-10-01', 'en')).toBe('10/01/2026');
  });

  it('reads the calendar day of an ISO string at midnight UTC', () => {
    expect(formatDateOnly('2026-10-01T00:00:00.000Z', 'fr')).toBe('01/10/2026');
  });

  it('returns unreadable values unchanged', () => {
    expect(formatDateOnly('31/02/2026', 'fr')).toBe('31/02/2026');
    expect(formatDateOnly('', 'fr')).toBe('');
  });
});

describe('todayDateOnly', () => {
  it('is the local calendar date, not the UTC one', () => {
    // Local fields on purpose: 1st November 00:30 on the machine, whatever its time zone.
    expect(todayDateOnly(new Date(2026, 10, 1, 0, 30))).toBe('2026-11-01');
    expect(todayDateOnly(new Date(2026, 9, 31, 23, 30))).toBe('2026-10-31');
  });
});

describe('formatShortDate', () => {
  const now = new Date(2026, 10, 8);

  it('écrit le jour et le mois selon la langue, sans année pour l\'année en cours', () => {
    expect(formatShortDate('2026-11-06', 'fr', now)).toBe('6 nov.');
    expect(formatShortDate('2026-11-06', 'en', now)).toBe('Nov 6');
  });

  it('lit le jour calendaire d\'une chaîne ISO à minuit UTC', () => {
    expect(formatShortDate('2026-11-06T00:00:00.000Z', 'fr', now)).toBe('6 nov.');
  });

  it('ajoute l\'année quand elle diffère de l\'année en cours', () => {
    expect(formatShortDate('2025-11-06', 'fr', now)).toBe('6 nov. 2025');
    expect(formatShortDate('2025-11-06', 'en', now)).toBe('Nov 6, 2025');
  });

  it('rend une valeur illisible telle quelle', () => {
    expect(formatShortDate('n/a', 'fr', now)).toBe('n/a');
  });
});

describe('formatShortDate : année de référence stable', () => {
  it("lit l'année en cours en UTC : serveur et navigateur ne diffèrent pas la nuit du Nouvel An, quel que soit le fuseau", () => {
    const justBeforeNewYear = new Date(Date.UTC(2026, 11, 31, 23, 30));
    const justAfterNewYear = new Date(Date.UTC(2027, 0, 1, 0, 30));
    expect(formatShortDate('2026-12-31', 'fr', justBeforeNewYear)).toBe('31 déc.');
    expect(formatShortDate('2026-12-31', 'fr', justAfterNewYear)).toBe('31 déc. 2026');
    expect(formatShortDate('2027-01-01', 'fr', justAfterNewYear)).toBe('1 janv.');
  });
});

describe('formatShortRange', () => {
  const now = new Date(2026, 10, 8);

  it('relie deux dates courtes par une flèche', () => {
    expect(formatShortRange('2026-10-25', '2026-11-24', 'fr', now)).toBe('25 oct. → 24 nov.');
    expect(formatShortRange('2026-10-25', '2026-11-24', 'en', now)).toBe('Oct 25 → Nov 24');
  });

  it('porte l\'année des bornes d\'une autre année', () => {
    expect(formatShortRange('2025-12-25', '2026-01-24', 'fr', now)).toBe('25 déc. 2025 → 24 janv.');
  });
});

describe('formatLongDateOnly', () => {
  it('writes the month in full in the language, from the calendar fields (no time zone shift)', () => {
    expect(formatLongDateOnly('2026-09-27', 'fr')).toBe('27 septembre 2026');
    expect(formatLongDateOnly('2026-09-27', 'en')).toBe('September 27, 2026');
    expect(formatLongDateOnly('2026-12-01T00:00:00.000Z', 'fr')).toBe('1 décembre 2026');
    expect(formatLongDateOnly('not a date', 'fr')).toBe('not a date');
  });
});

describe('todayInBusinessZone', () => {
  it('uses the Paris calendar day, not UTC: 23:30 UTC in winter is already the next day', () => {
    expect(todayInBusinessZone(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
  });

  it('follows summer time: 22:30 UTC in July is already the next day', () => {
    expect(todayInBusinessZone(new Date('2026-07-14T22:30:00Z'))).toBe('2026-07-15');
  });

  it('keeps the same day just before midnight in Paris', () => {
    expect(todayInBusinessZone(new Date('2026-12-09T22:59:00Z'))).toBe('2026-12-09');
  });
});
