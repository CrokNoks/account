-- Suppression en lot de transactions, tout ou rien : public.delete_transactions(uuid[]).
-- Lancement (Supabase local uniquement) : npm run test:sql
-- La migration 20261129100000 doit être appliquée ; tout est annulé (ROLLBACK).
-- Cas : tout supprimable -> tout supprimé ; une ligne refusée par la RLS -> 42501 et aucune suppression ;
-- ids en double comptés une fois ; gros lot ; lot vide ; droits d'exécution.
BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000d1', 'dt-user@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000d2', 'dt-other@example.com');
-- A : compte du premier utilisateur ; B : compte de l'autre, partagé en lecture seule avec le premier
INSERT INTO public.accounts (id, name, owner_id) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000d1', 'A', 'aaaaaaaa-0000-4000-8000-0000000000d1'),
  ('bbbbbbbb-0000-4000-8000-0000000000d2', 'B', 'aaaaaaaa-0000-4000-8000-0000000000d2');
INSERT INTO public.account_shares (account_id, user_id, permission) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000d2', 'aaaaaaaa-0000-4000-8000-0000000000d1', 'read');

CREATE FUNCTION pg_temp.t(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('eeeeeeee-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- t(1..3) sur A, t(4) sur B, t(1000..1599) sur A (gros lot)
CREATE FUNCTION pg_temp.build() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM public.transactions WHERE account_id IN ('bbbbbbbb-0000-4000-8000-0000000000d1', 'bbbbbbbb-0000-4000-8000-0000000000d2');
  INSERT INTO public.transactions (id, account_id, category_id, date, description, amount, pending, metadata) VALUES
    (pg_temp.t(1), 'bbbbbbbb-0000-4000-8000-0000000000d1', NULL, '2026-11-01', 'A1', -100, false, '{}'),
    (pg_temp.t(2), 'bbbbbbbb-0000-4000-8000-0000000000d1', NULL, '2026-11-02', 'A2', -200, false, '{}'),
    (pg_temp.t(3), 'bbbbbbbb-0000-4000-8000-0000000000d1', NULL, '2026-11-03', 'A3', -300, false, '{}'),
    (pg_temp.t(4), 'bbbbbbbb-0000-4000-8000-0000000000d2', NULL, '2026-11-04', 'B1', -400, false, '{}');
  INSERT INTO public.transactions (id, account_id, category_id, date, description, amount, pending, metadata)
    SELECT pg_temp.t(n), 'bbbbbbbb-0000-4000-8000-0000000000d1', NULL, '2026-11-05', 'Gros ' || n, -1, false, '{}'
    FROM generate_series(1000, 1599) n;
END $$;
CREATE FUNCTION pg_temp.count_of(p_ids uuid[]) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.transactions WHERE id = ANY (p_ids) $$;
CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  SET LOCAL ROLE authenticated;
END $$;
-- Appel sans exception : 'ok' ou le SQLSTATE
CREATE FUNCTION pg_temp.del(p_ids uuid[]) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM public.delete_transactions(p_ids); RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE TEMP TABLE dt_state (r1 text, r2 text, r3 text, r4 text, r5 text, r6 text, left1 bigint, left2 bigint, left3 bigint, left4 bigint, left5 bigint);
GRANT ALL ON dt_state TO PUBLIC;
INSERT INTO dt_state DEFAULT VALUES;

-- 1. Tout supprimable : tout est supprimé
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000d1');
UPDATE dt_state SET r1 = pg_temp.del(ARRAY[pg_temp.t(1), pg_temp.t(2)]);
RESET ROLE;
UPDATE dt_state SET left1 = pg_temp.count_of(ARRAY[pg_temp.t(1), pg_temp.t(2), pg_temp.t(3)]);
DO $$
DECLARE s dt_state%ROWTYPE;
BEGIN
  SELECT * INTO s FROM dt_state;
  ASSERT s.r1 = 'ok', 'tout supprimable : ok, reçu ' || s.r1;
  ASSERT s.left1 = 1, 'seule t(3) reste, reste ' || s.left1;
END $$;

-- 2. Une ligne refusée par la RLS (compte B en lecture seule) : 42501 et AUCUNE suppression (les lignes de A restent)
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000d1');
UPDATE dt_state SET r2 = pg_temp.del(ARRAY[pg_temp.t(1), pg_temp.t(2), pg_temp.t(4)]);
RESET ROLE;
UPDATE dt_state SET left2 = pg_temp.count_of(ARRAY[pg_temp.t(1), pg_temp.t(2), pg_temp.t(3), pg_temp.t(4)]);
DO $$
DECLARE s dt_state%ROWTYPE;
BEGIN
  SELECT * INTO s FROM dt_state;
  ASSERT s.r2 = '42501', 'ligne refusée : 42501, reçu ' || s.r2;
  ASSERT s.left2 = 4, 'refus partiel : aucune suppression, restent ' || s.left2;
END $$;

-- 3. Ids en double comptés une fois : {t1, t1, t2} supprime 2 lignes sans refus
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000d1');
UPDATE dt_state SET r3 = pg_temp.del(ARRAY[pg_temp.t(1), pg_temp.t(1), pg_temp.t(2)]);
RESET ROLE;
UPDATE dt_state SET left3 = pg_temp.count_of(ARRAY[pg_temp.t(1), pg_temp.t(2), pg_temp.t(3)]);
DO $$
DECLARE s dt_state%ROWTYPE;
BEGIN
  SELECT * INTO s FROM dt_state;
  ASSERT s.r3 = 'ok', 'doublons : ok, reçu ' || s.r3;
  ASSERT s.left3 = 1, 'doublons : t(3) seule reste, reste ' || s.left3;
END $$;

-- 4. Gros lot (600 ids, bien au-delà de la limite d'URL) : tout supprimé ; avec une ligne refusée en plus : rien supprimé
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000d1');
UPDATE dt_state SET r4 = pg_temp.del(ARRAY(SELECT pg_temp.t(n) FROM generate_series(1000, 1599) n) || pg_temp.t(4));
RESET ROLE;
UPDATE dt_state SET left4 = pg_temp.count_of(ARRAY(SELECT pg_temp.t(n) FROM generate_series(1000, 1599) n));
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000d1');
UPDATE dt_state SET r5 = pg_temp.del(ARRAY(SELECT pg_temp.t(n) FROM generate_series(1000, 1599) n));
RESET ROLE;
UPDATE dt_state SET left5 = pg_temp.count_of(ARRAY(SELECT pg_temp.t(n) FROM generate_series(1000, 1599) n));
DO $$
DECLARE s dt_state%ROWTYPE;
BEGIN
  SELECT * INTO s FROM dt_state;
  ASSERT s.r4 = '42501' AND s.left4 = 600, 'gros lot + ligne refusée : 42501 et 600 restent, reçu ' || s.r4 || ' / ' || s.left4;
  ASSERT s.r5 = 'ok' AND s.left5 = 0, 'gros lot supprimable : tout supprimé, reçu ' || s.r5 || ' / ' || s.left5;
END $$;

-- 5. Lot vide : rien à faire, pas d'erreur
SELECT pg_temp.build();
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000d1');
UPDATE dt_state SET r6 = pg_temp.del(ARRAY[]::uuid[]);
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT r6 FROM dt_state) = 'ok', 'lot vide : ok';
  ASSERT pg_temp.count_of(ARRAY[pg_temp.t(1), pg_temp.t(2), pg_temp.t(3), pg_temp.t(4)]) = 4, 'lot vide : rien supprimé';
END $$;

-- 6. Droits : authenticated seulement, et la fonction reste SECURITY INVOKER (la RLS de l'appelant s'applique)
DO $$
BEGIN
  ASSERT NOT has_function_privilege('anon', 'public.delete_transactions(uuid[])', 'EXECUTE'), 'anon ne peut pas exécuter';
  ASSERT NOT has_function_privilege('public', 'public.delete_transactions(uuid[])', 'EXECUTE'), 'PUBLIC ne peut pas exécuter';
  ASSERT has_function_privilege('authenticated', 'public.delete_transactions(uuid[])', 'EXECUTE'), 'authenticated peut exécuter';
  ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.delete_transactions(uuid[])'::regprocedure), 'SECURITY INVOKER';
END $$;

ROLLBACK;
