import {expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {drillStep} from '../src/drill.ts';
import {toItems} from '../src/edit.ts';
import {PRESETS} from '../src/layout.ts';
import {blockingReasons} from '../src/redundancy.ts';
import {keyOf} from '../src/grid.ts';

const hall = toItems(PRESETS.gb200.list);
const fail = (key: string) => drillStep(hall, CAT, 2, new Set(), new Set([key]), 'fail');

it('transfers coolant demand and keeps local overloads even when total capacity falls short', () => {
  const step = fail('5,5');
  expect(step.before.pass).toBe(true);
  expect(step.before.spare.liquid).toBe(750);
  expect(step.after.spare.liquid).toBe(-50);
  expect(step.after.pass).toBe(false);
  expect(step.candidates).toEqual([{kind: 'cdu', name: 'R06_C05', key: '4,5', load: 850, capacity: 800}]);
  expect(step.transfers).toHaveLength(1);
  expect(step.transfers[0]).toMatchObject({kind: 'cdu', from: 'R06_C06', to: 'R06_C05', kw: 743.75});
  expect(step.transfers[0].consumers).toHaveLength(7);
});

it('reports all disconnected load after a cascade and reconnects on recovery', () => {
  const first = new Set(['8,5']), both = new Set(['8,5', '9,5']);
  const step = fail('8,5');
  expect(step.after.spare.dist).toBe(-228);
  expect(step.transfers[0]).toMatchObject({kind: 'rpp', from: 'R06_C09', to: 'R06_C10', kw: 653});
  const last = drillStep(hall, CAT, 2, first, both, 'cascade');
  expect(last.before).toEqual(step.after);
  expect(last.transfers[0]).toMatchObject({from: 'R06_C10', to: null, kw: 1028});
  expect(last.candidates).toEqual([]);
  const recover = drillStep(hall, CAT, 2, both, first, 'restore');
  expect(recover.after).toEqual(step.after);
  expect(recover.transfers[0]).toMatchObject({from: null, to: 'R06_C10', kw: 1028});
  expect(recover.candidates).toEqual([]);
  const reset = drillStep(hall, CAT, 2, both, new Set(), 'restoreAll');
  expect(reset.after).toEqual(step.before);
  expect(reset.transfers.reduce((sum, t) => sum + t.kw, 0)).toBe(1028);
  both.clear();
  expect(reset.previousFailures).toEqual(['8,5', '9,5']);
});

it('leaves existing overloads alone and accounts for lost ports and removed switch demand', () => {
  const step = drillStep(hall, CAT, 2, new Set(['5,5']), new Set(['5,5','6,5']), 'fail');
  expect(step.after.spare.network).toBe(-288);
  expect(step.after.spare.dist - step.before.spare.dist).toBe(14);
  expect(step.after.overloads).toHaveLength(1);
  expect(step.candidates).toEqual([]);
  expect(step.transfers).toEqual([]);
  expect(fail('10,5').after.spare.air).toBeCloseTo(-58);
});

it('splits load between surviving units and respects manual feeds on restoration', () => {
  const planned = toItems(PRESETS.gb200n1.list);
  const offline = new Set(['6,5']);
  const step = drillStep(planned, CAT, 2, new Set(), offline, 'fail');
  expect(step.transfers.map(t => [t.to, t.kw])).toEqual([['R06_C03', 212.5], ['R06_C11', 212.5]]);
  expect(step.after.pass).toBe(true);
  expect(step.candidates).toEqual([]);
  planned[0].feeds = {coolantSource: [6, 5]};
  const restored = drillStep(planned, CAT, 2, offline, new Set(), 'restore');
  expect(restored.transfers.find(t => t.consumers.includes('R04_C05'))).toMatchObject({from: 'R06_C03', to: 'R06_C07'});
  expect(planned[0].feeds).toEqual({coolantSource: [6, 5]});
});

it('finds a local overload despite spare hall capacity and follows the live power check', () => {
  const planned = toItems(PRESETS.gb200n1.list);
  for (const i of planned.slice(0, 7)) i.feeds = {coolantSource: [2, 5]};
  planned[7].feeds = {coolantSource: [6, 5]};
  const offline = new Set(['6,5']);
  // Force the eighth rack to fall back to the first CDU on a loss.
  planned[7].x = 1;
  const step = drillStep(planned, CAT, 2, new Set(), offline, 'fail');
  expect(step.before.pass).toBe(true);
  expect(step.after.spare.liquid).toBe(750);
  expect(step.candidates.map(o => o.key)).toEqual(['2,5']);
  expect(step.after.pass).toBe(false);
  for (const preset of Object.values(PRESETS)){
    const list = toItems(preset.list);
    for (const unit of list.filter(i => ['cdu', 'rpp', 'ib', 'crah'].includes(i.type))){
      const step = drillStep(list, CAT, preset.u, new Set(), new Set([keyOf(unit.x, unit.z)]), 'fail');
      expect(step.after.pass).toBe(!blockingReasons(list.filter(i => i !== unit), CAT, preset.u).length);
    }
  }
});

it('advances a three-CDU cascade by one newly overloaded unit per round', () => {
  const planned = toItems(PRESETS.gb200n1.list);
  const cdus = planned.filter(i => i.type === 'cdu');
  planned.push({type: 'gb200', x: 12, z: 3});
  planned.filter(i => i.type === 'gb200').forEach((rack, i) => {
    const source = cdus[Math.floor(i / 4)];
    rack.feeds = {coolantSource: [source.x, source.z]};
  });
  const first = new Set(['2,5']);
  const step = drillStep(planned, CAT, 2, new Set(), first, 'fail');
  expect(step.before.pass).toBe(true);
  expect(step.candidates.map(o => o.key)).toEqual(['6,5']);
  const second = new Set([...first, '6,5']);
  const next = drillStep(planned, CAT, 2, first, second, 'cascade');
  expect(next.candidates.map(o => o.key)).toEqual(['10,5']);
  const last = drillStep(planned, CAT, 2, second, new Set([...second, '10,5']), 'cascade');
  expect(last.transfers[0]).toMatchObject({kw: 956.25, to: null});
  expect(last.candidates).toEqual([]);
});
