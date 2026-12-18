import {expect, it, vi} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {summarize} from '../src/designs.ts';
import {toItems} from '../src/edit.ts';
import {GRID} from '../src/grid.ts';
import {PRESETS} from '../src/layout.ts';
import {panelFailures, panelSummary} from '../src/panel-analysis.ts';
import {singlePointsOfFailure} from '../src/redundancy.ts';
import {isDone, scenarioContext} from '../src/scenarios.ts';

const energy = {load: .8, price: .1};

it('reuses the same layout across snapshots and recalculates cost and load independently', () => {
  const hall = PRESETS.gb200;
  const first = panelSummary(hall, energy);
  expect(panelSummary(structuredClone(hall), {...energy})).toBe(first);
  const failures = panelFailures(toItems(hall.list), CAT, hall.u);
  expect(panelSummary(hall, {...energy, price: .2}).costUsd).toBeCloseTo(first.costUsd * 2);
  expect(panelSummary(hall, {...energy, load: .5}).energyMWh).toBeLessThan(first.energyMWh);
  expect(panelFailures(toItems(hall.list), CAT, hall.u)).toBe(failures);
});

it('invalidates both results for utility, cell, type, phase and manual feed edits', () => {
  const layout = structuredClone(PRESETS.gb200n1);
  function check(){
    const items = toItems(layout.list);
    const summary = panelSummary(layout, energy);
    const failures = panelFailures(items, CAT, layout.u);
    expect(summary).toEqual(summarize(layout, CAT, energy));
    expect(failures).toEqual(singlePointsOfFailure(items, CAT, layout.u));
    return {summary, failures};
  }
  let previous = check();
  for (const edit of [
    () => layout.u = 5,
    () => layout.list[0][1] = 1,
    () => layout.list[0][0] = 'gb300',
    () => layout.list[0][3] = {phase: 2},
    () => layout.list[0][3] = {phase: 2, feeds: {coolantSource: [2, 5]}},
  ]){
    edit();
    const next = check();
    expect(next.summary).not.toBe(previous.summary);
    expect(next.failures).not.toBe(previous.failures);
    previous = next;
  }
});

it('keeps active scenario failures separate from planned and full-hall results', () => {
  const all = toItems(PRESETS.gb200n1.list);
  const active = all.filter(it => it.x !== 2 || it.z !== 5);
  const check = vi.fn(panelFailures);
  const ctx = scenarioContext(all, active, CAT, 2, true, check);
  expect(isDone('powerOn', ctx, CAT, GRID)).toBe(true);
  expect(isDone('sameFeed', ctx, CAT, GRID)).toBe(false);
  expect(isDone('phases', ctx, CAT, GRID)).toBe(false);
  expect(check).not.toHaveBeenCalled();
  expect(isDone('redundancy', ctx, CAT, GRID)).toBe(false);
  expect(check).toHaveBeenCalledOnce();
  expect(panelFailures(all, CAT, 2)).toEqual([]);
  expect(panelSummary(PRESETS.gb200n1, energy).spof).toBe(0);
});

it('bounds retained results while keeping a frequently used pin', () => {
  const pin = panelSummary(PRESETS.rubin, energy);
  const old = panelSummary({...PRESETS.gb200, u: 6}, energy);
  for (let u = 7; u < 18; u++){
    panelSummary({...PRESETS.gb200, u}, energy);
    expect(panelSummary(PRESETS.rubin, energy)).toBe(pin);
  }
  expect(panelSummary({...PRESETS.gb200, u: 6}, energy)).not.toBe(old);
});
