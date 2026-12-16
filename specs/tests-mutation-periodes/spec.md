# Tests de mutation : bascule de période et projection

## Le problème
Le run Stryker du 2026-12-17 (74fd88c) montre que deux fichiers qui touchent à l'argent laissent passer beaucoup de mutations : `period-switch.ts` 74,4 % (88 mutants survivants ou non couverts) et `period-projection.ts` 79,2 % (44). Une régression dans la bascule ou la projection pourrait donc passer les tests sans bruit. Les controllers et `main.ts` sont à 0 % : seuls les e2e les exécutent, et Stryker ne les lance pas. Ils faussent le score global.

## Critères d'acceptation
- [ ] CA1 — `npx stryker run --mutate src/periods/domain/period-switch.ts` (dans `functions/`) donne un score d'au moins 90 %.
- [ ] CA2 — Même mesure sur `src/reporting/domain/period-projection.ts` : au moins 90 %.
- [ ] CA3 — Chaque mutant restant (survivant ou non couvert) est listé dans `specs/tests-mutation-periodes/restants.md`, avec sa ligne et sa raison (équivalent, code mort, bug suspecté). Aucun n'est laissé sans explication.
- [ ] CA4 — Les tests ajoutés décrivent des règles métier de `docs/periods.md` (seuil de 15 jours, règle A, prochaine paie en `pending`, annulation de bascule, import à plusieurs bascules, tri des paies par date puis id) et de `docs/reporting.md` (projection de fin de période). Leurs noms sont lisibles par le métier, sans référence à une ligne ni à un mutant.
- [ ] CA5 — `period-switch.ts` et `period-projection.ts` ne changent pas (diff vide sur ces deux fichiers). Si un mutant révèle du code mort ou un bug, il est signalé dans `restants.md` et rien n'est corrigé.
- [ ] CA6 — `functions/stryker.config.json` exclut de `mutate` les `**/*.controller.ts`, `main.ts`, `app.controller.ts` et `*.module.ts`. Le rapport Stryker ne contient plus aucun de ces fichiers, et les autres fichiers sont toujours mutés.
- [ ] CA7 — Toute la suite jest passe, ainsi que `tsc --noEmit` et `npm run deps:check`.

## Règle critique
Le seuil de bascule de 15 jours (`SWITCH_THRESHOLD_DAYS`, `docs/periods.md` « Seuil de 15 jours ») : 14 jours d'écart ne déclenchent rien, 15 jours déclenchent. Les mutants aux lignes 406 et 443 (`<=` à la place de `<`, `>` inversé) y touchent. Les tests de bornes 14 / 15 jours sont écrits en premier. Ils doivent tuer ces mutants avant tout autre ajout.

## Retour arrière
Revert du ou des commits de tests et de la config sur `chore/add-stryker` ; aucune migration, aucune donnée, aucun déploiement (pas de push ni de release dans ce cycle).

## Parties sensibles
Aucune : tests et config seulement, le code qui calcule ne change pas. Si un mutant montre un défaut dans le calcul, le développeur s'arrête et le signale à Lucas, car corriger serait une partie sensible (argent).

## Ce qui change dans l'existant
Aucune règle de `docs/` n'est modifiée. Les tests décrivent des règles déjà documentées.

## Fichiers concernés
- À modifier : `functions/stryker.config.json` : ajout de `mutate` avec les exclusions (CA6).
- Tests, à modifier (ils existent) : `functions/src/periods/domain/period-switch.spec.ts`, `functions/src/reporting/domain/period-projection.spec.ts`.
- À créer : `specs/tests-mutation-periodes/restants.md` : mutants équivalents et leur raison (CA3).
- Pour les cas à écrire : `specs/tests-mutation-periodes/mutants.md` (132 entrées).
- Ne pas toucher : `functions/src/periods/domain/period-switch.ts`, `functions/src/reporting/domain/period-projection.ts`.

## Hors périmètre
- Les autres fichiers à faible score, et le score global.
- Un seuil Stryker bloquant en CI (`thresholds.break`), et le lancement de Stryker en CI.
- Corriger un bug ou nettoyer du code mort trouvé par un mutant.
- La fusion de la branche.

## Hypothèses
- Le seuil de 90 % par fichier est une proposition, pas une valeur confirmée par Lucas.
- Le motif `mutate` doit garder les défauts de Stryker (`src/**/*.ts`) et y ajouter les exclusions `!`, y compris les `*.spec.ts`. À vérifier au premier run.
- Les mutants de chaîne ou de tableau sans effet observable (par exemple `"Stryker was here"` dans une valeur jamais lue) sont probablement équivalents. Ils sont justifiés dans `restants.md`, sans test artificiel.
- Les mutants L262 de `period-switch.ts` (« NoCoverage » sur le tri par id à égalité de date) doivent pouvoir être couverts par un cas métier : deux lignes à la même date.

## Points ouverts
- Si un mutant révèle un bug ou du code mort : le corriger dans un cycle séparé ou le laisser tel quel ? La spec dit de le signaler seulement. Seul Lucas décide.

## Décisions de Lucas
- Seuil : 90 % par fichier ; s'il n'est pas atteignable sans test artificiel, l'écart est justifié dans `restants.md`.
- Bug ou code mort découvert : signalé seulement (restants.md + rapport), traité dans un cycle séparé (`/quickfix`).
