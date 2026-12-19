import {describe, expect, it} from 'vitest';
import {encodeLayout, decodeLayout} from '../src/share-link.ts';
import {CAT, CATALOG} from '../src/catalog.ts';
import {GRID} from '../src/grid.ts';
import {sameLayout} from '../src/edit.ts';
import {DEFAULT_FABRIC, OVERSUBSCRIPTION} from '../src/fabric.ts';
import {parseSavedLayout, PRESETS} from '../src/layout.ts';
import type {Entry, Layout} from '../src/types.ts';
import {setLang} from '../src/i18n.ts';

// Asserts Chinese messages here; English is covered in i18n.test.ts
setLang('zh');

const sortCells = (list: Entry[]) => [...list].sort((a, b) => (a[1] - b[1]) || (a[2] - b[2]));

describe('encodeLayout / decodeLayout', () => {
  it.each([...Object.entries(PRESETS).filter(([k]) => k !== 'empty'), ['every device type once', {u: 10, list: CATALOG.map((t, i): Entry => [t.id, i, 9])} as Layout]])(
    '%s: encode then decode yields the same layout without URL escaping', (name, p) => {
      const hash = encodeLayout(p);
      expect(hash).toMatch(/^layout=1,/);
      expect(encodeURI(hash)).toBe(hash);
      const back = decodeLayout('#' + hash, CAT, GRID)!;
      expect(back.warnings).toEqual([]);
      expect(back.u).toBe(p.u);
      expect(sortCells(back.list)).toEqual(sortCells(p.list));
    });

  it('grouped by type in a readable format', () => {
    expect(encodeLayout({u: 5, list: [['vr200', 3, 3], ['cdu', 3, 5], ['vr200', 4, 3]]})).toBe('layout=1,5,vr200:3.3-4.3,cdu:3.5');
  });

  it('GB200 preset link is short enough to share', () => {
    expect(encodeLayout(PRESETS.gb200).length).toBeLessThan(160);
  });

  it('empty hall encodes as empty; returns null without a layout parameter; fractional utility power is kept', () => {
    expect(encodeLayout({u: 2, list: []})).toBe('');
    expect(decodeLayout('', CAT, GRID)).toBeNull();
    expect(decodeLayout('#other=1', CAT, GRID)).toBeNull();
    expect(decodeLayout('#layout=1,2.5', CAT, GRID)).toEqual({u: 2.5, list: [], warnings: []});
  });

  it('keeps an empty preview and its utility in the URL across reloads', () => {
    const empty = {u: 5, list: []};
    const hash = encodeLayout(empty, true);
    expect(hash).toBe('layout=1,5');
    expect(decodeLayout(hash, CAT, GRID)).toEqual({...empty, warnings: []});
    expect(encodeLayout(empty)).toBe('');
  });

  it('skips invalid content with a warning for each', () => {
    const r = decodeLayout('#layout=1,0,vr200:1.1-1.1-99.0-x.y,nope:0.0,cdu:2.2', CAT, GRID)!;
    expect(r.u).toBe(2);
    expect(r.list).toEqual([['vr200', 1, 1], ['cdu', 2, 2]]);
    expect(r.warnings).toEqual([
      '分享链接里的市电容量无效，按 2 MW 载入。',
      'Vera Rubin NVL72 和其他设备占用同一格（第 2 列第 2 排），已跳过。',
      'Vera Rubin NVL72 的位置（第 100 列第 1 排）超出网格，已跳过。',
      '分享链接里的位置 vr200:x.y 格式不对，已跳过。',
      '分享链接里的设备类型 nope 不在当前目录里，已跳过。',
    ]);
  });

  it('does not load unsupported versions', () => {
    expect(decodeLayout('#layout=6,5,vr200:1.1', CAT, GRID)).toEqual({u: 2, list: [], warnings: ['分享链接的版本 6 不受支持，没有载入布局。']});
  });
});

