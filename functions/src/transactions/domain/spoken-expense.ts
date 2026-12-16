/**
 * Analyse d'une phrase libre (« 23,40 Carrefour sur Livret A ») : montant en
 * centimes entiers, libellé, compte cité. Fonction pure, sans I/O.
 *
 * Règle critique : un seul nombre lisible = le montant, sinon refus. Aucun
 * montant n'est deviné, et aucun flottant n'est utilisé (BigInt sur du texte).
 */

export interface SpokenAccount {
  id: string;
  name: string;
}

export type SpokenRefusalReason =
  | 'empty_phrase'
  | 'no_amount'
  | 'multiple_amounts'
  | 'invalid_amount'
  | 'zero_amount'
  | 'amount_too_large';

export type SpokenExpenseResult =
  | {
      status: 'ok';
      amountCents: number;
      label: string;
      accountId: string | null;
      accountCandidates: string[];
    }
  | { status: 'refused'; reason: SpokenRefusalReason };

/** Garde-fou technique : 1 000 000 €. */
const MAX_CENTS = 100_000_000n;
/** Petits mots qui introduisent un nom de compte et sont retirés du libellé. */
const ACCOUNT_INTRO_WORDS = new Set(['sur', 'le', 'la', 'du', 'compte']);

const SPACE = '[ \\u00a0\\u202f]';
const INT = `\\d{1,3}(?:${SPACE}\\d{3})+(?!\\d)|\\d+`;
const UNIT = '(?:euros?(?![\\p{L}\\d])|eur(?![\\p{L}\\d])|€)';
const START = '(?<![\\p{L}\\d])';
// « 23 euros 40 » : un seul candidat. Sinon « 23,40 », « 23 € », « 1 200 ».
let amountRegexCache: RegExp | null = null;
function amountRegex(): RegExp {
  return (amountRegexCache ??= new RegExp(
    `${START}(?:(${INT})\\s*${UNIT}\\s+(\\d{2})(?![\\p{L}\\d]|[.,]\\d)` +
      `|(${INT})(?:[.,](\\d+))?(?:\\s*${UNIT}|(?![\\p{L}\\d])))`,
    'gu',
  ));
}

function normalize(word: string): string {
  return word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

interface Word {
  norm: string;
  start: number;
  end: number;
}

function wordsOf(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({
    norm: normalize(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
}

function toCents(
  whole: string,
  decimals: string,
): SpokenRefusalReason | bigint {
  if (decimals.length > 2) return 'invalid_amount';
  const cents =
    BigInt(whole.replace(/\D/g, '')) * 100n +
    BigInt(decimals.padEnd(2, '0') || '0');
  if (cents === 0n) return 'zero_amount';
  if (cents > MAX_CENTS) return 'amount_too_large';
  return cents;
}

interface Span {
  first: number;
  last: number;
  accountIds: string[];
}

/** Noms de comptes retrouvés (mots entiers) ; le plus long l'emporte sur celui qu'il contient. */
function findAccountSpans(words: Word[], accounts: SpokenAccount[]): Span[] {
  const found: Span[] = [];
  for (const account of accounts) {
    const name = wordsOf(account.name).map((w) => w.norm);
    if (name.length === 0) continue;
    for (let i = 0; i + name.length <= words.length; i++) {
      if (name.every((w, k) => words[i + k].norm === w)) {
        found.push({
          first: i,
          last: i + name.length - 1,
          accountIds: [account.id],
        });
      }
    }
  }
  const length = (s: Span) => s.last - s.first;
  const kept = found.filter(
    (s) =>
      !found.some(
        (o) => length(o) > length(s) && o.first <= s.first && o.last >= s.last,
      ),
  );
  // Même suite de mots pour deux comptes : un seul retrait du libellé.
  const merged = new Map<string, Span>();
  for (const s of kept) {
    const key = `${s.first}-${s.last}`;
    const known = merged.get(key);
    if (known) known.accountIds.push(...s.accountIds);
    else merged.set(key, { ...s });
  }
  return [...merged.values()];
}

export function parseSpokenExpense(
  phrase: string,
  accounts: SpokenAccount[],
): SpokenExpenseResult {
  if (phrase.trim() === '')
    return { status: 'refused', reason: 'empty_phrase' };

  const matches = [...phrase.matchAll(amountRegex())];
  if (matches.length === 0) return { status: 'refused', reason: 'no_amount' };
  if (matches.length > 1)
    return { status: 'refused', reason: 'multiple_amounts' };

  const m = matches[0];
  const cents =
    m[1] !== undefined ? toCents(m[1], m[2]) : toCents(m[3], m[4] ?? '');
  if (typeof cents === 'string') return { status: 'refused', reason: cents };

  const removed: Array<[number, number]> = [[m.index, m.index + m[0].length]];

  const words = wordsOf(phrase);
  const spans = findAccountSpans(words, accounts);
  for (const span of spans) {
    let first = span.first;
    while (first > 0 && ACCOUNT_INTRO_WORDS.has(words[first - 1].norm)) first--;
    removed.push([words[first].start, words[span.last].end]);
  }

  let label = '';
  let cursor = 0;
  for (const [start, end] of removed.sort((a, b) => a[0] - b[0])) {
    if (start > cursor) label += phrase.slice(cursor, start);
    label += ' ';
    cursor = Math.max(cursor, end);
  }
  label += phrase.slice(cursor);
  label = label
    .replace(/\s+/gu, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

  const ids = [...new Set(spans.flatMap((s) => s.accountIds))];
  return {
    status: 'ok',
    amountCents: Number(cents),
    label,
    accountId: ids.length === 1 ? ids[0] : null,
    accountCandidates: ids.length > 1 ? ids : [],
  };
}
