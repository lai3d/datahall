import {CAT} from './catalog.ts';
import {GRID, clamp, keyOf, FEEDS, fits, anchorKey, newWidth, occupiedCells} from './grid.ts';
import {sameFabric, type FabricOptions} from './fabric.ts';
import {phasesIn, MAX_PHASE} from './growth.ts';
import {cleanInputs} from './energy.ts';
import {cleanOwnership} from './ownership.ts';
import {starterMode} from './lab-config.ts';
import {planRepair} from './repair.ts';
import {generateLayout} from './goal.ts';
import {SCENARIOS, isDone, scenarioContext, startLayout} from './scenarios.ts';
import type {ScenarioId} from './scenarios.ts';
import type {Goal} from './goal.ts';
import type {EnergyInputs} from './energy.ts';
import type {OwnershipInputs} from './ownership.ts';
import {setFeed, pruneFeeds, retargetFeeds} from './feeds.ts';
import {state, itemList, snapshot, PANEL_MODES, inView} from './state.ts';
// The 3D scene and its controls pull in three.js, which is most of the bundle. They load after the panel is on screen
// (see boot at the bottom), so first paint waits on the panel's own code instead. `view` is assigned before anything uses it
type Scene = typeof import('./scene.ts');
let view!: Scene;
let controls: Controls | null = null;
import type {Controls, DragHandlers} from './controls.ts';
import {frameFor} from './viz.ts';
import {mountUI} from './ui.tsx';
import {notify} from './store.ts';
import {hallModel} from './model.ts';
import {PRESETS, saveLayout, restoreLayout} from './layout.ts';
import {buildUsda} from './usd-export.ts';
import {buildReport} from './report.ts';
import {importUsda, UsdImportError} from './usd-import.ts';
import {buildLayout, layoutToText} from './layout-export.ts';
import {createSaver} from './download.ts';
import type {Saver} from './download.ts';
import {encodeLayout, decodeLayout} from './share-link.ts';
import {DEFAULT_LANG, getLang, setLang, htmlLang, tr, catName, catSpec} from './i18n.ts';
import {lineCells, placementCells, toEntry, sameLayout, createHistory} from './edit.ts';
import {canFail} from './redundancy.ts';
import {drillStep, type DrillAction} from './drill.ts';
import {clearPinned, pinDesign, pinFromLink, pinLayout, restorePinned, setPinned} from './pinned-design.ts';
import {panelFailures} from './panel-analysis.ts';
import {advance, LAST} from './tutorial.ts';
import type {TutorialContext} from './tutorial.ts';
import {hasShareLink, initAnalytics, reportScenarioDone, reportShare, reportTutorialDone, reportVisit} from './analytics.ts';
import {$} from './dom.ts';
import type {PanelMode, PinnedDesign} from './state.ts';
import type {Actions} from './ui.tsx';
import type {Notice} from './state.ts';
import type {PresetName} from './layout.ts';
import type {ExportMeta} from './usd-export.ts';
import type {EntryProps, FeedField, Layout, Pos} from './types.ts';

// ---------- mutations ----------
// Low-level operations only touch state and models; user edits are wrapped in edit(), and recorded in undo history only if the layout actually changed
interface LayoutEdit {
  before: Layout;
  after: Layout;
  swap?: {before: PinnedDesign; after: PinnedDesign};
}
type EditorEdit = LayoutEdit | {fabricOnly: true; before: FabricOptions; after: FabricOptions};
let undoStack = createHistory<EditorEdit>();
function place(type: string, x: number, z: number, extra: EntryProps){
  view.placeItem({...extra, type, x, z});
}
function remove(key: string){
  const it = state.items.get(key); if (!it) return;
  view.removeMesh(it);
  state.items.delete(key);
  if (state.selected === key) state.selected = null;
}
function edit(fn: (before: Layout) => void){
  const before = snapshot(), pin = state.ui.pinned;
  fn(before);
  pruneFeeds(state.items, CAT);   // After supply equipment is deleted or replaced, manual assignments pointing at it become invalid
  const after = snapshot();
  if (!sameLayout(before, after)){
    const swap = pin && state.ui.pinned && pin !== state.ui.pinned ? {before: pin, after: state.ui.pinned} : undefined;
    state.drill = [];
    undoStack.record({before, after, swap});
    state.powered = false;
  }
  changed();
}
const removeItem = (key: string) => edit(() => remove(key));
// Loading a preset, importing a file or opening a share link swaps in a different hall, so the failure drill is cleared; undo and redo keep it (facilities still in their cells stay failed)
// They also end a running tutorial
// keepScenario: the goal generator is a tool a scenario may ask for, so generating does not leave the scenario;
// presets, imports and share links do
function resetContext(keepScenario = false){
  state.rowAnchor = null;
  state.drill = []; state.failed.clear(); state.viewPhase = null; state.phase = 1; state.tutorial = null;
  if (!keepScenario) state.scenario = null;
}
function switchHall(p: Layout, keepScenario = false){
  resetContext(keepScenario);
  view.replaceLayout(p);
  frameHall(false);
}
const loadLayout = (p: Layout, keepScenario = false) => edit(() => switchHall(p, keepScenario));
// Point the camera at the placed devices (viz.ts's frameFor), or at the whole floor when the hall is empty. Called when a
// different hall is loaded and by "Reset view", never on an edit, so the view does not move under the user's hands.
// The e2e build keeps the whole floor in view unless the page is opened with ?frame: its tests click cells all over the grid
const AUTO_FRAME = import.meta.env.MODE !== 'e2e' || new URLSearchParams(location.search).has('frame');
function frameHall(resetAngles: boolean){
  controls?.frame(frameFor(AUTO_FRAME ? [...state.items.values()] : [], GRID), resetAngles);
}
// Not recorded in undo history: loading at startup, and undo/redo themselves
function showLayout(p: Layout){ state.drill = []; view.replaceLayout(p); state.powered = false; state.rowAnchor = null; changed(); }
function replay(direction: 'undo' | 'redo'){
  if (drag) return;
  const entry = undoStack[direction]();
  if (!entry) return;
  const target = direction === 'undo' ? 'before' : 'after';
  if ('fabricOnly' in entry){ applyFabric(entry[target]); return; }
  const source = direction === 'undo' ? 'after' : 'before';
  // A later manual pin or unpin takes precedence. Pin objects are replaced, never mutated.
  if (entry.swap && state.ui.pinned === entry.swap[source]){
    setPinned(entry.swap[target]);
    state.ui.designs = {text: null, warnings: []};
  }
  showLayout(entry[target]);
}
const undo = () => replay('undo');
const redo = () => replay('redo');

