import {expect, it} from 'vitest';
import * as THREE from 'three';
import {aislePlan, DEG, EYE, HALF_X, HALF_Z, turn, type Pose} from '../src/aisle.ts';
import {CAT} from '../src/catalog.ts';
import {toItems} from '../src/edit.ts';
import {GRID} from '../src/grid.ts';
import {decodeLayout} from '../src/share-link.ts';
import type {Item} from '../src/types.ts';
import {guideLayouts} from './guide-links.ts';

const rack = (x: number, z: number): Item => ({type: 'gb200', x, z});
const floor = Array.from({length: GRID.GW * GRID.GD}, (_, i) => rack(i % GRID.GW, Math.floor(i / GRID.GW)));
const at = (x: number, z: number): Pose => ({x, z, yaw: 0, pitch: 0});

it('uses the front of a rack, falls back to the back at a wall, and reserves later phases', () => {
  const plan = aislePlan([rack(2, GRID.GD - 1), {...rack(3, 4), phase: 3}]);
  expect(plan.stops.map(r => [r.id, r.pose?.yaw])).toEqual([['R05_C04', 0], ['R10_C03', 180]]);
  expect(plan.open(plan.stops[0].x, plan.stops[0].z)).toBe(false);
  expect(aislePlan([]).stops).toEqual([]);
  expect(aislePlan(floor).stops.some(r => r.pose)).toBe(false);
});

it('uses an open half of a wide rack and never places a stop inside an enclosed device', () => {
  const items = floor.filter(r => !(r.x === 8 && (r.z === 4 || r.z === 5)) && !(r.x === 7 && r.z === 4));
  const plan = aislePlan([...items, {type: 'helios', x: 7, z: 4, widthCells: 2}]);
  const wide = plan.stops.find(r => r.key === '7,4')!;
  expect(wide.pose?.x).toBeCloseTo(.3);
  expect(wide.pose?.yaw).toBe(0);
  expect(plan.open(wide.pose!.x, wide.pose!.z)).toBe(true);
  expect(plan.stops.filter(s => s.pose)).toHaveLength(4);
  expect(plan.stops.find(s => s.key === '1,1')?.pose).toBeNull();
});

it('cannot walk through a cabinet or a boundary even with long and diagonal steps', () => {
  const wide = aislePlan([{...rack(7, 4), type: 'helios', widthCells: 2}]);
  for (const x of [-.3, .3]){
    const hit = wide.move(at(x, 2), 10, 0);
    expect(hit.z).toBeGreaterThan(.15);
    expect(hit.z).toBeLessThan(.24);
    expect(wide.open(hit.x, hit.z)).toBe(true);
    const slide = wide.move(hit, 1, 1.5);
    expect(slide.x).toBeGreaterThan(.8);
    expect(slide.z).toBeLessThan(hit.z);
    expect(wide.open(slide.x, slide.z)).toBe(true);
  }
  const legacy = aislePlan([{...rack(7, 4), type: 'helios'}]);
  expect(legacy.move(at(.3, 2), 5, 0).z).toBeCloseTo(-3);
  const corner = legacy.move(at(3, 3), -10, 10);
  expect(corner.x).toBeLessThan(HALF_X);
  expect(corner.z).toBeLessThan(HALF_Z);
  expect(legacy.open(corner.x, corner.z)).toBe(true);
});

it('turns left and right over north, limits pitch and walks horizontally in the new direction', () => {
  const {move} = aislePlan([]);
  const left = turn(at(0, 0), -90, -180);
  expect(left).toMatchObject({yaw: 270, pitch: -75});
  expect(move(left, 1, .5).x).toBeCloseTo(-1);
  expect(move(left, 1, .5).z).toBeCloseTo(-.5);
  const right = turn(left, 180, 180);
  expect(right).toMatchObject({yaw: 90, pitch: 75});
  expect(move(right, 1, .5).x).toBeCloseTo(1);
  expect(move(right, 1, .5).z).toBeCloseTo(.5);
});

// Intersect the camera ray with the actual cabinet dimensions, independently
// of the navigation margins. Include side-only stops, corners and narrow gaps.
function verifySightLines(items: Item[]){
  const plan = aislePlan(items);
  const boxes = plan.stops.map(r => new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(r.x, CAT[r.item.type].h / 2, r.z),
    new THREE.Vector3(r.half * 1.84, CAT[r.item.type].h, GRID.CZ * .94)));
  for (const stop of plan.stops){
    if (!stop.pose) continue;
    for (const p of [stop.pose, plan.approach({z: stop.z, pose: stop.pose})]){
      expect(plan.open(p.x, p.z)).toBe(true);
      const direction = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch * DEG, -p.yaw * DEG, 0, 'YXZ'));
      const ray = new THREE.Ray(new THREE.Vector3(p.x, EYE, p.z), direction);
      const hits = boxes.flatMap((box, i) => {
        const hit = ray.intersectBox(box, new THREE.Vector3());
        return hit ? [{key: plan.stops[i].key, distance: hit.distanceTo(ray.origin)}] : [];
      }).sort((a, b) => a.distance - b.distance);
      expect(hits[0]?.key, JSON.stringify({stop: stop.id, p})).toBe(stop.key);
    }
  }
}

it('keeps the right rack in the reticle at entry and at every stop in the published halls', () => {
  for (const guide of ['aisle-inspection', 'rack-inspector', 'service-networks', 'fabric-traffic']){
    for (const hash of guideLayouts(guide, 'en')) verifySightLines(toItems(decodeLayout(hash, CAT, GRID)!.list));
  }
  verifySightLines(floor.filter(r => r.x % 3 !== 0));
  verifySightLines(floor.filter(r => (r.x + r.z) % 3 !== 0));
  verifySightLines(floor.filter(r => (r.x * 13 + r.z * 7) % 11 < 5));
});
