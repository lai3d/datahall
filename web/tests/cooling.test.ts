import {describe, expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {coolingLoops, DEFAULT_LOOPS, SIDES} from '../src/cooling.ts';
import type {CoolingInputs} from '../src/cooling.ts';
import {toItems} from '../src/edit.ts';
import {PRESETS} from '../src/layout.ts';
import {compute} from '../src/sim.ts';
import {supplyLoads} from '../src/supply.ts';
import type {Item} from '../src/types.ts';

const gb = toItems(PRESETS.gb200.list);
function run(inputs: CoolingInputs, items: Item[] = gb){
  return coolingLoops(compute(items, CAT, 2).liqHeat, supplyLoads(items, CAT), inputs)!;
}

describe('liquid cooling exercise', () => {
  it('moves only the rack liquid share through both loops and sizes flow at the return limit', () => {
    const r = run(DEFAULT_LOOPS);
    expect(r).toMatchObject({heat: 850, removed: 850, shortfall: 0, cduCapacity: 1600, gap: 6});
    expect(r.facility.capacity).toBeCloseTo(1254);
    expect(r.equipment.capacity).toBeCloseTo(1045);
    for (const side of SIDES) expect(r[side].requiredFlow).toBeCloseTo(20.33493, 4);
    expect(r.cdus.map(c => c.load)).toEqual([106.25, 743.75]);
  });

  it('uses the tighter loop without adding two deficits for the same heat', () => {
    const inputs = structuredClone(DEFAULT_LOOPS);
    inputs.facility.flow = 10;
    inputs.equipment.flow = 15;
    const r = run(inputs);
    expect(r.facility.short && r.equipment.short).toBe(true);
    expect(r.removed).toBeCloseTo(418);
    expect(r.shortfall).toBeCloseTo(432);
    inputs.facility.flow = 30;
    expect(run(inputs).removed).toBeCloseTo(627);
  });

  it.each(SIDES)('handles stopped flow on the %s side without dividing by zero', side => {
    const inputs = structuredClone(DEFAULT_LOOPS);
    inputs[side].flow = 0;
    const r = run(inputs);
    expect(r).toMatchObject({removed: 0, shortfall: 850});
    expect(r[side].requiredFlow).toBeCloseTo(20.335);
  });

  it('checks the temperature gap at both ends of the heat exchanger', () => {
    const inputs = structuredClone(DEFAULT_LOOPS);
    inputs.facility.supply = 23;
    expect(run(inputs)).toMatchObject({approachShort: true, removed: 0});
    inputs.facility.supply = 22;
    inputs.facility.returnLimit = 40;
    inputs.equipment.returnLimit = 33;
    const r = run(inputs);
    expect(r.approachShort).toBe(false);
    expect(r.facility).toMatchObject({maxReturn: 29, delta: 7});
    expect(r.facility.capacity).toBeCloseTo(877.8);
    expect(r.equipment.capacity).toBeCloseTo(731.5);
    expect(r.shortfall).toBeCloseTo(118.5);
  });

  it('honors manual assignments even when total CDU capacity is enough', () => {
    const pinned = structuredClone(gb);
    for (const i of pinned) if (i.type === 'gb200') i.feeds = {coolantSource: [4, 5]};
    const before = structuredClone(pinned);
    const r = run(DEFAULT_LOOPS, pinned);
    expect(r).toMatchObject({heat: 850, cduCapacity: 1600, cduShort: true, removed: 800, shortfall: 50});
    expect(r.cdus[0]).toMatchObject({name: 'R06_C05', short: true, load: 850});
    expect(pinned).toEqual(before);
    expect(run(DEFAULT_LOOPS, pinned.filter(i => i.type !== 'cdu' || i.x !== 4)).cdus[0].load).toBe(850);
  });

  it('tracks missing CDUs, excluded devices and air-only halls', () => {
    expect(run(DEFAULT_LOOPS, gb.filter(i => i.type !== 'cdu'))).toMatchObject({
      cdus: [], cduShort: true, removed: 0, shortfall: 850,
    });
    expect(run(DEFAULT_LOOPS, gb.slice(1))).toMatchObject({heat: 743.75, shortfall: 0});
    expect(run(DEFAULT_LOOPS, [{type: 'dgx', x: 0, z: 0}])).toMatchObject({heat: 0, removed: 0, shortfall: 0});
  });

  it('rejects invalid water ranges and nonfinite inputs on either side', () => {
    for (const side of SIDES) for (const fields of [
      {supply: -1}, {supply: NaN}, {returnLimit: 101}, {returnLimit: 20},
      {flow: -1}, {flow: Infinity}, {flow: NaN},
    ]){
      const inputs = structuredClone(DEFAULT_LOOPS);
      Object.assign(inputs[side], fields);
      expect(run(inputs)).toBeNull();
    }
  });
});
