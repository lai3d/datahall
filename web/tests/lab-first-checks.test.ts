import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {starterLab} from '../src/lab-export.ts';
import {REDISTRIBUTE} from '../src/lab-config.ts';
import {FIRST_PING, FIRST_TRACE, firstNetwork, NEIGHBORS, observeFirstStep, observeFirstWalk,
  syncFirstStep, syncFirstWalk, type FirstStep, type FirstWalk} from '../src/lab-first-checks.ts';
import {buildSim, run, solve, START, type SimState} from '../src/lab-sim.ts';

const lab = starterLab(CAT, CABLES)!;
const sim = buildSim(lab);
const cut = (...peers: string[]): SimState => ({links: Object.fromEntries(peers.map(peer =>
  [lab.links.findIndex(l => l.a.node === 'leaf01' && l.b.node === peer), {down: true, at: 650}]))});
const single = cut('spine01');
const read = (state = START) => firstNetwork(sim, solve(sim, state), state)!;
const check = (step: FirstStep, command: string, state = START, node = 'leaf01') => {
  const result = run(sim, solve(sim, state), node, command, 700);
  return observeFirstStep(step, read(state), node, result.observation);
};

it('requires two pairs of observations and a restored path before completion', () => {
  expect(read()).toMatchObject({primaryPort: 'swp3', backupPort: 'swp4', both: true, single: false});
  expect(check('neighbors', NEIGHBORS)).toBe('ping');
  expect(check('ping', FIRST_PING)).toBe('cut');
  expect(syncFirstStep('cut', read())).toBe('cut');
  expect(read(single)).toMatchObject({both: false, single: true, cut: true});
  expect(syncFirstStep('cut', read(single))).toBe('compare');
  expect(check('compare', 'sudo nv show vrf default router bgp neighbor', single)).toBe('repeat');
  expect(check('repeat', 'ping -c 3 10.255.1.2', single)).toBe('restore');
  expect(syncFirstStep('restore', read(single))).toBe('restore');
  expect(syncFirstStep('restore', read())).toBe('done');
  expect(syncFirstStep('done', read(single))).toBe('neighbors');
});

it('ignores commands on other devices, incomplete checks and pings to a different destination', () => {
  expect(check('neighbors', NEIGHBORS, START, 'spine01')).toBe('neighbors');
  for (const line of [FIRST_PING, NEIGHBORS + ' swp3', 'nv show vrf default router bgp', 'hostname']){
    expect(check('neighbors', line)).toBe('neighbors');
  }
  for (const line of ['ping spine01', 'ping nowhere', 'traceroute leaf02', NEIGHBORS]){
    expect(check('ping', line)).toBe('ping');
  }
  expect(check('ping', FIRST_PING, START, 'leaf03')).toBe('ping');
  expect(check('compare', FIRST_PING, single)).toBe('compare');
  expect(check('repeat', FIRST_PING, cut('spine01', 'spine02'))).toBe('repeat');
});

it('rejects the wrong cable, early cuts and a second lost path even if the first ping worked', () => {
  const wrong = read(cut('spine02')), isolated = read(cut('spine01', 'spine02'));
  expect(wrong).toMatchObject({both: false, single: false, cut: false});
  expect(isolated).toMatchObject({both: false, single: false, cut: true});
  expect(syncFirstStep('cut', wrong)).toBe('neighbors');
  expect(syncFirstStep('ping', read(single))).toBe('neighbors');
  expect(syncFirstStep('repeat', read())).toBe('cut');
  expect(syncFirstStep('restore', isolated)).toBe('neighbors');
  expect(check('neighbors', NEIGHBORS, single)).toBe('neighbors');
});

it('uses applied forwarding and the return path, even with both BGP sessions established', () => {
  const staged = run(sim, solve(sim, START), 'leaf01', 'nv unset ' + REDISTRIBUTE, 700).next!;
  expect(firstNetwork(staged, solve(staged, START), START)?.both).toBe(true);
  const broken = run(staged, solve(staged, START), 'leaf01', 'nv config apply', 701).next!;
  const net = solve(broken, START);
  expect(net.sessions.leaf01.filter(s => s.up)).toHaveLength(2);
  expect(net.rib.leaf01.find(r => r.prefix === '10.255.1.2/32')?.hops).toHaveLength(2);
  expect(run(broken, net, 'leaf01', FIRST_PING, 702).observation).toBeUndefined();
  expect(firstNetwork(broken, net, START)?.both).toBe(false);
  expect(firstNetwork(broken, solve(broken, single), single)?.single).toBe(false);
});

it('targets the same starter cable when the lab links are reordered', () => {
  const reordered = buildSim({...lab, links: [...lab.links].reverse()});
  const network = firstNetwork(reordered, solve(reordered, START), START)!;
  expect(reordered.lab.links[network.link]).toEqual(lab.links[read().link]);
  expect(network.both).toBe(true);
});

const inspect = (walk: FirstWalk, state: SimState, command = FIRST_TRACE, node = 'leaf01') => {
  const result = run(sim, solve(sim, state), node, command, 700);
  return observeFirstWalk(walk, read(state), node, result.observation);
};

it('retains actual traceroute hops and the installed alternatives at each probe through recovery', () => {
  const before = inspect({step: 'cut'}, START, 'traceroute 10.255.1.2');
  expect(before).toEqual({step: 'cut', before: {
    hops: [{node: 'spine01', ip: '10.255.2.1'}, {node: 'leaf02', ip: '10.255.1.2'}],
    peers: ['spine01', 'spine02'],
  }});
  const after = inspect(syncFirstWalk(before, read(single)), single);
  expect(after).toEqual({...before, step: 'compare', after: {
    hops: [{node: 'spine02', ip: '10.255.2.2'}, {node: 'leaf02', ip: '10.255.1.2'}],
    peers: ['spine02'],
  }});
  const repeat = inspect(after, single, NEIGHBORS);
  const restore = inspect(repeat, single, FIRST_PING);
  const done = syncFirstWalk(restore, read());
  expect(done).toEqual({...after, step: 'done'});
  expect(inspect(done, START)).toBe(done);
  expect(syncFirstWalk(repeat, read())).toEqual(before);
  expect(syncFirstWalk(restore, read(cut('spine01', 'spine02')))).toEqual({step: 'neighbors'});
});

it('records only successful leaf01 to leaf02 probes in the active phase and never fills in a skipped trace', () => {
  const walk: FirstWalk = {step: 'ping'};
  expect(inspect(walk, START, FIRST_TRACE, 'spine01')).toBe(walk);
  expect(inspect(walk, START, 'traceroute spine02')).toBe(walk);
  expect(inspect(walk, START, 'traceroute -i swp1 leaf02')).toBe(walk);
  expect(inspect(walk, cut('spine02'))).toBe(walk);
  expect(inspect({step: 'neighbors'}, single)).toEqual({step: 'neighbors'});
  const cutStep = inspect(walk, START, FIRST_PING);
  expect(cutStep).toEqual({step: 'cut'});
  const onlyAfter = inspect(syncFirstWalk(cutStep, read(single)), single);
  expect(onlyAfter.before).toBeUndefined();
  expect(onlyAfter.after?.peers).toEqual(['spine02']);
  const early = inspect({step: 'neighbors'}, START);
  expect(early.before).toBeDefined();
  expect(syncFirstWalk(early, read(single))).toEqual({step: 'neighbors'});
});