function select(key: string | null){ state.selected = key; state.assignFrom = null; view.setOutline(); notify(); }
// Sync the 3D scene's alert caps and dimming with the current model, then re-render the panel
function refresh(){
  const model = hallModel();
  view.setAlerts(model.alerts);
  view.setLoads(model.loads);
  view.setDimmed();
  if (state.tutorial !== null) stepTutorial(model, false);
  checkScenario(model);
  notify();
}

// ---------- panel preferences ----------
// Energy estimate inputs persist per browser; stored values are untrusted and cleaned like form input
const ENERGY_KEY = 'datahall.energy';
function restoreEnergy(){ try { state.energy = cleanInputs(JSON.parse(localStorage.getItem(ENERGY_KEY) || '{}')); } catch (e) {} }
function setEnergy(change: Partial<EnergyInputs>){
  state.energy = cleanInputs({...state.energy, ...change});
  try { localStorage.setItem(ENERGY_KEY, JSON.stringify(state.energy)); } catch (e) {}
  notify();
}
// Ownership estimate inputs persist the same way, under their own key
const OWNERSHIP_KEY = 'datahall.ownership';
function restoreOwnership(){ try { state.ownership = cleanOwnership(JSON.parse(localStorage.getItem(OWNERSHIP_KEY) || '{}')); } catch (e) {} }
function setOwnership(change: Partial<OwnershipInputs>){
  state.ownership = cleanOwnership({...state.ownership, ...change});
  try { localStorage.setItem(OWNERSHIP_KEY, JSON.stringify(state.ownership)); } catch (e) {}
  notify();
}
// The open panel group persists per browser; an unknown stored value falls back to the default
const MODE_KEY = 'datahall.mode';
function restoreMode(){ try { const m = localStorage.getItem(MODE_KEY); if (m && (PANEL_MODES as readonly string[]).includes(m)) state.ui.mode = m as PanelMode; } catch (e) {} }
function setMode(mode: PanelMode){
  state.ui.mode = mode;
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) {}
  notify();
}
// Open the pinned design for editing and pin the current hall in its place, as one undo entry
function swapPinned(){
  const p = state.ui.pinned;
  if (!p) return;
  edit(current => {
    if (sameLayout(current, p.layout)) return;
    pinLayout(current);
    state.ui.designs = {text: tr('designsSwapped'), warnings: []};
    switchHall(p.layout);
  });
}

// ---------- tutorial ----------
const TUTORIAL_SEEN = 'datahall.tutorial.seen';
function tutorialSeen(): boolean{ try { return localStorage.getItem(TUTORIAL_SEEN) === '1'; } catch (e) { return false; } }
function markTutorialSeen(){ try { localStorage.setItem(TUTORIAL_SEEN, '1'); } catch (e) {} state.ui.tutorialOffer = false; }

function tutorialContext(model: ReturnType<typeof hallModel>): TutorialContext{
  const counts: Record<string, number> = {};
  for (const it of model.all) counts[it.type] = (counts[it.type] || 0) + 1;
  const {reasons} = model;
  return {
    tool: state.tool, counts, blocking: model.blocking, powered: state.powered,
    reasons: reasons.flatMap(r => r.kind === 'overload' ? [] : [r.kind]),
    overloads: reasons.flatMap(r => r.kind === 'overload' && (r.item.type === 'cdu' || r.item.type === 'rpp') ? [r.item.type] : []),
  };
}
// Advance the running tutorial on the current hall; `next` is the "Next" button on manual steps
function stepTutorial(model: ReturnType<typeof hallModel>, next: boolean){
  if (state.tutorial === null) return;
  const before = state.tutorial;
  state.tutorial = advance(before, tutorialContext(model), next);
  if (before < LAST && state.tutorial === LAST) reportTutorialDone();
}
// ---------- scenarios ----------
// A scenario starts from its own hall (like a preset, one undo entry) and finishes when the hall meets its condition
function startScenario(id: ScenarioId){
  loadLayout(startLayout(id, CAT, GRID));
  state.scenario = {id, done: false, reported: false};
  // Open the group with the tools the lesson needs (the goal generator, the growth plan, the N+1 check)
  const panel = SCENARIOS[id].panel;
  if (panel) setMode(panel); else notify();
}
function checkScenario(model: ReturnType<typeof hallModel>){
  const s = state.scenario;
  if (!s) return;
  // The conclusion and share action follow the current hall. Only analytics remembers past success.
  s.done = isDone(s.id, scenarioContext(model.all, model.active, CAT, state.utility, state.powered, panelFailures), CAT, GRID);
  if (s.done && !s.reported){
    s.reported = true;
    reportScenarioDone(s.id);
  }
}

