import type {LabEnd, LabLink} from './lab-export.ts';
import {adminUp, asLoop, localAs, ping, type Net, type Result, type Sim, type SimState, type Trace} from './lab-sim.ts';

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

type GuideBlocker =
  | {kind: 'cable' | 'bgp'; link: LabLink}
  | {kind: 'disabled'; end: LabEnd}
  | {kind: 'route'; missing: string[]}
  | {kind: 'ecmp'; prefix: string; paths: EcmpPaths}
  | {kind: 'return'; source: string}
  | {kind: 'source'}
  | {kind: 'origin'; node: string; prefix: string; status: 'address' | 'redistribution'}
  | {kind: 'origin'; node: string; prefix: string; status: 'local'; trace: SpineTrace};

export type EcmpPaths = NonNullable<ReturnType<typeof ecmpPaths>>;

// Read the selected path from BGP and confirm its next hop against the RIB.
// A missing or rejected second path belongs to the other guide diagnostics.
function ecmpPaths(sim: Sim, net: Net, prefix: string, installed: string){
  const paths = net.bgp.leaf01.get(prefix);
  if (paths?.length !== 2) return;
  const best = paths.find(p => p.best), other = paths.find(p => !p.best);
  if (best?.peer !== installed || !best.iface || !other?.peer || !other.iface ||
      other.peer === installed || best.asPath.join() === other.asPath.join()) return;
  const describe = (node: string, iface: string, asPath: number[]) => {
    const {matches, planned} = localAs(sim, node);
    return {node, iface, asPath, routerId: sim.devices[node].routerId ?? '0.0.0.0', plannedAs: matches ? undefined : planned};
  };
  return {best: describe(installed, best.iface, best.asPath), other: describe(other.peer, other.iface, other.asPath)};
}

export type SpineTrace = ReturnType<typeof spineTrace>;

// This check runs only after all four sessions are established. Inspect each
// spine's best path independently, including its own AS toward the receiver.
function spineTrace(sim: Sim, net: Net, origin: string, prefix: string){
  const receiver = origin === 'leaf01' ? 'leaf02' : 'leaf01';
  const leaves = [origin, receiver].map(node => ({node, ...localAs(sim, node)}));
  const receiverAs = sim.devices[receiver].asn!;
  const spines = net.sessions[receiver].filter(s => s.up).map(({peer: node, peerAs}) => {
    const best = net.bgp[node].get(prefix)?.find(path => path.best);
    const path = best && [peerAs!, ...best.asPath];
    const loop = !!best && asLoop(peerAs!, best.asPath, receiverAs);
    return {node, path, loop};
  });
  return {receiver, receiverAs, leaves, spines};
}

// A learned path for the same prefix is not evidence that this leaf originated it.
function originCheck(sim: Sim, net: Net, node: string, address: string): GuideBlocker{
  const prefix = address + '/32';
  const loopback = sim.devices[node].addresses.lo?.includes(prefix);
  const local = net.bgp[node].get(prefix)?.some(path => path.peer === null);
  if (!loopback || !local) return {kind: 'origin', node, prefix, status: loopback ? 'redistribution' : 'address'};
  return {kind: 'origin', node, prefix, status: 'local', trace: spineTrace(sim, net, node, prefix)};
}

// Follow the two intended paths, including the far side of each spine. Diagnose
// each link at its first failing layer so a loose cable is not also a BGP fault.
function guideBlockers(sim: Sim, net: Net, state: SimState, dst: string, peers: string[], echo: ReturnType<typeof ping>){
  const issues: GuideBlocker[] = [];
  const missing: string[] = [];
  sim.lab.links.forEach((link, i) => {
    const {a, b} = link;
    if (link.kind !== 'trunk' || (a.node !== 'leaf01' && a.node !== 'leaf02')) return;
    if (state.links[i]?.down){
      issues.push({kind: 'cable', link});
      return;
    }
    const disabled = [a, b].filter(end => !adminUp(sim.devices[end.node], end.iface));
    if (disabled.length){
      for (const end of disabled) issues.push({kind: 'disabled', end});
      return;
    }
    if (!net.sessions[a.node].some(s => s.iface === a.iface && s.up)){
      issues.push({kind: 'bgp', link});
    } else if (a.node === 'leaf01' && !peers.includes(b.node)){
      missing.push(b.node);
    }
  });
  // Resolve link and session faults first. A single absent next hop is not a
  // missing advertisement when another spine still carries the prefix.
  const sessionsReady = issues.length === 0;
  if (missing.length){
    const prefix = dst + '/32';
    const paths = sessionsReady && peers.length === 1 && ecmpPaths(sim, net, prefix, peers[0]);
    issues.push(paths ? {kind: 'ecmp', prefix, paths} : {kind: 'route', missing});
    if (sessionsReady && !peers.length) issues.push(originCheck(sim, net, 'leaf02', dst));
  }
  if (peers.length === 2 && !echo.replied){
    const source = echo.source && echo.source !== '0.0.0.0' ? echo.source : undefined;
    if (source){
      issues.push({kind: 'return', source});
      if (sessionsReady && !net.rib.leaf02.some(r => r.prefix === source + '/32')){
        issues.push(originCheck(sim, net, 'leaf01', source));
      }
    } else {
      const planned = sim.lab.nodes.find(n => n.name === 'leaf01')?.loopback;
      issues.push(sessionsReady && planned ? originCheck(sim, net, 'leaf01', planned) : {kind: 'source'});
    }
  }
  return issues;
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
  const blockers = both ? [] : guideBlockers(sim, net, state, dst, peers, echo);
  return {link, backup, dst, peers, blockers, primaryPort, backupPort, cut, backupCut, primaryUp, backupUp,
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
