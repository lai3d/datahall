// A minimal EVPN layer for the practice lab: one layer-2 VNI stretched between leaves over the BGP underlay.
// The GPU back-end itself is routed and needs none of this. The overlay exists to practice the EVPN commands, on one
// NIC per host that the exercise moves from its /31 into a shared subnet. No MLAG, multihoming, symmetric routing or
// layer-3 VNI. Pure functions over the applied switch configuration and the solved underlay
import type {Lab} from './lab-export.ts';
import {overlayMacs, table, trace, type Net, type Sim, type SimDevice} from './lab-sim.ts';

export interface EvpnConf {
  access: Record<string, number>;          // port → access VLAN on br_default
  vni: Record<number, number>;             // VLAN → VNI
  source?: string;                         // nve vxlan source address
  enabled: boolean;                        // evpn state
  af: boolean;                             // l2vpn-evpn address family for the BGP instance
  neighbors: Set<string>;                  // neighbors with l2vpn-evpn activated
}
export interface OverlayMember {host: string; hostIface: string; leaf: string; leafIface: string; ip: string}
export interface Overlay {vlan: number; vni: number; subnet: string; members: OverlayMember[]}

export const BRIDGE = 'br_default', VXLAN = 'vxlan48';
const ON = '(?:state (enabled|disabled)|enable (on|off))';
const AF = 'vrf default router bgp address-family l2vpn-evpn';
const RULES = {
  access: new RegExp(`^interface (\\S+) bridge domain ${BRIDGE} access (\\d+)$`),
  vni: new RegExp(`^bridge domain ${BRIDGE} vlan (\\d+) vni (\\d+)$`),
  source: /^nve vxlan source address (\d{1,3}(?:\.\d{1,3}){3})$/,
  evpn: new RegExp(`^evpn ${ON}$`),
  af: new RegExp(`^${AF} ${ON}$`),
  neighbor: new RegExp(`^vrf default router bgp neighbor (\\S+) address-family l2vpn-evpn ${ON}$`),
};
const on = (m: RegExpExecArray, i: number) => m[i] === 'enabled' || m[i + 1] === 'on';

// One command of the overlay vocabulary into the device. Returns false for anything else
export function applyEvpn(d: SimDevice, path: string): boolean{
  const c = d.evpn ??= {access: {}, vni: {}, enabled: false, af: false, neighbors: new Set()};
  let m: RegExpExecArray | null;
  if ((m = RULES.access.exec(path))){ c.access[m[1]!] = +m[2]!; d.configured.add(m[1]!); }
  else if ((m = RULES.vni.exec(path))) c.vni[+m[1]!] = +m[2]!;
  else if ((m = RULES.source.exec(path))) c.source = m[1]!;
  else if ((m = RULES.evpn.exec(path))) c.enabled = on(m, 1);
  else if ((m = RULES.af.exec(path))) c.af = on(m, 1);
  else if ((m = RULES.neighbor.exec(path))){ if (on(m, 2)) c.neighbors.add(m[1]!); }
  else return false;
  return true;
}

