import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {changeLibrary, copyName, LIBRARY_PREFIX, NAME_LIMIT, readLibrary} from '../src/library.ts';
import {PRESETS} from '../src/layout.ts';
import type {Layout} from '../src/types.ts';

function storage(){
  const data = new Map<string, string>();
  return {
    get length(){ return data.size; },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
}
beforeEach(() => vi.stubGlobal('localStorage', storage()));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function save(name: string, layout = PRESETS.gb200){
  const result = changeLibrary({kind: 'create', name, layout});
  if (!result.ok) throw new Error(result.error);
  return readLibrary().designs.find(d => d.id === result.id)!;
}

describe('local design library', () => {
  it('preserves the utility feed, phases, manual links and independent history across reads', () => {
    const layout: Layout = {u: 5, list: [['vr200', 3, 3, {feeds: {coolantSource: [3, 5], powerFeed: [4, 5]}, phase: 2}], ['cdu', 3, 5], ['rpp', 4, 5]]};
    const design = save('  第一版  ', layout);
    layout.u = 10;
    expect(changeLibrary({kind: 'append', design, layout}).ok).toBe(true);
    const [updated] = readLibrary().designs;
    expect(updated.name).toBe('第一版');
    expect(updated.versions.map(v => v.layout)).toEqual([{...layout, u: 5}, layout]);
    const copy = save('branch', updated.versions[0].layout);
    expect(copy.versions).toHaveLength(1);
    expect(copy.versions[0].layout.u).toBe(5);
    expect(changeLibrary({kind: 'rename', design: updated, name: 'East'}).ok).toBe(true);
    expect(readLibrary().designs.find(d => d.name === 'East')!.versions).toEqual(updated.versions);
    expect(changeLibrary({kind: 'delete', design: copy}).ok).toBe(true);
    expect(readLibrary().designs.map(d => d.id)).toEqual([design.id]);
  });

  it('suggests a unique copy name within the input limit', () => {
    const base = 'A'.repeat(NAME_LIMIT - 5) + '🔵XYZ';
    const design = save(base);
    const copy = save(copyName([design], base));
    expect(copy.name).toBe('A'.repeat(NAME_LIMIT - 5) + ' (2)');
    expect(copyName([design, copy], base)).toBe('A'.repeat(NAME_LIMIT - 5) + ' (3)');
  });

  it('rejects duplicate names and redundant versions without modifying the original', () => {
    const design = save('Base');
    for (const name of [' base ', 'BASE']) expect(changeLibrary({kind: 'create', name, layout: PRESETS.empty}))
      .toEqual({ok: false, error: 'libraryNameTaken'});
    for (const name of ['  ', 'a'.repeat(NAME_LIMIT + 1)]) expect(changeLibrary({kind: 'rename', design, name}))
      .toEqual({ok: false, error: 'libraryInvalidName'});
    const reversed = {...PRESETS.gb200, list: [...PRESETS.gb200.list].reverse()};
    expect(changeLibrary({kind: 'append', design, layout: reversed})).toEqual({ok: false, error: 'libraryUnchanged'});
    expect(readLibrary().designs).toEqual([design]);
  });

  it('does not overwrite malformed entries, the autosave or the pin', () => {
    const broken = ['{', 'null', '{"name":"oops","versions":[]}', ...[
      {u: -1, list: []}, {u: 5, list: [['unknown', 2, 3]]}, {u: 2, list: [['ib', 3, 2, {phase: -1}]]},
    ].map(layout => JSON.stringify({name: 'bad', versions: [{at: 1, layout}]}))];
    broken.forEach((raw, i) => localStorage.setItem(LIBRARY_PREFIX + i, raw));
    for (const key of ['dchall.v1', 'datahall.pinned']) localStorage.setItem(key, 'untouched');
    const d = save('good', PRESETS.empty);
    expect(readLibrary()).toEqual({designs: [d], skipped: broken.length, unavailable: false});
    broken.forEach((raw, i) => expect(localStorage.getItem(LIBRARY_PREFIX + i)).toBe(raw));
    for (const key of ['dchall.v1', 'datahall.pinned']) expect(localStorage.getItem(key)).toBe('untouched');
  });

  it('rejects stale edits and deletes from another tab', () => {
    const design = save('Original');
    expect(changeLibrary({kind: 'append', design, layout: PRESETS.rubin}).ok).toBe(true);
    const conflict = {ok: false, error: 'libraryConflict'};
    expect(changeLibrary({kind: 'rename', design, name: 'Other'})).toEqual(conflict);
    expect(changeLibrary({kind: 'delete', design})).toEqual(conflict);
    const latest = readLibrary().designs[0];
    expect(latest.versions).toHaveLength(2);
    expect(changeLibrary({kind: 'delete', design: latest}).ok).toBe(true);
    expect(changeLibrary({kind: 'append', design, layout: PRESETS.rubin})).toEqual(conflict);
    expect(readLibrary().designs).toEqual([]);
  });

  it('keeps history on quota failure and can retry', () => {
    const design = save('Local');
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {throw new Error('full');});
    const append = () => changeLibrary({kind: 'append', design, layout: PRESETS.rubin});
    expect(append()).toEqual({ok: false, error: 'libraryWriteFailed'});
    expect(readLibrary().designs).toEqual([design]);
    expect(append().ok).toBe(true);
    vi.stubGlobal('localStorage', undefined);
    expect(readLibrary().unavailable).toBe(true);
    expect(append()).toEqual({ok: false, error: 'libraryWriteFailed'});
  });
});

it('keeps versions that differ only in network settings and rejects corrupt settings', () => {
  const design = save('Rubin', PRESETS.rubin);
  const fabric = {railOptimized: false, oversubscription: 2};
  const layout = {...PRESETS.rubin, fabric};
  expect(changeLibrary({kind: 'append', design, layout}).ok).toBe(true);
  const [saved] = readLibrary().designs;
  expect(saved.versions.map(v => v.layout.fabric)).toEqual([undefined, fabric]);
  expect(changeLibrary({kind: 'append', design: saved, layout})).toEqual({ok: false, error: 'libraryUnchanged'});
  localStorage.setItem(LIBRARY_PREFIX + saved.id, saved.raw.replace('"oversubscription":2', '"oversubscription":9'));
  expect(readLibrary().skipped).toBe(1);
});
