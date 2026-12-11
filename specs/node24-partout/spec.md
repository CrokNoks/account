# Node 24 partout

## Le problème
Le runtime en prod (fonctions et SSR du front) et la CI tournent en Node 22, alors que le poste local est déjà en Node 24. Lucas veut tout aligner sur 24 (besoin : « aligné tout sur 24 »).

## Critères d'acceptation
- [ ] CA1 — Étant donné `engines.node` de `functions/package.json`, `node-version` des deux workflows de déploiement et `@types/node` de `functions/` et `frontend/` passés à 24, quand la release est déployée, alors les deux workflows finissent au vert, l'API répond, et les deux fonctions en prod (API et SSR du front) tournent en `nodejs24`.

## Règle critique
Aucune règle métier touchée ; la vérification de non-régression est `tsc`, `build` et les tests complets sous Node 24, sans modification de code applicatif.

## Hypothèses
- Aucun code applicatif à modifier (hypothèse de Lucas, à confirmer par `tsc`, build et tests). Si un correctif devient nécessaire, on s'arrête et on le signale.
- Le runtime de la fonction SSR du front suit le Node qui exécute le déploiement (`node-version` de la CI), pas un réglage dans le dépôt.
- `nodejs24` est en GA dans firebase-tools 15.39, support jusqu'au 2028-10-31.

## Parties sensibles
Aucune.

## Retour arrière
Revert du commit et release patch (redéploie en Node 22) ; aucune migration ni donnée.

## Fichiers concernés
- Modifier : `/Users/lucas/Projects/perso/account-v2/functions/package.json` — `engines.node` "22" → "24" (ligne 10), `@types/node` ^22.10.7 → ^24 (ligne 60) ; régénérer le lockfile
- Modifier : `/Users/lucas/Projects/perso/account-v2/frontend/package.json` — `@types/node` ^20 → ^24 (ligne 50) ; régénérer le lockfile
- Modifier : `/Users/lucas/Projects/perso/account-v2/.github/workflows/deploy-functions.yml` — `node-version` '22' → '24' (ligne 37)
- Modifier : `/Users/lucas/Projects/perso/account-v2/.github/workflows/firebase-deploy.yml` — `node-version` '22' → '24' (ligne 39)
- Tests : aucun à ajouter ; vérification par `.http` non applicable (pas de nouvelle route), contrôle du runtime après déploiement.
