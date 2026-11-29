/** Nombre maximal d'ids par requête `.in('id', …)` (longueur d'URL PostgREST, limite mesurée ~8 Ko : 100 ids = ~4 Ko, de la marge pour search, periodWindow et tagIds ajoutés à chaque paquet). */
export const IDS_CHUNK_SIZE = 100;

export function chunk<T>(items: T[], size = IDS_CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}