// ---- the plan: which NIC of each host joins the overlay, and the commands that build it ----
// Host n uses its n-th NIC, so two hosts land on different leaves and their traffic has to cross the VXLAN tunnel
export function overlayPlan(lab: Lab): Overlay{
  const hosts = lab.nodes.filter(n => n.role === 'host');
  const members = hosts.flatMap((h, i): OverlayMember[] => {
    const links = lab.links.filter(l => l.kind !== 'trunk' && (l.a.node === h.name || l.b.node === h.name));
    const l = links[i % Math.max(1, links.length)];
    if (!l) return [];
    const [mine, theirs] = l.a.node === h.name ? [l.a, l.b] : [l.b, l.a];
    return [{host: h.name, hostIface: mine.iface, leaf: theirs.node, leafIface: theirs.iface, ip: `172.16.10.${11 + i}/24`}];
  });
  return {vlan: 10, vni: 10, subnet: '172.16.10.0/24', members};
}
const form = (lab: Lab): string => Object.values(lab.practice).flat().some(l => l.endsWith(' enable on')) ? 'enable on' : 'state enabled';
// The reference commands for one switch, shown as evpn-practice.txt. Leaves with a member port build the VTEP;
// every switch carries the EVPN address family so the spines can pass the routes along
export function evpnCommands(lab: Lab, node: string): string[]{
  const n = lab.nodes.find(x => x.name === node);
  if (!n || n.role === 'host') return [];
  const plan = overlayPlan(lab), f = form(lab), mine = plan.members.filter(m => m.leaf === node);
  const uplinks = (lab.commands[node] ?? []).flatMap(l => /^nv set vrf default router bgp neighbor (\S+) remote-as /.exec(l)?.[1] ?? []);
  return [
    ...mine.map(m => `nv set interface ${m.leafIface} bridge domain ${BRIDGE} access ${plan.vlan}`),
    ...(mine.length ? [`nv set bridge domain ${BRIDGE} vlan ${plan.vlan} vni ${plan.vni}`, `nv set nve vxlan source address ${n.loopback}`, `nv set evpn ${f}`] : []),
    `nv set ${AF} ${f}`,
    ...uplinks.map(u => `nv set vrf default router bgp neighbor ${u} address-family l2vpn-evpn ${f}`),
  ];
}
// The exercise starts with the overlay built except for one fault. Each case breaks a different piece, on one switch,
// so the same checks (VNI active, remote VTEP seen, routes received, MAC learned) lead to a different place each time
export type EvpnFault = 'vni' | 'source' | 'neighbors' | 'access' | 'disabled';
export const EVPN_CASES: EvpnFault[] = ['vni', 'neighbors', 'access', 'source', 'disabled'];
export function evpnFault(lab: Lab, variant = 0): {kind: EvpnFault; leaf: string} | undefined{
  const plan = overlayPlan(lab), [first] = plan.members, other = plan.members.find(m => m.leaf !== first?.leaf);
  const kind = EVPN_CASES[((variant % EVPN_CASES.length) + EVPN_CASES.length) % EVPN_CASES.length]!;
  // Faults alternate between the two leaves, so the broken switch is not always the same one
  return first && other && {kind, leaf: kind === 'access' || kind === 'disabled' ? first.leaf : other.leaf};
}
function broken(lab: Lab, kind: EvpnFault, lines: string[]): string[]{
  const plan = overlayPlan(lab), swap = (l: string, value: string | number) => l.replace(/\S+$/, String(value));
  // An address in the loopback range that no switch holds
  const stray = `10.255.1.${lab.nodes.length + 100}`;
  return lines.flatMap(l => {
    if (kind === 'vni' && l.includes(` vlan ${plan.vlan} vni `)) return [swap(l, plan.vni + 10)];
    if (kind === 'access' && l.includes(` bridge domain ${BRIDGE} access `)) return [swap(l, plan.vlan + 10)];
    if (kind === 'source' && l.startsWith('nv set nve vxlan source address ')) return [swap(l, stray)];
    if (kind === 'neighbors' && / neighbor \S+ address-family l2vpn-evpn /.test(l)) return [];
    if (kind === 'disabled' && l.startsWith('nv set evpn ')) return [];
    return [l];
  });
}
export function evpnStart(lab: Lab, node: string, variant = 0): string[]{
  const plan = overlayPlan(lab), fault = evpnFault(lab, variant);
  const ports = new Set(plan.members.filter(m => m.leaf === node).map(m => m.leafIface));
  // A bridge port carries no address: the member port gives up its /31
  const fabric = (lab.commands[node] ?? []).map(l => { const m = /^nv set interface (\S+) ip address /.exec(l); return m && ports.has(m[1]!) ? `nv set interface ${m[1]}` : l; });
  const planned = evpnCommands(lab, node), overlay = fault?.leaf === node ? broken(lab, fault.kind, planned) : planned;
  return [...fabric.filter(l => !overlay.some(o => o.startsWith(l + ' '))), ...overlay];
}
// The host's netplan file with its overlay NIC moved into the shared subnet: one address, no routes of its own
export function overlayNetplan(text: string, iface: string, ip: string): string{
  const lines = text.split('\n'), at = lines.indexOf(`    ${iface}:`);
  if (at < 0) return text;
  let end = at + 1;
  while (end < lines.length && /^ {5,}/.test(lines[end]!)) end++;
  return [...lines.slice(0, at + 1), `      addresses: [${ip}]`, ...lines.slice(end)].join('\n');
}

