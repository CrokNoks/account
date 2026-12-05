-- Anomalies ignorées dans « À traiter » : une clé par compte (code typologie + type de cible + id),
-- ex. DUP-TRS-{transactionId}, OUT-TRS-{transactionId}. Remplace metadata.ignoredAnomalies.
CREATE TABLE public.ignored_anomaly_keys (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  key         text NOT NULL
    CHECK (key ~ '^[A-Z]{3}-(TRS|CAT)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, key)
);

ALTER TABLE public.ignored_anomaly_keys ENABLE ROW LEVEL SECURITY;

-- Lecture pour un partage en lecture ; écriture requise pour ignorer ; ni UPDATE ni DELETE (pas d'annulation).
CREATE POLICY "Read ignored anomaly keys via account"
  ON public.ignored_anomaly_keys FOR SELECT
  USING (public.has_account_access(account_id, 'read'));

CREATE POLICY "Insert ignored anomaly keys via account"
  ON public.ignored_anomaly_keys FOR INSERT
  WITH CHECK (public.has_account_access(account_id, 'write'));

-- L'ancien système (metadata.ignoredAnomalies) est supprimé, sans reprise (décision de Lucas).
UPDATE public.transactions
SET metadata = metadata - 'ignoredAnomalies'
WHERE metadata ? 'ignoredAnomalies';
