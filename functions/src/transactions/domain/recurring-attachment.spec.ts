import {
  nearestOccurrence,
  pendingIdsOfOccurrence,
} from './recurring-attachment';
import { WindowPeriod } from '../../reporting/domain/period-window';

const d = (s: string) => new Date(s);

describe('nearestOccurrence', () => {
  it('prend l’occurrence du mois de la date quand elle est la plus proche', () => {
    expect(nearestOccurrence(5, d('2026-12-04'))).toEqual(d('2026-12-05'));
  });

  it('prend l’occurrence du mois précédent si elle est plus proche', () => {
    expect(nearestOccurrence(28, d('2026-12-02'))).toEqual(d('2026-11-28'));
  });

  it('prend l’occurrence du mois suivant si elle est plus proche', () => {
    expect(nearestOccurrence(2, d('2026-11-29'))).toEqual(d('2026-12-02'));
  });

  it('à égalité exacte d’écart, prend la plus ancienne', () => {
    // 31 janv. et 28 févr. 2027 : le 14 févr. est à 14 jours de chacune
    expect(nearestOccurrence(31, d('2027-02-14'))).toEqual(d('2027-01-31'));
  });

  it('hors égalité, prend la plus proche même à plus de 15 jours', () => {
    expect(nearestOccurrence(31, d('2026-12-15'))).toEqual(d('2026-11-30'));
  });

  it('ramène le jour au dernier jour d’un mois court', () => {
    expect(nearestOccurrence(31, d('2027-02-27'))).toEqual(d('2027-02-28'));
  });

  it('passe d’une année à l’autre', () => {
    expect(nearestOccurrence(3, d('2026-12-30'))).toEqual(d('2027-01-03'));
  });
});

describe('pendingIdsOfOccurrence', () => {
  const active: WindowPeriod = {
    startDate: d('2026-11-25'),
    endDate: d('2026-12-24'),
    isActive: true,
    triggerCategoryId: null,
  };
  const pending = (over: Record<string, unknown> = {}) => ({
    id: 'p1',
    date: d('2026-12-05'),
    pending: true,
    reconciled: false,
    categoryId: 'cat-1',
    metadata: { recurringId: 'rec-1', dueDate: '2026-12-05' },
    ...over,
  });
  const key = { recurringId: 'rec-1', dueDate: d('2026-12-05'), txId: 'tx' };

  it('retient la pending de la même occurrence dans la fenêtre', () => {
    expect(pendingIdsOfOccurrence([pending()], key, active)).toEqual(['p1']);
  });

  it.each([
    ['pointée', { reconciled: true }],
    ['non pending', { pending: false }],
    [
      'autre échéance',
      { metadata: { recurringId: 'rec-1', dueDate: '2027-01-05' } },
    ],
    [
      'autre récurrente',
      { metadata: { recurringId: 'rec-2', dueDate: '2026-12-05' } },
    ],
    ['sans échéance', { metadata: { recurringId: 'rec-1' } }],
    ['hors fenêtre (avant le début)', { date: d('2026-11-20') }],
    ['la transaction elle-même', { id: 'tx' }],
  ])('ignore une facture %s', (_label, over) => {
    expect(pendingIdsOfOccurrence([pending(over)], key, active)).toEqual([]);
  });

  it('ignore la prochaine paie hors fenêtre de la période active', () => {
    const window = { ...active, triggerCategoryId: 'cat-1' };
    const next = pending({
      date: d('2027-01-05'),
      metadata: { recurringId: 'rec-1', dueDate: '2027-01-05' },
    });
    expect(
      pendingIdsOfOccurrence(
        [next],
        { ...key, dueDate: d('2027-01-05') },
        window,
      ),
    ).toEqual([]);
  });

  it('sans période active, rien n’est retenu', () => {
    expect(pendingIdsOfOccurrence([pending()], key, null)).toEqual([]);
  });
});
