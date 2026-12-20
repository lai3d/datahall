import {afterEach, describe, expect, it} from 'vitest';
import en from '../src/locales/en.ts';
import zh from '../src/locales/zh.ts';
import {DEFAULT_LANG, getLang, setLang, tr, loc, catName, catNote} from '../src/i18n.ts';
import {compute} from '../src/sim.ts';
import {supplyLoads, supplyIssues} from '../src/supply.ts';
import {decodeLayout} from '../src/share-link.ts';
import {importUsda, UsdImportError} from '../src/usd-import.ts';
import {CAT, CATALOG} from '../src/catalog.ts';
import {GRID} from '../src/grid.ts';
import {buildCases} from '../scripts/capacity-cases.ts';
import {readFileSync} from 'node:fs';

afterEach(() => setLang(DEFAULT_LANG));

// Call every function message with the same variables to check none is missed (no undefined in the output)
const VARS = {path: 'leaf01 swp3 ↔ spine01 swp1', peers: 'spine01, spine02', repaired: 2, correct: 1, answered: 2, accuracy: 50, skipped: 2, round: 2, rounds: 5, lossless: 5, routed: 15, leaf: 'leaf01', spine: 'spine01', port: 'swp3', leafAs: 65101, spineAs: 65200, prefix: '10.255.1.1/32', spinePrefix: '10.255.2.1/32', up: 7, names: 'leaf01', cmd: 'C', role: 'leaf', from: 'A', to: 'B', switches: 6, hosts: 2, links: 16, cpu: 14, gib: 26, eth: 512, net: 'N', x: 3, z: 4, loc: 'L', n: 2, u: 5, kw: 800, used: 1, total: 2, m: '1.0', need: 'A', cap: 'B', heat: 'C', gpus: 7, ports: 8, facility: 'D', load: 'E', label: 'CDU', pct: 85, file: 'f.usda', reason: 'R', v: 'V', type: 'T', cell: 'T:c', name: 'N', msg: 'M', gw: 16, gd: 10, cx: .6, cz: 1.2, cur: 'K', diffs: 'P', where: 'W', id: 'I', other: 'O', line: 9, c: '"?"', expected: 'X', got: 'Y', open: '(', close: ')', reasons: 'Q', field: 'F', target: 'T', source: 'S', phase: 2, limit: 'L', gap: 7, pue: '1.2', sparks: '1,000', homes: '200', cells: 20, liq: '0.08', air: '0.30', loss: '0.05', airPue: '1.35', liqPue: '1.13', ovh: 12, lo: 190, hi: 230, ranges: 'R', date: '2026-09-18', list: 'L', steps: 'S', racks: 4, asked: '1,000', support: 3, max: 12, done: 'D', oldRacks: 12, oldGpus: '864', cdu: 3, rpp: 3, crah: 2, ib: 3, catalog: 'C', model: 'M', range: 'R', price: 30, loadBand: 20, ovhBand: 25, low: '$1.00M', high: '$2.00M', area: 12, rate: 0.0862, k: 144, gbps: 800, r: 2, leaves: 8, spines: 4, planes: 2, per: 2, placed: 3, rise: 1.2, slack: 0.5, inRack: 1, types: 'T', classes: 'C', rails: 'R', cpus: 2, psus: 6, at: '2026-09-22 15:00', vrf: 'RED'};

