import {readFileSync} from 'node:fs';
import {AIR_DIR, AIR_SAMPLES, renderAirSample} from '../scripts/air-samples.ts';
import {describe, expect, it} from 'vitest';
import {CABLES, CAT} from '../src/catalog.ts';
import {DEFAULT_FABRIC, hallFabric} from '../src/fabric.ts';
import {airText, airTopology, buildLab, starterLab, cleanImage, DEFAULT_LAB, HOST_SIZE, LAB_DIR, stateSyntax, SWITCH_SIZE, type Lab} from '../src/lab-export.ts';
import type {Item} from '../src/types.ts';

const row = (type: string, z: number, n: number): Item[] => Array.from({length: n}, (_, i) => ({type, x: i, z}));
const fabric = (racks: number, options = {}) => hallFabric([...row('gb300', 2, racks), ...row('sx', 4, 11)], CAT, CABLES,
  {...DEFAULT_FABRIC, network: 'spectrumx', ...options});
const lab = (racks: number, options = {}, fab = {}): Lab => {
  const f = fabric(racks, fab), built = buildLab(f.planes[0]!, f.modeled[0]!.rails, {...DEFAULT_LAB, ...options});
  if (typeof built === 'string') throw new Error(built);
  return built;
};

describe('lab from one Spectrum-X plane', () => {
  it('keeps every switch, one link per bundle and one host NIC per rail', () => {
    const l = lab(2);
    expect(l.name).toBe('datahall-gb300-plane1');
    expect(l.nodes.filter(n => n.role === 'leaf').map(n => [n.name, n.rail, n.asn, n.loopback])).toEqual([
      ['leaf01', 1, 65101, '10.255.1.1'], ['leaf02', 2, 65102, '10.255.1.2'], ['leaf03', 3, 65103, '10.255.1.3'], ['leaf04', 4, 65104, '10.255.1.4']]);
    expect(l.nodes.filter(n => n.role === 'spine').map(n => [n.name, n.asn])).toEqual([['spine01', 65200], ['spine02', 65200]]);
    expect(l.nodes.filter(n => n.role === 'host').map(n => [n.name, n.rack])).toEqual([['r03c01n1', 'R03_C01'], ['r03c02n1', 'R03_C02']]);
    // 2 hosts × 4 rails, 4 leaves × 2 spines
    expect(l.links.filter(k => k.kind === 'access')).toHaveLength(8);
    expect(l.links.filter(k => k.kind === 'trunk')).toHaveLength(8);
    // Every host reaches each rail's leaf once
    for (const host of ['r03c01n1', 'r03c02n1'])
      expect(l.links.filter(k => k.b.node === host).map(k => k.a.node)).toEqual(['leaf01', 'leaf02', 'leaf03', 'leaf04']);
    expect([l.cpu, l.memoryGiB]).toEqual([6 * SWITCH_SIZE.cpu + 2 * HOST_SIZE.cpu, (6 * SWITCH_SIZE.memoryMiB + 2 * HOST_SIZE.memoryMiB) / 1024]);
  });

  it('never reuses an interface or an address', () => {
    const l = lab(8, {hostsPerRack: 4});
    const ends = l.links.flatMap(k => [k.a, k.b]);
    expect(new Set(ends.map(e => `${e.node}:${e.iface}`)).size).toBe(ends.length);
    const ips = ends.flatMap(e => e.ip ? [e.ip] : []);
    expect(new Set(ips).size).toBe(ips.length);
    expect(ips).toHaveLength(8 * 4 * 4 * 2);
    for (const k of l.links.filter(k => k.kind === 'access')){
      // A /31 pair: same prefix, the leaf on the even address
      const [a, b] = [k.a.ip!, k.b.ip!].map(ip => ip.replace('/31', '').split('.').map(Number));
      expect(a!.slice(0, 3)).toEqual(b!.slice(0, 3));
      expect([a![3]! % 2, b![3]! - a![3]!]).toEqual([0, 1]);
      expect(a![3]).toBeLessThan(256);
    }
    for (const e of ends) expect(e.iface.length).toBeLessThanOrEqual(15);
    for (const n of l.nodes) expect(n.name).toMatch(/^[a-z][a-z0-9]*$/);
  });

  it('gives each switch the commands for its own ports', () => {
    const l = lab(2);
    expect(l.commands.leaf01).toEqual([
      'nv set system hostname leaf01',
      'nv set interface lo ip address 10.255.1.1/32',
      'nv set interface swp1 ip address 10.1.0.0/31',
      'nv set interface swp2 ip address 10.1.0.8/31',
      'nv set interface swp3',
      'nv set interface swp4',
      'nv set router bgp autonomous-system 65101',
      'nv set router bgp router-id 10.255.1.1',
      'nv set vrf default router bgp neighbor swp3 remote-as external',
      'nv set vrf default router bgp neighbor swp4 remote-as external',
      'nv set vrf default router bgp address-family ipv4-unicast redistribute connected',
    ]);
    expect(l.commands.spine02!.filter(c => c.includes('neighbor'))).toHaveLength(4);
    expect(l.commands.spine02!.some(c => c.includes('ip address 10.1.'))).toBe(false);
    // Both ends of a trunk name each other's port
    for (const k of l.links.filter(k => k.kind === 'trunk'))
      for (const e of [k.a, k.b]) expect(l.commands[e.node]).toContain(`nv set vrf default router bgp neighbor ${e.iface} remote-as external`);
    // Each interface has its own metric and its own table, selected by the source address
    expect(l.netplan.r03c01n1).toContain('eth1:\n      addresses: [10.1.0.1/31]\n      routes:\n        - {to: 10.1.0.0/16, via: 10.1.0.0, metric: 101}\n        - {to: 10.1.0.0/16, via: 10.1.0.0, table: 101}');
    expect(l.netplan.r03c01n1).toContain('eth2:\n      addresses: [10.1.0.3/31]\n      routes:\n        - {to: 10.1.0.0/16, via: 10.1.0.2, metric: 102}');
    expect(l.netplan.r03c01n1).toContain('      routing-policy:\n        - {from: 10.1.0.3, table: 102}');
    expect(Object.keys(l.netplan)).toEqual(['r03c01n1', 'r03c02n1']);
  });

  it('writes adaptive routing in the syntax of the chosen release and never applies it', () => {
    expect([stateSyntax('cumulus-vx-5.16.1'), stateSyntax('cumulus-vx-5.15.0'), stateSyntax('cumulus-vx-5.14.0'), stateSyntax('cumulus-vx-5.9.2'), stateSyntax('cumulus-vx-6.0.0')])
      .toEqual([true, true, false, false, true]);
    expect(lab(2).practice.leaf01).toEqual(['nv set qos roce mode lossless', 'nv set router adaptive-routing state enabled',
      'nv set interface swp3 router adaptive-routing state enabled', 'nv set interface swp4 router adaptive-routing state enabled']);
    expect(lab(2, {image: 'cumulus-vx-5.12.1'}).practice.leaf01![1]).toBe('nv set router adaptive-routing enable on');
    const applied = JSON.stringify(airTopology(lab(2, {preconfigure: true})));
    expect(applied).toContain(`nv config patch ${LAB_DIR}/fabric.txt`);
    expect(applied).not.toContain('nv config patch /home/cumulus/datahall/roce-practice.txt');
    expect(applied).not.toContain('nv config replace');
  });

  it('cleans the options', () => {
    expect(lab(2, {hostsPerRack: 99}).nodes.filter(n => n.role === 'host')).toHaveLength(8);
    expect(lab(2, {hostsPerRack: 0}).nodes.filter(n => n.role === 'host')).toHaveLength(2);
    expect(cleanImage(' cumulus-vx-5.19.0 ', 'x')).toBe('cumulus-vx-5.19.0');
    expect(cleanImage('generic/ubuntu2404', 'x')).toBe('generic/ubuntu2404');
    for (const bad of ['', 'a b', '"},{"', 'x'.repeat(65), '../etc']) expect(cleanImage(bad, 'fallback'), bad).toBe('fallback');
    expect(lab(2, {image: '"; rm -rf /'}).options.image).toBe(DEFAULT_LAB.image);
  });

  it('follows the plan when options change the wiring', () => {
    // A plain leaf-spine has no rails: a rack's hosts connect to the leaves that rack uses
    const plain = lab(2, {}, {railOptimized: false});
    expect(plain.nodes.filter(n => n.role === 'leaf').every(n => n.rail === undefined)).toBe(true);
    const f = fabric(2, {railOptimized: false});
    expect(plain.nodes.filter(n => n.role !== 'host')).toHaveLength(f.planes[0]!.switches.length);
    expect(plain.links.filter(k => k.kind === 'trunk')).toHaveLength(f.planes[0]!.trunks.length);
    // The second plane is a lab of its own
    const second = buildLab(fabric(2).planes[1]!, 4, DEFAULT_LAB) as Lab;
    expect(second.name).toBe('datahall-gb300-plane2');
    expect(second.nodes.map(n => n.name)).toEqual(lab(2).nodes.map(n => n.name));
  });

  it('refuses a plane with a third tier', () => {
    const plane = fabric(2).planes[0]!;
    expect(buildLab({...plane, switches: [...plane.switches, {role: 'core', number: 1, rack: null, slot: 0}]}, 4, DEFAULT_LAB)).toBe('tiers');
    expect(buildLab({...plane, access: []}, 4, DEFAULT_LAB)).toBe('empty');
  });
});