// Start from an empty hall at 2 MW with nothing selected
function startTutorial(){
  markTutorialSeen();
  loadLayout(PRESETS.empty);
  Object.assign(state, {tool: null, selected: null, placeMode: 'one', rowAnchor: null, assignFrom: null, powered: false, tutorial: 0});
  view.setOutline(); updateGhost();
  refresh();
}

// Settings belong to the design. Editing or replaying them leaves the
// physical hall, power state and equipment failure history intact.
function applyFabric(options: FabricOptions){
  state.fabric = options;
  persistEdit();
  notify();
}
function setFabric(change: Partial<FabricOptions>){
  const before = state.fabric, after = {...before, ...change};
  if (sameFabric(before, after)) return;
  undoStack.record({fabricOnly: true, before, after});
  applyFabric(after);
}

function changed(){
  for (const key of state.failed){ const it = state.items.get(key); if (!it || !canFail(CAT[it.type])) state.failed.delete(key); }
  if (state.assignFrom && !feedOf(state.items.get(state.assignFrom))) state.assignFrom = null;
  // Phase selection is capped at "current max phase + 1"; if the viewed phase no longer exists, go back to all
  const phases = phasesIn([...state.items.values()]), maxPhase = phases.at(-1) || 1;
  state.phase = Math.min(state.phase, maxPhase + 1, MAX_PHASE);
  if (state.viewPhase !== null && state.viewPhase >= maxPhase) state.viewPhase = null;
  view.rebuildLinks(); view.setOutline(); updateGhost();
  state.ui.goal = null;
  persistEdit();
  refresh();
}
function persistEdit(){
  // Boot builds a hall too. Leave its draft and incoming URL untouched until the first frame succeeds.
  state.ui.share = {text: null, warnings: []};
  if (state.ui.scene === 'ready') persistLayout();
  state.ui.canUndo = undoStack.canUndo;
  state.ui.canRedo = undoStack.canRedo;
}

// ---------- placement preview ----------
// Single placement previews the empty cell under the mouse; in row placement, once the first cell is clicked, the preview spans from it to the mouse (touch has no hover, so only the first cell shows)
let hoverCell: Pos | null = null;
function updateGhost(){
  let cells: Pos[] = [];
  if (state.tool){
    const end = hoverCell || state.cursor || state.rowAnchor;
    if (state.placeMode === 'row' && state.rowAnchor) cells = lineCells(state.rowAnchor, end || state.rowAnchor);
    else if (end) cells = [end];
  }
  view.setGhost(state.tool ? placementCells(cells, state.tool, state.items.values()) : [], state.tool);
}

// ---------- drag to move ----------
// Dragging onto an empty cell moves the device immediately (links and capacity checks update), occupied cells are skipped; on release the whole drag becomes one undo entry.
// When grabbing a device by its side, the floor under the pointer is a cell behind it, so move by how many cells the pointer moved rather than to the cell under the pointer
let drag: {key: string; before: Layout; moved: boolean; origin: Pos; grab: Pos} | null = null;
const dragItem: DragHandlers = {
  start(e){
    const key = view.pickItem(e);
    const it = key && state.items.get(key);
    if (!key || !it) return false;
    const origin = {x: it.x, z: it.z};
    drag = {key, before: snapshot(), moved: false, origin, grab: view.pickCell(e) || origin};
    return true;
  },
  move(e){
    if (!drag) return;
    const p = view.pickCell(e);
    if (!p) return;
    const c = {x: drag.origin.x + p.x - drag.grab.x, z: drag.origin.z + p.z - drag.grab.z};
    const to = keyOf(c.x, c.z);
    const it = state.items.get(drag.key);
    if (!it || to === drag.key || !fits({...c, widthCells: it.widthCells}, occupiedCells(state.items.values(), it), GRID)) return;
    state.items.delete(drag.key);
    retargetFeeds(state.items, it, c);   // When moving supply equipment, devices manually connected to it follow
    it.x = c.x; it.z = c.z;
    state.items.set(to, it);
    if (state.assignFrom === drag.key) state.assignFrom = to;
    state.drill = [];
    if (state.failed.delete(drag.key)) state.failed.add(to);
    view.moveMesh(it, to);
    Object.assign(drag, {key: to, moved: true});
    state.selected = to; state.powered = false;
    view.rebuildLinks(); view.setOutline(); refresh();
  },
  end(){
    if (!drag) return;
    const {before, moved} = drag;
    drag = null;
    if (!moved) return;
    const after = snapshot();
    if (!sameLayout(before, after)) undoStack.record({before, after});
    changed();
  },
  cancel(){
    if (!drag) return;
    const {before, moved} = drag;
    drag = null;
    if (moved) showLayout(before);
  },
};

// ---------- failure drill ----------
// Marking failures does not change the layout: no undo entry, no power-off, just recompute links and capacity checks
function applyFailures(next: Set<string>, action: DrillAction){
  const step = drillStep(itemList().filter(inView), CAT, state.utility, state.failed, next, action);
  if (step.changed.length){
    state.drill.push(step);
    if (state.drill.length > 100) state.drill.shift();
  } else state.drill = []; // A failure outside this phase has no visible transfer.
  state.failed = next;
  view.rebuildLinks(); refresh();
}
function toggleFailed(key: string){
  const it = state.items.get(key);
  if (!it || !canFail(CAT[it.type])) return;
  const next = new Set(state.failed);
  if (next.delete(key)) applyFailures(next, 'restore');
  else applyFailures(next.add(key), 'fail');
}
function cascade(){
  const candidates = state.drill.at(-1)?.candidates;
  if (!candidates?.length) return;
  const next = new Set(state.failed);
  for (const unit of candidates) next.add(unit.key);
  applyFailures(next, 'cascade');
}
function backDrill(){
  const step = state.drill.pop();
  if (!step) return;
  state.failed = new Set(step.previousFailures);
  view.rebuildLinks(); refresh();
}
function restoreAll(){ if (state.failed.size) applyFailures(new Set(), 'restoreAll'); }

