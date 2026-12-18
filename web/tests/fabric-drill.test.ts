import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_FABRIC, hallFabric, type FabricPlane} from '../src/fabric.ts';
import {connectivity, unavailableSwitches} from '../src/fabric-drill.ts';

const row = (type: string, z: number, n: number) => Array.from({length: n}, (_, x) => ({type, x, z}));
const plan = (racks: number, ib: number, options = DEFAULT_FABRIC) =>
  hallFabric([...row('gb300', 1, racks), ...row('ib', 2, ib)], CAT, CABLES, options).planes[0];
const healthy = new Set<number>();

it('uses the cable plan including shared IB racks, model ordering and independent Rubin planes', () => {
  const items = [...row('vr200', 3, 1), ...row('gb300', 1, 1), ...row('ib', 2, 8)];
  const f = hallFabric(items, CAT, CABLES, DEFAULT_FABRIC);
  const [gb, a, b] = f.planes;
  expect(f.planes.map(p => [p.type, p.number])).toEqual([['gb300', 1], ['vr200', 1], ['vr200', 2]]);
  expect(gb.switches[4]).toMatchObject({role: 'spine', rack: {x: 2, z: 2}, slot: 1});
  expect(a.switches[0]).toMatchObject({role: 'leaf', rack: {x: 2, z: 2}, slot: 2});
  expect(f.planes.flatMap(p => p.access).reduce((n, x) => n + x.count, 0)).toBe(f.nicRuns);
  expect(f.planes.flatMap(p => p.trunks).reduce((n, x) => n + x.count, 0)).toBe(f.switchRuns);
  const failed = new Set(['2,2']);
  expect(unavailableSwitches(gb, failed)).toEqual(new Set([4]));
  expect(unavailableSwitches(a, failed)).toEqual(new Set([0]));
  expect(unavailableSwitches(b, failed)).toEqual(healthy);
  expect(connectivity(b, healthy)).toMatchObject({largest: 72, connected: true});
});

it('separates a fabric partition from detached NICs and reduced path capacity', () => {
  const p = plan(1, 3);
  const base = connectivity(p, healthy);
  expect(base).toMatchObject({endpoints: 72, attached: 72, links: 72, groups: 1, largest: 72, connected: true});
  expect(base.n1?.critical).toEqual({leaf: 4, spine: 1, core: 0, access: 72, trunk: 0});
  expect(connectivity(p, healthy, {kind: 'switch', index: 4})).toMatchObject({attached: 72, groups: 4, largest: 18, connected: false});
  expect(connectivity(p, healthy, {kind: 'switch', index: 0})).toMatchObject({attached: 54, groups: 1, largest: 54, links: 54});
  expect(connectivity(p, healthy, {kind: 'access', index: 0})).toMatchObject({attached: 71, largest: 71, links: 72});
  expect(connectivity(p, healthy, {kind: 'trunk', index: 0})).toMatchObject({largest: 72, links: 71, connected: true});
  expect(connectivity(p, healthy)).toEqual(base);
});

it('never certifies a partial installation or repacks a failed rack', () => {
  const p = plan(4, 3);
  expect(connectivity(p, unavailableSwitches(p, new Set(['2,2'])))).toMatchObject({groups: 4, n1: null});
  expect(connectivity(p, unavailableSwitches(p, new Set(['0,2'])))).toMatchObject({attached: 144, groups: 1, n1: null});
  const partial = plan(4, 2);
  expect(unavailableSwitches(partial, new Set())).toEqual(new Set([4, 5]));
  const absent = plan(1, 0);
  expect(connectivity(absent, unavailableSwitches(absent, new Set()))).toMatchObject({groups: 0, largest: 0, n1: null});
  expect(connectivity(p, healthy).n1?.critical.spine).toBe(0);
});

it('handles plain single-switch plans, skips unsupported GPUs and keeps parallel links distinct', () => {
  const plain = plan(1, 1, {...DEFAULT_FABRIC, railOptimized: false});
  expect(connectivity(plain, healthy).n1?.total).toEqual({leaf: 1, spine: 0, core: 0, access: 72, trunk: 0});
  expect(connectivity(plain, healthy, {kind: 'switch', index: 0})).toMatchObject({attached: 0, groups: 0, largest: 0});
  expect(hallFabric(row('gb200', 1, 3), CAT, CABLES, DEFAULT_FABRIC).planes).toEqual([]);
  const ratio = plan(1, 3, {...DEFAULT_FABRIC, oversubscription: 3});
  expect(connectivity(ratio, healthy).links).toBe(24);
  expect(connectivity(ratio, healthy, {kind: 'trunk', index: 0}).links).toBe(23);
});

// Compare the single traversal against explicitly removing each node and
// one logical link per bundle. All links in a bundle have the same endpoints.
function exhaustive(p: FabricPlane){
  const expected = {leaf: 0, spine: 0, core: 0, access: 0, trunk: 0};
  p.switches.forEach(({role}, index) => {
    if (!connectivity(p, healthy, {kind: 'switch', index}).connected) expected[role]++;
  });
  for (const kind of ['access', 'trunk'] as const){
    (kind === 'access' ? p.access : p.trunks).forEach(({count}, index) => {
      if (!connectivity(p, healthy, {kind, index}).connected) expected[kind] += count;
    });
  }
  expect(connectivity(p, healthy).n1?.critical).toEqual(expected);
}

it('matches individual removals across planned and three-tier topologies, ignoring cuts with no NICs', () => {
  for (const n of [1, 3, 4, 8, 16]) exhaustive(plan(n, 0));
  const p: FabricPlane = {
    type: 'gb300', number: 1,
    switches: (['leaf', 'leaf', 'spine', 'spine', 'core', 'core'] as const)
      .map((role, i) => ({role, number: i, rack: {x: i, z: 0}, slot: 1})),
    access: [0, 1].map(leaf => ({rack: {x: leaf, z: 1}, leaf, count: 4})),
    trunks: [[0, 2, 1], [1, 3, 2], [2, 4, 1], [3, 4, 1], [3, 5, 1]].map(([from, to, count]) => ({from, to, count})),
  };
  expect(connectivity(p, healthy).n1?.critical).toEqual({leaf: 2, spine: 2, core: 1, access: 8, trunk: 3});
  exhaustive(p);
  p.trunks.push({from: 2, to: 5, count: 1});
  exhaustive(p);
});
