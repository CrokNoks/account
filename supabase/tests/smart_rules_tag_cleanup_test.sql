-- Supprimer une étiquette la retire des règles intelligentes (smart_rules.tag_ids n'a pas de clé étrangère) :
-- sinon un import qui applique la règle écrit un id disparu dans transaction_tags et échoue en entier.
-- Lancement (Supabase local uniquement) : npm run test:sql
-- La migration 20261128100000_smart_rules_tag_cleanup.sql doit être appliquée. Tout est annulé à la fin (ROLLBACK).
BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000e1', 'srt-owner@example.com');
INSERT INTO public.accounts (id, name, owner_id) VALUES
  ('bbbbbbbb-0000-4000-8000-0000000000e1', 'Compte', 'aaaaaaaa-0000-4000-8000-0000000000e1'),
  ('bbbbbbbb-0000-4000-8000-0000000000e2', 'Autre', 'aaaaaaaa-0000-4000-8000-0000000000e1');
INSERT INTO public.tags (id, name, account_id) VALUES
  ('dddddddd-0000-4000-8000-0000000000e1', 'A supprimer', 'bbbbbbbb-0000-4000-8000-0000000000e1'),
  ('dddddddd-0000-4000-8000-0000000000e2', 'A garder', 'bbbbbbbb-0000-4000-8000-0000000000e1');
INSERT INTO public.smart_rules (id, account_id, pattern, tag_ids) VALUES
  ('eeeeeeee-0000-4000-8000-0000000000e1', 'bbbbbbbb-0000-4000-8000-0000000000e1', 'CARREFOUR',
   ARRAY['dddddddd-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e2']::uuid[]),
  ('eeeeeeee-0000-4000-8000-0000000000e2', 'bbbbbbbb-0000-4000-8000-0000000000e1', 'SEUL',
   ARRAY['dddddddd-0000-4000-8000-0000000000e1']::uuid[]),
  ('eeeeeeee-0000-4000-8000-0000000000e3', 'bbbbbbbb-0000-4000-8000-0000000000e2', 'AUTRE COMPTE',
   ARRAY['dddddddd-0000-4000-8000-0000000000e2']::uuid[]);

DELETE FROM public.tags WHERE id = 'dddddddd-0000-4000-8000-0000000000e1';

DO $$
BEGIN
  ASSERT (SELECT tag_ids FROM public.smart_rules WHERE id = 'eeeeeeee-0000-4000-8000-0000000000e1')
    = ARRAY['dddddddd-0000-4000-8000-0000000000e2']::uuid[],
    'l''id supprimé doit disparaître de la règle, l''autre rester';
  ASSERT (SELECT tag_ids FROM public.smart_rules WHERE id = 'eeeeeeee-0000-4000-8000-0000000000e2') = '{}'::uuid[],
    'une règle qui n''avait que cette étiquette garde une liste vide';
  ASSERT (SELECT tag_ids FROM public.smart_rules WHERE id = 'eeeeeeee-0000-4000-8000-0000000000e3')
    = ARRAY['dddddddd-0000-4000-8000-0000000000e2']::uuid[],
    'une règle d''un autre compte est intacte';
END $$;

ROLLBACK;