// ---------- growth plan ----------
// New devices go into the selected phase; if an earlier phase is being viewed, switch back to all so the placed device does not disappear
function newProps(type: string): EntryProps{
  if (state.viewPhase !== null && state.phase > state.viewPhase) state.viewPhase = null;
  const props: EntryProps = state.phase > 1 ? {phase: state.phase} : {};
  if (newWidth(type) === 2) props.widthCells = 2;
  return props;
}
// Replace the hall with a layout generated from a goal (goal.ts), as one undo entry like loading a preset.
// The summary is set after the edit, because every change clears it
function generateGoal(goal: Goal){
  const r = generateLayout(goal, CAT, GRID);
  const found = !!r && r.racks > 0;
  if (r && found){
    loadLayout({u: goal.utility, list: r.list.map(toEntry)}, true);
    r.list.forEach(i => view.popMesh(state.items.get(keyOf(i.x, i.z))));
  }
  const support = (['rpp', 'cdu', 'crah', 'ib'] as const).map(t => [t, r ? r.list.filter(i => i.type === t).length : 0] as [string, number]).filter(([, n]) => n > 0);
  state.ui.goal = {type: goal.type, asked: goal.gpus, racks: r?.racks ?? 0, gpus: r?.gpus ?? 0, limit: r?.limit ?? null, maxRacks: r?.maxRacks ?? 0, utility: goal.utility, support, found};
  notify();
}
// Apply one repair option (repair.ts), recomputed from the current hall so a stale panel cannot apply an outdated plan.
// One undo entry; new units pop up so the change is visible in 3D
function applyRepair(index: number){
  const options = planRepair(hallModel().active, CAT, state.utility, occupiedCells(state.items.values()), GRID);
  const o = options?.[index];
  if (!o) return;
  // The plan is made for the devices in the calculation, so new units join the phase being viewed, not the placement phase
  const phase = state.viewPhase ?? state.phase;
  edit(() => {
    if (o.utility !== null) state.utility = o.utility;
    o.remove.forEach(r => remove(keyOf(r.x, r.z)));
    o.add.forEach(a => place(a.type, a.x, a.z, phase > 1 ? {phase} : {}));
  });
  o.add.forEach(a => view.popMesh(state.items.get(keyOf(a.x, a.z))));
}
function setItemPhase(key: string, phase: number){
  const it = state.items.get(key);
  if (!it) return;
  const p = Math.min(Math.max(Math.round(phase), 1), MAX_PHASE);
  edit(() => { if (p > 1) it.phase = p; else delete it.phase; });
}
// View state does not change the layout: no undo entry, just recompute
function setView(fn: () => void){
  const phase = state.viewPhase;
  fn();
  if (phase !== state.viewPhase) state.drill = [];
  view.rebuildLinks(); refresh();
}

// ---------- manual supply assignment ----------
// Supply equipment type → field on the device
const feedOf = (it: {type: string} | undefined): FeedField | null =>
  it?.type === FEEDS.coolantSource.type ? 'coolantSource' : it?.type === FEEDS.powerFeed.type ? 'powerFeed' : null;
// Detail panel dropdown: value is 'auto' (nearest) or 'x,z'
function setFeedChoice(key: string, field: FeedField, value: string){
  const it = state.items.get(key);
  if (!it) return;
  const [x, z] = value.split(',').map(Number);
  edit(() => setFeed(it, field, value === 'auto' ? null : {x, z}));
}
// Assign mode: with a CDU / RPP selected, click a device to connect it; clicking one already manually connected to it reverts it to nearest
function toggleAssignMode(key: string){
  state.assignFrom = state.assignFrom === key || !feedOf(state.items.get(key)) ? null : key;
  notify();
}
function assignTap(key: string){
  const src = state.assignFrom ? state.items.get(state.assignFrom) : undefined, it = state.items.get(key);
  const field = feedOf(src);
  if (!src || !it || !field || !FEEDS[field].needs(CAT[it.type])) return;
  const cur = it.feeds?.[field];
  edit(() => setFeed(it, field, cur && cur[0] === src.x && cur[1] === src.z ? null : src));
}

// ---------- keyboard ----------
// The 3D view is focusable and carries role="application", so the arrow keys, Enter and Space reach it:
// the arrows move a cursor cell (previewed by the same ghost as the mouse), Enter or Space acts on that cell
// exactly like a tap on it, and Esc steps back one level and finally leaves the view.
const ARROW: Record<string, Pos> = {ArrowLeft: {x: -1, z: 0}, ArrowRight: {x: 1, z: 0}, ArrowUp: {x: 0, z: -1}, ArrowDown: {x: 0, z: 1}};
// Where the cursor appears on the first arrow key: the selected device, otherwise the middle of the hall
const startCell = (): Pos => {
  const sel = state.selected ? state.items.get(state.selected) : undefined;
  return sel ? {x: sel.x, z: sel.z} : {x: Math.floor(GRID.GW / 2), z: Math.floor(GRID.GD / 2)};
};
function moveCursor(d: Pos){
  const c = state.cursor;
  state.cursor = c ? {x: clamp(c.x + d.x, 0, GRID.GW - 1), z: clamp(c.z + d.z, 0, GRID.GD - 1)} : startCell();
  updateGhost();
  notify();
}
function placeRow(tool: string, c: Pos, pointerType?: string){
  if (!state.rowAnchor){ state.rowAnchor = c; state.selected = null; view.setOutline(); notify(); updateGhost(); return; }
  const cells = placementCells(lineCells(state.rowAnchor, c), tool, state.items.values());
  state.rowAnchor = null;
  edit(() => cells.forEach(p => place(tool, p.x, p.z, newProps(tool))));
  placedFeedback(tool, cells, pointerType);
}

