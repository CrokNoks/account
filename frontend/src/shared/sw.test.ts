import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://account.example';
const TARGET = `${ORIGIN}/transactions`;

type Handler = (event: unknown) => void;

// Charge public/sw.js avec un faux `self` et renvoie le handler notificationclick.
function loadClickHandler(clients: Record<string, unknown>) {
  const handlers: Record<string, Handler> = {};
  const self = {
    location: { origin: ORIGIN },
    clients,
    addEventListener: (type: string, h: Handler) => {
      handlers[type] = h;
    },
  };
  const code = readFileSync(join(__dirname, '../../public/sw.js'), 'utf8');
  new Function('self', code)(self);
  return async () => {
    let pending: Promise<unknown> = Promise.resolve();
    const close = vi.fn();
    handlers.notificationclick({
      notification: { close },
      waitUntil: (p: Promise<unknown>) => {
        pending = p;
      },
    });
    await pending;
    return { close };
  };
}

describe('sw.js notificationclick', () => {
  it('ouvre /transactions dans une fenêtre existante non contrôlée dont navigate() rejette', async () => {
    const client = {
      url: `${ORIGIN}/dashboard`,
      focus: vi.fn().mockResolvedValue(undefined),
      navigate: vi.fn().mockRejectedValue(new TypeError('navigate refusé')),
    };
    const openWindow = vi.fn().mockResolvedValue(null);
    const click = loadClickHandler({ matchAll: vi.fn().mockResolvedValue([client]), openWindow });

    const { close } = await click();

    expect(close).toHaveBeenCalled();
    expect(client.focus).toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith(TARGET);
  });

  it('focus puis navigate sur une fenêtre qui sait naviguer', async () => {
    const calls: string[] = [];
    const client = {
      url: `${ORIGIN}/dashboard`,
      focus: vi.fn(async () => void calls.push('focus')),
      navigate: vi.fn(async () => void calls.push('navigate')),
    };
    const openWindow = vi.fn();
    const click = loadClickHandler({ matchAll: vi.fn().mockResolvedValue([client]), openWindow });

    await click();

    expect(calls).toEqual(['focus', 'navigate']);
    expect(client.navigate).toHaveBeenCalledWith(TARGET);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('ouvre une fenêtre quand aucune n’existe', async () => {
    const openWindow = vi.fn().mockResolvedValue(null);
    const click = loadClickHandler({ matchAll: vi.fn().mockResolvedValue([]), openWindow });

    await click();

    expect(openWindow).toHaveBeenCalledWith(TARGET);
  });

  it('ouvre une fenêtre si focus() rejette et que navigate n’existe pas (iOS)', async () => {
    const client = { url: `${ORIGIN}/`, focus: vi.fn().mockRejectedValue(new Error('no')) };
    const openWindow = vi.fn().mockResolvedValue(null);
    const click = loadClickHandler({ matchAll: vi.fn().mockResolvedValue([client]), openWindow });

    await click();

    expect(openWindow).toHaveBeenCalledWith(TARGET);
  });

  it('ne lève pas si matchAll échoue : repli openWindow', async () => {
    const openWindow = vi.fn().mockResolvedValue(null);
    const click = loadClickHandler({ matchAll: vi.fn().mockRejectedValue(new Error('x')), openWindow });

    await click();

    expect(openWindow).toHaveBeenCalledWith(TARGET);
  });
});
