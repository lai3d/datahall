// In-browser practice lab: a small model of the lab `buildLab` describes, with a subset of NVUE and
// Linux commands. Pure functions, no DOM dependency.
// It is a teaching approximation and not Cumulus Linux: the state of every interface, BGP session and route is
// derived from each switch's configuration (the `nv set` commands of lab-export.ts) and from which links are
// connected, with the rules a real fabric follows (eBGP best path by AS path length, loop rejection on the own AS,
// multipath over identical AS paths, longest-prefix forwarding). Output follows the column layout of the Cumulus
// Linux 5.16 documentation, and Cumulus VX 5.12.1 where the documentation has no example (compared on 2026-12-19, see
// docs/spectrum-x-review-2026-12-19.md); values such as counters and nexthop group ids are made up.
import {applyEvpn, BRIDGE, defaultSvi, editEvpn, evpnCommands, evpnImplied, evpnYaml, inTenant, isTenantBgp, L3_BRIDGE, L3_SVI, L3_VLAN, L3_VXLAN, OVERLAY_METRIC, OVERLAY_ROUTE, overlayNetplan, overlayPath, overlayPlan,
  evpnPrefixes, showEvpnRoutes, showMacTable, showVlanVniMap, showVni, showVniList, showVrfs, sviUp, tenant, tenantNames, vniIds, vrfBgpRows, vrfEvpnRows, VXLAN, type EvpnConf, type Overlay} from './lab-evpn.ts';
import {challengeMode, configDiff, editCommands, editOptions, editRoce, initialCommands, REDISTRIBUTE, repairLink, ROCE_ROUNDS, type Challenge, type LabMode, type LabSetup} from './lab-config.ts';
import {LAB_DIR, stateSyntax, type Lab, type LabLink, type LabRole} from './lab-export.ts';

// ---- addresses ----
const ipn = (s: string): number => s.split('.').reduce((a, b) => ((a << 8) | +b) >>> 0, 0);
const nip = (n: number): string => [24, 16, 8, 0].map(s => (n >>> s) & 255).join('.');
const isIp = (s: string): boolean => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split('.').every(p => +p < 256);
export const bare = (c: string): string => c.split('/')[0]!;
export function cidr(s: string): {net: number; len: number; mask: number}{
  const [a, l] = s.split('/'), len = l === undefined ? 32 : +l, mask = len ? (~0 << (32 - len)) >>> 0 : 0;
  return {net: (ipn(a!) & mask) >>> 0, len, mask};
}
export const netOf = (s: string): string => { const c = cidr(s); return `${nip(c.net)}/${c.len}`; };
const hex = (n: number) => n.toString(16).padStart(2, '0');

// ---- devices ----
export interface SimPort {name: string; peer: {node: string; iface: string}; link: number; mac: string; lla: string}
export interface SimDevice {
  name: string; role: LabRole; index: number;
  ports: SimPort[];                         // cabled ports in port order
  addresses: Record<string, string[]>;      // interface → addresses with prefix length
  configured: Set<string>;                  // switch ports the configuration brings up; host ports are always up
  asn?: number; routerId?: string; changedAt?: number;
  routedAt?: number;                        // the last applied change to what routing is built from; RoCE or EVPN settings leave it alone
  roce?: 'lossless' | 'lossy';              // RoCE mode, when enabled. Configuration only: no traffic is modeled
  adaptive?: boolean; adaptivePorts?: Set<string>;   // adaptive routing, globally and per port
  evpn?: EvpnConf;                           // the overlay settings of lab-evpn.ts
  sessionAt?: Record<string, number>;       // per port, the last applied change that restarts its BGP session
  neighbors: Record<string, 'external' | number>;   // BGP unnumbered neighbors by interface
  redistributeConnected: boolean;
  statics: {to: string; via: string; iface: string; metric: number}[];   // hosts
  commands: string[];                       // the applied nv set commands
  mgmt: string;                             // eth0 address
}
export interface Sim {lab: Lab; mode: LabMode; overlay?: Overlay; variant?: number; challenge?: Challenge; devices: Record<string, SimDevice>; names: string[]; version: string; pending: Record<string, string[]>}
// Which links are disconnected and when each last changed (seconds on the lab clock); boot is 0
export interface SimState {links: Record<number, {down: boolean; at: number}>}
export const START: SimState = {links: {}};

// The forms lab-export.ts writes. Anything else is ignored, so a new command there needs a case here
function apply(d: SimDevice, line: string): void{
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'nv' || t[1] !== 'set') return;
  const p = t.slice(2).join(' ');
  let m: RegExpExecArray | null;
  if ((m = /^interface (?!vlan\d)(\S+) ip address (\S+)$/.exec(p))){ (d.addresses[m[1]!] ??= []).push(m[2]!); if (m[1] !== 'lo') d.configured.add(m[1]!); }
  else if ((m = /^interface (\S+)$/.exec(p))) d.configured.add(m[1]!);
  else if ((m = /^router bgp autonomous-system (\d+)$/.exec(p))) d.asn = +m[1]!;
  else if ((m = /^router bgp router-id (\S+)$/.exec(p))) d.routerId = m[1]!;
  else if ((m = /^vrf default router bgp neighbor (\S+) remote-as (\S+)$/.exec(p))) d.neighbors[m[1]!] = m[2] === 'external' ? 'external' : +m[2]!;
  else if (p === REDISTRIBUTE) d.redistributeConnected = true;
  else if ((m = /^qos roce mode (lossless|lossy)$/.exec(p))) d.roce = m[1] as 'lossless' | 'lossy';
  else if ((m = /^router adaptive-routing (?:state (enabled|disabled)|enable (on|off))$/.exec(p))) d.adaptive = m[1] === 'enabled' || m[2] === 'on';
  else if ((m = /^interface (\S+) router adaptive-routing (?:state (enabled|disabled)|enable (on|off))$/.exec(p))){
    d.configured.add(m[1]!);
    if (m[2] === 'enabled' || m[3] === 'on') (d.adaptivePorts ??= new Set()).add(m[1]!);
  }
  else if (applyEvpn(d, p)){ /* stored on d.evpn */ }
  else if (!/^system hostname \S+$/.test(p)) return;
  d.commands.push(line.trim());
}

// Rebuild derived fields from a complete candidate so removed addresses, neighbors and routes cannot linger.
function configuredDevice(d: SimDevice, commands: string[], changedAt: number): SimDevice{
  const device: SimDevice = {...d, addresses: {}, configured: new Set(), neighbors: {}, redistributeConnected: false,
    asn: undefined, routerId: undefined, roce: undefined, adaptive: false, adaptivePorts: new Set(), evpn: undefined, commands: [], changedAt};
  for (const line of commands) apply(device, line);
  // Only what a session is built from restarts it: the local AS and router id, the neighbor and its port. An address or
  // redistribution change leaves the uptime alone
  const whole = device.asn !== d.asn || device.routerId !== d.routerId;
  // An SVI in a tenant VRF is no part of the default VRF's routing
  const routing = (x: SimDevice) => JSON.stringify([Object.entries(x.addresses).filter(([i]) => !inTenant(x, i)), x.neighbors, x.asn, x.routerId, x.redistributeConnected, [...x.configured].sort()]);
  device.routedAt = routing(device) === routing(d) ? d.routedAt : changedAt;
  device.sessionAt = Object.fromEntries(Object.keys(device.neighbors).map(iface => [iface,
    whole || device.neighbors[iface] !== d.neighbors[iface] || device.configured.has(iface) !== d.configured.has(iface)
      ? changedAt : d.sessionAt?.[iface] ?? 0]));
  return device;
}

// `variant` picks the case of an exercise that has several (EVPN)
export function buildSim(lab: Lab, setup: LabSetup = 'ready', variant = 0): Sim{
  const challenge = typeof setup === 'string' ? undefined : setup;
  const mode = typeof setup === 'string' ? setup : setup.fault;
  const target = challenge?.target ?? repairLink(lab);
  const devices: Record<string, SimDevice> = {};
  lab.nodes.forEach((n, index) => {
    devices[n.name] = {name: n.name, role: n.role, index, ports: [], addresses: {}, configured: new Set(), neighbors: {},
      redistributeConnected: false, statics: [], commands: [], mgmt: `192.168.200.${index + 11}/24`};
  });
  lab.links.forEach((l, link) => {
    for (const [me, other] of [[l.a, l.b], [l.b, l.a]] as const){
      const d = devices[me.node]!, n = +/\d+$/.exec(me.iface)![0];
      const mac = `48:b0:2d:${hex(d.index & 255)}:${hex(n >> 8)}:${hex(n & 255)}`;
      d.ports.push({name: me.iface, peer: {node: other.node, iface: other.iface}, link, mac,
        lla: `fe80::4ab0:2dff:fe${hex(d.index & 255)}:${((n >> 8) << 8 | (n & 255)).toString(16)}`});
      if (d.role === 'host' && me.ip){
        d.addresses[me.iface] = [me.ip];
        const metric = 100 + d.ports.length;
        for (const to of ['10.1.0.0/16', '10.255.0.0/16']) d.statics.push({to, via: bare(other.ip!), iface: me.iface, metric});
      }
    }
  });
  for (const d of Object.values(devices)){
    d.ports.sort((a, b) => +/\d+$/.exec(a.name)![0] - +/\d+$/.exec(b.name)![0]);
    if (d.role !== 'host') devices[d.name] = configuredDevice(d, initialCommands(lab, d.name, mode, target, variant), 0);
  }
  // The EVPN exercises move one NIC per host out of its /31 and into an overlay subnet; routed, it reaches the others
  // through its gateway
  const overlay = mode === 'evpn' || mode === 'evpn-l3' ? overlayPlan(lab, mode === 'evpn-l3') : undefined;
  for (const m of overlay?.members ?? []){
    const h = devices[m.host]!;
    h.addresses[m.hostIface] = [m.ip];
    h.statics = h.statics.filter(s => s.iface !== m.hostIface);
    if (m.gateway) h.statics.push({to: OVERLAY_ROUTE, via: m.gateway, iface: m.hostIface, metric: OVERLAY_METRIC});
  }
  return {lab, mode: challenge ? challengeMode(challenge) : mode, overlay, variant: mode === 'evpn' || mode === 'evpn-l3' || mode === 'roce' ? variant : undefined, challenge, devices, pending: {}, names: lab.nodes.map(n => n.name), version: /\d+\.\d+(\.\d+)?/.exec(lab.options.image)?.[0] ?? '5.16.1'};
}

// ---- derived network state ----
export interface Session {iface: string; peer: string; peerAs: number | null; peerId: string | null; up: boolean; since: number; reason: string; sent: number; received: number}
export interface BgpPath {iface: string | null; peer: string | null; asPath: number[]; best: boolean; multipath: boolean}
export interface Route {prefix: string; proto: 'connected' | 'bgp' | 'static' | 'kernel'; distance: number; metric: number; since: number; nhg: number;
  hops: {iface: string; via?: string}[]}
export interface Net {
  linkUp: boolean[];
  portUp: Record<string, Record<string, boolean>>;
  since: Record<string, Record<string, number>>;       // last change per port
  sessions: Record<string, Session[]>;
  bgp: Record<string, Map<string, BgpPath[]>>;
  rib: Record<string, Route[]>;
  owner: Map<string, {node: string; iface: string}>;    // address → where it lives
}

// A candidate AS path starts with the sender's AS, followed by its selected path.
// Use the same loop check for learning, prefix counts and per-prefix diagnostics.
export function asLoop(sender: number, path: readonly number[], receiver: number){
  return sender === receiver || path.includes(receiver);
}

export const adminUp = (d: SimDevice, iface: string) => d.role === 'host' || d.configured.has(iface);
const byPrefix = (a: string, b: string) => { const x = cidr(a), y = cidr(b); return x.net - y.net || x.len - y.len; };

