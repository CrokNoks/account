-- Rappel de saisie : abonnements push, accès de la tâche (push_reminder_candidates & co) et droits.
-- Lancement (Supabase local uniquement) : npm run test:sql
-- La migration 20261210100000_push_subscriptions.sql doit être appliquée. Tout est annulé (ROLLBACK).
BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'ps-owner@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'ps-writer@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'ps-reader@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000a4', 'ps-stranger@example.com');
INSERT INTO public.accounts (id, name, owner_id) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000a1', 'A', 'aaaaaaaa-0000-4000-8000-0000000000a1'),
  ('bbbbbbbb-0000-4000-8000-0000000000a2', 'B', 'aaaaaaaa-0000-4000-8000-0000000000a4');
INSERT INTO public.account_shares (account_id, user_id, permission) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a2', 'write'),
  ('bbbbbbbb-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a3', 'read'),
  ('bbbbbbbb-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-0000000000a3', 'read');

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  SET LOCAL ROLE authenticated;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(uuid) TO PUBLIC;

-- Abonnements des quatre utilisateurs (un appareil chacun)
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000a1');
SELECT public.subscribe_push('https://push.example/owner', 'k1', 'a1');
RESET ROLE;
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000a2');
SELECT public.subscribe_push('https://push.example/writer', 'k2', 'a2');
RESET ROLE;
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000a3');
SELECT public.subscribe_push('https://push.example/reader', 'k3', 'a3');
RESET ROLE;

-- Transactions : non pending et pending sur A, pending sur B
INSERT INTO public.transactions (id, account_id, date, description, amount, pending, created_at) VALUES
  ('eeeeeeee-0000-4000-8000-0000000000a1', 'bbbbbbbb-0000-4000-8000-0000000000a1', '2026-12-01', 'ok', -100, false, '2026-12-09 10:00+00'),
  ('eeeeeeee-0000-4000-8000-0000000000a2', 'bbbbbbbb-0000-4000-8000-0000000000a1', '2026-12-01', 'later pending', -100, true, '2026-12-10 07:00+00'),
  ('eeeeeeee-0000-4000-8000-0000000000a3', 'bbbbbbbb-0000-4000-8000-0000000000a2', '2026-12-01', 'other', -100, false, '2026-12-10 06:00+00');

-- Droits de la tâche : service_role seulement
SET LOCAL ROLE service_role;
DO $$
DECLARE r record;
BEGIN
  -- propriétaire et partage write voient la création non pending de A (CA5), pas la pending (CA3)
  SELECT * INTO r FROM public.push_reminder_candidates() WHERE endpoint = 'https://push.example/owner';
  ASSERT r.latest_creation_at = '2026-12-09 10:00+00', 'propriétaire : dernière création non pending de A';
  ASSERT r.last_run_at IS NULL, 'jamais passé';
  SELECT * INTO r FROM public.push_reminder_candidates() WHERE endpoint = 'https://push.example/writer';
  ASSERT r.latest_creation_at = '2026-12-09 10:00+00', 'partage write : compte compté';
  -- partage read (A et B) : ignoré malgré une création sur B de 06:00
  SELECT * INTO r FROM public.push_reminder_candidates() WHERE endpoint = 'https://push.example/reader';
  ASSERT r.latest_creation_at IS NULL, 'partage read : aucune création comptée';
END $$;
SELECT public.mark_push_reminders_run(
  ARRAY(SELECT id FROM public.push_subscriptions WHERE endpoint = 'https://push.example/owner'),
  '2026-12-10 08:00+00');
DO $$
BEGIN
  ASSERT (SELECT last_run_at FROM public.push_subscriptions WHERE endpoint = 'https://push.example/owner') = '2026-12-10 08:00+00',
    'last_run_at posé';
  PERFORM public.delete_push_subscriptions(ARRAY(SELECT id FROM public.push_subscriptions WHERE endpoint = 'https://push.example/reader'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE endpoint = 'https://push.example/reader'), 'abonnement expiré supprimé';
END $$;
RESET ROLE;

-- Un utilisateur connecté ou anonyme n'appelle pas les fonctions de la tâche
CREATE FUNCTION pg_temp.try_sql(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
GRANT EXECUTE ON FUNCTION pg_temp.try_sql(text) TO PUBLIC;

SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000a4');
DO $$
BEGIN
  ASSERT pg_temp.try_sql('SELECT * FROM public.push_reminder_candidates()') = '42501', 'authenticated : candidates refusé';
  ASSERT pg_temp.try_sql('SELECT public.mark_push_reminders_run(ARRAY[]::uuid[], now())') = '42501', 'authenticated : mark refusé';
  ASSERT pg_temp.try_sql('SELECT public.delete_push_subscriptions(ARRAY[]::uuid[])') = '42501', 'authenticated : delete refusé';
  -- les abonnements des autres ne sont pas lisibles
  ASSERT (SELECT count(*) FROM public.push_subscriptions) = 0, 'aucune lecture des abonnements des autres';
  -- reprise de l'appareil du propriétaire par un autre compte
  PERFORM public.subscribe_push('https://push.example/owner', 'k9', 'a9');
END $$;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT user_id FROM public.push_subscriptions WHERE endpoint = 'https://push.example/owner') = 'aaaaaaaa-0000-4000-8000-0000000000a4',
    'reprise de l''appareil';
END $$;
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000a4');
-- DELETE : seulement ses lignes
DELETE FROM public.push_subscriptions WHERE endpoint = 'https://push.example/writer';
RESET ROLE;
DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE endpoint = 'https://push.example/writer'), 'pas de suppression d''un autre utilisateur';
END $$;

SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000a4');
DELETE FROM public.push_subscriptions WHERE endpoint = 'https://push.example/owner';
RESET ROLE;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE endpoint = 'https://push.example/owner'), 'suppression de son abonnement';
END $$;

-- Anonyme
SET LOCAL ROLE anon;
DO $$
BEGIN
  ASSERT pg_temp.try_sql('SELECT public.subscribe_push(''x'', ''y'', ''z'')') = '42501', 'anon : subscribe refusé';
  ASSERT pg_temp.try_sql('SELECT * FROM public.push_reminder_candidates()') = '42501', 'anon : candidates refusé';
END $$;
RESET ROLE;

ROLLBACK;
