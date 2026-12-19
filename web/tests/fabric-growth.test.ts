import {afterEach, describe, expect, it} from 'vitest';
import {CAT, CABLES} from '../src/catalog.ts';
import {DEFAULT_FABRIC, hallFabric, OVERSUBSCRIPTION} from '../src/fabric.ts';
import {fabricGrowth, fabricPhaseText} from '../src/fabric-growth.ts';
import {growthPlan, phaseOf} from '../src/growth.ts';
import {DEFAULT_LANG, setLang} from '../src/i18n.ts';
import type {Item} from '../src/types.ts';

const row = (type: string, n: number, z: number, phase = 1): Item[] =>
  Array.from({length: n}, (_, x) => ({type, x, z, phase}));

afterEach(() => setLang(DEFAULT_LANG));

describe('Quantum-X800 deployment phases', () => {
  it('counts only installed slots even when the port check passes, then clears the gap', () => {
    const items = [...row('gb300', 1, 1), ...row('cdu', 1, 2), ...row('rpp', 1, 3), ...row('crah', 1, 4),
      ...row('ib', 2, 5), ...row('ib', 1, 6, 3)];
    expect(growthPlan(items, CAT, 2).map(p => p.reasons)).toEqual([[], []]);
    expect(fabricGrowth(items, CAT, DEFAULT_FABRIC)).toEqual([
      {phase: 1, needed: 3, placed: 2, missing: 1, gaps: [
        {type: 'gb300', plane: 1, ranges: [{role: 'spine', first: 1, last: 1}]},
      ]},
      {phase: 3, needed: 3, placed: 3, missing: 0, gaps: []},
    ]);
  });

  it('keeps support-only phases, omits unmodeled halls and numbers each plane independently', () => {
    const initial = [...row('ib', 4, 5), ...row('gb200', 1, 2)];
    expect(fabricGrowth([], CAT, DEFAULT_FABRIC)).toEqual([]);
    expect(fabricGrowth(initial, CAT, DEFAULT_FABRIC)).toEqual([]);
    const items = [...initial, ...row('vr200', 1, 1, 4), ...row('gb300', 1, 3, 2)];
    const plan = fabricGrowth(items, CAT, DEFAULT_FABRIC);
    expect(plan.map(p => [p.phase, p.needed, p.placed, p.missing])).toEqual([[1, 0, 4, 0], [2, 3, 4, 0], [4, 8, 4, 7]]);
    expect(fabricPhaseText(plan[2], CAT).gaps).toEqual([
      'Vera Rubin NVL72 · Plane 1 · Leaf 4, Spine 1',
      'Vera Rubin NVL72 · Plane 2 · Leaf 1–4, Spine 1',
    ]);
    setLang('zh');
    expect(fabricPhaseText(plan[2], CAT)).toMatchObject({status: '缺 7 个槽位',
      gaps: ['Vera Rubin NVL72 · 网络平面 1 · 叶交换机 4，脊交换机 1', 'Vera Rubin NVL72 · 网络平面 2 · 叶交换机 1–4，脊交换机 1']});
    expect(fabricGrowth([...items].reverse(), CAT, DEFAULT_FABRIC)).toEqual(plan);
  });

  it('replans at the published Rubin rack count and honors both options', () => {
    const items = [...row('vr200', 16, 2, 2), ...row('ib', 11, 4), ...row('ib', 13, 5, 3)];
    const sizing = (oversubscription: number, railOptimized: boolean) =>
      fabricGrowth(items, CAT, {oversubscription, railOptimized}).map(p => [p.needed, p.missing]);
    expect(sizing(1, true)).toEqual([[0, 0], [25, 28], [25, 2]]);
    expect(sizing(2, true)).toEqual([[0, 0], [16, 10], [16, 0]]);
    expect(sizing(1, false)).toEqual([[0, 0], [24, 26], [24, 0]]);
  });

  it('matches every unplaced switch in the complete wiring for every supported setting', () => {
    const items = [...row('gb300', 8, 1), ...row('ib', 3, 2, 2), ...row('vr200', 16, 3, 3),
      ...row('ib', 16, 4, 4), ...row('ib', 14, 5, 20)];
    for (const oversubscription of OVERSUBSCRIPTION) for (const railOptimized of [true, false]){
      const opts = {oversubscription, railOptimized};
      for (const p of fabricGrowth(items, CAT, opts)){
        const full = hallFabric(items.filter(i => phaseOf(i) <= p.phase), CAT, CABLES, opts);
        const missing = full.planes.flatMap(plane => plane.switches.filter(s => !s.rack)
          .map(s => [plane.type, plane.number, s.role, s.number]));
        expect([p.needed, p.placed, p.missing]).toEqual([full.ibRacksNeeded, full.ibRacks, missing.length]);
        expect(p.gaps.flatMap(g => g.ranges.flatMap(r =>
          Array.from({length: r.last - r.first + 1}, (_, i) => [g.type, g.plane, r.role, r.first + i])))).toEqual(missing);
      }
    }
  });

  it('tracks 800G gaps by phase even with surplus 400G racks', () => {
    const plan = fabricGrowth([...row('vr200', 3, 1), ...row('sx', 5, 2), ...row('sx6', 1, 3), ...row('sx6', 1, 4, 2)],
      CAT, {...DEFAULT_FABRIC, network: 'spectrumx'});
    expect(plan.map(p => p.missing)).toEqual([4, 0]);
    expect(plan[0].gaps).toMatchObject([{type: 'vr200', plane: 2}]);
    expect(fabricPhaseText(plan[0], CAT).racks).toContain('800G');
  });

  it('plans Spectrum-X phases in Ethernet racks only', () => {
    const ethernet = {...DEFAULT_FABRIC, network: 'spectrumx' as const};
    // Two GB300 racks need 12 switches, three racks of four; InfiniBand racks and GB200 do not count
    const items = [...row('gb300', 2, 1), ...row('gb200', 1, 2), ...row('ib', 4, 5), ...row('sx', 2, 6), ...row('sx', 1, 7, 2)];
    const plan = fabricGrowth(items, CAT, ethernet);
    expect(plan.map(p => [p.phase, p.needed, p.placed, p.missing])).toEqual([[1, 3, 2, 4], [2, 3, 3, 0]]);
    expect(plan[0]!.gaps).toEqual([{type: 'gb300', plane: 2, ranges: [{role: 'leaf', first: 3, last: 4}, {role: 'spine', first: 1, last: 2}]}]);
    expect(fabricGrowth(row('gb200', 2, 1), CAT, ethernet)).toEqual([]);
    expect(fabricGrowth(items, CAT, DEFAULT_FABRIC)[0]!.placed).toBe(4);
  });
});
