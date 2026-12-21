import {expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {toItems} from '../src/edit.ts';
import {displayValue, trialCatalog, trialFields, trialReading, type TrialDraft} from '../src/equipment-trial.ts';
import {PRESETS} from '../src/layout.ts';

const items = toItems(PRESETS.gb200.list);
const energy = {price: .1, load: .8}, costs = {years: 5, maint: .04};
function run(draft: TrialDraft){
  const {trial} = trialCatalog(items, CAT, draft);
  return trialReading(items, trial!, 2, energy, costs);
}

it('scopes changes to existing capacity fields without writing to the catalog or layout', () => {
  const saved = structuredClone({items, CAT});
  expect(trialFields(CAT.cdu)).toEqual(['liqCool', 'ovh', 'cap']);
  const {trial, edits, counts} = trialCatalog(items, CAT, {gb200: {kw: '150', liq: '90', ports: '8'}, cdu: {cap: '.5', kw: '2'}});
  expect(counts.get('gb200')).toBe(8);
  expect(edits.map(e => e.field)).toEqual(['kw', 'liq', 'cap']);
  expect(trial!.gb200).toEqual({...CAT.gb200, kw: 150, liq: .9});
  expect(trial!.cdu).toEqual({...CAT.cdu, cap: .5});
  expect(trial!.rpp).toBe(CAT.rpp);
  expect({items, CAT}).toEqual(saved);
});

it('round trips every catalog value in display units and treats equivalent numeric input as unchanged', () => {
  for (const d of Object.values(CAT)){
    const fields = Object.fromEntries(trialFields(d).map(f => [f, String(displayValue(d, f))]));
    expect(trialCatalog(items, CAT, {[d.id]: fields}).edits).toEqual([]);
  }
  expect(trialCatalog(items, CAT, {gb200: {liq: '85.00', cap: '3.0'}}).edits).toEqual([]);
});

it('includes auxiliary power, electricity and annual maintenance in the comparison', () => {
  const base = run({}), user = run({gb200: {cap: '3.5'}, cdu: {ovh: '0'}});
  expect(base.totals.facility).toBeCloseTo(1242.8);
  expect(user.totals.facility).toBeCloseTo(1218.8);
  expect(user.annual.cost - base.annual.cost).toBeCloseTo(-24 * 8760 * .1);
  expect(user.total - base.total).toBeCloseTo(4e6 * 1.2 - 24 * 8760 * .1 * 5);
});

it('detects a local CDU overload and respects a reassigned coolant supply even with spare capacity', () => {
  const draft = {gb200: {kw: '150'}};
  expect(run({}).reasons).toEqual([]);
  const {totals, reasons} = run(draft);
  expect(totals.it).toBe(1228);
  expect(totals.liqHeat).toBeCloseTo(1020);
  expect(totals.liqCap).toBe(1600);
  expect(totals.blocking).toBe(false);
  expect(reasons).toMatchObject([{kind: 'overload', item: {type: 'cdu', x: 5, z: 5}}]);
  const balanced = structuredClone(items);
  balanced[7].feeds = {coolantSource: [4, 5]};
  expect(trialReading(balanced, trialCatalog(balanced, CAT, draft).trial!, 2, energy, costs).reasons).toEqual([]);
  expect(run({...draft, cdu: {liqCool: '892.5'}}).reasons).toEqual([]);
});

it('covers the five hall limits and splits heat between liquid and air at the endpoints', () => {
  const high = run({gb200: {kw: '225', gpus: '80'}, ib: {ports: '300'}, cdu: {liqCool: '300'}, rpp: {dist: '700'}, crah: {airCool: '90'}});
  expect(high.reasons.map(r => r.kind)).toEqual(['dist', 'liquid', 'air', 'network', 'utility']);
  expect(run({gb200: {liq: '0'}}).totals.liqHeat).toBe(0);
  expect(run({gb200: {liq: '100'}}).totals.airHeat).toBe(28);
});

it('suppresses partial estimates for invalid active edits only', () => {
  for (const raw of ['', ' ', 'NaN', 'Infinity', '0x10', '1e9', '-1', '0', '1000001', '.0000001']){
    expect(trialCatalog(items, CAT, {gb200: {kw: raw, cap: '0'}}).trial, raw).toBeNull();
  }
  for (const draft of [{gb200: {gpus: '1.2'}}, {ib: {ports: '0'}}, {gb200: {liq: '100.01'}}, {cdu: {ovh: '-1'}}]){
    expect(trialCatalog(items, CAT, draft).trial).toBeNull();
  }
  const draft = {stor: {kw: ''}, gb200: {cap: '0'}};
  const partial = trialCatalog(items, CAT, draft);
  expect(partial.edits.at(-1)).toMatchObject({value: null, count: 0});
  expect(partial.trial!.gb200.cap).toBe(0);
  expect(trialCatalog([...items, {type: 'stor', x: 2, z: 1}], CAT, draft).trial).toBeNull();
});
