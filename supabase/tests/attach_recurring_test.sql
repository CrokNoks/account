-- Rattachement à une récurrente : public.save_transaction_removing_pending(jsonb, uuid[]).
-- Lancement (Supabase local uniquement) : npm run test:sql
-- La migration 20261210120000 doit être appliquée ; tout est annulé (ROLLBACK).
-- Règle critique : l'écriture de la transaction (lien posé) et la suppression de la `pending` de la
-- même occurrence sont atomiques. Cas : écriture + suppression ; garde-fous (pointée, autre échéance,
-- autre récurrente, autre compte, la transaction elle-même) ; compte en lecture seule : 42501 et rien
-- n'est écrit ni supprimé ; erreur à l'écriture : la pending reste ; sans ids : simple écriture ; droits.
BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000e1', 'ar-user@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000e2', 'ar-other@example.com');
-- A : compte du premier utilisateur ; B : compte de l'autre, partagé en lecture seule avec le premier
INSERT INTO public.accounts (id, name, owner_id) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000e1', 'A', 'aaaaaaaa-0000-4000-8000-0000000000e1'),
  ('bbbbbbbb-0000-4000-8000-0000000000e2', 'B', 'aaaaaaaa-0000-4000-8000-0000000000e2');
INSERT INTO public.account_shares (account_id, user_id, permission) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000e2', 'aaaaaaaa-0000-4000-8000-0000000000e1', 'read');

CREATE FUNCTION pg_temp.t(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('eeeeeeee-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.rec(n int) RETURNS text LANGUAGE sql AS $$ SELECT ('cccccccc-0000-4000-8000-' || lpad(n::text, 12, '0')) $$;

-- t(1) pending du loyer (récurrente 1) échéance 2026-12-05 sur A ; t(2) pointée, même occurrence ;
-- t(3) pending, échéance suivante ; t(4) pending d'une autre récurrente ; t(5) pending sur B (même occurrence)
-- t(6) : la transaction rattachée, existante (modification) ou nouvelle
CREATE FUNCTION pg_temp.build() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM public.transactions WHERE account_id IN ('bbbbbbbb-0000-4000-8000-0000000000e1', 'bbbbbbbb-0000-4000-8000-0000000000e2');
  INSERT INTO public.transactions (id, account_id, category_id, date, description, amount, pending, reconciled, metadata) VALUES
    (pg_temp.t(1), 'bbbbbbbb-0000-4000-8000-0000000000e1', NULL, '2026-12-05', 'Loyer p', -80000, true,  false, jsonb_build_object('recurringId', pg_temp.rec(1), 'dueDate', '2026-12-05')),
    (pg_temp.t(2), 'bbbbbbbb-0000-4000-8000-0000000000e1', NULL, '2026-12-05', 'Loyer r', -80000, false, true,  jsonb_build_object('recurringId', pg_temp.rec(1), 'dueDate', '2026-12-05')),
    (pg_temp.t(3), 'bbbbbbbb-0000-4000-8000-0000000000e1', NULL, '2027-01-05', 'Loyer j', -80000, true,  false, jsonb_build_object('recurringId', pg_temp.rec(1), 'dueDate', '2027-01-05')),
    (pg_temp.t(4), 'bbbbbbbb-0000-4000-8000-0000000000e1', NULL, '2026-12-05', 'Autre',   -1000,  true,  false, jsonb_build_object('recurringId', pg_temp.rec(2), 'dueDate', '2026-12-05')),
    (pg_temp.t(5), 'bbbbbbbb-0000-4000-8000-0000000000e2', NULL, '2026-12-05', 'Loyer B', -80000, true,  false, jsonb_build_object('recurringId', pg_temp.rec(1), 'dueDate', '2026-12-05'));
END $$;

-- Payload de la transaction rattachée (t(6), compte A par défaut), échéance 2026-12-05 de la récurrente 1
CREATE FUNCTION pg_temp.payload(p_id uuid, p_account uuid, p_rec text, p_due text, p_description text DEFAULT 'Loyer saisi') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'id', p_id, 'account_id', p_account, 'category_id', NULL, 'date', '2026-12-04',
    'description', p_description, 'amount', '-80000', 'reconciled', false, 'pending', false,
    'notes', NULL, 'metadata', jsonb_build_object('source', 'manual', 'recurringId', p_rec, 'dueDate', p_due),
    'created_at', now(), 'updated_at', now(), 'tag_ids', '[]'::jsonb)
$$;
CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  SET LOCAL ROLE authenticated;
END $$;
-- Appel sans exception : 'ok:<supprimées>' ou le SQLSTATE
CREATE FUNCTION pg_temp.save(p_tx jsonb, p_ids uuid[]) RETURNS text LANGUAGE plpgsql AS $$
BEGIN RETURN 'ok:' || public.save_transaction_removing_pending(p_tx, p_ids)::text;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE FUNCTION pg_temp.exists_tx(p_n int) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM public.transactions WHERE id = pg_temp.t(p_n)) $$;

CREATE TEMP TABLE ar_state (r1 text, r2 text, r3 text, r4 text, r5 text, r6 text, r7 text,
  s1 text, s2 text, s3 text, s4 text, s5 text, s6 text);
GRANT ALL ON ar_state TO PUBLIC;
INSERT INTO ar_state DEFAULT VALUES;

