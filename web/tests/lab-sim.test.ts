import {describe, expect, it} from 'vitest';
import {CABLES, CAT} from '../src/catalog.ts';
import {DEFAULT_FABRIC, hallFabric} from '../src/fabric.ts';
import {buildLab, DEFAULT_LAB, type Lab} from '../src/lab-export.ts';
import {drawChallenge, repairLink, REDISTRIBUTE, roceFaults, ROCE_ROUNDS, roundSetup, starterCaseId, starterMode, type Challenge} from '../src/lab-config.ts';
import {challengeReview, guidedRepair} from '../src/lab-review.ts';
import {buildSim, checkRepair, checkRoce, complete, HELP, ping, previewSwitch, prompt, run, solve, START, trace, type SimState} from '../src/lab-sim.ts';
import type {Item} from '../src/types.ts';

const row = (type: string, z: number, n: number): Item[] => Array.from({length: n}, (_, i) => ({type, x: i, z}));
const lab = (racks: number, options = {}): Lab => {
  const f = hallFabric([...row('gb300', 2, racks), ...row('sx', 4, 11)], CAT, CABLES, {...DEFAULT_FABRIC, network: 'spectrumx'});
  const built = buildLab(f.planes[0]!, f.modeled[0]!.rails, {...DEFAULT_LAB, ...options});
  if (typeof built === 'string') throw new Error(built);
  return built;
};
// Two racks: four leaves (one per rail), two spines, one host per rack with a NIC on every rail
const L = lab(2), sim = buildSim(L);
const link = (a: string, b: string) => L.links.findIndex(l => l.a.node === a && l.b.node === b);
const cut = (...pairs: [string, string][]): SimState => ({links: Object.fromEntries(pairs.map(([a, b], i) => [link(a, b), {down: true, at: 650 + i}]))});
const out = (node: string, line: string, state = START) => run(sim, solve(sim, state), node, line, 700);
const lines = (node: string, line: string, state = START) => out(node, line, state).out.join('\n');
const WRAPPER = `vrf-wrapper.sh: switching to vrf "default"; use '--no-vrf-switch' to disable`;

describe('fabric state follows the configuration and the links', () => {
  it('brings up every session and learns every prefix on a healthy fabric', () => {
    const net = solve(sim, START);
    expect(Object.values(net.sessions).flat().filter(s => s.up)).toHaveLength(16);
    // A leaf reaches another leaf through both spines, and the spines directly
    const rib = net.rib.leaf01!;
    expect(rib.find(r => r.prefix === '10.255.1.2/32')!.hops.map(h => h.iface)).toEqual(['swp3', 'swp4']);
    expect(rib.find(r => r.prefix === '10.255.2.1/32')!.hops.map(h => h.iface)).toEqual(['swp3']);
    expect(rib.filter(r => r.proto === 'connected').map(r => r.prefix)).toEqual(['10.1.0.0/31', '10.1.0.8/31', '10.255.1.1/32']);
    expect(net.bgp.leaf01!.get('10.255.1.2/32')!.map(p => [p.iface, p.asPath.join(' '), p.best, p.multipath])).toEqual([
      ['swp3', '65200 65102', true, true], ['swp4', '65200 65102', false, true]]);
    // The spines share one AS, so a spine rejects the other's routes and cannot reach it
    expect(net.rib.spine01!.some(r => r.prefix === '10.255.2.2/32')).toBe(false);
    expect(lines('spine01', 'ping spine02')).toBe(`${WRAPPER}\n/usr/share/mgmt-vrf/bin/ping: connect: Network is unreachable`);
  });

  it('counts advertised prefixes the way the session table shows them', () => {
    const s = solve(sim, START).sessions.leaf01!;
    // A leaf sends its loopback and two host subnets; a spine holds 13 prefixes, 3 of them learned from this leaf
    expect(s.map(x => [x.iface, x.peer, x.peerAs, x.sent, x.received])).toEqual([['swp3', 'spine01', 65200, 3, 10], ['swp4', 'spine02', 65200, 3, 10]]);
  });

  it('lists only eligible neighbors under advertised-to and agrees with the session prefix counts', () => {
    const command = 'nv show vrf default router bgp address-family ipv4-unicast route ';
    const staged = run(sim, solve(sim, START), 'leaf02', 'nv set router bgp autonomous-system 65101', 700).next!;
    const conflict = run(staged, solve(staged, START), 'leaf02', 'nv config apply', 701).next!;
    for (const current of [sim, conflict]){
      const net = solve(current, START);
      const advertised = (node: string, prefix: string) =>
        run(current, net, node, command + prefix, 702).out.join('\n').split('advertised-to')[1];
      expect(advertised('leaf02', '10.255.1.2/32')).toMatch(/spine01[\s\S]*spine02/);
      for (const spine of ['spine01', 'spine02']){
        const peers = advertised(spine, '10.255.1.2/32');
        expect(peers.includes('leaf01')).toBe(current === sim);
        expect(peers).not.toContain('leaf02');
        expect(peers).toContain('leaf03');
        const lists = [...net.bgp[spine].keys()].map(prefix => advertised(spine, prefix));
        for (const session of net.sessions[spine]){
          expect(lists.filter(list => list.includes(session.peer))).toHaveLength(session.sent);
        }
      }
    }
    const line = command + '10.255.1.2/32';
    expect(out('leaf02', line, cut(['leaf02', 'spine02'])).out.join('\n')).not.toContain('spine02');
  });

  it('lets every host address reach every other, on every rail', () => {
    const net = solve(sim, START), hosts = L.nodes.filter(n => n.role === 'host').map(n => sim.devices[n.name]!);
    for (const from of hosts) for (const to of hosts) for (const port of from.ports) for (const list of Object.values(to.addresses)){
      const p = ping(sim, net, from.name, list[0]!.split('/')[0]!, port.name);
      expect(p.replied, `${from.name} ${port.name} → ${list[0]}`).toBe(true);
    }
  });

  it('takes a session down with its link and keeps forwarding over the other spine', () => {
    const state = cut(['leaf01', 'spine01']), net = solve(sim, state);
    expect(net.sessions.leaf01!.map(s => [s.iface, s.up, s.reason])).toEqual([['swp3', false, 'Interface down'], ['swp4', true, '']]);
    expect(net.sessions.spine01!.find(s => s.peer === 'leaf01')).toMatchObject({up: false, since: 650});
    expect(net.rib.leaf01!.find(r => r.prefix === '10.255.1.2/32')!.hops.map(h => h.iface)).toEqual(['swp4']);
    // spine01 no longer hears leaf01, and cannot learn its prefixes from spine02's AS either
    expect(net.rib.spine01!.some(r => r.prefix === '10.255.1.1/32')).toBe(false);
    expect(lines('leaf01', 'ping leaf02', state)).toContain('3 packets transmitted, 3 received, 0% packet loss');
    expect(lines('leaf01', 'nv show vrf default router bgp neighbor', state)).toMatch(/swp3 +idle +0:00:50/);
    expect(lines('spine01', 'nv show vrf default router bgp neighbor swp1', state)).toMatch(/last-reset-reason +Interface down/);
  });

  it('isolates a leaf that loses both uplinks and fails a host over to another rail', () => {
    const state = cut(['leaf01', 'spine01'], ['leaf01', 'spine02'], ['leaf01', 'r03c01n1']), net = solve(sim, state);
    expect(net.rib.leaf01!.map(r => r.prefix)).toEqual(['10.1.0.8/31', '10.255.1.1/32']);
    expect(lines('leaf02', 'ping leaf01', state)).toBe(`${WRAPPER}\n/usr/share/mgmt-vrf/bin/ping: connect: Network is unreachable`);
    // The host's first rail is gone, so its lowest remaining metric is the second rail
    expect(lines('r03c01n1', 'ip route', state).split('\n')[0]).toBe('10.1.0.0/16 via 10.1.0.2 dev eth2 proto static metric 102');
    expect(trace(sim, net, 'r03c01n1', '10.255.1.3').hops.map(h => h.node)).toEqual(['leaf02', 'spine01', 'leaf03']);
    // The other rack's first-rail address sits behind the isolated leaf
    expect(lines('r03c01n1', 'ping r03c02n1', state)).toContain('From 10.1.0.2 icmp_seq=1 Destination Net Unreachable');
    expect(lines('r03c01n1', 'ping 10.1.0.11', state)).toContain('3 received');
  });

  it('converges on the eight-rack plan with every leaf loopback reachable from every leaf', () => {
    const big = lab(8), s = buildSim(big), net = solve(s, START);
    const leaves = big.nodes.filter(n => n.role === 'leaf'), spines = big.nodes.filter(n => n.role === 'spine');
    expect([leaves.length, spines.length]).toEqual([16, 6]);
    expect(Object.values(net.sessions).flat().every(x => x.up)).toBe(true);
    for (const a of leaves) for (const b of leaves) if (a !== b){
      expect(net.rib[a.name]!.find(r => r.prefix === `${b.loopback}/32`)!.hops).toHaveLength(spines.length);
      expect(ping(s, net, a.name, b.loopback!).replied).toBe(true);
    }
  });
});

