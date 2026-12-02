import { plainToInstance } from 'class-transformer';
import { CsvArray } from './csv-array.decorator';

class Query {
  @CsvArray()
  ids?: string[];
}

const transform = (ids: unknown) => plainToInstance(Query, { ids }).ids;

describe('@CsvArray()', () => {
  it('découpe une chaîne séparée par des virgules', () => {
    expect(transform('a,b,c')).toEqual(['a', 'b', 'c']);
  });

  it('met une valeur unique dans un tableau', () => {
    expect(transform('a')).toEqual(['a']);
  });

  it('garde un tableau tel quel', () => {
    expect(transform(['a', 'b'])).toEqual(['a', 'b']);
  });

  it('renvoie undefined pour une valeur absente ou vide', () => {
    expect(transform(undefined)).toBeUndefined();
    expect(transform('')).toBeUndefined();
  });

  it('convertit toute autre valeur en chaîne', () => {
    expect(transform(5)).toEqual(['5']);
  });
});
