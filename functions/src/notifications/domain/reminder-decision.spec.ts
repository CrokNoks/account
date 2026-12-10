import { decideReminder } from './reminder-decision';

const H = 60 * 60 * 1000;
// 10 décembre 2026, 9 h Paris (UTC+1) = 08:00 UTC
const NOW = new Date('2026-12-10T08:00:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * H);

const base = {
  now: NOW,
  activatedAt: ago(24 * 30),
  lastRunAt: ago(24) as Date | null,
  latestCreationAt: null as Date | null,
};

describe('decideReminder', () => {
  it('rappelle quand rien n’a été créé (CA1)', () => {
    expect(decideReminder(base)).toBe('remind');
  });

  it('ne rappelle pas quand une transaction a été créée dans la fenêtre (CA2)', () => {
    expect(decideReminder({ ...base, latestCreationAt: ago(3) })).toBe(
      'entered',
    );
  });

  it('la création exactement à la borne compte, juste avant ne compte pas', () => {
    expect(decideReminder({ ...base, latestCreationAt: ago(24) })).toBe(
      'entered',
    );
    expect(
      decideReminder({
        ...base,
        latestCreationAt: new Date(ago(24).getTime() - 1),
      }),
    ).toBe('remind');
  });

  it('une saisie antérieure au dernier passage ne compte pas', () => {
    expect(decideReminder({ ...base, latestCreationAt: ago(25) })).toBe(
      'remind',
    );
  });

  it('ignore l’appareil déjà traité aujourd’hui à Paris (CA7)', () => {
    expect(decideReminder({ ...base, lastRunAt: ago(0.5) })).toBe(
      'already-run-today',
    );
    expect(
      decideReminder({
        ...base,
        lastRunAt: ago(0.5),
        latestCreationAt: ago(1),
      }),
    ).toBe('already-run-today');
  });

  it('juge le « jour » en heure de Paris, pas en UTC', () => {
    // 23 h 30 Paris la veille = 22:30 UTC la veille : jour différent
    expect(
      decideReminder({
        ...base,
        lastRunAt: new Date('2026-12-09T22:30:00Z'),
      }),
    ).toBe('remind');
    // 00 h 30 Paris aujourd'hui = 23:30 UTC la veille : même jour que 9 h Paris
    expect(
      decideReminder({
        ...base,
        lastRunAt: new Date('2026-12-09T23:30:00Z'),
      }),
    ).toBe('already-run-today');
  });

  it('borne la fenêtre à 48 h quand des exécutions ont sauté', () => {
    const old = { ...base, lastRunAt: ago(24 * 5) };
    expect(decideReminder({ ...old, latestCreationAt: ago(47) })).toBe(
      'entered',
    );
    expect(decideReminder({ ...old, latestCreationAt: ago(49) })).toBe(
      'remind',
    );
  });

  it('sans passage précédent, la fenêtre part de l’activation (H2)', () => {
    const first = { ...base, lastRunAt: null, activatedAt: ago(3) };
    expect(decideReminder({ ...first, latestCreationAt: ago(2) })).toBe(
      'entered',
    );
    expect(decideReminder({ ...first, latestCreationAt: ago(4) })).toBe(
      'remind',
    );
  });
});
