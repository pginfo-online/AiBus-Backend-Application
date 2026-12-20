import { expect, it } from 'vitest';
import { CityIndex } from '../../src/modules/cities/cityIndex';

function city(id: number, name: string, State = '') {
  return { id: String(id), providerCityId: id, CityId: id, City: name, name, State };
}
const index = new CityIndex([
  city(1, 'Pune Station'), city(2, 'Near Pune'), city(1, 'Pune'),
  city(3, 'Pune Road'), city(4, 'Village', 'Pune'), city(5, 'Mumbai'),
]);

it('ranks exact names above aliases, prefixes, substrings and states before limiting', () => {
  expect(index.search(' PUNE ', 4).map(c => c.name)).toEqual(['Pune', 'Pune Road', 'Near Pune', 'Village']);
  expect(index.search('p', 2).map(c => c.CityId)).toEqual([1, 3]);
  expect(index.search('missing')).toEqual([]);
});

it('returns distinct popular cities and fills an empty query from the catalog', () => {
  expect(index.search('', 10, true).map(c => c.name)).toEqual(['Pune', 'Mumbai']);
  expect(index.search('', 3).map(c => c.CityId)).toEqual([1, 5, 2]);
});
