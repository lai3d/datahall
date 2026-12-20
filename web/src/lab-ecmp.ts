import type {Lab} from './lab-export.ts';
import {firstNetwork} from './lab-first-checks.ts';
import {buildSim, compareAsPlan, localAs, projectSwitch, solve, START, type Net, type Sim, type SimState} from './lab-sim.ts';

const switches = ['spine01', 'spine02', 'leaf01', 'leaf02'];

// Only the GB300 starter has this exercise. Check the applied plan on all four
// switches: giving both spines the same wrong AS also restores two next hops.
export function checkEcmp(sim: Sim, net: Net, state: SimState){
  const network = firstNetwork(sim, net, state)!;
  const prefix = network.dst + '/32';
  const paths = net.bgp.leaf01.get(prefix) ?? [];
  const plan = switches.map(node => ({node, ...localAs(sim, node)}));
  const changes = plan.filter(as => !as.matches);
  const reading = {learned: paths.filter(path => path.peer !== null).length, peers: network.peers, replied: network.replied};
  const complete = !changes.length && network.both && paths.filter(path => path.multipath).length === 2;
  return {network, prefix, plan, changes, matching: switches.length - changes.length, total: switches.length, reading, complete};
}

export function previewEcmp(sim: Sim, net: Net, state: SimState, name: string){
  const projection = projectSwitch(sim, net, state, name);
  if (!projection) return;
  const {sessions, next, projected} = projection;
  return {sessions, ecmp: {
    current: checkEcmp(sim, net, state),
    projected: checkEcmp(next, projected, state),
    asMismatches: compareAsPlan(sim, next, switches),
  }};
}

// Reopening a repaired session must still show the original fault as the baseline.
export function ecmpBaseline(lab: Lab){
  const initial = buildSim(lab, 'ecmp');
  return checkEcmp(initial, solve(initial, START), START);
}
