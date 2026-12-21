import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_FABRIC, hallFabric, type FabricPlane} from '../src/fabric.ts';
import {connectivity, unavailableSwitches, type FabricFault} from '../src/fabric-drill.ts';
import {trafficBundle, traceLoad} from '../src/fabric-links.ts';
import {trafficAt, trafficProfile, type TrafficPattern} from '../src/fabric-traffic.ts';

const empty = new Set<number>();
const plan = (oversubscription = 1, railOptimized = true) =>
  hallFabric([{type: 'gb300', x: 1, z: 1}], CAT, CABLES, {oversubscription, railOptimized}).planes[0];
const cut = {kind: 'trunk', index: 0} as const;
function routed(plane: FabricPlane, pattern: TrafficPattern, fault?: FabricFault){
  const p = trafficProfile(connectivity(plane, empty, fault), pattern);
  if (p.kind !== 'routed') throw new Error(p.kind);
  return p;
}

it('distinguishes reachable NICs from the load on the 17 surviving links', () => {
  const plane = plan(), baseline = routed(plane, 'remote');
  expect(baseline).toMatchObject({peak: 1, safePercent: 100, receiver: {demand: 1}});
  const after = routed(plane, 'remote', cut);
  expect(after.busiest).toMatchObject({from: 0, to: 4, count: 17, demand: 18});
  expect(trafficAt(after, 100, 800)).toMatchObject({capacity: 13600, demand: 14400, overloaded: true});
  expect(after.safePercent).toBe(94);
  expect(trafficAt(after, 94, 800).overloaded).toBe(false);
  expect(trafficAt(after, 95, 800).overloaded).toBe(true);
  expect(trafficAt(after, 0, 800)).toMatchObject({demand: 0, overloaded: false, trunkPercent: 0});
  expect(routed(plane, 'remote')).toEqual(baseline);
});

it('excludes self and same-leaf traffic from trunks while accounting for local receivers', () => {
  const p = routed(plan(), 'all', cut);
  expect(p.peak).toBeCloseTo(18 * 54 / 71 / 17);
  expect(p.receiver.demand).toBe(1);
  expect(trafficAt(p, 100, 800).overloaded).toBe(false);
  expect(routed(plan(2), 'remote')).toMatchObject({peak: 2, safePercent: 50});
  expect(routed(plan(3), 'remote')).toMatchObject({peak: 3, safePercent: 33});
});

it('distinguishes a local plane from a disconnected, missing or detached fabric', () => {
  const plane = plan();
  expect(trafficProfile(connectivity(plan(1, false), empty), 'all').kind).toBe('local');
  const missing = unavailableSwitches(plane, new Set());
  expect(trafficProfile(connectivity(plane, missing), 'remote').kind).toBe('disconnected');
  for (const fault of [{kind: 'access', index: 0}, {kind: 'switch', index: 4}] as const){
    expect(trafficProfile(connectivity(plane, empty, fault), 'all').kind).toBe('disconnected');
  }
});

// Two unequal leaves, two spines. Each direction gets a separate budget.
// The paths have different bundle widths at each end.
const asymmetric: FabricPlane = {
  type: 'gb300', number: 1,
  switches: (['leaf', 'leaf', 'spine', 'spine'] as const)
    .map((role, i) => ({role, number: i, rack: {x: i, z: 1}, slot: 1})),
  access: [4, 2].map((count, leaf) => ({rack: {x: leaf, z: 0}, leaf, count})),
  trunks: [[0, 2, 3], [0, 3, 1], [1, 2, 2], [1, 3, 2]].map(([from, to, count]) => ({from, to, count})),
};

it('splits by live link multiplicity and detects uneven receive load before an uplink saturates', () => {
  const p = routed(asymmetric, 'remote');
  expect(p.busiest).toMatchObject({from: 2, to: 1, count: 2, demand: 3});
  expect(p.peak).toBe(1.5);
  expect(p.receiver).toEqual({leaf: 1, demand: 2});
  expect(p.safePercent).toBe(50);
  expect(trafficAt(p, 60, 400)).toMatchObject({trunkPercent: 90, receivePercent: 120, overloaded: true});
  // The reverse flow from spine 3 to leaf 0 has only one link.
  expect(routed(asymmetric, 'all').peak).toBeCloseTo(0.8);
  const lostSpine = routed(asymmetric, 'remote', {kind: 'switch', index: 2});
  expect(lostSpine.busiest).toMatchObject({from: 0, to: 3, count: 1, demand: 4});
});