// Enter or Space on the cursor cell: the same paths as tap(), so placement, row placement and assign mode all behave alike
function cursorActivate(){
  const c = state.cursor || startCell();
  state.cursor = c;
  const key = anchorKey(state.items, c);
  if (state.assignFrom){
    if (key === state.assignFrom){ state.assignFrom = null; notify(); }
    else if (state.items.has(key)) assignTap(key);
    return;
  }
  const tool = state.tool;
  if (tool && state.placeMode === 'row'){
    placeRow(tool, c);
    return;
  }
  if (state.items.has(key)){ select(key); return; }
  if (tool && placementCells([c], tool, state.items.values()).length){ edit(() => place(tool, c.x, c.z, newProps(tool))); placedFeedback(tool, [c]); return; }
  select(null);
}
function escape(){
  if (state.assignFrom){ state.assignFrom = null; notify(); return; }
  if (state.rowAnchor) state.rowAnchor = null;
  else if (state.tool){ state.tool = null; state.ui.lastPlaced = null; }
  else if (state.selected){ select(null); return; }
  notify(); updateGhost();
}
function initKeyboard(view3d: HTMLElement){
  view3d.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const d = ARROW[e.key];
    if (d){ e.preventDefault(); moveCursor(d); }
    else if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); cursorActivate(); }
    // Esc is handled below; once there is nothing left to step back from, it also gives the focus back to the page
    else if (e.key === 'Escape' && !state.assignFrom && !state.rowAnchor && !state.tool && !state.selected) view3d.blur();
  });
  window.addEventListener('keydown', e => {
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z'){ e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === 'y'){ e.preventDefault(); redo(); }
    else if (mod || e.altKey) return;
    else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected){ e.preventDefault(); removeItem(state.selected); }
    else if (e.key === 'Escape') escape();
    else if (k === 'f' && state.selected) toggleFailed(state.selected);
  });
}

// ---------- share link ----------
// Every change writes the layout into the URL hash; replaceState adds no history entry and does not fire hashchange.
function persistLayout(){
  // A recipient may forward the address bar URL. Keep their draft out of standalone case and guide links.
  if (standalonePractice()) return;
  const layout = snapshot();
  if (!state.ui.preview) saveLayout(layout);
  updateShareLink(layout);
}
function updateShareLink(layout = snapshot()){
  const hash = encodeLayout(layout, !!state.ui.preview);
  // History state stays in this browser entry. A copied URL never carries permission to autosave.
  const entry = state.ui.preview ? {datahallPreview: true} : {datahallDraft: true};
  try { history.replaceState(entry, '', hash ? '#' + hash : location.pathname + location.search); } catch (e) {}   // May be disallowed in the claude.ai sandbox
  return hash;
}

// Keep preview edits out of the draft's undo stack and autosave. Read storage again on return or
// adoption because another tab may have updated the draft while this tab was previewing a link.
function openDesign(layout: Layout, preview: typeof state.ui.preview){
  state.ui.preview = preview;
  undoStack = createHistory<EditorEdit>();
  drag = null;
  state.assignFrom = null;
  resetContext();
  showLayout(layout);
}

function returnToDraft(){
  if (!state.ui.preview) return;
  openDesign(restoreLayout(CAT, GRID) ?? startLayout('powerOn', CAT, GRID), null);
  frameHall(false);
}

function savePreview(){
  if (!state.ui.preview) return;
  const draft = restoreLayout(CAT, GRID), current = snapshot();
  const replacing = draft && !sameLayout(draft, current);
  if (replacing && !window.confirm(tr('previewReplace'))) return;
  if (!saveLayout(current)){
    state.ui.preview.saveFailed = true;
    notify();
    return;
  }
  state.ui.preview = null;
  undoStack = createHistory<EditorEdit>();
  if (replacing) undoStack.record({before: draft, after: current});
  state.ui.canUndo = undoStack.canUndo;
  state.ui.canRedo = false;
  state.ui.share = {text: null, warnings: []};
  updateShareLink(current);
  notify();
}

function loadFromLink(): 'opened' | 'resumed' | false{
  const link = decodeLayout(location.hash, CAT, GRID);
  if (!link) return false;
  if (!link.list.length && link.warnings.length){
    showNotice('share', tr('shareNotLoaded'), link.warnings);
    return false;
  }
  const draft = restoreLayout(CAT, GRID);
  // Read before openDesign rewrites the entry. Back/forward can fire
  // hashchange without creating a document or a new share open.
  const returning = history.state?.datahallDraft || history.state?.datahallPreview;
  // Reloading an autosaved tab resumes editing only if that exact draft is still current.
  if (history.state?.datahallDraft && draft && sameLayout(draft, link)){
    openDesign(draft, null);
    return 'resumed';
  }
  state.ui.tutorialOffer = false;
  state.ui.panelCollapsed = false;
  openDesign(link, {hasDraft: !!draft, saveFailed: false});
  $('#panel').scrollTop = 0;
  showNotice('share', tr('shareLoaded', {n: link.list.length, u: link.u}), link.warnings);
  return !returning && link.list.length ? 'opened' : 'resumed';
}

