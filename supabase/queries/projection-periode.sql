-- Mesure d'impact « projection de fin de période » : dépenses par période, avant / après la mise en service de la page.
-- Dépenses d'une période = somme des sorties (montant < 0) des catégories hors revenus et virements, en centimes positifs,
-- dans la fenêtre de la période (date >= début ET, si fermée avec fin, date <= fin), hors « pending » (factures futures).
-- Les remboursements (montant > 0 en catégorie de dépense) ne sont pas déduits : on compte ce qui est sorti.
-- jours = durée de la période (fin - début + 1), depenses_par_jour permet de comparer des périodes de longueurs différentes.
-- Réglage : remplacer la date ci-dessous par celle de la mise en service (jour du déploiement de la page Projection).
-- Résultat attendu : depenses_par_jour des périodes « apres » stable ou en baisse face à « avant ».
-- Lecture seule, un seul SELECT.
-- Lancement local : docker exec -i supabase_db_account-v2 psql -U postgres < supabase/queries/projection-periode.sql
-- Lancement distant : PGOPTIONS='-c default_transaction_read_only=on' psql "<url>" -f supabase/queries/projection-periode.sql
WITH reglage AS (
  SELECT DATE '2026-12-06' AS mise_en_service
),
par_periode AS (
  SELECT p.account_id,
         p.start_date,
         p.end_date,
         p.is_active,
         CASE WHEN p.start_date >= r.mise_en_service THEN 'apres' ELSE 'avant' END AS phase,
         -coalesce(sum(t.amount) FILTER (WHERE t.amount < 0), 0) AS depenses_centimes,
         CASE WHEN p.end_date IS NULL THEN NULL ELSE (p.end_date::date - p.start_date::date + 1) END AS jours
  FROM public.periods p
  CROSS JOIN reglage r
  LEFT JOIN public.transactions t
    ON t.account_id = p.account_id
   AND t.date >= p.start_date
   AND (p.is_active OR p.end_date IS NULL OR t.date <= p.end_date)
   AND NOT coalesce(t.pending, false)
   AND EXISTS (
     SELECT 1 FROM public.categories c
     WHERE c.id = t.category_id AND c.type NOT IN ('income', 'transfer')
   )
  GROUP BY p.id, p.account_id, p.start_date, p.end_date, p.is_active, r.mise_en_service
)
SELECT account_id,
       start_date,
       end_date,
       is_active,
       phase,
       depenses_centimes,
       jours,
       CASE WHEN jours > 0 THEN round(depenses_centimes::numeric / jours) END AS depenses_par_jour_centimes
FROM par_periode
ORDER BY account_id, start_date DESC;