describe('commands', () => {
  it('prints tables whose header, rule and rows share their columns', () => {
    for (const cmd of ['nv show interface', 'nv show vrf default router bgp neighbor', 'nv show vrf default router rib ipv4 route', 'nv show vrf default router bgp address-family ipv4-unicast route']){
      const o = out('leaf01', cmd).out, rule = o.findIndex(l => /^-+( +-+)+$/.test(l));
      expect(rule, cmd).toBeGreaterThan(0);
      const starts = [...o[rule]!.matchAll(/-+/g)].map(m => m.index);
      for (const l of [o[rule - 1]!, ...o.slice(rule + 1)]) for (const at of starts.slice(1)) if (l.length > at) expect(l[at - 1], `${cmd}: ${l}`).toBe(' ');
    }
    expect(lines('leaf01', 'nv show interface')).toMatch(/swp3 +up +up +1G +9216 +swp +spine01 +swp1/);
    expect(lines('leaf01', 'nv show vrf default router rib ipv4 route 10.255.1.2/32')).toMatch(/1 +bgp +254 +\d+ +20 +0 +fe80::\S+ +swp3 +1 +iA\n +fe80::\S+ +swp4/);
    expect(lines('leaf01', 'nv show router bgp')).toMatch(/autonomous-system +65101 +65101/);
    expect(lines('leaf01', 'nv show system')).toMatch(/product-release +5\.16\.1/);
  });

  it('shows the applied configuration as the commands that built it', () => {
    // Sorted, with the settings each command implies and consecutive ports merged into a range
    expect(out('leaf01', 'nv config show -o commands').out).toEqual(['interface eth0 ip address dhcp', 'interface eth0 ip vrf mgmt', 'interface eth0 type eth',
      'interface lo ip address 10.255.1.1/32', 'interface lo type loopback', 'interface swp1 ip address 10.1.0.0/31', 'interface swp1-4 type swp', 'interface swp2 ip address 10.1.0.8/31',
      'router bgp autonomous-system 65101', 'router bgp router-id 10.255.1.1', 'router bgp state enabled', 'system hostname leaf01',
      `${REDISTRIBUTE} state enabled`, 'vrf default router bgp address-family ipv4-unicast state enabled',
      'vrf default router bgp neighbor swp3 remote-as external', 'vrf default router bgp neighbor swp3 type unnumbered',
      'vrf default router bgp neighbor swp4 remote-as external', 'vrf default router bgp neighbor swp4 type unnumbered', 'vrf default router bgp state enabled'].map(l => 'nv set ' + l));
    expect(out('leaf01', `cat /home/cumulus/datahall/fabric.txt`).out).toEqual(L.commands.leaf01);
    expect(out('leaf01', 'cat datahall/roce-practice.txt').out).toEqual(L.practice.leaf01);
    const yaml = lines('leaf01', 'nv config show');
    expect(yaml).toContain('        autonomous-system: 65101');
    expect(yaml).toContain('              swp3:\n                remote-as: external');
    expect(lines('r03c01n1', 'cat /etc/netplan/60-datahall.yaml')).toBe(L.netplan.r03c01n1!.trimEnd());
  });

  it('accepts shortened keywords and sudo, and names what it does not do', () => {
    expect(out('leaf01', 'nv sh int swp1 ip addr').out).toEqual(['', '-------------------------', '10.1.0.0/31', 'fe80::4ab0:2dff:fe00:1/64']);
    expect(out('leaf01', 'sudo nv show interface lo ip address').out).toEqual(['', '-------------', '10.255.1.1/32', '127.0.0.1/8', '::1/128']);
    expect(out('leaf01', 'nv s')).toMatchObject({out: ['Error: Ambiguous Command:', '  show', '  set'], note: {key: 'ambiguous'}});
    expect(out('leaf01', 'nv set interface swp9 ip address 10.0.0.1/31').note?.key).toBe('invalidEdit');
    expect(out('leaf01', 'nv config apply -y').note!.key).toBe('noPending');
    expect(out('leaf01', 'nv show interface swp99').note).toEqual({key: 'noInterface', arg: 'swp99'});
    expect(out('leaf01', 'nv show vrf default router bgp neighbor swp1').note!.key).toBe('noNeighbor');
    expect(out('leaf01', 'nv show vrf default router rib ipv4 route 10.9.9.9/32').note!.key).toBe('noRoute');
    expect(out('leaf01', 'nv show vrf default router')).toMatchObject({out: ['  bgp', '  rib'], note: {key: 'incomplete'}});
    expect(out('leaf01', 'nv show interface -o json').note!.key).toBe('unsupported');
    expect(out('leaf01', 'vtysh').note).toEqual({key: 'unsupported', arg: 'vtysh'});
    expect(out('leaf01', 'ping nowhere').note).toEqual({key: 'noHost', arg: 'nowhere'});
    expect(out('leaf01', 'cat /etc/shadow').note!.key).toBe('noFile');
    expect(out('r03c01n1', 'nv show interface').out).toEqual(['nv: command not found']);
    expect(out('leaf01', 'clear')).toEqual({out: [], clear: true});
    expect(out('leaf01', '   ')).toEqual({out: []});
    // An inherited property name is not a keyword, a device or a file
    for (const word of ['constructor', 'toString', '__proto__']){
      expect(out('leaf01', `nv show ${word}`).note!.key, word).toBe('unsupported');
      expect(out('leaf01', `ping ${word}`).note!.key, word).toBe('noHost');
      expect(out('leaf01', `cat ${word}`).note!.key, word).toBe('noFile');
    }
  });

  it('answers every command its help lists', () => {
    const fill = (h: string, host: boolean) => h.replace('<setting>', 'interface swp3').replace('<interface>', host ? 'eth1' : 'swp3').replace('<prefix>', '10.255.1.2/32').replace('<address or device>', 'leaf02');
    for (const [node, list] of [['leaf01', HELP.switch], ['r03c01n1', HELP.host]] as const) for (const h of list){
      const r = out(node, fill(h, node !== 'leaf01'));
      if (h.endsWith('-practice.txt') && h.startsWith('nv config patch ')) expect(r.note?.key, h).toBe('staged');
      else if (h.startsWith('nv set ') || h.startsWith('nv config patch ')) expect(r.note?.key, h).toBe('unchanged');
      else if (h.startsWith('nv unset ')) expect(r.note?.key, h).toBe('staged');
      else if (h === 'nv config diff' || h === 'nv config apply') expect(r.note?.key, h).toBe('noPending');
      else if (h.includes(' qos roce ')) expect(r.note?.key, h).toBe('noRoce');   // RoCE is off on the configured fabric
      // The fabric has no tenant VRF: the lab says so, and Linux prints its own error
      else if (h.includes('<vrf>')) expect(r.note?.key ?? r.out[0], h).toBe(h.startsWith('ip ') ? 'Error: argument "<vrf>" is wrong: Invalid VRF' : 'noVrf');
      else expect(r.note, h).toBeUndefined();
      if (h !== 'clear' && !r.note) expect(r.out.length, h).toBeGreaterThan(0);
    }
    expect(out('leaf01', 'help')).toMatchObject({note: {key: 'help'}, out: HELP.switch.map(h => `  ${h}`)});
  });

  it('pings and traces by address or name', () => {
    expect(lines('r03c01n1', 'ping -I eth2 10.1.0.11')).toContain('PING 10.1.0.11 (10.1.0.11) from 10.1.0.3 eth2: 56(84) bytes of data.\n64 bytes from 10.1.0.11: icmp_seq=1 ttl=63');
    expect(out('r03c01n1', 'traceroute 10.1.0.11').out.slice(1).map(l => l.trim().split(/\s+/)[1])).toEqual(['10.1.0.0', '10.255.2.1', '10.255.1.2', '10.1.0.11']);
    expect(lines('leaf01', 'ping leaf01')).toContain('ttl=64');
    expect(out('r03c01n1', 'ping -I eth9 leaf01').note).toEqual({key: 'noInterface', arg: 'eth9'});
  });

  it('completes keywords, interfaces and prefixes', () => {
    const net = solve(sim, START), c = (node: string, line: string) => complete(sim, net, node, line);
    expect(c('leaf01', 'nv sh')).toEqual({line: 'nv show ', options: []});
    expect(c('leaf01', 'nv s')).toEqual({line: 'nv s', options: ['set', 'show']});
    expect(c('leaf01', 'nv show interface s')).toEqual({line: 'nv show interface swp', options: []});
    expect(c('leaf01', 'nv show interface swp')).toEqual({line: 'nv show interface swp', options: ['swp1', 'swp2', 'swp3', 'swp4']});
    expect(c('leaf01', 'nv show vrf default router bgp neighbor swp')).toEqual({line: 'nv show vrf default router bgp neighbor swp', options: ['swp3', 'swp4']});
    expect(c('leaf01', 'nv show vrf default router rib ipv4 route 10.255.2')).toEqual({line: 'nv show vrf default router rib ipv4 route 10.255.2.', options: []});
    expect(c('leaf01', 'tr')).toEqual({line: 'traceroute ', options: []});
    expect(c('r03c01n1', 'n')).toEqual({line: 'n', options: []});
    expect(c('r03c01n1', 'ping -I eth')).toMatchObject({options: ['eth1', 'eth2', 'eth3', 'eth4']});
    expect(c('leaf01', 'ping sp')).toEqual({line: 'ping spine0', options: []});
  });

  it('uses each system’s prompt', () => {
    expect([prompt(sim.devices.leaf01!), prompt(sim.devices.r03c01n1!)]).toEqual(['cumulus@leaf01:mgmt:~$', 'ubuntu@r03c01n1:~$']);
  });
});

