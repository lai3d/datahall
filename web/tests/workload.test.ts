import {describe, expect, it} from 'vitest';
import {CAT, CATALOG} from '../src/catalog.ts';
import {equipmentName, floorCells} from '../src/grid.ts';
import {blockingReasons, singlePointsOfFailure} from '../src/redundancy.ts';
import {jobAllocation, MAX_JOB_INPUT, planWorkload, workloadHall} from '../src/workload.ts';

const request = {type: 'gb200', jobs: 9, perJob: 64};
const racks = Array.from({length: 8}, (_, i) => ({type: 'gb200', x: 4 + i, z: 3}));

describe('concurrent workload placement', () => {
  it('finds stranded capacity even when the accelerator totals match', () => {
    const plan = planWorkload(racks, request)!;
    expect(plan.demand).toBe(576);
    expect(plan.local).toEqual({placed: 8, idle: 64, required: 9, extra: 1});
    expect(plan.pooled).toEqual({placed: 9, idle: 0, required: 8, extra: 0});
    expect(jobAllocation(plan, 'local', 2)).toEqual([{rack: racks[1], first: 1, last: 64}]);
    expect(jobAllocation(plan, 'local', 9)).toEqual([]);
    expect(jobAllocation(plan, 'pooled', 2)).toEqual([
      {rack: racks[0], first: 65, last: 72}, {rack: racks[1], first: 1, last: 56},
    ]);
    expect(jobAllocation(plan, 'pooled', 9)).toEqual([{rack: racks[7], first: 9, last: 72}]);
  });

  it('packs several jobs per rack, ignoring unrelated devices and preserving editor order', () => {
    const anotherRow = {...racks[0], z: 4, x: 1};
    const mixed = [anotherRow, racks[1], {type: 'gb300', x: 0, z: 1}, {type: 'cdu', x: 1, z: 1}, racks[0]];
    const plan = planWorkload(mixed, {...request, jobs: 7, perJob: 20})!;
    expect(mixed[0]).toBe(anotherRow);
    expect(plan.racks).toEqual([racks[0], racks[1], anotherRow]);
    expect(plan.local).toEqual({placed: 7, idle: 76, required: 3, extra: 0});
    expect(jobAllocation(plan, 'local', 3)).toEqual([{rack: racks[0], first: 41, last: 60}]);
    expect(jobAllocation(plan, 'local', 4)).toEqual([{rack: racks[1], first: 1, last: 20}]);
    expect(jobAllocation(plan, 'local', 7)).toEqual([{rack: anotherRow, first: 1, last: 20}]);
    for (const n of [0, -1, 2.5, 8, NaN]) expect(jobAllocation(plan, 'local', n)).toEqual([]);
  });

  it('never offers a local hall or a partial job when one job exceeds a rack', () => {
    const plan = planWorkload(racks, {...request, jobs: 3, perJob: 200})!;
    expect(plan.local).toEqual({placed: 0, idle: 576, required: null, extra: null});
    expect(workloadHall(plan, 'local', 5, false)).toBeNull();
    expect(plan.pooled).toEqual({placed: 2, idle: 176, required: 9, extra: 1});
    expect(jobAllocation(plan, 'pooled', 2)).toEqual([
      {rack: racks[2], first: 57, last: 72}, {rack: racks[3], first: 1, last: 72},
      {rack: racks[4], first: 1, last: 72}, {rack: racks[5], first: 1, last: 40},
    ]);
    expect(jobAllocation(plan, 'pooled', 3)).toEqual([]);
  });

  it('uses one logical rack per anchor, including double-width equipment and NPU cabinets', () => {
    const wide = {type: 'helios', x: 2, z: 1, widthCells: 2 as const};
    const plan = planWorkload([wide, ...racks], {...request, type: 'helios'})!;
    expect(plan.pooled).toEqual({placed: 1, idle: 8, required: 8, extra: 7});
    const npu = planWorkload(racks, {...request, type: 'cm384'})!;
    expect(npu.local.required).toBeNull();
    expect(npu.pooled).toEqual({placed: 0, idle: 0, required: 18, extra: 18});
  });

  it('rejects invalid requests and calculates large queues without allocating every job', () => {
    for (const type of ['rpp', 'ib', 'toString', '__proto__', 'bogus']) expect(planWorkload([], {...request, type})).toBeNull();
    for (const n of [0, -1, NaN, 1.5, Infinity, MAX_JOB_INPUT + 1]){
      expect(planWorkload([], {...request, jobs: n})).toBeNull();
      expect(planWorkload([], {...request, perJob: n})).toBeNull();
    }
    const huge = planWorkload([], {...request, jobs: MAX_JOB_INPUT, perJob: MAX_JOB_INPUT})!;
    expect(huge.pooled.required).toBe(Math.ceil(1e10 / 72));
    expect(workloadHall(huge, 'pooled', 2, false)?.placed).toBe(0);
  });

  it('assigns every placed job without overlap at packing boundaries for every catalog model', () => {
    for (const {id: type, gpus} of CATALOG){
      if (!gpus) continue;
      const items = racks.slice(0, 3).map(r => ({...r, type}));
      for (const perJob of [1, 7, gpus - 1, gpus, gpus + 1, 2 * gpus, 3 * gpus, 3 * gpus + 1]){
        const plan = planWorkload(items, {type, jobs: 500, perJob})!;
        for (const mode of ['local', 'pooled'] as const){
          const occupied = new Set<string>();
          for (let n = 1; n <= plan[mode].placed; n++){
            const parts = jobAllocation(plan, mode, n);
            if (mode === 'local' && parts.length !== 1) throw new Error('local job split');
            for (const {rack, first, last} of parts){
              if (first < 1 || last > gpus || first > last) throw new Error('slot outside rack');
              for (let i = first; i <= last; i++) occupied.add(equipmentName(rack) + '/' + i);
            }
            if (occupied.size !== n * perJob) throw new Error('missing or overlapping slot');
          }
          expect(occupied.size + plan[mode].idle).toBe(items.length * gpus);
        }
      }
    }
  });
});

describe('new halls for whole jobs', () => {
  it('rounds before generation and checks the actual layout, including N+1', () => {
    const plan = planWorkload(racks, request)!;
    const local = workloadHall(plan, 'local', 2, false)!;
    expect(local).toMatchObject({placed: 9, racks: 9, gpus: 648, limit: null});
    expect(floorCells(local.list)).toBe(18);
    expect(blockingReasons(local.list, CAT, 2)).toEqual([]);
    const pooled = workloadHall(plan, 'pooled', 2, true)!;
    expect(pooled).toMatchObject({placed: 9, racks: 8, gpus: 576, limit: null});
    expect(singlePointsOfFailure(pooled.list, CAT, 2)).toEqual([]);
  });

  it('preserves the actual feed or redundancy limit and the number of jobs that would fit', () => {
    const plan = planWorkload([], {...request, type: 'vr200'})!;
    expect(workloadHall(plan, 'local', 2, false)).toMatchObject({racks: 8, placed: 8, limit: 'utility'});
    expect(workloadHall(plan, 'local', 5, false)).toMatchObject({racks: 9, placed: 9, limit: null});
    const wide = planWorkload([], {...request, type: 'helios'})!;
    const n1 = workloadHall(wide, 'pooled', 2, true)!;
    expect(n1).toMatchObject({racks: 6, placed: 6, limit: 'n1'});
    expect(floorCells(n1.list)).toBe(n1.list.length + 6);
    expect(singlePointsOfFailure(n1.list, CAT, 2)).toEqual([]);
  });
});
