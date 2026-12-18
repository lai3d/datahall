// Compare single-model halls under a hardware ceiling (USD), utility feed (MW)
// and occupied cell count. Only the selected, verified layout goes to the editor.
import {CAT, CATALOG} from './catalog.ts';
import {supportFor} from './compare.ts';
import {toEntry} from './edit.ts';
import {setFeed} from './feeds.ts';
import {rackCells, maxGoalRacks} from './goal.ts';
import {GRID, keyOf} from './grid.ts';
import {blockingReasons} from './redundancy.ts';
import {centroid, freeCellsNear} from './repair.ts';
import {compute, over, UTILITY_OPTIONS} from './sim.ts';
import type {Totals} from './sim.ts';
import type {Catalog, Item, Layout} from './types.ts';

export const BUDGET_RACKS = ['gb300', 'vr200'] as const;
export const MAX_CELLS = GRID.GW * GRID.GD;
type Rack = typeof BUDGET_RACKS[number];
export interface Budget {usd: number; utility: number; cells: number}
export interface BudgetPlan<T extends string = Rack> {
  type: T;
  hall: {layout: Layout; racks: number; totals: Totals} | null;
  // All deficits for one more rack, including any extra support equipment.
  short: {usd: number; kw: number; cells: number; layout: boolean};
}

// Each consumer connects to just one supply unit. Pack the identical GPU racks
// first, then use spare RPP capacity for the smaller IB loads.
function groups(items: Item[], capacity: number, load: (item: Item) => number){
  const bins: {used: number; members: Item[]}[] = [];
  for (const item of items){
    const kw = load(item);
    let bin = bins.find(b => !over(b.used + kw, capacity));
    if (!bin){
      bin = {used: 0, members: []};
      bins.push(bin);
    }
    bin.used += kw;
    bin.members.push(item);
  }
  return bins.map(b => b.members);
}

function candidate(type: string, count: number, catalog: Catalog){
  const equipment = (type: string, n: number): Item[] => Array.from({length: n}, () => ({type, x: -1, z: -1}));
  const support = supportFor(type, count, catalog);
  const racks = equipment(type, count);
  const ib = equipment('ib', support.ib);
  const crah = equipment('crah', support.crah);
  const liquidKw = catalog[type].kw! * (catalog[type].liq ?? 0);
  const cooling = liquidKw ? groups(racks, catalog.cdu.liqCool!, () => liquidKw) : [];
  const power = groups([...racks, ...ib], catalog.rpp.dist!, item => catalog[item.type].kw!);
  const cdu = equipment('cdu', cooling.length);
  const rpp = equipment('rpp', power.length);
  const items = [...racks, ...ib, ...crah, ...cdu, ...rpp];

  function place(){
    const cells = rackCells(count, GRID);
    racks.forEach((rack, i) => Object.assign(rack, cells[i]));
    const taken = new Set(racks.map(r => keyOf(r.x, r.z)));
    function nearby(unit: Item, consumers: Item[]){
      const cell = freeCellsNear(centroid(consumers, GRID), taken, GRID)[0];
      Object.assign(unit, cell);
      taken.add(keyOf(cell.x, cell.z));
    }
    for (const units of [ib, crah]){
      const width = count / units.length;
      units.forEach((unit, i) => nearby(unit, racks.slice(Math.floor(i * width), Math.ceil((i + 1) * width))));
    }
    cooling.forEach((members, i) => {
      nearby(cdu[i], members);
      members.forEach(item => setFeed(item, 'coolantSource', cdu[i]));
    });
    power.forEach((members, i) => {
      nearby(rpp[i], members);
      members.forEach(item => setFeed(item, 'powerFeed', rpp[i]));
    });
    return items;
  }
  return {items, place};
}

function validBudget({usd, utility, cells}: Budget): boolean{
  return Number.isSafeInteger(usd) && usd >= 0 && UTILITY_OPTIONS.includes(utility) &&
    Number.isInteger(cells) && cells >= 1 && cells <= MAX_CELLS;
}

function planRack<T extends string>({usd, utility, cells}: Budget, type: T, catalog: Catalog): BudgetPlan<T>{
  // For the supported racks the required support, spend, load and occupied
  // cells never decrease. Size up to the first miss, then place only the winner.
  let best: ReturnType<typeof candidate> | undefined;
  for (let n = 1; ; n++){
    const next = candidate(type, n, catalog);
    const totals = compute(next.items, catalog, utility);
    const short = {
      usd: Math.max(0, Math.round(totals.capex * 1e6) - usd),
      kw: over(totals.facility, utility * 1000) ? Math.ceil(totals.facility - utility * 1000) : 0,
      cells: Math.max(0, next.items.length - cells),
      layout: n > maxGoalRacks(GRID),
    };
    if (short.usd || short.kw || short.cells || short.layout){
      if (!best) return {type, hall: null, short};
      const list = best.place();
      if (blockingReasons(list, catalog, utility).length)
        return {type, hall: null, short: {usd: 0, kw: 0, cells: 0, layout: true}};
      const layout = {u: utility, list: list.map(toEntry)};
      return {type, hall: {layout, racks: n - 1, totals: compute(list, catalog, utility)}, short};
    }
    best = next;
  }
}

export function planBudget(budget: Budget): BudgetPlan[] | null{
  if (!validBudget(budget)) return null;
  return BUDGET_RACKS.map(type => planRack(budget, type, CAT));
}

type Variable = 'kw' | 'cap';
export type Variation = Variable | 'both';
export const RANGE_RACKS = CATALOG.filter(t => t.gpus && t.kw && (t.ranges?.kw || t.ranges?.cap));
const CASES = ['low', 'base', 'high'] as const;

// Re-size support and check placement with the same catalog used to compute costs.
// Return only the comparison figures. A layout with temporary inputs would give
// different results if opened in the editor, saved to the library or shared.
export function budgetSensitivity(budget: Budget, type: string, vary: Variation){
  const rack = RANGE_RACKS.find(t => t.id === type);
  if (!rack || !validBudget(budget)) return null;
  const ranges = rack.ranges;
  return CASES.map(key => {
    function value(field: Variable, base: number){
      const range = ranges?.[field];
      if (key === 'base' || !range || (vary !== 'both' && vary !== field)) return base;
      return range[key === 'low' ? 0 : 1];
    }
    const kw = value('kw', rack.kw!);
    const cap = value('cap', rack.cap);
    const catalog = {...CAT, [type]: {...rack, kw, cap}};
    const {hall, short} = planRack(budget, type, catalog);
    return {key, kw, cap, totals: hall?.totals ?? null, racks: hall?.racks ?? 0, short};
  });
}
