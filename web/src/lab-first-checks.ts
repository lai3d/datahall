import {ping, type Net, type Result, type Sim, type SimState} from './lab-sim.ts';

export type FirstStep = 'neighbors' | 'ping' | 'cut' | 'compare' | 'repeat' | 'restore' | 'done';
export const NEIGHBORS = 'nv show vrf default router bgp neighbor';
export const FIRST_PING = 'ping leaf02';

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
  const ready = session(backupPort)?.up && via(backupPort) && echo.replied;
  const both = ready && !cut && session(primaryPort)?.up && via(primaryPort);
  const single = ready && cut && session(primaryPort)?.up === false && !via(primaryPort) && echo.hops[0]?.node === 'spine02';
  return {link, dst, primaryPort, backupPort, cut, both: !!both, single: !!single};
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