// ---- edits ----
const within = (path: string, n: number, lo: number, hi: number) => { const v = +path.split(' ').at(n)!; return v >= lo && v <= hi; };
// Like editCommands, for the overlay vocabulary. VLAN, VNI and source address are free, so a wrong value can be practiced;
// ports are limited to those that exist, and on/off takes the spelling this lab's image uses
export function editEvpn(d: SimDevice, lab: Lab, current: string[], unset: boolean, path: string): string[] | null{
  const line = 'nv set ' + path;
  const mine = (l: string) => Object.values(RULES).some(r => r.test(l.slice('nv set '.length)));
  if (unset){
    // Any prefix of an overlay setting removes what is below it
    const head = ['interface', 'bridge', 'nve', 'evpn', 'vrf'].includes(path.split(' ')[0]!) && path.length > 3;
    const gone = current.filter(l => mine(l) && (l === line || l.startsWith(line + ' ')));
    if (!gone.length) return head && /(bridge|nve|evpn|l2vpn-evpn)/.test(path) ? current : null;
    return current.filter(l => !gone.includes(l));
  }
  const put = (key: string) => current.includes(line) ? current : [...current.filter(l => !l.startsWith(`nv set ${key} `)), line];
  const f = form(lab).split(' ')[0]!;
  const spelled = (m: RegExpExecArray, i: number) => (f === 'state') === (m[i] !== undefined);
  let m: RegExpExecArray | null;
  if ((m = RULES.access.exec(path))){
    const port = d.ports.find(p => p.name === m![1]);
    if (!port || lab.nodes.find(n => n.name === port.peer.node)?.role !== 'host' || !within(path, -1, 1, 4094)) return null;
    return put(`interface ${m[1]} bridge domain ${BRIDGE} access`);
  }
  if ((m = RULES.vni.exec(path))) return within(path, 4, 1, 4094) && within(path, -1, 1, 16777215) ? put(`bridge domain ${BRIDGE} vlan ${m[1]} vni`) : null;
  if ((m = RULES.source.exec(path))) return m[1]!.split('.').every(p => +p < 256) ? put('nve vxlan source address') : null;
  if ((m = RULES.evpn.exec(path))) return spelled(m, 1) ? put('evpn') : null;
  if ((m = RULES.af.exec(path))) return spelled(m, 1) ? put(AF) : null;
  if ((m = RULES.neighbor.exec(path))){
    if (!(lab.commands[d.name] ?? []).some(l => l.startsWith(`nv set vrf default router bgp neighbor ${m![1]} `)) || !spelled(m, 2)) return null;
    return put(`vrf default router bgp neighbor ${m[1]} address-family l2vpn-evpn`);
  }
  return null;
}

// ---- derived overlay state ----
interface Mac {mac: string; ip: string; vlan: number; iface: string}
export interface VniState {vni: number; vlan: number; local: Mac[]; remote: {vtep: string; node: string; macs: Mac[]}[]}
interface State {vnis: Record<string, VniState[]>; routes: Record<string, {route: string; rd: string; type: number; paths: number; node: string}[]>}
const cache = new WeakMap<Net, State>();

