import { beforeEach, describe, expect, it, vi } from 'vitest';

const recognize = vi.fn();
const terminate = vi.fn();
const createWorker = vi.fn();
vi.mock('tesseract.js', () => ({ createWorker: (...args: unknown[]) => createWorker(...args) }));

import { recognizeReceiptText } from './receipt-ocr';

describe('recognizeReceiptText', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    terminate.mockResolvedValue(undefined);
    createWorker.mockResolvedValue({ recognize, terminate });
  });

  it('reads the image in French and returns its text', async () => {
    recognize.mockResolvedValue({ data: { text: 'MONTANT 1,00' } });
    const image = new Blob(['x'], { type: 'image/jpeg' });
    await expect(recognizeReceiptText(image)).resolves.toBe('MONTANT 1,00');
    expect(createWorker).toHaveBeenCalledWith('fra');
    expect(recognize).toHaveBeenCalledWith(image);
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('frees the worker when the reading fails', async () => {
    recognize.mockRejectedValue(new Error('boom'));
    await expect(recognizeReceiptText(new Blob(['x']))).rejects.toThrow('boom');
    expect(terminate).toHaveBeenCalledTimes(1);
  });
});
