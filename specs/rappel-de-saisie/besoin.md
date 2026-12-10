# Besoin

Rappel de saisie : notification PWA le soir si aucune transaction n'a été saisie dans la journée (objectif : saisir au fil de l'eau plutôt que rattraper par l'import).

## Réponses de Lucas

- Heure : Lucas fait ses comptes le matin. Le rappel part vers 9 h et regarde ce qui s'est passé depuis l'exécution précédente (la veille à 9 h).
- Ce qui compte comme une saisie : une saisie vocale, un import, ou n'importe quelle transaction datée de la veille. Si l'un des trois a eu lieu, pas de rappel.
- Activation : pas d'avis de Lucas → hypothèse retenue : activation par appareil depuis Réglages (opt-in), tous les jours week-end compris.
- Comptes partagés : non tranché → hypothèse : on regarde les comptes de l'utilisateur et ceux qu'il peut écrire ; à confirmer.
- Coût : Cloud Scheduler facture la tâche (0,10 $/31 jours), pas ses exécutions ; 3 tâches gratuites par compte de facturation (https://cloud.google.com/scheduler/pricing). Une tâche quotidienne = 1 tâche.
- Mode : complet (nouvelle brique : service worker, Web Push, tâche planifiée → partie sensible).

## Réponses de Lucas (questions du canard)

- Saisie : toute transaction créée depuis l'exécution précédente (vocale, formulaire, import) annule le rappel, hors `pending`. L'import n'a pas besoin d'être marqué en base.
- Appareils : une notification par jour sur chaque appareil activé.
- Comptes : comptes possédés + comptes partagés en écriture ; un compte en lecture seule est ignoré.
