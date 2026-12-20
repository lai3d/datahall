import {describe, expect, it} from 'vitest';
import {CABLES, CAT} from '../src/catalog.ts';
import {starterMode} from '../src/lab-config.ts';
import {checkEvpn, EVPN_CASES, EVPN_L3_CASES, evpnCommands, evpnFault, overlayPlan} from '../src/lab-evpn.ts';
import {starterLab} from '../src/lab-export.ts';
import {buildSim, complete, run, solve, START, type SimState} from '../src/lab-sim.ts';

const L = starterLab(CAT, CABLES)!;
const session = (mode: Parameters<typeof buildSim>[1] = 'evpn', variant = 0) => {
  let current = buildSim(L, mode, variant), state: SimState = START;
  return {
    get sim(){ return current; },
    get net(){ return solve(current, state); },
    cut(a: string, b: string, iface?: string){ state = {links: {...state.links, [L.links.findIndex(l => (l.a.node === a && l.b.node === b && (!iface || l.a.iface === iface)) || (l.a.node === b && l.b.node === a && (!iface || l.b.iface === iface)))]: {down: true, at: 750}}}; },
    send(cmd: string, node = 'leaf01'){
      const r = run(current, solve(current, state), node, cmd, 800);
      current = r.next ?? current;
      return r;
    },
    ok(){ return checkEvpn(current, solve(current, state)).complete; },
  };
};
const FIX = 'nv set bridge domain br_default vlan 10 vni 10';

