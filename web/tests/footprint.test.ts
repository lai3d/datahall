import {expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {hallCells, largestHall} from '../src/compare.ts';
import {summarize} from '../src/designs.ts';
import {lineCells, placementCells, sameLayout, toEntry, toItem, toItems} from '../src/edit.ts';
import {generateLayout} from '../src/goal.ts';
import {anchorKey, centerX, fits, GRID, nearest, occupiedCells} from '../src/grid.ts';
import {parseSavedLayout} from '../src/layout.ts';
import {buildLayout} from '../src/layout-export.ts';
import {decodeLayout, encodeLayout} from '../src/share-link.ts';
import type {Item, Layout} from '../src/types.ts';
import {buildUsda} from '../src/usd-export.ts';
import {importUsda} from '../src/usd-import.ts';

const wide: Item = {type: 'helios', x: 4, z: 3, widthCells: 2};
const mixed: Layout = {u: 5, list: [
  ['helios', 4, 3, {feeds: {powerFeed: [0, 3]}, phase: 2, widthCells: 2}],
  ['helios', 15, 3], ['rpp', 0, 3], ['rpp', 6, 3],
]};
const meta = {date: '2026-12-19'};

it('checks the whole destination while allowing a drag by one cell over itself', () => {
  const items = [wide, {type: 'ib', x: 7, z: 3}];
  const moving = occupiedCells(items, wide);
  expect(fits({...wide, x: 5}, moving, GRID)).toBe(true);
  expect(fits({...wide, x: 6}, moving, GRID)).toBe(false);
  expect(fits({...wide, x: 15}, moving, GRID)).toBe(false);
  expect(fits({...wide, x: 14}, moving, GRID)).toBe(true);
  expect(anchorKey(new Map([['4,3', wide]]), {x: 5, z: 3})).toBe('4,3');
  expect(placementCells([{x: 5, z: 3}], 'cdu', items)).toEqual([]);
  expect(placementCells([{x: 3, z: 3}], 'helios', items)).toEqual([]);
});

it('packs whole pairs within the selected row in either direction and checks both columns vertically', () => {
  const row = lineCells({x: 1, z: 3}, {x: 9, z: 3});
  expect(placementCells(row, 'helios', [wide]).map(c => c.x)).toEqual([1, 6, 8]);
  expect(placementCells(row.reverse(), 'helios', [wide]).map(c => c.x)).toEqual([8, 6, 2]);
  const column = lineCells({x: 3, z: 2}, {x: 3, z: 4});
  expect(placementCells(column, 'helios', [wide]).map(c => c.z)).toEqual([2, 4]);
});

it('retains old one-cell racks even next to each other or at the right edge', () => {
  const old: Layout = {u: 2, list: [['helios', 14, 0], ['helios', 15, 0]]};
  expect(parseSavedLayout(JSON.stringify(old), CAT, GRID)).toEqual(old);
  expect(encodeLayout(old)).toBe('layout=1,2,helios:14.0-15.0');
  expect(decodeLayout(encodeLayout(old), CAT, GRID)).toEqual({...old, warnings: []});
  expect(sameLayout({u: 2, list: [toEntry(wide)]}, {u: 2, list: [['helios', 4, 3]]})).toBe(false);
});

it('keeps mixed widths with phases, manual feeds and optional fabric settings', () => {
  for (const p of [mixed, {...mixed, fabric: {oversubscription: 2, railOptimized: false} as const}]){
    expect(p.list.map(e => toEntry(toItem(e)))).toEqual(p.list);
    expect(parseSavedLayout(JSON.stringify(p), CAT, GRID)).toEqual(p);
    expect(encodeLayout(p)).toMatch(/^layout=5,5,helios:4.3~2-15.3/);
    expect(decodeLayout(encodeLayout(p), CAT, GRID)).toEqual({...p, warnings: []});
  }
});

it('skips overlaps, unsupported widths and overflow without discarding other devices', () => {
  const link = decodeLayout('layout=5,2,helios:4.3~2-15.1~2,rpp:5.3-6.3-8.3~2', CAT, GRID)!;
  const expected = [toEntry(wide), ['rpp', 6, 3]];
  expect(link.warnings).toHaveLength(3);
  expect(link.list).toEqual(expected);
  const list = [toEntry(wide), ['helios', 15, 1, {widthCells: 2}], ['rpp', 5, 3], ['rpp', 6, 3], ['ib', 8, 3, {widthCells: 2}]];
  expect(parseSavedLayout(JSON.stringify({u: 2, list}), CAT, GRID)?.list).toEqual(expected);
  expect(decodeLayout('layout=5,2,rpp:5.3,helios:4.3~2', CAT, GRID)?.list).toEqual([['rpp', 5, 3]]);
});

it('uses the center of both cells for supply links and USD geometry, keeping the left anchor as the ID', () => {
  expect(centerX(wide)).toBe(4.5);
  expect(nearest(wide, [{x: 2, z: 3}, {x: 6, z: 3}])?.a.x).toBe(6);
  const items = toItems(mixed.list);
  const usd = buildUsda(items, CAT, 5, GRID, meta);
  expect(usd).toContain('double3 xformOp:translate = (-1.8, 1.8, 0.0)');
  expect(usd).toContain('float3 xformOp:scale = (2, 1, 1)');
  expect(importUsda(usd, CAT, GRID)).toEqual({...mixed, skipped: 0, warnings: []});
  const {equipment} = buildLayout(items, CAT, 5, GRID, meta);
  expect(equipment[0]).toMatchObject({name: 'R04_C05', column: 4, widthCells: 2, powerFeed: 'R04_C01', phase: 2});
  expect(equipment[1]).not.toHaveProperty('widthCells');
  expect(importUsda(usd.replace('gridColumn = 6', 'gridColumn = 5'), CAT, GRID).skipped).toBe(1);
  expect(importUsda(usd.replace('widthCells = 2', 'widthCells = 3'), CAT, GRID).skipped).toBe(1);
});

it('reserves support space without counting the second cell as a second GPU rack', () => {
  const goal = generateLayout({type: 'helios', gpus: 720, utility: 10, n1: false}, CAT, GRID)!;
  expect(goal.racks).toBe(10);
  expect(occupiedCells(goal.list).size).toBe(goal.list.length + 10);
  expect(summarize(mixed, CAT, {price: .1, load: .8})).toMatchObject({devices: 4, cells: 5, gpus: 144});
  const hall = largestHall('helios', CAT, 100, GRID);
  expect(hall.limit).toBe('floor');
  expect(hallCells(hall)).toBeLessThanOrEqual(GRID.GW * GRID.GD);
});