async function copyEmbed(){
  if (!state.items.size){ showNotice('share', tr('shareEmpty')); return; }
  // Build from the current snapshot, excluding unrelated query parameters and fragments.
  const url = new URL(location.href);
  url.search = '?embed&lang=' + getLang();
  url.hash = encodeLayout(snapshot());
  const frame = document.createElement('iframe');
  frame.src = url.href;
  frame.title = tr('embedTitle');
  frame.loading = 'lazy';
  frame.style.cssText = 'display:block;width:100%;height:auto;aspect-ratio:16/9;border:0';
  const embedCode = frame.outerHTML;
  try {
    await navigator.clipboard.writeText(embedCode);
    showNotice('share', tr('embedCopied'));
  } catch {
    state.ui.share = {text: tr('embedManual'), warnings: [], embedCode};
    notify();
  }
}

async function copyShareLink(){
  if (!state.items.size){ showNotice('share', tr('shareEmpty')); return; }
  const url = new URL(location.href);
  url.hash = updateShareLink();
  try {
    await navigator.clipboard.writeText(url.href);
    reportShare('share-copy');
    showNotice('share', tr('shareCopied', {n: state.items.size}));
  } catch (e) {
    showNotice('share', tr('shareCopyFailed'));
  }
}

function tap(e: PointerEvent){
  // Assign mode: clicking a device toggles its connection, clicking this supply device itself exits, clicking empty floor does nothing
  if (state.assignFrom){
    const key = view.pickItem(e);
    if (key === state.assignFrom){ state.assignFrom = null; notify(); }
    else if (key) assignTap(key);
    return;
  }
  // Row placement: the first click sets the start, the second fills empty cells along the line with the current device
  if (state.tool && state.placeMode === 'row'){
    const c = view.pickCell(e);
    if (!c) return;
    placeRow(state.tool, c, e.pointerType);
    return;
  }
  const key = view.pickItem(e);
  if (key){ select(key); return; }
  const c = view.pickCell(e);
  const tool = state.tool;
  if (c && tool && placementCells([c], tool, state.items.values()).length){ edit(() => place(tool, c.x, c.z, newProps(tool))); placedFeedback(tool, [c], e.pointerType); return; }
  select(null);
}
// Feedback for a placement tap: the new devices pop up, touch devices get a short vibration where supported,
// and the stage bar (narrow screens) switches to "placed"
// pointerType is empty when the placement came from the keyboard, which never vibrates
function placedFeedback(tool: string, cells: Pos[], pointerType = ''){
  const placed = cells.map(p => state.items.get(keyOf(p.x, p.z))).filter(it => it?.type === tool);
  if (!placed.length) return;
  placed.forEach(view.popMesh);
  if (pointerType && pointerType !== 'mouse') try { navigator.vibrate?.(12); } catch (err) {}
  state.ui.lastPlaced = tool;
  notify();
}

// ---------- export ----------
// Status line and warnings under the share or OpenUSD section; the panel lists at most 8 warnings
function showNotice(section: 'share' | 'usd', text: string | null, warnings: string[] = []){
  state.ui[section] = {text, warnings} satisfies Notice;
  notify();
}

// Import replaces the current hall
async function importUsdFile(file: File){
  try {
    const result = importUsda(await file.text(), CAT, GRID);
    loadLayout({...result, fabric: result.fabric ?? state.fabric});
    showNotice('usd',
      tr('importDone', {file: file.name, n: result.list.length, u: result.u}) + (result.skipped ? tr('importSkipped', {n: result.skipped}) : ''),
      result.warnings);
  } catch (e) {
    if (!(e instanceof UsdImportError)) console.error(e);
    showNotice('usd', e instanceof UsdImportError ? tr('importFailed', {reason: e.message}) : tr('importReadError'));
  }
}

