// Connectivity within one independent back-end plane. Each access link represents
// one NIC. A trunk is a bundle of parallel, bidirectional logical links.
import type {FabricPlane} from './fabric.ts';
import {keyOf} from './grid.ts';

export type FabricFault = {kind: 'switch' | 'access' | 'trunk'; index: number};

// Preserve the planner's slot assignments when an entire switch rack goes offline.
export function unavailableSwitches(plane: FabricPlane, failed: ReadonlySet<string>){
  const unavailable = new Set<number>();
  plane.switches.forEach(({rack}, i) => {
    if (!rack || failed.has(keyOf(rack.x, rack.z))) unavailable.add(i);
  });
  return unavailable;
}

export function connectivity(plane: FabricPlane, unavailable: ReadonlySet<number>, fault?: FabricFault){
  const online = (i: number) => !unavailable.has(i) && !(fault?.kind === 'switch' && fault.index === i);
  const ports = plane.switches.map(() => 0);
  const neighbors = plane.switches.map((): {to: number; edge: number; count: number}[] => []);
  let endpoints = 0, attached = 0, links = 0;
  plane.access.forEach(({leaf, count}, i) => {
    endpoints += count;
    if (!online(leaf)) return;
    const live = count - Number(fault?.kind === 'access' && fault.index === i);
    attached += live;
    ports[leaf] += live;
  });
  plane.trunks.forEach(({from, to, count}, i) => {
    if (!online(from) || !online(to)) return;
    const live = count - Number(fault?.kind === 'trunk' && fault.index === i);
    if (!live) return;
    links += live;
    neighbors[from].push({to, edge: i, count: live});
    neighbors[to].push({to: from, edge: i, count: live});
  });

  // Count NICs per component and find single points of failure in one DFS.
  // Only cuts separating NICs matter. A bundle with spare parallel links
  // cannot be severed by removing one logical link.
  const seen = ports.map(() => 0), low = ports.map(() => 0);
  const critical = {leaf: 0, spine: 0, core: 0, access: endpoints, trunk: 0};
  const total = {leaf: 0, spine: 0, core: 0, access: endpoints, trunk: links};
  let clock = 0, groups = 0, largest = 0;
  function visit(node: number, parentEdge: number): number{
    seen[node] = low[node] = ++clock;
    let size = ports[node], cuts = ports[node] > 0;
    for (const {to, edge, count} of neighbors[node]){
      if (edge === parentEdge) continue;
      if (seen[to]){
        low[node] = Math.min(low[node], seen[to]);
        continue;
      }
      const below = visit(to, edge);
      size += below;
      low[node] = Math.min(low[node], low[to]);
      if (below > 0 && below < endpoints){
        if (low[to] >= seen[node]) cuts = true;
        if (count === 1 && low[to] > seen[node]) critical.trunk++;
      }
    }
    const role = plane.switches[node].role;
    total[role]++;
    if (cuts) critical[role]++;
    return size;
  }
  for (let i = 0; i < ports.length; i++){
    if (seen[i] || !online(i)) continue;
    const size = visit(i, -1);
    if (size > 0) groups++;
    largest = Math.max(largest, size);
  }
  const connected = endpoints > 0 && largest === endpoints;
  // Only certify a complete, healthy baseline. The spare path check says
  // nothing about the throughput of surviving paths.
  const n1 = connected && !fault && !unavailable.size ? {critical, total} : null;
  // Traffic calculations must use the same live link counts and unchanged slot assignments.
  return {endpoints, attached, links, groups, largest, connected, n1, ports, neighbors};
}

export type Connectivity = ReturnType<typeof connectivity>;
