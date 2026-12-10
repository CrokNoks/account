# Besoin

Abonnements non déclarés : repérer les opérations qui reviennent chaque mois et ne sont pas déclarées en récurrentes, et proposer de les créer en un geste.

Lucas : « full auto » (il tranche peu, je décide les questions métier par défaut et je les note ici).

## Choix par défaut (Claude, faute de questions à Lucas — à confirmer à la validation de la spec)

- Repérage, par compte : même libellé (normalisé : casse, espaces, chiffres variables), même montant exact, dépense, au moins 3 mois civils consécutifs, une occurrence par mois, jours du mois proches (± 3 jours).
- Exclus : transactions issues d'une récurrente (`metadata.source = 'recurring'` ou `recurringId`), et tout ce qui correspond déjà à une récurrente du compte (même libellé normalisé et même montant).
- Où : une proposition visible là où Lucas traite déjà ses messages (« messages à traiter » si le mécanisme s'y prête, sinon l'écran Récurrentes), avec « Créer la récurrente » en un geste (libellé, montant, catégorie de la dernière occurrence, jour du mois de la dernière occurrence) et « Ignorer » durable.
- Comptes en lecture seule : on ne propose rien (on ne peut pas créer de récurrente).
- Montants variables (électricité…) : hors périmètre de cette version.
- Mode : complet (algorithme de repérage = partie sensible).
