import { Injectable, Logger } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { NotFoundError } from '../../shared/domain/errors';
import {
  parseSpokenExpense,
  SpokenRefusalReason,
} from '../domain/spoken-expense';
import { PredictCategoryUseCase } from './predict-category.use-case';

export type AnalyzeSpokenExpenseResult =
  | {
      status: 'ok';
      amountCents: number;
      label: string;
      accountId: string | null;
      accountCandidates: string[];
      categoryId: string | null;
    }
  | { status: 'refused'; reason: SpokenRefusalReason };

/** Analyse une phrase dictée ou tapée. N'écrit rien : la création est confirmée à part. */
@Injectable()
export class AnalyzeSpokenExpenseUseCase {
  private readonly logger = new Logger(AnalyzeSpokenExpenseUseCase.name);

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly predictCategory: PredictCategoryUseCase,
  ) {}

  async execute(
    anchorAccountId: string,
    phrase: string,
  ): Promise<AnalyzeSpokenExpenseResult> {
    // Lecture via la RLS : un compte inaccessible est introuvable (404).
    if (!(await this.accountRepository.findById(anchorAccountId))) {
      throw new NotFoundError('Account not found');
    }

    const accounts = await this.accountRepository.findAllForUser();
    const parsed = parseSpokenExpense(
      phrase,
      accounts.map((a) => ({ id: a.id, name: a.name })),
    );

    // Journal de mesure : ni montant, ni libellé, ni nom de compte.
    if (parsed.status === 'refused') {
      this.logger.log({
        event: 'voice_entry',
        phase: 'analyse',
        result: 'refusal',
        reason: parsed.reason,
      });
      return parsed;
    }
    this.logger.log({
      event: 'voice_entry',
      phase: 'analyse',
      result: 'success',
    });

    const { categoryId } = parsed.label
      ? await this.predictCategory.execute(
          parsed.accountId ?? anchorAccountId,
          parsed.label,
        )
      : { categoryId: null };
    return { ...parsed, categoryId };
  }
}
