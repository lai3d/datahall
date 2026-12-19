// Pure editing helpers: cells for row placement, layout comparison, undo history. No DOM or three dependency
import {sameFabric} from './fabric.ts';
import {cellKeys, fits, GRID, newWidth, occupiedCells} from './grid.ts';
import type {Entry, EntryProps, Feeds, Item, Layout, Pos} from './types.ts';

const range = (a: number, b: number): number[] => Array.from({length: Math.abs(b - a) + 1}, (_, i) => a + i * Math.sign(b - a || 1));

// A straight line from a to b: along the axis with the larger cell difference (same row or same column); on a tie, along the row (x)
export function lineCells(a: Pos, b: Pos): Pos[]{
  if (Math.abs(b.x - a.x) >= Math.abs(b.z - a.z)) return range(a.x, b.x).map(x => ({x, z: a.z}));
  return range(a.z, b.z).map(z => ({x: a.x, z}));
}

// Layout snapshot entry: [type, x, z] or [type, x, z, props], props = {feeds?, phase?, widthCells?}
//   feeds: manually assigned supply equipment (supplyLinks in grid.ts); phase: deployment phase, written only when greater than 1 (growth.ts)
// On 2026-09-17 a format with feeds ({coolantSource, powerFeed}) directly as the 4th element was briefly released; localStorage may still hold it, so reading stays compatible
export function entryProps(entry: Entry): EntryProps{
  const p = entry[3];
  if (!p) return {};
  return 'coolantSource' in p || 'powerFeed' in p ? {feeds: p as Feeds} : p as EntryProps;
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// Snapshot entry → device object used for computation {type, x, z, feeds?, phase?} (deep copy)
export function toItem(entry: Entry): Item{
  const [type, x, z] = entry, {feeds, phase, widthCells} = entryProps(entry);
  const it: Item = {type, x, z};
  if (feeds) it.feeds = clone(feeds);
  if (phase && phase > 1) it.phase = phase;
  if (widthCells) it.widthCells = widthCells;
  return it;
}
export const toItems = (list: Entry[]): Item[] => list.map(toItem);
// Device object → snapshot entry (deep copy)
export function toEntry(it: Item): Entry{
  const props: EntryProps = {};
  if (it.feeds) props.feeds = clone(it.feeds);
  if (it.phase && it.phase > 1) props.phase = it.phase;
  if (it.widthCells) props.widthCells = it.widthCells;
  return Object.keys(props).length ? [it.type, it.x, it.z, props] : [it.type, it.x, it.z];
}

// Preview and commit must reserve the same cells, including earlier racks in this row.
export function placementCells(cells: Pos[], type: string, items: Iterable<Item>): Pos[]{
  const taken = occupiedCells(items), widthCells = newWidth(type);
  // Each horizontal pair must lie between the endpoints, even when drawing right to left.
  if (widthCells === 2 && cells.length > 1 && cells[0].z === cells[1].z){
    cells = cells[0].x > cells[1].x ? cells.slice(1) : cells.slice(0, -1);
  }
  return cells.filter(c => {
    const rack = {...c, widthCells};
    if (!fits(rack, taken, GRID)) return false;
    for (const k of cellKeys(rack)) taken.add(k);
    return true;
  });
}

// Whether layouts are equal, regardless of device order
const canonical = (p: Layout): string => JSON.stringify([p.u, p.list.map(e => JSON.stringify(toEntry(toItem(e)))).sort()]);
export const sameLayout = (a: Layout, b: Layout): boolean => sameFabric(a.fabric, b.fabric) && canonical(a) === canonical(b);

// Move the same edit between stacks so undo and redo restore exactly the fields that edit changed.
export interface History<T>{
  record(edit: T): void;
  undo(): T | null;
  redo(): T | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}
export function createHistory<T>(limit = 100): History<T>{
  const past: T[] = [], future: T[] = [];
  function move(from: T[], to: T[]): T | null{
    if (!from.length) return null;
    const edit = from.pop()!;
    to.push(edit);
    return edit;
  }
  return {
    record(edit){ past.push(edit); if (past.length > limit) past.shift(); future.length = 0; },
    undo: () => move(past, future),
    redo: () => move(future, past),
    get canUndo(){ return past.length > 0; },
    get canRedo(){ return future.length > 0; },
  };
}
