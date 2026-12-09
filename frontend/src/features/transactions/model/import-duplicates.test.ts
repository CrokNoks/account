import { describe, expect, it } from 'vitest';
import {
  comparableLabel,
  dayNumber,
  markImportRows,
  windowForRows,
  type ExistingTransaction,
  type ImportRowToCompare,
} from './import-duplicates';

const row = (id: string, date: string, description: string, amount: string, invalid = false): ImportRowToCompare => ({
  id,
  date,
  description,
  amount,
  invalid,
});
const tx = (id: string, date: string, description: string, amount: string, pending = false): ExistingTransaction => ({
  id,
  date,
  description,
  amount,
  pending,
});

const excludedIds = (marks: ReturnType<typeof markImportRows>) =>
  Object.entries(marks)
    .filter(([, m]) => m.duplicateOf)
    .map(([id]) => id);

describe('comparableLabel', () => {
  it('réduit les espaces, passe en minuscules et retire les accents, rien d autre', () => {
    expect(comparableLabel('  CB  Café Paul ')).toBe('cb cafe paul');
    expect(comparableLabel('CB CAFE PAUL 12/11')).not.toBe(comparableLabel('CB CAFE PAUL'));
  });
});

describe('dayNumber', () => {
  it('compte des jours calendaires sans fuseau, y compris autour du changement d heure', () => {
    expect(dayNumber('2026-03-29') - dayNumber('2026-03-28')).toBe(1);
    expect(dayNumber('2026-10-25') - dayNumber('2026-10-24')).toBe(1);
    expect(dayNumber('2027-01-01') - dayNumber('2026-12-31')).toBe(1);
    expect(dayNumber('2026-03-01T00:00:00.000Z')).toBe(dayNumber('2026-03-01'));
  });
});

describe('markImportRows : décompte des occurrences (règle critique)', () => {
  const cafe = (id: string) => row(id, '2026-11-10', 'Café', '-250');
  const baseCafe = (id: string) => tx(id, '2026-11-10', 'café', '-250');

  it('2 lignes au relevé, 1 en base : une seule décochée, la première du fichier', () => {
    const marks = markImportRows([cafe('a'), cafe('b')], [baseCafe('t1')]);
    expect(excludedIds(marks)).toEqual(['a']);
  });

  it('2 au relevé, 2 en base : les deux décochées', () => {
    const marks = markImportRows([cafe('a'), cafe('b')], [baseCafe('t1'), baseCafe('t2')]);
    expect(excludedIds(marks)).toEqual(['a', 'b']);
  });

  it('1 au relevé, 2 en base : elle est décochée', () => {
    expect(excludedIds(markImportRows([cafe('a')], [baseCafe('t1'), baseCafe('t2')]))).toEqual(['a']);
  });

  it('2 au relevé, 0 en base : rien n est décoché', () => {
    expect(markImportRows([cafe('a'), cafe('b')], [])).toEqual({});
  });

  it('renvoie la transaction trouvée (date, libellé)', () => {
    const marks = markImportRows([cafe('a')], [tx('t1', '2026-11-10T00:00:00.000Z', 'CAFÉ', '-250')]);
    expect(marks.a.duplicateOf).toEqual({ date: '2026-11-10T00:00:00.000Z', description: 'CAFÉ' });
  });

  it('ignore les pending de la base', () => {
    expect(markImportRows([cafe('a')], [tx('t1', '2026-11-10', 'Café', '-250', true)])).toEqual({});
  });

  it('exige la même date, le même montant et le même libellé comparé', () => {
    const base = [
      tx('t1', '2026-11-11', 'Café', '-250'),
      tx('t2', '2026-11-10', 'Café', '-251'),
      tx('t3', '2026-11-10', 'Café Paul', '-250'),
    ];
    expect(excludedIds(markImportRows([cafe('a')], base))).toEqual([]);
  });

  it('ne compare jamais une ligne illisible, et elle ne consomme rien', () => {
    const marks = markImportRows([row('bad', '2026-11-10', 'Café', '', true), cafe('a')], [baseCafe('t1')]);
    expect(marks.bad).toBeUndefined();
    expect(excludedIds(marks)).toEqual(['a']);
  });

  it('ne lit que les transactions données : sans base (autre compte), rien n est marqué', () => {
    expect(markImportRows([cafe('a')], [])).toEqual({});
  });
});

