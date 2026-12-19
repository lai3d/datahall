// A hands-on lab from one plane of the planned Spectrum-X fabric: nodes, links, addresses and the NVUE
// commands that bring up each switch. Pure functions, no DOM dependency. `buildLab` is independent of any
// lab platform; `airTopology` writes it in the JSON format NVIDIA DSX Air imports.
// The lab is a scaled-down copy, sized for a simulator and not for the hall: every switch of the plane is
// there, each bundle of parallel links becomes one link, and a few hosts stand in for each rack's compute trays.
// Addresses, AS numbers and interface numbering are this project's choices in the style of the Cumulus Linux
// documentation (eBGP unnumbered between switches, one AS per leaf, one shared by the spines); NVIDIA's
// Spectrum-X deployment guide is not public, so nothing here claims to reproduce it.
import {DEFAULT_FABRIC, hallFabric, type FabricPlane} from './fabric.ts';
import {equipmentName} from './grid.ts';
import type {CableClass, Catalog} from './types.ts';

export interface LabOptions {
  hostsPerRack: number;   // compute trays simulated per GPU rack, 1 to MAX_HOSTS_PER_RACK
  image: string;          // Cumulus VX image name on the lab platform
  hostImage: string;      // host image name
  preconfigure: boolean;  // apply the fabric configuration at boot, or only leave it on the switch as a reference
}
export const MAX_HOSTS_PER_RACK = 4;
export const DEFAULT_LAB: LabOptions = {hostsPerRack: 1, image: 'cumulus-vx-5.16.1', hostImage: 'generic/ubuntu2404', preconfigure: false};
// Sizing per node. Switches use the figures in the DSX Air documentation's examples; a host only needs to answer pings
export const SWITCH_SIZE = {cpu: 2, memoryMiB: 4096, storageGB: 20};
export const HOST_SIZE = {cpu: 1, memoryMiB: 1024, storageGB: 10};
// Free trial quota of DSX Air (concurrent), which the out-of-band nodes Air adds also count against
export const TRIAL = {cpu: 60, memoryGiB: 60};
export const LAB_DIR = '/home/cumulus/datahall';

export type LabRole = 'leaf' | 'spine' | 'host';
export interface LabNode {
  name: string;
  role: LabRole;
  number: number;           // one-based within the role
  loopback?: string;        // switches: router id and loopback address
  asn?: number;             // switches
  rack?: string;            // hosts: the GPU rack they stand for (equipment name)
  rail?: number;            // leaves of a rail-optimized plane: the rail they serve, one-based
}
export interface LabEnd {node: string; iface: string; ip?: string}   // ip with prefix length, on routed host links
export interface LabLink {a: LabEnd; b: LabEnd; kind: 'access' | 'trunk'}
export interface Lab {
  name: string;
  options: LabOptions;
  nodes: LabNode[];
  links: LabLink[];
  commands: Record<string, string[]>;        // switch name → nv set commands for the routed fabric
  practice: Record<string, string[]>;        // switch name → RoCE and adaptive routing commands, never applied automatically
  netplan: Record<string, string>;           // host name → netplan file
  cpu: number;
  memoryGiB: number;
}
export type LabError = 'tiers' | 'empty';

const pad = (n: number) => String(n).padStart(2, '0');
// Cumulus Linux 5.15 renamed `enable on` to `state enabled`; images are named cumulus-vx-<major>.<minor>.<patch>
export function stateSyntax(image: string): boolean{
  const m = /(\d+)\.(\d+)/.exec(image);
  return !m || +m[1]! > 5 || (+m[1]! === 5 && +m[2]! >= 15);
}
// A valid image name is a short token; anything else falls back to the default so the file never carries free text
export const cleanImage = (s: string, fallback: string): string => /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(s.trim()) ? s.trim() : fallback;

