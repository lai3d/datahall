import {describe, expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {GRID, keyOf, newWidth} from '../src/grid.ts';
import {toEntry, toItems} from '../src/edit.ts';
import {blockingReasons, singlePointsOfFailure} from '../src/redundancy.ts';
import {growthPlan} from '../src/growth.ts';
import {compute} from '../src/sim.ts';
import {addCounts, planRepair} from '../src/repair.ts';
import {decodeLayout, encodeLayout} from '../src/share-link.ts';
import {check, examples} from '../src/examples.ts';
import type {Example} from '../src/examples.ts';
import type {Entry, Item} from '../src/types.ts';
import {readFileSync} from 'node:fs';
import {guideLayouts} from './guide-links.ts';

const ALL = examples(CAT, GRID);
const cases = ALL.map(ex => [ex.id, ex] as [string, Example]);
const byId = (id: string) => ALL.find(ex => ex.id === id)!;
const items = (ex: Example): Item[] => toItems(ex.layout.list);
// Type, cell and props in one comparable form, so two layouts match regardless of entry order or how the props were written
const devices = (list: Entry[]) => toItems(list).map(i => JSON.stringify(toEntry(i))).sort();

describe('every example hall', () => {
  it('there is at least one', () => {
    expect(ALL.length).toBeGreaterThan(0);
  });

  it.each(cases)('%s: sits on the grid, one known device per cell', (_, ex) => {
    const list = items(ex);
    expect(list.length).toBeGreaterThan(0);
    const keys = list.map(i => keyOf(i.x, i.z));
    expect(new Set(keys).size).toBe(keys.length);
    for (const i of list){
      expect(CAT[i.type], `${i.type} is not in the catalog`).toBeTruthy();
      expect(Number.isInteger(i.x) && Number.isInteger(i.z)).toBe(true);
      expect(i.x >= 0 && i.x < GRID.GW && i.z >= 0 && i.z < GRID.GD, `${i.type} at ${i.x},${i.z} is off the grid`).toBe(true);
    }
    expect(ex.layout.u).toBeGreaterThan(0);
  });

  // The point of this file: a catalog change that breaks the story an example tells must fail here
  it.each(cases)('%s: still holds up every claim it makes', (_, ex) => {
    const actual = check(ex, CAT);
    expect(actual.powers).toBe(ex.claims.powers);
    if (ex.claims.n1 !== undefined) expect(actual.n1).toBe(ex.claims.n1);
    if (ex.claims.phases !== undefined) expect(actual.phases).toBe(ex.claims.phases);
    if (ex.claims.gpus !== undefined) expect(actual.gpus).toBe(ex.claims.gpus);
  });

  it.each(cases)('%s: survives a share link round trip', (_, ex) => {
    const back = decodeLayout('#' + encodeLayout(ex.layout), CAT, GRID);
    expect(back).not.toBeNull();
    expect(back!.warnings).toEqual([]);
    expect(back!.u).toBe(ex.layout.u);
    expect(devices(back!.list)).toEqual(devices(ex.layout.list));
  });
});

describe('the gallery itself', () => {
  it('gives every example its own id and title', () => {
    expect(new Set(ALL.map(ex => ex.id)).size).toBe(ALL.length);
    expect(new Set(ALL.map(ex => ex.title)).size).toBe(ALL.length);
  });

  it('uses lowercase kebab-case ids, since they end up in file names and links', () => {
    for (const ex of ALL) expect(ex.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('the growth example', () => {
  it('has every phase passing, which is what its blurb promises', () => {
    const ex = byId('growth');
    for (const phase of growthPlan(items(ex), CAT, ex.layout.u)) expect(phase.reasons).toEqual([]);
  });
});

describe('the broken example', () => {
  it('matches the first-visit repair in docs/launch-copy.md and the demo', () => {
    const ex = byId('broken'), list = items(ex), feed = ex.layout.u;
    expect(feed).toBe(2);
    expect(list.map(i => i.type)).toEqual(Array(8).fill('gb200'));
    const before = compute(list, CAT, feed);
    expect(before).toMatchObject({gpus: 576, it: 1000});
    expect(before.liqHeat).toBeCloseTo(850);
    expect(before.airHeat).toBeCloseTo(150);
    expect(blockingReasons(list, CAT, feed).map(r => r.kind).sort()).toEqual(['air', 'dist', 'liquid', 'network']);
    const [fix] = planRepair(list, CAT, feed, new Set(list.map(i => keyOf(i.x, i.z))), GRID)!;
    expect(fix).toMatchObject({passes: true, remove: [], utility: null});
    expect(Object.fromEntries(addCounts(fix))).toEqual({rpp: 2, cdu: 2, crah: 2, ib: 2});
    const repaired = [...list, ...fix.add];
    expect(blockingReasons(repaired, CAT, feed)).toEqual([]);
    expect(compute(repaired, CAT, feed)).toMatchObject({gpus: 576, it: 1028});
    expect(singlePointsOfFailure(repaired, CAT, feed)).toHaveLength(8);
  });
});

describe('docs/examples.md', () => {
  it('is what the generator writes today (run npm run examples after changing an example)', async () => {
    const {DOC_PATH, buildDoc} = await import('../scripts/examples-doc.ts');
    expect(readFileSync(DOC_PATH, 'utf8')).toBe(buildDoc());
  });
});

describe('published walkthroughs', () => {
  for (const guide of ['aisle-inspection', 'equipment-assumptions', 'ethernet-comparison', 'fabric-traffic', 'rack-inspector', 'service-networks', 'workload-planning', 'workload-trace']){
    it(guide + ' uses the same valid, current layouts in both languages', () => {
      const hashes = guideLayouts(guide, 'en');
      expect(hashes).toHaveLength(guide === 'fabric-traffic' ? 2 : 1);
      expect(guideLayouts(guide, 'zh')).toEqual(hashes);
      for (const hash of hashes){
        const hall = decodeLayout(hash, CAT, GRID);
        if (!hall) throw new Error(guide + ': cannot open ' + hash);
        expect(hall.warnings, hash).toEqual([]);
        expect(hall.list.length).toBeGreaterThan(0);
        for (const item of toItems(hall.list)) expect(item.widthCells ?? 1, item.type).toBe(newWidth(item.type));
        expect('#' + encodeLayout(hall)).toBe(hash);
      }
    });
  }

  it('links the demo and launch copy to the tested broken and redundant halls', () => {
    const broken = '#' + encodeLayout(byId('broken').layout);
    const redundant = '#' + encodeLayout(byId('n1').layout);
    expect(guideLayouts('launch-copy', 'en')).toEqual([broken, broken]);
    expect(guideLayouts('launch-copy', 'zh')).toEqual([broken, broken, redundant]);
  });
});