describe('DSX Air topology', () => {
  type Air = {format: string; name: string; ztp: null; content: {
    nodes: Record<string, {os: string; cpu: number; memory: number; storage: number; labels: Record<string, unknown>}>;
    links: {node: string; interface: string}[][];
    instructions: {node: string; executor: string; data: {files: {path: string; content: string}[]; post_commands?: string[]}}[];
  }};
  const air = (l: Lab) => JSON.parse(airText(l)) as Air;

  for (const sample of AIR_SAMPLES){
    it(`checks the published ${sample.type} lab against the share link and expected wiring`, () => {
      const {type, hash, preconfigure} = sample;
      expect(readFileSync(new URL('README.md', AIR_DIR), 'utf8')).toContain(hash);
      const text = readFileSync(new URL(type + '.json', AIR_DIR), 'utf8');
      expect(text).toBe(renderAirSample(sample));
      const {name, content: {nodes, links, instructions}} = JSON.parse(text) as Air;
      expect(name).toBe(`datahall-${type}-plane1`);
      const byRole = (role: string) => Object.keys(nodes).filter(n => nodes[n].labels.role === role);
      const leaves = byRole('leaf'), spines = byRole('spine'), hosts = byRole('host');
      const racks = type === 'gb300' ? 2 : 3;
      expect([leaves.length, spines.length, hosts.length]).toEqual([4, 2, racks]);
      expect(Object.keys(nodes)).toHaveLength(6 + racks);
      expect(Object.values(nodes).reduce((sum, n) => sum + n.cpu, 0)).toBe(12 + racks);
      expect(Object.values(nodes).reduce((sum, n) => sum + n.memory, 0)).toBe((24 + racks) * 1024);

      // Each host and each spine connects once to every leaf. No management ports or duplicate endpoints.
      expect(links).toHaveLength(4 * racks + 8);
      expect(links.map(pair => pair.map(e => e.node).join('/')).sort())
        .toEqual(leaves.flatMap(leaf => [...hosts, ...spines].map(peer => leaf + '/' + peer)).sort());
      const ports = links.flat().map(e => {
        expect(e.interface).toMatch(hosts.includes(e.node) ? /^eth[1-4]$/ : /^swp[1-9]\d*$/);
        return e.node + '/' + e.interface;
      });
      expect(new Set(ports).size).toBe(2 * links.length);

      expect(instructions.map(i => i.node).sort()).toEqual(Object.keys(nodes).sort());
      for (const {node, executor, data} of instructions){
        expect(executor).toBe('file');
        if (hosts.includes(node)){
          expect(data.files.map(f => f.path)).toEqual(['/etc/netplan/60-datahall.yaml']);
          expect(data.post_commands).toEqual(['chmod 600 /etc/netplan/60-datahall.yaml', 'netplan apply']);
          for (const [, end] of links.filter(pair => pair[1].node === node))
            expect(data.files[0].content).toContain(`    ${end.interface}:\n`);
        } else {
          expect(data.files.map(f => f.path)).toEqual([`${LAB_DIR}/fabric.txt`, `${LAB_DIR}/roce-practice.txt`]);
          expect(data.files[0].content).toContain(`nv set system hostname ${node}\n`);
          expect(data.files[0].content).not.toMatch(/roce|adaptive-routing/);
          expect(data.post_commands).toEqual(preconfigure ? [`nv config patch ${LAB_DIR}/fabric.txt`, 'nv config apply -y'] : undefined);
        }
      }
    });
  }

  it('uses the documented envelope, node keys and link form', () => {
    const l = lab(2), a = air(l);
    expect([a.format, a.name, a.ztp]).toEqual(['JSON', 'datahall-gb300-plane1', null]);
    expect(Object.keys(a.content)).toEqual(['nodes', 'links', 'instructions']);
    expect(a.content.nodes.leaf01).toEqual({os: 'cumulus-vx-5.16.1', cpu: 2, memory: 4096, storage: 20, labels: {role: 'leaf', rail_index: 1}});
    expect(a.content.nodes.spine01!.labels).toEqual({role: 'spine'});
    expect(a.content.nodes.r03c01n1).toEqual({os: 'generic/ubuntu2404', cpu: 1, memory: 1024, storage: 10, labels: {role: 'host', rack_name: 'R03_C01'}});
    expect(a.content.links).toHaveLength(l.links.length);
    expect(a.content.links[0]).toEqual([{node: 'leaf01', interface: 'swp1'}, {node: 'r03c01n1', interface: 'eth1'}]);
    // Air reserves eth0 for management, and every link names nodes that exist
    for (const pair of a.content.links) for (const e of pair){
      expect(e.interface).not.toBe('eth0');
      expect(a.content.nodes[e.node]).toBeDefined();
    }
  });

  it('leaves switches unconfigured by default, with the answer key on disk', () => {
    const a = air(lab(2));
    expect(a.content.instructions).toHaveLength(8);
    const leaf = a.content.instructions.find(i => i.node === 'leaf01')!;
    expect(leaf.executor).toBe('file');
    expect(leaf.data.files.map(f => f.path)).toEqual([`${LAB_DIR}/fabric.txt`, `${LAB_DIR}/roce-practice.txt`]);
    expect(leaf.data.files[0]!.content).toBe(lab(2).commands.leaf01!.join('\n') + '\n');
    expect(leaf.data.post_commands).toBeUndefined();
    expect(air(lab(2, {preconfigure: true})).content.instructions.find(i => i.node === 'leaf01')!.data.post_commands)
      .toEqual([`nv config patch ${LAB_DIR}/fabric.txt`, 'nv config apply -y']);
    // Hosts always get their addresses: the practice is on the switches
    const host = a.content.instructions.find(i => i.node === 'r03c01n1')!;
    expect(host.data.files[0]!.path).toBe('/etc/netplan/60-datahall.yaml');
    expect(host.data.post_commands).toContain('netplan apply');
  });
});

describe('starter lab', () => {
  it('is one plane of the two-rack reference plan', () => {
    const l = starterLab(CAT, CABLES)!;
    expect(l.nodes.map(n => n.role).sort().join()).toBe('host,host,leaf,leaf,leaf,leaf,spine,spine');
    expect(l.links).toHaveLength(16);
    expect([l.name, l.options]).toEqual(['datahall-gb300-plane1', DEFAULT_LAB]);
    expect(l.commands.leaf01).toEqual(lab(2).commands.leaf01);
  });
});