const switches = (sim: Sim) => Object.values(sim.devices).filter(d => d.role !== 'host');
const owns = (d: SimDevice, ip: string | undefined) => !!ip && Object.values(d.addresses).flat().some(a => a.split('/')[0] === ip);
// A leaf originates EVPN routes once EVPN, the address family and a tunnel source it really holds are all in place
const originates = (d: SimDevice) => !!d.evpn?.enabled && d.evpn.af && owns(d, d.evpn.source);
function localMacs(sim: Sim, net: Net, d: SimDevice, vlan: number): Mac[]{
  return (sim.overlay?.members ?? []).flatMap(m => {
    if (m.leaf !== d.name || d.evpn?.access[m.leafIface] !== vlan || d.addresses[m.leafIface] || !net.portUp[d.name]![m.leafIface]) return [];
    return [{mac: sim.devices[m.host]!.ports.find(p => p.name === m.hostIface)!.mac, ip: m.ip.split('/')[0]!, vlan, iface: m.leafIface}];
  });
}
export function evpnState(sim: Sim, net: Net): State{
  const hit = cache.get(net);
  if (hit) return hit;
  const all = switches(sim);
  // EVPN routes travel over established sessions that both ends activated for l2vpn-evpn
  const carries = (d: SimDevice, iface: string) => !!d.evpn?.af && d.evpn.neighbors.has(iface);
  const edges = (d: SimDevice) => net.sessions[d.name]!.filter(s => s.up && carries(d, s.iface)).flatMap(s => {
    const peer = sim.devices[s.peer]!, back = d.ports.find(p => p.name === s.iface)!.peer.iface;
    return carries(peer, back) ? [peer] : [];
  });
  const reach = (from: SimDevice) => {
    const seen = new Set([from.name]), queue = [from];
    for (let d = queue.shift(); d; d = queue.shift()) for (const p of edges(d)) if (!seen.has(p.name)){ seen.add(p.name); queue.push(p); }
    return seen;
  };
  const own = (d: SimDevice): VniState[] => Object.entries(d.evpn?.vni ?? {}).map(([vlan, vni]) => ({vni, vlan: +vlan, local: localMacs(sim, net, d, +vlan), remote: []}));
  const vnis: State['vnis'] = {}, routes: State['routes'] = {};
  for (const d of all) vnis[d.name] = originates(d) ? own(d) : [];
  const adverts = (d: SimDevice) => vnis[d.name]!.flatMap((v, i) => {
    const rd = `${d.routerId ?? d.evpn!.source}:${i + 2}`;
    return [...v.local.flatMap(m => [{route: `[${rd}]:[2]:[0]:[${m.mac}]`, rd, type: 2, node: d.name}, {route: `[${rd}]:[2]:[0]:[${m.mac}]:[${m.ip}]`, rd, type: 2, node: d.name}]),
      {route: `[${rd}]:[3]:[0]:[${d.evpn!.source}]`, rd, type: 3, node: d.name}];
  });
  for (const d of all){
    const seen = reach(d), peers = all.filter(p => p !== d && seen.has(p.name));
    for (const v of vnis[d.name]!) v.remote = peers.flatMap(p => {
      const theirs = vnis[p.name]!.filter(x => x.vni === v.vni);
      return theirs.length ? [{vtep: p.evpn!.source!, node: p.name, macs: theirs.flatMap(x => x.local.map(m => ({...m, vlan: v.vlan, iface: VXLAN})))}] : [];
    });
    // A switch holds its own routes and those of every switch it can hear, one path per neighbor that relays them
    // (a neighbor hands over its own routes once; a switch two hops away is heard through every neighbor they share)
    const via = (p: SimDevice) => edges(d).includes(p) ? 1 : Math.max(1, edges(d).filter(n => edges(n).includes(p)).length);
    routes[d.name] = [...adverts(d).map(r => ({...r, paths: 1})), ...peers.flatMap(p => adverts(p).map(r => ({...r, paths: via(p)})))]
      .sort((a, b) => a.route.localeCompare(b.route, 'en', {numeric: true}));
  }
  const state = {vnis, routes};
  cache.set(net, state);
  return state;
}

// The l2vpn-evpn row of a neighbor: null when the address family is not activated on it. Counted like the IPv4 row:
// a route goes to a neighbor unless the underlay path to its originator already crosses that neighbor's AS, and arrives
// unless it crosses this switch's own AS
export function evpnPrefixes(sim: Sim, net: Net, d: SimDevice, iface: string): {up: boolean; sent: number; received: number} | null{
  if (!d.evpn?.af || !d.evpn.neighbors.has(iface)) return null;
  const s = net.sessions[d.name]!.find(x => x.iface === iface), peer = s && sim.devices[s.peer];
  const back = d.ports.find(p => p.name === iface)?.peer.iface;
  if (!s?.up || !peer?.evpn?.af || !peer.evpn.neighbors.has(back!)) return {up: false, sent: 0, received: 0};
  const routes = evpnState(sim, net).routes;
  const path = (at: SimDevice, origin: string) => origin === at.name ? []
    : net.bgp[at.name]!.get(`${sim.devices[origin]!.evpn!.source}/32`)?.find(x => x.best)?.asPath ?? [];
  const sent = routes[d.name]!.filter(r => !path(d, r.node).includes(peer.asn!)).length;
  const received = routes[peer.name]!.filter(r => r.node !== d.name && !path(peer, r.node).includes(d.asn!)).length;
  return {up: true, sent, received};
}

