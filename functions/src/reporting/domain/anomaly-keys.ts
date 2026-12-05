export type AnomalyType = 'duplicate' | 'outlier';

// Clé = code de la typologie + type de cible + identifiant (ex. DUP-TRS-{id}).
// Seul endroit qui connaît ce format. TRS = transaction (CAT = catégorie, pas encore utilisé).
const CODES: Record<AnomalyType, string> = { duplicate: 'DUP', outlier: 'OUT' };

export function anomalyKey(type: AnomalyType, transactionId: string): string {
  return `${CODES[type]}-TRS-${transactionId.toLowerCase()}`;
}

export function isIgnored(
  ignoredKeys: ReadonlySet<string>,
  type: AnomalyType,
  transactionId: string,
): boolean {
  return ignoredKeys.has(anomalyKey(type, transactionId));
}
