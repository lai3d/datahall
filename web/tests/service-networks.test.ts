import {expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {SERVICE_EXAMPLES, serviceNetwork, serviceRacks} from '../src/service-networks.ts';

const racks = {compute: 8, storage: 1};
const {front, storage} = SERVICE_EXAMPLES;

it('counts compute racks once even for two cells and keeps switch ports out of the storage pool', () => {
  const items = ['gb200', 'helios', 'sx', 'ib', 'stor', 'rpp'].map((type, x) => ({type, x, z: 0}));
  expect(serviceRacks([{...items[1], widthCells: 2}, ...items.slice(2)], CAT)).toEqual({compute: 1, storage: 1});
  expect(serviceRacks(items, CAT)).toEqual({compute: 2, storage: 1});
});

it('uses one shared gateway and keeps access capacity specific to each rack', () => {
  expect(serviceNetwork(racks, 'front', front)).toMatchObject({
    requested: 200, access: 50, capacity: 200, normal: {gap: 0}, loseAccess: {gap: 0},
    loseService: {carried: 100, gap: 100}, minAccess: 2, minService: 3, resilient: false,
  });
  // 15 live links have 375 Gb/s in aggregate, but one rack has only 25 of its 40 Gb/s.
  const uneven = serviceNetwork(racks, 'front', {...front, demand: 40, serviceLinks: 5})!;
  expect(uneven.normal.carried).toBe(320);
  expect(uneven.loseAccess).toEqual({accessBudget: 305, serviceBudget: 500, carried: 305, gap: 15});
  expect(uneven.loseService!.gap).toBe(0);
});

it('pools storage across the current racks and removes just one storage link', () => {
  expect(serviceNetwork(racks, 'storage', storage)).toMatchObject({
    requested: 800, normal: {gap: 0}, loseAccess: {gap: 100}, loseService: {gap: 400},
    minAccess: 2, minService: 3, resilient: false,
  });
  expect(serviceNetwork({...racks, storage: 2}, 'storage', storage)).toMatchObject({
    capacity: 1600, loseService: {serviceBudget: 1200, gap: 0}, minService: 2,
  });
  const absent = {...racks, storage: 0};
  expect(serviceNetwork(absent, 'storage', storage)).toMatchObject({
    capacity: 0, normal: {gap: 800}, minService: null, loseService: null, resilient: false,
  });
  expect(serviceNetwork(absent, 'front', front)).toEqual(serviceNetwork(racks, 'front', front));
});

it('distinguishes an absent link from a failed one and rejects invalid or overflowing inputs', () => {
  const zero = {...storage, serviceLinks: 0, accessLinks: 0};
  expect(serviceNetwork(racks, 'storage', zero)).toMatchObject({
    normal: {carried: 0, gap: 800}, loseAccess: null, loseService: null, resilient: false,
  });
  expect(serviceNetwork({...racks, compute: 0}, 'front', front)).toBeNull();
  for (const change of [{demand: 0}, {demand: Infinity}, {demand: NaN}, {accessLinks: 1.2},
    {accessRate: -1}, {serviceLinks: -1}, {serviceRate: 0}, {serviceRate: Number.MAX_SAFE_INTEGER}]){
    expect(serviceNetwork(racks, 'storage', {...storage, ...change})).toBeNull();
  }
});

it('finds the minimum symmetric link counts to survive a single loss on either side', () => {
  for (const compute of [1, 7, 8, 32, 160]){
    for (const count of [1, 2, 3, 12]){
      for (const demand of [1, 49, 100, 123, 800]){
        const hall = {compute, storage: count};
        const test = (accessLinks: number, serviceLinks: number) => serviceNetwork(hall, 'storage',
          {...storage, demand, accessLinks, serviceLinks})!;
        const {minAccess, minService} = test(0, 0);
        expect(test(minAccess, minService!).resilient).toBe(true);
        expect(test(minAccess - 1, minService!).resilient).toBe(false);
        expect(test(minAccess, minService! - 1).resilient).toBe(false);
      }
    }
  }
});
