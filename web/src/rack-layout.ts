// Schematic vertical order shared by the hall face textures and the close-up.
// The source of quantities and published heights is always the rack's parts list.
import type {CatalogItem, Part} from './types.ts';

interface Run {part: Part; count: number; units: number; gap: number}

export function rackPlan(parts: Part[]){
  const get = (kind: Part['kind']) => parts.find(p => p.kind === kind);
  const compute = get('compute'), switches = get('nvswitch') ?? get('scaleup'), power = get('power');
  const runs: Run[] = [];
  const add = (part: Part, count = part.n, units = part.u ?? 1, gap = 0) => {
    if (count > 0) runs.push({part, count, units, gap});
  };
  if (compute && switches){
    const tor = get('tor');
    if (tor) add(tor);
    const top = Math.ceil(compute.n / 2) + (switches.kind === 'nvswitch' ? 1 : 0);
    const powerTop = Math.ceil((power?.n ?? 0) / 2);
    if (power) add(power, powerTop);
    add(compute, top);
    add(switches);
    add(compute, compute.n - top);
    if (power) add(power, power.n - powerTop);
  } else {
    for (const p of parts){
      const u = p.u ?? 8;
      const cableSpace = p.kind === 'ibswitch' || p.kind === 'ethswitch' ? u * .8 : 0;
      add(p, p.n, u, cableSpace);
    }
  }
  const used = runs.reduce((s, r) => s + (r.units + r.gap) * r.count, 0);
  const total = Math.max(44, used);
  return {runs, total};
}

export interface RackUnit {
  part: Part;
  number: number; // one-based within its own kind, from top to bottom
  center: number; // metres above the floor
  height: number;
}

export function rackUnits(rack: CatalogItem): RackUnit[]{
  const {runs, total} = rackPlan(rack.parts ?? []);
  const result: RackUnit[] = [];
  const counts = new Map<Part['kind'], number>();
  const unit = rack.h * .94 / total;
  let top = rack.h * .965;
  for (const {part, count, units, gap} of runs){
    const height = unit * units;
    for (let i = 0; i < count; i++){
      const number = (counts.get(part.kind) ?? 0) + 1;
      counts.set(part.kind, number);
      result.push({part, number, center: top - height / 2, height});
      top -= height + unit * gap;
    }
  }
  return result;
}