export function buildLab(plane: FabricPlane, rails: number, options: LabOptions): Lab | LabError{
  if (plane.switches.some(s => s.role === 'core')) return 'tiers';
  if (!plane.access.length) return 'empty';
  const opts: LabOptions = {
    hostsPerRack: Math.max(1, Math.min(MAX_HOSTS_PER_RACK, Math.floor(options.hostsPerRack) || 1)),
    image: cleanImage(options.image, DEFAULT_LAB.image), hostImage: cleanImage(options.hostImage, DEFAULT_LAB.hostImage),
    preconfigure: !!options.preconfigure,
  };
  const leaves = plane.switches.filter(s => s.role === 'leaf').length;
  const perRail = rails > 1 && leaves % rails === 0 ? leaves / rails : 0;
  const name = (i: number) => { const s = plane.switches[i]!; return `${s.role}${pad(s.number)}`; };
  const nodes: LabNode[] = plane.switches.map(s => ({
    name: `${s.role}${pad(s.number)}`, role: s.role as LabRole, number: s.number,
    loopback: `10.255.${s.role === 'leaf' ? 1 : 2}.${s.number}`,
    asn: s.role === 'leaf' ? 65100 + s.number : 65200,
    ...(s.role === 'leaf' && perRail ? {rail: Math.floor((s.number - 1) / perRail) + 1} : {}),
  }));
  const next = new Map<string, number>();   // next free port per node
  const port = (node: string, prefix: string) => { const n = (next.get(node) ?? 0) + 1; next.set(node, n); return prefix + n; };
  const links: LabLink[] = [];

  // Hosts first, so a leaf's host ports come before its uplinks. A host has one NIC to every leaf its rack uses:
  // one per rail in a rail-optimized plane
  const racks = new Map<string, number[]>();
  for (const a of plane.access){
    const rack = equipmentName(a.rack), list = racks.get(rack) ?? [];
    if (!list.includes(a.leaf)) list.push(a.leaf);
    racks.set(rack, list);
  }
  let subnet = 0;
  const hostRoutes = new Map<string, {iface: string; ip: string; via: string}[]>();
  for (const [rack, rackLeaves] of racks){
    for (let h = 1; h <= opts.hostsPerRack; h++){
      const host = `${rack.replace('_', '').toLowerCase()}n${h}`;
      nodes.push({name: host, role: 'host', number: h, rack});
      const nics: {iface: string; ip: string; via: string}[] = [];
      for (const leaf of rackLeaves){
        // /31 per host link out of 10.1.0.0/16: the leaf takes the even address
        const base = `10.1.${subnet >> 7}.${(subnet & 127) * 2}`, peer = `10.1.${subnet >> 7}.${(subnet & 127) * 2 + 1}`;
        subnet++;
        const iface = port(host, 'eth');
        links.push({kind: 'access', a: {node: name(leaf), iface: port(name(leaf), 'swp'), ip: base + '/31'}, b: {node: host, iface, ip: peer + '/31'}});
        nics.push({iface, ip: peer + '/31', via: base});
      }
      hostRoutes.set(host, nics);
    }
  }
  for (const t of plane.trunks)
    links.push({kind: 'trunk', a: {node: name(t.from), iface: port(name(t.from), 'swp')}, b: {node: name(t.to), iface: port(name(t.to), 'swp')}});

  const state = stateSyntax(opts.image);
  const commands: Record<string, string[]> = {}, practice: Record<string, string[]> = {};
  for (const n of nodes.filter(n => n.role !== 'host')){
    const mine = links.flatMap(l => l.a.node === n.name ? [{...l.a, kind: l.kind}] : l.b.node === n.name ? [{...l.b, kind: l.kind}] : []);
    const routed = mine.filter(e => e.kind === 'trunk');
    commands[n.name] = [
      `nv set system hostname ${n.name}`,
      `nv set interface lo ip address ${n.loopback}/32`,
      ...mine.map(e => e.ip ? `nv set interface ${e.iface} ip address ${e.ip}` : `nv set interface ${e.iface}`),
      `nv set router bgp autonomous-system ${n.asn}`,
      `nv set router bgp router-id ${n.loopback}`,
      ...routed.map(e => `nv set vrf default router bgp neighbor ${e.iface} remote-as external`),
      'nv set vrf default router bgp address-family ipv4-unicast redistribute connected',
    ];
    practice[n.name] = [
      'nv set qos roce mode lossless',
      `nv set router adaptive-routing ${state ? 'state enabled' : 'enable on'}`,
      ...routed.map(e => `nv set interface ${e.iface} router adaptive-routing ${state ? 'state enabled' : 'enable on'}`),
    ];
  }
  // Hosts keep their default route on the management port and reach the fabric through every leaf they attach to.
  const netplan: Record<string, string> = {};
  for (const [host, nics] of hostRoutes){
    // One metric and one routing table per interface. Two routes to the same destination with the same metric
    // cannot both be installed, and the table makes a host answer on the rail a packet came in on
    netplan[host] = ['network:', '  version: 2', '  ethernets:', ...nics.flatMap((n, i) => [
      `    ${n.iface}:`, `      addresses: [${n.ip}]`, '      routes:',
      ...['10.1.0.0/16', '10.255.0.0/16'].flatMap(to => [`        - {to: ${to}, via: ${n.via}, metric: ${101 + i}}`, `        - {to: ${to}, via: ${n.via}, table: ${101 + i}}`]),
      '      routing-policy:', `        - {from: ${n.ip.split('/')[0]}, table: ${101 + i}}`,
    ]), ''].join('\n');
  }
  const switches = nodes.filter(n => n.role !== 'host').length, hosts = nodes.length - switches;
  return {
    name: `datahall-${plane.type}-plane${plane.number}`, options: opts, nodes, links, commands, practice, netplan,
    cpu: switches * SWITCH_SIZE.cpu + hosts * HOST_SIZE.cpu,
    memoryGiB: (switches * SWITCH_SIZE.memoryMiB + hosts * HOST_SIZE.memoryMiB) / 1024,
  };
}

