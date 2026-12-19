// EVPN for the practice lab: layer-2 VNIs stretched between leaves over the BGP underlay (the `evpn` exercise) and
// symmetric routing between two such VNIs through one tenant VRF and its layer-3 VNI (the `evpn-l3` exercise).
// The GPU back-end itself is routed and needs none of this. The overlay exists to practice the EVPN commands, on one NIC
// per host that the exercise moves from its /31 into an overlay subnet. No MLAG, multihoming, VRR, centralized routing
// or ARP suppression; hosts are always known to their leaf. Pure functions over the applied switch configuration and the
// solved underlay
import type {Lab} from './lab-export.ts';
import {bare, cidr, netOf, overlayMacs, ping, table, trace, type Net, type Route, type Sim, type SimDevice} from './lab-sim.ts';

export interface EvpnConf {
  access: Record<string, number>;          // port → access VLAN on br_default
  vni: Record<number, number>;             // VLAN → VNI
  source?: string;                         // nve vxlan source address
  enabled: boolean;                        // evpn state
  af: boolean;                             // l2vpn-evpn address family for the BGP instance
  neighbors: Set<string>;                  // neighbors with l2vpn-evpn activated
  svi: Record<number, {address?: string; vrf?: string}>;              // VLAN → its SVI, interface vlanN
  l3vni: Record<string, number>;                                      // tenant VRF → layer-3 VNI
  tenant: Record<string, {redistribute: boolean; export: boolean}>;   // tenant VRF → its BGP address family settings
}
export interface OverlayMember {host: string; hostIface: string; leaf: string; leafIface: string; ip: string; vlan: number; gateway?: string}
export interface Overlay {vlan: number; vni: number; subnet: string; members: OverlayMember[]; vrf?: {name: string; vni: number}}

export const BRIDGE = 'br_default', VXLAN = 'vxlan48';
// What NVUE builds for a layer-3 VNI: a second bridge, its own VXLAN device and an SVI on an automatic VLAN. Cumulus VX
// 5.12.1 picked VLAN 3159 for VNI 4001, the value the 5.16 inter-subnet routing page also uses as its example
export const L3_BRIDGE = 'br_l3vni', L3_VXLAN = 'vxlan99', L3_VLAN = 3159, L3_SVI = `vlan${L3_VLAN}_l3`;
export const TENANT = {name: 'RED', vni: 4001};
const ON = '(?:state (enabled|disabled)|enable (on|off))';
const AF = 'vrf default router bgp address-family l2vpn-evpn';
const TENANT_AF = 'router bgp address-family ipv4-unicast';
const RULES = {
  access: new RegExp(`^interface (\\S+) bridge domain ${BRIDGE} access (\\d+)$`),
  vni: new RegExp(`^bridge domain ${BRIDGE} vlan (\\d+) vni (\\d+)$`),
  source: /^nve vxlan source address (\d{1,3}(?:\.\d{1,3}){3})$/,
  evpn: new RegExp(`^evpn ${ON}$`),
  af: new RegExp(`^${AF} ${ON}$`),
  neighbor: new RegExp(`^vrf default router bgp neighbor (\\S+) address-family l2vpn-evpn ${ON}$`),
  svi: /^interface vlan(\d+) ip address (\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2})$/,
  // Releases before 5.15 put the VRF under `ip`, as they spell on/off `enable on`
  sviVrf: /^interface vlan(\d+) (ip )?vrf ([A-Za-z][\w-]{0,14})$/,
  l3vni: /^vrf (?!default |mgmt )(\S+) evpn vni (\d+)$/,
  redistribute: new RegExp(`^vrf (?!default |mgmt )(\\S+) ${TENANT_AF} redistribute connected$`),
  export: new RegExp(`^vrf (?!default |mgmt )(\\S+) ${TENANT_AF} route-export to-evpn$`),
};
const on = (m: RegExpExecArray, i: number) => m[i] === 'enabled' || m[i + 1] === 'on';

// One command of the overlay vocabulary into the device. Returns false for anything else
export function applyEvpn(d: SimDevice, path: string): boolean{
  const c = d.evpn ??= {access: {}, vni: {}, enabled: false, af: false, neighbors: new Set(), svi: {}, l3vni: {}, tenant: {}};
  const bgp = (vrf: string) => c.tenant[vrf] ??= {redistribute: false, export: false};
  let m: RegExpExecArray | null;
  if ((m = RULES.access.exec(path))){ c.access[m[1]!] = +m[2]!; d.configured.add(m[1]!); }
  else if ((m = RULES.vni.exec(path))) c.vni[+m[1]!] = +m[2]!;
  else if ((m = RULES.source.exec(path))) c.source = m[1]!;
  else if ((m = RULES.evpn.exec(path))) c.enabled = on(m, 1);
  else if ((m = RULES.af.exec(path))) c.af = on(m, 1);
  else if ((m = RULES.neighbor.exec(path))){ if (on(m, 2)) c.neighbors.add(m[1]!); }
  // An SVI's address lives with the switch's other addresses, so the address owner lookup finds it
  else if ((m = RULES.svi.exec(path))){ (c.svi[+m[1]!] ??= {}).address = m[2]!; d.addresses[`vlan${m[1]}`] = [m[2]!]; }
  else if ((m = RULES.sviVrf.exec(path))) (c.svi[+m[1]!] ??= {}).vrf = m[3] === 'default' ? undefined : m[3]!;
  else if ((m = RULES.l3vni.exec(path))) c.l3vni[m[1]!] = +m[2]!;
  else if ((m = RULES.redistribute.exec(path))) bgp(m[1]!).redistribute = true;
  else if ((m = RULES.export.exec(path))) bgp(m[1]!).export = true;
  else return false;
  return true;
}

// ---- the plan: which NIC of each host joins the overlay, and the commands that build it ----
// Host n uses its n-th NIC, so two hosts land on different leaves and their traffic has to cross the VXLAN tunnel.
// Bridged, every host shares 172.16.10.0/24 on VLAN 10. Routed, host n gets a subnet and VLAN of its own, 172.16.(10n).0/24
// on VLAN 10n behind the gateway .1, so only the first 24 hosts take part
export function overlayPlan(lab: Lab, routed = false): Overlay{
  const hosts = lab.nodes.filter(n => n.role === 'host').slice(0, routed ? 24 : undefined);
  const members = hosts.flatMap((h, i): OverlayMember[] => {
    const links = lab.links.filter(l => l.kind !== 'trunk' && (l.a.node === h.name || l.b.node === h.name));
    const l = links[i % Math.max(1, links.length)];
    if (!l) return [];
    const [mine, theirs] = l.a.node === h.name ? [l.a, l.b] : [l.b, l.a], vlan = routed ? 10 * (i + 1) : 10;
    return [{host: h.name, hostIface: mine.iface, leaf: theirs.node, leafIface: theirs.iface, ip: `172.16.${vlan}.${11 + i}/24`, vlan,
      ...(routed ? {gateway: `172.16.${vlan}.1`} : {})}];
  });
  return {vlan: 10, vni: 10, subnet: '172.16.10.0/24', members, ...(routed ? {vrf: TENANT} : {})};
}
const form = (lab: Lab): string => Object.values(lab.practice).flat().some(l => l.endsWith(' enable on')) ? 'enable on' : 'state enabled';
// The reference commands for one switch, shown as evpn-practice.txt. Leaves with a member port build the VTEP and, routed,
// the gateway SVIs and the tenant VRF; every switch carries the EVPN address family so the spines can pass the routes along
export function evpnCommands(lab: Lab, node: string, routed = false): string[]{
  const n = lab.nodes.find(x => x.name === node);
  if (!n || n.role === 'host') return [];
  const plan = overlayPlan(lab, routed), f = form(lab), mine = plan.members.filter(m => m.leaf === node);
  const vlans = [...new Map(mine.map(m => [m.vlan, m])).values()].sort((a, b) => a.vlan - b.vlan);
  const uplinks = (lab.commands[node] ?? []).flatMap(l => /^nv set vrf default router bgp neighbor (\S+) remote-as /.exec(l)?.[1] ?? []);
  const vrf = f === 'state enabled' ? 'vrf' : 'ip vrf';
  return [
    ...mine.map(m => `nv set interface ${m.leafIface} bridge domain ${BRIDGE} access ${m.vlan}`),
    ...vlans.map(m => `nv set bridge domain ${BRIDGE} vlan ${m.vlan} vni ${m.vlan}`),
    ...(routed ? vlans.flatMap(m => [`nv set interface vlan${m.vlan} ip address ${m.gateway}/24`, `nv set interface vlan${m.vlan} ${vrf} ${TENANT.name}`]) : []),
    ...(mine.length ? [`nv set nve vxlan source address ${n.loopback}`, `nv set evpn ${f}`] : []),
    ...(routed && mine.length ? [`nv set vrf ${TENANT.name} evpn vni ${TENANT.vni}`, `nv set vrf ${TENANT.name} ${TENANT_AF} redistribute connected`,
      `nv set vrf ${TENANT.name} ${TENANT_AF} route-export to-evpn`] : []),
    `nv set ${AF} ${f}`,
    ...uplinks.map(u => `nv set vrf default router bgp neighbor ${u} address-family l2vpn-evpn ${f}`),
  ];
}
// The exercise starts with the overlay built except for one fault. Each case breaks a different piece, so the same checks
// lead to a different place each time. Bridged: VNI active, remote VTEP seen, routes received, MAC learned. Routed: the
// gateway answers, the SVI sits in the tenant VRF, the layer-3 VNIs agree and the spines carry the EVPN routes
export type EvpnFault = 'vni' | 'source' | 'neighbors' | 'access' | 'disabled' | 'l3vni' | 'svi-vrf' | 'gateway' | 'no-l3vni' | 'spine';
export const EVPN_CASES: EvpnFault[] = ['vni', 'neighbors', 'access', 'source', 'disabled'];
export const EVPN_L3_CASES: EvpnFault[] = ['l3vni', 'svi-vrf', 'gateway', 'no-l3vni', 'spine'];
const FIRST_LEAF = new Set<EvpnFault>(['access', 'disabled', 'svi-vrf', 'no-l3vni']);
// The broken switch. A `spine` fault breaks every spine, named here by the first
export function evpnFault(lab: Lab, variant = 0, routed = false): {kind: EvpnFault; leaf: string} | undefined{
  const plan = overlayPlan(lab, routed), [first] = plan.members, other = plan.members.find(m => m.leaf !== first?.leaf);
  const cases = routed ? EVPN_L3_CASES : EVPN_CASES;
  const kind = cases[((variant % cases.length) + cases.length) % cases.length]!;
  const spine = lab.nodes.find(n => n.role === 'spine')?.name;
  if (!first || !other || (kind === 'spine' && !spine)) return undefined;
  // Faults alternate between the two leaves, so the broken switch is not always the same one
  return {kind, leaf: kind === 'spine' ? spine! : FIRST_LEAF.has(kind) ? first.leaf : other.leaf};
}
function broken(lab: Lab, kind: EvpnFault, lines: string[]): string[]{
  const swap = (l: string, value: string | number) => l.replace(/\S+$/, String(value));
  // An address in the loopback range that no switch holds
  const stray = `10.255.1.${lab.nodes.length + 100}`;
  return lines.flatMap(l => {
    if (kind === 'vni' && / vlan \d+ vni \d+$/.test(l)) return [swap(l, +l.split(' ').at(-1)! + 10)];
    if (kind === 'access' && l.includes(` bridge domain ${BRIDGE} access `)) return [swap(l, +l.split(' ').at(-1)! + 10)];
    if (kind === 'source' && l.startsWith('nv set nve vxlan source address ')) return [swap(l, stray)];
    if ((kind === 'neighbors' || kind === 'spine') && / neighbor \S+ address-family l2vpn-evpn /.test(l)) return [];
    if (kind === 'spine' && l.startsWith(`nv set ${AF} `)) return [];
    if (kind === 'disabled' && l.startsWith('nv set evpn ')) return [];
    if (kind === 'l3vni' && l.startsWith(`nv set vrf ${TENANT.name} evpn vni `)) return [swap(l, TENANT.vni + 1)];
    if (kind === 'no-l3vni' && l.startsWith(`nv set vrf ${TENANT.name} evpn vni `)) return [];
    if (kind === 'svi-vrf' && /^nv set interface vlan\d+ (ip )?vrf /.test(l)) return [];
    if (kind === 'gateway' && /^nv set interface vlan\d+ ip address /.test(l)) return [l.replace(/\.1\/24$/, '.254/24')];
    return [l];
  });
}
export function evpnStart(lab: Lab, node: string, variant = 0, routed = false): string[]{
  const plan = overlayPlan(lab, routed), fault = evpnFault(lab, variant, routed);
  const ports = new Set(plan.members.filter(m => m.leaf === node).map(m => m.leafIface));
  // A bridge port carries no address: the member port gives up its /31
  const fabric = (lab.commands[node] ?? []).map(l => { const m = /^nv set interface (\S+) ip address /.exec(l); return m && ports.has(m[1]!) ? `nv set interface ${m[1]}` : l; });
  const hit = fault && (fault.kind === 'spine' ? lab.nodes.find(n => n.name === node)?.role === 'spine' : fault.leaf === node);
  const planned = evpnCommands(lab, node, routed), overlay = hit ? broken(lab, fault.kind, planned) : planned;
  return [...fabric.filter(l => !overlay.some(o => o.startsWith(l + ' '))), ...overlay];
}
// The host's netplan file with its overlay NIC moved into its overlay subnet: one address and, routed, one route through
// the gateway to the other overlay subnets
export const OVERLAY_ROUTE = '172.16.0.0/16', OVERLAY_METRIC = 100;
export function overlayNetplan(text: string, iface: string, ip: string, gateway?: string): string{
  const lines = text.split('\n'), at = lines.indexOf(`    ${iface}:`);
  if (at < 0) return text;
  let end = at + 1;
  while (end < lines.length && /^ {5,}/.test(lines[end]!)) end++;
  const routes = gateway ? ['      routes:', `        - {to: ${OVERLAY_ROUTE}, via: ${gateway}, metric: ${OVERLAY_METRIC}}`] : [];
  return [...lines.slice(0, at + 1), `      addresses: [${ip}]`, ...routes, ...lines.slice(end)].join('\n');
}