let saver: Saver | null = null;
const today = () => { const now = new Date(); return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const exportHint = () => saver ? saver.hint() + tr('usdHint') + ' ' + tr('reportHint') : '';
async function initExport(){
  saver = await createSaver();
  state.ui.exportReady = true;
  notify();
}
// Shared by both exports: the OpenUSD layer, and layout.json for the Unity version (format in spec/layout.schema.json)
async function exportWith(filename: string, build: (meta: ExportMeta) => string, done: () => string){
  if (!saver || state.ui.exporting) return;
  if (!state.items.size){ showNotice('usd', tr('exportEmpty')); return; }
  const text = build({date: today(), fabric: state.fabric});
  state.ui.exporting = true;
  showNotice('usd', state.ui.usd.text);
  try {
    await saver.save(filename, text);
    showNotice('usd', done());
  } catch (e) {
    const code = (e as {code?: string} | null)?.code;
    showNotice('usd', code === 'declined' ? tr('exportCancelled') : code === 'rate_limited' ? tr('exportBusy') : tr('exportFailed'));
  } finally {
    state.ui.exporting = false;
    notify();
  }
}
// Lab topology from the fabric panel: saved as it is, with the result shown next to the button that asked for it
async function saveLab(text: string): Promise<boolean>{
  if (!saver) return false;
  try { await saver.save('datahall-air.json', text); return true; } catch (e) { return false; }
}
const exportUsd = () => exportWith('datahall.usda', meta => buildUsda(itemList(), CAT, state.utility, GRID, meta),
  () => tr('exportUsdDone', {n: state.items.size}));
const exportLayout = () => exportWith('layout.json', meta => layoutToText(buildLayout(itemList(), CAT, state.utility, GRID, meta)),
  () => tr('exportLayoutDone', {n: state.items.size}));
// Architecture report: the whole hall (every phase, ignoring the failure drill) as one self-contained HTML file.
// The screenshot has to be taken in the same task as the render, which is why it is read inside the build callback
const exportReport = () => exportWith('datahall-report.html',
  meta => buildReport(itemList(), CAT, state.utility, GRID, state.energy,
    {...meta, link: location.href, shot: view.snapshotDataUrl()}),
  () => tr('exportReportDone', {n: state.items.size}));

// One-click screenshot of the 3D view; the message goes to the share section, where the button is
async function saveImage(){
  if (!saver || state.ui.exporting) return;
  state.ui.exporting = true;
  notify();
  try {
    const png = await view.snapshotPng();
    if (!png) throw new Error('empty canvas');
    await saver.saveBlob(`datahall-${today()}.png`, png);
    showNotice('share', tr('imageSaved'));
  } catch (e) {
    const code = (e as {code?: string} | null)?.code;
    showNotice('share', code === 'declined' ? tr('exportCancelled') : code === 'rate_limited' ? tr('exportBusy') : tr('imageFailed'));
  } finally {
    state.ui.exporting = false;
    notify();
  }
}

// ---------- practice lab ----------
// ?lab opens the practice lab on the starter plan when the page loads, so the lab has a link of its own.
// Closing it drops the parameter: a reload should then show the hall
const LAB_PARAM = 'lab';
function standalonePractice(){
  const practice = state.ui.practice;
  return !location.hash && (practice === 'ecmp' || (practice !== null && typeof practice === 'object'));
}
function changePracticeParam(param: string){
  if (!standalonePractice()) return;
  const url = new URL(location.href);
  url.searchParams.set(LAB_PARAM, param);
  history.replaceState(history.state, '', url);
}
function closePractice(){
  const restoreHash = standalonePractice() && state.ui.scene === 'ready';
  state.ui.practice = null;
  const url = new URL(location.href);
  if (url.searchParams.has(LAB_PARAM)){
    url.searchParams.delete(LAB_PARAM);
    history.replaceState(history.state, '', url);
  }
  if (restoreHash) updateShareLink();
  notify();
}
state.ui.practice = starterMode(new URLSearchParams(location.search).get(LAB_PARAM));

// ---------- language ----------
// English by default; the choice is stored in localStorage. ?lang=zh selects directly (not written into the share link hash)
const LANG_KEY = 'datahall.lang';
function initialLang(): string{
  const fromQuery = new URLSearchParams(location.search).get('lang');
  let saved: string | null = null;
  try { saved = localStorage.getItem(LANG_KEY); } catch (e) {}
  return fromQuery || saved || DEFAULT_LANG;
}
function applyLang(id: string, persist: boolean){
  setLang(id);
  if (persist) try { localStorage.setItem(LANG_KEY, id); } catch (e) {}
  document.documentElement.lang = htmlLang();
}
// Redraw panels after switching; replace the last result messages in the share and export sections with the default hint in the current language
function switchLang(id: string){
  applyLang(id, true);
  labelStage();
  if (state.ui.scene !== 'ready'){ notify(); return; }
  state.ui.share = {text: null, warnings: []};
  state.ui.usd = {text: null, warnings: []};
  refresh();
}

// ---------- hover label ----------
// The name and one-line spec of the device under the mouse, so a CDU can be told from an RPP without clicking each one.
// Plain DOM in the stage, updated only when the device under the pointer changes; touch has the stage bar instead
let tip: HTMLElement | null = null, tipKey: string | null = null;
function hideTip(){ tipKey = null; if (tip) tip.hidden = true; }
function showTip(e: PointerEvent){
  if (!tip) return;
  const key = view.pickItem(e), it = key ? state.items.get(key) : undefined;
  if (!key || !it){ hideTip(); return; }
  if (key !== tipKey){
    const t = CAT[it.type], name = document.createElement('b'), spec = document.createElement('span');
    name.textContent = catName(t); spec.textContent = ' · ' + catSpec(t);
    tip.replaceChildren(name, spec);
    tipKey = key; tip.hidden = false;
  }
  // Below and to the right of the pointer, flipped to the left near the stage's right edge
  const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  tip.style.transform = `translate(${x + 14 + tip.offsetWidth > r.width ? Math.max(0, x - 10 - tip.offsetWidth) : x + 14}px, ${y + 16}px)`;
}

// ---------- theme ----------
// The page follows the system's color scheme until the switch in the header picks the other one; that choice is kept in
// localStorage and applied by a script in index.html before the first paint. Picking the system's own scheme again
// removes it, so the page goes back to following the system
const THEME_KEY = 'datahall.theme';
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
const isDark = () => (document.documentElement.dataset.theme ?? (systemDark() ? 'dark' : 'light')) === 'dark';
function toggleTheme(){
  const next = isDark() ? 'light' : 'dark';
  if (next === (systemDark() ? 'dark' : 'light')){
    delete document.documentElement.dataset.theme;
    try { localStorage.removeItem(THEME_KEY); } catch (e) {}
  } else {
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  }
  state.ui.dark = isDark();
  if (state.ui.scene === 'ready'){ view.retheme(); refresh(); } else notify();
}

// ---------- boot ----------
// Before anything writes the current layout into the hash
const initialLink = hasShareLink(location.hash);
applyLang(initialLang(), false);
const stage = $('#stage');
// The panel is the page's main landmark, so the stage is a region of its own, holding the HUD and the overlay buttons
stage.setAttribute('role', 'region');
let labelStage = () => { stage.setAttribute('aria-label', tr('stageRegion')); };
labelStage();
const actions: Actions = {
  removeItem,
  togglePanel: () => { state.ui.panelCollapsed = !state.ui.panelCollapsed; notify(); },
  showPanel: () => { state.ui.panelCollapsed = false; notify(); },
  stopPlacing: () => { Object.assign(state, {tool: null, rowAnchor: null}); state.ui.lastPlaced = null; updateGhost(); notify(); },
  setUtility: u => edit(() => { state.utility = u; }),
  setTool(id){ state.tool = state.tool === id ? null : id; state.ui.lastPlaced = null; state.selected = null; state.rowAnchor = null; state.assignFrom = null; view.setOutline(); updateGhost(); refresh(); },
  setPlaceMode(mode){ state.placeMode = mode; state.rowAnchor = null; updateGhost(); refresh(); },
  togglePower(){ state.powered = !state.powered; state.powerStart = performance.now(); view.rebuildLinks(); refresh(); },
  loadPreset: name => loadLayout(PRESETS[name]),
  openLayout(layout){
    if (!state.ui.preview && !sameLayout(snapshot(), layout) && !window.confirm(tr('libraryReplace'))) return false;
    loadLayout(layout);
    return true;
  },
  toggleFailed,
  cascade,
  backDrill,
  setPlacePhase: n => setView(() => { n = Math.min(Math.max(n, 1), MAX_PHASE); state.phase = n; if (state.viewPhase !== null && n > state.viewPhase) state.viewPhase = null; }),
  setViewPhase: n => setView(() => { state.viewPhase = n; }),
  setHeadroomType: type => setView(() => { state.headroomType = type; }),
  setEnergy,
  setOwnership,
  setMode,
  pinDesign,
  clearPinned,
  swapPinned,
  pinFromLink,
  setFabricLinks: bundles => view.setFabricLinks(bundles),
  saveLab,
  setFabric,
  applyRepair,
  generateGoal,
  openMethod: section => { state.ui.method = section; notify(); },
  closeMethod: () => { state.ui.method = null; notify(); },
  openPractice: () => { state.ui.practice = 'ready'; notify(); },
  closePractice, changePracticeParam,
  setItemPhase,
  setFeedChoice,
  toggleAssignMode,
  restoreAll,
  setLang: switchLang,
  toggleTheme,
  startTutorial,
  tutorialNext: () => { stepTutorial(hallModel(), true); refresh(); },
  exitTutorial: () => { state.tutorial = null; notify(); },
  startScenario,
  exitScenario: () => { state.scenario = null; notify(); },
  dismissTutorialOffer: () => { markTutorialSeen(); notify(); },
  undo,
  redo,
  resetView: () => frameHall(true),
  aimAisle: pose => view.aimAisle(pose),
  savePreview,
  returnToDraft,
  copyEmbed: () => { void copyEmbed(); },
  copyShareLink: () => { void copyShareLink(); },
  importUsdFile: file => { void importUsdFile(file); },
  exportUsd: () => { void exportUsd(); },
  exportLayout: () => { void exportLayout(); },
  exportReport: () => { void exportReport(); },
  saveImage: () => { void saveImage(); },
  exportHint,
};

// First visit (no share link, nothing saved, tutorial never started or dismissed): offer the tutorial.
// Read before the panel mounts, so the offer is not missing from its first render
const firstVisit = !initialLink && restoreLayout(CAT, GRID) === null;
state.ui.tutorialOffer = firstVisit && !tutorialSeen();
state.ui.dark = isDark();
restoreEnergy();
restoreMode();
restorePinned();
restoreOwnership();
mountUI(actions, stage, $('#panel'));
void initExport();
initAnalytics();

// Observe both imports immediately. Neither module may start handling input on its own.
async function bootScene(){
  const [scene, sceneControls] = await Promise.all([import('./scene.ts'), import('./controls.ts')]);
  view = scene;
  const el = view.initScene(stage);
  // Keyboard path into the 3D view (see the keyboard section); the labels are re-read when the language changes
  el.tabIndex = 0;
  el.setAttribute('role', 'application');
  labelStage = () => { stage.setAttribute('aria-label', tr('stageRegion')); el.setAttribute('aria-label', tr('stageLabel')); };
  labelStage();
  controls = sceneControls.initControls(el, view.camera, {
    onTap: tap,
    onHover: e => { hoverCell = view.pickCell(e); updateGhost(); showTip(e); },
    onLeave: () => { hoverCell = null; updateGhost(); hideTip(); },
    drag: dragItem,
  });
  tip = document.createElement('div');
  Object.assign(tip, {id: 'hoverTip', hidden: true, ariaHidden: 'true'});
  stage.append(tip);
  // A press starts a drag, an orbit or a tap; the label would only be in the way
  el.addEventListener('pointerdown', hideTip);
  // A first visit lands on the first scenario's starting hall, a bare row of racks that cannot power on: the reasons
  // on screen are what the app is about. It is only the starting layout, the scenario itself is not running
  const arrival = loadFromLink();
  if (!arrival) showLayout(restoreLayout(CAT, GRID) || startLayout('powerOn', CAT, GRID));
  frameHall(true);
  view.startLoop();
  initKeyboard(el);
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener?.('change', () => { state.ui.dark = isDark(); view.retheme(); refresh(); });
  window.addEventListener('hashchange', () => {
    const link = loadFromLink();
    if (link){
      frameHall(false);
      if (link === 'opened') reportShare('shared');
    } else if (!location.hash) returnToDraft();
  });
  persistLayout();
  state.ui.scene = 'ready';
  notify();
  reportVisit(arrival === 'opened');
  // Hook for browser automation: dev server and the e2e build (vite build --mode e2e), never in production
  if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') (window as unknown as {__datahall: object}).__datahall = {state, cellToScreen: view.cellToScreen, visibleGhosts: view.visibleGhosts, renderOnce: view.renderOnce, meters: view.meters, flowDots: view.flowDots};
}

void bootScene().catch(error => {
  // Retrying with a fresh page also clears failed module imports and any partial WebGL setup.
  state.ui.scene = view ? 'initFailed' : 'loadFailed';
  stage.querySelector('canvas')?.remove();
  console.warn('3D startup failed', error);
  reportVisit(false);
  notify();
});
