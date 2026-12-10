-- Séries d'abonnements non déclarés ignorées : même table que les anomalies ignorées, clé
-- SUB-SER-{empreinte en forme d'UUID} (libellé normalisé + montant absolu). Rétrocompatible :
-- les clés existantes (DUP/OUT… -TRS/CAT-{uuid}) restent valides.
ALTER TABLE public.ignored_anomaly_keys DROP CONSTRAINT ignored_anomaly_keys_key_check;
ALTER TABLE public.ignored_anomaly_keys ADD CONSTRAINT ignored_anomaly_keys_key_check
  CHECK (
    key ~ '^[A-Z]{3}-(TRS|CAT)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR key ~ '^SUB-SER-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );
