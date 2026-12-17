import { extractWords, NOISE_PHRASES } from './description-words';

describe('extractWords', () => {
  it('returns nothing for an empty description', () => {
    expect(extractWords('')).toEqual([]);
    expect(extractWords('   ')).toEqual([]);
  });

  it('removes accents before stemming (same stem with or without accent, any case)', () => {
    expect(extractWords('Électricité')).toEqual(['electricit']);
    expect(extractWords('ELECTRICITE')).toEqual(['electricit']);
    expect(extractWords('electricité')).toEqual(extractWords('ÉLECTRICITE'));
  });

  it('gives the same word to close French forms', () => {
    expect(extractWords('abonnements')).toEqual(extractWords('abonnement'));
    expect(extractWords('abonnement mobile')).toContain(
      extractWords('abonnements')[0],
    );
  });

  it('removes French stop words', () => {
    expect(extractWords('Électricité de la France')).not.toContain('de');
    expect(extractWords('de la et du pour')).toEqual([]);
  });

  it('keeps only the stems of the merchant in a multi-line bank label', () => {
    expect(
      extractWords('Paiement par carte\nX2909 E.Leclerc 24/10 - E.Leclerc'),
    ).toEqual(['leclerc', 'leclerc']);
  });

  it('removes the noise on every line of a multi-line label', () => {
    expect(
      extractWords(
        'Prélèvement\nSEPA PRLV EDF\nRéf 99\nMDT FR12ZZZ123456 3456789\nEchéance 12/10',
      ),
    ).toEqual(['edf']);
  });

  it('removes operation-type lines', () => {
    for (const line of [
      'Paiement par carte',
      'Prélèvement',
      'Virement émis',
      'Virement en votre faveur',
      'Virement reçu',
      'Retrait',
      'Cotisation',
      'Frais',
      'Échéance',
      'Remise',
      'Chèque',
    ]) {
      expect(extractWords(`${line}\nSpotify`)).toEqual(extractWords('Spotify'));
      expect(extractWords(line)).toEqual([]);
    }
  });

  it('removes card numbers, dates and SEPA identifiers', () => {
    expect(extractWords('X1234 Spotify')).toEqual(extractWords('Spotify'));
    expect(extractWords('Spotify 3/9')).toEqual(extractWords('Spotify'));
    expect(extractWords('Spotify 03/09/2026')).toEqual(extractWords('Spotify'));
    expect(extractWords('Spotify FR12ZZZABCDEF')).toEqual(
      extractWords('Spotify'),
    );
  });

  it.each(['9876501234', 'q731bz5520', '12', '2026', 'a1b2c3d4'])(
    'removes the word with only digits or mostly digits "%s"',
    (word) => {
      expect(extractWords(`${word} Spotify`)).toEqual(extractWords('Spotify'));
    },
  );

  it.each(['24h', 'u2', 'd12', '1password', 'bebe9'])(
    'keeps the word "%s"',
    (word) => {
      expect(extractWords(`${word} Spotify`)).toHaveLength(2);
    },
  );

  it('compares stop words without accents', () => {
    for (const stop of ['à', 'été', 'où', 'A', 'ÉTÉ']) {
      expect(extractWords(`${stop} Spotify`)).toEqual(extractWords('Spotify'));
    }
  });

  it('removes a noise expression wherever it is in the line', () => {
    for (const phrase of NOISE_PHRASES) {
      expect(extractWords(`${phrase} Spotify`)).toEqual(
        extractWords('Spotify'),
      );
      expect(extractWords(`Spotify ${phrase}`)).toEqual(
        extractWords('Spotify'),
      );
      expect(extractWords(`Spotify ${phrase.toUpperCase()} Premium`)).toEqual(
        extractWords('Spotify Premium'),
      );
    }
    expect(extractWords('Spotify Paiement  par   Carte Premium')).toEqual(
      extractWords('Spotify Premium'),
    );
  });

  it('keeps « carte » and the other words of an expression when they stand alone', () => {
    expect(extractWords('Carte Noire')).toEqual([
      ...extractWords('carte'),
      ...extractWords('noire'),
    ]);
    expect(extractWords('Carte Noire')).toHaveLength(2);
    expect(extractWords('Paiement Dupont')).toHaveLength(2);
    expect(extractWords('Virement Dupont')).toHaveLength(2);
  });

  it.each(['sepa', 'prlv', 'cb', 'mdt', 'ref', 'mme', 'mlle'])(
    'ignores the acronym "%s"',
    (word) => {
      expect(extractWords(`${word} Spotify`)).toEqual(extractWords('Spotify'));
    },
  );
});
