// An aggregate for one wall-clock day and one job size. No job, cluster,
// machine or user identifiers are accepted by this file format.
import {acceleratorUnit, MAX_JOB_INPUT, planWorkload, validCount} from './workload.ts';
import type {Item} from './types.ts';

export const MAX_TRACE_BYTES = 16 * 1024;
export const TRACE_HEADER = 'hour,gpus_per_job,jobs_at_start,peak_jobs';
export interface Hour {time: string; start: number; peak: number}
export interface JobDay {perJob: number; hours: Hour[]}
export interface TraceError {error: 'format' | 'row' | 'size'; line: number}

export function parseJobDay(text: string): JobDay | TraceError{
  if (text.length > MAX_TRACE_BYTES) return {error: 'size', line: 0};
  const lines = text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').replace(/\n$/, '').split('\n');
  if (lines.length !== 25 || lines[0] !== TRACE_HEADER) return {error: 'format', line: 1};
  const hours: Hour[] = [];
  let perJob = 0;
  for (let i = 0; i < 24; i++){
    const fields = lines[i + 1].split(',');
    const time = String(i).padStart(2, '0') + ':00';
    const [size, start, peak] = fields.slice(1).map(Number);
    if (fields.length !== 4 || fields[0] !== time || !fields.slice(1).every(x => /^\d{1,6}$/.test(x))
        || !validCount(size) || (i > 0 && size !== perJob) || start > peak || peak > MAX_JOB_INPUT){
      return {error: 'row', line: i + 2};
    }
    hours.push({time, start, peak});
    perJob = size;
  }
  return {perJob, hours};
}

// Check the two sampling methods against exactly the same placement rules.
// Capacity up to the largest permitted input is enough to classify every hour.
export function daySummary(day: JobDay, items: Item[], type: string){
  const plan = planWorkload(items, {type, perJob: day.perJob, jobs: MAX_JOB_INPUT});
  if (!plan || acceleratorUnit(type) !== 'GPU') return null;
  const local = plan.local.placed, pooled = plan.pooled.placed;
  function compare(field: 'start' | 'peak'){
    const counts = day.hours.map(h => h[field]);
    const max = Math.max(...counts);
    return {max, hour: counts.indexOf(max), local: counts.filter(n => n > local).length, pooled: counts.filter(n => n > pooled).length};
  }
  return {start: compare('start'), peak: compare('peak'), local, pooled};
}
