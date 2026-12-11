# Besoin

Oui on aligné tout sur 24. Normalement il n'y a pas de code a modifier

## Cadrage (orchestrateur)

- Back : runtime Cloud Functions = `engines.node` de `functions/package.json` (aujourd'hui "22") → "24". firebase-tools 15.39 : `nodejs24` en GA (fin de support 2028-10-31).
- Front : la fonction SSR de Hosting (`ssraccountc6a3f`, frameworksBackend) prend la version majeure du Node qui exécute le déploiement (firebase-tools `frameworks/index.js` : `engines.node` déduit de `process.versions.node`, valeurs 20/22/24) → donnée par `node-version` de la CI.
- CI : `node-version: '22'` → `'24'` dans `.github/workflows/deploy-functions.yml` et `.github/workflows/firebase-deploy.yml`.
- Types : `@types/node` aligné sur 24 dans `functions/` (^22) et `frontend/` (^20).
- Local : déjà en Node 24.21.
- Aucun code applicatif à modifier (hypothèse de Lucas, à confirmer par tsc/tests).
- Vérification réelle : release, workflows verts, runtime des deux fonctions en prod = nodejs24, API qui répond.
- Mode express ; retour arrière = revert + release (redéploie en 22).
