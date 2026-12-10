import { createHash } from 'crypto';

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

// Série d'abonnement non déclarée (SUB) : pas d'identifiant propre, la cible est
// une empreinte (forme UUID) du libellé normalisé et du montant absolu en centimes.
export function subscriptionKey(
  normalizedLabel: string,
  absoluteAmount: bigint,
): string {
  const h = createHash('sha256')
    .update(`${normalizedLabel}|${absoluteAmount.toString()}`)
    .digest('hex')
    .slice(0, 32);
  return `SUB-SER-${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
