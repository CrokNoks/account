import { parseSpokenExpense, SpokenAccount } from './spoken-expense';

const NO_ACCOUNT: SpokenAccount[] = [];

function ok(phrase: string, accounts: SpokenAccount[] = NO_ACCOUNT) {
  const result = parseSpokenExpense(phrase, accounts);
  if (result.status !== 'ok') {
    throw new Error(`"${phrase}" refusée : ${result.reason}`);
  }
  return result;
}

function refused(phrase: string, accounts: SpokenAccount[] = NO_ACCOUNT) {
  const result = parseSpokenExpense(phrase, accounts);
  if (result.status !== 'refused') {
    throw new Error(`"${phrase}" acceptée : ${result.amountCents}`);
  }
  return result.reason;
}

describe('parseSpokenExpense — montant (centimes entiers)', () => {
  it.each([
    ['23,40 Carrefour', 2340, 'Carrefour'],
    ['23.40 Carrefour', 2340, 'Carrefour'],
    ['23 euros 40 Carrefour', 2340, 'Carrefour'],
    ['Carrefour 23 € ', 2300, 'Carrefour'],
    ['1 200 loyer', 120000, 'loyer'],
    ['1 200 loyer', 120000, 'loyer'],
    ['1 200 loyer', 120000, 'loyer'],
    ['1200 loyer', 120000, 'loyer'],
    ['1 200,50 loyer', 120050, 'loyer'],
    ['23,4 pain', 2340, 'pain'],
    ['0,10 bonbon', 10, 'bonbon'],
    ['19,99 abonnement', 1999, 'abonnement'],
    ['1,15 café', 115, 'café'],
    ['23 euros pain', 2300, 'pain'],
    ['Free2move 15', 1500, 'Free2move'],
    ['-23 pain', 2300, 'pain'],
    ['moins 23 pain', 2300, 'moins pain'],
  ])('« %s » -> %i, libellé « %s »', (phrase, cents, label) => {
    const result = ok(phrase);
    expect(result.amountCents).toBe(cents);
    expect(result.label).toBe(label);
  });

  it.each([
    ['23 euros 5 pain', 'multiple_amounts'],
    ['Carrefour', 'no_amount'],
    ['', 'empty_phrase'],
    ['   ', 'empty_phrase'],
    ['12 pain 3 croissants', 'multiple_amounts'],
    ['1 200 et 300 loyer', 'multiple_amounts'],
    ['1 20 loyer', 'multiple_amounts'],
    ['12/05 pain', 'multiple_amounts'],
    ['23,456 pain', 'invalid_amount'],
    ['1.200 loyer', 'invalid_amount'],
    ['0 pain', 'zero_amount'],
    ['0,00 pain', 'zero_amount'],
    ['99999999999 x', 'amount_too_large'],
    ['1000000,01 x', 'amount_too_large'],
  ])('« %s » refusée : %s', (phrase, reason) => {
    expect(refused(phrase)).toBe(reason);
  });

  it('accepte exactement 1 000 000 euros', () => {
    expect(ok('1000000 yacht').amountCents).toBe(100_000_000);
  });
});

describe('parseSpokenExpense — compte cité', () => {
  const livretA = { id: 'a', name: 'Livret A' };
  const livret = { id: 'l', name: 'Livret' };

  it('garde le nom le plus long et retire « sur » du libellé', () => {
    const r = ok('23 Carrefour sur Livret A', [livret, livretA]);
    expect(r.accountId).toBe('a');
    expect(r.accountCandidates).toEqual([]);
    expect(r.label).toBe('Carrefour');
  });

  it('ignore la casse', () => {
    expect(ok('23 pain compte LIVRET a', [livretA]).accountId).toBe('a');
  });

  it('ignore les accents', () => {
    const r = ok('23 pain Crédit Agricole', [
      { id: 'c', name: 'Credit agricole' },
    ]);
    expect(r.accountId).toBe('c');
    expect(r.label).toBe('pain');
  });

  it('exige le nom complet', () => {
    const r = ok('23 pain sur Courant', [
      { id: '1', name: 'Courant perso' },
      { id: '2', name: 'Courant pro' },
    ]);
    expect(r.accountId).toBeNull();
    expect(r.accountCandidates).toEqual([]);
    expect(r.label).toBe('pain sur Courant');
  });

  it('deux comptes de même nom : aucun choisi, deux candidats', () => {
    const r = ok('23 pain Perso', [
      { id: '1', name: 'Perso' },
      { id: '2', name: 'Perso' },
    ]);
    expect(r.accountId).toBeNull();
    expect(r.accountCandidates).toEqual(['1', '2']);
  });

  it('deux comptes cités : deux candidats', () => {
    const r = ok('23 pain Perso et Joint', [
      { id: '1', name: 'Perso' },
      { id: '2', name: 'Joint' },
    ]);
    expect(r.accountId).toBeNull();
    expect(r.accountCandidates).toEqual(['1', '2']);
  });

  it('un nom de compte égal à un mot du libellé est cité (limite assumée)', () => {
    const r = ok('23 pain', [{ id: 'p', name: 'Pain' }]);
    expect(r.accountId).toBe('p');
    expect(r.label).toBe('');
  });

  it('aucun compte cité : pas de compte, pas de candidat', () => {
    const r = ok('23 pain', [livretA]);
    expect(r.accountId).toBeNull();
    expect(r.accountCandidates).toEqual([]);
    expect(r.label).toBe('pain');
  });

  it('ignore un compte au nom vide', () => {
    const r = ok('23 pain', [
      { id: 'x', name: '' },
      { id: 'y', name: '  ' },
    ]);
    expect(r.accountId).toBeNull();
    expect(r.accountCandidates).toEqual([]);
  });

  it("ne coupe pas un mot : « Livret » n'est pas dans « Livrets »", () => {
    expect(ok('23 pain Livrets', [livret]).accountId).toBeNull();
  });
});
