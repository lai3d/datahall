// Named snapshots live outside the autosaved draft and the comparison pin. Each design
// has its own key so a write cannot replace the rest of the library.
import {CAT} from './catalog.ts';
import {isFabricOptions} from './fabric.ts';
import {GRID} from './grid.ts';
import {parseSavedLayout} from './layout.ts';
import {sameLayout} from './edit.ts';
import type {Layout} from './types.ts';

export const LIBRARY_PREFIX = 'datahall.library.v1.';
export const NAME_LIMIT = 64;
interface Version {at: number; layout: Layout}
export interface SavedDesign {id: string; name: string; versions: Version[]; raw: string}
export interface Library {designs: SavedDesign[]; skipped: number; unavailable: boolean}
export type LibraryChange =
  | {kind: 'create'; name: string; layout: Layout}
  | {kind: 'rename'; design: SavedDesign; name: string}
  | {kind: 'append'; design: SavedDesign; layout: Layout}
  | {kind: 'delete'; design: SavedDesign};
type Result = {ok: true; id: string} | {ok: false; error: 'libraryConflict' | 'libraryWriteFailed' | 'libraryNameTaken' | 'libraryInvalidName' | 'libraryUnchanged'};

const validName = (name: unknown): name is string =>
  typeof name === 'string' && name.length <= NAME_LIMIT && !!name.trim() && !/[\r\n]/.test(name);

// Suggest an unused name without trimming off the distinguishing suffix.
export function copyName(designs: SavedDesign[], base: string): string{
  const used = new Set(designs.map(d => folded(d.name)));
  for (let n = 2; ; n++){
    const suffix = ` (${n})`;
    const name = base.slice(0, NAME_LIMIT - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix;
    if (!used.has(folded(name))) return name;
  }
}
const folded = (s: string) => s.normalize().toLowerCase();

function parseDesign(id: string, raw: string): SavedDesign | null{
  try {
    const data = JSON.parse(raw);
    if (!id || !validName(data?.name) || !Array.isArray(data.versions) || !data.versions.length) return null;
    const versions: Version[] = [];
    for (const v of data.versions){
      if (!Number.isSafeInteger(v?.at) || !Number.isFinite(new Date(v.at).getTime())) return null;
      const layout = parseSavedLayout(JSON.stringify(v.layout), CAT, GRID);
      // Never let recovery silently remove a device or alter a saved version.
      if (!layout || layout.u !== v.layout.u || JSON.stringify(layout.list) !== JSON.stringify(v.layout.list)) return null;
      if (v.layout.fabric !== undefined && !isFabricOptions(v.layout.fabric)) return null;
      versions.push({at: v.at, layout});
    }
    return {id, name: data.name, versions, raw};
  } catch { return null; }
}

export function readLibrary(): Library{
  const designs: SavedDesign[] = [];
  let skipped = 0;
  try {
    for (let i = 0; i < localStorage.length; i++){
      const key = localStorage.key(i);
      if (!key?.startsWith(LIBRARY_PREFIX)) continue;
      const design = parseDesign(key.slice(LIBRARY_PREFIX.length), localStorage.getItem(key) ?? '');
      if (design) designs.push(design);
      else skipped++;
    }
    designs.sort((a, b) => b.versions.at(-1)!.at - a.versions.at(-1)!.at || a.name.localeCompare(b.name));
    return {designs, skipped, unavailable: false};
  } catch { return {designs: [], skipped: 0, unavailable: true}; }
}

// Re-read before committing. A stale tab must not resurrect a deleted design or drop
// another tab's newer versions. Only report success after the browser accepts the write.
export function changeLibrary(change: LibraryChange): Result{
  try {
    const current = change.kind === 'create' ? null : change.design;
    const id = current?.id ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const key = LIBRARY_PREFIX + id;
    const library = readLibrary();
    if (library.unavailable) return {ok: false, error: 'libraryWriteFailed'};
    if (localStorage.getItem(key) !== (current?.raw ?? null)) return {ok: false, error: 'libraryConflict'};
    if (change.kind === 'delete'){
      localStorage.removeItem(key);
      return {ok: true, id: ''};
    }
    const name = change.kind === 'append' ? change.design.name : change.name.trim();
    if (!validName(name)) return {ok: false, error: 'libraryInvalidName'};
    if (library.designs.some(d => d.id !== id && folded(d.name) === folded(name)))
      return {ok: false, error: 'libraryNameTaken'};
    const versions = [...(current?.versions ?? [])];
    if (change.kind !== 'rename'){
      if (current && sameLayout(current.versions.at(-1)!.layout, change.layout)) return {ok: false, error: 'libraryUnchanged'};
      versions.push({at: Date.now(), layout: change.layout});
    }
    const raw = JSON.stringify({name, versions});
    if (!parseDesign(id, raw)) return {ok: false, error: 'libraryWriteFailed'};
    localStorage.setItem(key, raw);
    return {ok: true, id};
  } catch { return {ok: false, error: 'libraryWriteFailed'}; }
}