describe('markImportRows : lignes proches', () => {
  const manual = tx('t1', '2026-11-25', 'Boulangerie', '-850');

  it('signale sans décocher : même montant, 1 jour d écart, autre libellé', () => {
    const marks = markImportRows([row('a', '2026-11-26', 'CB BOULANGERIE PAUL', '-850')], [manual]);
    expect(marks.a.nearOf).toEqual({ date: '2026-11-25', description: 'Boulangerie' });
    expect(marks.a.duplicateOf).toBeUndefined();
  });

  it('accepte 1 à 3 jours, refuse 0 (autre libellé) et 4 jours', () => {
    const near = (date: string) => markImportRows([row('a', date, 'Autre', '-850')], [manual]).a?.nearOf;
    expect(near('2026-11-28')).toBeDefined();
    expect(near('2026-11-22')).toBeDefined();
    expect(near('2026-11-29')).toBeUndefined();
    expect(near('2026-11-21')).toBeUndefined();
    expect(near('2026-11-25')).toBeUndefined();
  });

  it('même libellé à un autre jour : proche', () => {
    const marks = markImportRows([row('a', '2026-11-27', 'Boulangerie', '-850')], [manual]);
    expect(marks.a.nearOf).toBeDefined();
  });

  it('le montant doit être identique', () => {
    expect(markImportRows([row('a', '2026-11-26', 'Boulangerie', '-851')], [manual])).toEqual({});
  });

  it('ignore les pending et choisit l écart le plus petit', () => {
    const marks = markImportRows(
      [row('a', '2026-11-26', 'X', '-850')],
      [tx('p', '2026-11-26', 'Y', '-850', true), tx('far', '2026-11-23', 'Far', '-850'), manual],
    );
    expect(marks.a.nearOf?.description).toBe('Boulangerie');
  });

  it('une ligne appariée à une identique n est jamais signalée proche de cette transaction', () => {
    const marks = markImportRows(
      [row('a', '2026-11-25', 'Boulangerie', '-850')],
      [manual, tx('t2', '2026-11-26', 'Boulangerie', '-850')],
    );
    expect(marks.a.duplicateOf?.date).toBe('2026-11-25');
    expect(marks.a.nearOf).toBeUndefined();
  });

  it('une transaction déjà prise par une identique n est pas proposée comme proche d une autre ligne', () => {
    const marks = markImportRows(
      [row('a', '2026-11-25', 'Boulangerie', '-850'), row('b', '2026-11-26', 'Boulangerie', '-850')],
      [manual],
    );
    expect(marks.a.duplicateOf).toBeDefined();
    expect(marks.b).toBeUndefined();
  });
});

