# Besoin — tests-mutation-periodes

Renforcer les tests unitaires de periods/domain/period-switch.ts et reporting/domain/period-projection.ts pour tuer les mutants Stryker survivants qui comptent, et exclure de Stryker les controllers et main.ts (couverts par les e2e). Sur la branche chore/add-stryker (non fusionnée).

## Constats (cadrage)
- Run Stryker du 2026-12-17 (branche chore/add-stryker, 74fd88c) : global 74,6 %.
- period-switch.ts : 74,4 %, 88 mutants survivants ou non couverts.
- period-projection.ts : 79,2 %, 44 mutants survivants ou non couverts.
- Controllers et main.ts : 0 % (exécutés seulement par les e2e, que Stryker ne lance pas).
- Rapport : functions/reports/mutation/mutation.json (non suivi).
