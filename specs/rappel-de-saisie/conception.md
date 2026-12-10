# Conception — rappel de saisie

Full auto demandé par Lucas : cette conception est écrite puis appliquée sans point de contrôle.

## Ce que ça décide
Pour un appareil abonné : (date/heure de l'exécution, activation, dernier passage, dernière création non `pending` sur ses comptes) → rappeler, ne pas rappeler, ou ignorer (déjà passé aujourd'hui).

## L'algorithme (fonction pure `decideReminder`, `notifications/domain/reminder-decision.ts`)
1. Si `lastRunAt` tombe le même jour `Europe/Paris` que `now` → `already-run-today` (CA7, relance, double exécution).
2. `windowStart = max(now - 48 h, lastRunAt ?? activatedAt)`.
3. Si `latestCreationAt >= windowStart` → `entered` (pas de rappel, CA2).
4. Sinon → `remind` (CA1, CA3 : les `pending` ne comptent pas, ils sont exclus en SQL).

Fenêtre en retard ou sautée : la borne est le dernier passage mémorisé par appareil (`last_run_at`, posé que l'on ait notifié ou non), sinon l'activation (H2), bornée à 48 h. Une exécution sautée un jour donne donc une fenêtre de 24 à 48 h, jamais plus. Une exécution en retard de quelques minutes décale la fenêtre suivante d'autant (une saisie dans ce créneau a déjà été vue par le passage précédent).

## Données et structure
- Table `push_subscriptions` (user_id, endpoint unique, p256dh, auth, created_at = activation, last_run_at). RLS : un utilisateur ne peut que supprimer ses lignes. Ni lecture ni écriture directe d'autre part.
- Abonnement : fonction SQL `subscribe_push(endpoint, p256dh, auth)` (SECURITY DEFINER, `user_id = auth.uid()`, `ON CONFLICT (endpoint)` reprend l'appareil si un autre compte s'y reconnecte). Une seule transaction ; la prise en charge d'un endpoint existant exige de connaître l'URL d'endpoint (secrète, non devinable).
- Accès hors RLS (la tâche n'a pas de token utilisateur), le plus étroit possible : deux fonctions SQL SECURITY DEFINER, `search_path` figé, `REVOKE` pour `PUBLIC/anon/authenticated`, `GRANT EXECUTE` à `service_role` seul :
  - `push_reminder_candidates()` : une ligne par abonnement avec `latest_creation_at` = `max(created_at)` des transactions `pending = false` des comptes possédés ou partagés en `write` (CA5) ; ne renvoie ni libellé ni montant.
  - `mark_push_reminders_run(ids[], at)` : pose `last_run_at`.
  La suppression d'un abonnement expiré (H7) passe par `delete_push_subscriptions(ids[])` du même type. Le code de la tâche n'utilise que ces trois fonctions ; la clé service reste cependant une clé large côté Supabase : elle n'est lue que par la tâche (jamais par les routes).
- Back : `notifications/` (domain : règle, interfaces ; application : abonnement, désabonnement, envoi du rappel ; infrastructure : contrôleur, dépôts, envoi `web-push`). La tâche `onSchedule` (9 h Europe/Paris, europe-west1) assemble ces classes à la main, sans Nest.
- Texte : la notification part sans texte (charge utile `{type:'reminder'}`) ; le service worker choisit fr/en d'après `navigator.language`. Raison : le back ne connaît pas la langue de l'appareil et le service worker ne peut pas utiliser `next-intl`. Aucun montant ni libellé n'y figure. Les textes de l'écran Réglages sont dans `messages/fr.json` et `en.json`.
- Envoi : `web-push` (nouvelle dépendance). Réponse 404/410 → abonnement supprimé ; autre erreur → log, `last_run_at` non posé (relance possible sans doublon car rien n'a été reçu).

## Cas particuliers
- Sans transaction du tout : `latestCreationAt = null` → rappel.
- Heures comparées en instants (`timestamptz`), le jour `Paris` n'intervient que pour l'idempotence, via `todayDateOnly` (`shared/domain/date-only.ts`).
- Deux exécutions réellement simultanées pourraient notifier deux fois (marquage après envoi, sans verrou) : accepté, Cloud Scheduler n'en lance qu'une.
- Sans clés VAPID, la tâche et la route de clé publique échouent explicitement.

## Retour arrière
Revert + nouvelle livraison, suppression de la tâche Cloud Scheduler ; la table peut rester.

## Alternative écartée
Lire la table avec la clé service directement (`.from(...)`) : plus simple mais plus large ; les fonctions dédiées bornent ce que la tâche peut faire. Marquer « envoyé » seulement (au lieu de « passé ») : une relance après un jour sans rappel re-décidait sur une fenêtre réduite et envoyait un faux rappel.

## Cas de test
| Entrées | Résultat | Pourquoi |
| --- | --- | --- |
| aucune création | remind | CA1 |
| création dans la fenêtre | entered | CA2 |
| création juste avant `windowStart` | remind | borne |
| création exactement à `windowStart` | entered | borne incluse |
| `lastRunAt` aujourd'hui (Paris) | already-run-today | CA7 |
| `lastRunAt` hier 9 h, création hier 8 h | remind | la saisie d'avant le dernier passage ne compte pas |
| `lastRunAt` il y a 5 jours | fenêtre = 48 h | borne |
| jamais passé, activation il y a 3 h, création il y a 4 h | remind | H2 |
| `lastRunAt` à 23 h 30 Paris la veille (UTC = même jour) | pas already-run | fuseau |
| SQL : `pending` seul, compte partagé `read`, partagé `write`, étranger | latest_creation_at selon CA3, CA5 | |
| SQL : `service_role` seul peut appeler | anon/authenticated refusés | accès étroit |

## Écarts à la conception (après garde-fou)
- La table a aussi une politique SELECT sur ses propres lignes (un `DELETE` filtré exige la lecture) ; aucune lecture des abonnements des autres.
- Retour arrière : revert + déploiement `firebase deploy --force` supprime la tâche planifiée (plus de suppression manuelle dans Cloud Scheduler).
- Si l'envoi échoue un jour, le rappel du jour est perdu pour cet appareil (le passage n'est pas marqué, mais la fenêtre de 48 h peut ensuite compter une saisie) : accepté.
- `SUPABASE_SERVICE_ROLE_KEY` et `VAPID_PRIVATE_KEY` sont des secrets Firebase (`defineSecret`) liés à la seule tâche ; ni `.env` commun ni workflow. Endpoint d'abonnement limité aux hôtes des services push ; des clés p256dh/auth invalides suppriment l'abonnement.
