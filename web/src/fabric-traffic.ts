// Steady, unicast offered load on one independent plane. Demand is expressed in
// multiples of one port's directional line rate, before any congestion control.
import type {Connectivity} from './fabric-drill.ts';

export type TrafficPattern = 'remote' | 'all';

export function trafficProfile({connected, endpoints, ports, neighbors}: Connectivity, pattern: TrafficPattern){
  if (!connected) return {kind: 'disconnected'} as const;
  const leaves = ports.flatMap((count, i) => count ? [i] : []);
  if (leaves.length < 2) return {kind: 'local'} as const;

  // Aggregate identical NIC demands by destination leaf. Each source sends one
  // unit per NIC, spread evenly over eligible destinations (never itself).
  const share = ports.map(n => n / (endpoints - (pattern === 'remote' ? n : 1)));
  const paths = neighbors.map((edges, from) => edges.map(edge => ({...edge, from, demand: 0})));
  const distance = new Int32Array(ports.length), load = new Float64Array(ports.length);
  const queue = new Int32Array(ports.length);
  let receiver = {leaf: leaves[0], demand: 0};
  for (const dst of leaves){
    // Find all shortest next hops towards this leaf. Reverse BFS order then
    // carries each flow from its sources to the destination in a single pass.
    distance.fill(-1);
    distance[dst] = 0;
    queue[0] = dst;
    let size = 1;
    for (let i = 0; i < size; i++){
      const node = queue[i];
      for (const {to} of paths[node]){
        if (distance[to] >= 0) continue;
        distance[to] = distance[node] + 1;
        queue[size++] = to;
      }
    }
    load.fill(0);
    for (const src of leaves){
      if (src !== dst) load[src] = share[src] * ports[dst];
    }
    for (let i = size - 1; i > 0; i--){
      const node = queue[i];
      if (!load[node]) continue;
      const next = distance[node] - 1;
      let links = 0;
      for (const path of paths[node]) if (distance[path.to] === next) links += path.count;
      // Split equally per live logical link. Opposite directions have separate capacity.
      for (const path of paths[node]){
        if (distance[path.to] !== next) continue;
        const amount = load[node] * path.count / links;
        path.demand += amount;
        load[path.to] += amount;
      }
    }
    // With unequal leaf populations, excluding local destinations can overload receivers.
    const demand = pattern === 'all' ? 1 : load[dst] / ports[dst];
    if (demand > receiver.demand) receiver = {leaf: dst, demand};
  }

  const directions = paths.flat();
  let busiest = directions[0];
  for (const path of directions){
    if (path.demand / path.count > busiest.demand / busiest.count + 1e-10) busiest = path;
  }
  const peak = busiest.demand / busiest.count;
  const limit = Math.max(1, peak, receiver.demand);
  const safePercent = Math.floor(100 / limit + 1e-8);
  return {kind: 'routed', busiest, peak, receiver, safePercent} as const;
}

export type TrafficProfile = ReturnType<typeof trafficProfile>;
export const overLineRate = (percent: number) => percent > 100 + 1e-8;

// A slider change only rescales the profile. Do not route every pair again.
export function trafficAt(profile: Extract<TrafficProfile, {kind: 'routed'}>, percent: number, gbps: number){
  const offered = percent / 100 * gbps;
  return {
    demand: profile.busiest.demand * offered,
    capacity: profile.busiest.count * gbps,
    trunkPercent: profile.peak * percent,
    receivePercent: profile.receiver.demand * percent,
    overloaded: overLineRate(Math.max(profile.peak, profile.receiver.demand) * percent),
  };
}