describe('message tables', () => {
  it('defaults to English', () => expect(DEFAULT_LANG).toBe('en'));

  it('Chinese and English have the same keys and types', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(typeof zh[k], k).toBe(typeof en[k]);
  });

  it.each([['en', en], ['zh', zh]] as const)('%s function messages do not miss variables', (lang, table) => {
    for (const [k, v] of Object.entries(table)){
      const text = typeof v === 'function' ? (v as (vars: typeof VARS) => string)(VARS) : v;
      expect(text, k).not.toMatch(/undefined|NaN|\[object/);
      expect(text.length, k).toBeGreaterThan(0);
    }
  });

  it('English messages contain no Chinese', () => {
    for (const [k, v] of Object.entries(en)) expect(typeof v === 'function' ? (v as (vars: typeof VARS) => string)(VARS) : v, k).not.toMatch(/[一-鿿]/);
  });

  it('throws on a missing key, does not switch to an unknown language', () => {
    // @ts-expect-error nonexistent key, rejected at compile time
    expect(() => tr('nope')).toThrow(/nope/);
    setLang('fr');
    setLang('constructor');
    expect(getLang()).toBe('en');
  });
});

describe('English output', () => {
  it('positions, singular and plural', () => {
    expect(loc(0, 2)).toBe('column 1, row 3');
    expect(tr('shareCopied', {n: 1})).toBe('Link copied (1 device).');
    expect(tr('overloadMore', {n: 2, label: 'RPP'})).toBe('2 more RPPs are overloaded.');
  });

  it('capacity issues', () => {
    const s = compute([{type: 'gb300', x: 0, z: 0}], CAT, 2);
    expect(s.issues.map(i => i.txt)).toEqual([
      'Not enough power distribution: racks need 140 kW, RPPs can distribute only 0 kW. Add an RPP.',
      'Not enough liquid cooling: 126 kW of heat, CDUs can remove only 0 kW. Add a CDU.',
      'Not enough air cooling: 14 kW of heat, air handlers can remove only 0 kW. Add an in-row cooler.',
      'Not enough back-end network: 72 GPUs, only 0 ports. Add an IB switch rack.',
    ]);
  });

  it('per-device overload', () => {
    const list = [0, 1, 2, 3, 4].map(x => ({type: 'vr200', x, z: 3}));
    list.push({type: 'cdu', x: 0, z: 5}, {type: 'cdu', x: 15, z: 5}, {type: 'rpp', x: 2, z: 5}, {type: 'rpp', x: 3, z: 5});
    const [issue] = supplyIssues(supplyLoads(list, CAT), compute(list, CAT, 5));
    expect(issue.txt).toMatch(/^CDU \(column 1, row 6\) is overloaded: 5 devices assigned, .+ of liquid-cooling heat, but it can remove only 800 kW\./);
  });

  it('share link and import warnings', () => {
    expect(decodeLayout('#layout=1,5,vr200:99.0', CAT, GRID)!.warnings).toEqual(['Vera Rubin NVL72 at column 100, row 1 is outside the grid. Skipped.']);
    expect(() => importUsda('#usda 1.0\ndef Xform "DataHall" {', CAT, GRID)).toThrow(UsdImportError);
    try { importUsda('#usda 1.0\ndef Xform "DataHall" {', CAT, GRID); } catch (e) { expect((e as Error).message).toMatch(/^the file is malformed\. Line \d+: /); }
  });
});

describe('equipment catalog', () => {
  it('every device has an English note, and neither name nor note contains Chinese', () => {
    for (const t of CATALOG){
      expect(t.i18n?.en?.note, t.id).toBeTruthy();
      expect(catName(t), t.id).not.toMatch(/[一-鿿]/);
      expect(catNote(t), t.id).not.toMatch(/[一-鿿]/);
    }
  });

  it('Chinese falls back to the original text', () => {
    setLang('zh');
    expect(catName(CAT.stor)).toBe(CAT.stor.name);
    expect(catNote(CAT.cdu)).toBe(CAT.cdu.note);
  });
});

it('capacity cases stay in Chinese and match spec/capacity-cases.json (Unity compares them verbatim)', () => {
  const cases = buildCases();
  expect(getLang()).toBe('en');
  const file = JSON.parse(readFileSync(new URL('../../spec/capacity-cases.json', import.meta.url), 'utf8'));
  expect(JSON.parse(JSON.stringify(cases))).toEqual(file.cases);
});
