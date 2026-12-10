# Rappel de saisie

## Le problème
Lucas rattrape ses transactions par l'import bancaire au lieu de les saisir au fil de l'eau. Il fait ses comptes le matin : une notification PWA vers 9 h lui signale qu'il n'a rien saisi depuis la veille à 9 h.

## Critères d'acceptation
- [ ] CA1 — Étant donné un appareil où le rappel est activé, quand aucune transaction non `pending` n'a été créée (`created_at`) depuis l'exécution précédente (la veille à 9 h) sur ses comptes, alors une notification arrive vers 9 h.
- [ ] CA2 — Étant donné une transaction non `pending` créée depuis l'exécution précédente, par saisie vocale, formulaire ou import, quand la tâche passe, alors aucune notification.
- [ ] CA3 — Étant donné seulement des transactions `pending` (factures à venir) créées dans la fenêtre, quand la tâche passe, alors la notification part.
- [ ] CA4 — Étant donné un utilisateur qui n'a pas activé le rappel (ou l'a désactivé), quand la tâche passe, alors il ne reçoit rien ; l'activation se fait par appareil depuis Réglages, avec la permission de notification du navigateur.
- [ ] CA5 — Étant donné une création sur un compte possédé par l'utilisateur ou partagé avec lui en écriture, alors elle compte ; sur un compte partagé en lecture seule, elle est ignorée.
- [ ] CA6 — Étant donné une notification affichée, quand l'utilisateur l'ouvre, alors l'application s'ouvre sur l'écran de saisie (`/transactions`).
- [ ] CA7 — Étant donné deux exécutions dans la même fenêtre ou une relance de la tâche, alors chaque appareil activé ne reçoit qu'une notification par jour.
- [ ] CA8 — Étant donné un utilisateur avec plusieurs appareils activés, quand le rappel est dû, alors chacun reçoit la notification.

## Règle critique
La décision « rappeler ou non » : fenêtre = depuis l'exécution précédente ; pas de rappel dès qu'une transaction non `pending` a été créée dans la fenêtre sur les comptes de l'utilisateur (possédés + partage `write`), rappel sinon. Un faux rappel agace ; un rappel manquant fait perdre l'objectif. Fonction pure testée avant le code.

## Retour arrière
Revert + nouvelle livraison, puis suppression de la tâche planifiée Cloud Scheduler ; la table des abonnements push (migration) peut rester ou être supprimée par une migration de défaire.

## Parties sensibles
- Service worker + abonnement Web Push (front) : nouvelle brique d'architecture, absente aujourd'hui.
- Tâche planifiée quotidienne (back) : nouvelle brique d'architecture ; première tâche du projet, et elle lit les données de tous les utilisateurs hors requête authentifiée (contourne la RLS : voir H5).
- Stockage des abonnements push (nouvelle table, migration) et envoi des notifications (clés VAPID : nouveau secret).
- Détection de « saisie » (fenêtre de temps, fuseau `Europe/Paris`, `shared/domain/date-only.ts`) : règle critique ci-dessus.

## Ce qui change dans l'existant
Aucune règle de `docs/` n'est modifiée. Dépend du partage `read`/`write` (`docs/accounts.md`) et de `pending` (`docs/transactions.md`). L'import n'a pas besoin d'être marqué en base (confirmé par Lucas).

## Fichiers concernés
- À modifier : `functions/src/main.ts` — export de la tâche planifiée (`onSchedule`, `europe-west1`) à côté de `api`.
- À modifier : `functions/src/app.module.ts` — brancher le nouveau module.
- À modifier : `functions/test/e2e-app.ts` — faux dépôt si une nouvelle méthode de dépôt est exposée par l'API (abonnement).
- À modifier : `frontend/src/app/[locale]/(dashboard)/settings/page.tsx` — activer/désactiver le rappel.
- À modifier : `frontend/messages/fr.json`, `frontend/messages/en.json` — textes.
- À modifier : `firebase.json` — seulement si l'hébergement du service worker l'exige (à vérifier par le développeur).
- À créer : module `functions/src/notifications/` (`domain/` règle de décision, `application/`, `infrastructure/` contrôleur d'abonnement + dépôt `supabase-*.repository.ts`) ; le dossier n'existe pas.
- À créer : migration `supabase/migrations/` (table des abonnements) + test SQL `supabase/tests/*_test.sql` ; le projet gère le schéma par migrations.
- À créer : `frontend/public/` service worker ; `frontend/src/features/notifications/` (hook d'abonnement, UI).
- À créer : `functions/http/rappel-de-saisie.http` — vérification réelle (abonnement : appelant, autre utilisateur, anonyme).
- Tests : `*.spec.ts` à côté du domaine et des cas d'usage ; test front du composant d'activation.

## Hors périmètre
Heure réglable, rappel par e-mail, notifications autres que ce rappel, choix de jours (tous les jours, week-end compris), rattachement du rappel à un compte donné, marquage de l'import en base, statistiques d'usage.

## Hypothèses
- H1 (non confirmée) : activation opt-in par appareil depuis Réglages, tous les jours, week-end compris.
- H2 : le « jour » et le 9 h sont en `Europe/Paris` (`APP_TIME_ZONE`, `date-only.ts:13-20`) ; « vers 9 h » = Cloud Scheduler à 9 h, sans garantie à la minute. Première exécution après activation : fenêtre depuis l'activation si l'exécution précédente est plus ancienne.
- H3 : la date de la transaction n'entre pas en compte, seule sa création (`created_at`) ; une transaction créée dans la fenêtre mais datée d'une autre période annule donc le rappel (conséquence de la réponse de Lucas).
- H4 : la tâche lit sans token utilisateur ; le back n'a aucun accès « service » aujourd'hui (aucune occurrence `service_role` dans `functions/`). Elle exige un accès qui contourne la RLS, limité à ces lectures.
- H5 : coût : Cloud Scheduler facture la tâche (0,10 $/31 jours), 3 tâches gratuites par compte de facturation (besoin.md). À vérifier que le compte n'en a pas déjà 3 côté console.
- H6 : Web Push sur iOS exige la PWA installée sur l'écran d'accueil ; non vérifié sur l'appareil de Lucas.
- H7 : un abonnement expiré (refus du service push) est supprimé, sans nouvel essai.

## Points ouverts
Aucun.
