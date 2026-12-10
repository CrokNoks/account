-- Clés d'anomalies ignorées : public.ignored_anomaly_keys (unicité, CHECK, RLS, cascade)
-- et nettoyage de metadata.ignoredAnomalies par la migration.
-- Lancement (Supabase local uniquement) : npm run test:sql
-- Les migrations 20261205100000_ignored_anomaly_keys.sql et 20261210110000_ignored_subscription_keys.sql doivent être appliquées. Tout est annulé (ROLLBACK).
BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000f1', 'iak-owner@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000f2', 'iak-writer@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000f3', 'iak-reader@example.com'),
  ('aaaaaaaa-0000-4000-8000-0000000000f4', 'iak-stranger@example.com');
INSERT INTO public.accounts (id, name, owner_id) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000f1', 'A', 'aaaaaaaa-0000-4000-8000-0000000000f1'),
  ('bbbbbbbb-0000-4000-8000-0000000000f2', 'B', 'aaaaaaaa-0000-4000-8000-0000000000f1');
INSERT INTO public.account_shares (account_id, user_id, permission) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000f1', 'aaaaaaaa-0000-4000-8000-0000000000f2', 'write'),
  ('bbbbbbbb-0000-4000-8000-0000000000f1', 'aaaaaaaa-0000-4000-8000-0000000000f3', 'read');

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  SET LOCAL ROLE authenticated;
END $$;
-- Insertion sans exception : 'ok' ou le SQLSTATE
CREATE FUNCTION pg_temp.ins(p_account uuid, p_key text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.ignored_anomaly_keys (account_id, key) VALUES (p_account, p_key);
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE TEMP TABLE iak_state (k text, v text);
GRANT ALL ON iak_state TO PUBLIC;

-- Nettoyage de l'ancien système (même instruction que la migration)
INSERT INTO public.transactions (id, account_id, category_id, date, description, amount, pending, metadata) VALUES
  ('eeeeeeee-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-0000000000f1', NULL, '2026-11-01', 'old', -100, false,
   '{"ignoredAnomalies": ["duplicate"], "dueDate": "2026-11-30"}'),
  ('eeeeeeee-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-0000000000f1', NULL, '2026-11-02', 'other', -100, false,
   '{"dueDate": "2026-11-30"}');
UPDATE public.transactions SET metadata = metadata - 'ignoredAnomalies' WHERE metadata ? 'ignoredAnomalies';
DO $$
BEGIN
  ASSERT (SELECT metadata FROM public.transactions WHERE id = 'eeeeeeee-0000-4000-8000-000000000001')
    = '{"dueDate": "2026-11-30"}'::jsonb, 'ignoredAnomalies retiré, les autres clés conservées';
  ASSERT (SELECT metadata FROM public.transactions WHERE id = 'eeeeeeee-0000-4000-8000-000000000002')
    = '{"dueDate": "2026-11-30"}'::jsonb, 'une transaction sans la clé est intacte';
END $$;

-- Propriétaire : insertion, unicité par compte, même clé sur un autre compte
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000f1');
INSERT INTO iak_state VALUES
  ('owner', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'DUP-TRS-11111111-1111-4111-8111-111111111111')),
  ('dup',   pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'DUP-TRS-11111111-1111-4111-8111-111111111111')),
  ('other', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f2', 'DUP-TRS-11111111-1111-4111-8111-111111111111')),
  ('bad1',  pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'DUP-TRS-zzz')),
  ('bad2',  pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'XX-TRS-11111111-1111-4111-8111-111111111111')),
  ('bad3',  pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'DUP-ZZZ-11111111-1111-4111-8111-111111111111')),
  ('cat',   pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'OUT-CAT-22222222-2222-4222-8222-222222222222')),
  ('sub',   pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'SUB-SER-0123456789abcdef0123456789abcdef')),
  ('sub2',  pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'SUB-SER-01234567-89ab-cdef-0123-456789abcdef')),
  ('sub_bad1', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'DUP-SER-01234567-89ab-cdef-0123-456789abcdef')),
  ('sub_bad2', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'SUB-SER-ZZZ'));