// The lab the page offers without a hall: one plane of the reference plan for two GB300 racks on Spectrum-X,
// planned by the same code as a hall with those racks. Null if the catalog no longer has that design
export function starterLab(cat: Catalog, cables: CableClass[]): Lab | null{
  const items = [...[0, 1].map(x => ({type: 'gb300', x, z: 3})), ...[0, 1, 2].map(x => ({type: 'sx', x, z: 5}))];
  const fabric = hallFabric(items, cat, cables, {...DEFAULT_FABRIC, network: 'spectrumx'});
  const plane = fabric.planes[0], lab = plane && buildLab(plane, fabric.modeled[0]?.rails ?? 1, DEFAULT_LAB);
  return lab && typeof lab === 'object' ? lab : null;
}

// The JSON topology NVIDIA DSX Air imports (docs.nvidia.com/dsx-air/custom-topology). Each switch gets its two
// command files through an `instructions` entry; with `preconfigure` the fabric file is also applied with
// `nv config patch`, which merges and so keeps the cumulus account that a replaced startup file would delete
export function airTopology(lab: Lab): unknown{
  const {image, hostImage, preconfigure} = lab.options;
  const nodes: Record<string, unknown> = {};
  for (const n of lab.nodes){
    const sw = n.role !== 'host', size = sw ? SWITCH_SIZE : HOST_SIZE;
    nodes[n.name] = {
      os: sw ? image : hostImage, cpu: size.cpu, memory: size.memoryMiB, storage: size.storageGB,
      labels: {role: n.role, ...(n.rail ? {rail_index: n.rail} : {}), ...(n.rack ? {rack_name: n.rack} : {})},
    };
  }
  const end = (e: LabEnd) => ({node: e.node, interface: e.iface});
  const text = (lines: string[]) => lines.join('\n') + '\n';
  const instructions = lab.nodes.map(n => n.role === 'host'
    ? {node: n.name, name: 'datahall-network', executor: 'file', data: {
      files: [{path: '/etc/netplan/60-datahall.yaml', content: lab.netplan[n.name]!}],
      post_commands: ['chmod 600 /etc/netplan/60-datahall.yaml', 'netplan apply'],
    }}
    : {node: n.name, name: 'datahall-fabric', executor: 'file', data: {
      files: [
        {path: `${LAB_DIR}/fabric.txt`, content: text(lab.commands[n.name]!)},
        {path: `${LAB_DIR}/roce-practice.txt`, content: text(lab.practice[n.name]!)},
      ],
      ...(preconfigure ? {post_commands: [`nv config patch ${LAB_DIR}/fabric.txt`, 'nv config apply -y']} : {}),
    }});
  return {
    format: 'JSON', name: lab.name, ztp: null,
    content: {nodes, links: lab.links.map(l => [end(l.a), end(l.b)]), instructions},
  };
}

export const airText = (lab: Lab): string => JSON.stringify(airTopology(lab), null, 2) + '\n';