describe('EVPN exercise', () => {
  it('plans one NIC per host on different leaves and gives each switch its commands', () => {
    expect(overlayPlan(L)).toEqual({vlan: 10, vni: 10, subnet: '172.16.10.0/24', members: [
      {host: 'r04c01n1', hostIface: 'eth1', leaf: 'leaf01', leafIface: 'swp1', ip: '172.16.10.11/24', vlan: 10},
      {host: 'r04c02n1', hostIface: 'eth2', leaf: 'leaf02', leafIface: 'swp2', ip: '172.16.10.12/24', vlan: 10}]});
    expect(evpnCommands(L, 'leaf01')).toEqual(['nv set interface swp1 bridge domain br_default access 10', 'nv set bridge domain br_default vlan 10 vni 10',
      'nv set nve vxlan source address 10.255.1.1', 'nv set evpn state enabled', 'nv set vrf default router bgp address-family l2vpn-evpn state enabled',
      'nv set vrf default router bgp neighbor swp3 address-family l2vpn-evpn state enabled', 'nv set vrf default router bgp neighbor swp4 address-family l2vpn-evpn state enabled']);
    expect(evpnCommands(L, 'spine01')).toHaveLength(5);
    expect(evpnCommands(L, 'r04c01n1')).toEqual([]);
    expect(evpnFault(L)).toEqual({kind: 'vni', leaf: 'leaf02'});
    expect(starterMode('evpn')).toBe('evpn');
  });

  it('starts with the VLAN mapped to different VNIs, and the ping works once they match', () => {
    const s = session();
    expect(Object.values(s.net.sessions).flat().filter(x => x.up)).toHaveLength(16);
    expect(s.ok()).toBe(false);
    expect(s.send('ip -br addr', 'r04c01n1').out.find(l => l.startsWith('eth1 '))).toMatch(/^eth1 +UP +172\.16\.10\.11\/24 fe80::/);
    // Nobody answers on the local subnet, which the host reports itself
    expect(s.send('ping 172.16.10.12', 'r04c01n1').out.slice(1)).toEqual([1, 2, 3].map(i => `From 172.16.10.11 icmp_seq=${i} Destination Host Unreachable`)
      .concat('', '--- 172.16.10.12 ping statistics ---', '3 packets transmitted, 0 received, +3 errors, 100% packet loss, time 2003ms'));
    expect(s.send('traceroute 172.16.10.12', 'r04c01n1').out.at(-1)).toMatch(/^ 1 {2}172\.16\.10\.11 .* !H$/);
    // The netplan file follows the overlay NIC and leaves the routed ones alone
    const plan = s.send('cat /etc/netplan/60-datahall.yaml', 'r04c01n1').out;
    expect(plan.slice(3, 7)).toEqual(['    eth1:', '      addresses: [172.16.10.11/24]', '    eth2:', '      addresses: [10.1.0.3/31]']);
    expect(session('ready').send('cat /etc/netplan/60-datahall.yaml', 'r04c01n1').out[4]).toBe('      addresses: [10.1.0.1/31]');
    // The routed NICs are untouched
    expect(s.send('ping r04c02n1', 'r04c01n1').out.join(' ')).toContain('3 received');
    expect(s.send('nv show evpn vni').out.at(-1)).toBe('10   1        1        0            default    br_default  10');
    expect(s.send('nv show evpn vni', 'leaf02').out.at(-1)).toBe('20   1        1        0            default    br_default  10');
    expect(s.send('nv show bridge domain br_default vlan-vni-map', 'leaf02').out).toEqual(['vlan-vni-offset: 0', '      VLAN        VNI', '      ----        -------', '      10          20']);
    expect(s.send(FIX, 'leaf02').note?.key).toBe('staged');
    expect(s.ok()).toBe(false);
    s.send('nv config apply', 'leaf02');
    expect(s.ok()).toBe(true);
    expect(s.send('ping 172.16.10.12', 'r04c01n1').out.join(' ')).toContain('3 received');
    expect(s.send('traceroute 172.16.10.11', 'r04c02n1').out.at(-1)).toMatch(/^ 1 {2}172\.16\.10\.11 /);
    expect(s.send('nv show evpn vni').out.at(-1)).toBe('10   2        2        1            default    br_default  10');
    // Each neighbor carrying l2vpn-evpn gets a second row: one route out (the leaf's own), the other leaf's routes in
    expect(s.send('nv show vrf default router bgp neighbor').out).toContainEqual(expect.stringMatching(/^ +l2vpn-evpn +3 +3$/));
    const vni = s.send('nv show evpn vni 10').out;
    expect(vni[0]).toBe('                   operational  applied  pending');
    expect(vni).toContain('[remote-vtep]      10.255.1.2');
    expect(vni).toContain('  [both]           65101:10');
    expect(vni.at(-1)).toBe('local-vtep         10.255.1.1');
    expect(s.send('nv show evpn vni 20').note).toEqual({key: 'noVni', arg: '20'});
    const macs = s.send('nv show bridge domain br_default mac-table').out;
    expect(macs[0]).toBe('entry-id  MAC address        vlan  interface   remote-dst  src-vni  entry-type    last-update  age');
    // The bridge's own addresses (member port, VXLAN device, bridge on VLAN 1 and untagged) around what it learned
    expect(macs.slice(2).map(l => l.split(/\s+/).slice(1, 4).join(' '))).toEqual(['48:b0:2d:00:00:01 swp1 permanent', 'a2:8a:8f:dc:00:00 vxlan48 permanent',
      '48:b0:2d:06:00:01 10 swp1', '48:b0:2d:07:00:02 10 vxlan48', '00:00:00:00:00:00 vxlan48 10.255.1.2', '44:38:39:22:02:00 1 br_default', '44:38:39:22:02:00 br_default permanent']);
    const routes = s.send('nv show vrf default router bgp address-family l2vpn-evpn route').out;
    expect(routes).toContain('[10.255.1.2:2]:[3]:[0]:[10.255.1.2]                        10.255.1.2:2  3           2');
    expect(s.send('nv show vrf default router bgp address-family l2vpn-evpn route', 'spine01').out.filter(l => l.startsWith('['))).toHaveLength(6);
    expect(s.send('nv config show').out.join('\n')).toContain("    bridge:\n      domain:\n        br_default:\n          vlan:\n            '10':\n              vni:\n                '10': {}\n    evpn:\n      state: enabled\n    interface:");
  });

  it('offers five cases, each broken in one place on one leaf and repaired by that leaf\'s plan', () => {
    expect(EVPN_CASES).toEqual(['vni', 'neighbors', 'access', 'source', 'disabled']);
    const symptoms = EVPN_CASES.map((kind, v) => {
      const s = session('evpn', v), fault = evpnFault(L, v)!;
      expect(fault.kind).toBe(kind);
      expect(s.ok(), kind).toBe(false);
      expect(checkEvpn(s.sim, s.net)).toMatchObject({round: v + 1, rounds: 5});
      // The underlay is healthy in every case
      expect(Object.values(s.net.sessions).flat().filter(x => x.up), kind).toHaveLength(16);
      const seen = ['leaf01', 'leaf02'].flatMap(n => ['nv show evpn vni', 'nv show bridge domain br_default mac-table', 'nv show vrf default router bgp address-family l2vpn-evpn route']
        .map(c => s.send(c, n).out.join('\n').replace(/\d+:\d\d:\d\d/g, ''))).join('\n');
      // Only the faulty leaf differs from its plan
      for (const n of ['leaf01', 'leaf02', 'spine01']){
        s.send('nv config patch /home/cumulus/datahall/evpn-practice.txt', n);
        expect(s.send('nv config diff', n).out.length > 0, `${kind} ${n}`).toBe(n === fault.leaf);
      }
      s.send('nv config apply', fault.leaf);
      expect(s.ok(), kind).toBe(true);
      return seen;
    });
    // No two cases look the same from the show commands
    expect(new Set(symptoms).size).toBe(5);
    expect(evpnFault(L, 5)).toEqual(evpnFault(L, 0));
    // With the access port in another VLAN the bridge still learns the host there
    expect(session('evpn', 2).send('nv show bridge domain br_default mac-table').out).toContainEqual(expect.stringMatching(/^\d +48:b0:2d:06:00:01 +20 +swp1 /));
  });

  it('breaks the overlay for each missing piece: tunnel source, address family, access VLAN and the underlay', () => {
    const fixed = () => { const s = session(); s.send(FIX, 'leaf02'); s.send('nv config apply', 'leaf02'); return s; };
    const after = (cmds: string[], node = 'leaf01') => { const s = fixed(); for (const c of cmds) expect(s.send(c, node).note?.key, c).not.toBe('invalidEdit'); s.send('nv config apply', node); return s; };
    expect(fixed().ok()).toBe(true);
    // A source address the switch does not hold originates nothing
    const source = after(['nv set nve vxlan source address 10.9.9.9']);
    expect(source.ok()).toBe(false);
    expect(source.send('nv show evpn vni').out.at(-1)).toMatch(/^-/);
    expect(after(['nv unset evpn']).ok()).toBe(false);
    expect(after(['nv unset vrf default router bgp address-family l2vpn-evpn']).ok()).toBe(false);
    // One uplink without the address family still leaves the other spine
    expect(after(['nv unset vrf default router bgp neighbor swp3 address-family']).ok()).toBe(true);
    expect(after(['nv unset vrf default router bgp neighbor swp3 address-family', 'nv unset vrf default router bgp neighbor swp4 address-family l2vpn-evpn']).ok()).toBe(false);
    // The spines have to carry the routes too
    const spines = after(['nv unset vrf default router bgp address-family l2vpn-evpn'], 'spine01');
    expect(spines.ok()).toBe(true);
    spines.send('nv unset vrf default router bgp address-family l2vpn-evpn', 'spine02'); spines.send('nv config apply', 'spine02');
    expect(spines.ok()).toBe(false);
    expect(after(['nv set interface swp1 bridge domain br_default access 20']).ok()).toBe(false);
    expect(after(['nv unset interface swp1 bridge']).ok()).toBe(false);
    // EVPN routes present but no route to the remote tunnel source: the leaf stops advertising its loopback
    expect(after(['nv unset vrf default router bgp address-family ipv4-unicast redistribute connected']).ok()).toBe(false);
    const cut = fixed();
    cut.cut('leaf01', 'spine01');
    expect(cut.ok()).toBe(true);
    cut.cut('leaf01', 'spine02');
    expect(cut.ok()).toBe(false);
    cut.cut('r04c01n1', 'leaf01', 'eth1');
    // Only the bridge's own addresses remain: nothing learned locally or from a remote VTEP
    expect(cut.send('nv show bridge domain br_default mac-table').out.slice(2).filter(l => !/ permanent /.test(l) || l.includes('10.255.'))).toEqual([]);
  });

  it('limits edits to real ports and ranges, takes shortened keywords and patches the practice file on a plain fabric', () => {
    const s = session('ready');
    expect(s.send('nv show evpn vni').out.at(-1)).toMatch(/^-/);
    for (const bad of ['nv set interface swp3 bridge domain br_default access 10', 'nv set interface swp1 bridge domain br_default access 4095', 'nv set bridge domain br_default vlan 10 vni 0',
      'nv set evpn enable on', 'nv set nve vxlan source address 10.1.1.300', 'nv set vrf default router bgp neighbor swp1 address-family l2vpn-evpn state enabled', 'nv set bridge domain br_other vlan 10 vni 10'])
      expect(s.send(bad).note?.key, bad).toBe('invalidEdit');
    expect(s.send('nv se br dom br_default vl 10 vn 10').note?.key).toBe('staged');
    expect(s.send('nv unset bridge').note?.key).toBe('noPending');
    expect(s.send('nv config patch /home/cumulus/datahall/evpn-practice.txt').note?.key).toBe('staged');
    expect(s.send('nv config diff').out).toEqual(evpnCommands(L, 'leaf01').map(l => '+ ' + l));
    expect(s.send('cat datahall/evpn-practice.txt').out).toEqual(evpnCommands(L, 'leaf01'));
    expect(complete(s.sim, s.net, 'leaf01', 'nv set nve vxlan source address ').line).toBe('nv set nve vxlan source address 10.255.1.1 ');
    // No host joins the overlay outside the exercise, so there is nothing to check
    expect(checkEvpn(s.sim, s.net)).toEqual({complete: false});
  });
});

