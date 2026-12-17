import { todayDateOnly } from '@/shared/lib/date-only';
import { MAX_ENTRY_CENTS } from '../model/entry-amount';

/** Ce qu'on a pu lire sur un ticket de carte bleue ; chaque champ est indépendant, `null` = non lu. */
export interface ReceiptFields {
  /** Centimes entiers en texte : négatif = dépense (par défaut), positif = annulation / remboursement. */
  amountCents: string | null;
  /** `YYYY-MM-DD`. */
  date: string | null;
  merchant: string | null;
}

const MAX_MERCHANT_LENGTH = 100;

/** Majuscules sans accents : les libellés se comparent sans tenir compte de la casse ni de l'OCR accentué. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
}

// Montant à 2 décimales exactement, groupes de milliers (espace, point) acceptés ; jamais collé à d'autres chiffres.
const AMOUNT = String.raw`(?<![\d,.])((?:\d{1,3}(?:[ .\u00a0]\d{3})+|\d+))[,.](\d{2})(?!\d)`;
const AMOUNT_RE = new RegExp(AMOUNT);
const LABELLED_LINE = /(?<!SOUS[- ])\b(?:MONTANT|TOTAL|A PAYER)\b/;
const NEXT_TO_CURRENCY = [
  new RegExp(`${AMOUNT}\\s*(?:EUR(?![A-Z])|€)`),
  new RegExp(`(?:\\bEUR(?![A-Z])|€)\\s*${AMOUNT}`),
];
const CANCELLATION = /\b(?:ANNULATION|REMBOURSEMENT)\b/;
const DEBIT = /\bDEBIT\b/;
const CREDIT = /\b(?:CREDIT|AVOIR)\b/;

/** Centimes (BigInt, jamais de flottant) d'un montant lu ; `null` si zéro ou hors limite de saisie. */
function toCents(match: RegExpMatchArray): bigint | null {
  const cents = BigInt(match[1].replace(/\D/g, '')) * BigInt(100) + BigInt(match[2]);
  return cents === BigInt(0) || cents > MAX_ENTRY_CENTS ? null : cents;
}

function readAbsoluteAmount(lines: string[]): bigint | null {
  // 1. Ligne MONTANT / TOTAL / A PAYER (le nombre peut être sur la ligne suivante).
  for (let i = 0; i < lines.length; i++) {
    const label = LABELLED_LINE.exec(lines[i]);
    if (!label) continue;
    const found =
      lines[i].slice(label.index + label[0].length).match(AMOUNT_RE) ?? lines[i + 1]?.match(AMOUNT_RE);
    if (found) return toCents(found);
  }
  // 2. Nombre collé à EUR / €.
  const folded = lines.join('\n');
  for (const re of NEXT_TO_CURRENCY) {
    const found = folded.match(re);
    if (found) return toCents(found);
  }
  return null;
}

function readAmount(lines: string[]): string | null {
  const abs = readAbsoluteAmount(lines);
  if (abs === null) return null;
  const text = lines.join('\n');
  // ANNULATION/REMBOURSEMENT > DEBIT > CREDIT/AVOIR > dépense par défaut.
  const positive = CANCELLATION.test(text) || (!DEBIT.test(text) && CREDIT.test(text));
  return (positive ? abs : -abs).toString();
}

const DATE_RE = /(?<!\d)(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d)/g;

function readDate(text: string, today: string): string | null {
  for (const [, d, m, y] of text.matchAll(DATE_RE)) {
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const day = Number(d);
    const month = Number(m);
    const check = new Date(Date.UTC(year, month - 1, day));
    // Date réelle (29/02 selon l'année) et pas dans le futur : sinon chiffres mal lus, on cherche la suivante.
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) continue;
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (iso <= today) return iso;
  }
  return null;
}

const NOISE_LINE =
  /^(?:CARTE BANCAIRE|CARTE|CB|TICKET|A CONSERVER|DUPLICATA|VENTE|COPIE|MERCI|EXEMPLAIRE|CLIENT|SANS CONTACT|PAIEMENT)\b/;
const NON_NAME_CONTENT = new RegExp(
  [
    String.raw`(?:X|\*){4}`, // numéro de carte masqué
    String.raw`\d{1,2}:\d{2}`, // heure
    String.raw`\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}`, // date
    String.raw`\bTEL\b`,
    AMOUNT,
  ].join('|'),
);

function readMerchant(lines: string[], rawLines: string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (NOISE_LINE.test(line) || NON_NAME_CONTENT.test(line)) continue;
    const compact = line.replace(/\s/g, '');
    const letters = (compact.match(/\p{L}/gu) ?? []).length;
    if (letters < 3 || letters / compact.length < 0.5) continue;
    return rawLines[i].replace(/\s+/g, ' ').trim().slice(0, MAX_MERCHANT_LENGTH);
  }
  return null;
}

/**
 * Extrait montant, date et commerçant du TEXTE d'un ticket de carte bleue français (sortie d'OCR).
 * Pure : aucune I/O, aucun flottant. Un champ non lu avec certitude vaut `null` (jamais de devinette).
 */
export function parseReceiptText(text: string, today: string = todayDateOnly()): ReceiptFields {
  const rawLines = text
    .split(/\r?\n|\r/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const lines = rawLines.map(fold);
  return {
    amountCents: readAmount(lines),
    date: readDate(rawLines.join('\n'), today),
    merchant: readMerchant(lines, rawLines),
  };
}