// ---- edits ----
const within = (path: string, n: number, lo: number, hi: number) => { const v = +path.split(' ').at(n)!; return v >= lo && v <= hi; };
const validCidr = (s: string) => { const [a, l] = s.split('/'); return a!.split('.').every(p => +p < 256) && +l! >= 1 && +l! <= 32; };
// Like editCommands, for the overlay vocabulary. VLAN, VNI, addresses and VRF names are free, so a wrong value can be
// practiced; ports are limited to those that exist, and on/off and the SVI's VRF take the spelling this lab's image uses
export function editEvpn(d: SimDevice, lab: Lab, current: string[], unset: boolean, path: string): string[] | null{
  const line = 'nv set ' + path;
  const mine = (l: string) => Object.values(RULES).some(r => r.test(l.slice('nv set '.length)));
  if (unset){
    // Any prefix of an overlay setting removes what is below it
    const head = ['interface', 'bridge', 'nve', 'evpn', 'vrf'].includes(path.split(' ')[0]!) && path.length > 3;
    const gone = current.filter(l => mine(l) && (l === line || l.startsWith(line + ' ')));
    if (!gone.length) return head && /(bridge|nve|evpn|l2vpn-evpn|^interface vlan\d|^vrf (?!default))/.test(path) ? current : null;
    return current.filter(l => !gone.includes(l));
  }
  const put = (key: string) => current.includes(line) ? current : [...current.filter(l => !l.startsWith(`nv set ${key} `) && l !== `nv set ${key}`), line];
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
  const vlan = (n: string) => +n >= 1 && +n <= 4094;
  if ((m = RULES.svi.exec(path))) return vlan(m[1]!) && validCidr(m[2]!) ? put(`interface vlan${m[1]} ip address`) : null;
  if ((m = RULES.sviVrf.exec(path))) return vlan(m[1]!) && m[3] !== 'mgmt' && (f === 'state') === !m[2] ? put(`interface vlan${m[1]} ${m[2] ?? ''}vrf`) : null;
  if ((m = RULES.l3vni.exec(path))) return within(path, -1, 1, 16777215) ? put(`vrf ${m[1]} evpn vni`) : null;
  if (RULES.redistribute.test(path) || RULES.export.test(path)) return put(path);
  return null;
}