describe('markImportRows : saisies vocales non rapprochées (CA8)', () => {
  const voice = (id: string, date: string, description = 'Carrefour', amount = '-2340'): ExistingTransaction => ({
    ...tx(id, date, description, amount),
    reconciled: false,
    metadata: { source: 'voice' },
  });
  const line = (id: string, date: string, description = 'CB CARREFOUR 0812', amount = '-2340') =>
    row(id, date, description, amount);

  it('une ligne de même montant à 0 jour est « déjà présente » même si le libellé diffère', () => {
    const marks = markImportRows([line('a', '2026-12-08')], [voice('v', '2026-12-08')]);
    expect(marks.a.duplicateOf).toEqual({ date: '2026-12-08', description: 'Carrefour' });
    expect(marks.a.byVoice).toBe(true);
  });

  it('accepte 3 jours dans les deux sens, refuse 4', () => {
    const at = (date: string) => markImportRows([line('a', date)], [voice('v', '2026-12-08')]).a;
    expect(at('2026-12-11')?.byVoice).toBe(true);
    expect(at('2026-12-05')?.byVoice).toBe(true);
    expect(at('2026-12-12')).toBeUndefined();
    expect(at('2026-12-04')).toBeUndefined();
  });

  it('exige le même montant', () => {
    expect(markImportRows([line('a', '2026-12-08', 'X', '-2341')], [voice('v', '2026-12-08')])).toEqual({});
  });

  it('sans marqueur vocal (metadata absente ou autre source) : règle ordinaire', () => {
    const plain = { ...voice('v', '2026-12-08'), metadata: undefined };
    const other = { ...voice('v', '2026-12-08'), metadata: { source: 'other' } };
    for (const t of [plain, other]) {
      expect(markImportRows([line('a', '2026-12-08')], [t])).toEqual({});
      const near = markImportRows([line('a', '2026-12-09')], [t]);
      expect(near.a.nearOf).toBeDefined();
      expect(near.a.duplicateOf).toBeUndefined();
    }
  });

  it('une saisie vocale rapprochée ou sans information de rapprochement n est pas concernée', () => {
    const reconciled = { ...voice('v', '2026-12-08'), reconciled: true };
    const unknown = { ...voice('v', '2026-12-08'), reconciled: undefined };
    for (const t of [reconciled, unknown]) {
      expect(markImportRows([line('a', '2026-12-09')], [t]).a.byVoice).toBeUndefined();
      expect(markImportRows([line('a', '2026-12-09')], [t]).a.nearOf).toBeDefined();
      expect(markImportRows([line('a', '2026-12-08')], [t])).toEqual({});
    }
  });

  it('ignore une saisie vocale pending', () => {
    expect(markImportRows([line('a', '2026-12-08')], [{ ...voice('v', '2026-12-08'), pending: true }])).toEqual({});
  });

  it('une saisie n écarte qu une ligne : la première du fichier, l autre reste cochée et sans « proche »', () => {
    const marks = markImportRows([line('a', '2026-12-08'), line('b', '2026-12-09')], [voice('v', '2026-12-08')]);
    expect(marks.a.byVoice).toBe(true);
    expect(marks.b).toBeUndefined();
  });

  it('2 saisies, 2 lignes : les deux décochées ; 2 saisies, 1 ligne : une seule saisie consommée', () => {
    const two = [voice('v1', '2026-12-08'), voice('v2', '2026-12-08')];
    expect(excludedIds(markImportRows([line('a', '2026-12-08'), line('b', '2026-12-08')], two))).toEqual(['a', 'b']);
    // La deuxième saisie reste libre : une deuxième ligne la prend.
    const one = markImportRows([line('a', '2026-12-08')], two);
    expect(excludedIds(one)).toEqual(['a']);
    expect(one.a.duplicateOf?.description).toBe('Carrefour');
  });

  it('prend la saisie la plus proche, à égalité la première de la base', () => {
    const marks = markImportRows(
      [line('a', '2026-12-09')],
      [voice('far', '2026-12-11', 'Loin'), voice('near', '2026-12-08', 'Près')],
    );
    expect(marks.a.duplicateOf?.description).toBe('Près');
    const tie = markImportRows(
      [line('a', '2026-12-09')],
      [voice('first', '2026-12-08', 'Première'), voice('second', '2026-12-10', 'Seconde')],
    );
    expect(tie.a.duplicateOf?.description).toBe('Première');
  });

  it('identique d abord : libellé identique le même jour = « déjà présente » sans byVoice', () => {
    const marks = markImportRows([line('a', '2026-12-08', 'Café', '-250')], [voice('v', '2026-12-08', 'café', '-250')]);
    expect(marks.a.duplicateOf).toBeDefined();
    expect(marks.a.byVoice).toBeUndefined();
  });

  it('une saisie consommée par une ligne identique n écarte pas une autre ligne', () => {
    const marks = markImportRows(
      [line('l1', '2026-12-08', 'Carrefour'), line('l2', '2026-12-09', 'Autre')],
      [voice('v', '2026-12-08', 'Carrefour')],
    );
    expect(marks.l1.byVoice).toBeUndefined();
    expect(marks.l1.duplicateOf).toBeDefined();
    expect(marks.l2).toBeUndefined();
  });

  it('une saisie prise n est plus proposée comme « proche » ; l ordinaire non plus pour une ligne déjà marquée', () => {
    const marks = markImportRows(
      [line('a', '2026-12-09')],
      [voice('v', '2026-12-08'), tx('o', '2026-12-08', 'Ordinaire', '-2340')],
    );
    expect(marks.a.byVoice).toBe(true);
    expect(marks.a.nearOf).toBeUndefined();
  });

  it('2 lignes, 1 saisie prise par la première : la seconde est proche de l ordinaire seulement', () => {
    const marks = markImportRows(
      [line('l1', '2026-12-08'), line('l2', '2026-12-10')],
      [voice('v', '2026-12-08'), tx('o', '2026-12-08', 'Ordinaire', '-2340')],
    );
    expect(marks.l1.byVoice).toBe(true);
    expect(marks.l2.nearOf?.description).toBe('Ordinaire');
  });

  it('ne compare jamais une ligne illisible', () => {
    const marks = markImportRows([row('bad', '2026-12-08', 'X', '-2340', true), line('a', '2026-12-08')], [voice('v', '2026-12-08')]);
    expect(marks.bad).toBeUndefined();
    expect(marks.a.byVoice).toBe(true);
  });

  it('écart calculé en jours calendaires autour du changement d heure (28 -> 30 mars = 2)', () => {
    expect(markImportRows([line('a', '2026-03-30')], [voice('v', '2026-03-28')]).a?.byVoice).toBe(true);
  });
});

describe('windowForRows', () => {
  it('va de la première date moins 3 jours à la dernière plus 3 jours, lignes lisibles seulement', () => {
    expect(
      windowForRows([
        row('a', '2026-03-02', 'A', '1'),
        row('b', '2026-02-28', 'B', '1'),
        row('x', '2026-01-01', 'X', '1', true),
      ]),
    ).toEqual({ startDate: '2026-02-25', endDate: '2026-03-05' });
    expect(windowForRows([row('x', 'n/a', 'X', '', true)])).toBeNull();
  });
});
