import { Transform } from 'class-transformer';

/**
 * Paramètre de requête « liste » : accepte `a,b`, `a`, ou `a&a=b` (tableau
 * déjà décodé) et donne toujours un tableau ; absent ou vide → `undefined`.
 */
export const CsvArray = (): PropertyDecorator =>
  Transform(({ value }): string[] | undefined => {
    if (!value) return undefined;
    if (Array.isArray(value)) return value as string[];
    if (typeof value === 'string') {
      return value.includes(',') ? value.split(',') : [value];
    }
    return [String(value)];
  });
