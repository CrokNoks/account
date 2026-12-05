/** Clés d'anomalies ignorées par compte (voir anomaly-keys.ts pour leur format). */
export abstract class IgnoredAnomalyRepository {
  /** Toutes les clés ignorées du compte. */
  abstract findKeysByAccount(accountId: string): Promise<Set<string>>;
  /** Enregistre les clés en une seule écriture (toutes ou aucune) ; une clé déjà présente est sans effet. */
  abstract addKeys(accountId: string, keys: string[]): Promise<void>;
}