export const NO_LOCAL_AS = 'No local AS', IBGP = 'Same AS (iBGP not modeled)';
export function solve(sim: Pick<Sim, 'devices' | 'lab'>, state: SimState): Net{
  const devs = Object.values(sim.devices), switches = devs.filter(d => d.role !== 'host');
  const linkUp = sim.lab.links.map((l, i) => !state.links[i]?.down && adminUp(sim.devices[l.a.node]!, l.a.iface) && adminUp(sim.devices[l.b.node]!, l.b.iface));
  const portUp: Net['portUp'] = {}, since: Net['since'] = {}, owner: Net['owner'] = new Map();
  for (const d of devs){
    portUp[d.name] = {}; since[d.name] = {};
    for (const p of d.ports){ portUp[d.name]![p.name] = linkUp[p.link]!; since[d.name]![p.name] = state.links[p.link]?.at ?? 0; }
    for (const [iface, list] of Object.entries(d.addresses)) for (const a of list) owner.set(bare(a), {node: d.name, iface});
  }
  // Prefixes a switch originates: its connected networks, when it redistributes them
  const connected = (d: SimDevice): {prefix: string; iface: string}[] => Object.entries(d.addresses)
    .filter(([iface]) => iface === 'lo' || portUp[d.name]![iface] || defaultSvi(d, iface, portUp[d.name]!))
    .flatMap(([iface, list]) => list.map(a => ({prefix: netOf(a), iface})));

  const sessions: Net['sessions'] = {};
  for (const d of switches){
    sessions[d.name] = d.ports.filter(p => p.name in d.neighbors).map(p => {
      const peer = sim.devices[p.peer.node]!, mine = d.neighbors[p.name]!, theirs = peer.neighbors[p.peer.iface];
      const accepts = (want: 'external' | number | undefined, local?: number, remote?: number) =>
        want !== undefined && local !== undefined && remote !== undefined && (want === 'external' ? local !== remote : want === remote);
      // Both ends naming their own AS would be an iBGP session, which the path calculation does not cover: keep it down and say so
      const reason = !portUp[d.name]![p.name] ? 'Interface down'
        : d.asn === undefined ? NO_LOCAL_AS
          : theirs === undefined || peer.asn === undefined ? 'Waiting for peer'
            : d.asn === peer.asn && mine === peer.asn && theirs === d.asn ? IBGP
              : !accepts(mine, d.asn, peer.asn) || !accepts(theirs, peer.asn, d.asn) ? 'Bad peer AS' : '';
      return {iface: p.name, peer: peer.name, peerAs: peer.asn ?? null, peerId: peer.routerId ?? null, up: !reason,
        since: Math.max(since[d.name]![p.name]!, d.sessionAt?.[p.name] ?? 0, peer.sessionAt?.[p.peer.iface] ?? 0), reason, sent: 0, received: 0};
    });
  }

  // Path vector, in synchronous rounds until nothing changes. A switch advertises its best path for every prefix
  // to each neighbor whose AS is not already in the path, and prefers the shortest AS path, then the lowest router id
  type Best = Map<string, number[]>;
  let best: Record<string, Best> = {};
  const local: Record<string, Best> = {};
  for (const d of switches) best[d.name] = local[d.name] = new Map(d.redistributeConnected && d.asn !== undefined ? connected(d).map(c => [c.prefix, []]) : []);
  const learned = (d: SimDevice, table: Record<string, Best>) => {
    const cands = new Map<string, {iface: string; peer: SimDevice; path: number[]}[]>();
    for (const s of sessions[d.name]!){
      if (!s.up) continue;
      const peer = sim.devices[s.peer]!;
      for (const [prefix, path] of table[peer.name]!){
        if (asLoop(peer.asn!, path, d.asn!)) continue;
        const list = cands.get(prefix) ?? []; list.push({iface: s.iface, peer, path: [peer.asn!, ...path]}); cands.set(prefix, list);
      }
    }
    for (const list of cands.values()) list.sort((a, b) => a.path.length - b.path.length || ipn(a.peer.routerId ?? '0.0.0.0') - ipn(b.peer.routerId ?? '0.0.0.0'));
    return cands;
  };
  for (let round = 0, changed = true; changed && round < 64; round++){
    changed = false;
    const next: Record<string, Best> = {};
    for (const d of switches){
      const table: Best = new Map(local[d.name]);
      for (const [prefix, list] of learned(d, best)) if (!table.has(prefix)) table.set(prefix, list[0]!.path);
      const before = best[d.name]!;
      if (table.size !== before.size || [...table].some(([p, path]) => before.get(p)?.join() !== path.join())) changed = true;
      next[d.name] = table;
    }
    best = next;
  }

  const changedAt = Math.max(0, ...switches.map(d => d.routedAt ?? 0), ...Object.values(state.links).map(l => l.at));
  const bgp: Net['bgp'] = {}, rib: Net['rib'] = {};
  for (const d of devs){
    let nhg = 20;
    const routes: Route[] = connected(d).map(c => ({prefix: c.prefix, proto: 'connected', distance: 0, metric: 0, since: c.iface === 'lo' ? 0 : since[d.name]![c.iface]!, nhg: nhg++, hops: [{iface: c.iface}]}));
    if (d.role === 'host'){
      for (const s of d.statics) if (portUp[d.name]![s.iface]) routes.push({prefix: s.to, proto: 'static', distance: 1, metric: s.metric, since: since[d.name]![s.iface]!, nhg: nhg++, hops: [{iface: s.iface, via: s.via}]});
    } else {
      const table = new Map<string, BgpPath[]>(), cands = learned(d, best);
      for (const prefix of local[d.name]!.keys()) table.set(prefix, [{iface: null, peer: null, asPath: [], best: true, multipath: false}]);
      for (const [prefix, list] of cands){
        const mine = table.get(prefix) ?? [], top = list[0]!.path.join();
        const same = list.filter(c => c.path.join() === top).length;
        list.forEach((c, i) => mine.push({iface: c.iface, peer: c.peer.name, asPath: c.path, best: !mine.length && i === 0, multipath: !local[d.name]!.has(prefix) && same > 1 && c.path.join() === top}));
        table.set(prefix, mine);
        const via = list.filter(c => c.path.join() === top);
        if (!local[d.name]!.has(prefix)) routes.push({prefix, proto: 'bgp', distance: 20, metric: 0, since: changedAt, nhg: nhg++,
          hops: via.map(c => ({iface: c.iface, via: c.peer.ports.find(p => p.peer.node === d.name && p.peer.iface === c.iface)!.lla}))});
      }
      bgp[d.name] = new Map([...table].sort((a, b) => byPrefix(a[0], b[0])));
      for (const s of sessions[d.name]!){
        if (!s.up) continue;
        const peer = sim.devices[s.peer]!;
        s.sent = [...best[d.name]!.values()].filter(path => !asLoop(d.asn!, path, peer.asn!)).length;
        s.received = [...best[peer.name]!.values()].filter(path => !asLoop(peer.asn!, path, d.asn!)).length;
      }
    }
    rib[d.name] = routes.sort((a, b) => byPrefix(a.prefix, b.prefix) || a.metric - b.metric);
  }
  return {linkUp, portUp, since, sessions, bgp, rib, owner};
}

// Project just this switch using the same configuration and link rules as apply.
// Compare converged states, ignoring transient session restarts.
export function projectSwitch(sim: Sim, net: Net, state: SimState, name: string){
  if (!Object.hasOwn(sim.pending, name)) return;
  const device = sim.devices[name];
  const candidate = configuredDevice(device, sim.pending[name], 0);
  const next = {...sim, devices: {...sim.devices, [name]: candidate}};
  const projected = solve(next, state);
  const established = (n: Net) => new Set(n.sessions[name].filter(s => s.up).map(s => s.iface));
  const before = established(net), after = established(projected);
  // Walk local ports once so adding or deleting a neighbor counts, without double-counting its peer.
  const sessions = device.ports.filter(p => before.has(p.name) !== after.has(p.name)).map(p => ({
    iface: p.name, peer: p.peer.node, peerIface: p.peer.iface, up: after.has(p.name),
  }));
  return {sessions, next, projected};
}

export function compareAsPlan(sim: Sim, next: Sim, nodes: string[]){
  return nodes.map(node => ({
    node, current: localAs(sim, node), projected: localAs(next, node),
  })).filter(row => !row.current.matches || !row.projected.matches);
}

export function previewSwitch(sim: Sim, net: Net, state: SimState, name: string, target?: LabLink){
  const projection = projectSwitch(sim, net, state, name);
  if (!projection) return {sessions: [], connectivity: undefined};
  const {sessions, next, projected} = projection;
  const connectivity = target && {
    current: checkConnectivity(sim, net, target),
    projected: checkConnectivity(next, projected, target),
    asMismatches: compareAsPlan(sim, next, [target.a.node, target.b.node]),
  };
  return {sessions, connectivity};
}

// ---- forwarding ----
function lookup(net: Net, node: string, dst: string, iface?: string): Route | undefined{
  const ip = ipn(dst);
  let hit: Route | undefined, len = -1;
  for (const r of net.rib[node]!){
    const c = cidr(r.prefix);
    if (((ip & c.mask) >>> 0) !== c.net || (iface && r.hops[0]!.iface !== iface)) continue;
    if (c.len > len || (c.len === len && r.metric < hit!.metric)){ hit = r; len = c.len; }
  }
  return hit;
}
export interface Trace {ok: boolean; hops: {node: string; ip: string}[]; source: string | null; fail?: 'noroute' | 'unreachable' | 'nohost'}
// Hop by hop from `from` to the device that owns `dst`, taking the first nexthop of each route. `iface` pins the first hop
export function trace(sim: Sim, net: Net, from: string, dst: string, iface?: string): Trace{
  const faces = (d: SimDevice, port: string) => bare(d.addresses[port]?.[0] ?? d.addresses.lo?.[0] ?? '0.0.0.0');
  const hops: Trace['hops'] = [];
  let cur = from, source: string | null = null;
  for (let ttl = 0; ttl < 30; ttl++){
    const here = net.owner.get(dst);
    if (here?.node === cur && (here.iface === 'lo' || net.portUp[cur]![here.iface] || defaultSvi(sim.devices[cur]!, here.iface, net.portUp[cur]!))) return {ok: true, hops, source: source ?? dst};
    const route = lookup(net, cur, dst, ttl === 0 ? iface : undefined);
    if (!route) return {ok: false, hops, source, fail: ttl === 0 ? 'noroute' : 'unreachable'};
    const out = route.hops[0]!.iface, port = sim.devices[cur]!.ports.find(p => p.name === out);
    if (ttl === 0) source = faces(sim.devices[cur]!, out);
    // An overlay NIC reaches its subnet through the leaves' bridge and tunnel, and the others through its gateway, not hop by hop
    if (sim.overlay?.members.some(m => m.host === cur && m.hostIface === out)){
      const p = overlayPath(sim, net, cur, out, dst, route.proto === 'static' ? route.hops[0]!.via : undefined);
      return {ok: p.ok, hops: [...hops, ...p.hops], source, ...(p.fail ? {fail: p.fail} : {})};
    }
    if (!port) return {ok: false, hops, source, fail: 'unreachable'};   // a connected network whose address nobody holds
    cur = port.peer.node;
    hops.push({node: cur, ip: net.owner.get(dst)?.node === cur ? dst : faces(sim.devices[cur]!, port.peer.iface)});
  }
  return {ok: false, hops, source, fail: 'unreachable'};
}
// A ping succeeds when the request arrives and the reply finds its way back. A host answers from the interface that
// holds the address, which is what its per-interface routing tables do
export function ping(sim: Sim, net: Net, from: string, dst: string, iface?: string): Trace & {replied: boolean}{
  const out = trace(sim, net, from, dst, iface);
  if (!out.ok || !out.source) return {...out, replied: false};
  const target = net.owner.get(dst)!;
  // An SVI answers in its own VRF, which the gateway path just crossed the other way
  if (sim.devices[target.node]!.role !== 'host' && /^vlan\d+$/.test(target.iface)) return {...out, replied: true};
  const back = trace(sim, net, target.node, out.source, sim.devices[target.node]!.role === 'host' ? target.iface : undefined);
  return {...out, replied: back.ok};
}

// Count planned uplinks even if the learner removed a neighbor from the running configuration.
function spineSessions(sim: Sim, net: Net, spine: SimDevice){
  const planned = spine.ports.filter(port => sim.lab.links[port.link].kind === 'trunk');
  const established = new Set(net.sessions[spine.name].filter(s => s.up).map(s => s.iface));
  const down = planned.filter(port => !established.has(port.name));
  return {up: planned.length - down.length, total: planned.length, down};
}

function checkConnectivity(sim: Sim, net: Net, target: LabLink){
  const leaf = sim.devices[target.a.node], spine = sim.devices[target.b.node];
  const plannedLeaf = sim.lab.nodes[leaf.index], plannedSpine = sim.lab.nodes[spine.index];
  const prefix = plannedLeaf.loopback + '/32', spinePrefix = plannedSpine.loopback + '/32';
  const learned = (node: string, dst: string) => net.rib[node].some(r => r.prefix === dst && r.proto === 'bgp');
  const returnRoute = learned(spine.name, prefix), forwardRoute = learned(leaf.name, spinePrefix);
  const replied = ping(sim, net, leaf.name, plannedSpine.loopback!).replied;
  const sessions = sim.mode === 'missing-local-as' || sim.mode === 'peer-challenge' ? spineSessions(sim, net, spine) : undefined;
  return {prefix, spinePrefix, returnRoute, forwardRoute, replied, spineSessions: sessions};
}

export function localAs(sim: Sim, node: string){
  const {index, asn} = sim.devices[node];
  const planned = sim.lab.nodes[index].asn!;
  return {value: asn, planned, matches: asn === planned};
}

