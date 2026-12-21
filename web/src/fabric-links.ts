import type {FabricPlane} from './fabric.ts';
import type {FabricFault} from './fabric-drill.ts';
import {overLineRate, type TrafficProfile} from './fabric-traffic.ts';
import type {Pos} from './types.ts';

export type SwitchAnchor = Pos & {slot: number};
export interface FabricBundle {
  leaf: SwitchAnchor;
  spine: SwitchAnchor;
  count: number;
  degraded: boolean;
  trace?: {reverse: boolean; overloaded: boolean};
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

// A slider step within the same load band should keep its existing geometry.
export function traceLoad(profile: TrafficProfile, percent: number){
  if (profile.kind !== 'routed' || percent <= 0) return null;
  return overLineRate(profile.peak * percent) ? 'over' : 'within';
}

// The drawn path always runs leaf to spine geometrically. Its busiest direction
// may run the other way. Keep the edge index even if a different switch is selected.
export function trafficBundle(plane: FabricPlane, unavailable: ReadonlySet<number>, profile: TrafficProfile, load: ReturnType<typeof traceLoad>): FabricBundle | undefined {
  if (profile.kind !== 'routed' || !load || unavailable.size) return;
  const {edge, from, count} = profile.busiest;
  const trunk = plane.trunks[edge];
  const leaf = plane.switches[trunk.from], spine = plane.switches[trunk.to];
  if (leaf.role !== 'leaf' || spine.role !== 'spine' || !leaf.rack || !spine.rack) return;
  return {
    leaf: {...leaf.rack, slot: leaf.slot}, spine: {...spine.rack, slot: spine.slot},
    count, degraded: count < trunk.count,
    trace: {reverse: from === trunk.to, overloaded: load === 'over'},
  };
}
