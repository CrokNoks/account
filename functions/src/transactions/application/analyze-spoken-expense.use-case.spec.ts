import { Logger } from '@nestjs/common';
import { AnalyzeSpokenExpenseUseCase } from './analyze-spoken-expense.use-case';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PredictCategoryUseCase } from './predict-category.use-case';
import { Account } from '../../accounts/domain/account.entity';
import { NotFoundError } from '../../shared/domain/errors';

describe('AnalyzeSpokenExpenseUseCase', () => {
  const account = (id: string, name: string) =>
    new Account({ id, name, ownerId: 'user-1' });
  let accounts: { findAllForUser: jest.Mock; findById: jest.Mock };
  let predict: { execute: jest.Mock };
  let useCase: AnalyzeSpokenExpenseUseCase;
  let log: jest.SpyInstance;

  beforeEach(() => {
    accounts = {
      findAllForUser: jest
        .fn()
        .mockResolvedValue([
          account('acc-1', 'Courant'),
          account('acc-2', 'Livret A'),
        ]),
      findById: jest.fn().mockResolvedValue(account('acc-1', 'Courant')),
    };
    predict = {
      execute: jest.fn().mockResolvedValue({ categoryId: 'cat-1' }),
    };
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    useCase = new AnalyzeSpokenExpenseUseCase(
      accounts as unknown as AccountRepository,
      predict as unknown as PredictCategoryUseCase,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('analyse, propose la catégorie du libellé et journalise sans montant ni libellé', async () => {
    const result = await useCase.execute('acc-1', '23,40 Carrefour');

    expect(result).toEqual({
      status: 'ok',
      amountCents: 2340,
      label: 'Carrefour',
      accountId: null,
      accountCandidates: [],
      categoryId: 'cat-1',
    });
    expect(predict.execute).toHaveBeenCalledWith('acc-1', 'Carrefour');
    const logged = JSON.stringify(log.mock.calls);
    expect(log).toHaveBeenCalledWith({
      event: 'voice_entry',
      phase: 'analyse',
      result: 'success',
    });
    expect(logged).not.toContain('2340');
    expect(logged).not.toContain('Carrefour');
  });

  it('prédit la catégorie sur le compte cité', async () => {
    const result = await useCase.execute('acc-1', '23 pain sur Livret A');

    expect(result).toMatchObject({ accountId: 'acc-2', label: 'pain' });
    expect(predict.execute).toHaveBeenCalledWith('acc-2', 'pain');
  });

  it('refuse sans rien proposer et journalise le motif', async () => {
    const result = await useCase.execute('acc-1', 'Carrefour');

    expect(result).toEqual({ status: 'refused', reason: 'no_amount' });
    expect(predict.execute).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith({
      event: 'voice_entry',
      phase: 'analyse',
      result: 'refusal',
      reason: 'no_amount',
    });
  });

  it('ne prédit rien pour un libellé vide', async () => {
    const result = await useCase.execute('acc-1', '23');

    expect(result).toMatchObject({ status: 'ok', categoryId: null });
    expect(predict.execute).not.toHaveBeenCalled();
  });

  it("répond 404 si le compte d'ancre est inaccessible : rien n'est analysé", async () => {
    accounts.findById.mockResolvedValue(null);

    await expect(useCase.execute('acc-x', '23 pain')).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(accounts.findAllForUser).not.toHaveBeenCalled();
    expect(predict.execute).not.toHaveBeenCalled();
  });
});