-- 1. Écriture + suppression de la pending de la même occurrence ; les autres lignes ne bougent pas
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000e1');
UPDATE ar_state SET r1 = pg_temp.save(
  pg_temp.payload(pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e1', pg_temp.rec(1), '2026-12-05'),
  ARRAY[pg_temp.t(1)]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r1 FROM ar_state) = 'ok:1', 'écriture + suppression : ok:1, reçu ' || (SELECT r1 FROM ar_state);
  ASSERT pg_temp.exists_tx(6), 'la transaction rattachée est écrite';
  ASSERT (SELECT metadata->>'recurringId' FROM public.transactions WHERE id = pg_temp.t(6)) = pg_temp.rec(1), 'lien posé';
  ASSERT (SELECT metadata->>'dueDate' FROM public.transactions WHERE id = pg_temp.t(6)) = '2026-12-05', 'échéance posée';
  ASSERT NOT pg_temp.exists_tx(1), 'la pending de la même occurrence est supprimée';
  ASSERT pg_temp.exists_tx(2) AND pg_temp.exists_tx(3) AND pg_temp.exists_tx(4) AND pg_temp.exists_tx(5), 'les autres lignes restent';
END $$;

-- 2. Garde-fous : même si le back envoyait ces ids, rien d'autre n'est supprimé
--    t(2) pointée, t(3) autre échéance, t(4) autre récurrente, t(5) autre compte, t(6) la transaction elle-même
SELECT pg_temp.build();
INSERT INTO public.transactions (id, account_id, date, description, amount, pending, reconciled, metadata)
  VALUES (pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e1', '2026-12-05', 'Loyer saisi', -80000, true, false,
          jsonb_build_object('recurringId', pg_temp.rec(1), 'dueDate', '2026-12-05'));
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000e1');
UPDATE ar_state SET r2 = pg_temp.save(
  pg_temp.payload(pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e1', pg_temp.rec(1), '2026-12-05'),
  ARRAY[pg_temp.t(2), pg_temp.t(3), pg_temp.t(4), pg_temp.t(5), pg_temp.t(6)]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r2 FROM ar_state) = 'ok:0', 'garde-fous : rien supprimé, reçu ' || (SELECT r2 FROM ar_state);
  ASSERT pg_temp.exists_tx(2) AND pg_temp.exists_tx(3) AND pg_temp.exists_tx(4) AND pg_temp.exists_tx(5), 'pointée, autre échéance, autre récurrente, autre compte : restent';
  ASSERT pg_temp.exists_tx(6), 'la transaction elle-même n''est jamais supprimée';
  ASSERT (SELECT pending FROM public.transactions WHERE id = pg_temp.t(6)) = false, 'la transaction est bien réécrite (modification)';
END $$;

-- 3. Compte en lecture seule (B) : 42501, la transaction n'est pas écrite et la pending n'est pas supprimée
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000e1');
UPDATE ar_state SET r3 = pg_temp.save(
  pg_temp.payload(pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e2', pg_temp.rec(1), '2026-12-05'),
  ARRAY[pg_temp.t(5)]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r3 FROM ar_state) = '42501', 'lecture seule : 42501, reçu ' || (SELECT r3 FROM ar_state);
  ASSERT NOT pg_temp.exists_tx(6), 'lecture seule : rien d''écrit';
  ASSERT pg_temp.exists_tx(5), 'lecture seule : la pending reste';
END $$;

-- 4. Utilisateur étranger au compte (A pour l'autre utilisateur) : refusé, rien ne bouge
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000e2');
UPDATE ar_state SET r4 = pg_temp.save(
  pg_temp.payload(pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e1', pg_temp.rec(1), '2026-12-05'),
  ARRAY[pg_temp.t(1)]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r4 FROM ar_state) = '42501', 'compte étranger : 42501, reçu ' || (SELECT r4 FROM ar_state);
  ASSERT NOT pg_temp.exists_tx(6) AND pg_temp.exists_tx(1), 'compte étranger : rien écrit, rien supprimé';
END $$;

-- 5. Erreur à l'écriture (montant invalide) : la pending n'est pas supprimée (tout ou rien)
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000e1');
UPDATE ar_state SET r5 = pg_temp.save(
  jsonb_set(pg_temp.payload(pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e1', pg_temp.rec(1), '2026-12-05'), '{amount}', '"abc"'),
  ARRAY[pg_temp.t(1)]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r5 FROM ar_state) <> 'ok:1' AND (SELECT r5 FROM ar_state) NOT LIKE 'ok:%', 'écriture invalide : erreur, reçu ' || (SELECT r5 FROM ar_state);
  ASSERT NOT pg_temp.exists_tx(6) AND pg_temp.exists_tx(1), 'écriture invalide : la pending reste';
END $$;

-- 6. Sans ids : simple écriture (équivalent de save_transaction)
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000e1');
UPDATE ar_state SET r6 = pg_temp.save(
  pg_temp.payload(pg_temp.t(6), 'bbbbbbbb-0000-4000-8000-0000000000e1', pg_temp.rec(1), '2026-12-05'),
  ARRAY[]::uuid[]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r6 FROM ar_state) = 'ok:0' AND pg_temp.exists_tx(6) AND pg_temp.exists_tx(1), 'sans ids : écrit, rien supprimé';
END $$;

-- 7. Droits : authenticated seulement, SECURITY INVOKER (la RLS de l'appelant s'applique)
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anon', 'public.save_transaction_removing_pending(jsonb, uuid[])', 'EXECUTE'), 'anon ne peut pas exécuter';
  ASSERT NOT has_function_privilege('public', 'public.save_transaction_removing_pending(jsonb, uuid[])', 'EXECUTE'), 'PUBLIC ne peut pas exécuter';
  ASSERT has_function_privilege('authenticated', 'public.save_transaction_removing_pending(jsonb, uuid[])', 'EXECUTE'), 'authenticated peut exécuter';
  ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.save_transaction_removing_pending(jsonb, uuid[])'::regprocedure), 'SECURITY INVOKER';
END $$;

ROLLBACK;
