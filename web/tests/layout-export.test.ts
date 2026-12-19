import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import {buildLayout, layoutToText} from '../src/layout-export.ts';
import {buildUsda} from '../src/usd-export.ts';
import {importUsda} from '../src/usd-import.ts';
import {CAT, CATALOG} from '../src/catalog.ts';
import {GRID} from '../src/grid.ts';
import type {Entry, Layout} from '../src/types.ts';
import {PRESETS} from '../src/layout.ts';
import {readSample} from '../scripts/sample.ts';

const META = {date: '2026-09-17'};
const schema = JSON.parse(readFileSync(new URL('../../spec/layout.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({allErrors: true, strict: true}).compile(schema);
const toItems = (list: Entry[]) => list.map(([type, x, z]) => ({type, x, z}));

describe('buildLayout', () => {
  it.each([...Object.entries(PRESETS), ['every device type once', {u: 10, list: CATALOG.map((t, i): Entry => [t.id, i, 9])}] as [string, Layout]])(
    '%s conforms to spec/layout.schema.json', (name, p) => {
      const layout = buildLayout(toItems(p.list), CAT, p.u, GRID, META);
      expect(validate(layout), JSON.stringify(validate.errors)).toBe(true);
      expect(layout.equipment.length).toBe(p.list.length);
    });

  it('sample: topology matches the relationships in the USD export exactly', () => {
    const {u, list} = importUsda(readSample(), CAT, GRID);
    const layout = buildLayout(toItems(list), CAT, u, GRID, META);
    const usda = buildUsda(toItems(list), CAT, u, GRID, META);
    for (const e of layout.equipment){
      const block = usda.slice(usda.indexOf(`def Xform "${e.name}"`));
      const body = block.slice(0, block.indexOf('\n        }'));
      const rel = (name: string) => body.match(new RegExp(`rel dchall:${name} = </DataHall/Equipment/(\\w+)>`))?.[1] || '';
      expect([e.name, e.powerFeed, e.coolantSource]).toEqual([e.name, rel('powerFeed'), rel('coolantSource')]);
    }
    expect(layout.equipment.filter(e => e.coolantSource).length).toBeGreaterThan(0);
  });

  it('catalog lists only the device types used, with parameters from catalog.json', () => {
    const layout = buildLayout(toItems([['vr200', 0, 0], ['cdu', 1, 0], ['vr200', 2, 0]]), CAT, 5, GRID, META);
    expect(layout.catalog.map(c => c.id)).toEqual(['vr200', 'cdu']);
    expect(layout.catalog[0]).toMatchObject({name: 'Vera Rubin NVL72', category: 'gpu', powerKw: 187, gpuCount: 72, liquidFraction: 0.96, heightM: 2.3, roadmap: false});
    expect(layout.catalog[1]).toMatchObject({liquidCoolingKw: 800, overheadKw: 12, powerKw: 0, liquidFraction: 0});
    expect(layout.equipment[0]).toEqual({name: 'R01_C01', type: 'vr200', column: 0, row: 0, phase: 1, powerFeed: '', coolantSource: 'R01_C02'});
  });

  it('skips types missing from the catalog; throws without a date; text ends with a newline', () => {
    const layout = buildLayout(toItems([['nope', 0, 0], ['rpp', 1, 1]]), CAT, 2, GRID, META);
    expect(layout.equipment.map(e => e.type)).toEqual(['rpp']);
    // @ts-expect-error missing meta must also throw at runtime
    expect(() => buildLayout([], CAT, 2, GRID)).toThrow(/meta.date/);
    expect(layoutToText(layout).endsWith('}\n')).toBe(true);
  });
});

describe('provenance', () => {
  it('layout.json records the catalog and model versions', async () => {
    const {CATALOG_VERSION} = await import('../src/catalog.ts');
    const {MODEL_VERSION} = await import('../src/sim.ts');
    const layout = buildLayout(toItems([['gb200', 0, 0]]), CAT, 2, GRID, {date: '2026-09-18'});
    expect(layout).toMatchObject({catalogVersion: CATALOG_VERSION, modelVersion: MODEL_VERSION, version: 1});
  });
});

describe('Quantum-X800 export', () => {
  const items = toItems([['gb300', 2, 3], ['ib', 3, 5], ['ib', 4, 5], ['ib', 5, 5]]);
  it('includes the entire plan, including a later-phase spine and all parallel cables', () => {
    const placed = items.map((it, i) => ({...it, phase: i === 3 ? 2 : 1}));
    const layout = buildLayout(placed, CAT, 2, GRID, META);
    expect(validate(layout), JSON.stringify(validate.errors)).toBe(true);
    const {planes, cables, beyond, unplaced} = layout.fabric!;
    expect(planes).toHaveLength(1);
    const [p] = planes;
    expect(p).toMatchObject({type: 'gb300', number: 1});
    expect(p.switches.map(s => [s.rack, s.slot])).toEqual([
      ['R06_C04', 1], ['R06_C04', 2], ['R06_C05', 1], ['R06_C05', 2], ['R06_C06', 1],
    ]);
    expect(p.access).toEqual([0, 1, 2, 3].map(leaf => ({rack: 'R04_C03', leaf, count: 18})));
    expect(p.trunks).toEqual([0, 1, 2, 3].map(from => ({from, to: 4, count: 18})));
    expect([beyond, unplaced]).toEqual([0, 0]);
    expect(cables.reduce((sum, c) => sum + c.count, 0)).toBe(144);
  });

  it('keeps unplaced endpoints addressable but excludes them from the cable bill', () => {
    const layout = buildLayout(items.slice(0, 3), CAT, 2, GRID, META);
    expect(validate(layout)).toBe(true);
    const f = layout.fabric!;
    const spine = f.planes[0].switches[4];
    expect(spine).toEqual({role: 'spine', number: 1, rack: '', slot: 0});
    expect(f.unplaced).toBe(72);
    expect(f.cables.reduce((sum, c) => sum + c.count, 0)).toBe(72);
    spine.slot = 1;
    expect(validate(layout)).toBe(false);
  });

  it('round-trips non-default options and a single tier without trusting imported wiring', () => {
    const fabric = {railOptimized: false, oversubscription: 3};
    const usd = buildUsda(items, CAT, 2, GRID, {...META, fabric});
    expect(usd).toContain('int3[] dchall:trunkLinks = []');
    const result = importUsda(usd.replace('switchSlots = [1]', 'switchSlots = [99]'), CAT, GRID);
    expect(result.fabric).toEqual({...fabric, network: 'x800'});
    const layout = buildLayout(toItems(result.list), CAT, 2, GRID, {...META, fabric: result.fabric});
    expect(layout.fabric).toMatchObject({...fabric, planes: [{switches: [{slot: 1}], trunks: []}]});
    expect(validate(layout)).toBe(true);
    const bad = importUsda(usd.replace('fabricOversubscription = 3', 'fabricOversubscription = 99'), CAT, GRID);
    expect(bad.fabric).toBeUndefined();
    expect(bad.warnings).toHaveLength(1);
  });

  it('round-trips both Ethernet speeds with independent slots through USD and layout.json', () => {
    const fabric = {railOptimized: true, oversubscription: 1, network: 'spectrumx' as const};
    const list = toItems([['gb300', 0, 0], ['vr200', 1, 0], ['sx', 0, 2], ['sx6', 1, 2]]);
    const layout = buildLayout(list, CAT, 5, GRID, {...META, fabric});
    expect(validate(layout), JSON.stringify(validate.errors)).toBe(true);
    const planes = layout.fabric!.planes;
    expect(planes.flatMap(p => p.switches.filter(s => s.rack && p.type === 'vr200').map(s => [s.rack, s.slot])))
      .toEqual(Array.from({length: 8}, (_, i) => ['R03_C02', i + 1]));
    const parsed = importUsda(buildUsda(list, CAT, 5, GRID, {...META, fabric}), CAT, GRID);
    expect(parsed.warnings).toEqual([]);
    expect(buildLayout(toItems(parsed.list), CAT, parsed.u, GRID, {...META, fabric: parsed.fabric})).toEqual(layout);
    planes[0].switches[0].slot = 5;
    expect(validate(layout)).toBe(false);
    planes[0].switches[0].slot = 1;
    layout.fabric!.network = 'x800';
    expect(validate(layout)).toBe(false);
  });

  it('exports a Spectrum-X plan with four switches per rack and reads the network back', () => {
    const fabric = {railOptimized: true, oversubscription: 1, network: 'spectrumx' as const};
    const eth = toItems([['gb300', 2, 3], ['gb300', 3, 3], ['sx', 3, 5], ['sx', 4, 5], ['sx', 5, 5], ['ib', 6, 5]]);
    const layout = buildLayout(eth, CAT, 2, GRID, {...META, fabric});
    expect(validate(layout), JSON.stringify(validate.errors)).toBe(true);
    const f = layout.fabric!;
    expect(f.network).toBe('spectrumx');
    // Two planes of four leaves and two spines: 12 switches in three racks, none in the IB rack
    expect(f.planes.map(p => [p.type, p.number, p.switches.length])).toEqual([['gb300', 1, 6], ['gb300', 2, 6]]);
    expect(f.planes.flatMap(p => p.switches.map(s => `${s.rack}/${s.slot}`))).toEqual(
      ['R06_C04', 'R06_C05', 'R06_C06'].flatMap(r => [1, 2, 3, 4].map(s => `${r}/${s}`)));
    expect(f.unplaced).toBe(0);
    expect(f.cables.map(c => c.id)).toEqual(expect.arrayContaining(['dac', 'sr4']));
    // 144 NIC links per rack and as many uplinks, at 400G
    expect(f.cables.reduce((sum, c) => sum + c.count, 0) + f.beyond).toBe(2 * 144 * 2);
    const usd = buildUsda(eth, CAT, 2, GRID, {...META, fabric});
    expect(usd).toContain('token dchall:fabricNetwork = "spectrumx"');
    expect(importUsda(usd, CAT, GRID).fabric).toEqual(fabric);
    expect(importUsda(usd.replace('"spectrumx"', '"token-ring"'), CAT, GRID).fabric).toBeUndefined();
    // A file from before the attribute existed means InfiniBand
    const old = buildUsda(items, CAT, 2, GRID, META).replace(/ *token dchall:fabricNetwork = "x800"\n/, '');
    expect(old).not.toContain('fabricNetwork');
    expect(importUsda(old, CAT, GRID).fabric?.network).toBe('x800');
  });

  it('omits fabric for unsupported rack types and accepts older layouts', () => {
    const legacy = toItems([['gb200', 0, 0]]);
    expect(layoutToText(buildLayout(legacy, CAT, 2, GRID, META))).not.toContain('"fabric"');
    expect(buildUsda(legacy, CAT, 2, GRID, META)).not.toContain('def Scope "Fabric"');
    const layout = buildLayout(items, CAT, 2, GRID, META);
    delete layout.fabric;
    expect(validate(layout)).toBe(true);
  });
});
