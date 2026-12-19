// The catalog is the single source of truth, and every figure in it must say where it comes from
import {describe, expect, it} from 'vitest';
import Ajv2020 from 'ajv/dist/2020.js';
import {readFileSync} from 'node:fs';
import {CABLES, CAT, CATALOG, CATALOG_VERSION} from '../src/catalog.ts';
import type {ItemField, RangeField} from '../src/types.ts';

const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

describe('catalog', () => {
  it('data version is the newest checked date of its sources', () => {
    type Sourced = {sources: {checked: string}[]};
    const cat = json('../../spec/catalog.json') as {version: string; items: Sourced[]; cables: Sourced[]};
    const newest = [...cat.items, ...cat.cables].flatMap(t => t.sources.map(s => s.checked)).sort().at(-1);
    expect(cat.version).toBe(newest);
    expect(CATALOG_VERSION).toBe(cat.version);
  });

  it('matches spec/catalog.schema.json', () => {
    const validate = new Ajv2020({allErrors: true}).compile(json('../../spec/catalog.schema.json'));
    expect(validate(json('../../spec/catalog.json')), JSON.stringify(validate.errors, null, 1)).toBe(true);
  });

  // Figures the capacity model and the price estimate use; each one needs at least one source
  const FIELDS: ItemField[] = ['kw', 'gpus', 'liq', 'liqCool', 'airCool', 'dist', 'ports', 'ovh', 'cap', 'radix', 'portGbps', 'fabric', 'nics', 'rails', 'planes', 'nicGbps', 'parts', 'referenceSpines', 'spectrumx'];
  for (const t of CATALOG){
    it(`${t.id}: every figure is backed by a source`, () => {
      const backed = new Set(t.sources.flatMap(s => s.supports));
      for (const f of FIELDS) if (t[f] !== undefined) expect(backed.has(f), `${t.id}.${f}`).toBe(true);
      for (const s of t.sources) for (const f of s.supports) expect(t[f as ItemField], `${t.id}: source "${s.title}" supports missing field ${f}`).not.toBeUndefined();
    });

    it(`${t.id}: simulation values fall inside the ranges the sources give`, () => {
      for (const [f, [lo, hi]] of Object.entries(t.ranges ?? {}) as [RangeField, [number, number]][]){
        expect(lo, `${t.id}.${f} range`).toBeLessThanOrEqual(hi);
        expect(t[f], `${t.id}.${f}`).toBeGreaterThanOrEqual(lo);
        expect(t[f], `${t.id}.${f}`).toBeLessThanOrEqual(hi);
      }
    });
  }

  // Keep the conversions in docs/catalog-review-2026-12-18.md in sync with the per-placement values.
  it('converts equipment inputs to rack and cooling unit totals', () => {
    expect(CAT.stor.kw).toBe(Math.round(7 * 2.5 + 2 * 0.31));
    expect(CAT.cdu.ovh).toBeCloseTo(CAT.cdu.liqCool! * 9 / 600);
    expect(CAT.crah.airCool).toBe(2 * 60);
    expect(CAT.crah.ovh).toBeCloseTo(2 * 3.3 + 2.4);
    const kw = Math.sqrt(3) * 415 * 1200 * 0.95 / 1000;
    expect(CAT.rpp.dist).toBe(Math.round(kw / 100) * 100);
  });

  it('expresses the in-row price range in millions of dollars for a pair', () => {
    const [low, high] = CAT.crah.ranges!.cap!;
    expect(low * 1e6).toBeCloseTo(Math.round(2 * 28179.99));
    expect(high * 1e6).toBeCloseTo(2 * 43775);
  });

  it('keeps the MI355X rack estimate within its CDU rating and includes server costs', () => {
    const rack = CAT.mi355;
    expect(rack.gpus).toBe(8 * 8);
    expect(rack.kw! * rack.liq!).toBeCloseTo(96);
    expect(rack.kw! * rack.liq!).toBeLessThanOrEqual(100);
    expect(rack.cap).toBeCloseTo((64 * 27500 + 8 * 80000) / 1e6);
  });

  it('allocates CloudMatrix system figures over compute racks only', () => {
    const rack = CAT.cm384;
    expect(rack.gpus! * 12).toBe(384);
    expect(rack.kw).toBe(Math.round(559 / 12));
    expect(rack.cap).toBe(Math.round(800 / 12) / 100);
  });

  it('counts twin-port optics by OSFP cage and budgets active cables once', () => {
    const switches = CAT.ib.parts![0]!.n;
    const cages = switches * 72;
    expect(CAT.ib.ports).toBe(cages * 2);
    expect(CAT.ib.kw).toBe(switches * 7);
    expect(CAT.ib.liq).toBe(0);
    expect(CAT.ib.cap).toBe(Math.round((switches * 119450 + cages * 3067) / 10000) / 100);
  });

  it('counts scale-out ports per compute tray and keeps management switches separate', () => {
    for (const id of ['gb300', 'vr200']){
      const t = CAT[id], trays = t.parts!.find(p => p.kind === 'compute')!.n;
      expect(t.nicGbps).toBe(800);
      expect(t.nics).toBe(trays * (id === 'gb300' ? 4 : 8));
      expect(t.rails).toBe(4 * (t.planes ?? 1));
      expect(t.referenceSpines!.radix).toBe(CAT.ib.radix);
      expect(t.ports).toBeUndefined();
    }
  });

  // Back-end fabric: every GPU rack says whether its fabric is modeled; a modeled one needs its NIC figures and a switch at its speed
  it('GPU racks declare their back-end fabric', () => {
    const sw = CATALOG.filter(t => t.radix && !t.fabric);
    expect(sw.length).toBe(1);
    for (const t of CATALOG.filter(t => t.gpus)){
      expect(t.fabric, t.id).toBeDefined();
      if (t.fabric !== 'x800') continue;
      expect(t.nics && t.rails && t.nicGbps, t.id).toBeTruthy();
      expect(t.nicGbps, t.id).toBe(sw[0]!.portGbps);
      expect((t.nics ?? 0) % (t.planes ?? 1), `${t.id} NICs split evenly over planes`).toBe(0);
      expect((t.rails ?? 0) % (t.planes ?? 1), `${t.id} rails split evenly over planes`).toBe(0);
      expect((t.nics ?? 0) % (t.rails ?? 1), `${t.id} NICs split evenly over rails`).toBe(0);
    }
    for (const t of CATALOG.filter(t => !t.gpus && !t.radix)) expect(t.fabric, t.id).toBeUndefined();
  });

  // One switch rack per network and speed, and every Spectrum-X design matches its switch and splits evenly
  it('Spectrum-X designs match the Ethernet switch rack', () => {
    const eth = CATALOG.filter(t => t.fabric === 'spectrumx');
    expect(eth.map(t => t.id)).toEqual(['sx', 'sx6']);
    expect(new Set(eth.map(t => t.portGbps)).size).toBe(eth.length);
    for (const sw of eth){
      expect(sw.gpus).toBeUndefined();
      expect(sw.ports! % sw.radix!).toBe(0);
    }
    const racks = CATALOG.filter(t => t.spectrumx);
    expect(racks.map(t => t.id)).toEqual(['gb300', 'vr200']);
    for (const t of racks){
      const f = t.spectrumx!, planes = f.planes ?? 1;
      const sw = eth.find(sw => sw.portGbps === f.nicGbps)!;
      expect(t.gpus, t.id).toBeDefined();
      expect(f.nicGbps, t.id).toBe(sw.portGbps);
      expect(f.nics % planes, t.id).toBe(0);
      expect(f.rails % planes, t.id).toBe(0);
      expect(f.nics % f.rails, t.id).toBe(0);
      expect(f.referenceSpines?.radix, t.id).toBe(sw.radix);
      // Both configurations preserve aggregate NIC bandwidth
      expect(f.nics * f.nicGbps, t.id).toBe(t.nics! * t.nicGbps!);
      // A leaf serves whole racks of one rail and keeps as many uplinks free
      const perRackRail = f.nics / f.rails;
      expect(f.leafNics! % perRackRail, t.id).toBe(0);
      expect(f.leafNics! * 2, t.id).toBeLessThanOrEqual(sw.radix!);
    }
  });

  it('sizes the Ethernet rack from four SN5610 switches with optics', () => {
    const [part] = CAT.sx.parts!;
    expect(part!.kind).toBe('ethswitch');
    expect(CAT.sx.radix).toBe(64 * 2);
    expect(CAT.sx.ports).toBe(part!.n * 128);
    expect(CAT.sx.kw).toBeCloseTo(Math.round(part!.n * 2.08 * 10) / 10);
    expect(CAT.sx.liq).toBe(0);
  });

  it('sizes the 800G rack at the eight-switch reference maximum', () => {
    expect(CAT.sx6.parts).toEqual([{kind: 'ethswitch', n: 8, u: 3, ports: 128}]);
    expect(CAT.sx6).toMatchObject({ports: 8 * 128, radix: 128, portGbps: 800, liq: 0, kw: 31.5, cap: 1.71});
  });

  it('cable classes are sourced and ordered by reach', () => {
    for (const c of CABLES){
      expect(c.sources.some(s => s.supports.includes('maxM')), c.id).toBe(true);
      for (const s of c.sources) for (const f of s.supports) expect(f, `${c.id}: ${s.title}`).toBe('maxM');
    }
    for (const g of new Set(CABLES.map(c => c.gbps))){
      const reach = CABLES.filter(c => c.gbps === g).map(c => c.maxM);
      expect(reach).toEqual([...reach].sort((a, b) => a - b));
    }
  });

  // The parts add up to the rack's own figures, so the details panel and the 3D front cannot disagree with the capacity model
  it('rack parts add up to the GPU and port counts', () => {
    for (const t of CATALOG.filter(t => t.parts)){
      const gpus = t.parts!.reduce((n, p) => n + p.n * (p.gpus ?? 0), 0);
      if (t.gpus) expect(gpus, t.id).toBe(t.gpus);
      const ports = t.parts!.reduce((n, p) => n + p.n * (p.ports ?? 0), 0);
      if (ports) expect(ports, t.id).toBe(t.ports);
    }
  });
});
