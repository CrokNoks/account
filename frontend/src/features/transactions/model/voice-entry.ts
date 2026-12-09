import { centsToInputString, parseAmountToCents } from '@/shared/lib/format';
import { normalizeNotes } from './notes';
import type { CreateTransactionCommand } from '../api/use-create-transaction';

/** Compte visible de l'utilisateur. `permission` absente : propriétaire ou droit inconnu (l'API refuse alors en 403). */
export interface VoiceAccount {
  id: string;
  name: string;
  permission?: 'owner' | 'write' | 'read';
}

/** Réponse de la route d'analyse quand la phrase est acceptée (le montant est déjà en centimes entiers). */
export interface VoiceAnalysis {
  amountCents: number | string;
  label: string;
  accountId: string | null;
  accountCandidates: string[];
  categoryId: string | null;
}

/** Récapitulatif modifiable : rien n'est créé avant la confirmation. */
export interface VoiceDraft {
  /** Texte du champ, au format de la langue ; relu en centimes à la confirmation. */
  amount: string;
  label: string;
  categoryId: string;
  accountId: string;
  /** Non vide : plusieurs comptes cités, l'utilisateur choisit parmi eux. */
  accountChoices: string[];
  /** Commentaire facultatif ajouté avant de valider. */
  notes?: string;
}

export type AccountProblem = 'required' | 'read_only';
export type RecapProblem = 'amount' | 'label' | 'account_required' | 'account_read_only';

/** Compte du récapitulatif : cité (un seul), sinon compte actif visible, sinon choix demandé. */
export function initialDraft(
  analysis: VoiceAnalysis,
  accounts: VoiceAccount[],
  activeAccountId: string | null,
  locale: string,
): VoiceDraft {
  const visible = (id: string | null) => (id && accounts.some((a) => a.id === id) ? id : '');
  const ambiguous = analysis.accountCandidates.length > 0;
  const accountId = ambiguous ? '' : visible(analysis.accountId) || visible(activeAccountId);
  return {
    amount: centsToInputString(BigInt(String(analysis.amountCents)), locale),
    label: analysis.label,
    categoryId: analysis.categoryId ?? '',
    accountId,
    accountChoices: ambiguous ? analysis.accountCandidates : [],
    notes: '',
  };
}

/** Un compte partagé en lecture seule est refusé dès le récapitulatif (CA6). */
export function accountProblem(accountId: string, accounts: VoiceAccount[]): AccountProblem | null {
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return 'required';
  return account.permission === 'read' ? 'read_only' : null;
}

/** Montant lisible et strictement positif ; le signe tapé est ignoré. */
function readCents(amount: string): bigint | null {
  const cents = parseAmountToCents(amount);
  if (cents === null) return null;
  const abs = cents < BigInt(0) ? -cents : cents;
  return abs > BigInt(0) ? abs : null;
}

export function recapProblem(draft: VoiceDraft, accounts: VoiceAccount[]): RecapProblem | null {
  if (readCents(draft.amount) === null) return 'amount';
  if (draft.label.trim() === '') return 'label';
  const problem = accountProblem(draft.accountId, accounts);
  if (problem === 'required') return 'account_required';
  if (problem === 'read_only') return 'account_read_only';
  return null;
}

/** Dépense (montant négatif), datée de `today`, non rapprochée, non `pending`, marquée `voice` (CA7). */
export function toCreateCommand(draft: VoiceDraft, today: string): CreateTransactionCommand {
  const cents = readCents(draft.amount);
  if (cents === null) throw new Error('Unreadable amount');
  const notes = normalizeNotes(draft.notes);
  return {
    accountId: draft.accountId,
    categoryId: draft.categoryId || null,
    date: today,
    description: draft.label.trim(),
    amount: `-${cents}`,
    reconciled: false,
    pending: false,
    metadata: { source: 'voice' },
    ...(notes !== null && { notes }),
  };
}