// Whether a frame from a host's overlay NIC reaches the host that holds `dst`. Returns the destination node, or null
export function overlayReach(sim: Sim, net: Net, host: string, iface: string, dst: string): string | null{
  const a = sim.overlay?.members.find(m => m.host === host && m.hostIface === iface);
  const b = sim.overlay?.members.find(m => m.ip.split('/')[0] === dst && m.host !== host);
  if (!a || !b) return null;
  const st = evpnState(sim, net), A = sim.devices[a.leaf]!, B = sim.devices[b.leaf]!;
  const vlan = (d: SimDevice, m: OverlayMember) => net.portUp[d.name]![m.leafIface] && !d.addresses[m.leafIface] ? d.evpn?.access[m.leafIface] : undefined;
  const va = vlan(A, a), vb = vlan(B, b);
  if (va === undefined || vb === undefined) return null;
  if (A === B) return va === vb ? b.host : null;
  const x = st.vnis[A.name]!.find(v => v.vlan === va), y = st.vnis[B.name]!.find(v => v.vlan === vb);
  if (!x || !y || x.vni !== y.vni || !x.remote.some(r => r.node === B.name) || !y.remote.some(r => r.node === A.name)) return null;
  // The tunnel itself: each VTEP needs a route to the other's source address
  return trace(sim, net, A.name, B.evpn!.source!).ok && trace(sim, net, B.name, A.evpn!.source!).ok ? b.host : null;
}
// The exercise is complete when the first two overlay hosts reach each other
export function checkEvpn(sim: Sim, net: Net){
  const [a, b] = sim.overlay?.members ?? [];
  if (!a || !b) return {complete: false};
  const ip = (m: OverlayMember) => m.ip.split('/')[0]!;
  const complete = overlayReach(sim, net, a.host, a.hostIface, ip(b)) === b.host && overlayReach(sim, net, b.host, b.hostIface, ip(a)) === a.host;
  return {complete, from: a.host, to: b.host, dst: ip(b), leaves: [a.leaf, b.leaf], round: (sim.variant ?? 0) % EVPN_CASES.length + 1, rounds: EVPN_CASES.length};
}