describe('shared network settings', () => {
  const hall: Layout = {u: 5, list: [
    ['gb300', 2, 3, {phase: 2, feeds: {coolantSource: [3, 5], powerFeed: [4, 5]}}],
    ['cdu', 3, 5], ['rpp', 4, 5],
  ]};
  const groups = '5,gb300:2.3,cdu:3.5,rpp:4.5,@c:2.3_3.5,@p:2.3_4.5,@2:2.3';

  for (const oversubscription of OVERSUBSCRIPTION) for (const railOptimized of [true, false]){
    const fabric = {oversubscription, railOptimized};
    it(`round-trips ${oversubscription}:1, rails ${railOptimized}, with phases and manual feeds`, () => {
      const layout = {...hall, fabric};
      const hash = encodeLayout(layout);
      const original = oversubscription === 1 && railOptimized;
      expect(hash).toBe(original ? 'layout=3,' + groups
        : `layout=4,${groups},@f:${oversubscription}_${railOptimized ? 'rail' : 'plain'}`);
      expect(encodeURI(hash)).toBe(hash);
      const loaded = decodeLayout(hash, CAT, GRID)!;
      expect(loaded.warnings).toEqual([]);
      expect(loaded.fabric ?? DEFAULT_FABRIC).toEqual(fabric);
      expect(sameLayout(hall, loaded)).toBe(original);
      expect(sameLayout(loaded, layout)).toBe(true);
      expect(encodeLayout(loaded)).toBe(hash);
      expect(encodeLayout(parseSavedLayout(JSON.stringify(layout), CAT, GRID)!)).toBe(hash);
    });
  }

  it('normalizes explicit defaults and reads the network group in any position', () => {
    const early = decodeLayout('#layout=4,2,@f:3_plain,gb300:0.0', CAT, GRID)!;
    expect(encodeLayout(early)).toBe('layout=4,2,gb300:0.0,@f:3_plain');
    const defaults = decodeLayout('#layout=4,2,@f:1_rail,gb300:0.0', CAT, GRID)!;
    expect(encodeLayout(defaults)).toBe('layout=1,2,gb300:0.0');
    const legacy = decodeLayout('#layout=3,2,gb300:0.0,@f:3_plain', CAT, GRID)!;
    expect(legacy.fabric).toBeUndefined();
    expect(legacy.warnings).toHaveLength(1);
  });

  it('carries Spectrum-X Ethernet as a third part and leaves Quantum-X800 links as they were', () => {
    const ethernet = decodeLayout('#layout=4,2,gb300:0.0,@f:1_rail_sx', CAT, GRID)!;
    expect(ethernet.warnings).toEqual([]);
    expect(ethernet.fabric).toEqual({oversubscription: 1, railOptimized: true, network: 'spectrumx'});
    expect(encodeLayout(ethernet)).toBe('layout=4,2,gb300:0.0,@f:1_rail_sx');
    expect(encodeLayout({...ethernet, fabric: {oversubscription: 3, railOptimized: false, network: 'spectrumx'}})).toBe('layout=4,2,gb300:0.0,@f:3_plain_sx');
    // The network survives a saved draft, and naming the default network changes nothing
    const saved = parseSavedLayout(JSON.stringify({u: 2, list: [['gb300', 0, 0]], fabric: ethernet.fabric}), CAT, GRID)!;
    expect(encodeLayout(saved)).toBe('layout=4,2,gb300:0.0,@f:1_rail_sx');
    expect(parseSavedLayout(JSON.stringify({u: 2, list: [['gb300', 0, 0]], fabric: {oversubscription: 1, railOptimized: true, network: 'token-ring'}}), CAT, GRID)!.fabric).toBeUndefined();
    expect(encodeLayout({u: 2, list: [['gb300', 0, 0]], fabric: {oversubscription: 1, railOptimized: true, network: 'x800'}})).toBe('layout=1,2,gb300:0.0');
    expect(decodeLayout('#layout=4,2,gb300:0.0,@f:2_rail', CAT, GRID)!.fabric).toEqual({oversubscription: 2, railOptimized: true});
  });

  it.each(['', ',@f:2', ',@f:4_plain', ',@f:0_rail', ',@f:2_auto', ',@f:2_rail:x', ',@f:2_rail_ib', ',@f:2_rail_sx_sx', ',@f:3_rail,@f:1_plain'])(
    'keeps the layout when v4 network data is missing or ambiguous (%s)', suffix => {
      const result = decodeLayout('#layout=4,' + groups + suffix, CAT, GRID)!;
      expect(result.warnings).toEqual(['分享链接中的网络设置缺失、重复或无效，已使用 1:1 收敛比并启用轨道优化。']);
      expect(encodeLayout(result)).toBe('layout=3,' + groups);
    });

  it('keeps a cleared preview reloadable without overwriting a local hall', () => {
    const empty = {u: 2, list: [], fabric: {oversubscription: 2, railOptimized: true}};
    expect(encodeLayout(empty)).toBe('');
    expect(decodeLayout(encodeLayout(empty, true), CAT, GRID)).toEqual({...empty, warnings: []});
  });

  it('ignores corrupt stored settings and only restores the two supported fields', () => {
    const read = (fabric: unknown) => parseSavedLayout(JSON.stringify({...hall, fabric}), CAT, GRID)!;
    for (const invalid of [null, false, {}, {oversubscription: 1, railOptimized: 0}, {oversubscription: '2', railOptimized: true}]){
      expect(read(invalid)).toEqual(hall);
    }
    const fabric = {oversubscription: 2, railOptimized: false};
    expect(read({...fabric, drill: 'fault'})).toEqual({...hall, fabric});
  });
});
