-- Rappel de saisie : abonnements Web Push (un par appareil) et accès étroit de la tâche planifiée.
CREATE TABLE public.push_subscriptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint     text NOT NULL UNIQUE,
  p256dh       text NOT NULL,
  auth         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(), -- activation du rappel sur l'appareil
  last_run_at  timestamptz                          -- dernier passage de la tâche (rappel envoyé ou non)
);
CREATE INDEX idx_push_subscriptions_user_id ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Lecture et suppression directes de ses propres abonnements seulement (le DELETE avec filtre exige la
-- lecture) ; la création passe par subscribe_push, la tâche par les fonctions ci-dessous.
CREATE POLICY "Read own push subscriptions"
  ON public.push_subscriptions FOR SELECT
  USING (user_id = auth.uid());

CREATE POLICY "Delete own push subscriptions"
  ON public.push_subscriptions FOR DELETE
  USING (user_id = auth.uid());

-- Active le rappel sur un appareil. Reprend l'appareil si un autre compte s'y était abonné.
CREATE FUNCTION public.subscribe_push(p_endpoint text, p_p256dh text, p_auth text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = auth.uid(), p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
        created_at = now(), last_run_at = NULL;
END $$;

-- Tâche planifiée : un abonnement + la dernière création non `pending` sur les comptes possédés
-- ou partagés en écriture (ni libellé ni montant).
CREATE FUNCTION public.push_reminder_candidates()
RETURNS TABLE (
  id uuid, endpoint text, p256dh text, auth text,
  created_at timestamptz, last_run_at timestamptz, latest_creation_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id, s.endpoint, s.p256dh, s.auth, s.created_at, s.last_run_at,
    (SELECT max(t.created_at)
       FROM public.transactions t
      WHERE t.pending IS NOT TRUE
        AND (
          t.account_id IN (SELECT a.id FROM public.accounts a WHERE a.owner_id = s.user_id)
          OR t.account_id IN (
            SELECT sh.account_id FROM public.account_shares sh
             WHERE sh.user_id = s.user_id AND sh.permission = 'write')
        )
    ) AS latest_creation_at
  FROM public.push_subscriptions s;
$$;

CREATE FUNCTION public.mark_push_reminders_run(p_ids uuid[], p_at timestamptz)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.push_subscriptions SET last_run_at = p_at WHERE id = ANY(p_ids);
$$;

CREATE FUNCTION public.delete_push_subscriptions(p_ids uuid[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.push_subscriptions WHERE id = ANY(p_ids);
$$;

-- Fonctions de la tâche : service_role uniquement.
REVOKE ALL ON FUNCTION public.push_reminder_candidates() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_push_reminders_run(uuid[], timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_push_subscriptions(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_reminder_candidates() TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_push_reminders_run(uuid[], timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_push_subscriptions(uuid[]) TO service_role;

-- Abonnement : utilisateurs connectés seulement.
REVOKE ALL ON FUNCTION public.subscribe_push(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.subscribe_push(text, text, text) TO authenticated;
