# Besoin

Les tests ne sont pas exécutés sur la pipeline GitHub (constat : les deux workflows de déploiement font install + build + deploy, sans aucun test). Lucas : « si tu me les limites en fonction de ce qui a changé sur chacune des apps, c'est-à-dire que tu vérifies si le front a changé, puis tu lances les tests, puis tu lances le déploiement, pareil pour le back. […] tu peux faire les modifications telles quelles, en full automatique. Si ça marche pas, tu reviendras en arrière. »

## Cadrage (orchestrateur, validé par Lucas)

- Back (`.github/workflows/deploy-functions.yml`) : si `functions/**`, `firebase.json` ou le workflow a changé → `npx tsc --noEmit`, `npx jest`, `npm run test:e2e` (sans base : faux dépôts, `test/e2e-env.ts`), puis build + déploiement. Sinon : ni tests ni déploiement.
- Front (`.github/workflows/firebase-deploy.yml`) : si `frontend/**`, `firebase.json` ou le workflow a changé → `npx tsc --noEmit`, `npm test`, puis déploiement. Sinon : ni tests ni déploiement.
- Un test en échec → pas de déploiement.
- « A changé » = depuis le tag de release précédent (déclenchement sur tag `v*`). Lancement manuel (`workflow_dispatch`) : tout est testé et déployé.
- Tests SQL hors périmètre (demandent Supabase dans la CI).
- `import/page.test.tsx` est instable en suite complète (dépassement de délai) : il ne doit pas bloquer un déploiement au hasard.
- Mode express, déploiement automatique ; retour arrière = revert.
