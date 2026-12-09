'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Mic } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { useAccountStore } from '@/features/accounts/model/use-account-store';
import { useAccounts } from '@/features/accounts/api/use-accounts';
import { useCategories } from '@/features/categories/api/use-categories';
import { todayInBusinessZone } from '@/shared/lib/date-only';
import { useAnalyzeSpokenExpense, type SpokenRefusalReason } from '../api/use-analyze-spoken-expense';
import { useCreateTransaction } from '../api/use-create-transaction';
import { useSpeechRecognition } from '../model/use-speech-recognition';
import { MAX_NOTES } from '../model/notes';
import { initialDraft, recapProblem, toCreateCommand, type VoiceDraft } from '../model/voice-entry';

const REFUSALS: SpokenRefusalReason[] = [
  'empty_phrase',
  'no_amount',
  'multiple_amounts',
  'invalid_amount',
  'zero_amount',
  'amount_too_large',
];

const FIELD = 'h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base';

/** Saisie vocale d'une dépense : phrase dictée ou tapée, récapitulatif modifiable, confirmation. */
export function VoiceEntryScreen() {
  const t = useTranslations('VoiceEntry');
  const locale = useLocale();
  const { activeAccountId } = useAccountStore();
  const { data: accounts = [] } = useAccounts();
  const analyze = useAnalyzeSpokenExpense();
  const create = useCreateTransaction();

  const [phrase, setPhrase] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [draft, setDraft] = useState<VoiceDraft | null>(null);
  const { data: categories = [] } = useCategories(draft?.accountId || null);

  const anchorAccountId = activeAccountId ?? accounts[0]?.id ?? null;

  const submitPhrase = (text: string) => {
    setRefusal(null);
    setDraft(null);
    if (!anchorAccountId) {
      setRefusal(t('no_account'));
      return;
    }
    analyze.mutate(
      { accountId: anchorAccountId, phrase: text },
      {
        onSuccess: (result) => {
          if (result.status === 'ok') setDraft(initialDraft(result, accounts, activeAccountId, locale));
          else setRefusal(REFUSALS.includes(result.reason) ? t(`refusal.${result.reason}`) : t('refusal.unknown'));
        },
        onError: () => setRefusal(t('analysis_failed')),
      },
    );
  };

  const speech = useSpeechRecognition((text) => {
    setPhrase(text);
    submitPhrase(text);
  });

  // Dictée lancée à l'ouverture de la page (CA1) ; un échec laisse la saisie au clavier.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || speech.status !== 'idle') return;
    autoStarted.current = true;
    speech.start();
  }, [speech]);

  const problem = draft ? recapProblem(draft, accounts) : null;
  const sending = create.isPending;

  const confirm = () => {
    if (!draft || problem || sending) return;
    const known = categories.some((c) => c.id === draft.categoryId);
    create.mutate(toCreateCommand({ ...draft, categoryId: known ? draft.categoryId : '' }, todayInBusinessZone()), {
      onSuccess: () => {
        toast.success(t('created', { label: draft.label.trim() }));
        setDraft(null);
        setPhrase('');
      },
    });
  };

  const accountOptions = draft?.accountChoices.length
    ? accounts.filter((a) => draft.accountChoices.includes(a.id))
    : accounts;
  const typingNotice =
    speech.status === 'unsupported'
      ? t('unsupported')
      : speech.status === 'denied'
        ? t('denied')
        : speech.status === 'failed'
          ? t('failed')
          : null;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('title')}</h1>

      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (phrase.trim()) submitPhrase(phrase);
        }}
      >
        {typingNotice && <p className="text-sm text-muted-foreground">{typingNotice}</p>}
        <label htmlFor="voice-phrase" className="text-sm font-medium">
          {t('phrase_label')}
        </label>
        <Input
          id="voice-phrase"
          className="h-11"
          value={phrase}
          placeholder={t('phrase_placeholder')}
          onChange={(event) => setPhrase(event.target.value)}
        />
        <div className="flex gap-2">
          <Button type="submit" className="h-11 flex-1" disabled={!phrase.trim() || analyze.isPending}>
            {t('analyze')}
          </Button>
          {speech.status !== 'unsupported' && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={speech.status === 'listening'}
              onClick={speech.start}
            >
              <Mic className="mr-2 h-4 w-4" />
              {speech.status === 'listening' ? t('listening') : t('dictate')}
            </Button>
          )}
        </div>
      </form>

      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {refusal}
        </p>
      )}

      {draft && (
        <section aria-label={t('recap_title')} className="flex flex-col gap-3 rounded-xl border p-4">
          <h2 className="text-base font-medium">{t('recap_title')}</h2>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t('amount')}
            <AmountInput
              variant="unsigned"
              className="h-11"
              value={draft.amount}
              onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t('label')}
            <Input
              className="h-11"
              value={draft.label}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t('notes')}
            <Input
              className="h-11"
              maxLength={MAX_NOTES}
              placeholder={t('notes_placeholder')}
              value={draft.notes ?? ''}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t('category')}
            <select
              className={FIELD}
              value={categories.some((c) => c.id === draft.categoryId) ? draft.categoryId : ''}
              onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}
            >
              <option value="">{t('no_category')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t('account')}
            <select
              className={FIELD}
              value={draft.accountId}
              onChange={(event) => setDraft({ ...draft, accountId: event.target.value, categoryId: '' })}
            >
              <option value="">{t('choose_account')}</option>
              {accountOptions.map((a) => (
                <option key={a.id} value={a.id} disabled={a.permission === 'read'}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          {(problem === 'account_required' || problem === 'account_read_only') && (
            <p role="alert" className="text-sm text-destructive">
              {t(problem === 'account_required' ? 'account_required' : 'account_read_only')}
            </p>
          )}
          <Button className="h-11" disabled={problem !== null || sending} onClick={confirm}>
            {sending ? t('sending') : t('confirm')}
          </Button>
        </section>
      )}
    </div>
  );
}
