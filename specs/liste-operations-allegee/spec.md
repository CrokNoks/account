# Liste des opérations allégée

## Le problème
`transaction-list.tsx` (écran Opérations) fait 573 lignes et porte 19 `useState` : filtres, page, sélection, pointage et dialogues y sont mêlés. Chaque évolution d'un filtre ou de la sélection oblige à relire tout le fichier, et les règles d'écran (filtres appliqués, page 1, sélection remise à zéro) ne sont testées qu'à travers le composant entier. Coût : lisibilité et risque de régression à chaque retouche. Aucun changement visible : l'écran se comporte exactement comme avant.

## Critères d'acceptation
- [ ] CA1 — Filtres saisis / appliqués : saisir un filtre (recherche, catégorie, tags, montants, dates) ne change pas la liste ; « Appliquer » envoie les valeurs saisies et revient à la page 1 ; les identifiants venus d'un lien restent appliqués. « Réinitialiser » vide la saisie et les filtres appliqués (identifiants du lien compris), remet le filtre d'état à « Toutes » et revient à la page 1.
- [ ] CA2 — Filtre d'état : un clic sur un des 4 boutons s'applique tout de suite, revient à la page 1 et se combine avec les autres filtres ; le compteur de filtres actifs compte l'état différent de « Toutes ».
- [ ] CA3 — Filtres d'un lien (`initialFilters`) : l'écran démarre filtré sur les `ids`, la catégorie et l'état « À pointer » du lien ; sans lien, aucun de ces filtres n'est envoyé.
- [ ] CA4 — Changer de période (choix de l'écran ou panneau) ramène à la page 1 ; la période « toutes » n'envoie aucune période.
- [ ] CA5 — Sélection : elle est remise à zéro dès que le compte, la page, la période, les filtres ou la recherche changent (y compris au retour sur une page déjà visitée), reste intacte tant que rien ne change, et seuls les ids de la page affichée partent aux actions en lot.
- [ ] CA6 — Message de dépointage : dépointer une ligne pointée depuis « Facture à venir » pendant la session (pointage simple ou en lot) propose « Remettre en facture à venir » ; une ligne pointée avant ou un pointage en échec n'en propose pas.
- [ ] CA7 — Les filtres, la page, la sélection et la mémoire de pointage vivent chacun dans un hook du dossier `model/` (comme `use-period-switch-notice`), avec des tests unitaires propres à chaque hook ; `transaction-list.test.tsx` passe sans aucun changement d'attente.
- [ ] CA8 — Taille : `transaction-list.tsx` passe sous environ 300 lignes et le composant `TransactionList` ne garde que 5 `useState` au plus (19 aujourd'hui).
- [ ] CA9 — Vérification réelle : un script Playwright jetable (front, back et Supabase locaux) joue filtres saisis/appliqués, réinitialisation, filtre d'état, page, période et sélection sur l'écran Opérations avant puis après le refactor ; les résultats sont identiques.

## Règle critique
La sélection est remise à zéro dès que son périmètre (`selectionScope` : compte + options envoyées à la liste, donc page, période, filtres appliqués, recherche, état) change, y compris en revenant sur une page déjà visitée. Une règle fausse enverrait aux actions en lot (suppression, pointage) des ids que l'utilisateur ne voit plus. Le test unitaire du hook de sélection est écrit avant le déplacement du code.

## Mesure d'impact
- Indicateur qui doit bouger : lisibilité du code — lignes de `transaction-list.tsx` (573 → < ~300) et `useState` du composant (19 → ≤ 5). Comportement de l'écran inchangé (indicateur de non-régression : 0 attente modifiée dans `transaction-list.test.tsx`, résultats Playwright avant/après identiques).
- Équipe qui en profite : Performance (changer l'écran Opérations coûte moins cher).
- Comment on le mesure : `wc -l` et décompte des `useState` avant/après, notés dans le commit ou le compte rendu ; tests des hooks verts.

## Exploitation
- Rien de nouveau à voir en prod : pas de log ni de donnée touchés ; front seulement.
- Retour arrière : `git revert` des commits du refactor.
- Feature flag : non (comportement identique, pas de changement visible).

## Parties sensibles
Aucune (confirmé par Lucas : « mode complet, pas de partie sensible »).

## Ce qui change dans l'existant
Aucune règle de `docs/transactions.md` ne change. Les règles de la section « Front » (filtre d'état, sélection remise à zéro, message de dépointage, liens `initialFilters`) restent vraies telles quelles ; seule leur référence de code (`ui/transaction-list.tsx`, `selectionScope`, `pointedFromUpcoming`) bougera vers les nouveaux hooks, à mettre à jour par le documentaliste.

## Fichiers concernés
- À modifier : `frontend/src/features/transactions/ui/transaction-list.tsx` — état sorti vers les hooks ; la pagination (`generatePageNumbers`, rendu) peut aussi sortir.
- À créer (aucun n'existe, Glob vérifié) dans `frontend/src/features/transactions/model/` :
  - `use-transaction-filters.ts` — saisie, filtres appliqués, filtre d'état, réinitialisation, compteur, options de requête
  - `use-list-selection.ts` — sélection par scope, ids envoyés en lot
  - `use-pointed-from-upcoming.ts` — mémoire de session du pointage depuis « Facture à venir »
  - éventuellement `use-list-page.ts` (page, retour page 1 au changement de période) si le gain est net
- Tests à créer : un `.test.ts(x)` à côté de chaque hook ci-dessus (modèle : `use-period-switch-notice.test.tsx`).
- Tests existants, à ne pas modifier : `frontend/src/features/transactions/ui/transaction-list.test.tsx` (520 lignes, filet). Contraintes qu'il pose : les props de `TransactionFilters` (`setMinAmount`, `onApply`, `stateFilter`, `onStateChange`, `toPointCount`…) et les mocks (`../api/*`, `use-account-store`) doivent rester valables ; le composant continue d'appeler `useTransactions(accountId, options)` avec les mêmes options.
- Non touchés : `transaction-filters.tsx` (interface de props conservée), `app/[locale]/(dashboard)/transactions/page.tsx` (seul appelant externe avec le test de page), `frontend/e2e/` (le script Playwright reste dans le scratchpad, non committé).

## Hors périmètre
- Tout changement de comportement ou d'apparence de l'écran Opérations.
- `EditTransactionDialog`, actions de pointage/suppression et API (`../api/*`) : ne bougent pas, sauf ce qu'impose le branchement des hooks.
- Back, base de données, `docs/` (mise à jour par le documentaliste après coup).
- Ajout du script Playwright à la suite `frontend/e2e/` (la recette n'existe plus, jetable seulement).

## Hypothèses
- Pas de nouvelle brique d'architecture : de simples hooks React (`useState`/`useReducer`) locaux à la feature, déjà pratiqués (`use-period-switch-notice`). Non confirmé par Lucas au-delà de « pas de partie sensible ».
- Le nombre exact de hooks (3 ou 4) est laissé au développeur tant que CA7 et CA8 tiennent ; la pagination n'est sortie que si elle allège vraiment.
- « ≤ 5 `useState` dans le composant » compte les `useState` écrits dans `TransactionList` seul, pas ceux des hooks.
- Le script Playwright n'a pas de compte e2e dédié depuis la suppression de la recette (2026-11-25) : il utilise un utilisateur du Supabase local.

## Points ouverts
Aucun.
