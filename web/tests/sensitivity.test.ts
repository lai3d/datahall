import {describe, expect, it} from 'vitest';
import {budgetSensitivity, MAX_CELLS, planBudget, RANGE_RACKS} from '../src/budget.ts';
import {CAT} from '../src/catalog.ts';
import {UTILITY_OPTIONS} from '../src/sim.ts';

const budget = {usd: 50e6, utility: 2, cells: MAX_CELLS};

describe('rack power and price sensitivity', () => {
  it('uses sourced endpoints and the catalog value even when it is off center', () => {
    const cases = budgetSensitivity(budget, 'vr200', 'both')!;
    expect(cases.map(c => [c.key, c.kw, c.cap, c.totals?.gpus])).toEqual([
      ['low', 187, 5, 576], ['base', 187, 6, 504], ['high', 227, 7, 432],
    ]);
    expect(cases[0].short.kw).toBe(19);
    expect(cases[1].short.usd).toBe(640000);
    for (const rack of RANGE_RACKS){
      const [low, base, high] = budgetSensitivity(budget, rack.id, 'both')!;
      for (const field of ['kw', 'cap'] as const){
        expect(base[field]).toBe(rack[field]);
        const range = rack.ranges?.[field];
        expect([low[field], high[field]]).toEqual(range ?? [rack[field], rack[field]]);
        if (range) expect(rack.sources.some(s => s.url && s.supports.includes(field))).toBe(true);
      }
    }
  });

  it('rebuilds power and cooling equipment when only rack power changes', () => {
    const [, base, high] = budgetSensitivity(budget, 'vr200', 'kw')!;
    expect(high.cap).toBe(base.cap);
    expect([base.racks, high.racks]).toEqual([7, 7]);
    expect(high.totals!.it - base.totals!.it).toBe(7 * 40);
    expect(high.totals!.dist - base.totals!.dist).toBe(CAT.rpp.dist);
    expect(high.totals!.liqCap - base.totals!.liqCap).toBe(CAT.cdu.liqCool);
    expect(high.totals!.capex - base.totals!.capex).toBeCloseTo(CAT.rpp.cap + CAT.cdu.cap);
    expect(budgetSensitivity({...budget, cells: 14}, 'vr200', 'kw')!.map(c => c.racks)).toEqual([7, 7, 6]);
  });

  it('isolates price changes, keeping unranged power and the air cooling model intact', () => {
    expect(budgetSensitivity(budget, 'gb300', 'cap')!.map(c => c.kw)).toEqual([140, 140, 140]);
    const [low, base, high] = budgetSensitivity({...budget, utility: 5}, 'kyber', 'both')!;
    expect([low.kw, base.kw, high.kw]).toEqual([600, 600, 600]);
    expect([low.racks, base.racks, high.racks]).toEqual([6, 5, 5]);
    const air = budgetSensitivity(budget, 'dgx', 'cap')!;
    expect(air.every(c => c.totals?.liqCap === 0 && c.totals.airCap > 0)).toBe(true);
  });

  it('keeps a no-fit case distinct from an inexpensive hall', () => {
    const [low, base, high] = budgetSensitivity({...budget, usd: 6360000, cells: 5}, 'vr200', 'both')!;
    expect(low.racks).toBe(1);
    expect(base.totals).toBeNull();
    expect(high.totals).toBeNull();
    expect(high.short.usd).toBe(2e6);
    expect(budgetSensitivity(budget, 'cdu', 'both')).toBeNull();
    expect(budgetSensitivity(budget, 'mi355', 'both')).toBeNull();
    expect(budgetSensitivity({...budget, cells: 0}, 'vr200', 'both')).toBeNull();
  });

  it('keeps temporary inputs and layouts out of the editor catalog and base planner', () => {
    const before = structuredClone(CAT);
    const plans = planBudget(budget)!;
    for (const rack of RANGE_RACKS){
      for (const utility of UTILITY_OPTIONS){
        for (const c of budgetSensitivity({...budget, utility, usd: 1e9}, rack.id, 'both')!){
          expect(c).not.toHaveProperty('layout');
          expect(c.totals?.blocking).toBe(false);
          expect(c.totals!.facility).toBeLessThanOrEqual(utility * 1000);
          expect(c.totals!.gpus).toBe(c.racks * rack.gpus!);
        }
      }
    }
    for (const p of plans){
      const [, base] = budgetSensitivity(budget, p.type, 'both')!;
      expect(base.totals).toEqual(p.hall?.totals);
      expect(base.short).toEqual(p.short);
    }
    expect(CAT).toEqual(before);
    expect(planBudget(budget)).toEqual(plans);
  });
});
