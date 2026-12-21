// Eye-level navigation in the same metres and axes as the hall. The viewpoint,
// clearance and standing positions are illustrative, not an access assessment.
import {GRID, centerX, clamp, equipmentName, keyOf} from './grid.ts';
import type {Item, Pos} from './types.ts';

const {GW, GD, CX, CZ} = GRID;
export const EYE = 1.58;
export const HALF_X = GW * CX / 2, HALF_Z = GD * CZ / 2;
export const DEG = Math.PI / 180;
const CLEARANCE = .16;

// Zero faces the front of a rack (toward decreasing row numbers).
export interface Pose extends Pos {yaw: number; pitch: number}
export function turn(pose: Pose, dx: number, dy: number): Pose{
  return {...pose, yaw: ((pose.yaw + dx) % 360 + 360) % 360, pitch: clamp(pose.pitch + dy, -75, 75)};
}

export function aislePlan(items: Item[]){
  // Keep both dimmed and failed racks solid. Their space is still occupied.
  const obstacles = items.map(item => ({
    item, key: keyOf(item.x, item.z), id: equipmentName(item),
    x: (centerX(item) + .5) * CX - HALF_X, z: (item.z + .5) * CZ - HALF_Z,
    half: CX * (item.widthCells ?? 1) / 2,
  })).sort((a, b) => a.item.z - b.item.z || a.item.x - b.item.x);

  const open = (x: number, z: number) =>
    Math.abs(x) <= HALF_X - CLEARANCE && Math.abs(z) <= HALF_Z - CLEARANCE &&
    !obstacles.some(r => Math.abs(x - r.x) < r.half + CLEARANCE && Math.abs(z - r.z) < CZ / 2 + CLEARANCE);

  // Prefer a view of the front. At a wall try the back and then either side.
  // On a two-cell rack the middle may be blocked while one half is accessible.
  function stand(r: typeof obstacles[number]): Pose | null{
    for (const [dx, dz, yaw] of [[0, 1, 0], [0, -1, 180], [-1, 0, 90], [1, 0, 270]]){
      for (const shift of dz && r.half > CX / 2 ? [0, -CX / 2, CX / 2] : [0]){
        const sx = r.x + shift + dx * r.half, sz = r.z + dz * CZ / 2;
        let range = 0;
        for (let i = 1; i <= 10; i++){
          const d = i * .2;
          if (!open(sx + dx * d, sz + dz * d)) break;
          range = d;
        }
        if (range) return {x: sx + dx * range, z: sz + dz * range, yaw, pitch: -Math.atan2(EYE - 1.16, range) / DEG};
      }
    }
    return null;
  }

  // Substeps prevent tunnelling across one cell, even after a long frame.
  // Resolve axes separately so a diagonal step can slide along a row.
  function move(pose: Pose, forward: number, right: number): Pose{
    const steps = Math.ceil(Math.hypot(forward, right) / .06);
    if (!steps) return pose;
    const angle = pose.yaw * DEG, s = Math.sin(angle), c = Math.cos(angle);
    const dx = (forward * s + right * c) / steps, dz = (right * s - forward * c) / steps;
    let {x, z} = pose;
    for (let i = 0; i < steps; i++){
      if (open(x + dx, z)) x += dx;
      if (open(x, z + dz)) z += dz;
    }
    return {...pose, x, z};
  }

  // Start partway along a clear aisle so the row is visible at human scale.
  // The equipment menu always uses the straight-on view for reading meters.
  function approach(stop: {z: number; pose: Pose}): Pose{
    const {pose} = stop;
    if (pose.yaw !== 0) return pose;
    const depth = pose.z - stop.z - CZ * .47;
    for (const offset of [1.8, -1.8, 1.2, -1.2]){
      let clear = true;
      for (let d = 0; d < depth - .2; d += .05){
        if (!open(pose.x - offset * (1 - d / depth), pose.z - d)){ clear = false; break; }
      }
      if (clear) return turn({...pose, x: pose.x - offset,
        pitch: -Math.atan2(EYE - 1.28, Math.hypot(offset, depth)) / DEG}, Math.atan2(offset, depth) / DEG, 0);
    }
    return pose;
  }

  const stops = obstacles.map(r => ({...r, pose: stand(r)}));
  return {open, move, stops, approach};
}
export type AislePlan = ReturnType<typeof aislePlan>;