// ---- derived overlay state ----
interface Mac {mac: string; ip: string; vlan: number; iface: string}
export interface VniState {vni: number; vlan: number; vrf: string; local: Mac[]; remote: {vtep: string; node: string; macs: Mac[]}[]}
// A tenant VRF on one switch: its layer-3 VNI, whether that VNI is up, its routing table and its BGP table
export interface TenantState {name: string; vni?: number; up: boolean; rib: (Route & {node?: string})[]; bgp: string[]; remotes: string[]}
interface State {
  vnis: Record<string, VniState[]>; tenants: Record<string, TenantState[]>;
  routes: Record<string, {route: string; rd: string; type: number; paths: number; node: string}[]>;
}
const cache = new WeakMap<Net, State>();

const switches = (sim: Sim) => Object.values(sim.devices).filter(d => d.role !== 'host');
const owns = (d: SimDevice, ip: string | undefined) => !!ip && Object.values(d.addresses).flat().some(a => a.split('/')[0] === ip);
// A leaf originates EVPN routes once EVPN, the address family and a tunnel source it really holds are all in place
const originates = (d: SimDevice) => !!d.evpn?.enabled && d.evpn.af && owns(d, d.evpn.source);
// An SVI is up while its VLAN is on the bridge: through a VNI, or an access port whose link is up
export function sviUp(d: SimDevice, vlan: number, portUp: Record<string, boolean>): boolean{
  const c = d.evpn;
  return !!c?.svi[vlan] && (c.vni[vlan] !== undefined || Object.entries(c.access).some(([p, v]) => v === vlan && portUp[p]));
}
// An SVI with an address and no tenant VRF is a connected network of the default VRF
export function defaultSvi(d: SimDevice, iface: string, portUp: Record<string, boolean>): boolean{
  const m = /^vlan(\d+)$/.exec(iface), s = m && d.evpn?.svi[+m[1]!];
  return !!s && !!s.address && !s.vrf && sviUp(d, +m![1]!, portUp);
}
export const inTenant = (d: SimDevice, iface: string): boolean => { const m = /^vlan(\d+)$/.exec(iface); return !!m && !!d.evpn?.svi[+m[1]!]?.vrf; };
// The tenant VRFs a switch has: those an SVI joins or a layer-3 VNI names
export const tenantNames = (d: SimDevice): string[] =>
  [...new Set([...Object.values(d.evpn?.svi ?? {}).flatMap(s => s.vrf ?? []), ...Object.keys(d.evpn?.l3vni ?? {})])].sort();