it('routes through a third tier and ignores spurs without destinations', () => {
  const plane: FabricPlane = {
    ...asymmetric,
    switches: [...asymmetric.switches, ...[4, 5].map(x => ({role: 'core' as const, number: x, rack: {x, z: 1}, slot: 1}))],
    trunks: [[0, 2, 4], [1, 3, 4], [2, 4, 1], [3, 4, 2], [3, 5, 10]].map(([from, to, count]) => ({from, to, count})),
  };
  expect(routed(plane, 'remote').busiest).toMatchObject({from: 2, to: 4, count: 1, demand: 4});
  const offline = connectivity(plane, new Set([4]));
  expect(trafficProfile(offline, 'remote').kind).toBe('disconnected');
});

it('keeps Spectrum-X rates and independent planes separate', () => {
  const fabric = hallFabric([{type: 'gb300', x: 0, z: 0},
    ...[1, 2, 3].map(x => ({type: 'vr200', x, z: 0}))], CAT, CABLES, {...DEFAULT_FABRIC, network: 'spectrumx'});
  const [gb] = fabric.planes.filter(p => p.type === 'gb300');
  const [first, second] = fabric.planes.filter(p => p.type === 'vr200');
  const slow = routed(gb, 'remote', cut), fast = routed(first, 'remote', cut);
  expect(trafficAt(slow, 100, 400)).toMatchObject({demand: 7200, capacity: 6800});
  expect(fast.busiest).toMatchObject({from: 4, to: 0, count: 26, demand: 27});
  expect(trafficAt(fast, 100, 800).capacity).toBe(20800);
  expect(routed(second, 'remote').safePercent).toBe(100);
});

const trace = (plane: FabricPlane, offline: Set<number>, p: ReturnType<typeof trafficProfile>, percent: number) =>
  trafficBundle(plane, offline, p, traceLoad(p, percent));

it('traces the surviving direction on installed slots, including a reverse path with a busier receiver', () => {
  const p = routed(asymmetric, 'remote');
  expect(trace(asymmetric, empty, p, 60)).toEqual({
    leaf: {x: 1, z: 1, slot: 1}, spine: {x: 2, z: 1, slot: 1}, count: 2, degraded: false,
    trace: {reverse: true, overloaded: false},
  });
  expect(trace(asymmetric, empty, p, 70)?.trace).toEqual({reverse: true, overloaded: true});
  expect(trace(asymmetric, empty, p, 0)).toBeUndefined();
  expect(trace(asymmetric, new Set([3]), p, 100)).toBeUndefined();
  expect(trace(asymmetric, empty, {kind: 'disconnected'}, 100)).toBeUndefined();
  expect(trace(asymmetric, empty, {kind: 'local'}, 100)).toBeUndefined();
});

it('uses live parallel links for both trace color and cable width, without filling absent slots', () => {
  const bare = plan();
  expect(trace(bare, empty, routed(bare, 'remote'), 100)).toBeUndefined();
  const racks = ['gb300', 'ib', 'ib', 'ib'].map((type, x) => ({type, x, z: 0}));
  const wired = hallFabric(racks, CAT, CABLES, DEFAULT_FABRIC).planes[0];
  const p = routed(wired, 'remote', cut);
  expect(trace(wired, empty, p, 100)).toEqual({
    leaf: {x: 1, z: 0, slot: 1}, spine: {x: 3, z: 0, slot: 1}, count: 17, degraded: true,
    trace: {reverse: false, overloaded: true},
  });
  expect(trace(wired, empty, p, 94)?.trace?.overloaded).toBe(false);
  expect(trace(wired, empty, p, 95)?.trace?.overloaded).toBe(true);
});
