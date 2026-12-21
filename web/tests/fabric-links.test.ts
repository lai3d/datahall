import {expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_FABRIC, hallFabric} from '../src/fabric.ts';
import {unavailableSwitches} from '../src/fabric-drill.ts';
import {fabricBundles} from '../src/fabric-links.ts';
import {Vector3} from 'three';
import {switchSlotBand} from '../src/rack-faces.ts';
import {fabricTube, traceArrows} from '../src/scene.ts';

const row = (type: string, z: number, n: number) => Array.from({length: n}, (_, x) => ({type, x, z}));
const plan = (racks: number, ib: number, railOptimized = true) =>
  hallFabric([...row('gb300', 1, racks), ...row('ib', 2, ib)], CAT, CABLES, {...DEFAULT_FABRIC, railOptimized}).planes[0];
const healthy = new Set<number>();

it('maps four rail leaves to separate slots and preserves them when an IB rack fails', () => {
  const plane = plan(1, 3);
  const all = fabricBundles(plane, healthy);
  expect(all.map(b => b.leaf)).toEqual([0, 0, 1, 1].map((x, i) => ({x, z: 2, slot: 1 + i % 2})));
  expect(all.every(b => b.count === 18 && b.spine.x === 2 && b.spine.slot === 1)).toBe(true);
  expect(fabricBundles(plane, unavailableSwitches(plane, new Set(['0,2'])))).toEqual(all.slice(2));
  expect(fabricBundles(plan(1, 2), healthy)).toEqual([]);
  expect(fabricBundles(plan(1, 1, false), healthy)).toEqual([]);
});

it('isolates one switch and removes only failed connections, down to the last cable', () => {
  const p = plan(1, 3);
  expect(fabricBundles(p, healthy, 4, {kind: 'switch', index: 4})).toEqual([]);
  expect(fabricBundles(p, healthy, 0, {kind: 'access', index: 0})).toEqual(fabricBundles(p, healthy, 0));
  expect(fabricBundles(p, healthy, 2, {kind: 'trunk', index: 2})).toMatchObject([{count: 17, degraded: true}]);
  p.trunks[2].count = 1;
  expect(fabricBundles(p, healthy, 2, {kind: 'trunk', index: 2})).toEqual([]);
});

it('excludes core trunks and keeps a separate route for each Rubin plane', () => {
  const [a, b] = hallFabric([...row('vr200', 1, 1), ...row('ib', 2, 5)], CAT, CABLES, DEFAULT_FABRIC).planes;
  const first = fabricBundles(a, healthy);
  expect(first.length).toBeGreaterThan(0);
  expect(fabricBundles(b, healthy)[0].leaf).not.toEqual(first[0].leaf);
  const core = a.switches.push({...a.switches[0], role: 'core'}) - 1;
  a.trunks.push({from: a.trunks[0].to, to: core, count: 1});
  expect(fabricBundles(a, healthy)).toEqual(first);
  expect(fabricBundles(a, healthy, core)).toEqual([]);
});

it('draws finite rounded tubes above the supply lines, except for short in-rack jumpers', () => {
  const bundles = fabricBundles(plan(3, 3, false), healthy);
  const local = bundles.find(b => b.leaf.x === b.spine.x)!;
  const remote = bundles.find(b => b.leaf.x !== b.spine.x)!;
  for (const bundle of [local, remote, {...remote, spine: {...remote.spine, z: 9}}]){
    const tube = fabricTube(bundle);
    tube.computeBoundingBox();
    expect(tube.boundingBox!.min.y).toBeCloseTo(CAT.ib.h);
    expect(tube.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    if (bundle === local) expect(tube.boundingBox!.max.y).toBeLessThan(2.85);
    else expect(tube.boundingBox!.max.y).toBeGreaterThan(3.15);
    tube.dispose();
  }
});

it('fits the switch bezel to every populated face slot from the top down', () => {
  for (const rack of [CAT.ib, CAT.sx, CAT.sx6]){
    let top = rack.h;
    const slots = rack.ports! / rack.radix!;
    for (let slot = 1; slot <= slots; slot++){
      const {center, height} = switchSlotBand(rack, slot)!;
      expect(height).toBeGreaterThan(.07);
      expect(center + height / 2).toBeLessThan(top);
      top = center - height / 2;
      expect(top).toBeGreaterThan(0);
    }
    expect(switchSlotBand(rack, slots + 1)).toBeUndefined();
    expect(switchSlotBand(rack, 0)).toBeUndefined();
  }
  expect(switchSlotBand(CAT.gb300, 1)).toBeUndefined();
});

it('orients finite arrow tips in both directions along jumpers and overhead trays', () => {
  const bundles = fabricBundles(plan(3, 3, false), healthy);
  for (const bundle of bundles){
    const tube = fabricTube({...bundle, trace: {reverse: false, overloaded: false}});
    const path = tube.parameters.path;
    for (const reverse of [true, false]){
      const arrows = traceArrows(path, reverse);
      expect(arrows.length).toBeGreaterThan(0);
      arrows.forEach((cone, i) => {
        const t = (i + .5) / arrows.length;
        const tip = new Vector3().fromBufferAttribute(cone.getAttribute('position'), 0);
        const along = tip.sub(path.getPointAt(t)).dot(path.getTangentAt(t));
        expect(along).toBeCloseTo(reverse ? -.1 : .1);
        expect(cone.getAttribute('position').array.every(Number.isFinite)).toBe(true);
        cone.dispose();
      });
    }
    tube.dispose();
  }
});