// Check the intended uplink and both directions of the path. Changing the spine's local AS to
// agree with a mistyped neighbor can make ping work while leaving the fabric off plan.
export function checkRepair(sim: Sim, net: Net, target: LabLink){
  const leaf = localAs(sim, target.a.node), spine = localAs(sim, target.b.node);
  const session = net.sessions[target.a.node].find(s => s.iface === target.a.iface);
  const path = checkConnectivity(sim, net, target);
  const asMatch = leaf.matches && spine.matches;
  const complete = !!session?.up && path.returnRoute && path.forwardRoute && path.replied && asMatch && !path.spineSessions?.down.length;
  return {session, ...path, asMatch, complete, leafAs: leaf.planned, spineAs: spine.planned};
}

// ---- output ----
export function table(head: string[], rows: string[][]): string[]{
  const w = head.map((h, i) => Math.max(h.length, ...rows.map(r => (r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => (c ?? '').padEnd(w[i]!)).join('  ').trimEnd();
  return [line(head), w.map(n => '-'.repeat(n)).join('  '), ...rows.map(line)];
}
// The two-column `operational  applied` layout of single-object `nv show` output; indentation marks nesting
const tree = (rows: [string, string?, string?][]): string[] => table(['', 'operational', 'applied'], rows.map(r => [r[0], r[1] ?? '', r[2] ?? '']));
const clock = (s: number): string => { const n = Math.max(0, Math.floor(s)); return `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };

export type NoteKey = 'challengeReference' | 'unsupported' | 'invalidEdit' | 'staged' | 'unchanged' | 'applied' | 'noPending' | 'noInterface' | 'noNeighbor' | 'noRoute' | 'incomplete' | 'ambiguous' | 'noFile' | 'noHost' | 'noRoce' | 'noVni' | 'noVrf' | 'help';
export interface Result {
  out: string[]; next?: Sim; note?: {key: NoteKey; arg: string}; clear?: boolean;
  // Successful inspections can advance the starter walkthrough without parsing terminal text.
  observation?: {kind: 'neighbors'} | {kind: 'reply'; dst: string} | {kind: 'trace'; dst: string; hops: Trace['hops']};
}
interface Ctx {sim: Sim; net: Net; d: SimDevice; now: number}
const note = (key: NoteKey, arg = ''): Result => ({out: [], note: {key, arg}});
const text = (out: string[]): Result => ({out});

// Absolute times (`oper-status-last-change`, `date-time`) count from a fixed boot time: the lab has no wall clock
const BOOT = Date.UTC(2026, 0, 5, 9, 0, 0);
const iso = (s: number) => new Date(BOOT + Math.floor(Math.max(0, s) * 1000)).toISOString();
const stamp = (s: number) => { const t = iso(s); return `${t.slice(0, 10).replaceAll('-', '/')} ${t.slice(11, 23)}`; };
const natural = (a: string, b: string) => a.localeCompare(b, 'en', {numeric: true});
function size(n: number): string{
  return n < 1024 ? `${n} Bytes` : n < 1048576 ? `${(n / 1024).toFixed(2)} KB` : `${(n / 1048576).toFixed(2)} MB`;
}
// The IPv6 link-local address the kernel derives from a MAC (modified EUI-64)
export function eui64(mac: string): string{
  const b = mac.split(':').map(h => parseInt(h, 16));
  const w = [(b[0]! ^ 2) << 8 | b[1]!, b[2]! << 8 | 0xff, 0xfe << 8 | b[3]!, b[4]! << 8 | b[5]!];
  return `fe80::${w.map(x => x.toString(16)).join(':')}/64`;
}
const eth0Mac = (d: SimDevice) => `44:38:39:22:01:${hex(d.index & 255)}`;
// The devices the EVPN settings create, in the order the kernel lists them: the VXLAN device and the bridge, for a layer-3
// VNI a second pair and its SVI, each tenant VRF, then the SVIs. SVIs and the layer-3 bridge share the bridge's MAC
interface Face {name: string; mac: string; type: 'bridge' | 'vxlan' | 'svi' | 'vrf'; parent?: string}
function overlayFaces(d: SimDevice): Face[]{
  const e = d.evpn, vnis = Object.keys(e?.vni ?? {}).length, i = hex(d.index & 255);
  if (!e) return [];
  const svis = Object.keys(e.svi).map(Number).sort((a, b) => a - b), br = `44:38:39:22:02:${i}`;
  const bridged = vnis || Object.keys(e.access).length || svis.length, l3 = Object.keys(e.l3vni).length > 0;
  return [
    ...(vnis && e.source ? [{name: VXLAN, mac: `a2:8a:8f:dc:${i}:00`, type: 'vxlan' as const}] : []),
    ...(bridged ? [{name: BRIDGE, mac: br, type: 'bridge' as const}] : []),
    ...(l3 ? [{name: L3_VXLAN, mac: `a2:8a:8f:dc:${i}:99`, type: 'vxlan' as const}, {name: L3_BRIDGE, mac: br, type: 'bridge' as const},
      {name: L3_SVI, mac: br, type: 'svi' as const, parent: L3_BRIDGE}] : []),
    ...tenantNames(d).map((name, k) => ({name, mac: `7e:6c:2a:6b:${i}:${hex(k)}`, type: 'vrf' as const})),
    ...svis.map(v => ({name: `vlan${v}`, mac: br, type: 'svi' as const, parent: BRIDGE})),
  ];
}
export const overlayMacs = (d: SimDevice) => Object.fromEntries(overlayFaces(d).map(f => [f.name, f.mac]));
const ifaceNames = (d: SimDevice) => ['eth0', 'lo', ...(d.role === 'host' ? [] : ['mgmt']), ...d.ports.map(p => p.name), ...overlayFaces(d).map(f => f.name)];
const VRF_LO = ['127.0.0.1/8', '127.0.1.1/8', '::1/128'];
// IPv4 in the order the kernel lists it, then IPv6. A port gets its link-local address once its link is up, unless it is a bridge member
function addressesOf({net, d}: {net: Net; d: SimDevice}, iface: string): string[]{
  const port = d.ports.find(p => p.name === iface);
  if (port) return [...(d.addresses[iface] ?? []), ...(net.portUp[d.name]![iface] && d.evpn?.access[iface] === undefined ? [`${port.lla}/64`] : [])];
  if (iface === 'lo') return ['127.0.0.1/8', ...(d.addresses.lo ?? []), '::1/128'];
  if (iface === 'mgmt') return ['127.0.0.1/8', '::1/128'];
  if (iface === 'eth0') return [d.mgmt, eui64(eth0Mac(d))];
  const face = overlayFaces(d).find(f => f.name === iface);
  return !face ? [] : face.type === 'vrf' ? VRF_LO : [...(d.addresses[iface] ?? []), eui64(face.mac)];
}

function showInterfaces(c: Ctx): Result{
  const {net, d} = c;
  const row = (name: string): string[] => {
    const port = d.ports.find(p => p.name === name);
    if (port){
      const up = net.portUp[d.name]![name]!, admin = adminUp(d, name);
      return [name, admin ? 'up' : 'down', up ? 'up' : 'down', up ? '1G' : '', admin ? '9216' : '1500', 'swp', up ? port.peer.node : '', up ? port.peer.iface : ''];
    }
    if (name === 'eth0') return [name, 'up', 'up', '1G', '1500', 'eth', 'oob-mgmt-switch', `swp${d.index + 1}`];
    if (name === 'lo') return [name, 'up', 'unknown', '', '65536', 'loopback', '', ''];
    if (name === 'mgmt') return [name, 'up', 'up', '', '65575', 'vrf', '', ''];
    const type = overlayFaces(d).find(f => f.name === name)!.type;
    return [name, 'up', type === 'vxlan' ? 'unknown' : 'up', '', type === 'vrf' ? '65575' : '9216', type, '', ''];
  };
  // One row per address, right-aligned in the Summary column. NVUE sorts names as bytes, so a VRF named in capitals comes first
  const names = ifaceNames(d).sort(byWords), lists = names.map(n => addressesOf(c, n).sort());
  const w = Math.max(0, ...lists.flat().map(a => a.length));
  const rows = names.flatMap((n, i) => {
    const [first, ...rest] = lists[i]!.map(a => `IP Address: ${a.padStart(w)}`);
    return [[...row(n), first ?? ''], ...rest.map(s => [...Array<string>(8).fill(''), s])];
  });
  return text(table(['Interface', 'Admin Status', 'Oper Status', 'Speed', 'MTU', 'Type', 'Remote Host', 'Remote Port', 'Summary'], rows));
}
function showInterface(c: Ctx, [name]: string[]): Result{
  const {net, d} = c, port = d.ports.find(p => p.name === name);
  const addresses = (iface: string) => addressesOf(c, iface).sort().map((a): [string, string, string] => ['  [address]', a, (d.addresses[iface] ?? []).includes(a) ? a : '']);
  if (name === 'lo') return text(tree([['type', 'loopback', 'loopback'], ['ip'], ...addresses('lo'), ['link'], ['  admin-status', 'up'], ['  oper-status', 'unknown'], ['  mtu', '65536']]));
  if (name === 'eth0') return text(tree([['type', 'eth', 'eth'], ['ip'], ['  vrf', 'mgmt', 'mgmt'], ...addresses('eth0'), ['link'], ['  admin-status', 'up'], ['  oper-status', 'up'], ['  speed', '1G'], ['  mtu', '1500']]));
  if (name === 'mgmt') return text(tree([['type', 'vrf', 'vrf'], ['ip'], ...addresses('mgmt'), ['link'], ['  admin-status', 'up'], ['  oper-status', 'up'], ['  mtu', '65575']]));
  const face = overlayFaces(d).find(f => f.name === name);
  if (!port && face?.type === 'svi') return text(showSvi(c, face));
  if (!port) return face
    ? text(tree([['type', face.type, ''], ['ip'], ...addresses(name!), ['link'], ['  admin-status', 'up'], ['  oper-status', face.type === 'vxlan' ? 'unknown' : 'up'],
      ['  mtu', face.type === 'vrf' ? '65575' : '9216']]))
    : note('noInterface', name ?? '');
  const up = net.portUp[d.name]![name!]!, admin = adminUp(d, name!);
  const set = (key: string, value: string): [string, string, string] => [key, '', value];
  // The layout of a Cumulus VX port; the protocols this lab does not model show their defaults
  const ar = d.commands.some(l => l.startsWith(`nv set interface ${name} router adaptive-routing `));
  const link = linkRows(c, port);
  return text(tree([
    ['type', 'swp', admin ? 'swp' : ''],
    ['router'], ['  pbr'], ['    [map]'], ['  ospf'], set('    state', 'disabled'), ['  pim'], set('    state', 'disabled'),
    ...(ar ? [['  adaptive-routing'] as [string], set('    state', onOff(d.adaptivePorts?.has(name!)))] : []),
    ['  ospf6'], set('    state', 'disabled'),
    ['lldp'], ['  dcbx-pfc-tlv', 'disabled'], ['  dcbx-ets-config-tlv', 'disabled'], ['  dcbx-ets-recomm-tlv', 'disabled'], ['  state', 'enabled', 'enabled'],
    ...(up ? [['  [neighbor]', port.peer.node] as [string, string]] : []),
    ['evpn'], ['  multihoming'], set('    uplink', 'disabled'), ['ptp'], ['  state', 'disabled', 'disabled'], ['[acl]'], ['synce'], set('  state', 'disabled'),
    ['neighbor'], ['  [ipv4]'], ['  [ipv6]'], ['sflow'], ['  sample-rate', '0'], set('  state', 'enabled'),
    ['ip'], ['  vrrp'], set('    state', 'disabled'), ['  igmp'], set('    state', 'disabled'), ['  neighbor-discovery'], set('    state', 'enabled'),
    ['    router-advertisement'], set('      state', 'disabled'), ['    home-agent'], set('      state', 'disabled'), ['    [rdnss]'], ['    [dnssl]'], ['    [prefix]'],
    ['  ipv4'], set('    forward', 'enabled'), ['  ipv6'], set('    state', 'enabled'), set('    forward', 'enabled'), set('  vrf', 'default'), ...addresses(name!), ['  [gateway]'],
    // Within the whole interface the link status rows come last
    ['link'], ...link.slice(4), link[3]!, link[1]!, link[0]!, link[2]!,
    ['ifindex', String(+/\d+$/.exec(name!)![0] + 2)],
  ].map(r => [r[0], r[1], r[2]] as [string, string?, string?])));
}
// An SVI in the layout of Cumulus VX 5.12.1, on/off spelled the way this lab's other interface views spell it
function showSvi(c: Ctx, face: Face): string[]{
  const {net, d} = c, own = /^vlan(\d+)$/.exec(face.name), vlan = own ? +own[1]! : L3_VLAN;
  const vrf = own ? d.evpn!.svi[vlan]!.vrf : tenantNames(d).find(t => d.evpn!.l3vni[t] !== undefined), up = own ? sviUp(d, vlan, net.portUp[d.name]!) : true;
  const set = (key: string, value: string): [string, string, string] => [key, '', value], applied = (v: string) => own ? v : '';
  return tree([['type', 'svi', applied('svi')], ['base-interface', face.parent!, applied('none')], ['vlan', String(vlan), applied(String(vlan))],
    ['router'], ['  pbr'], ['    [map]'], ['  ospf'], set('    state', 'disabled'), ['  pim'], set('    state', 'disabled'), ['  ospf6'], set('    state', 'disabled'),
    ['ptp'], ['  state', 'disabled', 'disabled'], ['[acl]'], ['neighbor'], ['  [ipv4]'], ['  [ipv6]'], ['sflow'], set('  state', 'enabled'), ['parent', vrf ?? 'default'],
    ['ip'], ['  vrr'], set('    state', 'disabled'), ['  vrrp'], set('    state', 'disabled'), ['  igmp'], set('    state', 'disabled'), ['  neighbor-discovery'], set('    state', 'enabled'),
    ['    router-advertisement'], set('      state', 'disabled'), ['    home-agent'], set('      state', 'disabled'), ['    [rdnss]'], ['    [dnssl]'], ['    [prefix]'],
    ['  ipv4'], set('    forward', 'enabled'), ['  ipv6'], set('    state', 'enabled'), set('    forward', 'enabled'), ['  vrf', vrf ?? 'default', applied(vrf ?? 'default')],
    ...addressesOf(c, face.name).sort().map((a): [string, string, string] => ['  [address]', a, (d.addresses[face.name] ?? []).includes(a) ? a : '']), ['  [gateway]'],
    ['link'], ['  mac-address', face.mac], ['  mtu', '9216', applied('9216')], ['  state', up ? 'up' : 'down', applied('up')], ['  protodown', 'disabled'],
    ['  oper-status', up ? 'up' : 'down'], ['  admin-status', 'up']]);
}
// The rows of `nv show interface <port> link`, indented for the whole-interface view. Counters are made up from the link's uptime
function linkRows({net, d, now}: Ctx, port: SimPort): [string, string?, string?][]{
  const up = net.portUp[d.name]![port.name]!, admin = adminUp(d, port.name), since = net.since[d.name]![port.name]!;
  const age = up ? now - since : 0, pkts = Math.floor(age * 0.56), changed = since > 0;
  // Boot brings a cabled link down and up once; a later change adds a down, and a reconnection an up
  const ups = !admin ? 0 : up ? (changed ? 2 : 1) : changed ? 1 : 0, downs = !admin ? 0 : changed ? 2 : 1;
  return [
    ['  admin-status', admin ? 'up' : 'down'], ['  oper-status', up ? 'up' : 'down'], ['  oper-status-last-change', stamp(since)],
    ['  protodown', 'disabled'], ['  auto-negotiate', 'disabled', admin ? 'enabled' : ''], ['  duplex', 'full', admin ? 'full' : ''],
    ['  speed', up ? '1G' : '', admin ? 'auto' : ''], ['  mac-address', port.mac], ['  fec', '', admin ? 'auto' : ''], ['  mtu', admin ? '9216' : '1500', admin ? '9216' : ''],
    ['  fast-linkup', 'disabled'], ['  [breakout]'], ['  state', up ? 'up' : 'down', admin ? 'up' : 'down'], ['  flap-protection'], ['    enable', '', 'on'],
    ['  stats'], ['    in-bytes', size(pkts * 116)], ['    in-pkts', String(pkts)], ['    in-drops', '0'], ['    in-errors', '0'],
    ['    out-bytes', size(pkts * 128)], ['    out-pkts', String(pkts)], ['    out-drops', '0'], ['    out-errors', '0'],
    ['    carrier-transitions', String(ups + downs)], ['    carrier-up-count', String(ups)], ['    carrier-down-count', String(downs)],
  ].map(r => r as [string, string?, string?]);
}
function showLink(c: Ctx, [name]: string[]): Result{
  const port = c.d.ports.find(p => p.name === name);
  return port ? text(tree(linkRows(c, port).map(r => [r[0].slice(2), r[1], r[2]]))) : note('noInterface', name ?? '');
}
function showAddress(c: Ctx, [name]: string[]): Result{
  if (!ifaceNames(c.d).includes(name ?? '')) return note('noInterface', name ?? '');
  return text(table([''], addressesOf(c, name!).sort().map(a => [a])));
}

// The legends and layouts of the Cumulus Linux 5.16 BGP troubleshooting page
const NEIGHBOR_LEGEND = ['', 'AS - Remote Autonomous System, Uptime - BGP session up time, ResetTime - Last', 'connection reset time, Afi-Safi - Address family, PfxSent - Transmitted prefix',
  'counter, PfxRcvd - Recieved prefix counter', ''];
const messages = (s: Session, age: number) => s.up ? Math.floor(age / 3) + 4 : 0;
// The peer's AS is known once its OPEN arrived: on an established session, or one closed for a bad peer AS
const heardAs = (s: Session) => (s.up || s.reason === 'Bad peer AS') && s.peerAs !== null ? String(s.peerAs) : '';
function showNeighbors({sim, net, d, now}: Ctx): Result{
  const rows = net.sessions[d.name]!.flatMap(s => {
    const age = now - s.since, msgs = String(messages(s, age)), ev = evpnPrefixes(sim, net, d, s.iface);
    return [[s.iface, heardAs(s), s.up ? 'established' : 'idle', s.up ? clock(age) : '', clock(age),
      msgs, msgs, 'ipv4-unicast', s.up ? String(s.sent) : '', s.up ? String(s.received) : ''],
    ...(ev ? [[...Array<string>(7).fill(''), 'l2vpn-evpn', ev.up ? String(ev.sent) : '', ev.up ? String(ev.received) : '']] : [])];
  });
  return {observation: {kind: 'neighbors'}, out: [...NEIGHBOR_LEGEND, ...table(['Neighbor', 'AS', 'State', 'Uptime', 'ResetTime', 'MsgRcvd', 'MsgSent', 'Afi-Safi', 'PfxSent', 'PfxRcvd'], rows)]};
}
type Row = [string, string?, string?];
// The settings of one address family on a neighbor, defaults except for what the lab configures
function family(on: boolean, counts: {tx: number; rx: number} | null, up: boolean, ipv4: boolean): Row[]{
  if (!on) return [['    state', '', 'disabled']];
  const none = (key: string): Row => [key, '', 'none'];
  return [['    state', '', 'enabled'], ['    route-reflector-client', '', 'disabled'], ['    soft-reconfiguration', '', 'disabled'], ['    nexthop-setting', '', 'auto'],
    ['    add-path-tx', '', 'off'], ['    attribute-mod'], ['      aspath', 'disabled', 'disabled'], ['      med', 'disabled', 'disabled'], ['      nexthop', ipv4 ? 'disabled' : 'enabled', 'disabled'],
    ['    aspath'], ['      replace-peer-as', 'disabled', 'disabled'], ['      private-as', 'none', 'none'], ['      allow-my-asn'], ['        state', 'disabled', 'disabled'],
    ['    tx-prefix', String(counts?.tx ?? 0)], ['    rx-prefix', String(counts?.rx ?? 0)],
    ['    graceful-restart'], ['      rx-eof-rib', up ? 'on' : 'off'], ['      tx-eof-rib', up ? 'on' : 'off'],
    ...(ipv4 ? [['    weight', '', '0'], ['    community-advertise'], ['      regular', 'enabled', 'enabled'], ['      extended', 'enabled', 'enabled'], ['      large', 'enabled', 'enabled'],
      ['    conditional-advertise'], ['      state', '', 'disabled']] as Row[] : []),
    ['    policy'], ['      inbound'], none('        route-map'), ...(ipv4 ? [none('        prefix-list'), none('        aspath-list')] : []),
    ['      outbound'], none('        route-map'), none('        unsuppress-map'), ...(ipv4 ? [none('        prefix-list'), none('        aspath-list')] : []),
    ...(ipv4 ? [['    default-route-origination'], ['      state', '', 'disabled']] as Row[] : []),
    ['    prefix-limits'], ['      inbound'], none('        maximum'), ['        warning-threshold', '', '75'], ['        warning-only', 'disabled']];
}
function showNeighbor({sim, net, d, now}: Ctx, [name]: string[]): Result{
  const s = net.sessions[d.name]!.find(x => x.iface === name);
  if (!s) return note('noNeighbor', name ?? '');
  const up = s.up, age = now - s.since, msgs = String(messages(s, age)), want = d.neighbors[s.iface]!, ev = evpnPrefixes(sim, net, d, s.iface);
  const mine = d.ports.find(p => p.name === s.iface)!, theirs = sim.devices[s.peer]!.ports.find(p => p.link === mine.link)!;
  const when = (v: string, otherwise = 'Unknown') => up ? v : otherwise;
  return text(tree([
    ['enforce-first-as', '', 'enabled'], ['passive-mode', '', 'disabled'], ['nexthop-connected-check', '', 'enabled'], ['description', '', 'none'], ['graceful-shutdown', '', 'disabled'],
    ['ttl-security'], ['  state', 'enabled', 'disabled'], ['  hops', '1'], ['local-as'], ['  state', '', 'disabled'],
    ['timers'], ['  keepalive', '3', 'auto'], ['  hold', '9', 'auto'], ['  connection-retry', '10', 'auto'], ['  route-advertisement', 'none', 'auto'],
    ['address-family'], ['  ipv4-unicast'], ...family(true, up ? {tx: s.sent, rx: s.received} : null, up, true),
    ['  ipv6-unicast'], ...family(false, null, up, false), ['  l2vpn-evpn'], ...family(!!ev, ev?.up ? {tx: ev.sent, rx: ev.received} : null, up, false),
    ['state', '', 'enabled'], ['type', '', 'unnumbered'], ['peer-group', '', 'none'], ['remote-as', heardAs(s), String(want)],
    ['capabilities'], ['  extended-nexthop', up ? 'on' : '', 'auto'], ['graceful-restart'], ['  remote-mode', when('helper-only', 'NotApplicable')], ['  mode', '', 'auto'],
    ...(up ? [['local-hostname', d.name], ['remote-hostname', s.peer]] as Row[] : []),
    ['bgp-version', '4'], ['remote-router-id', when(s.peerId ?? '0.0.0.0', '0.0.0.0')], ['session-state', up ? 'established' : 'idle'],
    ...(up ? [['uptime', clock(age)]] as Row[] : []),
    ['connections-established', up ? '1' : '0'], ['connections-dropped', '0'], ['last-reset-time', clock(age)], ['last-reset-reason', up ? 'none' : s.reason],
    ['local-ip', when(mine.lla)], ['remote-ip', when(theirs.lla)], ['local-port', when('179', '-1')], ['remote-port', when(String(32768 + mine.link * 7 % 28000), '-1')],
    ['nexthop'], ['  ipv4', when(d.routerId ?? '0.0.0.0')], ['  ipv6-global', when(mine.lla)], ['  ipv6-local', when(mine.lla)],
    ['message-stats'], ['  input-queue', '0'], ['  output-queue', '0'], ['  rx-opens', up ? '1' : '0'], ['  tx-opens', up ? '1' : '0'],
    ['  rx-keepalives', String(Math.max(0, +msgs - 3))], ['  tx-keepalives', String(Math.max(0, +msgs - 3))], ['  rx-route-refreshes', '0'], ['  tx-route-refreshes', '0'],
    ['  tx-total', msgs], ['  rx-total', msgs],
  ]));
}
const LEGEND = (lines: string[]) => lines.map(l => '    ' + l);
function showBgpRoutes({net, d}: Ctx): Result{
  return text(['', 'PathCount - Number of paths present for the prefix, MultipathCount - Number of', 'paths that are part of the ECMP, DestFlags - * - bestpath-exists, w - fib-wait-',
    'for-install, s - fib-suppress, i - fib-installed, x - fib-install-failed', '',
    ...table(['Prefix', 'PathCount', 'MultipathCount', 'DestFlags'], [...net.bgp[d.name]!].map(([p, paths]) =>
      [p, String(paths.length), String(Math.max(1, paths.filter(x => x.multipath).length)), paths.some(x => x.best) ? '*' : '']))]);
}
function showBgpRoute({net, d, now}: Ctx, [prefix]: string[]): Result{
  const paths = net.bgp[d.name]!.get(prefix ?? '');
  if (!paths) return note('noRoute', prefix ?? '');
  const best = paths.find(p => p.best);
  const advertised = net.sessions[d.name]!.filter(s => s.up && best && !asLoop(d.asn!, best.asPath, s.peerAs!));
  const since = (p: BgpPath) => p.iface ? net.sessions[d.name]!.find(s => s.iface === p.iface)?.since ?? 0 : d.changedAt ?? 0;
  return text([...table(['', 'operational'], [['path-count', String(paths.length)], ['multipath-count', String(Math.max(1, paths.filter(x => x.multipath).length))]]), '', 'path', '=======', '',
    ...LEGEND(['Origin - Route origin, Local - Locally originated route, Sourced - Sourced', 'route, Weight - Route weight, Metric - Route metric, LocalPref - Route local',
      'preference, PathFrom - Route path origin, LastUpdate - Route last update,', 'NexthopCnt - Number of nexthops, Flags - = - multipath, * - bestpath, v - valid,', 's - suppressed, R - removed, S - stale']), '',
    ...LEGEND(table(['Path', 'Origin', 'Local', 'Sourced', 'Weight', 'Metric', 'LocalPref', 'PathFrom', 'LastUpdate', 'NexthopCnt', 'Flags'], paths.map((p, i) => {
      const local = !p.iface;
      return [String(i + 1), 'incomplete', '', local ? 'on' : '', local ? '32768' : '', local ? '0' : '', '', local ? '' : 'external', clock(now - since(p)), local ? '1' : '2',
        `${p.multipath ? '=' : ''}${p.best ? '*' : ''}v`];
    }))), '', 'advertised-to', '================',
    ...LEGEND(table(['Neighbor', 'hostname'], advertised.map(s => [s.iface, s.peer])))]);
}
const flags = (r: Route) => r.proto === 'connected' ? '*Sio' : '*Si';
function ribTable(routes: Route[], now: number): string[]{
  return ['', 'Flags - * - selected, q - queued, o - offloaded, i - installed, S - fib-', 'selected, x - failed', '',
    ...table(['Route', 'Protocol', 'Distance', 'Uptime', 'NHGId', 'Metric', 'Flags'], routes.map(r =>
      [r.prefix, r.proto, String(r.distance), clock(now - r.since), String(r.nhg), String(r.metric), flags(r)]))];
}
function ribRoute(routes: Route[], prefix: string | undefined, tableId: string): Result{
  const r = routes.find(x => x.prefix === prefix);
  if (!r) return note('noRoute', prefix ?? '');
  // A connected route resolves through its own interface; a learned one through the neighbor's link-local address, or in a
  // tenant VRF onlink through the remote VTEP on the layer-3 VNI's SVI
  const via = (h: Route['hops'][number]) => r.proto === 'connected' ? [h.iface, '', '', 'icA'] : r.proto === 'kernel' ? ['', '', '', 'uA']
    : [h.via ?? '', h.iface, '1', h.iface === L3_SVI ? 'oiA' : 'iA'];
  return text(['route-entry', '==============', '',
    ...LEGEND(['Protocol - Protocol name, TblId - Table Id, NHGId - Nexthop group Id, Flags - u', '- unreachable, r - recursive, o - onlink, i - installed, d - duplicate, c -', 'connected, A - active']), '',
    ...LEGEND(table(['EntryIdx', 'Protocol', 'TblId', 'NHGId', 'Distance', 'Metric', 'ResolvedVia', 'ResolvedViaIntf', 'Weight', 'Flags'], r.hops.map((h, i) =>
      [...(i ? ['', '', '', '', '', ''] : ['1', r.proto, tableId, String(r.nhg), String(r.distance), String(r.metric)]), ...via(h)])))]);
}
const showRib = ({net, d, now}: Ctx): Result => text(ribTable(net.rib[d.name]!, now));
const showRibRoute = ({net, d}: Ctx, [prefix]: string[]): Result => ribRoute(net.rib[d.name]!, prefix, '254');

// ---- tenant VRFs of the routed EVPN exercise ----
const tenantOf = ({sim, net, d}: Ctx, name: string | undefined) => tenant(sim, net, d, name ?? '');
const indent = (rows: [string, string?, string?][], by: string) => rows.map((r): [string, string?, string?] => [by + r[0], r[1], r[2]]);
function showTenantVrf(c: Ctx, [name]: string[]): Result{
  const t = tenantOf(c, name);
  if (!t) return note('noVrf', name ?? '');
  const id = String(1002 + tenantNames(c.d).indexOf(t.name)), off = (key: string): [string, string, string] => [key, '', 'off'];
  // The whole VRF repeats the BGP instance without its operational values and neighbor counts
  const bgp = vrfBgpRows(c.d, t.name).filter(r => !r[0].endsWith('-neighbors')).map((r): [string, string?, string?] => [r[0], '', r[2]]);
  return text(tree([['router'], ['  [static]'], ['  bgp'], ...indent(bgp, '    '), ['  ospf'], off('    enable'), ['  pim'], off('    enable'), ['  [rib]'], ['  [nexthop-tracking]'],
    ['  ospf6'], off('    enable'), ['evpn'], ...indent(vrfEvpnRows(c.sim, c.net, c.d, t), '  '), ['ptp'], ['  enable', '', 'on'],
    ['loopback'], ['  ip'], ...VRF_LO.map((a): [string, string, string] => ['    [address]', a, a]), ['table', id, 'auto']]));
}
function showVrfEvpn(c: Ctx, [name]: string[]): Result{
  const t = tenantOf(c, name);
  return t ? text(tree(vrfEvpnRows(c.sim, c.net, c.d, t))) : note('noVrf', name ?? '');
}
function showVrfBgp(c: Ctx, [name]: string[]): Result{
  const t = tenantOf(c, name);
  return t ? text(tree(vrfBgpRows(c.d, t.name))) : note('noVrf', name ?? '');
}
function showVrfBgpRoutes(c: Ctx, [name]: string[]): Result{
  const t = tenantOf(c, name);
  if (!t) return note('noVrf', name ?? '');
  return text(['', 'PathCount - Number of paths present for the prefix, MultipathCount - Number of', 'paths that are part of the ECMP, DestFlags - * - bestpath-exists, w - fib-wait-',
    'for-install, s - fib-suppress, i - fib-installed, x - fib-install-failed', '', ...table(['Prefix', 'PathCount', 'MultipathCount', 'DestFlags'], t.bgp.map(p => [p, '1', '1', '*']))]);
}
function showVrfRib(c: Ctx, [name]: string[]): Result{
  const t = tenantOf(c, name);
  return t ? text(ribTable(t.rib, c.now)) : note('noVrf', name ?? '');
}
function showVrfRibRoute(c: Ctx, [name, prefix]: string[]): Result{
  const t = tenantOf(c, name);
  return t ? ribRoute(t.rib, prefix, String(1002 + tenantNames(c.d).indexOf(t.name))) : note('noVrf', name ?? '');
}
function showRouterBgp({d}: Ctx): Result{
  const state = d.asn ? 'enabled' : 'disabled';
  return text(tree([['state', state, state], ['autonomous-system', String(d.asn ?? ''), String(d.asn ?? '')], ['router-id', d.routerId ?? '', d.routerId ?? ''],
    ['policy-update-timer', '5', '5'], ['graceful-shutdown', 'disabled', 'disabled'], ['wait-for-install', 'disabled', 'disabled'],
    ['graceful-restart'], ['  mode', 'helper-only', 'helper-only'], ['  restart-time', '120', '120'], ['  path-selection-deferral-time', '120', '120'], ['  stale-routes-time', '360', '360'],
    ['convergence-wait'], ['  time', '0', '0'], ['  establish-wait-time', '0', '0'], ['queue-limit'], ['  input', '10000', '10000'], ['  output', '10000', '10000']]));
}
// The layout of Cumulus VX 5.12; the 5.16 documentation has no example. Memory figures are those of a VX
function showSystem({sim, d, now}: Ctx): Result{
  const t = iso(now);
  return text(tree([['build', `Cumulus Linux ${sim.version}`], ['uptime', clock(now)], ['hostname', d.name, d.name], ['product-name', 'Cumulus Linux'], ['product-release', sim.version],
    ['platform', 'N/A'], ['system-memory', '1.35 GB used / 989.78 MB free / 2.59 GB total'], ['swap-memory', '0 Bytes used / 0 Bytes free / 0 Bytes total'], ['health-status', 'OK'],
    ['date-time', `${t.slice(0, 10)} ${t.slice(11, 19)}`], ['status', 'N/A'], ['timezone', 'Etc/UTC'], ['maintenance'], ['  mode', 'disabled'], ['  ports', 'enabled'],
    ['version'], ['  kernel', '6.1.0-cl-1-amd64'], ['  onie', 'N/A']]));
}
// ---- RoCE and adaptive routing. Settings only: they change these outputs and the exercise check, not forwarding ----
// `state: enabled` or `enable: on`, as the applied command spells it
const arSetting = (d: SimDevice, scope: string): string | undefined => {
  const t = d.commands.find(l => l.startsWith(`nv set ${scope}router adaptive-routing `))?.split(' ').slice(-2);
  return t && `${t[0]}: ${t[1]}`;
};
const section = (title: string, head: string[], rows: string[][]): string[] =>
  [title, '='.repeat(title.length + 3), ...table(['', ...head], rows.map((r, i) => [String(i), ...r])).map(l => '    ' + l)];
// Layout from the Cumulus Linux 5.16 RoCE page. Its example is the single-pool profile, so the lossless and lossy pool rows
// here follow the default profiles instead
function showRoce({d}: Ctx): Result{
  if (!d.roce) return text(tree([['state', '', 'disabled']]));
  const lossless = d.roce === 'lossless';
  const dscp = (n: number) => Array.from({length: 8}, (_, i) => n * 8 + i).join(',');
  const pfc: [string, string?, string?][] = lossless ? [['pfc'], ['  pfc-priority', '3'], ['  rx-enabled', 'enabled'], ['  tx-enabled', 'enabled'], ['  cable-length', '100']] : [];
  return text([
    ...tree([['state', '', 'enabled'], ['mode', d.roce, d.roce], ...pfc,
      ['congestion-control'], ['  congestion-mode', 'ECN'], ['  enabled-tc', '0,3'], ['  min-threshold', '146.48 KB'], ['  max-threshold', '1.43 MB'], ['  probability', '100'],
      ['trust'], ['  trust-mode', 'pcp,dscp'], ['lldp-app-tlv'], ['  priority', '3'], ['  protocol-id', '4791'], ['  selector', 'UDP']]),
    ...section('RoCE PCP/DSCP->SP mapping configurations', ['pcp', 'dscp', 'switch-prio'], Array.from({length: 8}, (_, i) => [String(i), dscp(i), String(i)])),
    ...section('RoCE SP->TC mapping and ETS configurations', ['switch-prio', 'traffic-class', 'scheduler-weight'],
      Array.from({length: 8}, (_, i) => [String(i), i === 3 || i === 6 ? String(i) : '0', i === 6 ? 'strict-priority' : 'DWRR-50%'])),
    ...section('RoCE pool config', ['name', 'mode', 'size', 'switch-priorities', 'traffic-class'], lossless
      ? [['lossy-default-ingress', 'Dynamic', '50%', '0,1,2,4,5,6,7', '-'], ['roce-reserved-ingress', 'Dynamic', '50%', '3', '-'],
        ['lossy-default-egress', 'Dynamic', '50%', '-', '0,6'], ['roce-reserved-egress', 'Dynamic', 'inf', '-', '3']]
      : [['lossy-default-ingress', 'Dynamic', '50%', '0,1,2,3,4,5,6,7', '-'], ['lossy-default-egress', 'Dynamic', '50%', '-', '0,6'], ['roce-reserved-egress', 'Dynamic', '50%', '-', '3']]),
    'Exception List', '=================', 'No Data']);
}
const onOff = (b: boolean | undefined) => b ? 'enabled' : 'disabled';
function showAdaptive({d}: Ctx): Result{
  return text(tree([['state', onOff(d.adaptive), onOff(d.adaptive)]]));
}
// A port follows adaptive routing only while the feature is on for the switch
// Per-port RoCE views, in the layout of the 5.16 RoCE page. No traffic is modeled, so usage and every counter read zero
const named = (title: string, head: string[], rows: string[][]): string[] =>
  [title, '='.repeat(title.length + 3), ...table(['', ...head], rows).map(l => '    ' + l)];
const described = (rows: [string, string?, string?][]): string[] =>
  table(['', 'operational', 'applied', 'description'], rows.map(r => [r[0], r[1] ?? '', '', r[2] ?? '']));
function rocePort(d: SimDevice, name: string | undefined): Result | null{
  if (!d.ports.some(p => p.name === name)) return note('noInterface', name);
  return d.roce ? null : note('noRoce', d.name);
}
function showPortRoce({d}: Ctx, [name]: string[]): Result{
  const stop = rocePort(d, name);
  if (stop) return stop;
  const lossless = d.roce === 'lossless', yes = lossless ? 'yes' : 'no';
  const pool = (n: string, id: string, sp: string, tc: string, size = '15.16 MB') => [n, 'DYNAMIC', id, sp, tc, size, '0 Bytes', '0 Bytes'];
  const pools = lossless
    ? [pool('lossy-default-ingress', '2', '0,1,2,4,5,6,7', '-'), pool('roce-reserved-ingress', '3', '3', '-'), pool('lossy-default-egress', '13', '-', '0,6'), pool('roce-reserved-egress', '14', '-', '3', 'inf')]
    : [pool('lossy-default-ingress', '2', '0,1,2,3,4,5,6,7', '-'), pool('lossy-default-egress', '13', '-', '0,6'), pool('roce-reserved-egress', '14', '-', '3')];
  return text([
    ...described([['congestion-control'], ['  congestion-mode', 'ecn, absolute', 'Congestion config mode'], ['  enabled-tc', '0,3', 'Congestion config enabled Traffic Class'],
      ['  max-threshold', '1.43 MB', 'Congestion config max-threshold'], ['  min-threshold', '153.00 KB', 'Congestion config min-threshold'], ['  probability', '100'],
      ['lldp-app-tlv'], ['  priority', '3'], ['  protocol-id', '4791'], ['  selector', 'UDP'],
      ['pfc'], ['  pfc-priority', '3', 'switch-prio on which PFC is enabled'], ['  rx-enabled', yes, 'PFC Rx Enabled status'], ['  tx-enabled', yes, 'PFC Tx Enabled status'],
      ['trust'], ['  trust-mode', 'pcp,dscp', 'Trust Setting on the port for packet classification'], ['mode', d.roce!, 'Roce Mode']]),
    '', ...named('RoCE PCP/DSCP->SP mapping configurations', ['pcp', 'dscp', 'switch-prio'], [['cnp', '6', '48', '6'], ['roce', '3', '26', '3']]),
    '', ...named('RoCE SP->TC mapping and ETS configurations', ['switch-prio', 'traffic-class', 'scheduler-weight'], [['cnp', '6', '6', 'strict priority'], ['roce', '3', '3', 'dwrr-50%']]),
    '', ...named('RoCE Pool Status', ['name', 'mode', 'pool-id', 'switch-priorities', 'traffic-class', 'size', 'current-usage', 'max-usage'], pools.map((r, i) => [String(i), ...r]))]);
}
function showPortRoceCounters({d}: Ctx, [name]: string[]): Result{
  const stop = rocePort(d, name);
  if (stop) return stop;
  const bytes = (key: string, what: string): [string, string, string] => [`    ${key}`, '0 Bytes', what], count = (key: string, what: string): [string, string, string] => [`    ${key}`, '0', what];
  const usage = (kind: string, dir: string, unit: 'pg' | 'tc') => [
    bytes('buffer-max-usage', `Max ${dir} Pool-buffer usage for ${kind} traffic`), bytes('buffer-usage', `Current ${dir} Pool-buffer usage for ${kind} traffic`),
    bytes(`${unit}-max-usage`, `Max ${unit.toUpperCase()}-buffer usage for ${kind} traffic`), bytes(`${unit}-usage`, `Current ${unit.toUpperCase()}-buffer usage for ${kind} traffic`)];
  const pfc = (dir: string) => [count('pause-duration', `${dir} PFC pause duration for RoCE traffic`), count('pause-packets', `${dir} PFC pause packets for RoCE traffic`)];
  const sorted = (rows: [string, string, string][]) => rows.sort((a, b) => a[0].localeCompare(b[0]));
  return text(described([['rx-stats'],
    ['  rx-non-roce-stats'], ...sorted([...usage('non-RoCE', 'Ingress', 'pg'), count('no-buffer-discard', 'Rx buffer discards for non-RoCE traffic'), bytes('non-roce-bytes', 'non-roce rx bytes'), count('non-roce-packets', 'non-roce rx packets')]),
    ['  rx-pfc-stats'], ...pfc('Rx'),
    ['  rx-roce-stats'], ...sorted([...usage('RoCE', 'Ingress', 'pg'), count('no-buffer-discard', 'Rx buffer discards for RoCE traffic'), bytes('roce-bytes', 'Rx RoCE Bytes'), count('roce-packets', 'Rx RoCE Packets')]),
    ['tx-stats'],
    ['  tx-cnp-stats'], ...sorted([...usage('CNP', 'Egress', 'tc'), bytes('cnp-bytes', 'Tx CNP Packet Bytes'), count('cnp-packets', 'Tx CNP Packets'), count('unicast-no-buffer-discard', 'Tx buffer discards for CNP traffic')]),
    ['  tx-ecn-stats'], count('ecn-marked-packets', 'Tx ECN marked packets'),
    ['  tx-pfc-stats'], ...pfc('Tx'),
    ['  tx-roce-stats'], ...sorted([...usage('RoCE', 'Egress', 'tc'), bytes('roce-bytes', 'Tx RoCE Packet bytes'), count('roce-packets', 'Tx RoCE Packets'), count('unicast-no-buffer-discard', 'Tx buffer discards for RoCE traffic')])]));
}
function showPortAdaptive({d}: Ctx, [name]: string[]): Result{
  if (!ifaceNames(d).includes(name!)) return note('noInterface', name);
  const applied = d.adaptivePorts?.has(name!);
  return text(tree([['state', onOff(applied && d.adaptive), onOff(applied)]]));
}
// The RoCE exercise is complete when every switch runs lossless RoCE and adaptive routing covers every planned port
export function checkRoce(sim: Sim){
  const switches = Object.values(sim.devices).filter(d => d.role !== 'host');
  const planned = switches.flatMap(d => (sim.lab.practice[d.name] ?? []).filter(l => l.startsWith('nv set interface ')).map(l => ({d, iface: l.split(' ')[3]!})));
  const lossless = switches.filter(d => d.roce === 'lossless').length;
  const routed = planned.filter(({d, iface}) => d.adaptive && d.adaptivePorts?.has(iface)).length;
  return {switches: switches.length, lossless, ports: planned.length, routed, complete: lossless === switches.length && routed === planned.length,
    round: (sim.variant ?? 0) % ROCE_ROUNDS + 1, rounds: ROCE_ROUNDS};
}

function configYaml({sim, d}: Ctx): string[]{
  const ev = evpnYaml(d, stateSyntax(sim.lab.options.image));
  const out = ['- header:', '    model: VX', '    nvue-api-version: nvue_v1', '    rev-id: 1.0', `    version: Cumulus Linux ${sim.version}`, '- set:', '    interface:'];
  for (const name of ['lo', ...d.ports.map(p => p.name).filter(n => d.configured.has(n))]){
    out.push(`      ${name}:`);
    if (d.addresses[name]) out.push('        ip:', '          address:', ...d.addresses[name]!.map(a => `            ${a}: {}`));
    out.push(...ev.port(name));
    const ar = arSetting(d, `interface ${name} `);
    if (ar) out.push('        router:', '          adaptive-routing:', `            ${ar}`);
    out.push(`        type: ${name === 'lo' ? 'loopback' : 'swp'}`);
  }
  out.push(...ev.svis);
  out.splice(out.indexOf('    interface:'), 0, ...ev.bridge, ...ev.evpn);
  out.push(...ev.nve);
  if (d.roce) out.push('    qos:', '      roce:', '        enable: on', `        mode: ${d.roce}`);
  const ar = arSetting(d, '');
  if (d.asn || d.routerId || ar) out.push('    router:');
  if (ar) out.push('      adaptive-routing:', `        ${ar}`);
  if (d.asn || d.routerId) out.push('      bgp:');
  if (d.asn) out.push(`        autonomous-system: ${d.asn}`);
  if (d.routerId) out.push(`        router-id: ${d.routerId}`);
  out.push('    system:', `      hostname: ${d.name}`);
  const neighbors = Object.entries(d.neighbors);
  if (neighbors.length || d.redistributeConnected || ev.af.length || ev.tenants.length) out.push('    vrf:', ...ev.tenants);
  if (neighbors.length || d.redistributeConnected || ev.af.length) out.push('      default:', '        router:', '          bgp:');
  if (d.redistributeConnected || ev.af.length) out.push('            address-family:');
  if (d.redistributeConnected) out.push('              ipv4-unicast:', '                redistribute:', '                  connected: {}');
  out.push(...ev.af);
  if (neighbors.length) out.push('            neighbor:', ...neighbors.flatMap(([n, as]) => [`              ${n}:`, ...ev.neighbor(n), `                remote-as: ${as}`, '                type: unnumbered']));
  return out;
}

// `nv config show -o commands` as NVUE prints it: every setting a command implies, sorted, with consecutive ports in one range
const tokens = (s: string) => s.split(/(\d+)/).map((t, i) => i % 2 ? +t : t);
function byWords(a: string, b: string): number{
  const x = tokens(a), y = tokens(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++){
    const p = x[i]!, q = y[i]!;
    if (p !== q) return typeof p === 'number' && typeof q === 'number' ? p - q : String(p) < String(q) ? -1 : 1;
  }
  return x.length - y.length;
}
function commandView(sim: Sim, lines: string[]): string[]{
  const on = stateSyntax(sim.lab.options.image) ? 'state enabled' : 'enable on';
  const set = new Set(['interface eth0 ip address dhcp', 'interface eth0 ip vrf mgmt', 'interface eth0 type eth']);
  for (const line of lines){
    const p = line.replace(/^nv set /, '');
    let m: RegExpExecArray | null;
    if (/^interface vlan\d+ /.test(p)){ set.add(p); for (const x of evpnImplied(p, on)) set.add(x); }
    else if ((m = /^interface (\S+)/.exec(p))){ if (p !== `interface ${m[1]}`) set.add(p); set.add(`interface ${m[1]} type ${m[1] === 'lo' ? 'loopback' : 'swp'}`); }
    // A tenant VRF's BGP settings list with their implied on/off value instead of the bare form
    else if (isTenantBgp(p)) for (const x of evpnImplied(p, on)) set.add(x);
    else if (p === REDISTRIBUTE) set.add(`${p} ${on}`).add(`vrf default router bgp address-family ipv4-unicast ${on}`);
    else {
      set.add(p);
      if (p.startsWith('router bgp autonomous-system ')) set.add(`router bgp ${on}`).add(`vrf default router bgp ${on}`);
      else if ((m = /^vrf default router bgp neighbor (\S+) remote-as /.exec(p))) set.add(`vrf default router bgp neighbor ${m[1]} type unnumbered`);
      else if (p.startsWith('qos roce mode ')) set.add(`qos roce ${on}`);
      else if (p.startsWith('nve vxlan source address ')) set.add(`nve vxlan ${on}`);
      else for (const x of evpnImplied(p, on)) set.add(x);
    }
  }
  // Ports that share the rest of a line merge into ranges such as swp1-4
  const groups = new Map<string, number[]>(), out: string[] = [];
  for (const p of set){
    const m = /^interface swp(\d+) (.+)$/.exec(p);
    if (!m) out.push(p);
    else groups.set(m[2]!, [...groups.get(m[2]!) ?? [], +m[1]!]);
  }
  for (const [rest, ports] of groups){
    ports.sort((a, b) => a - b);
    for (let i = 0; i < ports.length;){
      let j = i;
      while (j + 1 < ports.length && ports[j + 1] === ports[j]! + 1) j++;
      out.push(`interface swp${ports[i]}${j > i ? `-${ports[j]}` : ''} ${rest}`);
      i = j + 1;
    }
  }
  return out.sort(byWords).map(p => `nv set ${p}`);
}

// ---- Linux commands ----
// The kernel prints a host route without its /32; a BGP route points at a nexthop group, which Cumulus Linux does not expand
const kernelPrefix = (p: string) => p.endsWith('/32') ? bare(p) : p;
function ipCommand(c: Ctx, args: string[]): Result{
  const {net, d} = c, brief = args.includes('-br') || args.includes('-brief'), rest = args.filter(a => !a.startsWith('-'));
  const what = rest[0] ?? '';
  // `ip route show vrf <vrf>`: a tenant VRF's table, with the unreachable default NVUE installs
  if (what && 'route'.startsWith(what) && rest.length === 4 && rest[1] === 'show' && rest[2] === 'vrf' && d.role !== 'host'){
    const t = tenant(c.sim, net, d, rest[3]!);
    if (!t) return text([`Error: argument "${rest[3]}" is wrong: Invalid VRF`, '']);
    return text([...t.rib.flatMap(r => r.proto === 'kernel' ? ['unreachable default metric 4278198272', `127.0.0.0/8 dev ${t.name} proto kernel scope link src 127.0.0.1`]
      : r.proto === 'connected' ? [`${r.prefix} dev ${r.hops[0]!.iface} proto kernel scope link src ${bare(d.addresses[r.hops[0]!.iface]![0]!)}`]
        : [`${kernelPrefix(r.prefix)} nhid ${r.nhg} proto bgp metric 20`])]);
  }
  if (what && 'route'.startsWith(what) && rest.length <= 2 && (rest[1] ?? 'show') === 'show'){
    return text(net.rib[d.name]!.flatMap(r => r.proto === 'connected'
      ? r.hops[0]!.iface === 'lo' ? [] : [`${kernelPrefix(r.prefix)} dev ${r.hops[0]!.iface} proto kernel scope link src ${bare(d.addresses[r.hops[0]!.iface]![0]!)}`]
      : r.proto === 'static' ? [`${kernelPrefix(r.prefix)} via ${r.hops[0]!.via} dev ${r.hops[0]!.iface} proto static metric ${r.metric}`]
        : [`${kernelPrefix(r.prefix)} nhid ${r.nhg} proto bgp metric 20`]));
  }
  if (what && ('address'.startsWith(what) || 'link'.startsWith(what)) && rest.length <= 2 && (rest[1] ?? 'show') === 'show'){
    const faces: {name: string; mac: string; type?: string; parent?: string}[] = [{name: 'lo', mac: '00:00:00:00:00:00'}, {name: 'eth0', mac: eth0Mac(d)}, ...d.ports.map(p => ({name: p.name, mac: p.mac})),
      ...(d.role === 'host' ? [] : [{name: 'mgmt', mac: `3e:a6:e9:a4:${hex(d.index & 255)}:f0`, type: 'vrf'}]), ...overlayFaces(d)];
    const type = (name: string) => faces.find(f => f.name === name)?.type;
    const port = (name: string) => d.ports.some(p => p.name === name);
    const admin = (name: string) => !port(name) || adminUp(d, name), carrier = (name: string) => !port(name) || net.portUp[d.name]![name]!;
    const state = (name: string) => name === 'lo' || type(name) === 'vxlan' ? 'UNKNOWN' : carrier(name) ? 'UP' : 'DOWN';
    const flags = (name: string) => name === 'lo' ? 'LOOPBACK,UP,LOWER_UP' : type(name) === 'vrf' ? 'NOARP,MASTER,UP,LOWER_UP'
      : !admin(name) ? 'BROADCAST,MULTICAST' : carrier(name) ? 'BROADCAST,MULTICAST,UP,LOWER_UP' : 'NO-CARRIER,BROADCAST,MULTICAST,UP';
    const mtu = (name: string) => name === 'lo' ? 65536 : type(name) === 'vrf' ? 65575 : name === 'eth0' ? 1500 : admin(name) ? 9216 : 1500;
    // A VLAN device is listed with the device it sits on
    const shown = (f: {name: string; parent?: string}) => f.parent ? `${f.name}@${f.parent}` : f.name;
    if (brief) return text(faces.map(f => `${shown(f).padEnd(16)} ${state(f.name).padEnd(14)} ${what.startsWith('l') ? `${f.mac} <${flags(f.name)}>` : addressesOf(c, f.name).join(' ')}`.trimEnd()));
    const scope = (f: string, a: string) => a.startsWith('fe80') ? 'link' : f === 'lo' && (a.startsWith('127.') || a === '::1/128') ? 'host' : 'global';
    return text(faces.flatMap((f, i) => [
      `${i + 1}: ${shown(f)}: <${flags(f.name)}> mtu ${mtu(f.name)} qdisc ${port(f.name) ? 'pfifo_fast' : 'noqueue'} state ${state(f.name)} group default qlen 1000`,
      `    link/${f.name === 'lo' ? 'loopback' : 'ether'} ${f.mac} brd ${f.name === 'lo' ? '00:00:00:00:00:00' : 'ff:ff:ff:ff:ff:ff'}`,
      ...(what.startsWith('l') ? [] : addressesOf(c, f.name).flatMap(a => [`    ${a.includes(':') ? 'inet6' : 'inet'} ${a} scope ${scope(f.name, a)}${a.includes(':') ? '' : ` ${f.name}`}`,
        '       valid_lft forever preferred_lft forever']))]));
  }
  return note('unsupported', ['ip', ...args].join(' '));
}
// Destination as an address or a device name; a switch name means its loopback, a host name its first interface
function resolve(sim: Sim, s: string): string | null{
  if (isIp(s)) return s;
  const d = Object.hasOwn(sim.devices, s) ? sim.devices[s] : undefined;
  const a = d && (d.role === 'host' ? Object.values(d.addresses)[0]?.[0] : d.addresses.lo?.[0]);
  return a ? bare(a) : null;
}
function pingCommand({sim, net, d}: Ctx, args: string[], route: boolean): Result{
  let iface: string | undefined, target = '';
  for (let i = 0; i < args.length; i++){
    if (args[i] === '-I' || args[i] === '-i') iface = args[++i];
    else if (args[i] === '-c') i++;
    else if (!args[i]!.startsWith('-')) target = args[i]!;
  }
  const dst = resolve(sim, target);
  if (!dst && Object.hasOwn(sim.devices, target)) return text([`${route ? 'traceroute' : 'ping'}: ${target}: No address associated with hostname`]);
  if (!dst) return note('noHost', target);
  if (iface && !d.ports.some(p => p.name === iface)) return note('noInterface', iface);
  const ms = (hops: number, i: number) => (0.35 + hops * 0.21 + i * 0.04).toFixed(2);
  if (route){
    const t = trace(sim, net, d.name, dst, iface);
    if (t.fail === 'noroute') return text(['traceroute: connect: Network is unreachable']);
    // Nobody answers ARP on the local subnet: the host reports it itself
    if (t.fail === 'nohost') return text([`traceroute to ${target} (${dst}), 30 hops max, 60 byte packets`, ` 1  ${t.source} (${t.source})  3067.12 ms !H  3067.09 ms !H  3067.06 ms !H`]);
    const result = text([`traceroute to ${target} (${dst}), 30 hops max, 60 byte packets`,
      ...t.hops.map((h, i) => ` ${i + 1}  ${h.ip} (${h.ip})  ${ms(i + 1, 0)} ms  ${ms(i + 1, 1)} ms  ${ms(i + 1, 2)} ms`),
      ...(t.ok ? [] : [` ${t.hops.length + 1}  * * *`, ` ${t.hops.length + 2}  * * *`])]);
    if (t.ok) result.observation = {kind: 'trace', dst, hops: t.hops};
    return result;
  }
  const p = ping(sim, net, d.name, dst, iface);
  if (p.fail === 'noroute') return text([`${d.role === 'host' ? '' : '/usr/share/mgmt-vrf/bin/'}ping: connect: Network is unreachable`]);
  const head = `PING ${target} (${dst})${iface ? ` from ${p.source} ${iface}:` : ''} 56(84) bytes of data.`;
  const tail = (got: number) => ['', `--- ${target} ping statistics ---`, `3 packets transmitted, ${got} received, ${got ? 0 : 100}% packet loss, time 2003ms`];
  if (p.replied){
    const t = [0, 1, 2].map(i => +ms(p.hops.length, i)), avg = t.reduce((a, b) => a + b) / 3;
    const mdev = Math.sqrt(Math.max(0, t.reduce((a, b) => a + b * b, 0) / 3 - avg * avg));
    return {observation: {kind: 'reply', dst}, out: [head, ...t.map((x, i) => `64 bytes from ${dst}: icmp_seq=${i + 1} ttl=${64 - Math.max(0, p.hops.length - 1)} time=${x.toFixed(2)} ms`),
      ...tail(3), `rtt min/avg/max/mdev = ${[Math.min(...t), avg, Math.max(...t), mdev].map(x => x.toFixed(3)).join('/')} ms`]};
  }
  if (p.fail === 'nohost') return text([head, ...[1, 2, 3].map(i => `From ${p.source} icmp_seq=${i} Destination Host Unreachable`), '', `--- ${target} ping statistics ---`, '3 packets transmitted, 0 received, +3 errors, 100% packet loss, time 2003ms']);
  const last = p.hops.at(-1);
  return text([head, ...(!p.ok && last ? [1, 2, 3].map(i => `From ${last.ip} icmp_seq=${i} Destination Net Unreachable`) : []), ...tail(0)]);
}
// The evpn-practice.txt of the exercise: routed in the routed EVPN exercise, bridged otherwise
const evpnReference = (sim: Sim, node: string) => evpnCommands(sim.lab, node, sim.mode === 'evpn-l3');
function catCommand({sim, d}: Ctx, [file]: string[]): Result{
  if (sim.challenge && (file === 'datahall/fabric.txt' || file === `${LAB_DIR}/fabric.txt`)) return note('challengeReference');
  const files: Record<string, string[] | undefined> = d.role === 'host'
    ? {'/etc/netplan/60-datahall.yaml': (sim.overlay?.members ?? []).filter(m => m.host === d.name)
      .reduce((t, m) => t && overlayNetplan(t, m.hostIface, m.ip, m.gateway), sim.lab.netplan[d.name])?.trimEnd().split('\n')}
    : {[`${LAB_DIR}/fabric.txt`]: sim.lab.commands[d.name], [`${LAB_DIR}/roce-practice.txt`]: sim.lab.practice[d.name], 'datahall/fabric.txt': sim.lab.commands[d.name], 'datahall/roce-practice.txt': sim.lab.practice[d.name],
      [`${LAB_DIR}/evpn-practice.txt`]: evpnReference(sim, d.name), 'datahall/evpn-practice.txt': evpnReference(sim, d.name)};
  const lines = Object.hasOwn(files, file ?? '') ? files[file!] : undefined;
  return lines ? text(lines) : note('noFile', file ?? '');
}

// ---- command grammar ----
type ArgKind = 'iface' | 'neighbor' | 'bgpPrefix' | 'ribPrefix' | 'vni' | 'vrf' | 'vrfPrefix';
interface G {kw?: Record<string, G>; arg?: {kind: ArgKind; next: G}; run?: (c: Ctx, args: string[]) => Result}
const NV: G = {kw: {
  show: {kw: {
    interface: {run: showInterfaces, arg: {kind: 'iface', next: {run: showInterface, kw: {link: {run: showLink}, ip: {kw: {address: {run: showAddress}}},
      router: {kw: {'adaptive-routing': {run: showPortAdaptive}}}, qos: {kw: {roce: {kw: {status: {run: showPortRoce}, counters: {run: showPortRoceCounters}}}}}}}}},
    vrf: {run: c => text(showVrfs(c.sim, c.net, c.d)), arg: {kind: 'vrf', next: {run: showTenantVrf, kw: {evpn: {run: showVrfEvpn}, router: {kw: {
      bgp: {run: showVrfBgp, kw: {'address-family': {kw: {'ipv4-unicast': {kw: {route: {run: showVrfBgpRoutes}}}}}}},
      rib: {kw: {ipv4: {kw: {route: {run: showVrfRib, arg: {kind: 'vrfPrefix', next: {run: showVrfRibRoute}}}}}}}}}}}},
      kw: {default: {kw: {router: {kw: {
      bgp: {kw: {
        neighbor: {run: showNeighbors, arg: {kind: 'neighbor', next: {run: showNeighbor}}},
        'address-family': {kw: {'ipv4-unicast': {kw: {route: {run: showBgpRoutes, arg: {kind: 'bgpPrefix', next: {run: showBgpRoute}}}}},
          'l2vpn-evpn': {kw: {route: {run: c => text(showEvpnRoutes(c.sim, c.net, c.d))}}}}},
      }},
      rib: {kw: {ipv4: {kw: {route: {run: showRib, arg: {kind: 'ribPrefix', next: {run: showRibRoute}}}}}}},
    }}}}}},
    router: {kw: {bgp: {run: showRouterBgp}, 'adaptive-routing': {run: showAdaptive}}},
    qos: {kw: {roce: {run: showRoce}}},
    evpn: {kw: {vni: {run: c => text(showVniList(c.sim, c.net, c.d)), arg: {kind: 'vni', next: {run: (c, [id]) => { const out = showVni(c.sim, c.net, c.d, id!); return out ? text(out) : note('noVni', id); }}}}}},
    bridge: {kw: {domain: {kw: {br_default: {kw: {'vlan-vni-map': {run: c => text(showVlanVniMap(c.d))}, 'mac-table': {run: c => text(showMacTable(c.sim, c.net, c.d, clock(c.now)))}}}}}}},
    system: {run: showSystem},
  }},
  config: {kw: {show: {run: c => text(configYaml(c))}, apply: {}, patch: {}, diff: {}}},
  set: {}, unset: {},
}};
function values(kind: ArgKind, {sim, net, d}: Ctx): string[]{
  if (kind === 'vni') return vniIds(sim, net, d);
  if (kind === 'vrf') return tenantNames(d);
  if (kind === 'vrfPrefix') return [...new Set(tenantNames(d).flatMap(v => tenant(sim, net, d, v)?.rib.map(r => r.prefix) ?? []))];
  return kind === 'iface' ? ifaceNames(d) : kind === 'neighbor' ? net.sessions[d.name]!.map(s => s.iface)
    : kind === 'bgpPrefix' ? [...net.bgp[d.name]!.keys()] : net.rib[d.name]!.map(r => r.prefix);
}
// Keywords may be shortened to any unique prefix, as NVUE allows (`nv sh int`)
function step(g: G, token: string): G | 'ambiguous' | null{
  if (!g.kw) return null;
  if (Object.hasOwn(g.kw, token)) return g.kw[token]!;
  const hits = Object.keys(g.kw).filter(k => k.startsWith(token));
  return hits.length === 1 ? g.kw[hits[0]!]! : hits.length > 1 ? 'ambiguous' : null;
}
// The settings `nv set` and `nv unset` take, for shortening keywords the way the show commands allow. '*' is a value
type Edit = {[k: string]: Edit};
const VALUE: Edit = {'*': {}};
const EDIT: Edit = {
  interface: {'*': {ip: {address: VALUE, vrf: VALUE}, vrf: VALUE, router: {'adaptive-routing': {state: VALUE, enable: VALUE}}, bridge: {domain: {br_default: {access: VALUE}}}}},
  bridge: {domain: {br_default: {vlan: {'*': {vni: VALUE}}}}},
  nve: {vxlan: {source: {address: VALUE}}},
  evpn: {state: VALUE, enable: VALUE},
  vrf: {default: {router: {bgp: {neighbor: {'*': {'remote-as': VALUE, 'address-family': {'l2vpn-evpn': {state: VALUE, enable: VALUE}}}},
    'address-family': {'ipv4-unicast': {redistribute: {connected: {}}}, 'l2vpn-evpn': {state: VALUE, enable: VALUE}}}}},
    '*': {evpn: {vni: VALUE}, router: {bgp: {'address-family': {'ipv4-unicast': {redistribute: {connected: {}}, 'route-export': {'to-evpn': {}}}}}}}},
  router: {bgp: {'autonomous-system': VALUE, 'router-id': VALUE}, 'adaptive-routing': {state: VALUE, enable: VALUE}},
  qos: {roce: {mode: VALUE}},
  system: {hostname: VALUE},
};
const VERBS: Edit = {show: {}, set: EDIT, unset: EDIT, config: {apply: {}, diff: {}, patch: {}, show: {}}};
// Full keywords for a configuration command. A token that is ambiguous or unknown stays as typed, and so does the rest
function expand(tokens: string[]): string[]{
  const out: string[] = [];
  let g: Edit | undefined = VERBS;
  for (const t of tokens){
    const keys: string[] = g ? Object.keys(g) : [];
    const hits = keys.includes(t) ? [t] : keys.filter(k => k !== '*' && k.startsWith(t));
    const word = hits.length === 1 ? hits[0]! : t;
    out.push(word);
    g = g && (hits.length === 1 ? g[word] : keys.includes('*') ? g['*'] : undefined);
  }
  return out;
}
function configure({sim, d, now}: Ctx, typed: string[]): Result | undefined{
  const tokens = expand(typed);
  if (tokens[0] === 'show') return;
  const [verb, ...rest] = tokens;
  const pending = sim.pending[d.name], current = pending ?? d.commands;
  const reference = sim.lab.commands[d.name];
  const command = tokens.join(' ');
  const practice = sim.lab.practice[d.name] ?? [];
  const file = command === `config patch ${LAB_DIR}/fabric.txt` ? reference : command === `config patch ${LAB_DIR}/roce-practice.txt` ? practice
    : command === `config patch ${LAB_DIR}/evpn-practice.txt` ? evpnReference(sim, d.name) : undefined;
  if (verb === 'set' || verb === 'unset' || file){
    if (sim.challenge && file === reference) return note('challengeReference');
    // The only patch source is the immutable, generated answer key. No shell or filesystem access.
    let candidate: string[] | null = current;
    const paths = file ? file.map(line => line.slice('nv set '.length)) : [rest.join(' ')];
    for (const path of paths){
      candidate = editCommands(d, reference, candidate, verb === 'unset', path) ?? editRoce(practice, candidate, verb === 'unset', path)
        ?? editEvpn(d, sim.lab, candidate, verb === 'unset', path);
      if (!candidate) return note('invalidEdit', path);
    }
    if (!configDiff(current, candidate).length) return note('unchanged', d.name);
    const next = {...sim, pending: {...sim.pending}};
    if (configDiff(d.commands, candidate).length) next.pending[d.name] = candidate;
    else delete next.pending[d.name];
    return {...note(next.pending[d.name] ? 'staged' : 'noPending', d.name), next};
  }
  if (command === 'config patch') return {out: [`  ${LAB_DIR}/fabric.txt`, `  ${LAB_DIR}/roce-practice.txt`, `  ${LAB_DIR}/evpn-practice.txt`], note: {key: 'incomplete', arg: 'nv config patch'}};
  if (command === 'config diff') return pending ? text(configDiff(d.commands, pending)) : note('noPending', d.name);
  if (command === 'config show --pending -o commands') return text(commandView(sim, current));
  if (command === 'config apply' || command === 'config apply -y'){
    if (!pending) return note('noPending', d.name);
    const next = {...sim, pending: {...sim.pending}, devices: {...sim.devices, [d.name]: configuredDevice(d, pending, now)}};
    delete next.pending[d.name];
    return {...note('applied', d.name), next};
  }
}

function nv(c: Ctx, tokens: string[]): Result{
  const edit = configure(c, tokens);
  if (edit) return edit;
  const commands = tokens.includes('commands') && tokens.some(t => t === '-o' || t === '--output');
  const words = tokens.filter((t, i) => !t.startsWith('-') && !(tokens[i - 1] === '-o' || tokens[i - 1] === '--output'));
  let g = NV;
  const args: string[] = [];
  for (const t of words){
    const next = step(g, t);
    if (next === 'ambiguous') return {out: ['Error: Ambiguous Command:', ...Object.keys(g.kw!).filter(k => k.startsWith(t)).map(k => `  ${k}`)], note: {key: 'ambiguous', arg: t}};
    if (next) g = next;
    else if (g.arg){ args.push(t); g = g.arg.next; }
    else return note('unsupported', ['nv', ...tokens].join(' '));
  }
  if (tokens.some(t => t.startsWith('-')) && !commands) return note('unsupported', ['nv', ...tokens].join(' '));
  if (commands) return g === NV.kw!.config!.kw!.show ? text(commandView(c.sim, c.d.commands)) : note('unsupported', ['nv', ...tokens].join(' '));
  if (!g.run) return {out: [...Object.keys(g.kw ?? {}), ...(g.arg ? [`<${g.arg.kind === 'iface' ? 'interface' : g.arg.kind === 'neighbor' ? 'neighbor' : g.arg.kind === 'vni' ? 'vni' : g.arg.kind === 'vrf' ? 'vrf' : 'prefix'}>`] : [])].map(k => `  ${k}`), note: {key: 'incomplete', arg: ['nv', ...words].join(' ')}};
  return g.run(c, args);
}

export const HELP: Record<'switch' | 'host', string[]> = {
  switch: ['nv show interface', 'nv show interface <interface>', 'nv show interface <interface> link', 'nv show interface <interface> ip address',
    'nv show vrf default router bgp neighbor', 'nv show vrf default router bgp neighbor <interface>',
    'nv show vrf default router bgp address-family ipv4-unicast route', 'nv show vrf default router bgp address-family ipv4-unicast route <prefix>',
    'nv show vrf default router rib ipv4 route', 'nv show vrf default router rib ipv4 route <prefix>', 'nv show router bgp', 'nv show system',
    'nv show qos roce', 'nv show router adaptive-routing', 'nv show interface <interface> router adaptive-routing',
    'nv show interface <interface> qos roce status', 'nv show interface <interface> qos roce counters',
    'nv show evpn vni', 'nv show bridge domain br_default vlan-vni-map', 'nv show bridge domain br_default mac-table', 'nv show vrf default router bgp address-family l2vpn-evpn route',
    'nv show vrf', 'nv show vrf <vrf>', 'nv show vrf <vrf> evpn', 'nv show vrf <vrf> router bgp', 'nv show vrf <vrf> router bgp address-family ipv4-unicast route',
    'nv show vrf <vrf> router rib ipv4 route', 'nv show vrf <vrf> router rib ipv4 route <prefix>', 'ip route show vrf <vrf>',
    'nv config show', 'nv config show -o commands', 'nv config show --pending -o commands',
    'nv set <setting>', 'nv unset <setting>', 'nv config diff', 'nv config apply', `nv config patch ${LAB_DIR}/fabric.txt`, `nv config patch ${LAB_DIR}/roce-practice.txt`, `nv config patch ${LAB_DIR}/evpn-practice.txt`,
    `cat ${LAB_DIR}/fabric.txt`, `cat ${LAB_DIR}/roce-practice.txt`, `cat ${LAB_DIR}/evpn-practice.txt`,
    'ip addr', 'ip -br addr', 'ip route', 'ping <address or device>', 'traceroute <address or device>', 'hostname', 'clear'],
  host: ['ip addr', 'ip -br addr', 'ip route', 'ping <address or device>', 'ping -I <interface> <address or device>', 'traceroute <address or device>',
    'cat /etc/netplan/60-datahall.yaml', 'hostname', 'clear'],
};
const SHELL = ['cat', 'clear', 'help', 'hostname', 'ip', 'ping', 'traceroute'];

// The switch prompt is in the management VRF, so the wrapper announces that ping and traceroute run in the default VRF
const vrfWrapper = (d: SimDevice, r: Result): Result => d.role === 'host' || !r.out.length ? r
  : {...r, out: [`vrf-wrapper.sh: switching to vrf "default"; use '--no-vrf-switch' to disable`, ...r.out]};

export function run(sim: Sim, net: Net, node: string, line: string, now: number): Result{
  const d = sim.devices[node];
  let tokens = line.trim().split(/\s+/).filter(Boolean);
  if (tokens[0] === 'sudo') tokens = tokens.slice(1);
  if (!d || !tokens.length) return {out: []};
  const c: Ctx = {sim, net, d, now}, [cmd, ...args] = tokens;
  switch (cmd){
    case 'nv': return d.role === 'host' ? text(['nv: command not found']) : nv(c, args);
    case 'ip': return ipCommand(c, args);
    case 'ping': return vrfWrapper(d, pingCommand(c, args, false));
    case 'traceroute': return vrfWrapper(d, pingCommand(c, args, true));
    case 'cat': return catCommand(c, args);
    case 'hostname': return text([d.name]);
    case 'clear': return {out: [], clear: true};
    case 'help': case '?': {
      const lines = HELP[d.role === 'host' ? 'host' : 'switch'].filter(h => !sim.challenge || !h.endsWith('/fabric.txt'));
      return {out: lines.map(h => `  ${h}`), note: {key: 'help', arg: ''}};
    }
    default: return note('unsupported', line.trim());
  }
}

// Tab completion: the completed line when there is one choice (or a longer common prefix), otherwise the choices
export function complete(sim: Sim, net: Net, node: string, line: string): {line: string; options: string[]}{
  const d = sim.devices[node];
  if (!d) return {line, options: []};
  const tokens = line.trimStart().split(/\s+/), last = tokens.pop() ?? '', c: Ctx = {sim, net, d, now: 0};
  let options: string[] = [];
  if (!tokens.length) options = [...SHELL, ...(d.role === 'host' ? [] : ['nv'])];
  else if (tokens[0] === 'nv' && d.role !== 'host' && ['set', 'unset'].includes(expand(tokens.slice(1))[0]!))
    options = editOptions([...sim.lab.commands[node]!, ...(sim.lab.practice[node] ?? []), ...evpnReference(sim, node)], expand(tokens.slice(1)));
  else if (['nv', ...expand(tokens.slice(1))].join(' ') === 'nv config patch' && d.role !== 'host') options = [`${LAB_DIR}/fabric.txt`, `${LAB_DIR}/roce-practice.txt`, `${LAB_DIR}/evpn-practice.txt`];
  else if (tokens[0] === 'nv' && d.role !== 'host'){
    let g: G | null = NV;
    for (const t of tokens.slice(1)){
      const next: G | 'ambiguous' | null = step(g!, t);
      g = next === 'ambiguous' ? null : next ?? g!.arg?.next ?? null;
      if (!g) break;
    }
    if (g) options = [...Object.keys(g.kw ?? {}), ...(g.arg ? values(g.arg.kind, c) : [])];
  } else if (tokens[0] === 'cat') options = d.role === 'host' ? ['/etc/netplan/60-datahall.yaml'] : [`${LAB_DIR}/fabric.txt`, `${LAB_DIR}/roce-practice.txt`, `${LAB_DIR}/evpn-practice.txt`];
  else if (tokens[0] === 'ping' || tokens[0] === 'traceroute') options = tokens.at(-1) === '-I' ? d.ports.map(p => p.name) : sim.names.filter(n => n !== node);
  else if (tokens[0] === 'ip') options = ['addr', 'link', 'route'];
  // A challenge keeps `nv config patch` out of the suggestions altogether
  if (sim.challenge) options = options.filter(o => o !== 'patch' && !o.endsWith('/fabric.txt') && !(tokens[2] === 'patch' && o.endsWith('.txt')));
  options = options.filter(o => o.startsWith(last)).sort();
  if (!options.length) return {line, options: []};
  let common = options[0]!;
  for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
  const head = [...tokens, ''].join(' ');
  return options.length === 1 ? {line: head + common + ' ', options: []} : {line: head + (common.length > last.length ? common : last), options: common.length > last.length ? [] : options};
}

export const prompt = (d: SimDevice): string => d.role === 'host' ? `ubuntu@${d.name}:~$` : `cumulus@${d.name}:mgmt:~$`;
