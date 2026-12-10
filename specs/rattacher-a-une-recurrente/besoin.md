# Besoin

Pouvoir rattacher une transaction à une récurrente. Exemple : je saisis manuellement le loyer, et je peux dire « c'est le loyer », c'est-à-dire l'occurrence de la récurrente du loyer.

Lucas : « full auto », à enchaîner après abonnements-non-declares.

## Choix par défaut (Claude — à confirmer à la validation de la spec)

- Le rattachement se fait depuis la saisie et la modification d'une transaction (choix de la récurrente du même compte), sur un compte écrivable.
- Une transaction rattachée porte le même lien qu'une transaction injectée (`metadata.recurringId` + `metadata.dueDate` de l'occurrence la plus proche de sa date) : Échéances et trésorerie la voient comme réglant cette occurrence.
- Si la facture `pending` de cette même occurrence existe (même récurrente, même échéance), elle est supprimée dans la même opération : pas de double compte dans les soldes.
- Détacher est possible : le lien est retiré ; la facture `pending` supprimée n'est pas recréée.
- Mode : complet (touche les soldes et l'argent prévu → partie sensible).

## Correction de Lucas

- Périmètre réduit : uniquement dans la modification d'une transaction (choisir la récurrente du loyer, par exemple). Pas en création.
- Pas de mode sensible (pas de point de contrôle conception/code), mais le comportement reste : si la facture `pending` de la même occurrence existe, elle est supprimée au rattachement (pas de double compte).

## Précisions de Lucas (2e passe)

- Le rattachement se fait à la **création** et à la **modification** d'une transaction.
- Suppression : seulement la facture de l'occurrence qui est `pending` (donc non pointée) **et dans la période en cours**.
- Catégorie différente de celle de la récurrente : **refusée** (ça fausserait les budgets). Choix par défaut de Claude : l'API refuse (400, sans écriture) ; le front ne propose que les récurrentes de la catégorie choisie.

## Validation de Lucas

- Paie saisie en avance (prochaine paie `pending` hors fenêtre, non supprimée) : cas à la marge (la période commence à la première paie), accepté tel quel.
- Choix par défaut de Claude validés : changement de catégorie d'une transaction rattachée refusé (sauf détachement dans la même modification) ; « même catégorie » = égalité stricte, sans catégorie compris ; occurrence la plus proche même à plus de 15 jours.
