# Période suivante dans l'espace « Et si » (cycle 4)

Cycle 4 de `specs/simulation-et-si/plan.md`. Reprend CA6 et la règle critique (c) de `specs/simulation-et-si/spec-globale.md`. S'appuie sur les cycles 1 à 3 (v4.23.0).

## Le problème
Lucas voit dans « Et si » l'effet de budgets simulés sur la période en cours, mais pas sur celle d'après, qui n'existe pas encore. Une économie ou une dépense de ce mois change le point de départ du mois suivant ; il ne le voit qu'une fois la période créée.

## Critères d'acceptation
- [ ] CA1 — Étant donné la période active avec une fin et une période fermée avant elle, quand Lucas choisit « Période suivante », alors l'écran montre une période simulée qui commence le lendemain de la fin de l'active, a la même durée en jours qu'elle, n'a aucune transaction réelle, et dont les budgets de départ sont les montants par défaut des nouvelles périodes (0 si non configuré), chaque montant modifiable.
- [ ] CA2 — Étant donné des budgets simulés sur l'active, quand « Période suivante » est affichée, alors son solde de départ = le prévu de fin simulé de l'active, au centime (sans budget simulé sur l'active : son prévu enregistré). Modifier un budget de l'active met à jour la suivante, même quand on revient la voir : les saisies de l'active sont gardées quand on change de vue.
- [ ] CA3 — Le prévu de fin de la suivante = son départ + budgets de revenus et virements entrants − budgets de dépenses, d'épargne et de virements sortants (règle du prévu, `docs/reporting.md`) ; il est affiché à côté du prévu de la même période sans aucune modification (active enregistrée + montants par défaut), avec l'écart.
- [ ] CA4 — La suivante affiche une courbe du solde « À venir » jour par jour : elle part du solde de départ (la veille du début) ; chaque budget y est réparti au rythme de la dernière période fermée avant l'active (règle du cycle 3) ; son dernier point égale son prévu de fin, au centime.
- [ ] CA5 — Le point bas de la suivante (solde et jour) est affiché, comparé à celui de la même période sans modification.
- [ ] CA6 — Étant donné « Période suivante » affichée, quand Lucas modifie un budget de la suivante, alors seule la suivante bouge (le prévu de l'active ne change pas) ; changer de vue (active ↔ suivante) garde les saisies des deux vues tant qu'on reste dans l'espace ; « Réinitialiser » n'efface que les saisies de la vue affichée ; quitter l'espace efface tout ; rien n'est enregistré (budgets, périodes, montants par défaut).
- [ ] CA7 — Étant donné « Période suivante » affichée, quand Lucas appuie sur « Appliquer aux défauts » (avec confirmation), alors les budgets simulés **de la suivante** deviennent les montants par défaut (même geste que le cycle 2, catégorie retirée = 0, signes d'un virement conservés) ; les budgets simulés de l'active ne sont pas écrits.
- [ ] CA8 — Étant donné une active sans fin, ou sans période fermée avant elle (ou dont la précédente n'a pas de fin), alors « Période suivante » affiche un message qui dit pourquoi, sans courbe ni chiffre inventé. Lisible et utilisable sur téléphone, en français et en anglais.

## Règle critique
**Le chaînage tombe juste au centime.** (c) Départ de la suivante = prévu de fin simulé de l'active, calculé par la même règle que les stats (pas un second calcul) ; (a) dernier point de la courbe de la suivante = son prévu de fin ; (b) pour chaque catégorie, la somme répartie sur les jours = son budget. Testée avant le code : cas calculés à la main, dont un virement sortant (défaut négatif), un budget non divisible par les poids, une active dont le prévu simulé diffère de l'enregistré, une suivante sans aucun défaut (courbe plate = départ), une active en retard de plusieurs mois (départ et point du jour -1 cohérents), une précédente plus courte ou plus longue que l'active (poids 0 au-delà, reliquat au dernier jour), un défaut ou une catégorie supprimés (ignorés sans erreur).

## Retour arrière
Revert du commit + nouvelle livraison ; aucune migration, aucune donnée (lecture seule ; seul « Appliquer aux défauts » écrit, via la route existante).

## Parties sensibles
- Chaînage active → suivante : calcul qui touche l'argent (départ = prévu simulé de l'active, prévu et courbe de la suivante sans réel, sens des virements). Cas d'usage `simulate-what-if-next-period` relu avec la fonction pure, qui reste inchangée mais reçoit des tests pour le jour d'ancrage `-1`.
- Le reste (écran, bascule de vue, textes, route, `.http`) n'est pas sensible.

## Ce qui change dans l'existant
Aucune règle modifiée. Ajoute à `docs/reporting.md` / `docs/budgets.md` la règle « Période suivante simulée ». Réutilise sans changer : `computePeriodForecast`, `buildWhatIfCurve` (déjà capable de partir du jour -1 : jours restants `0…fin`), le rythme passé du cycle 3, `findTemplatesByAccount` et `proposedAmountForPeriod` (défauts, comme le brouillon `draft-init`).

## Chemins d'exposition
Aucune règle de visibilité nouvelle. Un chemin : la nouvelle route de lecture, sous `SupabaseAuthGuard` du contrôleur, accès au compte par la base (RLS) comme `forecast-simulation` et `what-if-curve` : lecteur d'un compte partagé = peut simuler ; autre utilisateur ou anonyme = rien. « Appliquer » = route existante `PUT budget-templates` (écriture exigée par la RLS). Les autres écrans ne changent pas.

## Fichiers concernés
Vérifiés par Glob/Grep (le schéma est géré par `supabase/migrations/` : aucune migration ici).
- Créer : `functions/src/reporting/application/simulate-what-if-next-period.use-case.ts` (+ `.spec.ts`) — charge l'active, la précédente fermée, les défauts ; calcule départ, prévu et courbes
- Modifier : `functions/src/reporting/application/simulate-what-if-curve.use-case.ts` — extraire seulement ce qui est partagé (période précédente, poids par catégorie, mise en forme d'une ligne) sans changer son comportement ; ses tests actuels restent verts
- Modifier : `functions/src/reporting/infrastructure/reporting.controller.ts` (route `POST periods/:periodId/reporting/what-if-next`, DTO à côté de `WhatIfCurveDto` l. 126) ; `functions/src/reporting/reporting.module.ts` (cas d'usage, et dépôt de budgets déjà injecté)
- Modifier : `functions/src/reporting/domain/what-if-curve.spec.ts` — départ au jour -1, sans `known`
- Front, créer : `frontend/src/features/budgets/api/use-what-if-next.ts`
- Front, modifier : `frontend/src/features/budgets/ui/what-if-screen.tsx` (+ `what-if-screen.test.tsx`) — bascule « Période active / Période suivante », saisies séparées par vue, toutes deux gardées en mémoire (état de l'écran) au changement de vue, « Réinitialiser » limité à la vue affichée ; la suivante reçoit aussi les saisies de l'active dans sa requête ; `frontend/src/features/budgets/ui/what-if-curve.tsx` si le premier point (veille du début) demande un ajustement ; `frontend/src/features/reporting/model/types.ts` ; `frontend/messages/fr.json`, `frontend/messages/en.json`
- Créer : `http/et-si-periode-suivante.http` — vérification réelle (légitime, lecteur, autre utilisateur, anonyme ; active sans fin, sans précédente). Le dossier `http/` est à la racine (`http/et-si-courbe.http` existe).
- `functions/test/e2e-app.ts` : inchangé (aucune méthode de dépôt nouvelle).
- Découpage conseillé : (1) tests de la règle critique + cas d'usage, (2) route + `.http`, (3) écran.

## Hors périmètre
- Enregistrer ou créer la période suivante ; la simuler avec des transactions ou récurrentes.
- Période suivante de la suivante, durée choisie, « autre période » que l'active.
- Appliquer les budgets simulés de l'active (hors périmètre depuis la spec d'ensemble).
- Modifier Projection, trésorerie prévue, Budgets.

## Hypothèses
Non confirmées par Lucas (tranchées par le code, « full auto ») :
1. **Dates** : début = lendemain de la fin de l'active (comme le brouillon `get-period-draft.use-case.ts:44-51` et la règle de chevauchement de `docs/periods.md`) ; fin = début + (durée de l'active en jours) − 1, conformément au besoin (« même durée »), et non « +1 mois » du brouillon. Les dates réelles de création peuvent donc différer légèrement.
2. **Rythme passé** : la dernière période **fermée** avant l'active (`findPrevious` de l'active), celle du cycle 3 ; l'active n'est pas finie. Jours au-delà de la durée de cette précédente = poids 0 ; catégorie sans dépense passée = égalité, reliquat au dernier jour.
3. **Récurrentes et paie** : non ajoutées, les budgets les couvrent (comme au cycle 3). Aucune transaction ne vient de l'active ni d'ailleurs : réel = 0, prévu = départ + Σ revenus budgétés − Σ dépenses budgétées. Les `pending` ou transactions déjà saisies après la fin de l'active sont ignorées (décision du besoin : « aucune transaction réelle »).
4. **Sens des virements** : le signe du montant par défaut (négatif = sortant, sinon entrant), par `transferDirection(montant, 0)` déjà utilisé par le brouillon et le calcul du prévu ; le signe est conservé dans la simulation (comme à l'écran Budgets) et écrit tel quel par « Appliquer ». Pas de moyenne historique : le brouillon n'en tient plus compte pour le montant.
5. **Départ** : prévu de fin simulé de l'active (budgets simulés de l'active, sinon enregistrés), défini par `forecastBalance` de `computePeriodForecast` ; il inclut donc les `pending`, comme le prévu affiché. Point de départ de la courbe : la veille du début de la suivante, au solde de départ.
6. **Comparaison** : « enregistré » pour la suivante = active enregistrée + montants par défaut. Point bas comparé à cette référence, comme au cycle 3.
7. **Appliquer aux défauts depuis cette vue** : seuls les budgets de la suivante sont écrits (CA7). Si la suivante n'a pas été modifiée, elle copie les défauts actuels (effet nul) ; le bouton reste actif seulement si la suivante a été modifiée.
8. **Active en retard** (sa fin est passée) : la suivante est simulée normalement (début dans le passé, courbe entièrement à venir depuis la veille du début).
9. **Droits** : lecture seule suffit pour simuler ; « Appliquer » exige l'écriture (refus RLS, message d'échec existant du cycle 2).
10. Les montants par défaut d'une catégorie supprimée sont ignorés (comme le brouillon).

## Points ouverts
- Aucun bloquant. À valider avec la conception : (1) durée « même nombre de jours » plutôt que « un mois » ; (2) rythme = dernière fermée avant l'active ; (3) « Appliquer » depuis cette vue n'écrit que la suivante.