function localMacs(sim: Sim, net: Net, d: SimDevice, vlan: number): Mac[]{
  return (sim.overlay?.members ?? []).flatMap(m => {
    if (m.leaf !== d.name || d.evpn?.access[m.leafIface] !== vlan || d.addresses[m.leafIface] || !net.portUp[d.name]![m.leafIface]) return [];
    return [{mac: sim.devices[m.host]!.ports.find(p => p.name === m.hostIface)!.mac, ip: bare(m.ip), vlan, iface: m.leafIface}];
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
  const vrfOf = (d: SimDevice, vlan: number) => d.evpn?.svi[vlan]?.vrf ?? 'default';
  const own = (d: SimDevice): VniState[] => Object.entries(d.evpn?.vni ?? {}).map(([vlan, vni]) =>
    ({vni, vlan: +vlan, vrf: vrfOf(d, +vlan), local: localMacs(sim, net, d, +vlan), remote: []}));
  const vnis: State['vnis'] = {}, routes: State['routes'] = {}, tenants: State['tenants'] = {};
  for (const d of all) vnis[d.name] = originates(d) ? own(d) : [];
  // A tenant VRF takes part in routing once the switch originates EVPN routes and the VRF has a layer-3 VNI
  const routing = (d: SimDevice, vrf: string) => originates(d) && d.evpn!.l3vni[vrf] !== undefined;
  const connected = (d: SimDevice, vrf: string) => Object.entries(d.evpn?.svi ?? {})
    .filter(([vlan, s]) => s.vrf === vrf && s.address && sviUp(d, +vlan, net.portUp[d.name]!)).map(([vlan, s]) => ({vlan: +vlan, prefix: netOf(s.address!)}));
  // Type-5 routes: the connected subnets of a tenant VRF that redistributes them and exports them to EVPN
  const prefixes = (d: SimDevice, vrf: string) => d.evpn?.tenant[vrf]?.redistribute && d.evpn.tenant[vrf].export ? connected(d, vrf).map(c => c.prefix) : [];
  const adverts = (d: SimDevice) => [...vnis[d.name]!.flatMap((v, i) => {
    const rd = `${d.routerId ?? d.evpn!.source}:${i + 2}`;
    return [...v.local.flatMap(m => [{route: `[${rd}]:[2]:[0]:[${m.mac}]`, rd, type: 2, node: d.name}, {route: `[${rd}]:[2]:[0]:[${m.mac}]:[${m.ip}]`, rd, type: 2, node: d.name}]),
      {route: `[${rd}]:[3]:[0]:[${d.evpn!.source}]`, rd, type: 3, node: d.name}];
  }), ...tenantNames(d).filter(vrf => routing(d, vrf)).flatMap((vrf, i) => {
    const rd = `${d.routerId ?? d.evpn!.source}:${vnis[d.name]!.length + i + 2}`;
    return prefixes(d, vrf).map(p => ({route: `[${rd}]:[5]:[0]:[${p}]`, rd, type: 5, node: d.name}));
  })];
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
    // Each tenant VRF imports what the remote VRFs with the same layer-3 VNI export: their type-5 subnets and, from the
    // type-2 routes of their hosts, one /32 per host
    tenants[d.name] = tenantNames(d).map(vrf => {
      const vni = d.evpn!.l3vni[vrf], up = routing(d, vrf);
      let nhg = 40;
      const rib: TenantState['rib'] = [{prefix: '0.0.0.0/0', proto: 'kernel', distance: 255, metric: 8192, since: 0, nhg: nhg++, hops: [{iface: vrf}]},
        ...connected(d, vrf).map((c): Route => ({prefix: c.prefix, proto: 'connected', distance: 0, metric: 0, since: d.changedAt ?? 0, nhg: nhg++, hops: [{iface: `vlan${c.vlan}`}]}))];
      const remotes = new Set<string>();
      if (up) for (const p of peers) for (const theirs of tenantNames(p).filter(w => routing(p, w) && p.evpn!.l3vni[w] === vni)){
        const hosts = vnis[p.name]!.filter(v => v.vrf === theirs).flatMap(v => v.local.map(m => `${m.ip}/32`));
        for (const prefix of [...prefixes(p, theirs), ...hosts]){
          remotes.add(p.name);
          if (rib.some(r => r.prefix === prefix)) continue;
          rib.push({prefix, proto: 'bgp', distance: 20, metric: 0, since: Math.max(d.changedAt ?? 0, p.changedAt ?? 0), nhg: nhg++, hops: [{iface: L3_SVI, via: p.evpn!.source}], node: p.name});
        }
      }
      rib.sort((a, b) => { const x = cidr(a.prefix), y = cidr(b.prefix); return x.net - y.net || x.len - y.len; });
      const bgp = [...(d.evpn!.tenant[vrf]?.redistribute ? connected(d, vrf).map(c => c.prefix) : []), ...rib.filter(r => r.proto === 'bgp').map(r => r.prefix)]
        .sort((a, b) => { const x = cidr(a), y = cidr(b); return x.net - y.net || x.len - y.len; });
      return {name: vrf, vni, up, rib, bgp, remotes: [...remotes]};
    });
  }
  const state = {vnis, routes, tenants};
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

// ---- forwarding ----
type Hop = {node: string; ip: string};
export interface OverlayPath {ok: boolean; hops: Hop[]; fail?: 'nohost' | 'unreachable'}
const within4 = (ip: string, prefix: string) => { const c = cidr(prefix); return ((cidr(ip).net & c.mask) >>> 0) === c.net; };
function longest(rib: Route[], dst: string): Route | undefined{
  return rib.filter(r => within4(dst, r.prefix)).sort((a, b) => cidr(b.prefix).len - cidr(a.prefix).len)[0];
}
// Where a frame from a host's overlay NIC goes. `via` is the gateway when the host routes, otherwise `dst` is on its own
// subnet: the leaf's SVI there, or another host across the bridge and the tunnel
export function overlayPath(sim: Sim, net: Net, host: string, iface: string, dst: string, via?: string): OverlayPath{
  const nohost: OverlayPath = {ok: false, hops: [], fail: 'nohost'};
  const a = sim.overlay?.members.find(m => m.host === host && m.hostIface === iface);
  if (!a) return nohost;
  const A = sim.devices[a.leaf]!, va = vlanOf(net, A, a);
  if (va === undefined) return nohost;
  const svi = A.evpn?.svi[va], gw = svi?.address && sviUp(A, va, net.portUp[A.name]!) ? bare(svi.address) : undefined;
  if (via) return gw === via ? routed(sim, net, A, svi!.vrf, gw, dst) : nohost;
  if (gw === dst) return {ok: true, hops: [{node: A.name, ip: dst}]};
  const b = sim.overlay?.members.find(m => bare(m.ip) === dst && m.host !== host);
  if (!b) return nohost;
  const st = evpnState(sim, net), B = sim.devices[b.leaf]!, vb = vlanOf(net, B, b);
  if (vb === undefined) return nohost;
  if (A === B) return va === vb ? {ok: true, hops: [{node: b.host, ip: dst}]} : nohost;
  const x = st.vnis[A.name]!.find(v => v.vlan === va), y = st.vnis[B.name]!.find(v => v.vlan === vb);
  if (!x || !y || x.vni !== y.vni || !x.remote.some(r => r.node === B.name) || !y.remote.some(r => r.node === A.name)) return nohost;
  // The tunnel itself: each VTEP needs a route to the other's source address
  return trace(sim, net, A.name, B.evpn!.source!).ok && trace(sim, net, B.name, A.evpn!.source!).ok ? {ok: true, hops: [{node: b.host, ip: dst}]} : nohost;
}
// The VLAN a member's leaf port puts it in, while the port is up and bridged
function vlanOf(net: Net, d: SimDevice, m: OverlayMember): number | undefined{
  return net.portUp[d.name]![m.leafIface] && !d.addresses[m.leafIface] ? d.evpn?.access[m.leafIface] : undefined;
}
// Routed by the gateway leaf in its tenant VRF, to a subnet of its own or through the layer-3 VNI to the leaf that has it.
// A gateway in the default VRF reaches no tenant subnet: this lab does not route the overlay through the underlay
function routed(sim: Sim, net: Net, A: SimDevice, vrf: string | undefined, gw: string, dst: string): OverlayPath{
  const st = evpnState(sim, net), first = {node: A.name, ip: gw}, lost: OverlayPath = {ok: false, hops: [first], fail: 'unreachable'};
  const mine = st.tenants[A.name]!.find(t => t.name === vrf);
  const r = mine && longest(mine.rib, dst);
  if (!mine || !r || r.proto === 'kernel') return lost;
  let B = A, there = mine, route: Route | undefined = r;
  const hops = [first];
  if (r.proto === 'bgp'){
    B = sim.devices[(r as TenantState['rib'][number]).node!]!;
    there = st.tenants[B.name]!.find(t => t.up && t.vni === mine.vni)!;
    route = there && longest(there.rib, dst);
    if (!there || route?.proto !== 'connected' || !trace(sim, net, A.name, B.evpn!.source!).ok) return lost;
  }
  const vlan = +route!.hops[0]!.iface.slice('vlan'.length), own = bare(B.evpn!.svi[vlan]!.address!);
  if (B !== A) hops.push({node: B.name, ip: own});
  if (own === dst) return {ok: true, hops: B === A ? [{node: A.name, ip: dst}] : hops};
  const b = sim.overlay?.members.find(m => m.leaf === B.name && bare(m.ip) === dst && vlanOf(net, B, m) === vlan);
  return b ? {ok: true, hops: [...hops, {node: b.host, ip: dst}]} : {...lost, hops};
}

// The exercise is complete when the first two overlay hosts reach each other: bridged, across the tunnel; routed, with a
// ping each way, which also needs both gateways
export function checkEvpn(sim: Sim, net: Net){
  const [a, b] = sim.overlay?.members ?? [];
  if (!a || !b) return {complete: false};
  const ip = (m: OverlayMember) => bare(m.ip), cases = sim.overlay?.vrf ? EVPN_L3_CASES : EVPN_CASES;
  const complete = sim.overlay?.vrf
    ? ping(sim, net, a.host, ip(b), a.hostIface).replied && ping(sim, net, b.host, ip(a), b.hostIface).replied
    : overlayPath(sim, net, a.host, a.hostIface, ip(b)).ok && overlayPath(sim, net, b.host, b.hostIface, ip(a)).ok;
  return {complete, from: a.host, to: b.host, dst: ip(b), leaves: [a.leaf, b.leaf], round: (sim.variant ?? 0) % cases.length + 1, rounds: cases.length};
}

// ---- show output, in the layouts of the Cumulus Linux 5.16 EVPN troubleshooting page ----
const wide = (rows: [string, string?][]): string[] => table(['', 'operational', 'applied', 'pending'], rows.map(r => [r[0], r[1] ?? '', '', '']));
export function showVniList(sim: Sim, net: Net, d: SimDevice): string[]{
  const rows = evpnState(sim, net).vnis[d.name]!.map(v => {
    const macs = v.local.length + v.remote.reduce((n, r) => n + r.macs.length, 0);
    return [String(v.vni), String(macs), String(macs), String(v.remote.length), v.vrf, BRIDGE, String(v.vlan)];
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
    ...v.remote.map((r): [string, string] => ['[remote-vtep]', r.vtep]), ['vlan', String(v.vlan)], ['bridge-domain', BRIDGE], ['tenant-vrf', v.vrf],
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
  // Besides what it learns, the bridge holds its own addresses: each member port's, the VXLAN device's and its own, on
  // each SVI's VLAN, VLAN 1 and untagged
  const mine = (mac: string | undefined, iface: string, vlan = '') => mac ? [[mac, vlan, iface, '', '', 'permanent']] : [];
  const svis = Object.keys(d.evpn?.svi ?? {}).map(Number).sort((a, b) => a - b);
  const rows = [
    ...access.flatMap(p => mine(d.ports.find(x => x.name === p)?.mac, p)),
    ...mine(own[VXLAN], VXLAN),
    ...local.map(m => [m.mac, String(m.vlan), m.iface, '', '', '']),
    ...st.flatMap(v => v.remote.flatMap(r => r.macs.map(m => [m.mac, String(m.vlan), VXLAN, '', '', 'extern_learn']))),
    ...st.flatMap(v => v.remote.map(r => ['00:00:00:00:00:00', '', VXLAN, r.vtep, String(v.vni), 'permanent'])),
    ...svis.flatMap(v => mine(own[BRIDGE], BRIDGE, String(v))), ...mine(own[BRIDGE], BRIDGE, '1'), ...mine(own[BRIDGE], BRIDGE),
  ].map((r, i) => [String(i + 1), ...r, age, age]);
  return table(['entry-id', 'MAC address', 'vlan', 'interface', 'remote-dst', 'src-vni', 'entry-type', 'last-update', 'age'], rows);
}
export function showEvpnRoutes(sim: Sim, net: Net, d: SimDevice): string[]{
  const rows = evpnState(sim, net).routes[d.name]!.map(r => [r.route, r.rd, String(r.type), String(r.paths)]);
  return ['PathCnt - number of L2VPN EVPN per (RD, route-type) paths', ...table(['Route', 'rd', 'route-type', 'PathCnt'], rows)];
}
export const tenant = (sim: Sim, net: Net, d: SimDevice, vrf: string): TenantState | undefined => evpnState(sim, net).tenants[d.name]?.find(t => t.name === vrf);
// `nv show vrf`, in the layout of Cumulus VX 5.12.1: each VRF's table, layer-3 VNI and the addresses of its own device
export function showVrfs(sim: Sim, net: Net, d: SimDevice): string[]{
  const lo = ['127.0.0.1/8', '127.0.1.1/8', '::1/128'];
  const vrfs: [string, string, [string, string][]][] = [
    ...evpnState(sim, net).tenants[d.name]!.map((t, i): [string, string, [string, string][]] => [t.name, String(1002 + i),
      [...(t.vni !== undefined ? [['evpn.vlan:', String(L3_VLAN)], ['evpn.vni:', String(t.vni)]] as [string, string][] : []), ...lo.map((a): [string, string] => ['IP Address:', a])]]),
    ['default', '254', [...(d.addresses.lo ?? []), '127.0.0.1/8', '::1/128'].map(a => ['IP Address:', a])],
    ['mgmt', '1001', lo.map(a => ['IP Address:', a])]];
  const w = Math.max(...vrfs.flatMap(v => v[2].map(([k, x]) => k.length + 1 + x.length)));
  return table(['Name', 'Table', 'Summary'], vrfs.flatMap(([name, id, items]) => items.map(([k, x], i) => [i ? '' : name, i ? '' : id, `${k} ${x.padStart(w - k.length - 1)}`])));
}
// `nv show vrf <vrf> evpn`, in the layout of the 5.16 EVPN troubleshooting page. The router MAC is the bridge's
export function vrfEvpnRows(sim: Sim, net: Net, d: SimDevice, t: TenantState): [string, string?, string?][]{
  if (t.vni === undefined) return [['enable', '', 'off']];
  const mac = overlayMacs(d)[BRIDGE] ?? '00:00:00:00:00:00', n = String(t.remotes.length);
  return [['enable', '', 'on'], ['vlan', t.up ? String(L3_VLAN) : '', 'auto'], ['[vni]', String(t.vni), String(t.vni)], ['nexthop-count', n], ['router-mac-count', n],
    ['state', t.up ? 'Up' : 'Down'], ['svi', L3_SVI], ['router-mac', mac], ['vxlan-interface', L3_VXLAN], ['system-mac', mac], ['prefix-routes-only', 'disabled', 'disabled']];
}
// The tenant VRF's BGP instance in the layout of Cumulus VX 5.12.1, with what the lab configures and the defaults
export function vrfBgpRows(d: SimDevice, vrf: string): [string, string?, string?][]{
  const b = d.evpn?.tenant[vrf];
  if (!b) return [['enable', '', 'off']];
  const st = (x: boolean) => x ? 'on' : 'off';
  return [['enable', '', 'on'], ['autonomous-system', String(d.asn ?? ''), 'auto'], ['router-id', d.routerId ?? '', 'auto'], ['rd', '', 'none'], ['address-family'], ['  ipv4-unicast'],
    ['    rib-filter', '', 'none'], ['    route-export'], ['      to-evpn'], ['        enable', '', st(b.export)], ['        route-map', '', 'none'], ['        default-route-origination', '', 'off'],
    ['    route-import'], ['      from-vrf'], ['        enable', '', 'off'], ['    admin-distance'], ['      external', '', '20'], ['      internal', '', '200'],
    ['    multipaths'], ['      ebgp', '', '64'], ['      ibgp', '', '64'], ['      compare-cluster-length', '', 'off'], ['    enable', '', 'on'],
    ['    redistribute'], ['      static'], ['        enable', '', 'off'], ['      connected'], ['        enable', '', st(b.redistribute)], ['        metric', '', 'auto'], ['        route-map', '', 'none'],
    ['      kernel'], ['        enable', '', 'off'], ['      ospf'], ['        enable', '', 'off'], ['    [network]'], ['    [aggregate-route]'],
    ['  ipv6-unicast'], ['    enable', '', 'off'], ['  l2vpn-evpn'], ['    enable', '', 'off'], ['[neighbor]'], ['[peer-group]'],
    ['route-export'], ['  to-evpn'], ['    [route-target]', '', 'auto'], ['route-import'], ['  from-evpn'], ['    [route-target]', '', 'auto'],
    ['configured-neighbors', '0'], ['established-neighbors', '0']];
}
// The sections of `nv config show` this layer adds, keyed by where they belong in the YAML
export function evpnYaml(d: SimDevice, stateForm: boolean){
  const c = d.evpn, word = (line: string | undefined) => { const t = line?.split(' ').slice(-2); return t ? `${t[0]}: ${t[1]}` : undefined; };
  const find = (key: string) => word(d.commands.find(l => l.startsWith(`nv set ${key} `)));
  const vlans = Object.entries(c?.vni ?? {});
  const svis = Object.entries(c?.svi ?? {}).sort((a, b) => +a[0] - +b[0]);
  return {
    port: (name: string) => c?.access[name] !== undefined ? ['        bridge:', '          domain:', `            ${BRIDGE}:`, `              access: ${c.access[name]}`] : [],
    svis: svis.flatMap(([vlan, s]) => [`      vlan${vlan}:`,
      ...(s.address || (s.vrf && !stateForm) ? ['        ip:'] : []), ...(s.address ? ['          address:', `            ${s.address}: {}`] : []),
      ...(s.vrf && !stateForm ? [`          vrf: ${s.vrf}`] : []), '        type: svi', `        vlan: ${vlan}`, ...(s.vrf && stateForm ? [`        vrf: ${s.vrf}`] : [])]),
    bridge: vlans.length ? ['    bridge:', '      domain:', `        ${BRIDGE}:`, '          vlan:', ...vlans.flatMap(([vlan, vni]) => [`            '${vlan}':`, '              vni:', `                '${vni}': {}`])] : [],
    evpn: find('evpn') ? ['    evpn:', `      ${find('evpn')}`] : [],
    nve: c?.source ? ['    nve:', '      vxlan:', '        source:', `          address: ${c.source}`] : [],
    af: find(AF) ? ['              l2vpn-evpn:', `                ${find(AF)}`] : [],
    neighbor: (name: string) => { const s = find(`vrf default router bgp neighbor ${name} address-family l2vpn-evpn`); return s ? ['                address-family:', '                  l2vpn-evpn:', `                    ${s}`] : []; },
    // Tenant VRFs come before `default`: NVUE sorts the names as bytes
    tenants: tenantNames(d).flatMap(vrf => {
      const vni = c?.l3vni[vrf], b = c?.tenant[vrf];
      return [`      ${vrf}:`, ...(vni !== undefined ? ['        evpn:', '          vni:', `            '${vni}': {}`] : []),
        ...(b ? ['        router:', '          bgp:', '            address-family:', '              ipv4-unicast:',
          ...(b.redistribute ? ['                redistribute:', '                  connected: {}'] : []), ...(b.export ? ['                route-export:', '                  to-evpn: {}'] : [])] : [])];
    }),
  };
}
// Settings NVUE adds by itself, as `nv config show -o commands` lists them
export function evpnImplied(p: string, on: string): string[]{
  let m: RegExpExecArray | null;
  if ((m = /^interface vlan(\d+) /.exec(p))) return [`interface vlan${m[1]} type svi`, `interface vlan${m[1]} vlan ${m[1]}`];
  if ((m = RULES.l3vni.exec(p))) return [`vrf ${m[1]} evpn ${on}`];
  if ((m = /^vrf (?!default )(\S+) router bgp address-family ipv4-unicast (redistribute connected|route-export to-evpn)$/.exec(p)))
    return [`vrf ${m[1]} router bgp ${on}`, `vrf ${m[1]} router bgp address-family ipv4-unicast ${on}`, `${p} ${on}`];
  return [];
}
export const isTenantBgp = (p: string) => RULES.redistribute.test(p) || RULES.export.test(p);
