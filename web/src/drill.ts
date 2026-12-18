// One deliberate failure or recovery in the viewed phase. Keep numeric readings
// and cell names, so changing language does not repeat the simulation.
import {equipmentName, FEED_FIELDS, FEEDS, keyOf} from './grid.ts';
import {capacityReasons} from './redundancy.ts';
import {compute} from './sim.ts';
import {supplyDemand, supplyLoads} from './supply.ts';
import type {Loads, SupplyKind} from './supply.ts';
import type {Catalog, Item} from './types.ts';

export type DrillAction = 'fail' | 'cascade' | 'restore' | 'restoreAll';
export interface Transfer {
  kind: SupplyKind;
  from: string | null;
  to: string | null;
  kw: number;
  consumers: string[];
}

function reading(active: Item[], loads: Loads, catalog: Catalog, utility: number){
  const s = compute(active, catalog, utility);
  const overloads = [...loads.supplies].filter(([, unit]) => unit.overloaded)
    .map(([item, unit]) => ({key: keyOf(item.x, item.z), name: equipmentName(item), kind: unit.kind,
      load: unit.loadKw, capacity: unit.capacityKw}));
  return {
    idle: s.it === 0,
    pass: !capacityReasons(s, loads, utility).length,
    spare: {dist: s.dist - s.it, liquid: s.liqCap - s.liqHeat, air: s.airCap - s.airHeat,
      network: s.ports - s.gpus, utility: utility * 1000 - s.facility},
    overloads,
  };
}

// Group actual paths by source and destination. A failed IB rack drops its
// own IT demand, so only count transfers of consumers present on both sides.
function transfers(before: Loads, after: Loads, catalog: Catalog): Transfer[]{
  const routes = new Map<string, Transfer>();
  for (const [item, old] of before.links){
    const current = after.links.get(item);
    if (!current) continue;
    for (const field of FEED_FIELDS){
      const a = old[field], b = current[field];
      if (a === b) continue;
      const kind = FEEDS[field].type;
      const from = a && equipmentName(a), to = b && equipmentName(b);
      const key = [kind, from, to].join('/');
      const route = routes.get(key) ?? {kind, from, to, kw: 0, consumers: [] as string[]};
      route.kw += supplyDemand(kind, catalog[item.type]);
      route.consumers.push(equipmentName(item));
      routes.set(key, route);
    }
  }
  return [...routes.values()];
}

export function drillStep(planned: Item[], catalog: Catalog, utility: number,
  failed: ReadonlySet<string>, next: ReadonlySet<string>, action: DrillAction){
  const online = (out: ReadonlySet<string>) => planned.filter(i => !out.has(keyOf(i.x, i.z)));
  const initial = online(failed), active = online(next);
  const old = supplyLoads(initial, catalog), current = supplyLoads(active, catalog);
  const before = reading(initial, old, catalog, utility), after = reading(active, current, catalog, utility);
  // A cascade is opt-in. Trip only units pushed over their limit by this
  // outage, once per round. Restoration and pre-existing overloads never trip.
  const previous = new Set(before.overloads.map(o => o.key));
  const candidates = action === 'fail' || action === 'cascade'
    ? after.overloads.filter(o => !previous.has(o.key)) : [];
  const changed = planned.filter(i => failed.has(keyOf(i.x, i.z)) !== next.has(keyOf(i.x, i.z)))
    .map(i => ({type: i.type, name: equipmentName(i)}));
  return {action, changed, before, after, candidates, transfers: transfers(old, current, catalog),
    previousFailures: [...failed]};
}
export type DrillStep = ReturnType<typeof drillStep>;