// ---- show output, in the layouts of the Cumulus Linux 5.16 EVPN troubleshooting page ----
const wide = (rows: [string, string?][]): string[] => table(['', 'operational', 'applied', 'pending'], rows.map(r => [r[0], r[1] ?? '', '', '']));
export function showVniList(sim: Sim, net: Net, d: SimDevice): string[]{
  const rows = evpnState(sim, net).vnis[d.name]!.map(v => {
    const macs = v.local.length + v.remote.reduce((n, r) => n + r.macs.length, 0);
    return [String(v.vni), String(macs), String(macs), String(v.remote.length), 'default', BRIDGE, String(v.vlan)];
  });
  return ['NumMacs - Number of MACs (local and remote) known for this VNI, NumArps - Number', 'of ARPs (IPv4 and IPv6, local and remote) known for this VNI',
    ', NumRemVteps - Number of Remote Vteps, Bridge - Bridge to which the vni', 'belongs, Vlan - VLAN assoicated to MAC',
    ...table(['VNI', 'NumMacs', 'NumArps', 'NumRemVteps', 'TenantVrf', 'Bridge', 'Vlan'], rows)];
}
export function showVni(sim: Sim, net: Net, d: SimDevice, id: string): string[] | null{
  const v = evpnState(sim, net).vnis[d.name]!.find(x => String(x.vni) === id);
  if (!v) return null;
  const macs = v.local.length + v.remote.reduce((n, r) => n + r.macs.length, 0);
  return wide([['route-advertise'], ['  svi-ip', 'disabled'], ['  default-gateway', 'disabled'], ['route-target'], ['  [both]', `${d.asn ?? 0}:${v.vni}`],
    ...v.remote.map((r): [string, string] => ['[remote-vtep]', r.vtep]), ['vlan', String(v.vlan)], ['bridge-domain', BRIDGE], ['tenant-vrf', 'default'],
    ['vxlan-interface', VXLAN], ['mac-count', String(macs)], ['host-count', String(macs)], ['remote-vtep-count', String(v.remote.length)], ['local-vtep', d.evpn!.source!]]);
}
export const vniIds = (sim: Sim, net: Net, d: SimDevice): string[] => evpnState(sim, net).vnis[d.name]!.map(v => String(v.vni));
export function showVlanVniMap(d: SimDevice): string[]{
  const rows = Object.entries(d.evpn?.vni ?? {}).map(([vlan, vni]) => `      ${vlan.padEnd(12)}${vni}`);
  return ['vlan-vni-offset: 0', '      VLAN        VNI', '      ----        -------', ...rows];
}
export function showMacTable(sim: Sim, net: Net, d: SimDevice, age: string): string[]{
  const st = evpnState(sim, net).vnis[d.name]!, own = overlayMacs(d);
  // The bridge learns the hosts on its access ports whether or not their VLAN has a VNI
  const access = Object.keys(d.evpn?.access ?? {}).sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
  const local = [...new Set(Object.values(d.evpn?.access ?? {}))].sort((a, b) => a - b).flatMap(vlan => localMacs(sim, net, d, vlan));
  // Besides what it learns, the bridge holds its own addresses: each member port's, the VXLAN device's and its own, on VLAN 1 and untagged
  const mine = (mac: string | undefined, iface: string, vlan = '') => mac ? [[mac, vlan, iface, '', '', 'permanent']] : [];
  const rows = [
    ...access.flatMap(p => mine(d.ports.find(x => x.name === p)?.mac, p)),
    ...mine(own[VXLAN], VXLAN),
    ...local.map(m => [m.mac, String(m.vlan), m.iface, '', '', '']),
    ...st.flatMap(v => v.remote.flatMap(r => r.macs.map(m => [m.mac, String(m.vlan), VXLAN, '', '', 'extern_learn']))),
    ...st.flatMap(v => v.remote.map(r => ['00:00:00:00:00:00', '', VXLAN, r.vtep, String(v.vni), 'permanent'])),
    ...mine(own[BRIDGE], BRIDGE, '1'), ...mine(own[BRIDGE], BRIDGE),
  ].map((r, i) => [String(i + 1), ...r, age, age]);
  return table(['entry-id', 'MAC address', 'vlan', 'interface', 'remote-dst', 'src-vni', 'entry-type', 'last-update', 'age'], rows);
}
export function showEvpnRoutes(sim: Sim, net: Net, d: SimDevice): string[]{
  const rows = evpnState(sim, net).routes[d.name]!.map(r => [r.route, r.rd, String(r.type), String(r.paths)]);
  return ['PathCnt - number of L2VPN EVPN per (RD, route-type) paths', ...table(['Route', 'rd', 'route-type', 'PathCnt'], rows)];
}
// The sections of `nv config show` this layer adds, keyed by where they belong in the YAML
export function evpnYaml(d: SimDevice){
  const c = d.evpn, word = (line: string | undefined) => { const t = line?.split(' ').slice(-2); return t ? `${t[0]}: ${t[1]}` : undefined; };
  const find = (key: string) => word(d.commands.find(l => l.startsWith(`nv set ${key} `)));
  const vlans = Object.entries(c?.vni ?? {});
  return {
    port: (name: string) => c?.access[name] !== undefined ? ['        bridge:', '          domain:', `            ${BRIDGE}:`, `              access: ${c.access[name]}`] : [],
    bridge: vlans.length ? ['    bridge:', '      domain:', `        ${BRIDGE}:`, '          vlan:', ...vlans.flatMap(([vlan, vni]) => [`            '${vlan}':`, '              vni:', `                '${vni}': {}`])] : [],
    evpn: find('evpn') ? ['    evpn:', `      ${find('evpn')}`] : [],
    nve: c?.source ? ['    nve:', '      vxlan:', '        source:', `          address: ${c.source}`] : [],
    af: find(AF) ? ['              l2vpn-evpn:', `                ${find(AF)}`] : [],
    neighbor: (name: string) => { const s = find(`vrf default router bgp neighbor ${name} address-family l2vpn-evpn`); return s ? ['                address-family:', '                  l2vpn-evpn:', `                    ${s}`] : []; },
  };
}
