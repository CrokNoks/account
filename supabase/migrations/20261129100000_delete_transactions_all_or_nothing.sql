-- Suppression en lot de transactions, tout ou rien.
--
-- Avant : un DELETE ... IN (...) envoyé par l'API ; la RLS saute en silence les lignes non
-- supprimables, les autres étaient supprimées et validées, puis l'API levait 403 (suppression
-- partielle possible). Et les ids passaient dans l'URL (limite d'environ 200 ids).
-- Maintenant : les ids sont dans le corps de la requête, et UNE transaction base supprime tout
-- ou rien : si moins de lignes sont supprimées que d'ids distincts demandés, l'exception 42501
-- (traduite en 403 par l'API) annule la suppression de toutes les lignes.
--
-- SECURITY INVOKER : la RLS de l'appelant s'applique ; les triggers de la table s'exécutent.
--
-- Retour arrière (la fonction peut aussi rester inutilisée, l'API ne l'appelant plus) :
--   DROP FUNCTION IF EXISTS public.delete_transactions(uuid[]);
CREATE OR REPLACE FUNCTION public.delete_transactions(p_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_wanted integer;
  v_deleted integer;
BEGIN
  SELECT count(DISTINCT id) INTO v_wanted FROM unnest(p_ids) AS id;
  IF v_wanted = 0 THEN
    RETURN;
  END IF;

  DELETE FROM public.transactions WHERE id = ANY (p_ids);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted < v_wanted THEN
    RAISE EXCEPTION 'You do not have permission to modify this resource'
      USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_transactions(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_transactions(uuid[]) TO authenticated;
