import {describe, expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {toItems} from '../src/edit.ts';
import {PRESETS} from '../src/layout.ts';
import {PATHS, STAGES, powerChain} from '../src/power-chain.ts';
import type {Path, Ratings} from '../src/power-chain.ts';
import {singlePointsOfFailure} from '../src/redundancy.ts';
import {compute} from '../src/sim.ts';
import type {Item} from '../src/types.ts';

const gb = toItems(PRESETS.gb200.list);
const small = toItems([['gb300', 4, 4], ['ib', 5, 4], ['rpp', 3, 5], ['rpp', 6, 5]]);
const run = (active: Item[], failed: Path | null = null, ratings: Ratings = {A: {}, B: {}}, planned = active, u = 2) =>
  powerChain(active, planned, CAT, compute(active, CAT, u), u, ratings, failed);

describe('A/B power chain', () => {
  it('splits the facility demand upstream and only the IT demand below switchgear', () => {
    const m = run(gb);
    expect(m.utility.load).toBeCloseTo(1242.8);
    expect(m.utility.spare).toBeCloseTo(757.2);
    for (const id of PATHS){
      const p = m.current[id];
      expect(p.share).toBe(.5);
      expect(p.stages.map(s => s.stage)).toEqual(STAGES);
      expect(p.stages.map(s => s.load)).toEqual([m.utility.load / 2, m.utility.load / 2, 514, 514]);
      expect(p.distribution).toEqual({load: 514, capacity: 800, spare: 286, short: false});
      expect(p.rpps).toHaveLength(1);
      expect(p.rpps[0].racks).toHaveLength(10);
    }
    expect(m.fits).toBe(true);
    expect(m.dual).toBe(false);
  });

  it.each(PATHS)('transfers all demand when path %s goes offline and exposes the shortfall', failed => {
    const before = structuredClone(gb);
    const m = run(gb, failed);
    const remaining = m.current[failed === 'A' ? 'B' : 'A'];
    expect(m.current[failed].distribution.load).toBe(0);
    expect(remaining.distribution).toMatchObject({load: 1028, spare: -228, short: true});
    expect(remaining.stages[0].load).toBe(m.utility.load);
    expect(m.fits).toBe(false);
    expect(gb).toEqual(before);
    expect(run(gb).fits).toBe(true);
  });

  it.each(STAGES)('a %s limit can prevent only one transfer direction', stage => {
    const demand = run(small).solo.B.stages.find(s => s.stage === stage)!.load;
    const ratings = {A: {}, B: {[stage]: demand - 1}};
    expect(run(small, null, ratings)).toMatchObject({fits: true, dual: false});
    expect(run(small, 'B', ratings).fits).toBe(true);
    expect(run(small, 'A', ratings).fits).toBe(false);
    expect(run(small, 'A', {A: {}, B: {[stage]: demand}})).toMatchObject({fits: true, dual: true});
    expect(run(small, null, {A: {}, B: {[stage]: 0}}).fits).toBe(false);
  });

  it('checks each RPP even if the path has enough total distribution', () => {
    const racks = Array.from({length: 7}, (_, x) => ({type: 'gb200', x, z: 0}));
    const list: Item[] = [...racks, ...[0, 1, 12, 13].map(x => ({type: 'rpp', x, z: 2}))];
    const a = run(list, 'B').current.A;
    expect(a.distribution.spare).toBe(725);
    expect(a.rpps[0]).toMatchObject({load: 875, spare: -75});
    expect(a.fits).toBe(false);
    list[0].feeds = {powerFeed: [12, 2]};
    const assigned = run(list, 'B');
    expect(assigned.current.A.fits).toBe(true);
    expect(assigned.current.A.rpps[1].racks).toEqual(['R01_C01']);
    expect(assigned.solo.B.rpps[0].load).toBe(875);
    expect(run([...list].reverse(), 'B')).toEqual(assigned);
  });

  it('keeps panel membership stable across phases and individual failures', () => {
    const planned = [...small, {type: 'rpp', x: 0, z: 0, phase: 2}];
    const result = run(planned.filter(i => i.x !== 3), null, undefined, planned);
    expect(result.current.A.rpps.map(p => p.name)).toEqual(['R01_C01']);
    expect(result.current.B.rpps.map(p => p.name)).toEqual(['R06_C07']);
    const single = small.filter(i => i.x !== 3);
    expect(run(single, null, undefined, small).current.B.distribution.load).toBe(154);
    expect(run(single, 'B', undefined, small).fits).toBe(false);
    expect(run(single, 'A', undefined, small).fits).toBe(true);
  });

  it('distinguishes whole-path capacity from N+1 and a shared utility shortage', () => {
    const n1 = toItems(PRESETS.gb200n1.list);
    expect(singlePointsOfFailure(n1, CAT, 2)).toEqual([]);
    expect(run(n1)).toMatchObject({dual: false, solo: {A: {fits: true}, B: {fits: false}}});
    const upstream = run(small, null, {A: {transformer: 500, switchgear: 500, ups: 500, pdu: 500},
      B: {transformer: 500, switchgear: 500, ups: 500, pdu: 500}}, small, .1);
    expect(upstream).toMatchObject({utility: {short: true}, dual: true, fits: false});
  });

  it('never awards redundancy for empty or disconnected halls', () => {
    expect(run([])).toMatchObject({fits: false, dual: false});
    const bare = run(small.slice(0, 2));
    expect(bare).toMatchObject({fits: false, dual: false});
    expect(bare.current.A.distribution.load + bare.current.B.distribution.load).toBe(154);
    expect(run(small.slice(0, 3))).toMatchObject({fits: true, dual: false});
  });
});
