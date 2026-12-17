import { plainToInstance } from 'class-transformer';
import { CsvArray } from './csv-array.decorator';

class Query {
  @CsvArray()
  ids?: string[];
}

const transform = (ids: unknown) => plainToInstance(Query, { ids }).ids;

describe('@CsvArray()', () => {
  it.each([
    ['une chaîne séparée par des virgules', 'a,b,c', ['a', 'b', 'c']],
    ['une valeur unique', 'a', ['a']],
    ['un tableau, gardé tel quel', ['a', 'b'], ['a', 'b']],
    ['une valeur absente', undefined, undefined],
    ['une chaîne vide', '', undefined],
    ['toute autre valeur, convertie en chaîne', 5, ['5']],
  ])('%s', (_label, input, expected) => {
    expect(transform(input)).toEqual(expected);
  });
});
