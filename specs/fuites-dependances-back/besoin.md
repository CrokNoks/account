# Besoin — fuites-dependances-back

Cycle 2 du plan DDD/clean archi (Notion https://app.notion.com/p/4374e661a203819784f7d84501bd676b) : corriger les fuites de dépendances et supprimer les 9 exceptions temporaires de functions/.dependency-cruiser.cjs. Points : period-window sort de reporting/domain (vers periods/domain ou shared/domain) ; BudgetInitDto sort de periods.controller vers un DTO commun ; les mappers budget-payload et transaction-payload ne sont plus importés par l'infra de periods depuis d'autres modules ; ignored-legacy-field.decorator sort de accounts/infrastructure (shared/infrastructure) ; account-references.service quitte shared/application pour un module propriétaire ; period-window.spec n'importe plus un use case. Aucun changement de comportement. deps:check vert sans aucune exception. Lucas demande la FULL AUTONOMIE : pas de point de contrôle, trancher seul, livrer jusqu'en prod.

## Décisions prises en autonomie (Lucas a délégué)

- Pas de question métier : refactorisation sans changement de comportement (routes, réponses, écritures en base identiques).
- La spec précédente (specs/regles-dependances-back) a autorisé domain → domain d'un autre module ; ce cycle ne revient pas dessus.
