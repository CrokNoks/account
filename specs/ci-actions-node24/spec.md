# Actions CI sous Node 24

## Le problème
GitHub avertit que `checkout`, `setup-node`, `google-github-actions/auth` et `setup-gcloud` tournent sous Node 20, obsolète. Sans mise à jour, les déploiements finiront par casser.

## Critères d'acceptation
- [ ] CA1 — Étant donné les deux workflows de déploiement passés à `checkout@v7`, `setup-node@v7`, `auth@v3` et `setup-gcloud@v3`, quand un déploiement se lance, alors il finit au vert et n'affiche plus d'avertissement « Node.js 20 is deprecated ».

## Retour arrière
Revert du commit et nouvelle release patch ; aucune migration ni donnée.

## Fichiers concernés
- À modifier : `.github/workflows/deploy-functions.yml` — checkout, setup-node, auth, setup-gcloud
- À modifier : `.github/workflows/firebase-deploy.yml` — checkout, setup-node, auth

Hors périmètre : `node-version: '22'` reste inchangé (aligné sur `engines.node` de `functions/package.json`) ; passer le runtime en 24 est une décision de prod distincte.
