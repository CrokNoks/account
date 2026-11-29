# Dépôt des transactions : gros lots d'ids et filtres uniques

## Le problème
Après une écriture (`save`, `saveMany`, `saveTransfer`) et pour une suppression en lot, le dépôt envoie tous les ids dans l'URL (`.in('id', …)`) sans découpage, alors que les autres lectures par ids sont découpées par 200. Un import qui rattrape des saisies (taille indéterminée) peut dépasser la limite d'URL et échouer. Par ailleurs, les deux lectures par compte dupliquent leurs filtres et ont déjà divergé (la non paginée ignore `periodWindow`).

## Critères d'acceptation
- [ ] CA0 (mesure d'abord) — Étant donné la stack locale, quand on envoie des requêtes `.in('id', …)` de taille croissante, alors le nombre d'ids à partir duquel la requête est refusée est noté dans cette spec (section « Mesure CA0 »). Décision : limite < 2000 ids → CA1 et CA2 s'appliquent ; limite > 20000 → CA1 et CA2 abandonnés (on garde CA3) ; entre les deux → on s'arrête et on remonte à Lucas.
- [ ] CA1 — Étant donné une écriture de plus d'ids que la limite mesurée, quand le dépôt relit les lignes écrites, alors il renvoie toutes les lignes, dans l'ordre d'entrée.
- [ ] CA2 — Étant donné une suppression en lot (au-delà de la limite mesurée), quand au moins une ligne n'est pas supprimable (RLS), alors l'erreur est 403 « You do not have permission to modify this resource » et aucune ligne du lot n'est supprimée ; quand tout est supprimable, tout est supprimé. Le décompte compare aux ids distincts demandés.
- [ ] CA3 — Étant donné les deux lectures par compte, quand on les appelle avec les mêmes options, alors elles appliquent le même jeu de filtres (la non paginée applique `periodWindow` si fourni) et les appelants actuels obtiennent les mêmes résultats qu'avant.

## Règle critique
CA2 : refus partiel RLS = 403 et aucune ligne supprimée (tout ou rien). Un découpage en plusieurs `DELETE` par paquets ne le garantit pas : il faut une seule transaction base. Test écrit avant le code (test SQL si fonction SQL).

Aujourd'hui (`supabase-transaction.repository.ts`, `deleteMany`) : un seul `DELETE … IN` ; la RLS saute en silence les lignes non supprimables, les autres sont supprimées et validées, puis le décompte lève 403. La suppression partielle est donc possible (`docs/transactions.md`, zone d'ombre « suppression partielle »). L'atomicité n'est pas acquise aujourd'hui.

## Mesure d'impact
- Indicateur qui doit bouger : erreurs évitées (échecs d'écriture/suppression sur gros lots ; zéro divergence entre les deux lectures).
- Équipe qui en profite : Performance.
- Comment on le mesure : la mesure CA0 elle-même ; tests de gros lots (au-delà de la limite) au vert ; aucun nouvel indicateur de production ajouté.

## Exploitation
- À voir en prod : le warning existant « Read-back after write failed » ; erreurs 403/5xx de `DELETE …/transactions/bulk`.
- Retour arrière : revert du commit (si une migration SQL est ajoutée, la fonction peut rester inutilisée) ; aucune donnée à corriger.
- Feature flag : non.

## Parties sensibles
Aucune (décision de Lucas dans `besoin.md`).

## Ce qui change dans l'existant
Change la règle « Suppressions : lignes comptées » de `docs/transactions.md` (un seul DELETE, décompte → 403, suppression partielle possible). Décision de Lucas (option A, confirmé par Lucas) : si CA0 montre qu'il faut découper, la suppression en lot passe à tout ou rien, dans une seule transaction base (ex. fonction SQL recevant les ids dans le corps) qui annule tout si elle supprime moins de lignes que d'ids distincts demandés. Même 403, mais plus aucune ligne supprimée. Changement de comportement voulu ; la zone d'ombre « suppression partielle » de la doc est résolue (y compris le lot mêlant des comptes aux droits différents). Si CA0 conclut à l'abandon, `deleteMany` reste tel quel et la zone d'ombre demeure.

## Fichiers concernés
- À modifier : `functions/src/transactions/infrastructure/supabase-transaction.repository.ts` — `readBack` (l.403), `deleteMany` (l.375), `findAllByAccount` (l.50) et `findAllByAccountUnpaginated` (l.156) : filtres partagés.
- À modifier : `functions/src/transactions/infrastructure/supabase-transaction.repository.spec.ts` — tests CA1 à CA3 (fichier existant).
- Utilisés : `functions/src/shared/infrastructure/chunk.ts` (`chunk`, `IDS_CHUNK_SIZE` = 200).
- À créer si CA2 s'applique : migration dans `supabase/migrations/` (modèle : `20261030100300_atomic_create_transactions.sql`) avec la fonction de suppression en lot ; Glob/Grep n'en trouve aucune d'équivalente.
- À créer : un `.http` dans `http/` à la racine (convention du projet, p. ex. `http/suppressions-204.http` existant) pour la mesure CA0 et la vérification réelle.
- Appelants à ne pas casser : `functions/src/transactions/infrastructure/transactions.controller.ts:518-540` (seul à passer `periodWindow`), `bulk-delete-transactions.use-case.ts:58,126`, `bulk-update-transactions.use-case.ts:60`, `apply-period-switch.service.ts:155,302`, et les use cases de `reporting/application/`.

## Hors périmètre
- Plafonner la taille du lot côté API (le DTO de suppression en lot n'a pas de `ArrayMaxSize`).
- Les autres lectures par ids (déjà découpées).
- Changer l'ordre ou la pagination des deux lectures.

## Hypothèses
- La mesure CA0 n'a pas été faite dans cette étape (cadreur sans accès à la stack) : à faire en premier par le développeur ; aucune limite n'est supposée.
- Aucun appelant actuel ne passe `periodWindow` à la version non paginée (grep : seul le contrôleur de liste le passe, à la paginée), donc CA3 ne change aucun résultat existant.
- Le découpage de `findAllByAccountUnpaginated` par paquets d'ids existe déjà (l.161) et reste.
- Le schéma est géré par migrations SQL (`supabase/migrations/`), pas par `synchronize`.

## Points ouverts
- Aucun si CA0 donne < 2000 ou > 20000 ; sinon Lucas tranche (voir CA0).
- Aucun de plus.

## Mesure CA0
Mesure du 2026-11-29, stack locale (Kong sur 54321), GET `.in('id', uuids)` via supabase-js : 100, 150 et 200 ids = 200 OK ; 250, 300, 400, 500, 1000, 2000, 5000, 10000, 20000, 40000 ids = HTTP 414 « URI too long » (URL d'environ 8 Ko, soit 39 caractères par UUID).
Limite observée = entre 201 et 250 ids (la limite est la longueur d'URL, pas le nombre) ; décision = < 2000 : CA1, CA2 et CA3 s'appliquent. Le paquet de 200 reste juste sous la limite.
Réserve : mesure locale ; la limite de la prod Supabase (passerelle différente) peut différer.
