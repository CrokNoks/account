# Notifications — le rappel de saisie quotidien (Web Push)

Mise à jour : 2026-12-10 · Commit : e79dbb9 (cycle rappel-de-saisie, commits 3c64572..HEAD ; spec `specs/rappel-de-saisie/spec.md`, conception `conception.md`)

## Vocabulaire
- **Web Push** : notification envoyée par le service de notification du navigateur (Google, Apple, Mozilla, Microsoft) à un appareil, même si l'application est fermée.
- **Abonnement** : l'adresse secrète (« endpoint ») et les clés d'un appareil donné ; un appareil = un abonnement.
- **Service worker** : petit script du navigateur qui reçoit la notification et l'affiche.
- **VAPID** : paire de clés qui prouve au service de notification que c'est bien notre serveur qui envoie.
- **`pending`** : facture à venir, pas encore réelle (voir `transactions.md`).
- **Fenêtre** : la période regardée pour savoir si quelque chose a été saisi.

## Ce que fait le module
Chaque jour à 9 h (heure de Paris), un message « Rien saisi depuis hier » est envoyé aux appareils qui ont activé le rappel, sauf si une transaction réelle a été créée dans la fenêtre. Seul module du projet avec une tâche planifiée.

Code : `functions/src/notifications/` (`domain/`, `application/`, `infrastructure/`), `functions/src/main.ts`, `frontend/public/sw.js`, `frontend/src/features/notifications/`, migration `supabase/migrations/20261210100000_push_subscriptions.sql`.

