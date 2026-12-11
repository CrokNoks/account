# Tests avant déploiement sur la CI

## Le problème
Les deux workflows de déploiement (back, front) font install + build + deploy sans aucun test : un correctif cassé peut partir en prod. Le filtre « qu'est-ce qui a changé » existe déjà dans les deux fichiers (`dorny/paths-filter`) mais son résultat n'est jamais utilisé.

## Critères d'acceptation
- [ ] CA1 — Sur chacun des deux workflows, quand un tag `v*` est poussé : si des fichiers de l'app ont changé depuis le tag précédent (back : `functions/**`, `firebase.json` ou son workflow ; front : `frontend/**`, `firebase.json` ou son workflow), les tests de cette app tournent (back : `tsc --noEmit`, `jest`, `test:e2e` ; front : `tsc --noEmit`, `npm test`) puis le déploiement n'a lieu que s'ils sont tous verts ; si rien n'a changé, ni tests ni déploiement. Un lancement manuel (`workflow_dispatch`) teste et déploie tout.

## Retour arrière
Revert du commit des workflows puis nouveau tag ; aucune migration ni donnée.

## Fichiers concernés
- Modifier : `.github/workflows/deploy-functions.yml` — étapes conditionnées au filtre, tests avant build/déploiement
- Modifier : `.github/workflows/firebase-deploy.yml` — idem pour le front ; `import/page.test.tsx` (instable en suite complète, cf. `PROJET.md`) ne doit pas bloquer au hasard (nouvel essai ciblé de ce fichier)
- Lu seulement : `functions/test/e2e-env.ts` — e2e du back sans base (faux dépôts)

## Hors périmètre
Tests SQL (demandent Supabase dans la CI) ; autres workflows.

## Hypothèses
- « Depuis le tag précédent » : le filtre doit comparer au tag `v*` précédent (checkout avec historique et tags), pas à `HEAD~1` ; à vérifier dans la config du filtre.
- Le filtre actuel ne distingue pas le déclenchement manuel : `workflow_dispatch` force tests et déploiement.
