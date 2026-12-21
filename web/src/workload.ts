// Count equal-size concurrent jobs on one accelerator model. This is a capacity
// bound, independent of power-on checks, link placement or a live scheduler.
import {CAT} from './catalog.ts';
import {generateLayout} from './goal.ts';
import {GRID} from './grid.ts';
import type {Item} from './types.ts';

export interface Workload {type: string; jobs: number; perJob: number}
export const acceleratorUnit = (type: string) => type === 'cm384' ? 'NPU' : 'GPU';
export const MAX_JOB_INPUT = 100_000;
export const validCount = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_JOB_INPUT;

export interface Fit {
  placed: number;     // whole requested jobs, never part of a job
  idle: number;       // accelerators left after placing those jobs
  required: number | null;
  extra: number | null; // null if a single job could never fit the rack
}
export interface WorkloadPlan extends Workload {
  racks: Item[];
  perRack: number;
  demand: number;
  local: Fit;
  pooled: Fit;
}

export function planWorkload(items: Item[], {type, jobs, perJob}: Workload): WorkloadPlan | null{
  const perRack = Object.hasOwn(CAT, type) && CAT[type].gpus;
  if (!perRack || !validCount(jobs) || !validCount(perJob)) return null;
  const racks = items.filter(i => i.type === type).sort((a, b) => a.z - b.z || a.x - b.x);
  const supply = racks.length * perRack, demand = jobs * perJob;
  const whole = Math.floor(perRack / perJob);
  function fit(capacity: number, required: number | null): Fit{
    const placed = Math.min(jobs, capacity);
    return {placed, idle: supply - placed * perJob, required, extra: required === null ? null : Math.max(0, required - racks.length)};
  }
  return {
    type, jobs, perJob, racks, perRack, demand,
    local: fit(whole * racks.length, whole ? Math.ceil(jobs / whole) : null),
    pooled: fit(Math.floor(supply / perJob), Math.ceil(demand / perRack)),
  };
}

export type Placement = 'local' | 'pooled';
export interface Allocation {rack: Item; first: number; last: number}

// One-based logical positions. Compute only the requested job, even for a
// large queue. A local job skips the tail of each rack that cannot hold it.
export function jobAllocation(plan: WorkloadPlan, mode: Placement, job: number): Allocation[]{
  if (!Number.isInteger(job) || job < 1 || job > plan[mode].placed) return [];
  const {racks, perJob, perRack} = plan;
  const usable = mode === 'local' ? Math.floor(perRack / perJob) * perJob : perRack;
  const offset = (job - 1) * perJob;
  let index = Math.floor(offset / usable), first = offset % usable + 1;
  const parts: Allocation[] = [];
  for (let left = perJob; left > 0; index++){
    const count = Math.min(left, perRack - first + 1);
    parts.push({rack: racks[index], first, last: first + count - 1});
    left -= count;
    first = 1;
  }
  return parts;
}

// Size the new hall from whole racks, including unusable tails. The generator
// can return a smaller hall, so measure the result before offering to apply it.
export function workloadHall(plan: WorkloadPlan, mode: Placement, utility: number, n1: boolean){
  const {required} = plan[mode];
  if (required === null) return null;
  const goal = {type: plan.type, gpus: required * plan.perRack, utility, n1};
  const result = generateLayout(goal, CAT, GRID);
  if (!result) return null;
  const fitted = planWorkload(result.list, plan)!;
  return {...result, placed: fitted[mode].placed};
}