describe('routed EVPN exercise', () => {
  const routed = (variant = 0) => session('evpn-l3', variant);
  // Every switch takes its plan, which repairs any case
  const repaired = (variant = 0) => {
    const s = routed(variant);
    for (const n of L.nodes.filter(x => x.role !== 'host')){ s.send('nv config patch /home/cumulus/datahall/evpn-practice.txt', n.name); s.send('nv config apply', n.name); }
    return s;
  };

  it('gives each host a subnet behind its leaf\'s gateway and each leaf the tenant VRF', () => {
    expect(starterMode('evpn-l3')).toBe('evpn-l3');
    expect(overlayPlan(L, true)).toEqual({vlan: 10, vni: 10, subnet: '172.16.10.0/24', vrf: {name: 'RED', vni: 4001}, members: [
      {host: 'r04c01n1', hostIface: 'eth1', leaf: 'leaf01', leafIface: 'swp1', ip: '172.16.10.11/24', vlan: 10, gateway: '172.16.10.1'},
      {host: 'r04c02n1', hostIface: 'eth2', leaf: 'leaf02', leafIface: 'swp2', ip: '172.16.20.12/24', vlan: 20, gateway: '172.16.20.1'}]});
    expect(evpnCommands(L, 'leaf02', true)).toEqual(['nv set interface swp2 bridge domain br_default access 20', 'nv set bridge domain br_default vlan 20 vni 20',
      'nv set interface vlan20 ip address 172.16.20.1/24', 'nv set interface vlan20 vrf RED', 'nv set nve vxlan source address 10.255.1.2', 'nv set evpn state enabled',
      'nv set vrf RED evpn vni 4001', 'nv set vrf RED router bgp address-family ipv4-unicast redistribute connected', 'nv set vrf RED router bgp address-family ipv4-unicast route-export to-evpn',
      'nv set vrf default router bgp address-family l2vpn-evpn state enabled', 'nv set vrf default router bgp neighbor swp3 address-family l2vpn-evpn state enabled',
      'nv set vrf default router bgp neighbor swp4 address-family l2vpn-evpn state enabled']);
    expect(evpnCommands(L, 'spine01', true)).toEqual(evpnCommands(L, 'spine01'));
    // Releases before 5.15 put the SVI's VRF under ip, as Cumulus VX 5.12.1 does
    const old = {...L, options: {...L.options, image: 'cumulus-vx-5.12.1'}, practice: Object.fromEntries(Object.entries(L.practice).map(([k, v]) => [k, v.map(l => l.replace(/ state enabled$/, ' enable on'))]))};
    expect(evpnCommands(old, 'leaf01', true)).toContain('nv set interface vlan10 ip vrf RED');
    const plan = routed().send('cat /etc/netplan/60-datahall.yaml', 'r04c02n1').out;
    expect(plan.slice(plan.indexOf('    eth2:'), plan.indexOf('    eth2:') + 4)).toEqual(['    eth2:', '      addresses: [172.16.20.12/24]', '      routes:', '        - {to: 172.16.0.0/16, via: 172.16.20.1, metric: 100}']);
  });

  it('routes between the subnets through the layer-3 VNI once both leaves agree, in the layouts of Cumulus VX', () => {
    const s = repaired();
    expect(s.ok()).toBe(true);
    expect(s.send('ip route', 'r04c01n1').out).toContain('172.16.0.0/16 via 172.16.10.1 dev eth1 proto static metric 100');
    // Two routed hops: the host's own gateway, then the remote leaf's SVI
    expect(s.send('traceroute 172.16.20.12', 'r04c01n1').out.slice(1).map(l => l.split(/\s+/)[2])).toEqual(['172.16.10.1', '172.16.20.1', '172.16.20.12']);
    expect(s.send('ping 172.16.20.12', 'r04c01n1').out[1]).toMatch(/ttl=62 /);
    expect(s.send('ping 172.16.10.1', 'r04c01n1').out.join(' ')).toContain('3 received');
    expect(s.send('ping 172.16.20.1', 'r04c01n1').out.join(' ')).toContain('3 received');
    expect(s.send('nv show vrf').out).toEqual(['Name     Table  Summary', '-------  -----  -------------------------',
      'RED      1002   evpn.vlan:           3159', '                evpn.vni:            4001', '                IP Address:   127.0.0.1/8', '                IP Address:   127.0.1.1/8',
      '                IP Address:       ::1/128', 'default  254    IP Address: 10.255.1.1/32', '                IP Address:   127.0.0.1/8', '                IP Address:       ::1/128',
      'mgmt     1001   IP Address:   127.0.0.1/8', '                IP Address:   127.0.1.1/8', '                IP Address:       ::1/128']);
    const evpn = s.send('nv show vrf RED evpn').out;
    for (const row of ['[vni]               4001               4001', 'state               Up', 'svi                 vlan3159_l3', 'vxlan-interface     vxlan99', 'nexthop-count       1'])
      expect(evpn, row).toContain(row);
    expect(s.send('nv show vrf RED router rib ipv4 route').out.slice(6).map(l => l.split(/\s+/).slice(0, 3).join(' '))).toEqual(
      ['0.0.0.0/0 kernel 255', '172.16.10.0/24 connected 0', '172.16.20.0/24 bgp 20', '172.16.20.12/32 bgp 20']);
    expect(s.send('nv show vrf RED router rib ipv4 route 172.16.20.0/24').out.at(-1)).toMatch(/^ {4}1 +bgp +1002 +\d+ +20 +0 +10\.255\.1\.2 +vlan3159_l3 +1 +oiA$/);
    expect(s.send('ip route show vrf RED').out).toEqual(['unreachable default metric 4278198272', '127.0.0.0/8 dev RED proto kernel scope link src 127.0.0.1',
      '172.16.10.0/24 dev vlan10 proto kernel scope link src 172.16.10.1', '172.16.20.0/24 nhid 42 proto bgp metric 20', '172.16.20.12 nhid 43 proto bgp metric 20']);
    expect(s.send('nv show vrf default router bgp address-family l2vpn-evpn route').out).toContain('[10.255.1.2:3]:[5]:[0]:[172.16.20.0/24]                    10.255.1.2:3  5           2');
    expect(s.send('nv show evpn vni').out.at(-1)).toBe('10   1        1        0            RED        br_default  10');
    expect(s.send('ip -br link').out.slice(-7).map(l => l.split(' ')[0])).toEqual(['vxlan48', 'br_default', 'vxlan99', 'br_l3vni', 'vlan3159_l3@br_l3vni', 'RED', 'vlan10@br_default']);
    const ifaces = s.send('nv show interface').out;
    expect(ifaces[2]).toMatch(/^RED +up +up +65575 +vrf /);
    expect(ifaces).toContainEqual(expect.stringMatching(/^vlan10 +up +up +9216 +svi +IP Address: +172\.16\.10\.1\/24$/));
    expect(s.send('nv show interface vlan10').out).toContain('  vrf                     RED                          RED');
    const commands = s.send('nv config show -o commands').out;
    for (const line of ['nv set interface vlan10 type svi', 'nv set interface vlan10 vlan 10', 'nv set vrf RED evpn state enabled', 'nv set vrf RED router bgp state enabled',
      'nv set vrf RED router bgp address-family ipv4-unicast redistribute connected state enabled', 'nv set vrf RED router bgp address-family ipv4-unicast route-export to-evpn state enabled'])
      expect(commands, line).toContain(line);
    expect(commands).not.toContain('nv set vrf RED router bgp address-family ipv4-unicast redistribute connected');
    expect(s.send('nv config show').out.join('\n')).toContain("    vrf:\n      RED:\n        evpn:\n          vni:\n            '4001': {}\n        router:\n          bgp:\n            address-family:\n              ipv4-unicast:");
    expect(s.send('nv show vrf RED router bgp address-family ipv4-unicast route').out.slice(-3).map(l => l.split(' ')[0])).toEqual(['172.16.10.0/24', '172.16.20.0/24', '172.16.20.12/32']);
    expect(s.send('nv show vrf BLUE').note).toEqual({key: 'noVrf', arg: 'BLUE'});
    expect(complete(s.sim, s.net, 'leaf01', 'nv show vrf ').options).toEqual(['RED', 'default']);
    // The default VRF's routing is untouched: the tenant subnets stay out of the underlay
    expect(s.send('nv show vrf default router rib ipv4 route').out.join('\n')).not.toContain('172.16.');
  });

  it('offers five cases, each broken in one place and repaired by the plan', () => {
    expect(EVPN_L3_CASES).toEqual(['l3vni', 'svi-vrf', 'gateway', 'no-l3vni', 'spine']);
    const symptoms = EVPN_L3_CASES.map((kind, v) => {
      const s = routed(v), fault = evpnFault(L, v, true)!;
      expect(fault.kind).toBe(kind);
      expect(s.ok(), kind).toBe(false);
      expect(checkEvpn(s.sim, s.net)).toMatchObject({round: v + 1, rounds: 5});
      expect(Object.values(s.net.sessions).flat().filter(x => x.up), kind).toHaveLength(16);
      const seen = ['leaf01', 'leaf02'].flatMap(n => ['nv show vrf', 'nv show vrf RED evpn', 'nv show vrf RED router rib ipv4 route', 'nv show vrf default router bgp address-family l2vpn-evpn route']
        .map(c => s.send(c, n).out.join('\n').replace(/\d+:\d\d:\d\d/g, ''))).join('\n') + s.send('ping 172.16.20.12', 'r04c01n1').out.join('\n');
      // Only the faulty switches differ from their plan: one leaf, or every spine
      const faulty = (n: string) => kind === 'spine' ? n.startsWith('spine') : n === fault.leaf;
      for (const n of ['leaf01', 'leaf02', 'spine01', 'spine02']){
        s.send('nv config patch /home/cumulus/datahall/evpn-practice.txt', n);
        expect(s.send('nv config diff', n).out.length > 0, `${kind} ${n}`).toBe(faulty(n));
        s.send('nv config apply', n);
      }
      expect(s.ok(), kind).toBe(true);
      return seen;
    });
    expect(new Set(symptoms).size).toBe(5);
    expect(evpnFault(L, 5, true)).toEqual(evpnFault(L, 0, true));
    // A gateway that does not hold the host's next hop: the host itself reports it
    expect(routed(2).send('ping 172.16.10.11', 'r04c02n1').out[1]).toBe('From 172.16.20.12 icmp_seq=1 Destination Host Unreachable');
    // The local gateway answers, but has no route in the tenant VRF
    expect(routed(0).send('ping 172.16.20.12', 'r04c01n1').out[1]).toBe('From 172.16.10.1 icmp_seq=1 Destination Net Unreachable');
  });

  it('takes the routed settings as typed, in this image\'s spelling, and moves an SVI out of the VRF into the underlay', () => {
    const s = repaired();
    for (const bad of ['nv set interface vlan10 ip vrf RED', 'nv set interface vlan4095 ip address 172.16.10.1/24', 'nv set interface vlan10 ip address 172.16.10.1/40',
      'nv set vrf mgmt evpn vni 4001', 'nv set vrf RED evpn vni 0', 'nv set interface vlan10 vrf mgmt', 'nv set vrf RED router bgp address-family ipv4-unicast route-export to-evpn state enabled'])
      expect(s.send(bad).note?.key, bad).toBe('invalidEdit');
    expect(s.send('nv se vrf RED ev vn 4002').note?.key).toBe('staged');
    expect(s.send('nv config diff').out).toEqual(['- nv set vrf RED evpn vni 4001', '+ nv set vrf RED evpn vni 4002']);
    s.send('nv config apply');
    expect(s.ok()).toBe(false);
    s.send('nv unset vrf RED'); s.send('nv config apply');
    expect(s.send('nv config show -o commands').out.filter(l => / vrf RED( |$)/.test(l))).toEqual(['nv set interface vlan10 vrf RED']);
    // Out of the VRF, the SVI's subnet is a connected network of the default VRF and the fabric learns it
    s.send('nv unset interface vlan10 vrf'); s.send('nv config apply');
    expect(s.send('nv show vrf').out.some(l => l.startsWith('RED'))).toBe(false);
    expect(s.send('nv show vrf default router rib ipv4 route', 'spine01').out).toContainEqual(expect.stringMatching(/^172\.16\.10\.0\/24 +bgp /));
    expect(s.send('ping 172.16.10.1', 'spine01').out.join(' ')).toContain('3 received');
    expect(s.send('nv show evpn vni').out.at(-1)).toMatch(/ default +br_default/);
    expect(s.ok()).toBe(false);
  });
});
