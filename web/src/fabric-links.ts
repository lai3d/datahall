import type {FabricPlane} from './fabric.ts';
import type {FabricFault} from './fabric-drill.ts';
import type {Pos} from './types.ts';

export type SwitchAnchor = Pos & {slot: number};
export interface FabricBundle {
  leaf: SwitchAnchor;
  spine: SwitchAnchor;
  count: number;
  degraded: boolean;
}

// Keep the original trunk index for drills, including planes with a core tier.
// A parallel run is one visible path until its last live cable goes down.
export function fabricBundles(plane: FabricPlane, unavailable: ReadonlySet<number>, focus?: number, fault?: FabricFault){
  const bundles: FabricBundle[] = [];
  const offline = (i: number) => unavailable.has(i) || (fault?.kind === 'switch' && fault.index === i);
  plane.trunks.forEach(({from, to, count}, i) => {
    if (focus !== undefined && focus !== from && focus !== to) return;
    if (offline(from) || offline(to)) return;
    const a = plane.switches[from], b = plane.switches[to];
    if (a.role !== 'leaf' || b.role !== 'spine' || !a.rack || !b.rack) return;
    const degraded = fault?.kind === 'trunk' && fault.index === i;
    const live = count - Number(degraded);
    if (live) bundles.push({leaf: {...a.rack, slot: a.slot}, spine: {...b.rack, slot: b.slot}, count: live, degraded});
  });
  return bundles;
}
