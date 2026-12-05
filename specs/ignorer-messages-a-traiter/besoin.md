# Besoin (Lucas, 2026-12-05)

Dans le bloc « À traiter » de la page d'accueil, uniquement pour la période ouverte, je souhaiterais pouvoir ignorer des messages. Par exemple, dépassement de la moyenne de temps. Je souhaiterais pouvoir l'ignorer parce que c'est du ponctuel et que ça n'a pas besoin d'être traité en particulier. Donc pour ça, il faudrait associer une clé à chaque message. Clé est composée d'un code qui est unique selon la catégorie du message, c'est-à-dire dépassement de plafond, dépenses inhabituelles, ce genre de trucs. En fonction de un code par typologie de message possible, associé à soit la transaction, soit la catégorie, en fonction de ce qui est lié. Et dans ce cas-là, avec donc ça ferait clé, préfixe, donc 4 TRS, je sais pas quoi, tiret l'ID de la transaction et la catégorie pour pouvoir justement les ignorer. Juste ça suffirait. Et au moment de régénérer donc ces messages-là, on irait voir si la clé existe. Si la clé existe dans la table à ignorer, on l'oublie. On le sort de la liste des messages.

## Réponses de Lucas (cadrage)

- Messages ignorables : les anomalies (doublon, dépense inhabituelle) **migrent** sur la nouvelle table de clés (aujourd'hui : type stocké dans les métadonnées des transactions, croix visible au survol seulement). Hypothèse de l'orchestrateur : le dépassement de catégorie est aussi ignorable (cité dans le besoin, durée tranchée ci-dessous) — à confirmer à la validation de la spec.
- Dépassement de catégorie ignoré : pour la **période ouverte seulement** ; il réapparaît si la catégorie dépasse à nouveau la période suivante.
- Impact : bloc À traiter plus lisible (plus souvent « tout est à jour ») ; mesure = nombre de messages ignorés par période (log). Ignorer est **définitif**, pas d'annulation.

## Décisions de Lucas (validation spec)

1. Le dépassement de catégorie n'est **pas** ignorable : il reste affiché, l'utilisateur doit ajuster son budget (autre sujet). Seules les anomalies (doublon, dépense inhabituelle) s'ignorent.
2. Reprise : les anomalies déjà ignorées (`metadata.ignoredAnomalies`) sont recopiées une fois dans la table des clés, sans réapparition.
3. Budgets : sans objet (le dépassement n'est plus concerné).
4. Format de clé : code de la typologie + type de cible (`TRS` transaction, `CAT` catégorie) + id, ex. `DUP-TRS-{transactionId}`, `OUT-TRS-{transactionId}`. Pas de clé de groupe : pour un doublon, une clé par transaction du groupe ; une transaction ignorée pour un type est écartée de l'analyse de ce type (comportement actuel conservé).

## Décision de Lucas (validation conception)

- Pas de reprise des `metadata.ignoredAnomalies` : cette information disparaît des anciennes périodes à la clôture.

## Décision de Lucas (validation conception)

- « Tu vires l'ancien système » : suppression complète de `metadata.ignoredAnomalies` (plus de lecture ni d'écriture, ni back ni front) ; la migration retire aussi la clé de `transactions.metadata`, avec un test SQL.
- Borne : `IgnoreAnomalyDto.transactionIds` limité à 100.
