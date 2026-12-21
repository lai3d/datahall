import {describe, expect, it} from 'vitest';
import sample from '../src/helios-uranus.csv?raw';
import {daySummary, MAX_TRACE_BYTES, parseJobDay, TRACE_HEADER} from '../src/workload-trace.ts';
import {planWorkload} from '../src/workload.ts';
import type {Item} from '../src/types.ts';

const racks: Item[] = Array.from({length: 8}, (_, x) => ({type: 'gb200', x, z: 3}));
function read(text: string){
  const result = parseJobDay(text);
  if ('error' in result) throw new Error(result.error + ' on line ' + result.line);
  return result;
}

describe('aggregate job counts', () => {
  it('compares 24 snapshots with the within-hour peaks of 16-GPU jobs', () => {
    const day = read(sample);
    expect(day.hours).toHaveLength(24);
    expect(day.hours[16]).toEqual({time: '16:00', start: 36, peak: 37});
    expect(daySummary(day, racks, 'gb200')).toEqual({
      start: {max: 36, hour: 16, local: 4, pooled: 0},
      peak: {max: 37, hour: 16, local: 9, pooled: 1},
      local: 32, pooled: 36,
    });
    const plan = (jobs: number) => planWorkload(racks, {type: 'gb200', jobs, perJob: day.perJob})!;
    expect(plan(day.hours[16].start).pooled.extra).toBe(0);
    expect(plan(day.hours[16].peak).pooled.extra).toBe(1);
    expect(plan(day.hours[16].peak).local.extra).toBe(2);
  });

  it('counts shortfalls only for the selected GPU model and recalculates after layout changes', () => {
    const day = read(sample);
    expect(daySummary(day, racks, 'gb300')?.peak).toMatchObject({local: 24, pooled: 24});
    expect(daySummary(day, racks, 'cm384')).toBeNull();
    expect(daySummary(day, racks.concat({type: 'gb200', x: 9, z: 3}), 'gb200')?.peak).toMatchObject({local: 1, pooled: 0});
  });

  it('handles BOM, CRLF, idle hours, ties and a job larger than one rack', () => {
    const records = Array.from({length: 24}, (_, i) => String(i).padStart(2, '0') + ':00,144,0,' + (i >= 22 ? 4 : 0));
    const day = read('\uFEFF' + [TRACE_HEADER, ...records].join('\r\n'));
    expect(daySummary(day, racks, 'gb200')).toEqual({
      start: {max: 0, hour: 0, local: 0, pooled: 0},
      peak: {max: 4, hour: 22, local: 2, pooled: 0},
      local: 0, pooled: 4,
    });
    expect(daySummary(read(sample.replace(/,16,\d+,\d+/g, ',16,0,0')), [], 'gb200')?.peak).toEqual({max: 0, hour: 0, local: 0, pooled: 0});
  });

  it('rejects extra fields, mixed sizes, reordered hours, invalid counts and oversized files', () => {
    const example = '16:00,16,36,37';
    for (const bad of ['16:00,16,36,37,id', '16:00,32,36,37', '17:00,16,36,37', '16:00,16,38,37', '16:00,16,,37',
      '16:00,16,-1,37', '16:00,16,36,100001', '16:00,16,36,3e2', '16:00,16,1.5,37', '16:00,16,=1,37']){
      expect(parseJobDay(sample.replace(example, bad))).toEqual({error: 'row', line: 18});
    }
    for (const bad of [sample.slice(sample.indexOf('\n') + 1), sample + '23:00,16,0,0\n', sample.replace('hour,', 'job_id,')]){
      expect(parseJobDay(bad)).toEqual({error: 'format', line: 1});
    }
    expect(parseJobDay('a'.repeat(MAX_TRACE_BYTES + 1))).toEqual({error: 'size', line: 0});
  });
});
