/** Longueur maximale d'un commentaire (`notes`), alignée sur la limite de l'API. */
export const MAX_NOTES = 200;

/** Commentaire tel qu'enregistré : rogné, `null` s'il est vide (aucun commentaire). */
export function normalizeNotes(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Commentaire à envoyer à la modification : `undefined` (champ absent, l'existant est conservé) tant que
 * l'utilisateur n'y a pas touché ; `null` quand il l'a vidé (efface) ; le texte sinon.
 */
export function notesUpdate(typed: string | undefined, existing: string | null | undefined): string | null | undefined {
  const next = normalizeNotes(typed);
  return next === normalizeNotes(existing) ? undefined : next;
}
