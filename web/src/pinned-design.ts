import {CAT} from './catalog.ts';
import {GRID} from './grid.ts';
import {tr} from './i18n.ts';
import {parseSavedLayout} from './layout.ts';
import {decodeLayout} from './share-link.ts';
import {snapshot, state} from './state.ts';
import type {PinnedDesign} from './state.ts';
import {notify} from './store.ts';
import type {Layout} from './types.ts';

// Compare designs: the pinned layout persists per browser and is untrusted when read back, like the saved hall
const PINNED_KEY = 'datahall.pinned';
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
export function restorePinned(){
  try {
    const raw = JSON.parse(localStorage.getItem(PINNED_KEY) || 'null');
    const layout = raw && parseSavedLayout(JSON.stringify(raw.layout), CAT, GRID);
    if (layout) state.ui.pinned = {layout, at: typeof raw.at === 'string' ? raw.at.slice(0, 16) : '', from: raw.from === 'link' ? 'link' : 'pin'};
  } catch (e) {}
}
export function setPinned(p: PinnedDesign | null){
  state.ui.pinned = p;
  try { if (p) localStorage.setItem(PINNED_KEY, JSON.stringify(p)); else localStorage.removeItem(PINNED_KEY); } catch (e) {}
}
export function pinLayout(layout: Layout){ setPinned({layout, at: stamp(), from: 'pin'}); }
export function pinDesign(){ pinLayout(snapshot()); state.ui.designs = {text: tr('designsPinned'), warnings: []}; notify(); }
export function clearPinned(){ setPinned(null); state.ui.designs = {text: null, warnings: []}; notify(); }
// Pin a design from a share link pasted into the comparison
export function pinFromLink(text: string){
  const hash = text.includes('#') ? text.slice(text.indexOf('#')) : '#' + text;
  const d = decodeLayout(hash.trim(), CAT, GRID);
  if (!d || !d.list.length){ state.ui.designs = {text: tr('designsLinkBad'), warnings: d?.warnings ?? []}; notify(); return; }
  setPinned({layout: {u: d.u, list: d.list}, at: stamp(), from: 'link'});
  state.ui.designs = {text: tr('designsLinkPinned', {n: d.list.length}), warnings: d.warnings};
  notify();
}
