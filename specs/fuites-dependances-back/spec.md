# Fuites de dépendances du back : zéro exception

## Le problème
Le cycle précédent a posé des règles de dépendances (`npm run deps:check`) et listé 9 exceptions nommées « à supprimer au cycle 2 ». Elles masquent des fuites réelles entre couches et modules. On déplace les fichiers concernés au bon endroit, puis on supprime les exceptions. Refactorisation pure : routes, réponses et écritures en base identiques.

## Décisions (Lucas a délégué ; tranchées en lisant le code)
1. **`BudgetInitDto`** : utilisé par `periods.controller.ts` (lignes 51-125) et `reporting.controller.ts` (88-141). L'`infrastructure/` de l'un étant interdite à l'autre, il va dans `shared/infrastructure/dto/budget-init.dto.ts`. Il n'importe que des décorateurs déjà dans `shared/infrastructure` et `class-validator`.
2. **`toBudgetPayload` / `toTransactionPayload`** : utilisés par `supabase-budget.repository`, `supabase-transaction.repository` (+ `transaction-payload.spec.ts`) et `supabase-period.repository`. Une forme JSON attendue par des fonctions SQL ne se recopie pas (risque de divergence). Déplacés dans `shared/infrastructure/` (`budget-payload.ts`, `transaction-payload.ts`, spec avec). Comme `shared/` ne peut pas importer un module métier, leur paramètre est typé structurellement (les champs lus, au lieu de `BudgetInstance` / `Transaction`) ; les entités restent acceptées telles quelles par les appelants.
3. **`ignored-legacy-field.decorator.ts`** : déplacé tel quel dans `shared/infrastructure/` (utilisé par `accounts.controller.ts:30` et `transaction.dto.ts:13`).
4. **`AccountReferencesService`** : consommé par periods, recurring, reporting, smart-rules (controller) et transactions, via `AccountReferencesModule`. Il dépend à la fois de `categories` et de `tags` : aucun des deux n'en est propriétaire naturel. Il devient un module dédié `functions/src/account-references/` (`application/account-references.service(.spec).ts` + `account-references.module.ts`), ajouté à la liste des modules métier de la config. Les consommateurs l'importent par son `application/` (application d'un autre module : autorisée ; smart-rules importe depuis son controller, infra → application : autorisée). Le service garde son code et `DomainValidationError` (depuis `shared/domain/errors`).
5. **`period-window`** : fichier sans aucun import, consommé par `transactions/domain` (3 fichiers), `transactions/application`, `transactions/infrastructure`, et 9 use cases de `reporting/application`. Il va dans `shared/domain/period-window.ts` (noyau partagé), pas dans `periods/domain` (transactions et reporting dépendraient alors de periods). Tous les imports sont mis à jour.
6. **`period-window.spec.ts`** : le bloc « table de la règle critique (15 cas) » exerce `GetPeriodStatsUseCase` : il est déplacé tel quel dans `reporting/application/get-period-stats.window.spec.ts` (aucun cas supprimé ni modifié). Le reste (isInPeriodWindow, isNextPaie, filterPeriodWindow, periodLoadEndDate, toWindowPeriod) reste dans `shared/domain/period-window.spec.ts`, sans importer `Period`, `Category` ni application : des objets simples remplacent les entités (la fonction n'attend que `{startDate, endDate, isActive}` et `{id, isPeriodTrigger}`).
7. **Mécanique d'exceptions** : retirée de `.dependency-cruiser.cjs` (`EXCEPTIONS`, `withExceptions`) ; les 4 règles sont déclarées directement. Toute violation future échoue sans échappatoire.

## Critères d'acceptation
- [ ] CA1 — Quand on lance `npm run deps:check` dans `functions/`, alors elle réussit avec 0 violation et la configuration ne contient plus aucune exception ni mention « cycle 2 ».
- [ ] CA2 — Les 4 règles restent actives : un import fautif temporaire pour chacune (domain → application, application → infra, infra d'un autre module, shared → module métier) fait échouer la commande en nommant fichier et règle.
- [ ] CA3 — La règle de fenêtre de période est inchangée : les 15 cas de la table et les cas `isInPeriodWindow` / `isNextPaie` / `filterPeriodWindow` / `periodLoadEndDate` / `toWindowPeriod` passent, au même nombre qu'avant (aucun test supprimé, seulement déplacé).
- [ ] CA4 — Les routes concernées répondent comme avant : création de période avec budgets, mise à jour des budgets, simulation (reporting), création de transaction avec `description` héritée ignorée, compte avec `description` héritée ignorée ; les e2e existants passent.
- [ ] CA5 — La validation « catégorie / étiquette n'appartient pas au compte » (400 avant écriture) fonctionne toujours pour transactions, import en masse, récurrentes, règles intelligentes, périodes et simulations.
- [ ] CA6 — Le payload envoyé aux fonctions SQL de création de période, de remplacement de budgets et d'insertion de transactions est identique (tests de dépôt existants verts).
- [ ] CA7 — Vérification complète verte : `tsc`, `build`, `jest`, `test:e2e`, `deps:check`.
- [ ] CA8 — `docs/*.md` et `PROJET.md` ne citent plus les anciens chemins ; la carte des contextes liste `account-references` et ne parle plus d'exceptions.

## Règle critique
Le comportement de la fenêtre de période (`period-window`) ne change pas d'un octet : c'est elle qui détermine quelles transactions comptent dans les totaux. Le test existant (table de 15 cas + table `isInPeriodWindow`) est déplacé en premier, vu vert à son nouvel emplacement et avec le nouvel import, avant tout autre déplacement.

## Retour arrière
Revert des commits du cycle ; aucune migration ni donnée.

## Parties sensibles
Aucune : déplacements de fichiers sans changement de logique (le calcul de période et la validation sont déplacés, pas modifiés). Lucas a demandé aucun point de contrôle.

## Ce qui change dans l'existant
Aucune règle de `docs/` modifiée. Seule la règle d'outillage du cycle précédent change : les exceptions temporaires disparaissent (spec `regles-dependances-back`, CA5 devient « aucune exception »). Les références de chemin des docs sont mises à jour.

## Fichiers concernés
Schéma : pas de migration. Chemins vérifiés (Glob/Grep).
- Déplacer `functions/src/reporting/domain/period-window.ts` → `functions/src/shared/domain/period-window.ts` ; imports à corriger dans `transactions/domain/{recurring-attachment.ts,recurring-attachment.spec.ts,transaction.repository.interface.ts}`, `transactions/application/{get-transactions-by-account.use-case.ts,recurring-attachment.service.ts}`, `transactions/infrastructure/{supabase-transaction.repository.ts,supabase-transaction.repository.spec.ts}`, `reporting/application/{get-anomalies,get-budget-breakdown,get-evolution(+spec),get-period-projection,get-spending-pace,get-tag-details}.use-case.ts`, `load-period-forecast-input.ts`, `what-if-rhythm.ts`.
- Déplacer/scinder `functions/src/reporting/domain/period-window.spec.ts` → `functions/src/shared/domain/period-window.spec.ts` (cas purs) + créer `functions/src/reporting/application/get-period-stats.window.spec.ts` (table de 15 cas).
- Créer `functions/src/shared/infrastructure/dto/budget-init.dto.ts` ; modifier `periods/infrastructure/periods.controller.ts` et `reporting/infrastructure/reporting.controller.ts`.
- Déplacer `budgets/infrastructure/budget-payload.ts` et `transactions/infrastructure/transaction-payload.ts` (+ `.spec.ts`) → `shared/infrastructure/` ; modifier `supabase-budget.repository.ts`, `supabase-transaction.repository.ts`, `supabase-period.repository.ts`.
- Déplacer `accounts/infrastructure/ignored-legacy-field.decorator.ts` → `shared/infrastructure/` ; modifier `accounts.controller.ts`, `transactions/infrastructure/dto/transaction.dto.ts`.
- Déplacer `shared/application/account-references.service.ts` (+ `.spec.ts`) et `shared/account-references.module.ts` → `functions/src/account-references/` (`application/`, module à la racine) ; modifier les imports de 21 fichiers (use cases et specs de periods, recurring, reporting, transactions ; `smart-rules.controller.ts`) et les modules `periods`, `recurring`, `reporting`, `smart-rules`, `transactions`. `test/` n'y fait aucune référence (grep).
- Modifier `functions/.dependency-cruiser.cjs` (suppression des exceptions, ajout de `account-references` à `MODULES`).
- Modifier `PROJET.md` (carte des contextes, ligne « Écarts connus ») ; `docs/{accounts,periods,reporting,transactions,budgets,recurring,smart-rules}.md` là où ils citent `period-window`, `BudgetInitDto`, `account-references`, `ignored-legacy-field`.

## Hors périmètre
Cycles d'imports entre modules, règles côté front, nouveau découpage de `domain → domain` d'un autre module (accepté au cycle 1), déplacement d'autres fichiers sans fuite détectée.

## Hypothèses
- Le typage structurel des payloads suffit sans modifier les entités ; si le compilateur l'exige, adapter le type d'entrée sans toucher au JSON produit.
- Le nom `account-references` comme dossier de module ne heurte aucune règle de la config (à confirmer par `deps:check`).
- Le développeur relance `deps:check` après chaque déplacement ; toute violation nouvelle trouvée est corrigée, pas listée en exception.

## Points ouverts
Aucun.