## Règle de décision
Fonction pure `decideReminder` (`domain/reminder-decision.ts:24-43`). Testée : `reminder-decision.spec.ts` (aucune création, création dans la fenêtre, bornes incluse/exclue, déjà passé aujourd'hui, fuseau à 23 h 30, 5 jours de retard, jamais passé).
1. Si le dernier passage de la tâche pour cet appareil tombe le même jour (Europe/Paris) que maintenant : `already-run-today`, rien n'est fait (`:27-32`).
2. Début de fenêtre = le plus récent entre « maintenant − 48 h » et le dernier passage (sinon l'activation du rappel) (`:34-37`).
3. Si la dernière création non `pending` est à cet instant ou après : `entered`, pas de rappel (`:39-41`). Sinon : `remind` (`:42`).

Conséquences visibles :
- C'est la date de création de la ligne (`created_at`) qui compte, pas la date de la transaction ; saisie vocale, formulaire et import comptent pareil (spec H3, import non marqué).
- Une exécution sautée donne une fenêtre de 24 à 48 h, jamais plus.
- Sans aucune transaction : rappel.

## La tâche planifiée `dailyEntryReminder`
- `main.ts:71-86` : `onSchedule`, `0 9 * * *`, fuseau `Europe/Paris`, région `europe-west1`, `retryCount: 0` (pas de relance automatique). Elle journalise un résumé (`reminded, entered, skipped, expired, failed`).
- Hors Nest, sans token utilisateur : `reminder-job.ts:16-33` assemble un client Supabase avec la clé `service_role` et l'envoi `web-push`. Variables manquantes : erreur explicite (`required`, `:9-13`).
- Cas d'usage `SendEntryRemindersUseCase` (`application/send-entry-reminders.use-case.ts:20-66`) : lit tous les abonnements, décide pour chacun, envoie `{type:'reminder'}` (aucun texte, libellé ni montant).
  - Rappel envoyé ou `entered` : le passage est marqué (`last_run_at = now`).
  - Envoi refusé 404/410, ou clés invalides : l'abonnement est supprimé (`web-push.sender.ts:30-37`).
  - Autre erreur d'envoi : journal, pas de marquage (une relance réessaie cet appareil).
  - Le marquage a lieu après tous les envois, sans verrou : deux exécutions réellement simultanées pourraient notifier deux fois.
- Le service push abandonne une notification non livrée après 6 h (`TTL`, `web-push.sender.ts:25`).
- Chaque appareil abonné est traité séparément : un utilisateur avec plusieurs appareils les reçoit tous.
- Testé : `send-entry-reminders.use-case.spec.ts`, `web-push.sender.spec.ts`. La tâche elle-même (`main.ts`, `reminder-job.ts`) n'a pas de test.

## Base de données
Table `push_subscriptions` (migration lignes 2-11) : `id`, `user_id` (supprimée avec l'utilisateur), `endpoint` unique, `p256dh`, `auth`, `created_at` (= activation), `last_run_at`.
- Sécurité de ligne : un utilisateur ne peut que lire et supprimer ses propres lignes (`:17-23`). Aucune écriture directe.
- Fonctions SQL (toutes `SECURITY DEFINER`, `search_path` figé) :

| Fonction | Rôle | Qui peut l'appeler |
| --- | --- | --- |
| `subscribe_push(endpoint, p256dh, auth)` | Crée l'abonnement de l'utilisateur connecté ; si l'endpoint existe déjà (autre compte sur le même appareil), il est repris, avec activation remise à maintenant et `last_run_at` vidé (`:26-41`). Refuse sans utilisateur connecté (28000). | `authenticated` seulement (`:96-97`) |
| `push_reminder_candidates()` | Un abonnement par ligne + `latest_creation_at` : `max(created_at)` des transactions non `pending` des comptes possédés ou partagés en `write` ; ni libellé ni montant (`:45-67`). | `service_role` seulement (`:88,91`) |
| `mark_push_reminders_run(ids, at)` | Pose `last_run_at` (`:69-76`). | `service_role` seulement |
| `delete_push_subscriptions(ids)` | Supprime les abonnements (`:78-85`). | `service_role` seulement |

- Un compte partagé en lecture seule n'est pas compté (`:61-63`). Une transaction avec `pending` nul compte comme non `pending` (`IS NOT TRUE`, `:58`).
- Testé : `supabase/tests/push_subscriptions_test.sql` (`npm run test:sql`).

## Routes de l'API
Toutes derrière `SupabaseAuthGuard` posé sur le contrôleur (`notifications.controller.ts:77`) : jeton Bearer vérifié par la stratégie JWT (`auth/supabase.strategy.ts:32`) ; sans jeton valide, 401. Pas de middleware.

| Route | Effet |
| --- | --- |
| `GET /notifications/public-key` | Renvoie `{publicKey}` (variable `VAPID_PUBLIC_KEY`) ; erreur 500 si absente (`:82-87`). |
| `POST /notifications/subscription` | Corps `{endpoint, keys:{p256dh, auth}}`, réponse 204. Passe par `subscribe_push` avec le jeton de l'appelant : l'abonnement appartient à l'utilisateur connecté. |
| `DELETE /notifications/subscription` | Corps `{endpoint}` (URL https), 204. Suppression filtrée sur l'endpoint, sous la sécurité de ligne : on ne supprime que les siens, et supprimer un endpoint inexistant ou étranger répond 204 sans effet (`supabase-push-subscription.repository.ts:25-31`). |

- Liste blanche d'endpoints à l'abonnement (`domain/push-endpoint.ts`) : https, sans identifiants ni port autre que 443, hôte `fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com` ou `*.notify.windows.com`. Longueur max 2000 ; clés `p256dh` ≤ 200, `auth` ≤ 100. Le désabonnement n'applique pas la liste blanche, seulement « URL https ».
- Testé : `push-endpoint.spec.ts` ; e2e `functions/test/notifications.e2e-spec.ts` (anonyme refusé, abonnement 204, désabonnement 204, corps invalide, clé publique) avec faux dépôt dans `test/e2e-app.ts`. Vérification réelle : `functions/http/rappel-de-saisie.http`.

## Secrets et configuration
- Secrets Firebase (`defineSecret`, `main.ts:67-68`), liés à la seule tâche, absents de l'API : `SUPABASE_SERVICE_ROLE_KEY` (clé large côté Supabase), `VAPID_PRIVATE_KEY`.
- `.env` des fonctions : `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` (écrits par `.github/workflows/deploy-functions.yml` depuis les secrets GitHub du même nom). `SUPABASE_URL` existait déjà.
- Sans clés VAPID, la route de clé publique et la tâche échouent explicitement.

## Côté application (front)
- Service worker `frontend/public/sw.js` : pas de cache, pas d'interception réseau. À la réception d'une notification il affiche un texte fixe, en français ou en anglais selon `navigator.language` (`:10-20`), étiquette `entry-reminder` (une seule affichée à la fois). Au clic (`openTransactions`, `:22-52`) : recentre une fenêtre de l'app (`focus()` d'abord), puis la fait naviguer vers `/transactions` si `navigate()` est disponible et accepté (il est refusé sur une fenêtre non contrôlée par le SW) ; sinon, ou sans fenêtre ouverte, `openWindow('/transactions')`. Aucune erreur ne sort du handler. Logique testée dans `frontend/src/shared/sw.test.ts` (faux `self`).
- Écran Réglages : carte `EntryReminderCard` (`features/notifications/ui/entry-reminder-card.tsx`), textes dans `messages/fr.json` et `en.json` (espace `EntryReminder`). États : chargement (rien affiché), non disponible (navigateur sans Web Push ; texte conseillant sur iPhone d'ajouter l'app à l'écran d'accueil), bloqué (permission refusée), désactivé (bouton Activer), activé (bouton Désactiver).
- Activer (`api/use-entry-reminder.ts:32-54`) : demande la permission, enregistre `/sw.js`, lit la clé publique, s'abonne, envoie l'abonnement à l'API. Désactiver (`:56-68`) : supprime côté API puis se désabonne du navigateur. Une erreur affiche un toast « Impossible de modifier le rappel pour le moment ».
- L'état affiché vient du navigateur (abonnement local), pas de l'API : si l'abonnement a été supprimé côté serveur (expiré, repris par un autre compte), la carte peut encore afficher « activé ».
- Testé : `model/push.test.ts`, `ui/entry-reminder-card.test.tsx`. Le service worker n'a pas de test.

## Zones d'ombre
1. **Non vu en réel sur téléphone** : l'affichage de la notification, le clic et l'ouverture sur `/transactions`, et l'envoi par la tâche planifiée déployée n'ont pas été constatés sur l'appareil de Lucas ; le code ne le prouve pas.
2. Web Push sur iPhone exige l'app installée sur l'écran d'accueil (spec H6) : non vérifié.
3. Coût Cloud Scheduler et limite de 3 tâches gratuites par compte de facturation (spec H5) : non vérifiés côté console.
4. Activation « tous les jours, week-end compris », par appareil : hypothèse H1 non confirmée par Lucas.
5. Si l'envoi échoue un jour, le rappel du jour est perdu pour cet appareil (écart accepté, conception) ; la fenêtre de 48 h peut ensuite compter une saisie faite entre-temps.
6. Une transaction créée dans la fenêtre mais datée d'une autre période annule quand même le rappel (H3, voulu).
7. Heure d'exécution : Cloud Scheduler, sans garantie à la minute.
8. Suppression de la tâche au retour arrière : selon la conception, revert + `firebase deploy --force` ; non essayé.
9. Les textes de la notification sont fixes ; le code ne dit pas pourquoi « hier » alors que la fenêtre peut aller jusqu'à 48 h.
