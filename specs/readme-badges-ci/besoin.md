# Besoin — readme-badges-ci

README à jour : badges dynamiques (version via tag, dépendances via package.json, Node, état des workflows), correction du contenu (Node 24, env, vérification complète, déploiement par release, architecture, fonctionnalités vérifiées), et workflow CI sur push main (tests back + front) avec badge de tests.

## Constats (cadrage)
- Badge version figé à 2.6.0 (package.json : 4.24.5) ; Next.js 15 annoncé, projet en 16.
- Seuls workflows : déploiement sur tag `v*` (Hosting, Functions) ; aucun workflow sur push `main`.
- Prérequis « Node 20+ » alors que `functions/package.json` impose Node 24.
- Env : README cite `SUPABASE_SERVICE_ROLE_KEY` ; `functions/.env.example` a `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`, `PORT`. Pas de `.env.example` front ; le front lit `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Fonctionnalités vérifiées : raccourcis F2… existent (`frontend/src/shared/ui/layout/nav-config.ts`) ; catégorisation automatique = règles intelligentes + prédiction (`docs/smart-rules.md`).
