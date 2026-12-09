import { describe, expect, it } from 'vitest';
import {
  accountProblem,
  initialDraft,
  recapProblem,
  toCreateCommand,
  type VoiceAccount,
  type VoiceAnalysis,
  type VoiceDraft,
} from './voice-entry';

const perso: VoiceAccount = { id: 'a-perso', name: 'Perso' };
const joint: VoiceAccount = { id: 'a-joint', name: 'Joint', permission: 'read' };
const livret: VoiceAccount = { id: 'a-livret', name: 'Livret', permission: 'write' };
const accounts = [perso, joint, livret];

const analysis = (extra: Partial<VoiceAnalysis> = {}): VoiceAnalysis => ({
  amountCents: 2340,
  label: 'Carrefour',
  accountId: null,
  accountCandidates: [],
  categoryId: 'cat-1',
  ...extra,
});

describe('initialDraft (CA5)', () => {
  it('propose le compte cité dans la phrase', () => {
    expect(initialDraft(analysis({ accountId: 'a-livret' }), accounts, 'a-perso', 'fr').accountId).toBe('a-livret');
  });

  it('sans compte cité, prend le compte actif mémorisé', () => {
    expect(initialDraft(analysis(), accounts, 'a-perso', 'fr').accountId).toBe('a-perso');
  });

  it('sans compte cité ni compte actif, demande un choix', () => {
    expect(initialDraft(analysis(), accounts, null, 'fr').accountId).toBe('');
  });

  it('ignore un compte actif qui n’est plus visible', () => {
    expect(initialDraft(analysis(), accounts, 'a-disparu', 'fr').accountId).toBe('');
  });

  it('compte cité ambigu : jamais le premier au hasard, choix demandé parmi les candidats', () => {
    const draft = initialDraft(analysis({ accountCandidates: ['a-perso', 'a-livret'] }), accounts, 'a-perso', 'fr');
    expect(draft.accountId).toBe('');
    expect(draft.accountChoices).toEqual(['a-perso', 'a-livret']);
  });

  it('affiche le montant en centimes entiers lus, sans flottant', () => {
    expect(initialDraft(analysis({ amountCents: 120000 }), accounts, null, 'fr').amount).toBe('1200,00');
    expect(initialDraft(analysis({ amountCents: 10 }), accounts, null, 'fr').amount).toBe('0,10');
    expect(initialDraft(analysis({ amountCents: 115 }), accounts, null, 'en').amount).toBe('1.15');
  });
});

describe('accountProblem (CA6, refus dès le récapitulatif)', () => {
  it('refuse un compte partagé en lecture seule', () => {
    expect(accountProblem('a-joint', accounts)).toBe('read_only');
  });

  it('accepte propriétaire, partage en écriture ou permission inconnue', () => {
    expect(accountProblem('a-perso', accounts)).toBeNull();
    expect(accountProblem('a-livret', accounts)).toBeNull();
  });

  it('demande un compte quand il n’y en a pas', () => {
    expect(accountProblem('', accounts)).toBe('required');
  });
});

describe('recapProblem', () => {
  const draft = (extra: Partial<VoiceDraft> = {}): VoiceDraft => ({
    amount: '23,40',
    label: 'Carrefour',
    categoryId: 'cat-1',
    accountId: 'a-perso',
    accountChoices: [],
    ...extra,
  });

  it('ne signale rien d’un récapitulatif complet', () => {
    expect(recapProblem(draft(), accounts)).toBeNull();
  });

  it.each([
    [{ amount: '' }, 'amount'],
    [{ amount: 'abc' }, 'amount'],
    [{ amount: '0' }, 'amount'],
    [{ amount: '0,00' }, 'amount'],
    [{ label: '   ' }, 'label'],
    [{ accountId: '' }, 'account_required'],
    [{ accountId: 'a-joint' }, 'account_read_only'],
  ] as const)('refuse %j : %s', (extra, problem) => {
    expect(recapProblem(draft(extra), accounts)).toBe(problem);
  });
});

describe('commentaire du récapitulatif (CA2)', () => {
  const draft: VoiceDraft = { amount: '23,40', label: 'Carrefour', categoryId: '', accountId: 'a-perso', accountChoices: [] };

  it('le brouillon initial a un commentaire vide', () => {
    expect(initialDraft(analysis(), accounts, 'a-perso', 'fr').notes).toBe('');
  });

  it('la création porte le commentaire saisi, rogné', () => {
    expect(toCreateCommand({ ...draft, notes: ' ponctuel ' }, '2026-12-09').notes).toBe('ponctuel');
  });

  it('sans commentaire, aucun champ notes n\'est envoyé', () => {
    expect('notes' in toCreateCommand({ ...draft, notes: '  ' }, '2026-12-09')).toBe(false);
    expect('notes' in toCreateCommand(draft, '2026-12-09')).toBe(false);
  });
});

describe('toCreateCommand (CA7)', () => {
  const draft: VoiceDraft = {
    amount: '23,40',
    label: ' Carrefour ',
    categoryId: 'cat-1',
    accountId: 'a-perso',
    accountChoices: [],
  };

  it('crée une dépense négative en centimes, datée du jour, non rapprochée, marquée voice', () => {
    expect(toCreateCommand(draft, '2026-12-09')).toEqual({
      accountId: 'a-perso',
      categoryId: 'cat-1',
      date: '2026-12-09',
      description: 'Carrefour',
      amount: '-2340',
      reconciled: false,
      pending: false,
      metadata: { source: 'voice' },
    });
  });

  it('un montant modifié à la main reste exact (19,99 donne 1999)', () => {
    expect(toCreateCommand({ ...draft, amount: '19,99' }, '2026-12-09').amount).toBe('-1999');
  });

  it('un signe tapé est ignoré : toujours une dépense', () => {
    expect(toCreateCommand({ ...draft, amount: '-23,40' }, '2026-12-09').amount).toBe('-2340');
  });

  it('sans catégorie, envoie null', () => {
    expect(toCreateCommand({ ...draft, categoryId: '' }, '2026-12-09').categoryId).toBeNull();
  });
});