-- Pas d'UPDATE ni de DELETE (aucune politique) : sans effet
UPDATE public.ignored_anomaly_keys SET key = 'OUT-TRS-33333333-3333-4333-8333-333333333333';
DELETE FROM public.ignored_anomaly_keys;
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT v FROM iak_state WHERE k = 'owner') = 'ok', 'le propriétaire peut ignorer';
  ASSERT (SELECT v FROM iak_state WHERE k = 'dup') = '23505', 'la même clé deux fois sur un compte : unicité';
  ASSERT (SELECT v FROM iak_state WHERE k = 'other') = 'ok', 'la même clé sur un autre compte est permise';
  ASSERT (SELECT v FROM iak_state WHERE k = 'bad1') = '23514', 'clé mal formée refusée (id)';
  ASSERT (SELECT v FROM iak_state WHERE k = 'bad2') = '23514', 'clé mal formée refusée (code)';
  ASSERT (SELECT v FROM iak_state WHERE k = 'bad3') = '23514', 'clé mal formée refusée (cible)';
  ASSERT (SELECT v FROM iak_state WHERE k = 'cat') = 'ok', 'cible CAT acceptée';
  ASSERT (SELECT v FROM iak_state WHERE k = 'sub') = '23514', 'SUB-SER sans la forme UUID refusée';
  ASSERT (SELECT v FROM iak_state WHERE k = 'sub2') = 'ok', 'clé de série SUB-SER-{forme uuid} acceptée';
  ASSERT (SELECT v FROM iak_state WHERE k = 'sub_bad1') = '23514', 'la cible SER est réservée à SUB';
  ASSERT (SELECT v FROM iak_state WHERE k = 'sub_bad2') = '23514', 'SUB-SER mal formée refusée';
  ASSERT (SELECT count(*) FROM public.ignored_anomaly_keys WHERE account_id::text LIKE 'bbbbbbbb-0000-4000-8000-0000000000f_') = 4, 'ni UPDATE ni DELETE possibles : 4 clés intactes';
  ASSERT NOT EXISTS (SELECT 1 FROM public.ignored_anomaly_keys WHERE key LIKE 'OUT-TRS-3%'), 'aucune clé modifiée';
END $$;

-- Partage en écriture : insertion et lecture ok
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000f2');
INSERT INTO iak_state VALUES
  ('writer', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'OUT-TRS-44444444-4444-4444-8444-444444444444'));
INSERT INTO iak_state SELECT 'writer_sees', count(*)::text FROM public.ignored_anomaly_keys
  WHERE account_id = 'bbbbbbbb-0000-4000-8000-0000000000f1';
RESET ROLE;

-- Partage en lecture : lecture ok, insertion refusée par la RLS
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000f3');
INSERT INTO iak_state VALUES
  ('reader', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'OUT-TRS-55555555-5555-4555-8555-555555555555'));
INSERT INTO iak_state SELECT 'reader_sees', count(*)::text FROM public.ignored_anomaly_keys;
RESET ROLE;

-- Étranger : ne voit rien, ne peut rien insérer
SELECT pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000f4');
INSERT INTO iak_state VALUES
  ('stranger', pg_temp.ins('bbbbbbbb-0000-4000-8000-0000000000f1', 'OUT-TRS-66666666-6666-4666-8666-666666666666'));
INSERT INTO iak_state SELECT 'stranger_sees', count(*)::text FROM public.ignored_anomaly_keys;
RESET ROLE;

DO $$
BEGIN
  ASSERT (SELECT v FROM iak_state WHERE k = 'writer') = 'ok', 'partage write : insertion ok';
  ASSERT (SELECT v FROM iak_state WHERE k = 'writer_sees') = '4', 'partage write : voit les clés du compte A (3 + la sienne)';
  ASSERT (SELECT v FROM iak_state WHERE k = 'reader') = '42501', 'partage read : insertion refusée';
  ASSERT (SELECT v FROM iak_state WHERE k = 'reader_sees') = '4', 'partage read : lecture ok (compte A seulement)';
  ASSERT (SELECT v FROM iak_state WHERE k = 'stranger') = '42501', 'étranger : insertion refusée';
  ASSERT (SELECT v FROM iak_state WHERE k = 'stranger_sees') = '0', 'étranger : 0 ligne';
END $$;

-- Suppression du compte : cascade
DELETE FROM public.accounts WHERE id = 'bbbbbbbb-0000-4000-8000-0000000000f1';
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.ignored_anomaly_keys WHERE account_id = 'bbbbbbbb-0000-4000-8000-0000000000f1') = 0,
    'les clés du compte supprimé disparaissent';
  ASSERT (SELECT count(*) FROM public.ignored_anomaly_keys WHERE account_id = 'bbbbbbbb-0000-4000-8000-0000000000f2') = 1,
    'celles de l''autre compte restent';
END $$;

ROLLBACK;
