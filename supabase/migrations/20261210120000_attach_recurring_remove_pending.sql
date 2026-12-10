-- Rattacher une transaction à une récurrente : écriture de la transaction (lien déjà posé
-- dans metadata par le back) ET suppression de la facture `pending` de la même occurrence,
-- dans UNE transaction base de données : une occurrence ne compte jamais deux fois.
--
-- SECURITY INVOKER : la RLS de l'appelant s'applique (un compte en lecture seule est refusé
-- par l'upsert, 42501, avant toute suppression ; rien n'est écrit).
-- Garde-fous de la suppression, en plus de la liste d'ids envoyée par le back : même compte que
-- la transaction, encore `pending` et non pointée, même récurrente et même échéance d'origine
-- (metadata.recurringId / metadata.dueDate), et jamais la transaction elle-même.
-- Retour : nombre de factures supprimées.
--
-- Retour arrière : DROP FUNCTION public.save_transaction_removing_pending(jsonb, uuid[]);
-- (sans effet sur les tables ; la laisser est sans danger).
CREATE OR REPLACE FUNCTION public.save_transaction_removing_pending(
  p_transaction jsonb,
  p_remove_ids uuid[] DEFAULT '{}'::uuid[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_removed integer := 0;
BEGIN
  IF p_transaction IS NULL OR jsonb_typeof(p_transaction) <> 'object' THEN
    RAISE EXCEPTION 'p_transaction must be a JSON object' USING ERRCODE = '22023';
  END IF;

  PERFORM public.upsert_transactions(jsonb_build_array(p_transaction));

  IF COALESCE(array_length(p_remove_ids, 1), 0) > 0 THEN
    DELETE FROM public.transactions
    WHERE id = ANY (p_remove_ids)
      AND id <> (p_transaction->>'id')::uuid
      AND account_id = (p_transaction->>'account_id')::uuid
      AND pending
      AND NOT COALESCE(reconciled, false)
      AND metadata->>'recurringId' IS NOT NULL
      AND metadata->>'recurringId' = p_transaction->'metadata'->>'recurringId'
      AND metadata->>'dueDate' IS NOT NULL
      AND metadata->>'dueDate' = p_transaction->'metadata'->>'dueDate';
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  RETURN v_removed;
END;
$$;

REVOKE ALL ON FUNCTION public.save_transaction_removing_pending(jsonb, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_transaction_removing_pending(jsonb, uuid[]) TO authenticated;
