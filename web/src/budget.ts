// Compare single-model halls under a hardware ceiling (USD), utility feed (MW)
// and occupied cell count. Only the selected, verified layout goes to the editor.
import {CAT} from './catalog.ts';
import {supportFor} from './compare.ts';
import {toEntry} from './edit.ts';
import {setFeed} from './feeds.ts';
import {rackCells, maxGoalRacks} from './goal.ts';
import {GRID, keyOf} from './grid.ts';
import {blockingReasons} from './redundancy.ts';
import {centroid, freeCellsNear} from './repair.ts';
import {compute, over, UTILITY_OPTIONS} from './sim.ts';
import type {Totals} from './sim.ts';
import type {Item, Layout} from './types.ts';

export const BUDGET_RACKS = ['gb300', 'vr200'] as const;
export const MAX_CELLS = GRID.GW * GRID.GD;
type Rack = typeof BUDGET_RACKS[number];
export interface Budget {usd: number; utility: number; cells: number}
export interface BudgetPlan {
  type: Rack;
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

function candidate(type: Rack, count: number){
  const equipment = (type: string, n: number): Item[] => Array.from({length: n}, () => ({type, x: -1, z: -1}));
  const support = supportFor(type, count, CAT);
  const racks = equipment(type, count);
  const ib = equipment('ib', support.ib);
  const crah = equipment('crah', support.crah);
  const cooling = groups(racks, CAT.cdu.liqCool!, () => CAT[type].kw! * CAT[type].liq!);
  const power = groups([...racks, ...ib], CAT.rpp.dist!, item => CAT[item.type].kw!);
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

export function planBudget({usd, utility, cells}: Budget): BudgetPlan[] | null{
  if (!Number.isSafeInteger(usd) || usd < 0 || !UTILITY_OPTIONS.includes(utility) ||
      !Number.isInteger(cells) || cells < 1 || cells > MAX_CELLS) return null;
  return BUDGET_RACKS.map(type => {
    // For these two rack types the required support, spend, load and occupied
    // cells never decrease. Size up to the first miss, then place only the winner.
    let best: ReturnType<typeof candidate> | undefined;
    for (let n = 1; ; n++){
      const next = candidate(type, n);
      const totals = compute(next.items, CAT, utility);
      const short = {
        usd: Math.max(0, Math.round(totals.capex * 1e6) - usd),
        kw: over(totals.facility, utility * 1000) ? Math.ceil(totals.facility - utility * 1000) : 0,
        cells: Math.max(0, next.items.length - cells),
        layout: n > maxGoalRacks(GRID),
      };
      if (short.usd || short.kw || short.cells || short.layout){
        if (!best) return {type, hall: null, short};
        const list = best.place();
        if (blockingReasons(list, CAT, utility).length)
          return {type, hall: null, short: {usd: 0, kw: 0, cells: 0, layout: true}};
        const layout = {u: utility, list: list.map(toEntry)};
        return {type, hall: {layout, racks: n - 1, totals: compute(list, CAT, utility)}, short};
      }
      best = next;
    }
  });
}
