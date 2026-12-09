# Commentaire sur une transaction

## Le problème
Lucas veut noter un mot sur une opération (« c'est ponctuel », « c'est bon »), quelle que soit sa source (saisie manuelle, vocale, import). Le champ existe déjà en base et dans l'API (`notes`), mais aucun écran ne permet de le saisir ni de le lire.

Mot affiché à l'utilisateur : « commentaire » (`notes` reste le nom technique).

## Critères d'acceptation
- [ ] CA1 — Étant donné le formulaire de saisie manuelle (bureau et mobile), quand je saisis un commentaire et j'enregistre, alors l'opération créée porte ce commentaire. Le champ est facultatif.
- [ ] CA2 — Étant donné le récap de saisie vocale, quand j'ajoute un commentaire avant de valider, alors l'opération créée le porte.
- [ ] CA3 — Étant donné une opération déjà enregistrée, quelle que soit sa source (importée comprise), quand j'ouvre son détail / sa modification, alors je vois son commentaire, je peux l'ajouter, le modifier ou le vider, et c'est conservé.
- [ ] CA4 — Étant donné une opération qui a un commentaire, quand je consulte la liste des opérations (bureau et mobile), alors une petite ligne sous le libellé l'affiche ; sans commentaire, aucune ligne vide.
- [ ] CA5 — Étant donné un commentaire plus long que la limite, alors l'utilisateur ne peut pas l'enregistrer et voit la limite (saisie bloquée ou message), à la création comme à la modification.
- [ ] CA6 — Étant donné un commentaire existant, quand je modifie un autre champ de l'opération sans toucher au commentaire, alors le commentaire n'est pas perdu.
- [ ] CA7 — Étant donné un commentaire, quand je cherche un mot qu'il contient dans la recherche texte, alors l'opération ressort (comportement déjà en place, à ne pas casser).

## Règle critique
Le commentaire n'est jamais perdu ni écrasé par un autre enregistrement : une modification sans commentaire dans le formulaire ne vide pas celui qui existe (CA6), et seule une action explicite de l'utilisateur (champ vidé) l'efface. Testée avant le code.

## Mesure d'impact
Aucune, choix de Lucas.

## Exploitation
- Rien de spécifique à observer ; les erreurs de validation de la limite remontent par le toast global des mutations existant.
- Retour arrière : revert du front et de la limite API ; les commentaires saisis restent en base (colonne existante), sans effet.
- Feature flag : non (champ facultatif, additif).

## Parties sensibles
Aucune.

## Ce qui change dans l'existant
- Ajoute une limite de taille sur `notes` : aujourd'hui l'API n'impose que `@IsString()` (`functions/src/transactions/infrastructure/dto/transaction.dto.ts:60-63`) et la colonne est `TEXT` sans borne (`supabase/migrations/20251221_schema_complete.sql:31`). Seul le libellé est borné (`MAX_TRANSACTION_DESCRIPTION = 1000`, `transaction.dto.ts:20`).
- `docs/transactions.md` l. 109 évoque une zone de texte « notes » dans le formulaire de saisie : elle n'existe pas aujourd'hui ; la doc sera à corriger par le documentaliste après livraison.

## Fichiers concernés
- À modifier : `functions/src/transactions/infrastructure/dto/transaction.dto.ts` — limite de taille sur `notes`
- À modifier : `frontend/src/features/transactions/ui/transaction-form.tsx` — champ commentaire (bureau et mobile)
- À modifier : `frontend/src/features/transactions/ui/voice-entry-screen.tsx` — champ commentaire dans le récap
- À modifier : `frontend/src/features/transactions/ui/edit-transaction-dialog.tsx` — voir / modifier le commentaire
- À modifier : `frontend/src/features/transactions/ui/transaction-table.tsx` et `transaction-mobile-list.tsx` — ligne sous le libellé
- À vérifier : `frontend/src/features/transactions/api/use-create-transaction.ts` (accepte déjà `notes`), `use-update-transaction.ts`, `model/types.ts` (`notes: string | null` déjà là)
- Tests : `frontend/src/features/transactions/ui/transaction-form.test.tsx`, `voice-entry-screen.test.tsx`, `edit-transaction-dialog.test.tsx` ; `functions/test/validation.e2e-spec.ts` (limite)
- Schéma : projet géré par migrations Supabase (`supabase/migrations/`) ; aucune migration nécessaire si la limite reste côté API.

Chemins d'exposition du commentaire (liste, détail, recherche) : liste = CA4, détail = CA3, recherche = CA7. `GET /transactions` renvoie déjà `notes` (`transaction-response.mapper.ts:22`). Pas d'export de transactions trouvé dans le contrôleur.

## Hors périmètre
- Saisie du commentaire dans l'écran d'import (la création en lot par import reste sans commentaire).
- Filtre « avec commentaire », indicateur de mesure.

## Hypothèses
- Limite : 200 caractères (usage = mots courts), validée par Lucas (« go » sur la proposition). Posée sur l'API, donc elle s'applique aussi à toute autre écriture.
- Les virements (`POST /transactions/transfer`) n'acceptent pas `notes` à la création (aucun `notes` dans leur DTO) : le commentaire à la création vise les opérations simples ; le virement n'est couvert que par la modification si l'écran de modification le permet. À confirmer par le développeur.
- Un commentaire existant plus long que la limite (aucune borne jusqu'ici) reste lisible ; il devra être raccourci pour être réenregistré.
- Un commentaire vide ou fait d'espaces est enregistré comme « aucun commentaire » (la réponse API renvoie déjà `null` pour une valeur vide, `transaction-response.mapper.ts:22`).

## Points ouverts
Aucun.
