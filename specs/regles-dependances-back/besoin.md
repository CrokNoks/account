# Besoin — regles-dependances-back

Cycle 1 du plan DDD/clean archi (Notion https://app.notion.com/p/4374e661a203819784f7d84501bd676b) : ajouter dependency-cruiser au back (functions/) dans la vérification rapide et la CI, avec les règles : domain → seulement domain du module + shared/domain ; application ne dépend pas d'infrastructure ; pas d'import d'infrastructure d'un autre module ; shared ne dépend d'aucun module métier. Écarts actuels listés en exceptions temporaires (à supprimer au cycle 2). Carte des contextes dans docs/. Aucun changement de comportement. Lucas demande la FULL AUTONOMIE : pas de point de contrôle à lui soumettre, trancher seul, livrer jusqu'en prod.

## Décisions prises en autonomie (Lucas a délégué)

- Pas de question métier : besoin d'outillage, aucun comportement de l'API ne change.
- Carte des contextes : `CLAUDE.md` interdit toute doc hors `docs/{module}.md`. Elle va donc dans `PROJET.md` (fiche projet, rubrique Stack), pas dans un nouveau fichier de `docs/`.
- Les tests (`*.spec.ts`) sont soumis aux mêmes règles que le code qu'ils testent, sauf s'ils doivent importer l'infra d'un autre module (à voir en conception).
- Câblage NestJS (`*.module.ts` à la racine d'un module, `app.module.ts`, `main.ts`) : c'est la couche de composition, autorisée à tout importer.
- `auth/` et `supabase/` sont de l'infrastructure transverse.
