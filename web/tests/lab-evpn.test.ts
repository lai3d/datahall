import {describe, expect, it} from 'vitest';
import {CABLES, CAT} from '../src/catalog.ts';
import {starterMode} from '../src/lab-config.ts';
import {checkEvpn, evpnCommands, evpnFault, overlayPlan} from '../src/lab-evpn.ts';
import {starterLab} from '../src/lab-export.ts';
import {buildSim, complete, run, solve, START, type SimState} from '../src/lab-sim.ts';

const L = starterLab(CAT, CABLES)!;
const session = (mode: Parameters<typeof buildSim>[1] = 'evpn') => {
  let current = buildSim(L, mode), state: SimState = START;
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
      {host: 'r04c01n1', hostIface: 'eth1', leaf: 'leaf01', leafIface: 'swp1', ip: '172.16.10.11/24'},
      {host: 'r04c02n1', hostIface: 'eth2', leaf: 'leaf02', leafIface: 'swp2', ip: '172.16.10.12/24'}]});
    expect(evpnCommands(L, 'leaf01')).toEqual(['nv set interface swp1 bridge domain br_default access 10', 'nv set bridge domain br_default vlan 10 vni 10',
      'nv set nve vxlan source address 10.255.1.1', 'nv set evpn state enabled', 'nv set vrf default router bgp address-family l2vpn-evpn state enabled',
      'nv set vrf default router bgp neighbor swp3 address-family l2vpn-evpn state enabled', 'nv set vrf default router bgp neighbor swp4 address-family l2vpn-evpn state enabled']);
    expect(evpnCommands(L, 'spine01')).toHaveLength(5);
    expect(evpnCommands(L, 'r04c01n1')).toEqual([]);
    expect(evpnFault(L)).toEqual({leaf: 'leaf02', vni: 20});
    expect(starterMode('evpn')).toBe('evpn');
  });

  it('starts with the VLAN mapped to different VNIs, and the ping works once they match', () => {
    const s = session();
    expect(Object.values(s.net.sessions).flat().filter(x => x.up)).toHaveLength(16);
    expect(s.ok()).toBe(false);
    expect(s.send('ip -br addr', 'r04c01n1').out).toContain('eth1             UP             172.16.10.11/24');
    expect(s.send('ping 172.16.10.12', 'r04c01n1').out.join(' ')).toContain('0 received');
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
    const vni = s.send('nv show evpn vni 10').out;
    expect(vni[0]).toBe('                   operational  applied  pending');
    expect(vni).toContain('[remote-vtep]      10.255.1.2');
    expect(vni).toContain('  [both]           65101:10');
    expect(vni.at(-1)).toBe('local-vtep         10.255.1.1');
    expect(s.send('nv show evpn vni 20').note).toEqual({key: 'noVni', arg: '20'});
    const macs = s.send('nv show bridge domain br_default mac-table').out;
    expect(macs[0]).toBe('entry-id  MAC address        vlan  interface  remote-dst  src-vni  entry-type    last-update  age');
    expect(macs.slice(2).map(l => l.split(/\s+/).slice(1, 4).join(' '))).toEqual(['48:b0:2d:06:00:01 10 swp1', '48:b0:2d:07:00:02 10 vxlan48', '00:00:00:00:00:00 vxlan48 10.255.1.2']);
    const routes = s.send('nv show vrf default router bgp address-family l2vpn-evpn route').out;
    expect(routes).toContain('[10.255.1.2:2]:[3]:[0]:[10.255.1.2]                        10.255.1.2:2  3           2');
    expect(s.send('nv show vrf default router bgp address-family l2vpn-evpn route', 'spine01').out.filter(l => l.startsWith('['))).toHaveLength(6);
    expect(s.send('nv config show').out.join('\n')).toContain("    bridge:\n      domain:\n        br_default:\n          vlan:\n            '10':\n              vni:\n                '10': {}\n    evpn:\n      state: enabled\n    interface:");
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
    expect(cut.send('nv show bridge domain br_default mac-table').out).toHaveLength(2);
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
