-- smart_rules.tag_ids (UUID[]) n'a pas de clé étrangère : supprimer une étiquette laissait son id dans les
-- règles, puis un import qui appliquait la règle écrivait cet id dans transaction_tags (FK) et échouait en entier.
-- 1. À la suppression d'une étiquette, son id est retiré des règles du même compte (SECURITY DEFINER : la
--    suppression ne doit pas dépendre du droit d'écriture sur les règles).
-- 2. Nettoyage des ids déjà orphelins.
-- Retour arrière : DROP TRIGGER tags_remove_from_smart_rules ON public.tags;
--                  DROP FUNCTION public.remove_tag_from_smart_rules();
-- (les ids retirés des règles ne se restaurent pas : ils désignaient des étiquettes qui n'existent plus).

CREATE OR REPLACE FUNCTION public.remove_tag_from_smart_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.smart_rules
  SET tag_ids = array_remove(tag_ids, OLD.id)
  WHERE account_id = OLD.account_id AND tag_ids @> ARRAY[OLD.id];
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_tag_from_smart_rules() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tags_remove_from_smart_rules ON public.tags;
CREATE TRIGGER tags_remove_from_smart_rules
  AFTER DELETE ON public.tags
  FOR EACH ROW
  EXECUTE FUNCTION public.remove_tag_from_smart_rules();

UPDATE public.smart_rules r
SET tag_ids = COALESCE(
  (SELECT array_agg(t.id) FROM public.tags t WHERE t.id = ANY (r.tag_ids)),
  '{}'::uuid[]
)
WHERE r.tag_ids IS NOT NULL
  AND EXISTS (SELECT 1 FROM unnest(r.tag_ids) x(id) WHERE NOT EXISTS (SELECT 1 FROM public.tags t WHERE t.id = x.id));
