import {ping, type Net, type Result, type Sim, type SimState, type Trace} from './lab-sim.ts';

export type FirstStep = 'neighbors' | 'ping' | 'cut' | 'compare' | 'repeat' | 'restore' | 'done';
export const NEIGHBORS = 'nv show vrf default router bgp neighbor';
export const FIRST_PING = 'ping leaf02';
export const FIRST_TRACE = 'traceroute leaf02';

interface Sample {hops: Trace['hops']; peers: string[]}
export interface FirstReading {primaryUp: boolean; backupUp: boolean; replied: boolean}
export interface FirstWalk {
  step: FirstStep;
  before?: Sample; after?: Sample;
  beforeChecks?: FirstReading; afterChecks?: FirstReading;
}

// This lesson follows the two-rack starter. Find the cable by endpoints, never by array order.
export function firstNetwork(sim: Sim, net: Net, state: SimState){
  const {lab} = sim;
  const uplink = (peer: string) => lab.links.findIndex(l =>
    l.kind === 'trunk' && l.a.node === 'leaf01' && l.b.node === peer);
  const link = uplink('spine01'), backup = uplink('spine02');
  const dst = lab.nodes.find(n => n.name === 'leaf02')?.loopback;
  if (link < 0 || backup < 0 || !dst) return;
  const primaryPort = lab.links[link].a.iface, backupPort = lab.links[backup].a.iface;
  const session = (iface: string) => net.sessions.leaf01.find(s => s.iface === iface);
  const route = net.rib.leaf01.find(r => r.proto === 'bgp' && r.prefix === dst + '/32');
  const via = (iface: string) => route?.hops.some(h => h.iface === iface);
  const cut = !!state.links[link]?.down;
  const echo = ping(sim, net, 'leaf01', dst);
  const primaryUp = session(primaryPort)?.up, backupUp = session(backupPort)?.up;
  const backupCut = !!state.links[backup]?.down;
  const ready = backupUp && via(backupPort) && echo.replied;
  const both = ready && !cut && primaryUp && via(primaryPort);
  const single = ready && cut && primaryUp === false && !via(primaryPort) && echo.hops[0]?.node === 'spine02';
  const peers = route?.hops.map(h => session(h.iface)?.peer ?? h.iface) ?? [];
  return {link, backup, dst, peers, primaryPort, backupPort, cut, backupCut, primaryUp, backupUp,
    replied: echo.replied, unreachable: echo.fail === 'noroute', both: !!both, single: !!single};
}

export type FirstNetwork = NonNullable<ReturnType<typeof firstNetwork>>;

// Reconcile manual cable changes and applied configurations as well as the guided controls.
// Reconnecting too early requires repeating the checks with the cable down.
export function syncFirstStep(step: FirstStep, network: FirstNetwork): FirstStep{
  if (network.both){
    if (step === 'restore') return 'done';
    if (step === 'compare' || step === 'repeat') return 'cut';
    return step;
  }
  if (network.single){
    if (step === 'cut') return 'compare';
    if (step === 'compare' || step === 'repeat' || step === 'restore') return step;
  }
  return 'neighbors';
}

export function observeFirstStep(step: FirstStep, network: FirstNetwork, node: string, observation: Result['observation']): FirstStep{
  if (node !== 'leaf01') return step;
  if (observation?.kind === 'neighbors'){
    if (step === 'neighbors' && network.both) return 'ping';
    if (step === 'compare' && network.single) return 'repeat';
  }
  if (observation?.kind === 'reply' && observation.dst === network.dst){
    if (step === 'ping' && network.both) return 'cut';
    if (step === 'repeat' && network.single) return 'restore';
  }
  return step;
}

// Keep the routing choices from the instant of each probe, including after recovery.
export function syncFirstWalk(walk: FirstWalk, network: FirstNetwork): FirstWalk{
  const step = syncFirstStep(walk.step, network);
  // Reset all observations on an invalid attempt, including a trace taken before step one.
  if (step === 'neighbors' && !network.both && (walk.step !== step || walk.before)) return {step};
  if (step === walk.step) return walk;
  if (step === 'cut') return {step, before: walk.before, beforeChecks: walk.beforeChecks};
  return {...walk, step};
}

export function observeFirstWalk(walk: FirstWalk, network: FirstNetwork, node: string, observation: Result['observation']): FirstWalk{
  if (observation?.kind === 'trace' && node === 'leaf01' && observation.dst === network.dst){
    const sample = {hops: observation.hops, peers: network.peers};
    if (network.both && (walk.step === 'neighbors' || walk.step === 'ping' || walk.step === 'cut')) return {...walk, before: sample};
    if (network.single && (walk.step === 'compare' || walk.step === 'repeat' || walk.step === 'restore')) return {...walk, after: sample};
  }
  const step = observeFirstStep(walk.step, network, node, observation);
  if (step === walk.step) return walk;
  // A matching reply completes a pair. Both probes must pass in the same network phase.
  if (step === 'cut' || step === 'restore'){
    const {primaryUp, backupUp, replied} = network;
    if (primaryUp === undefined || backupUp === undefined) return walk;
    const checks = {primaryUp, backupUp, replied};
    return step === 'cut' ? {...walk, step, beforeChecks: checks} : {...walk, step, afterChecks: checks};
  }
  return {...walk, step};
}
