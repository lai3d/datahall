import {describe, expect, it} from 'vitest';
import {MAX_CELLS, planBudget} from '../src/budget.ts';
import {CAT} from '../src/catalog.ts';
import {toItems} from '../src/edit.ts';
import {GRID, keyOf} from '../src/grid.ts';
import {parseSavedLayout} from '../src/layout.ts';
import {blockingReasons} from '../src/redundancy.ts';
import {decodeLayout, encodeLayout} from '../src/share-link.ts';
import {compute, UTILITY_OPTIONS} from '../src/sim.ts';
import {supplyLoads} from '../src/supply.ts';

const budget = {usd: 50e6, utility: 2, cells: MAX_CELLS};

describe('budget planner', () => {
  it('counts the first rack and all four support units, down to the last dollar and cell', () => {
    const first = {usd: 5660000, utility: 5, cells: 5};
    const [gb, vr] = planBudget(first)!;
    expect(gb.hall?.racks).toBe(1);
    expect(gb.hall?.layout.list.map(e => e[0]).sort()).toEqual(['cdu','crah','gb300','ib','rpp']);
    expect(vr.hall).toBeNull();
    expect(vr.short.usd).toBe(1700000);
    const [miss] = planBudget({...first, usd: first.usd - 1, cells: 4})!;
    expect(miss.hall).toBeNull();
    expect(miss.short).toEqual({usd: 1, kw: 0, cells: 1, layout: false});
  });

  it('reports all simultaneous limits for the next rack, counting new support', () => {
    const [gb, vr] = planBudget({...budget, usd: 51e6, cells: 21})!;
    expect(gb.hall?.racks).toBe(11);
    expect(gb.short).toEqual({usd: 4250000, kw: 35, cells: 1, layout: false});
    expect(vr.hall?.racks).toBe(8);
    expect(vr.short).toEqual({usd: 6920000, kw: 19, cells: 0, layout: false});
  });

  it('uses occupied cells including indivisible loads on each RPP and CDU', () => {
    const [gb, vr] = planBudget({...budget, utility: 5, cells: 12})!;
    expect([gb.hall?.racks, vr.hall?.racks]).toEqual([6, 5]);
    expect([gb.short.cells, vr.short.cells]).toEqual([3, 1]);
    expect(gb.hall?.layout.list.filter(e => e[0] === 'rpp')).toHaveLength(2);
    expect(vr.hall?.layout.list.filter(e => e[0] === 'cdu')).toHaveLength(2);
  });

  it('handles zero spend and rejects invalid numbers, unsupported feeds and impossible cell counts', () => {
    expect(planBudget({...budget, usd: 0})!.every(p => !p.hall)).toBe(true);
    for (const change of [{usd: NaN}, {usd: Infinity}, {usd: -1}, {usd: 1.5}, {utility: 3},
      {cells: 0}, {cells: MAX_CELLS + 1}, {cells: 5.5}])
      expect(planBudget({...budget, ...change})).toBeNull();
  });

  it.each(UTILITY_OPTIONS)('uses the full %i MW feed and keeps assignments on save and share', utility => {
    for (const {hall, short} of planBudget({...budget, usd: 1e9, utility})!){
      expect(short.kw).toBeGreaterThan(0);
      expect(short.usd + short.cells).toBe(0);
      const {layout, totals} = hall!;
      expect(layout.u).toBe(utility);
      expect(parseSavedLayout(JSON.stringify(layout), CAT, GRID)).toEqual(layout);
      const decoded = decodeLayout(encodeLayout(layout), CAT, GRID)!;
      expect(decoded.warnings).toEqual([]);
      expect(blockingReasons(toItems(decoded.list), CAT, utility)).toEqual([]);
      expect(totals.facility).toBeLessThanOrEqual(utility * 1000);
    }
  });

  it('constructs a distinct, powered layout at every attainable rack count on the grid', () => {
    const seen = {gb300: new Set<number>(), vr200: new Set<number>()};
    for (let cells = 5; cells <= MAX_CELLS; cells++){
      for (const {type, hall, short} of planBudget({usd: 1e9, utility: 10, cells})!){
        const {racks, totals, layout} = hall!;
        expect(short.cells > 0 || short.kw > 0).toBe(true);
        expect(layout.list.length).toBeLessThanOrEqual(cells);
        if (seen[type].has(racks)) continue;
        seen[type].add(racks);
        const items = toItems(layout.list);
        expect(new Set(items.map(i => keyOf(i.x, i.z))).size).toBe(items.length);
        expect(items.every(i => i.x >= 0 && i.x < GRID.GW && i.z >= 0 && i.z < GRID.GD)).toBe(true);
        expect(compute(items, CAT, 10)).toEqual(totals);
        expect(totals.gpus).toBe(racks * CAT[type].gpus!);
        expect(supplyLoads(items, CAT).unconnected).toEqual([]);
        expect(blockingReasons(items, CAT, 10)).toEqual([]);
        const usd = Math.round(totals.capex * 1e6);
        const at = (amount: number) => planBudget({usd: amount, utility: 10, cells})!.find(p => p.type === type)!;
        expect(at(usd).hall?.racks).toBe(racks);
        expect(at(usd - 1).short.usd).toBe(1);
      }
    }
    expect(seen.gb300.size).toBe(58);
    expect(seen.vr200.size).toBe(45);
  });
});
