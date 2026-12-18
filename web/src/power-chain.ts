// Optional A/B exercise for the active phase. The editor still uses its single
// feed per rack. No path assumptions are written to the layout or catalog.
import {equipmentName, keyOf} from './grid.ts';
import {over} from './sim.ts';
import {supplyLoads} from './supply.ts';
import type {Totals} from './sim.ts';
import type {Catalog, Item} from './types.ts';

export const PATHS = ['A', 'B'] as const;
export const STAGES = ['transformer', 'switchgear', 'ups', 'pdu'] as const;
export type Path = typeof PATHS[number];
export type Stage = typeof STAGES[number];
export type Ratings = Record<Path, Partial<Record<Stage, number>>>;

function reading(load: number, capacity: number){
  const short = over(load, capacity);
  return {load, capacity, spare: short || over(capacity, load) ? capacity - load : 0, short};
}

function branches(active: Item[], planned: Item[], catalog: Catalog){
  // Assign each physical panel once. A failed panel keeps its position in
  // the sequence, so failure cannot move its neighbors to a different path.
  const panels = planned.filter(i => i.type === 'rpp').sort((a, b) =>
    (a.phase ?? 1) - (b.phase ?? 1) || a.z - b.z || a.x - b.x);
  const paths = new Map(panels.map((p, i) => [keyOf(p.x, p.z), PATHS[i % 2]]));
  function branch(path: Path){
    const devices = active.filter(i => i.type !== 'rpp' || paths.get(keyOf(i.x, i.z)) === path);
    // On each path, supplyLoads honors an assignment on that path and uses
    // its nearest live RPP otherwise. The resulting loads are for full transfer.
    const {supplies} = supplyLoads(devices, catalog);
    return [...supplies].filter(([, s]) => s.kind === 'rpp')
      .map(([item, s]) => ({name: equipmentName(item), full: s.loadKw, capacity: s.capacityKw,
        racks: s.consumers.map(equipmentName).sort()}))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return {A: branch('A'), B: branch('B')};
}

export function powerChain(active: Item[], planned: Item[], catalog: Catalog, totals: Pick<Totals, 'facility' | 'it'>,
  utilityMW: number, ratings: Ratings, failed: Path | null){
  const utility = reading(totals.facility, utilityMW * 1000);
  const panels = branches(active, planned, catalog);
  // Facility overhead is already included in the utility, transformer and
  // switchgear demand. Only IT demand flows through the UPS and rack distribution.
  function path(id: Path, share: number){
    const facility = totals.facility * share, it = totals.it * share;
    const stages = STAGES.map(stage => ({
      stage, ...reading(stage === 'transformer' || stage === 'switchgear' ? facility : it,
        ratings[id][stage] ?? utility.capacity),
    }));
    const rpps = panels[id].map(p => ({name: p.name, racks: p.racks, ...reading(p.full * share, p.capacity)}));
    const distribution = reading(it, rpps.reduce((sum, p) => sum + p.capacity, 0));
    const fits = !distribution.short && stages.every(s => !s.short) && rpps.every(p => !p.short);
    return {id, share, stages, rpps, distribution, fits};
  }
  // Even when both paths are up, a hall with only one connected branch must
  // put its entire demand on it. Never drop demand when the last RPP fails.
  const shareA = failed === 'A' ? 0 : failed === 'B' ? 1
    : !!panels.A.length === !!panels.B.length ? .5 : panels.A.length ? 1 : 0;
  const current = {A: path('A', shareA), B: path('B', 1 - shareA)};
  const solo = {A: path('A', 1), B: path('B', 1)};
  const loaded = totals.it > 0;
  return {
    utility, current, solo,
    fits: loaded && !utility.short && current.A.fits && current.B.fits,
    // A shared upstream utility remains outside this downstream 2N test.
    dual: loaded && solo.A.fits && solo.B.fits,
  };
}

export type PowerChain = ReturnType<typeof powerChain>;
export type PathLoad = PowerChain['current'][Path];
export type Reading = PowerChain['utility'];
