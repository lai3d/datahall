import type {Lab} from './lab-export.ts';
import {firstNetwork} from './lab-first-checks.ts';
import {buildSim, localAs, solve, START, type Net, type Sim, type SimState} from './lab-sim.ts';

// Only the GB300 starter has this exercise. Check the applied plan on all four
// switches: giving both spines the same wrong AS also restores two next hops.
export function checkEcmp(sim: Sim, net: Net, state: SimState){
  const network = firstNetwork(sim, net, state)!;
  const prefix = network.dst + '/32';
  const paths = net.bgp.leaf01.get(prefix) ?? [];
  const changes = ['spine01', 'spine02', 'leaf01', 'leaf02']
    .map(node => ({node, ...localAs(sim, node)})).filter(as => !as.matches);
  const reading = {learned: paths.filter(path => path.peer !== null).length, peers: network.peers, replied: network.replied};
  const complete = !changes.length && network.both && paths.filter(path => path.multipath).length === 2;
  return {network, prefix, changes, reading, complete};
}

// Reopening a repaired session must still show the original fault as the baseline.
export function ecmpBaseline(lab: Lab){
  const initial = buildSim(lab, 'ecmp');
  return checkEcmp(initial, solve(initial, START), START).reading;
}
