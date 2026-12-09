# Besoin

Je veux pouvoir ajouter un commentaire sur toutes les transactions, quelle que soit leur source. Il faut donc que ce soit possible dans le récap de saisie vocale, saisie manuelle. L'import, on s'en fout.

## Réponses de Lucas (cadrage)

1. Modifier après coup : oui, on doit pouvoir ajouter ou modifier le commentaire d'une transaction déjà enregistrée, quelle que soit sa source (importée comprise), depuis son détail.
2. Visibilité : une petite ligne sous le libellé dans la liste des opérations. La taille du commentaire doit être limitée.
3. Impact : pas d'impact à mesurer. Usage : noter sur certaines lignes « c'est ponctuel », « c'est bon », etc.

## Constat (orchestrateur)

Le champ `notes` existe déjà en base et dans l'API (création, modification, recherche texte), mais aucun écran ne l'affiche ni ne le saisit. `docs/transactions.md` l. 109 parle à tort d'une zone de notes dans le formulaire.
