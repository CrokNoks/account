import { describe, expect, it } from 'vitest';
import { currentRecurringId, recurringsOfCategory, recurringUpdate } from './recurring-choice';

const r = (id: string, categoryId: string | null) => ({
  id, accountId: 'a', categoryId, description: id, amount: '-100', dayOfMonth: 5,
});

describe('recurringsOfCategory', () => {
  it('ne garde que la catégorie choisie ; sans catégorie = récurrentes sans catégorie', () => {
    const all = [r('loyer', 'cat-1'), r('abo', 'cat-2'), r('libre', null)];
    expect(recurringsOfCategory(all, 'cat-1').map((x) => x.id)).toEqual(['loyer']);
    expect(recurringsOfCategory(all, '').map((x) => x.id)).toEqual(['libre']);
    expect(recurringsOfCategory(undefined, 'cat-1')).toEqual([]);
  });
});

describe('recurringUpdate : trois intentions', () => {
  it('choix inchangé : absent (undefined), le lien n\'est pas touché', () => {
    expect(recurringUpdate('rec-1', 'rec-1')).toBeUndefined();
    expect(recurringUpdate('', '')).toBeUndefined();
    expect(recurringUpdate(undefined, '')).toBeUndefined();
  });
  it('choix retiré : null (détacher)', () => {
    expect(recurringUpdate('', 'rec-1')).toBeNull();
  });
  it('autre choix : l\'identifiant (rattacher)', () => {
    expect(recurringUpdate('rec-2', '')).toBe('rec-2');
    expect(recurringUpdate('rec-2', 'rec-1')).toBe('rec-2');
  });
});

describe('currentRecurringId', () => {
  it('lit metadata.recurringId', () => {
    expect(currentRecurringId({ recurringId: 'rec-1' })).toBe('rec-1');
    expect(currentRecurringId({})).toBe('');
    expect(currentRecurringId(null)).toBe('');
  });
});
