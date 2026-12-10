import { IgnoreSubscriptionUseCase } from './ignore-subscription.use-case';
import { DomainValidationError } from '../../shared/domain/errors';
import { subscriptionKey } from '../domain/anomaly-keys';

describe('IgnoreSubscriptionUseCase', () => {
  const ignored = { addKeys: jest.fn(), findKeysByAccount: jest.fn() };
  const useCase = new IgnoreSubscriptionUseCase(ignored);

  beforeEach(() => jest.resetAllMocks());

  it('records the series key on the normalized label and the absolute amount', async () => {
    await useCase.execute('acc-1', 'PRLV 8830 Netflix', -1399n);

    expect(ignored.addKeys).toHaveBeenCalledWith('acc-1', [
      subscriptionKey('prlv netflix', 1399n),
    ]);
  });

  it('gives the same key for the same label whatever the sign or the digits', async () => {
    await useCase.execute('acc-1', 'prlv netflix', 1399n);
    await useCase.execute('acc-1', 'PRLV 12 NETFLIX', -1399n);

    expect(ignored.addKeys.mock.calls[0]).toEqual(
      ignored.addKeys.mock.calls[1],
    );
  });

  it('refuses a label empty once normalized, without writing', async () => {
    await expect(useCase.execute('acc-1', '1234', -1n)).rejects.toBeInstanceOf(
      DomainValidationError,
    );
    expect(ignored.addKeys).not.toHaveBeenCalled();
  });
});
