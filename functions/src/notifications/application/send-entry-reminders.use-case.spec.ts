import { PushSender } from '../domain/push-sender.interface';
import {
  ReminderCandidate,
  ReminderStore,
} from '../domain/reminder-store.interface';
import { SendEntryRemindersUseCase } from './send-entry-reminders.use-case';

const NOW = new Date('2026-12-10T08:00:00Z');
const YESTERDAY = new Date('2026-12-09T08:00:00Z');

function candidate(over: Partial<ReminderCandidate>): ReminderCandidate {
  return {
    id: 'd1',
    endpoint: 'https://push/d1',
    p256dh: 'k',
    auth: 'a',
    activatedAt: new Date('2026-11-01T00:00:00Z'),
    lastRunAt: YESTERDAY,
    latestCreationAt: null,
    ...over,
  };
}

describe('SendEntryRemindersUseCase', () => {
  let store: jest.Mocked<ReminderStore>;
  let sender: jest.Mocked<PushSender>;
  let useCase: SendEntryRemindersUseCase;

  const setup = (candidates: ReminderCandidate[]) => {
    store = {
      findCandidates: jest.fn().mockResolvedValue(candidates),
      markRun: jest.fn().mockResolvedValue(undefined),
      deleteSubscriptions: jest.fn().mockResolvedValue(undefined),
    };
    sender = { send: jest.fn().mockResolvedValue('sent') };
    useCase = new SendEntryRemindersUseCase(store, sender);
  };

  it('notifie chaque appareil sans saisie et le marque comme passé (CA1, CA8)', async () => {
    setup([
      candidate({ id: 'd1' }),
      candidate({ id: 'd2', endpoint: 'https://push/d2' }),
    ]);
    const summary = await useCase.execute(NOW);
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(sender.send).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'https://push/d2' }),
      { type: 'reminder' },
    );
    expect(store.markRun).toHaveBeenCalledWith(['d1', 'd2'], NOW);
    expect(summary.reminded).toBe(2);
  });

  it('ne notifie pas après une saisie mais marque le passage (CA2)', async () => {
    setup([candidate({ latestCreationAt: new Date('2026-12-10T06:00:00Z') })]);
    await useCase.execute(NOW);
    expect(sender.send).not.toHaveBeenCalled();
    expect(store.markRun).toHaveBeenCalledWith(['d1'], NOW);
  });

  it('ne fait rien pour un appareil déjà traité aujourd’hui (CA7)', async () => {
    setup([candidate({ lastRunAt: new Date('2026-12-10T07:00:00Z') })]);
    const summary = await useCase.execute(NOW);
    expect(sender.send).not.toHaveBeenCalled();
    expect(store.markRun).not.toHaveBeenCalled();
    expect(summary.skipped).toBe(1);
  });

  it('supprime un abonnement expiré sans le marquer (H7)', async () => {
    setup([candidate({})]);
    sender.send.mockResolvedValue('expired');
    await useCase.execute(NOW);
    expect(store.deleteSubscriptions).toHaveBeenCalledWith(['d1']);
    expect(store.markRun).not.toHaveBeenCalled();
  });

  it('une erreur d’envoi n’arrête pas les autres appareils et ne marque pas l’appareil en échec', async () => {
    setup([candidate({ id: 'd1' }), candidate({ id: 'd2' })]);
    sender.send.mockRejectedValueOnce(new Error('boom'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const summary = await useCase.execute(NOW);
    expect(summary).toMatchObject({ reminded: 1, failed: 1 });
    expect(store.markRun).toHaveBeenCalledWith(['d2'], NOW);
  });
});
