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