describe('switch configuration practice', () => {
  const neighbor = 'vrf default router bgp neighbor swp3';
  const restore = `nv set ${neighbor} remote-as external`;
  const patch = 'nv config patch /home/cumulus/datahall/fabric.txt';
  const session = (mode: Parameters<typeof buildSim>[1] = 'ready', design = L, variant = 0) => {
    let current = buildSim(design, mode, variant);
    return {
      get sim(){ return current; },
      get net(){ return solve(current, START); },
      send(cmd: string, node = 'leaf01'){
        const r = run(current, solve(current, START), node, cmd, 800);
        current = r.next ?? current;
        return r;
      },
    };
  };

  it('previews both directions of change once per link, using the applied peer and current cables', () => {
    const s = session('repair');
    s.send(restore);
    s.send('nv unset vrf default router bgp neighbor swp4');
    s.send('nv unset interface swp1', 'spine01');
    const before = structuredClone(s.sim), net = s.net;
    const up = {iface: 'swp3', peer: 'spine01', peerIface: 'swp1', up: true};
    const down = {iface: 'swp4', peer: 'spine02', peerIface: 'swp1', up: false};
    expect(previewSwitch(s.sim, net, START, 'leaf01').sessions).toEqual([up, down]);
    expect(previewSwitch(s.sim, net, START, 'spine01').sessions).toEqual([]);
    const broken = cut(['leaf01', 'spine01']);
    expect(previewSwitch(s.sim, solve(s.sim, broken), broken, 'leaf01').sessions).toEqual([down]);
    expect(s.sim).toEqual(before);
    expect(net).toEqual(s.net);
    s.send('nv config apply');
    expect(s.net.sessions.leaf01.map(x => [x.iface, x.up])).toEqual([['swp3', true]]);
    expect(previewSwitch(s.sim, s.net, START, 'leaf01').sessions).toEqual([]);
    expect(previewSwitch(s.sim, s.net, START, 'spine01').sessions).toEqual([
      {iface: 'swp1', peer: 'leaf01', peerIface: 'swp3', up: false},
    ]);
  });

  it('lists only previously established spine sessions when a local AS is removed', () => {
    const s = session('as-mismatch');
    s.send('nv unset router bgp autonomous-system', 'spine01');
    const preview = previewSwitch(s.sim, s.net, START, 'spine01').sessions;
    expect(preview.map(p => p.peer)).toEqual(['leaf02', 'leaf03', 'leaf04']);
    expect(preview.every(p => !p.up)).toBe(true);
    s.send('nv config apply', 'spine01');
    expect(s.net.sessions.spine01.every(n => !n.up)).toBe(true);
  });

  it('distinguishes a route-only change and a session restart from a change in established state', () => {
    const s = session('missing-route');
    s.send('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
    expect(previewSwitch(s.sim, s.net, START, 'leaf01').sessions).toEqual([]);
    expect(checkRepair(s.sim, s.net, repairLink(L)!)).toMatchObject({returnRoute: false, replied: false});
    s.send('nv config apply');
    expect(checkRepair(s.sim, s.net, repairLink(L)!)).toMatchObject({complete: true});
    s.send('nv set router bgp autonomous-system 65150');
    expect(previewSwitch(s.sim, s.net, START, 'leaf01').sessions).toEqual([]);
    expect(previewSwitch(s.sim, s.net, START, 'r03c01n1').sessions).toEqual([]);
  });

  it('projects the return route and reply independently using only the selected switch', () => {
    const s = session(), target = repairLink(L)!;
    s.send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected', 'spine01');
    s.send('nv unset interface swp3');
    expect(previewSwitch(s.sim, s.net, START, 'spine01').connectivity).toBeUndefined();
    const preview = previewSwitch(s.sim, s.net, START, 'spine01', target);
    expect(preview.sessions).toEqual([]);
    expect(preview.connectivity).toEqual({
      current: {prefix: '10.255.1.1/32', spinePrefix: '10.255.2.1/32', returnRoute: true, forwardRoute: true, replied: true},
      projected: {prefix: '10.255.1.1/32', spinePrefix: '10.255.2.1/32', returnRoute: true, forwardRoute: false, replied: false},
      asMismatches: [],
    });
    expect(checkRepair(s.sim, s.net, target).complete).toBe(true);
    s.send('nv config apply', 'spine01');
    expect(checkRepair(s.sim, s.net, target)).toMatchObject(preview.connectivity!.projected);
    expect(previewSwitch(s.sim, s.net, START, 'spine01', target).connectivity).toBeUndefined();
  });

  it('repairs the missing neighbor only on apply, retaining the answer key and independent link state', () => {
    const s = session('repair'), original = JSON.stringify(L);
    const before = s.sim.devices;
    expect(s.send('ping spine01').out.join(' ')).toContain('Network is unreachable');
    expect(s.send('ping leaf02').out.join(' ')).toContain('3 received');
    expect(s.net.sessions.spine01[0].reason).toBe('Waiting for peer');
    expect(s.send(restore).note?.key).toBe('staged');
    expect(s.send('nv config diff').out).toEqual(['+ ' + restore]);
    expect(s.send('nv config show -o commands').out).not.toContain(restore);
    expect(s.send('nv config show --pending -o commands').out).toContain(restore);
    expect(s.send('cat datahall/fabric.txt').out).toContain(restore);
    expect(s.sim.devices).toBe(before);
    expect(s.send('nv config apply -y').note?.key).toBe('applied');
    expect(s.net.sessions.leaf01[0]).toMatchObject({up: true, since: 800});
    expect(s.send('ping spine01').out.join(' ')).toContain('3 received');
    expect(solve(s.sim, cut(['leaf01', 'spine01'])).sessions.leaf01[0].up).toBe(false);
    expect(s.send('nv config diff').note?.key).toBe('noPending');
    expect(JSON.stringify(L)).toBe(original);
  });

  it('keeps the uplink and leaf neighbor intact until the missing spine neighbor is restored', () => {
    const s = session('missing-peer'), target = repairLink(L)!;
    const check = () => checkRepair(s.sim, s.net, target);
    const repair = () => guidedRepair(s.sim, target, check());
    const fix = 'nv set vrf default router bgp neighbor swp1 remote-as external';
    expect(s.sim.challenge).toBeUndefined();
    for (const [name, commands] of Object.entries(L.commands)){
      expect(s.sim.devices[name].commands).toEqual(name === 'spine01' ? commands.filter(c => c !== fix) : commands);
    }
    expect(s.net.linkUp.every(Boolean)).toBe(true);
    expect(check()).toMatchObject({session: {up: false, reason: 'Waiting for peer'}, asMatch: true, complete: false});
    expect(s.send('nv show vrf default router bgp neighbor swp1', 'spine01').note?.key).toBe('noNeighbor');
    expect(repair()).toMatchObject({node: 'spine01', command: fix});
    expect(s.send(restore).note?.key).toBe('unchanged');
    s.send(fix, 'spine01');
    expect(check().complete).toBe(false);
    const preview = previewSwitch(s.sim, s.net, START, 'spine01', target);
    expect(preview.sessions).toEqual([{iface: 'swp1', peer: 'leaf01', peerIface: 'swp3', up: true}]);
    expect(preview.connectivity?.projected).toMatchObject({returnRoute: true, forwardRoute: true, replied: true});
    s.send('nv config apply', 'spine01');
    expect(check()).toMatchObject({session: {up: true}, complete: true});
    expect(s.send('ping spine01').out.join(' ')).toContain('3 received');
    expect(repair()).toBeUndefined();

    // The leaf sees the same symptom if the spine loses its local AS, even with a neighbor.
    s.send('nv unset router bgp autonomous-system', 'spine01');
    s.send('nv config apply', 'spine01');
    expect(check()).toMatchObject({session: {reason: 'Waiting for peer'}, asMatch: false, complete: false});
    expect(s.net.sessions.spine01.find(n => n.iface === 'swp1')?.reason).toBe('No local AS');
    expect(repair()).toBeUndefined();
    s.send('nv set router bgp autonomous-system 65200', 'spine01');
    s.send(fix.replace('external', '65155'), 'spine01');
    s.send('nv config apply', 'spine01');
    expect(check().session?.reason).toBe('Bad peer AS');
    expect(repair()).toMatchObject({node: 'spine01', command: fix});
  });

  it('restores the planned local AS and checks all planned sessions, including absent neighbors', () => {
    const s = session('missing-local-as'), target = repairLink(L)!;
    const check = (state = START) => checkRepair(s.sim, solve(s.sim, state), target);
    const hint = () => guidedRepair(s.sim, target, check());
    const fix = 'nv set router bgp autonomous-system 65200';
    for (const [name, commands] of Object.entries(L.commands)){
      expect(s.sim.devices[name].commands).toEqual(name === 'spine01' ? commands.filter(c => c !== fix) : commands);
    }
    expect(s.net.linkUp.every(Boolean)).toBe(true);
    expect(check()).toMatchObject({session: {reason: 'Waiting for peer'}, asMatch: false, complete: false,
      spineSessions: {up: 0, total: 4}});
    expect(s.net.sessions.spine01.map(n => n.reason)).toEqual(Array(4).fill('No local AS'));
    expect(s.net.sessions.spine02.every(n => n.up)).toBe(true);
    expect(hint()).toMatchObject({node: 'spine01', command: fix});

    // An arbitrary AS can bring up every external session but still violates the plan.
    s.send('nv set router bgp autonomous-system 65300', 'spine01');
    s.send('nv config apply', 'spine01');
    expect(check()).toMatchObject({replied: true, asMatch: false, complete: false, spineSessions: {up: 4}});
    expect(hint()?.command).toBe(fix);
    s.send(fix, 'spine01');
    s.send('nv config apply', 'spine01');
    expect(check()).toMatchObject({complete: true, spineSessions: {up: 4, total: 4, down: []}});
    expect(hint()).toBeUndefined();
    s.send('nv unset vrf default router bgp neighbor swp4', 'spine01');
    s.send('nv config apply', 'spine01');
    expect(check()).toMatchObject({replied: true, asMatch: true, complete: false, spineSessions: {up: 3, total: 4, down: [{name: 'swp4'}]}});
  });

  it('previews the spine session count against current cables without grading staged changes', () => {
    const s = session('missing-local-as'), target = repairLink(L)!;
    const disconnected = cut(['leaf04', 'spine01']);
    const preview = (state = START) => previewSwitch(s.sim, solve(s.sim, state), state, 'spine01', target);
    s.send('nv set router bgp autonomous-system 65200', 'spine01');
    expect(preview().sessions.map(p => p.peer)).toEqual(['leaf01', 'leaf02', 'leaf03', 'leaf04']);
    expect(preview().connectivity).toMatchObject({
      current: {spineSessions: {up: 0, total: 4}}, projected: {spineSessions: {up: 4, total: 4}},
    });
    const partial = preview(disconnected).connectivity!.projected;
    expect(partial).toMatchObject({replied: true, spineSessions: {up: 3, total: 4, down: [{name: 'swp4'}]}});
    expect(checkRepair(s.sim, s.net, target).complete).toBe(false);
    s.send('nv config apply', 'spine01');
    expect(checkRepair(s.sim, solve(s.sim, disconnected), target)).toMatchObject({...partial, complete: false});
    expect(checkRepair(s.sim, s.net, target).complete).toBe(true);
    expect(checkRepair(s.sim, solve(s.sim, cut(['leaf04', 'spine02'])), target).complete).toBe(true);
  });

  it('opens only supported exercise names and preserves bare and unknown lab links', () => {
    expect(starterMode(null)).toBeNull();
    for (const value of ['', 'ready', '1', 'constructor', 'unknown']) expect(starterMode(value)).toBe('ready');
    for (const mode of ['as-mismatch', 'missing-route', 'forward-route', 'repair', 'disabled-uplink', 'missing-peer', 'missing-local-as', 'empty', 'challenge', 'peer-challenge', 'route-challenge']) expect(starterMode(mode)).toBe(mode);
  });

  it('keeps the blind return route separate from case 02 on the same trunk', () => {
    const target = repairLink(L)!;
    const numbered: Challenge = {target, fault: 'missing-route'};
    const forward: Challenge = {target, mode: 'route-challenge', fault: 'forward-route'};
    const back: Challenge = {target, mode: 'route-challenge', fault: 'missing-route'};
    expect(starterCaseId(numbered)).toBe('02');
    expect(starterCaseId(forward)).toBeUndefined();
    expect(starterCaseId(back)).toBeUndefined();
    expect(roundSetup(L, 'route-challenge', numbered, false, () => 0)).toEqual(forward);
    expect(roundSetup(L, 'route-challenge', undefined, false, () => 0.99)).toEqual(back);
    expect(roundSetup(L, 'route-challenge', back)).toBe(back);
    expect(roundSetup(L, 'route-challenge', back, true)).toEqual(forward);
    expect(roundSetup(L, 'route-challenge', forward, true)).toEqual(back);
    expect(roundSetup(L, 'challenge', back, false, () => 0)).toEqual({target, fault: 'repair'});
    expect(roundSetup(L, 'peer-challenge', forward, false, () => 0)).toMatchObject({mode: 'peer-challenge'});
    expect(roundSetup({...L, links: []}, 'route-challenge')).toBe('ready');
  });

  it.each(['forward-route', 'missing-route'] as const)('reviews both planned prefixes only after repairing %s', fault => {
    const design = lab(4, {hostsPerRack: 3}), target = repairLink(design)!;
    const round: Challenge = {mode: 'route-challenge', fault, target};
    const s = session(round, design), check = () => checkRepair(s.sim, s.net, target);
    const forward = fault === 'forward-route', leaf = target.a.node, spine = target.b.node;
    const owner = forward ? spine : leaf, other = forward ? leaf : spine;
    const fix = 'nv set ' + REDISTRIBUTE;
    const evidence = forward ? 'Network is unreachable' : '100% packet loss';
    expect(s.sim.mode).toBe('route-challenge');
    expect(Object.values(s.net.sessions).flat().every(n => n.up)).toBe(true);
    expect(check()).toMatchObject({forwardRoute: !forward, returnRoute: forward, replied: false, complete: false});
    expect(s.send('ping ' + spine, leaf).out.join(' ')).toContain(evidence);
    expect(s.send(patch, owner).note?.key).toBe('challengeReference');
    expect(guidedRepair(s.sim, target, check())).toBeUndefined();
    expect(s.send(fix, other).note?.key).toBe('unchanged');
    s.send('nv config apply', other);
    expect(check().complete).toBe(false);
    s.send(fix, owner);
    expect(challengeReview(round, check())).toBeUndefined();
    s.send('nv config apply', owner);
    expect(check()).toMatchObject({forwardRoute: true, returnRoute: true, replied: true, complete: true});
    const review = challengeReview(round, check())!;
    expect(review.debrief!('https://example.test/')).toContain('lab=route-challenge');
    for (const value of [leaf, spine, check().prefix, check().spinePrefix, evidence]) expect(review.cause).toContain(value);
    s.send('nv unset ' + REDISTRIBUTE, owner);
    s.send('nv config apply', owner);
    expect(challengeReview(round, check())).toBeUndefined();
  });

  it('keeps peer rounds separate from numbered challenges and swaps causes only on Next', () => {
    const first = roundSetup(L, 'peer-challenge', undefined, false, () => 0);
    const other = roundSetup(L, 'peer-challenge', undefined, false, () => 0.99);
    const target = repairLink(L)!;
    expect(first).toEqual({mode: 'peer-challenge', fault: 'missing-peer', target});
    expect(other).toEqual({mode: 'peer-challenge', fault: 'missing-local-as', target});
    if (typeof first === 'string' || typeof other === 'string') throw new Error('Expected two challenge rounds');
    expect(starterCaseId(first)).toBeUndefined();
    expect(starterCaseId(other)).toBeUndefined();
    expect(roundSetup(L, 'peer-challenge', first)).toBe(first);
    expect(roundSetup(L, 'peer-challenge', first, true)).toEqual(other);
    expect(roundSetup(L, 'peer-challenge', other, true)).toEqual(first);
    const numbered = drawChallenge(L)!;
    expect(roundSetup(L, 'peer-challenge', numbered, false, () => 0)).toEqual(first);
    expect(roundSetup(L, 'challenge', first, false, () => 0)).toEqual({fault: 'repair', target});
    expect(roundSetup({...L, links: []}, 'peer-challenge')).toBe('ready');
  });

  it.each(['missing-peer', 'missing-local-as'] as const)('keeps the peer challenge blind through staging for %s', fault => {
    const target = repairLink(L)!;
    const round: Challenge = {mode: 'peer-challenge', fault, target}, s = session(round);
    const status = (state = START) => checkRepair(s.sim, solve(s.sim, state), target);
    const review = () => challengeReview(round, status());
    expect(s.sim.mode).toBe('peer-challenge');
    expect(status().session?.reason).toBe('Waiting for peer');
    expect(guidedRepair(s.sim, target, status())).toBeUndefined();
    expect(review()).toBeUndefined();
    for (const line of [patch, 'cat datahall/fabric.txt', 'cat /home/cumulus/datahall/fabric.txt']){
      expect(s.send(line, 'spine01').note?.key).toBe('challengeReference');
    }
    expect(s.send('help', 'spine01').out.join(' ')).not.toContain('fabric.txt');
    const fix = fault === 'missing-peer' ? 'nv set vrf default router bgp neighbor swp1 remote-as external'
      : 'nv set router bgp autonomous-system 65200';
    s.send(fix, 'spine01');
    expect(review()).toBeUndefined();
    s.send('nv config apply', 'spine01');
    expect(status()).toMatchObject({complete: true, replied: true, spineSessions: {up: 4, total: 4}});
    expect(review()?.cause).toContain(fault === 'missing-peer' ? 'no BGP neighbor' : 'No local AS');
    expect(review()?.debrief!('https://example.test/')).toContain('lab=peer-challenge');
    const partial = status(cut(['leaf04', 'spine01']));
    expect(partial).toMatchObject({complete: false, replied: true});
    expect(challengeReview(round, partial)).toBeUndefined();
    expect(session(round).sim.devices.spine01.commands).not.toContain(fix);
  });

  it('draws only trunk links, avoids immediate fault repeats and skips planes without uplinks', () => {
    const trunks = L.links.filter(l => l.kind === 'trunk');
    expect(drawChallenge({...L, links: L.links.filter(l => l.kind === 'access')})).toBeUndefined();
    for (const [i, fault] of ['repair', 'as-mismatch', 'missing-route'].entries()){
      const round = drawChallenge(L, undefined, () => (i + 0.5) / 3)!;
      expect(round.fault).toBe(fault);
      for (const n of [0, 0.9999]){
        const next = drawChallenge(L, round, () => n)!;
        expect(next.fault).not.toBe(round.fault);
        expect(next.target).toBe(n ? trunks.at(-1) : trunks[0]);
      }
    }
  });

  it.each(['repair', 'as-mismatch', 'missing-route'] as const)('replays and repairs a hidden %s on the selected uplink', fault => {
    const target = L.links.filter(l => l.kind === 'trunk').at(-1)!;
    const round: Challenge = {target, fault};
    const s = session(round);
    const {node, iface} = target.a;
    const status = () => checkRepair(s.sim, s.net, target);
    const original = JSON.stringify(L);
    expect(node).not.toBe('leaf01');
    expect(s.sim.devices.leaf01.commands).toEqual(L.commands.leaf01);
    expect(status()).toMatchObject({complete: false, replied: false, returnRoute: false});
    if (fault === 'repair') expect(status().session).toBeUndefined();
    if (fault === 'as-mismatch') expect(status().session?.reason).toBe('Bad peer AS');
    if (fault === 'missing-route') expect(status().session).toMatchObject({up: true, sent: 0});
    for (const line of [patch, 'sudo ' + patch, 'cat datahall/fabric.txt', 'cat /home/cumulus/datahall/fabric.txt']){
      expect(s.send(line, node).note?.key).toBe('challengeReference');
      expect(s.sim.pending).toEqual({});
    }
    expect(s.send('help', node).out.join(' ')).not.toContain('fabric.txt');
    expect(complete(s.sim, s.net, node, 'nv config patch ').line).toBe('nv config patch ');
    const fix = fault === 'missing-route' ? 'nv set vrf default router bgp address-family ipv4-unicast redistribute connected'
      : `nv set vrf default router bgp neighbor ${iface} remote-as external`;
    s.send(fix, node);
    expect(status().complete).toBe(false);
    s.send('nv config apply', node);
    expect(status().complete).toBe(true);
    expect(s.sim.challenge).toBe(round);
    expect(JSON.stringify(L)).toBe(original);
    const restarted = session(round);
    expect(checkRepair(restarted.sim, restarted.net, target).complete).toBe(false);
  });

  it('names a missing local AS, originates nothing without one, and keeps a same-AS session down', () => {
    const s = session();
    s.send('nv unset router bgp autonomous-system'); s.send('nv config apply');
    expect(s.net.sessions.leaf01.map(x => x.reason)).toEqual(['No local AS', 'No local AS']);
    expect(s.net.sessions.spine01[0].reason).toBe('Waiting for peer');
    expect(s.net.bgp.leaf01.size).toBe(0);
    // Both ends name the shared AS: an iBGP session, which the model does not cover, so it must not look established
    s.send('nv set router bgp autonomous-system 65200'); s.send(`nv set ${neighbor} remote-as 65200`); s.send('nv config apply');
    s.send('nv set vrf default router bgp neighbor swp1 remote-as 65200', 'spine01'); s.send('nv config apply', 'spine01');
    expect(s.net.sessions.leaf01[0]).toMatchObject({up: false, reason: 'Same AS (iBGP not modeled)'});
    expect(s.net.sessions.spine01[0]).toMatchObject({up: false, reason: 'Same AS (iBGP not modeled)'});
    expect(s.net.sessions.leaf01[1].reason).toBe('Bad peer AS');
    expect(s.send('nv show vrf default router bgp neighbor swp3').out.join(' ')).toContain('Same AS (iBGP not modeled)');
  });

  it('accepts shortened keywords in configuration commands and lists what a bare patch needs', () => {
    const s = session();
    expect(s.send('nv uns vrf def router bgp nei swp3').note?.key).toBe('staged');
    expect(s.send('nv conf diff').out).toEqual(['- ' + restore]);
    expect(s.send('nv conf app').note?.key).toBe('applied');
    expect(s.sim.devices.leaf01.neighbors.swp3).toBeUndefined();
    expect(s.send('nv se vrf default router bgp neighbor swp3 remote-as external').note?.key).toBe('staged');
    expect(s.send('nv config show --pending -o commands').out).toContain(restore);
    expect(s.send('nv s router bgp autonomous-system 65150').note?.key).toBe('ambiguous');
    expect(s.send('nv set interface s ip address 10.1.0.0/31').note?.key).toBe('invalidEdit');
    expect(s.send('nv config patch')).toMatchObject({out: ['  /home/cumulus/datahall/fabric.txt', '  /home/cumulus/datahall/roce-practice.txt', '  /home/cumulus/datahall/evpn-practice.txt'], note: {key: 'incomplete'}});
    expect(complete(s.sim, s.net, 'leaf01', 'nv se router bgp auto').line).toBe('nv se router bgp autonomous-system ');
    expect(s.send('nv sh int swp1').out.join(' ')).toContain('oper-status');
  });

  it('restarts only the sessions an applied change touches and says when a device has no address to ping', () => {
    const s = session();
    const since = () => Object.fromEntries(s.net.sessions.leaf01.map(x => [x.iface, x.since]));
    s.send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected'); s.send('nv config apply');
    expect(since()).toEqual({swp3: 0, swp4: 0});
    expect(s.net.sessions.spine01[0].since).toBe(0);
    s.send(`nv unset ${neighbor}`); s.send('nv config apply'); s.send(restore); s.send('nv config apply');
    expect(since()).toEqual({swp3: 800, swp4: 0});
    expect(s.net.sessions.spine01[0].since).toBe(800);
    expect(s.net.sessions.spine02[0].since).toBe(0);
    s.send('nv set router bgp autonomous-system 65150'); s.send('nv config apply');
    expect(since()).toEqual({swp3: 800, swp4: 800});
    s.send('nv unset interface lo'); s.send('nv config apply');
    expect(s.send('ping leaf01', 'leaf02')).toMatchObject({out: [WRAPPER, 'ping: leaf01: No address associated with hostname']});
    expect(s.send('ping nowhere', 'leaf02').note?.key).toBe('noHost');
  });

  it('keeps learned route uptimes when only RoCE settings change', () => {
    const s = session();
    s.send('nv conf patch /home/cumulus/datahall/roce-practice.txt'); s.send('nv config apply');
    expect(s.net.rib.leaf01.filter(r => r.proto === 'bgp').map(r => r.since)).toEqual(s.net.rib.leaf01.filter(r => r.proto === 'bgp').map(() => 0));
    s.send(`nv unset ${neighbor}`); s.send('nv config apply');
    expect(s.net.rib.leaf01.find(r => r.proto === 'bgp')!.since).toBe(800);
  });

  it('prints a neighbor in the field order of the 5.16 troubleshooting page', () => {
    const detail = lines('leaf01', 'nv show vrf default router bgp neighbor swp3');
    expect(detail).toMatch(/^address-family\n  ipv4-unicast\n    state +enabled$/m);
    expect(detail).toMatch(/^    tx-prefix +3\n    rx-prefix +10$/m);
    expect(detail).toMatch(/^remote-hostname +spine01\nbgp-version +4\nremote-router-id +10\.255\.2\.1\nsession-state +established$/m);
    expect(detail).toMatch(/^  l2vpn-evpn\n    state +disabled$/m);
  });

  it('leaves RoCE and adaptive routing off until roce-practice.txt is applied, and prints both in the documented layout', () => {
    const s = session();
    expect(s.send('nv show qos roce').out).toEqual(['       operational  applied', '-----  -----------  --------', 'state               disabled']);
    expect(checkRoce(s.sim)).toMatchObject({switches: 6, lossless: 0, ports: 16, routed: 0, complete: false});
    expect(s.send('nv conf patch /home/cumulus/datahall/roce-practice.txt').note?.key).toBe('staged');
    expect(s.send('nv config diff').out).toEqual(L.practice.leaf01.map(l => '+ ' + l));
    expect(s.sim.devices.leaf01.roce).toBeUndefined();
    s.send('nv config apply');
    const roce = s.send('nv show qos roce').out;
    expect(roce.slice(0, 7)).toEqual(['                    operational  applied', '------------------  -----------  --------', 'state                            enabled',
      'mode                lossless     lossless', 'pfc', '  pfc-priority      3', '  rx-enabled        enabled']);
    expect(roce).toContain('RoCE pool config');
    expect(roce).toContain('    3  roce-reserved-egress   Dynamic  inf   -                  3');
    expect(roce.at(-1)).toBe('No Data');
    expect(s.send('nv show router adaptive-routing').out.at(-1)).toBe('state  enabled      enabled');
    expect(s.send('nv show interface swp3 router adaptive-routing').out.at(-1)).toBe('state  enabled      enabled');
    expect(s.send('nv show interface swp1 router adaptive-routing').out.at(-1)).toMatch(/^state +disabled +disabled$/);
    expect(s.send('nv config show').out.join('\n')).toContain('    qos:\n      roce:\n        enable: on\n        mode: lossless\n    router:\n      adaptive-routing:\n        state: enabled\n      bgp:');
    expect(s.net.sessions.leaf01.every(x => x.up && x.since === 0)).toBe(true);
    // A port follows the switch: turning the feature off leaves the port applied but not operational
    s.send('nv set router adaptive-routing state disabled'); s.send('nv config apply');
    expect(s.send('nv show interface swp3 router adaptive-routing').out.at(-1)).toMatch(/^state +disabled +enabled$/);
  });

  it('shows RoCE status and counters per port once RoCE is on, with PFC following the mode and no traffic counted', () => {
    const s = session('roce');
    const status = s.send('nv show interface swp3 qos roce status').out;
    expect(status.slice(0, 3)).toEqual(['                    operational    applied  description',
      '------------------  -------------  -------  ---------------------------------------------------', 'congestion-control']);
    expect(status).toContain('  rx-enabled        yes                     PFC Rx Enabled status');
    expect(status).toContain('mode                lossless                Roce Mode');
    expect(status).toContain('    1  roce-reserved-ingress  DYNAMIC  3        3                  -              15.16 MB  0 Bytes        0 Bytes');
    const lossy = s.send('nv sh int swp1 qos roce status', 'spine02').out;
    expect(lossy).toContain('  tx-enabled        no                      PFC Tx Enabled status');
    expect(lossy.join('\n')).not.toContain('roce-reserved-ingress');
    const counters = s.send('nv show interface swp3 qos roce counters').out;
    expect(counters).toContain('    pause-packets              0                     Tx PFC pause packets for RoCE traffic');
    expect(counters.filter(l => /^ {4}\S/.test(l)).every(l => / 0( Bytes)? /.test(l))).toBe(true);
    expect(s.send('nv show interface lo qos roce status').note?.key).toBe('noInterface');
    expect(session().send('nv show interface swp3 qos roce status').note).toEqual({key: 'noRoce', arg: 'leaf01'});
  });

  it('starts the RoCE exercise with one lossy spine and one uplink outside adaptive routing, and completes when both match the plan', () => {
    const s = session('roce');
    expect(roceFaults(L)).toEqual([{node: 'spine02', kind: 'lossy'}, {node: 'leaf02', kind: 'port', iface: 'swp3'}]);
    expect(checkRoce(s.sim)).toMatchObject({lossless: 5, routed: 15, complete: false});
    expect(Object.values(s.net.sessions).flat().filter(x => x.up)).toHaveLength(16);
    expect(s.send('nv show qos roce', 'spine02').out.join('\n')).toMatch(/mode +lossy +lossy/);
    expect(s.send('nv show qos roce', 'spine02').out).not.toContain('pfc');
    // `nv set qos roce` keeps a mode already chosen, as on the switch
    expect(s.send('nv set qos roce', 'spine02').note?.key).toBe('unchanged');
    expect(s.send('nv set qos roce mode lossless-single-ipool', 'spine02').note?.key).toBe('invalidEdit');
    s.send('nv set qos roce mode lossless', 'spine02'); s.send('nv config apply', 'spine02');
    expect(checkRoce(s.sim)).toMatchObject({lossless: 6, routed: 15, complete: false});
    expect(s.send('nv set interface swp1 router adaptive-routing state enabled', 'leaf02').note?.key).toBe('invalidEdit');
    expect(s.send('nv set interface swp3 router adaptive-routing enable on', 'leaf02').note?.key).toBe('invalidEdit');
    s.send('nv se int swp3 router adaptive-routing state enabled', 'leaf02');
    expect(checkRoce(s.sim).complete).toBe(false);
    s.send('nv config apply', 'leaf02');
    expect(checkRoce(s.sim)).toMatchObject({lossless: 6, routed: 16, complete: true});
    s.send('nv unset qos roce', 'leaf01'); s.send('nv config apply', 'leaf01');
    expect(checkRoce(s.sim)).toMatchObject({lossless: 5, complete: false});
    expect(complete(s.sim, s.net, 'leaf01', 'nv set q').line).toBe('nv set qos ');
    expect(starterMode('roce')).toBe('roce');
  });

  it('offers five RoCE cases, each with two settings off the plan on two switches, fixed by that switch\'s plan', () => {
    expect(ROCE_ROUNDS).toBe(5);
    const seen = new Set<string>();
    for (let v = 0; v < ROCE_ROUNDS; v++){
      const s = session('roce', L, v), faults = roceFaults(L, v);
      expect(faults, String(v)).toHaveLength(2);
      expect(new Set(faults.map(f => f.node)).size).toBe(2);
      seen.add(JSON.stringify(faults));
      expect(checkRoce(s.sim)).toMatchObject({complete: false, round: v + 1, rounds: 5});
      expect(Object.values(s.net.sessions).flat().filter(x => x.up)).toHaveLength(16);
      for (const n of ['leaf01', 'leaf02', 'leaf03', 'leaf04', 'spine01', 'spine02']){
        s.send('nv config patch /home/cumulus/datahall/roce-practice.txt', n);
        const diff = s.send('nv config diff', n).out;
        expect(diff.length > 0, `${v} ${n}`).toBe(faults.some(f => f.node === n));
      }
      for (const f of faults) s.send('nv config apply', f.node);
      expect(checkRoce(s.sim), String(v)).toMatchObject({lossless: 6, routed: 16, complete: true});
    }
    expect(seen.size).toBe(5);
    expect(roceFaults(L, 5)).toEqual(roceFaults(L, 0));
    // Switch-wide adaptive routing off takes every port of that switch out, RoCE off takes the switch out
    expect(checkRoce(session('roce', L, 2).sim)).toMatchObject({lossless: 5, routed: 12});
    expect(session('roce', L, 1).send('nv show qos roce', 'leaf01').out.at(-1)).toMatch(/^state +disabled$/);
    expect(session('roce', L, 4).send('nv show router adaptive-routing', 'leaf02').out.join('\n')).toMatch(/state +disabled +disabled/);
  });

  it('keeps the cable up but rejects the wrong remote AS until the leaf edit is applied', () => {
    const s = session('as-mismatch'), target = repairLink(L)!;
    const check = () => checkRepair(s.sim, s.net, target);
    expect(s.net.portUp.leaf01.swp3).toBe(true);
    expect(check()).toMatchObject({session: {up: false, reason: 'Bad peer AS'}, replied: false, complete: false});
    expect(s.send('nv show vrf default router bgp neighbor swp3').out.join(' ')).toMatch(/remote-as +65200 +65201/);
    expect(s.send('ping spine01').out.join(' ')).toContain('Network is unreachable');
    expect(s.send('ping leaf02').out.join(' ')).toContain('3 received');
    expect(s.send('cat datahall/fabric.txt').out).toContain(restore);
    s.send(`nv set ${neighbor} remote-as 65200`);
    expect(check().complete).toBe(false);
    s.send('nv config apply');
    expect(check()).toMatchObject({session: {up: true}, returnRoute: true, replied: true, complete: true});
    expect(checkRepair(s.sim, solve(s.sim, cut(['leaf01', 'spine01'])), target).complete).toBe(false);
  });

  it('flags an off-plan spine AS even when ping would succeed, then previews its restoration', () => {
    const s = session('as-mismatch'), target = repairLink(L)!;
    const preview = () => previewSwitch(s.sim, s.net, START, 'spine01', target).connectivity!;
    s.send('nv set router bgp autonomous-system 65201', 'spine01');
    const planned = {value: 65200, planned: 65200, matches: true};
    const changed = {value: 65201, planned: 65200, matches: false};
    const path = preview();
    expect(path.asMismatches).toEqual([{node: 'spine01', current: planned, projected: changed}]);
    expect(path.projected.replied).toBe(true);
    expect(checkRepair(s.sim, s.net, target)).toMatchObject({asMatch: true, replied: false, complete: false});
    s.send('nv config apply', 'spine01');
    expect(checkRepair(s.sim, s.net, target)).toMatchObject({asMatch: false, replied: true, complete: false});
    s.send('nv set router bgp autonomous-system 65200', 'spine01');
    expect(preview().asMismatches).toEqual([{node: 'spine01', current: changed, projected: planned}]);
    expect(preview().projected.replied).toBe(false);
  });

  it('checks both endpoints of the selected exercise against their own plan, ignoring staged peers', () => {
    const target = L.links.filter(l => l.kind === 'trunk').at(-1)!;
    const leaf = target.a.node, spine = target.b.node;
    const s = session({target, fault: 'repair'});
    const preview = (node: string) => previewSwitch(s.sim, s.net, START, node, target).connectivity!.asMismatches;
    s.send('nv unset router bgp autonomous-system', leaf);
    s.send('nv set router bgp autonomous-system 65300', spine);
    expect(preview(leaf)).toEqual([{
      node: leaf,
      current: {value: 65104, planned: 65104, matches: true},
      projected: {value: undefined, planned: 65104, matches: false},
    }]);
    s.send('nv config apply', leaf);
    expect(preview(spine)).toMatchObject([
      {node: leaf, current: {matches: false}, projected: {matches: false}},
      {node: spine, current: {matches: true}, projected: {value: 65300, matches: false}},
    ]);
    s.send('nv set router bgp autonomous-system 65301', 'leaf01');
    expect(preview('leaf01').map(row => row.node)).toEqual([leaf]);
  });

  it('loses only the return path with established neighbors and recovers on redistribution', () => {
    const s = session('missing-route'), target = repairLink(L)!;
    const check = () => checkRepair(s.sim, s.net, target);
    expect(Object.values(s.net.sessions).flat().every(n => n.up)).toBe(true);
    expect(check()).toMatchObject({session: {up: true, sent: 0}, returnRoute: false, replied: false, complete: false});
    expect(trace(s.sim, s.net, 'leaf01', '10.255.2.1').ok).toBe(true);
    expect(s.send('ping spine01').out.join(' ')).toContain('100% packet loss');
    const route = 'nv show vrf default router rib ipv4 route 10.255.1.1/32';
    expect(s.send(route, 'spine01').note?.key).toBe('noRoute');
    s.send('nv set vrf default router bgp address-family ipv4-unicast redistribute connected');
    expect(check().complete).toBe(false);
    s.send('nv config apply');
    expect(check()).toMatchObject({session: {up: true, sent: 3}, returnRoute: true, replied: true, complete: true});
    expect(s.send(route, 'spine01').out.join(' ')).toContain('swp1');
    s.send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected');
    s.send('nv config apply');
    expect(check().complete).toBe(false);
  });

  it('disables only the spine port, preserving both neighbors and the cable', () => {
    const s = session('disabled-uplink'), target = repairLink(L)!;
    const check = (state = START) => checkRepair(s.sim, solve(s.sim, state), target);
    const hint = (state = START) => guidedRepair(s.sim, target, check(state));
    const fix = 'nv set interface swp1', disconnected = cut(['leaf01', 'spine01']);
    expect(s.sim.challenge).toBeUndefined();
    for (const [name, commands] of Object.entries(L.commands)){
      expect(s.sim.devices[name].commands).toEqual(name === 'spine01' ? commands.filter(c => c !== fix) : commands);
    }
    expect(check()).toMatchObject({session: {up: false, reason: 'Interface down'}, complete: false});
    expect(s.net.sessions.spine01.find(n => n.iface === 'swp1')).toMatchObject({reason: 'Interface down'});
    expect(Object.values(s.net.sessions).flat().filter(n => !n.up)).toHaveLength(2);
    expect(s.send('nv show interface swp3 link').out.join(' ')).toMatch(/admin-status +up +oper-status +down/);
    expect(s.send('nv show interface swp1 link', 'spine01').out.join(' ')).toMatch(/admin-status +down +oper-status +down/);
    expect(hint()).toMatchObject({node: 'spine01', command: fix});
    s.send(fix, 'spine01');
    expect(check().complete).toBe(false);
    expect(previewSwitch(s.sim, s.net, START, 'spine01', target).sessions).toEqual([
      {iface: 'swp1', peer: 'leaf01', peerIface: 'swp3', up: true},
    ]);
    expect(previewSwitch(s.sim, solve(s.sim, disconnected), disconnected, 'spine01', target).sessions).toEqual([]);
    s.send('nv config apply', 'spine01');
    expect(check(disconnected)).toMatchObject({session: {reason: 'Interface down'}, complete: false});
    expect(hint(disconnected)).toBeUndefined();
    expect(check()).toMatchObject({session: {up: true}, replied: true, complete: true});
    expect(s.send('ping spine01').out.join(' ')).toContain('3 received');
    s.send('nv unset interface swp3');
    s.send('nv config apply');
    expect(hint()).toMatchObject({node: 'leaf01', command: 'nv set interface swp3'});
  });

  it('withdraws the spine prefix in the forward exercise and grades only the applied spine repair', () => {
    const s = session('forward-route'), target = repairLink(L)!;
    const {a: {node: leaf}, b: {node: spine}} = target;
    const check = () => checkRepair(s.sim, s.net, target);
    const fix = 'nv set ' + REDISTRIBUTE;
    expect(s.sim.challenge).toBeUndefined();
    for (const [node, commands] of Object.entries(L.commands)){
      expect(s.sim.devices[node].commands).toEqual(node === spine ? commands.filter(c => c !== fix) : commands);
    }
    expect(Object.values(s.net.sessions).flat().every(n => n.up)).toBe(true);
    expect(check()).toMatchObject({returnRoute: true, forwardRoute: false, replied: false, complete: false});
    expect(s.send('ping ' + spine, leaf).out.join(' ')).toContain('Network is unreachable');
    expect(s.send('nv show vrf default router rib ipv4 route ' + check().spinePrefix, leaf).note?.key).toBe('noRoute');
    expect(s.send('nv show interface lo ip address', spine).out).toContain(check().spinePrefix);
    s.send(fix, leaf);
    s.send('nv config apply', leaf);
    expect(check().complete).toBe(false);
    s.send(fix, spine);
    const preview = previewSwitch(s.sim, s.net, START, spine, target);
    expect(preview.sessions).toEqual([]);
    expect(preview.connectivity?.projected).toMatchObject({returnRoute: true, forwardRoute: true, replied: true});
    expect(check().complete).toBe(false);
    s.send('nv config apply', spine);
    expect(check()).toMatchObject({returnRoute: true, forwardRoute: true, replied: true, complete: true});
    expect(s.send('ping ' + spine, leaf).out.join(' ')).toContain('3 received');
    s.send('nv unset ' + REDISTRIBUTE, spine);
    s.send('nv config apply', spine);
    expect(check().complete).toBe(false);
  });

  it.each(['as-mismatch', 'missing-route', 'forward-route', 'disabled-uplink', 'missing-peer', 'missing-local-as'] as const)('derives %s from this plane and leaves the exported configuration intact', mode => {
    const design = lab(4, {hostsPerRack: 3}), before = JSON.stringify(design);
    const target = repairLink(design)!;
    expect(target.a.iface).not.toBe('swp3');
    const s = session(mode, design);
    expect(checkRepair(s.sim, s.net, target).complete).toBe(false);
    const node = mode === 'as-mismatch' || mode === 'missing-route' ? target.a.node : target.b.node;
    s.send(patch, node);
    s.send('nv config apply', node);
    expect(checkRepair(s.sim, s.net, target).complete).toBe(true);
    expect(JSON.stringify(design)).toEqual(before);
    const restarted = buildSim(design, mode);
    expect(checkRepair(restarted, solve(restarted, START), target).complete).toBe(false);
  });

  it('keeps candidates separate, cancels inverse edits and replaces AS settings', () => {
    const s = session();
    s.send(`nv unset ${neighbor}`);
    s.send('nv unset router bgp autonomous-system', 'spine02');
    s.send('nv config apply', 'spine02');
    expect(s.sim.devices.spine02.asn).toBeUndefined();
    expect(s.sim.devices.leaf01.neighbors.swp3).toBe('external');
    expect(s.send('nv config diff').out).toEqual(['- ' + restore]);
    expect(s.send(restore).note?.key).toBe('noPending');
    s.send(`nv set ${neighbor} remote-as 65201`);
    s.send('nv config apply');
    expect(s.net.sessions.leaf01[0].reason).toBe('Bad peer AS');
    expect(s.send('ping leaf02').out.join(' ')).toContain('Network is unreachable');
    s.send(`nv set ${neighbor} remote-as 65200`);
    s.send('nv config apply');
    expect(s.net.sessions.leaf01[0].up).toBe(true);
    expect(s.sim.devices.leaf01.commands.filter(l => l.includes(neighbor))).toHaveLength(1);
  });

  it('rebuilds an empty fabric from commands or staged reference files', () => {
    const s = session('empty');
    expect(s.net.sessions.leaf01).toEqual([]);
    expect(s.send('nv config show').out.join('\n')).not.toMatch(/undefined|neighbor|redistribute/);
    expect(s.send('nv show router bgp').out.join('\n')).toContain('disabled');
    expect(s.send('nv config show -o commands').out).toEqual(['interface eth0 ip address dhcp', 'interface eth0 ip vrf mgmt', 'interface eth0 type eth', 'system hostname leaf01'].map(l => 'nv set ' + l));
    expect(complete(s.sim, s.net, 'leaf01', 'nv set vrf default router bgp neighbor swp').options).toEqual(['swp3', 'swp4']);
    for (const [name, commands] of Object.entries(L.commands)){
      if (name === 'leaf01') for (const cmd of commands) s.send(cmd, name);
      else s.send(patch, name);
      expect(s.sim.pending[name]).toEqual(commands);
      s.send('nv config apply', name);
      expect(s.sim.devices[name].commands).toEqual(commands);
    }
    expect(s.net.rib.leaf01.map(r => r.prefix)).toEqual(solve(sim, START).rib.leaf01.map(r => r.prefix));
    expect(s.send('ping leaf02').out.join(' ')).toContain('3 received');
    expect(s.send('ping r03c02n1', 'r03c01n1').out.join(' ')).toContain('3 received');
  });

  it('removes interfaces and connected redistribution, and restores both on patch', () => {
    const s = session();
    s.send('nv unset interface swp1');
    s.send('nv unset vrf default router bgp address-family ipv4-unicast redistribute connected');
    s.send('nv config apply');
    expect(s.net.portUp.leaf01.swp1).toBe(false);
    expect(s.net.owner.has('10.1.0.0')).toBe(false);
    expect(s.net.rib.leaf02.some(r => r.prefix === '10.255.1.1/32')).toBe(false);
    expect(s.send('nv config show').out.join('\n')).not.toContain('redistribute');
    s.send(patch);
    s.send('nv config apply');
    expect(s.net.portUp.leaf01.swp1).toBe(true);
    expect(s.net.rib.leaf02.some(r => r.prefix === '10.255.1.1/32')).toBe(true);
  });

  it('rejects edits outside the plan and never treats input as a shell command', () => {
    const s = session('repair');
    s.send(restore);
    const staged = s.sim;
    for (const cmd of ['nv set interface __proto__', 'nv set interface swp99', 'nv unset interface eth0',
      'nv set interface swp1 ip address 10.1.0.1/31', 'nv set router bgp autonomous-system 0',
      `nv set ${neighbor} remote-as 4294967296`, 'nv set vrf default router bgp neighbor swp1 remote-as external',
      'nv config patch /etc/netplan/60-datahall.yaml', 'nv config apply -x', 'nv config apply; echo x']){
      expect(['invalidEdit', 'unsupported']).toContain(s.send(cmd).note?.key);
      expect(s.sim).toBe(staged);
    }
    expect(s.send(restore, 'r03c01n1').out).toEqual(['nv: command not found']);
    expect(s.sim).toBe(staged);
  });
});
