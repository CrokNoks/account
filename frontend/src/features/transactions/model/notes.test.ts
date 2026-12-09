import { describe, expect, it } from 'vitest';
import { normalizeNotes, notesUpdate } from './notes';

describe('normalizeNotes', () => {
  it('rogne le texte et traite le vide comme « aucun commentaire »', () => {
    expect(normalizeNotes('  ponctuel ')).toBe('ponctuel');
    expect(normalizeNotes('   ')).toBeNull();
    expect(normalizeNotes('')).toBeNull();
    expect(normalizeNotes(undefined)).toBeNull();
  });
});

describe('notesUpdate (règle critique : un commentaire n\'est jamais écrasé sans action explicite)', () => {
  it('champ non touché : rien à envoyer, le commentaire existant est conservé', () => {
    expect(notesUpdate('ponctuel', 'ponctuel')).toBeUndefined();
    expect(notesUpdate('', null)).toBeUndefined();
    expect(notesUpdate('', undefined)).toBeUndefined();
  });

  it('champ vidé : envoie null pour effacer', () => {
    expect(notesUpdate('', 'ponctuel')).toBeNull();
    expect(notesUpdate('   ', 'ponctuel')).toBeNull();
  });

  it('champ modifié ou ajouté : envoie le nouveau texte', () => {
    expect(notesUpdate('c\'est bon', 'ponctuel')).toBe('c\'est bon');
    expect(notesUpdate('nouveau', null)).toBe('nouveau');
  });
});
