/**
 * OCR local d'une photo de ticket : tesseract.js (WASM) tourne dans le navigateur, l'image ne quitte jamais
 * l'appareil. Seuls le moteur et les données de langue sont téléchargés (CDN par défaut de tesseract.js),
 * et seulement au premier usage (import dynamique). Renvoie le texte brut, à passer à `parseReceiptText`.
 */
export async function recognizeReceiptText(image: File | Blob): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('fra');
  try {
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
