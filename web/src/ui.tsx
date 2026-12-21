// Right-side panel and the overlay on the 3D view (HUD, undo / redo, reset view), rendered with React.
// The app logic stays in main.ts: components read `state`, call `actions`, and re-render on notify() (store.ts).
// DOM ids and data-* attributes are part of the contract with the browser smoke tests (e2e/); keep them stable.
import {StrictMode, useEffect, useMemo, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {CABLES, CATALOG, CAT, CATALOG_VERSION} from './catalog.ts';
import {cableLabel, fabricText, hallFabric, IN_RACK_M, netLabel, networkOf, NETWORKS, OVERSUBSCRIPTION, RUN} from './fabric.ts';
import type {FabricOptions, HallFabric} from './fabric.ts';
import {fabricGrowth, fabricPhaseText} from './fabric-growth.ts';
import {EthernetComparisonPanel} from './ethernet-comparison-panel.tsx';
import {DesignLinks, type LinkControls} from './fabric-links-panel.tsx';
import {FabricDrillPanel} from './fabric-drill-panel.tsx';
import {starterLab} from './lab-export.ts';
import {LabPanel} from './lab-panel.tsx';
import {LabSim} from './lab-sim-panel.tsx';
import {toItems} from './edit.ts';
import {fmt, MODEL_VERSION, PUE_FACTORS, UTILITY_OPTIONS} from './sim.ts';
import {compareRacks, hallCells} from './compare.ts';
import {addCounts, planRepair} from './repair.ts';
import type {RepairOption, SupportType} from './repair.ts';
import type {Goal} from './goal.ts';
import {RackInspector} from './rack-inspector-panel.tsx';
import {SourceList} from './source-list.tsx';
import {SCENARIO_IDS, scenarioResult, startLayout} from './scenarios.ts';
import type {ScenarioId} from './scenarios.ts';
import {annualEnergy, fmtEnergy, fmtMoney, LOAD_RANGE, PRICE_RANGE} from './energy.ts';
import type {EnergyInputs} from './energy.ts';
import {BANDS, MAINT_RANGE, YEAR_OPTIONS, ownership} from './ownership.ts';
import type {OwnershipInputs} from './ownership.ts';
import {scaleRefs} from './scale.ts';
import {GRID, keyOf, nearest, FEEDS, occupiedCells, anchorKey, centerX, newWidth} from './grid.ts';
import {canFail} from './redundancy.ts';
import {state} from './state.ts';
import {PANEL_MODES} from './state.ts';
import type {Notice, PanelMode} from './state.ts';
import {phasesIn, growthPlan, headroom, MAX_PHASE} from './growth.ts';
import {reasonText, LANGS, getLang, htmlLang, tr, loc, catName, catNote, catSpec} from './i18n.ts';
import type {MessageKey} from './i18n.ts';
import {useStateVersion} from './store.ts';
import {hallModel} from './model.ts';
import {PinnedPanel} from './pinned-panel.tsx';
import {DrillPanel} from './drill-panel.tsx';
import {CoolingPanel} from './cooling-panel.tsx';
import {ServiceNetworks} from './service-networks-panel.tsx';
import {PowerChainPanel} from './power-chain-panel.tsx';
import {BudgetPanel} from './budget-panel.tsx';
import {WorkloadPanel} from './workload-panel.tsx';
import {EquipmentTrialPanel} from './equipment-trial-panel.tsx';
import {LibraryPanel} from './library-panel.tsx';
import type {HallModel, SupplyInfo} from './model.ts';
import type {ReasonKind} from './redundancy.ts';
import type {PresetName} from './layout.ts';
import type {CatalogItem, FeedField, Item, Layout, Part} from './types.ts';
import {STEPS, LAST, RACKS} from './tutorial.ts';
import type {TutorialStep} from './tutorial.ts';

// Actions triggered by the panel, implemented in main.ts
export interface Actions {
  removeItem(key: string): void;
  togglePanel(): void;
  showPanel(): void;
  stopPlacing(): void;
  setUtility(u: number): void;
  setTool(id: string): void;
  setPlaceMode(mode: 'one' | 'row'): void;
  togglePower(): void;
  loadPreset(name: PresetName): void;
  openLayout(layout: Layout): boolean;
  toggleFailed(key: string): void;
  cascade(): void;
  backDrill(): void;
  setPlacePhase(n: number): void;
  setViewPhase(n: number | null): void;
  setHeadroomType(type: string): void;
  setEnergy(change: Partial<EnergyInputs>): void;
  setOwnership(change: Partial<OwnershipInputs>): void;
  setMode(mode: PanelMode): void;
  pinDesign(): void;
  clearPinned(): void;
  swapPinned(): void;
  pinFromLink(text: string): void;
  setFabricLinks: LinkControls['draw'];
  setFabric(change: Partial<FabricOptions>): void;
  saveLab(text: string): Promise<boolean>;
  applyRepair(index: number): void;
  generateGoal(goal: Goal): void;
  startScenario(id: ScenarioId): void;
  exitScenario(): void;
  openMethod(section: MethodSection): void;
  closeMethod(): void;
  openPractice(): void;
  closePractice(): void;
  changePracticeParam(param: string): void;
  setItemPhase(key: string, phase: number): void;
  setFeedChoice(key: string, field: FeedField, value: string): void;
  toggleAssignMode(key: string): void;
  restoreAll(): void;
  setLang(id: string): void;
  toggleTheme(): void;
  startTutorial(): void;
  tutorialNext(): void;
  exitTutorial(): void;
  dismissTutorialOffer(): void;
  undo(): void;
  redo(): void;
  resetView(): void;
  aimAisle(pose: import('./aisle.ts').Pose | null): string | null;
  savePreview(): void;
  returnToDraft(): void;
  copyShareLink(): void;
  copyEmbed(): void;
  importUsdFile(file: File): void;
  exportUsd(): void;
  exportLayout(): void;
  exportReport(): void;
  saveImage(): void;
  exportHint(): string;
}

let actions: Actions;

export function mountUI(a: Actions, stage: HTMLElement, panel: HTMLElement): void{
  actions = a;
  createRoot(panel).render(<StrictMode><App stage={stage} /></StrictMode>);
}

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const bad: CSSProperties = {color: 'var(--bad)'};
const muted: CSSProperties = {color: 'var(--muted)'};

function App({stage}: {stage: HTMLElement}){
  const version = useStateVersion();
  const lang = getLang();
  const ready = state.ui.scene === 'ready';
  const model = useMemo(hallModel, [version, lang]);
  useEffect(() => {
    document.title = tr('title');
    document.documentElement.lang = htmlLang();
  }, [lang]);
  return (
    <>
      {createPortal(ready ? <StageOverlay model={model} /> : <SceneStatus />, stage)}
      {ready && <PanelBar model={model} />}
      <Header />
      {ready ? <Editor model={model} version={version} /> : (
        <fieldset id="pendingEditor" disabled inert>
          <Builder />
          <Presets />
        </fieldset>
      )}
      <Method />
      <Practice />
    </>
  );
}

function SceneStatus(){
  const status = state.ui.scene;
  return (
    <div id="sceneStatus">
      {status === 'loading'
        ? <p role="status">{tr('sceneLoading')}</p>
        : <div>
            <p role="alert">{tr(status === 'loadFailed' ? 'sceneLoadFailed' : 'sceneInitFailed')}</p>
            <button type="button" id="sceneRetry" onClick={() => location.reload()}>{tr('sceneRetry')}</button>
          </div>}
    </div>
  );
}

function Editor({model, version}: {model: HallModel; version: number}){
  // The two tabs share the exact wiring. A failed switch rack takes its original
  // slots offline without moving the remaining switches to different racks.
  const network = model.planned.filter(i => CAT[i.type].gpus || CAT[i.type].radix);
  const wiring = JSON.stringify([state.fabric, network.map(i => [i.type, i.x, i.z])]);
  const fabric = useMemo(() => hallFabric(network, CAT, CABLES, state.fabric), [wiring]);
  const offline = network.filter(i => CAT[i.type].radix && state.failed.has(keyOf(i.x, i.z))).map(i => keyOf(i.x, i.z));
  const [enabled, onToggle] = useState(true);
  const controls = {enabled, onToggle, draw: actions.setFabricLinks};
  const drillKey = JSON.stringify([wiring, state.viewPhase, offline]);
  return (
    <>
      <SharePreview />
      <Tutorial model={model} version={version} />
      <ScenarioCard model={model} />
      <Builder />
      <Capacity model={model} />
      <h2 id="hInfo">{tr('hInfo')}</h2>
      <Info model={model} />
      <ModeTabs />
      {/* Groups stay mounted and are only hidden, so a half-typed form survives switching */}
      <ModePanel mode="learn">
        <Scenarios />
        <Presets />
        <Compare model={model} />
      </ModePanel>
      <ModePanel mode="design">
        <LibraryPanel onOpen={actions.openLayout} />
        <BudgetPanel onOpen={actions.openLayout} />
        <GoalForm />
        <WorkloadPanel model={model} onOpen={actions.openLayout} />
        <Growth model={model} />
        <Energy model={model} />
        <EquipmentTrialPanel model={model} />
        <Fabric fabric={fabric}>
          {state.ui.mode === 'design' && fabric.planes.length > 0 && <DesignLinks key={drillKey} planes={fabric.planes} controls={controls} />}
          {fabric.planes.length > 0 && <LabPanel key={wiring} fabric={fabric} onSave={actions.saveLab} />}
        </Fabric>
        <EthernetComparisonPanel model={model} />
        <PinnedPanel actions={actions} />
      </ModePanel>
      <ModePanel mode="drill">
        <DrillPanel model={model} actions={actions} />
        <PowerChainPanel model={model} />
        <CoolingPanel model={model} />
        <FabricDrillPanel key={drillKey} fabric={fabric} controls={controls} />
        <ServiceNetworks model={model} />
      </ModePanel>
      <Share notice={state.ui.share} />
      <Usd notice={state.ui.usd} />
      <p className="foot">{tr('foot')}</p>
    </>
  );
}

function StageOverlay({model}: {model: HallModel}){
  const s = model.totals;
  return (
    <>
      <div id="hud">
        <div><b id="hGpu">{s.gpus.toLocaleString()}</b><span>GPU</span></div>
        <div><b id="hIt">{fmt(s.it)}</b><span>{tr('hudIt')}</span></div>
        <div><b id="hPue">{s.it ? s.pue.toFixed(2) : '–'}</b><span>{tr('hudPue')}</span></div>
        {s.it > 0 && <p id="hScale">{tr('hudScale', {sparks: scaleRefs(s.it).sparks.toLocaleString(), homes: scaleRefs(s.it).homes.toLocaleString()})}</p>}
      </div>
      <Verdict model={model} />
      <StageBar />
      {/* Keyboard cursor in the 3D view (main.ts): where the arrows are pointing, for screen readers */}
      <p id="cursorStatus" className="sr-only" role="status">{cursorText()}</p>
      <div id="stageTools">
        <button id="undo" type="button" title={MAC ? '⌘Z' : 'Ctrl+Z'} aria-keyshortcuts="Meta+Z Control+Z" disabled={!state.ui.canUndo} onClick={() => actions.undo()}>{tr('undo')}</button>
        <button id="redo" type="button" title={MAC ? '⇧⌘Z' : 'Ctrl+Y'} aria-keyshortcuts="Meta+Shift+Z Control+Y" disabled={!state.ui.canRedo} onClick={() => actions.redo()}>{tr('redo')}</button>
        <button id="camReset" type="button" onClick={() => actions.resetView()}>{tr('camReset')}</button>
      </div>
    </>
  );
}

// The hall's state in a few words, shared by the verdict on the 3D view and the panel bar on narrow screens
function hallStatus(model: HallModel): [text: string, cls: 'warn' | 'ok' | 'bad']{
  if (model.blocking) return [tr(state.powered ? 'barPoweredAlert' : 'barBlocked', {n: model.reasons.length}), 'bad'];
  if (!model.totals.it) return [tr(state.powered ? 'barPoweredIdle' : 'barEmpty'), 'warn'];
  return [tr(state.powered ? 'barPowered' : 'barReady'), 'ok'];
}

// A drill or phase filter can leave a running hall short of capacity or without any active IT load.
function canTogglePower(model: HallModel): boolean{
  return state.powered || (model.totals.it > 0 && !model.blocking);
}

function powerButtonClass(model: HallModel){
  if (!state.powered) return undefined;
  return model.blocking ? 'on bad' : 'on';
}

// Verdict on the 3D view (wide screens; CSS hides it on narrow ones, which have the panel bar): whether the hall can power
// on, the reasons when it cannot, and the power button, so none of it waits below the fold of the panel. The reasons are the
// short phrases of the N+1 list (blockingReasons); the full sentences stay in the capacity check, which is the live region
const VERDICT_REASONS = 4;
function Verdict({model}: {model: HallModel}){
  const [text, cls] = hallStatus(model);
  const {reasons} = model;
  const canPower = canTogglePower(model);
  return (
    <div id="verdict" className={cls} role="group" aria-label={tr('hCheck')}>
      <strong id="verdictStatus">{text}</strong>
      {reasons.length > 0 && (
        <ul id="verdictReasons">
          {reasons.slice(0, VERDICT_REASONS).map((r, i) => <li key={i}>{reasonText(r)}</li>)}
          {reasons.length > VERDICT_REASONS && <li>{tr('verdictMore', {n: reasons.length - VERDICT_REASONS})}</li>}
        </ul>
      )}
      {(canPower || cls === 'bad') && (
        <div className="row">
          {canPower && <button type="button" id="stagePower" className={powerButtonClass(model)} onClick={() => actions.togglePower()}>{tr(state.powered ? 'verdictPowerOff' : 'powerOn')}</button>}
          {cls === 'bad' && <button type="button" className="link" id="verdictFix" onClick={() => scrollPanelTo('#issues')}>{tr('verdictFix')}</button>}
        </div>
      )}
    </div>
  );
}

// What the keyboard cursor is on, empty until the arrow keys are used
function cursorText(): string{
  const c = state.cursor;
  if (!c) return '';
  const it = state.items.get(anchorKey(state.items, c));
  return it ? tr('cursorOn', {name: catName(CAT[it.type]), loc: loc(c.x, c.z)}) : tr('cursorEmpty', {loc: loc(c.x, c.z)});
}

// Narrow screens only (hidden by CSS on wide ones): what a tap on the 3D view will do, with the matching buttons,
// so a phone user does not have to scroll the panel to see the current mode or the selected device
function StageBar(){
  const sel = state.selected ? state.items.get(state.selected) : undefined;
  let text: string, buttons: ReactNode;
  if (state.assignFrom){
    const from = state.items.get(state.assignFrom), key = state.assignFrom;
    text = tr('barAssign', {name: from ? catName(CAT[from.type]) : ''});
    buttons = <button type="button" onClick={() => actions.toggleAssignMode(key)}>{tr('barDone')}</button>;
  } else if (state.tool){
    const name = catName(CAT[state.tool]), n = [...state.items.values()].filter(it => it.type === state.tool).length;
    text = state.placeMode === 'row' ? tr(state.rowAnchor ? 'barRowEnd' : 'barRowStart', {name})
      : state.ui.lastPlaced === state.tool ? tr('barPlaced', {name, n}) : tr('barPlace', {name});
    buttons = <button type="button" id="barDone" onClick={() => actions.stopPlacing()}>{tr('barDone')}</button>;
  } else if (sel && state.selected){
    const key = state.selected;
    text = `${catName(CAT[sel.type])} · ${loc(sel.x, sel.z)}`;
    buttons = <>
      <button type="button" id="barDetails" onClick={() => { actions.showPanel(); scrollPanelTo('#hInfo'); }}>{tr('barDetails')}</button>
      <button type="button" id="barRemove" onClick={() => actions.removeItem(key)}>{tr('barRemove')}</button>
    </>;
  } else return null;
  return <div id="stageBar" aria-live="polite"><span>{text}</span><div className="row">{buttons}</div></div>;
}

// Scroll the panel so an element sits just below its sticky top bar (after React has rendered the expanded panel)
function scrollPanelTo(selector: string){
  requestAnimationFrame(() => {
    const el = document.querySelector(selector), panel = document.querySelector('#panel');
    if (!el || !panel) return;
    const top = (document.querySelector('#panelBar')?.getBoundingClientRect().bottom ?? panel.getBoundingClientRect().top) + 8;
    panel.scrollBy({top: el.getBoundingClientRect().top - top});
  });
}

// Narrow screens only: hall status and a button that folds the panel away so the 3D view gets the whole screen
function PanelBar({model}: {model: HallModel}){
  const collapsed = state.ui.panelCollapsed;
  useEffect(() => { document.body.classList.toggle('panel-collapsed', collapsed); }, [collapsed]);
  const [text, cls] = hallStatus(model);
  return (
    <div id="panelBar">
      <span id="panelStatus" className={cls}>
        {text}
        {state.powered && model.blocking && <small>{reasonText(model.reasons[0])}</small>}
      </span>
      <button type="button" id="panelToggle" aria-expanded={!collapsed} onClick={() => actions.togglePanel()}>{tr(collapsed ? 'panelShow' : 'panelHide')}</button>
    </div>
  );
}

function SharePreview(){
  const preview = state.ui.preview;
  if (!preview) return null;
  return (
    <section id="sharePreview" className="tutorial" aria-labelledby="previewTitle">
      <strong id="previewTitle">{tr('previewTitle')}</strong>
      <p>{tr('previewHint')}</p>
      <div className="row">
        <button type="button" id="previewSave" onClick={actions.savePreview}>{tr('previewSave')}</button>
        <button type="button" id="previewReturn" onClick={actions.returnToDraft}>{tr(preview.hasDraft ? 'previewReturn' : 'previewStart')}</button>
      </div>
      {preview.saveFailed && <p role="alert" style={bad}>{tr('previewFailed')}</p>}
    </section>
  );
}

function Header(){
  return (
    <>
      <div className="head">
        <h1>{tr('title')}</h1>
        <div className="row seg lang" id="lang" role="group" aria-label={tr('language')}>
          {LANGS.map(l => <button key={l.id} type="button" data-lang={l.id} lang={l.html} aria-pressed={l.id === getLang()} onClick={() => actions.setLang(l.id)}>{l.label}</button>)}
        </div>
      </div>
      <p className="sub">{tr('subtitle')}</p>
      <div className="sub method-open">
        <span className="head-links">
          <button type="button" className="link" id="methodOpen" onClick={() => actions.openMethod('intro')}>{tr('methodOpen')}</button>
          <button type="button" className="link" id="practiceOpen" onClick={() => actions.openPractice()}>{tr('practiceOpen')}</button>
        </span>
        {/* Dark theme switch (main.ts's toggleTheme): pressed while the dark theme shows, whether chosen here or by the system */}
        <span className="seg"><button type="button" id="theme" aria-pressed={state.ui.dark} onClick={() => actions.toggleTheme()}>{tr('themeDark')}</button></span>
      </div>
    </>
  );
}

// Methodology and assumptions, in a modal dialog opened from the header or from "How it works" links next to the sections it explains.
// Figures quoted in the text come from the catalog and PUE_FACTORS, so the explanation cannot drift from the model
export type MethodSection = 'intro' | 'checks' | 'pue' | 'cost' | 'planning' | 'fabric' | 'devices';
const MethodLink = ({section, label = 'methodMore'}: {section: MethodSection; label?: 'methodMore' | 'methodHow'}) =>
  <button type="button" className="link" data-method={section} onClick={() => actions.openMethod(section)}>{tr(label)}</button>;

// The practice lab on the starter plan (header link `#practiceOpen`, or ?lab). The lab section in Design opens the
// same dialog on the hall's own fabric
function Practice(){
  const lab = useMemo(() => starterLab(CAT, CABLES), []);
  return state.ui.practice && lab ? <LabSim lab={lab} starter initialMode={state.ui.practice}
    onParamChange={actions.changePracticeParam} onClose={() => actions.closePractice()} /> : null;
}

function Method(){
  const ref = useRef<HTMLDialogElement>(null), section = state.ui.method;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (section && !d.open) d.showModal();
    if (!section && d.open) d.close();
    if (section) document.getElementById('m-' + section)?.scrollIntoView({block: 'start'});
  }, [section]);
  const {liquid, air, losses} = PUE_FACTORS, f = (n: number) => n.toFixed(2);
  const src = (href: string, text: string) => <p className="src">{tr('methodSource')} <a href={href} target="_blank" rel="noopener noreferrer">{text}</a></p>;
  return (
    <dialog ref={ref} id="method" className="method" aria-labelledby="methodTitle" onClose={() => { if (state.ui.method) actions.closeMethod(); }}
      onClick={e => { if (e.target === ref.current) actions.closeMethod(); }}>
      <div className="method-head">
        <h2 id="methodTitle">{tr('methodTitle')}</h2>
        <button type="button" id="methodClose" onClick={() => actions.closeMethod()}>{tr('methodClose')}</button>
      </div>
      <div className="method-body">
        <section id="m-intro"><p>{tr('mIntro')}</p><p className="src" id="methodVersions">{tr('mVersions', {catalog: CATALOG_VERSION, model: MODEL_VERSION})}</p></section>
        <section id="m-checks">
          <h3>{tr('mHChecks')}</h3>
          <p>{tr('mChecksIntro')}</p>
          <ul>
            <li>{tr('mDist', {cap: CAT.rpp.dist ?? 0})}</li>
            <li>{tr('mLiquid', {cap: CAT.cdu.liqCool ?? 0, ovh: CAT.cdu.ovh ?? 0})}</li>
            <li>{tr('mAir', {cap: CAT.crah.airCool ?? 0, ovh: CAT.crah.ovh ?? 0})}</li>
            <li>{tr('mNetwork', {ports: CAT.ib.ports ?? 0, eth: CAT.sx.ports!, total: CAT.sx6.ports!})}</li>
            <li>{tr('mUtility')}</li>
          </ul>
          <p>{tr('mPerDevice')}</p>
        </section>
        <section id="m-pue">
          <h3>{tr('mHPue')}</h3>
          <p className="formula">{tr('mPueFormula', {liq: f(liquid), air: f(air), loss: f(losses)})}</p>
          <p>{tr('mPueWhy', {liq: f(liquid), air: f(air), airPue: f(1 + air + losses), liqPue: f(1 + liquid + losses)})}</p>
          <p>{tr('mPueLeaves')}</p>
          {src('https://intelligence.uptimeinstitute.com/resource/uptime-institute-global-data-center-survey-2025', 'Uptime Institute Global Data Center Survey 2025')}
        </section>
        <section id="m-cost">
          <h3>{tr('mHCost')}</h3>
          <p>{tr('mCost')}</p>
          <p>{tr('mEnergy')}</p>
          <p>{tr('mOwnership')}</p>
          {src('https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=table_5_03', 'US EIA, Electric Power Monthly, table 5.3')}
        </section>
        <section id="m-planning">
          <h3>{tr('mHPlanning')}</h3>
          <p>{tr('mPlanning')}</p>
        </section>
        <section id="m-fabric">
          <h3>{tr('mHFabric')}</h3>
          <p>{tr('mFabric', {types: CATALOG.filter(t => t.fabric === 'x800').map(catName).join(tr('listSep')), k: CAT.ib.radix ?? 0, max: ((CAT.ib.radix ?? 0) ** 2 / 2).toLocaleString()})}</p>
          <p>{tr('mFabricSpectrumx')}</p>
          <p>{tr('mFabricCables', {classes: CABLES.map(cableLabel).join(tr('listSep'))})}</p>
          <p>{tr('mFabricLeaves')}</p>
          <ul className="devices">
            {CABLES.map(c => <li key={c.id} data-cable={c.id}><strong>{cableLabel(c)}</strong><SourceList t={c} /></li>)}
          </ul>
        </section>
        <section id="m-devices">
          <h3>{tr('mHDevices')}</h3>
          <p>{tr('mDevicesIntro')}</p>
          <ul className="devices">
            {CATALOG.map(t => <li key={t.id} data-t={t.id}><strong>{catName(t)}</strong> {catNote(t)}<SourceList t={t} /></li>)}
          </ul>
        </section>
      </div>
    </dialog>
  );
}

function Builder(){
  // Phase buttons: existing phases plus a "next phase" one shown as "+", up to MAX_PHASE
  const phases = phasesIn([...state.items.values()]), next = (phases.at(-1) || 1) + 1;
  const phaseButtons = [...new Set([...phases, 1, state.phase])].sort((a, b) => a - b).concat(state.phase === next || next > MAX_PHASE ? [] : [next]);
  const hint = state.placeMode !== 'row' ? '' : !state.tool ? tr('rowHintTool') : tr(state.rowAnchor ? 'rowHintEnd' : 'rowHintStart');
  return (
    <>
      <h2>{tr('hUtility')}</h2>
      <div className="row seg" id="utility" role="group" aria-label={tr('hUtility')}>
        {UTILITY_OPTIONS.map(u => <button key={u} type="button" data-u={u} aria-pressed={u === state.utility} onClick={() => actions.setUtility(u)}>{u} MW</button>)}
      </div>
      <div className="h2row">
        <h2>{tr('hDevices')}</h2>
        <div className="row seg mini" id="placeMode" role="group" aria-label={tr('placeMode')}>
          {(['one', 'row'] as const).map(mode =>
            <button key={mode} type="button" data-mode={mode} aria-pressed={state.placeMode === mode} onClick={() => actions.setPlaceMode(mode)}>{tr(mode === 'one' ? 'placeOne' : 'placeRow')}</button>)}
        </div>
      </div>
      <div className="h2row sub-row">
        <span>{tr('placePhase')}</span>
        <div className="row seg mini" id="placePhase" role="group" aria-label={tr('placePhase')}>
          {phaseButtons.map(n => {
            const isNew = n === next && !phases.includes(n) && state.phase !== n;
            return <button key={n} type="button" data-phase={n} aria-pressed={state.phase === n} aria-label={isNew ? tr('phaseNew') : undefined} onClick={() => actions.setPlacePhase(n)}>{isNew ? '+' : n}</button>;
          })}
        </div>
      </div>
      <p className="sub" id="placeHint" hidden={!hint}>{hint}</p>
      <div className="palette" id="palette">
        {CATALOG.map(t => {
          const bits = catSpec(t);
          return (
            <button key={t.id} type="button" className="chip" data-t={t.id} aria-pressed={state.tool === t.id} onClick={() => actions.setTool(t.id)}>
              <i style={{background: `var(${t.c})`}}></i><div><strong>{catName(t)}</strong><small>{bits}</small></div>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Gauge({label, value, cap, cssVar, text}: {label: string; value: number; cap: number; cssVar: string; text?: string}){
  const pct = cap ? Math.min(100, value / cap * 100) : (value ? 100 : 0);
  const over = value > cap;
  return (
    <div className="gauge">
      <div className="top"><span>{label}</span><em style={{color: over ? 'var(--bad)' : 'inherit'}}>{text ?? `${fmt(value)} / ${fmt(cap)}`}</em></div>
      <div className="bar"><i style={{width: `${pct}%`, background: `var(${over ? '--bad' : cssVar})`}}></i></div>
    </div>
  );
}

function Capacity({model}: {model: HallModel}){
  const s = model.totals;
  // Notes about the current view come first, then hall-wide total checks, then per-device overloads
  const issues = [
    ...(state.viewPhase !== null ? [{lvl: 'warn', txt: tr('viewIssues', {n: state.viewPhase})}] : []),
    ...(state.failed.size ? [{lvl: 'warn', txt: tr('drillIssues', {n: state.failed.size})}] : []),
    ...s.issues, ...model.perDevice,
  ];
  return (
    <>
      <div className="h2row"><h2>{tr('hCheck')}</h2><MethodLink section="checks" label="methodHow" /></div>
      <div id="gauges">
        <Gauge label={tr('gaugeDist')} value={s.it} cap={s.dist} cssVar="--copper" />
        <Gauge label={tr('gaugeLiquid')} value={s.liqHeat} cap={s.liqCap} cssVar="--coolant" />
        <Gauge label={tr('gaugeAir')} value={s.airHeat} cap={s.airCap} cssVar="--air" />
        <Gauge label={tr('gaugeNetwork')} value={s.gpus} cap={s.ports} cssVar="--net" text={tr('ports', {used: s.gpus, total: s.ports})} />
        <Gauge label={tr('gaugeUtility')} value={s.facility} cap={state.utility * 1000} cssVar="--ink" />
        <div className="gauge"><div className="top"><span>{tr('gaugeCapex')}</span><em>{tr('capex', {m: s.capex.toFixed(1)})}</em></div></div>
      </div>
      <ul className="issues" id="issues" aria-live="polite">
        {!s.it
          ? <li className="warn">{tr(state.powered ? 'barPoweredIdle' : 'issueEmpty')}</li>
          : <>
            {issues.map((i, n) => <li key={n} className={i.lvl}>{i.txt}</li>)}
            {!model.blocking && <li className="ok">{tr('issueOk')}</li>}
          </>}
      </ul>
      <Repair model={model} />
      {/* After power-on, a failure drill that breaks the checks still allows powering off */}
      <button id="power" type="button" className={powerButtonClass(model)} disabled={!canTogglePower(model)} onClick={() => actions.togglePower()}>
        {tr(state.powered ? 'powerOff' : 'powerOn')}
      </button>
    </>
  );
}

// How to fix a hall that cannot power on (repair.ts): each option as one sentence with an Apply button. Hidden during the tutorial,
// which teaches adding the units by hand. Planning runs only when the calculated devices or the feed change
const SUPPORT_TEXT: Record<SupportType, 'repairRpp' | 'repairCdu' | 'repairCrah' | 'repairIb'> = {rpp: 'repairRpp', cdu: 'repairCdu', crah: 'repairCrah', ib: 'repairIb'};
// Intl's Chinese list puts no space between 和 and a number; this app spaces numbers and Latin text in Chinese
const list = (parts: string[]) => new Intl.ListFormat(getLang() === 'zh' ? 'zh' : 'en-GB', {type: 'conjunction'}).format(parts).replace(/和(?=[0-9A-Za-z])/g, '和 ');
function repairSentence(o: RepairOption): string{
  const steps: string[] = [];
  if (o.utility !== null) steps.push(tr('repairUtility', {u: o.utility}));
  if (o.remove.length) steps.push(tr('repairRemove', {n: o.remove.length, name: catName(CAT[o.remove[0].type])}));
  const counts = addCounts(o);
  if (counts.length) steps.push(tr('repairAdd', {list: list(counts.map(([t, n]) => tr(SUPPORT_TEXT[t], {n})))}));
  return tr('repairSentence', {steps: steps.join(tr('repairThen'))});
}
function Repair({model}: {model: HallModel}){
  const signature = `${state.utility}|${[...occupiedCells(state.items.values())].join(' ')}|${model.active.map(i => `${i.type}@${i.x},${i.z}${JSON.stringify(i.feeds ?? '')}`).join(' ')}`;
  const options = useMemo(() => model.blocking && model.totals.it ? planRepair(model.active, CAT, state.utility, occupiedCells(state.items.values()), GRID) : null, [signature, model.blocking]);
  if (!options || state.tutorial !== null) return null;
  return (
    <div className="repair" id="repair">
      <strong>{tr('repairTitle')}</strong>
      {options.length === 0 && <p>{tr('repairNone')}</p>}
      {options.map((o, i) => (
        <div key={i} className="repair-option" data-option={i}>
          <p>{i > 0 && tr('repairOr')}{repairSentence(o)}{!o.passes && <> {tr(o.manualBlock ? 'repairManual' : 'repairPartial')}</>}</p>
          <button type="button" id={i ? 'repairApplyAlt' : 'repairApply'} onClick={() => actions.applyRepair(i)}>{tr('repairApply')}</button>
        </div>
      ))}
      <p className="sub">{tr('repairWhere')}</p>
    </div>
  );
}

type Row = [string, ReactNode];

// Supply relations in the details panel: CDUs and RPPs show their load, other devices pick which unit supplies coolant and power.
// The first option is nearest (the current nearest unit in parentheses); if the manually assigned unit is out of the calculation
// (failure drill), the actual connection is the nearest one
function supplyRows(t: CatalogItem, info: SupplyInfo | undefined, key: string): Row[]{
  if (!info) return [];
  const rows: Row[] = [];
  if (info.supply){
    const {loadKw, capacityKw, consumers, overloaded} = info.supply;
    const text = `${fmt(loadKw)} / ${fmt(capacityKw)}`;
    rows.push([tr('rowLoad'), overloaded ? <span style={bad}>{text + tr('overloadedSuffix')}</span> : text], [tr('rowConsumers'), tr('deviceCount', {n: consumers.length})]);
  }
  const source = (field: FeedField, label: string, row: 'rowCoolantFrom' | 'rowPowerFrom', needed: boolean) => {
    if (!needed) return;
    const s = info.links?.[field];
    const all = [...state.items.values()].filter(i => i.type === FEEDS[field].type);
    if (!all.length){ rows.push([tr(row), <span style={bad}>{tr('noSupply', {label})}</span>]); return; }
    const it = info.item, want = it.feeds?.[field];
    const near = nearest(it, info.active.filter(i => i.type === FEEDS[field].type))?.a;
    const loadOf = (i: Item) => { const a = info.active.find(a => a.x === i.x && a.z === i.z), sup = a && info.loads.supplies.get(a); return sup ? `${fmt(sup.loadKw)} / ${fmt(sup.capacityKw)}` : tr('statusFailed'); };
    const value = want && all.some(i => i.x === want[0] && i.z === want[1]) ? `${want[0]},${want[1]}` : 'auto';
    const options = all.sort((a, b) => Math.hypot(a.x - centerX(it), (a.z - it.z) * 2) - Math.hypot(b.x - centerX(it), (b.z - it.z) * 2));
    rows.push([tr(row), <>
      <select data-feed={field} aria-label={tr(row)} value={value} onChange={e => actions.setFeedChoice(key, field, e.target.value)}>
        <option value="auto">{tr('feedNearest', {source: near ? tr('supplyAt', {label, loc: loc(near.x, near.z)}) : tr('feedNone')})}</option>
        {options.map(i => <option key={`${i.x},${i.z}`} value={`${i.x},${i.z}`}>{tr('supplyAt', {label, loc: loc(i.x, i.z)})} · {loadOf(i)}</option>)}
      </select>
      {s && info.loads.supplies.get(s)?.overloaded && <div><span style={bad}>{tr('supplyAt', {label, loc: loc(s.x, s.z)}) + tr('overloadedSuffix')}</span></div>}
    </>]);
  };
  source('coolantSource', 'CDU', 'rowCoolantFrom', (t.kw || 0) > 0 && (t.liq || 0) > 0);
  source('powerFeed', 'RPP', 'rowPowerFrom', (t.kw || 0) > 0);
  return rows;
}

// What a rack holds (catalog parts), as its maker documents it; GPU racks without a published layout say their 3D front is illustrative
function partText(p: Part): string{
  // The height only when a source gives it
  const u = p.u ? tr('partHeight', {u: p.u}) : '', gpus = p.gpus ?? 0, cpus = p.cpus ?? 0;
  switch (p.kind){
    case 'compute': return tr('partCompute', {n: p.n, u, gpus, cpus});
    case 'tor': return tr('partTor', {n: p.n});
    case 'nvswitch': return tr('partNvswitch', {n: p.n, u});
    case 'scaleup': return tr('partScaleUp', {n: p.n, u});
    case 'power': return tr('partPower', {n: p.n, u, psus: p.psus, kw: p.kw ?? 0});
    case 'system': return tr('partSystem', {n: p.n, u, gpus});
    case 'npunode': return tr('partNpunode', {n: p.n, gpus, cpus});
    case 'ibswitch': return tr('partIbswitch', {n: p.n, u, ports: p.ports ?? 0});
    case 'ethswitch': return tr('partEthswitch', {n: p.n, u, ports: p.ports ?? 0});
  }
}
function Parts({t}: {t: CatalogItem}){
  if (!t.parts) return t.group === 'gpu' ? <p className="sub" id="parts" data-parts="none">{tr('partsNone')}</p> : null;
  return (
    <div className="parts" id="parts" data-parts={t.parts.map(p => `${p.kind}:${p.n}`).join(',')}>
      <strong>{tr('hParts')}</strong>
      <ul>{t.parts.map(p => <li key={p.kind}>{partText(p)}</li>)}</ul>
      <p className="sub">{tr('partsNote')}</p>
      <RackInspector key={t.id} rack={t} describe={partText} />
    </div>
  );
}

function Info({model}: {model: HallModel}){
  const key = state.selected, it = key ? state.items.get(key) : undefined;
  const t = it ? CAT[it.type] : state.tool ? CAT[state.tool] : null;
  if (!t) return <div className="info" id="info">{tr('infoEmpty')}</div>;
  const rows: Row[] = [];
  if (t.kw) rows.push([tr('rowPower'), t.kw + ' kW']);
  if (t.gpus) rows.push([tr('rowGpu'), t.gpus]);
  if (t.kw) rows.push([tr('rowCooling'), t.liq ? tr('liquidPct', {pct: Math.round(t.liq * 100)}) : tr('air')]);
  if (t.liqCool) rows.push([tr('rowLiquidCap'), t.liqCool + ' kW']);
  if (t.airCool) rows.push([tr('rowAirCap'), t.airCool + ' kW']);
  if (t.dist) rows.push([tr('rowDistCap'), t.dist + ' kW']);
  if (t.ports) rows.push([tr('rowPorts'), t.ports]);
  rows.push([tr('rowPrice'), '$' + t.cap + 'M']);
  const failable = !!it && canFail(t), failed = failable && !!key && state.failed.has(key);
  const supplyType = !!it && (it.type === 'cdu' || it.type === 'rpp'), assigning = supplyType && state.assignFrom === key;
  if (it && supplyType){
    const field: FeedField = it.type === 'cdu' ? 'coolantSource' : 'powerFeed';
    const manual = [...state.items.values()].filter(i => { const c = i.feeds?.[field]; return !!c && c[0] === it.x && c[1] === it.z; }).length;
    if (manual) rows.push([tr('rowManual'), tr('deviceCount', {n: manual})]);
  }
  if (failed) rows.push([tr('rowStatus'), <span style={bad}>{tr('statusFailed')}</span>]);
  if (it && key){
    const maxPhase = phasesIn([...state.items.values()]).at(-1) || 1;
    rows.push([tr('rowPhase'),
      <select id="itemPhase" aria-label={tr('rowPhase')} value={it.phase || 1} onChange={e => actions.setItemPhase(key, Number(e.target.value))}>
        {Array.from({length: Math.min(maxPhase + 1, MAX_PHASE)}, (_, i) => i + 1).map(n => <option key={n} value={n}>{tr('phaseN', {n})}</option>)}
      </select>]);
    rows.push(...supplyRows(t, model.supplyByKey.get(keyOf(it.x, it.z)), key));
  }
  const at = it ? tr('infoAt', {x: it.x + 1, z: it.z + 1, loc: loc(it.x, it.z)}) : tr('infoPlaceHint');
  return (
    <div className="info" id="info">
      <strong>{catName(t)}</strong><span style={muted}>{at}</span>
      <table><tbody>{rows.map(([label, value]) => <tr key={label}><td>{label}</td><td>{value}</td></tr>)}</tbody></table>
      {it && assigning && <p className="assign-hint">{tr('assignHint', {label: it.type.toUpperCase()})}</p>}
      <Parts t={t} />
      {it && newWidth(it.type) === 2 && !it.widthCells && <p className="warn">{tr('legacyWidth')}</p>}
      <p>{catNote(t)}</p>
      <SourceList t={t} compact />
      {it && key && (
        <div className="row" style={{marginTop: 8}}>
          {supplyType && <button type="button" id="assignToggle" aria-pressed={assigning} onClick={() => actions.toggleAssignMode(key)}>{tr(assigning ? 'assignDone' : 'assignStart')}</button>}
          {failable && <button type="button" id="failToggle" title="F" aria-keyshortcuts="F" onClick={() => actions.toggleFailed(key)}>{tr(failed ? 'drillRestore' : 'drillFail')}</button>}
          <button type="button" id="del" onClick={() => actions.removeItem(key)}>{tr('remove')}</button>
        </div>
      )}
    </div>
  );
}

// Growth planning: cumulative per-phase table, and headroom as of the currently viewed phase
const KIND_LABEL = {dist: 'gaugeDist', liquid: 'gaugeLiquid', air: 'gaugeAir', network: 'gaugeNetwork', utility: 'gaugeUtility'} as const satisfies Record<ReasonKind, MessageKey>;
const pct = (r: number): string => r === Infinity ? '∞' : Math.round(r * 100) + '%';

// Annual energy and electricity cost for the devices in the current calculation (energy.ts). The price field keeps its own text
// while typing, so partial input such as "0." is not rewritten; only valid numbers reach the state
function Energy({model}: {model: HallModel}){
  const {price, load} = state.energy;
  const [priceText, setPriceText] = useState(String(price));
  useEffect(() => { if (Number(priceText) !== price) setPriceText(String(price)); }, [price]);
  const e = annualEnergy(model.totals, state.energy);
  const rows: Row[] = [
    [tr('rowItEnergy'), fmtEnergy(e.itMWh)],
    [tr('rowOverheadEnergy'), fmtEnergy(e.overheadMWh)],
    [tr('rowTotalEnergy'), fmtEnergy(e.totalMWh)],
    [tr('rowAnnualPue'), e.pue.toFixed(2)],
    [tr('rowCost'), <span id="energyCost">{fmtMoney(e.cost)}</span>],
  ];
  return (
    <>
      <h2>{tr('hEnergy')}</h2>
      <div className="energy" id="energy">
        <label>
          <span>{tr('energyPrice')}</span>
          <input id="energyPrice" type="number" inputMode="decimal" min={PRICE_RANGE[0]} max={PRICE_RANGE[1]} step={0.01} value={priceText}
            onChange={ev => { setPriceText(ev.target.value); const v = ev.target.valueAsNumber; if (Number.isFinite(v)) actions.setEnergy({price: v}); }}
            onBlur={() => setPriceText(String(state.energy.price))} />
        </label>
        <label>
          <span>{tr('energyLoad', {pct: Math.round(load * 100)})}</span>
          <input id="energyLoad" type="range" min={LOAD_RANGE[0] * 100} max={LOAD_RANGE[1] * 100} step={5} value={Math.round(load * 100)}
            onChange={ev => actions.setEnergy({load: ev.target.valueAsNumber / 100})} />
        </label>
        {model.totals.it
          ? <table><tbody>{rows.map(([k, v], i) => <tr key={i} className={i === rows.length - 1 ? 'total' : undefined}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
          : <p className="sub">{tr('energyEmpty')}</p>}
      </div>
      <p className="sub" style={{marginTop: 6}}>{tr('energyNote')}</p>
      <Ownership model={model} />
      <p className="sub" style={{marginTop: 6}}>{tr('ownershipNote')} <MethodLink section="cost" /></p>
    </>
  );
}

// A share such as 0.05 as a percentage, rounded to one decimal: 0.05 * 100 is 5.000000000000001 in binary floating point
const asPct = (share: number): number => Math.round(share * 1000) / 10;

// Three- or five-year ownership estimate (ownership.ts), part of the energy section: hardware, electricity and a maintenance
// assumption, with the band the operating assumptions produce. The maintenance field keeps its own text while typing, like the price
function Ownership({model}: {model: HallModel}){
  const {years, maint} = state.ownership;
  const [maintText, setMaintText] = useState(String(asPct(maint)));
  useEffect(() => { if (Number(maintText) !== asPct(maint)) setMaintText(String(asPct(maint))); }, [maint]);
  const o = ownership(model.totals, state.energy, state.ownership);
  const rows: Row[] = [
    [tr('rowOwnHardware'), fmtMoney(o.hardware)],
    [tr('rowOwnElectricity', {n: years}), fmtMoney(o.electricity)],
    [tr('rowOwnMaint', {n: years}), fmtMoney(o.maintenance)],
    [tr('rowOwnTotal', {n: years}), <span id="ownershipTotal">{fmtMoney(o.total)}</span>],
  ];
  return (
    <div className="energy" id="ownership" style={{marginTop: 10}}>
      <strong>{tr('hOwnership')}</strong>
      <label>
        <span>{tr('ownershipYears')}</span>
        <select id="ownershipYears" value={years} onChange={ev => actions.setOwnership({years: Number(ev.target.value)})}>
          {YEAR_OPTIONS.map(n => <option key={n} value={n}>{tr('ownershipYearsN', {n})}</option>)}
        </select>
      </label>
      <label>
        <span>{tr('ownershipMaint')}</span>
        <input id="ownershipMaint" type="number" inputMode="decimal" min={MAINT_RANGE[0] * 100} max={MAINT_RANGE[1] * 100} step={1} value={maintText}
          onChange={ev => { setMaintText(ev.target.value); const v = ev.target.valueAsNumber; if (Number.isFinite(v)) actions.setOwnership({maint: v / 100}); }}
          onBlur={() => setMaintText(String(asPct(state.ownership.maint)))} />
      </label>
      {model.totals.it ? <>
        <table><tbody>{rows.map(([k, v], i) => <tr key={i} className={i === rows.length - 1 ? 'total' : undefined}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
        <p className="sub band" id="ownershipBand">{tr('ownershipBand', {low: fmtMoney(o.low), high: fmtMoney(o.high), price: asPct(BANDS.price), loadBand: asPct(BANDS.load), ovhBand: asPct(BANDS.overhead)})}</p>
      </> : <p className="sub">{tr('ownershipEmpty')}</p>}
    </div>
  );
}

// Progressive disclosure: the builder above (feed, devices, checks, details) is always shown; below it one of three groups is
// open at a time (state.ui.mode). A tablist with arrow-key movement between tabs, as the ARIA authoring practices describe
const MODE_LABEL = {learn: 'modeLearn', design: 'modeDesign', drill: 'modeDrill'} as const;
const MODE_HINT = {learn: 'modeLearnHint', design: 'modeDesignHint', drill: 'modeDrillHint'} as const;
function ModeTabs(){
  const current = state.ui.mode;
  const move = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? PANEL_MODES.length - 1 : step ? (i + step + PANEL_MODES.length) % PANEL_MODES.length : -1;
    if (to < 0) return;
    e.preventDefault();
    actions.setMode(PANEL_MODES[to]!);
    document.getElementById('tab-' + PANEL_MODES[to])?.focus();
  };
  return (
    <>
      <div className="modes" id="modes" role="tablist" aria-label={tr('modesLabel')}>
        {PANEL_MODES.map((m, i) => (
          <button key={m} type="button" role="tab" id={'tab-' + m} data-mode={m} aria-selected={m === current} aria-controls={'mode-' + m}
            tabIndex={m === current ? 0 : -1} onClick={() => actions.setMode(m)} onKeyDown={e => move(e, i)}>{tr(MODE_LABEL[m])}</button>
        ))}
      </div>
      <p className="sub mode-hint">{tr(MODE_HINT[current])}</p>
    </>
  );
}
function ModePanel({mode, children}: {mode: PanelMode; children: ReactNode}){
  return <div role="tabpanel" id={'mode-' + mode} aria-labelledby={'tab-' + mode} hidden={state.ui.mode !== mode}>{children}</div>;
}

// Back-end fabric (fabric.ts): leaf and spine switches and cables for the GPU racks within the viewed phase. Informational;
// the power-on check keeps counting one switch port per GPU. Options travel with the layout.
function Fabric({fabric: f, children}: {fabric: HallFabric; children: ReactNode}){
  const {oversubscription, railOptimized} = state.fabric;
  const network = networkOf(state.fabric);
  const text = fabricText(f, CAT, CABLES);
  const hasGpus = f.gpuPorts > 0;
  return (
    <>
      <h2>{tr('hFabric')}</h2>
      <p className="sub">{network === 'spectrumx' ? tr('fabricIntroSpectrumx') : tr('fabricIntro', {k: CAT.ib.radix!, gbps: CAT.ib.portGbps!})}</p>
      <div className="energy" id="fabric" data-network={network} data-switches={f.switchesNeeded} data-ib-needed={f.ibRacksNeeded}>
        <div className="field">
          <span>{tr('fabricNetwork')}</span>
          <span className="row seg" id="fabricNetwork" role="group" aria-label={tr('fabricNetwork')}>
            {NETWORKS.map(n => <button key={n} type="button" data-n={n} aria-pressed={n === network}
              onClick={() => actions.setFabric({network: n})}>{tr(n === 'spectrumx' ? 'fabricNetSpectrumx' : 'fabricNetX800')}</button>)}
          </span>
        </div>
        <div className="field">
          <span>{tr('fabricOversub')}</span>
          <span className="row seg" id="fabricOversub" role="group" aria-label={tr('fabricOversub')}>
            {OVERSUBSCRIPTION.map(r => <button key={r} type="button" data-r={r} aria-pressed={r === oversubscription}
              onClick={() => actions.setFabric({oversubscription: r})}>{tr('fabricOversubValue', {r})}</button>)}
          </span>
        </div>
        <label className="check">
          <input id="fabricRails" type="checkbox" checked={railOptimized} onChange={ev => actions.setFabric({railOptimized: ev.target.checked})} />
          <span>{tr('fabricRails')}</span>
        </label>
        <p className="sub" style={{margin: '-4px 0 8px'}}>{tr('fabricRailsHint')}</p>
        {children}
        {text.rows.length
          ? <table><tbody>{text.rows.map(([k, v], i) => <tr key={i}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
          : !hasGpus && <p className="sub">{tr('fabricEmpty')}</p>}
        {text.status && <p className={`sub fabric-${text.status.lvl}`} id="fabricStatus">{text.status.txt}</p>}
        {text.skipped.length > 0 && <ul className="sub" id="fabricSkipped">{text.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul>}
      </div>
      <p className="sub" style={{marginTop: 6}}>{tr(network === 'spectrumx' ? 'fabricNoteSpectrumx' : 'fabricNote', {rise: RUN.riseM, slack: RUN.slackM, inRack: IN_RACK_M})} <MethodLink section="fabric" /></p>
    </>
  );
}

// For each GPU rack type, the largest hall the current utility feed can run (compare.ts). The card for the hall's most common rack type is marked
function Compare({model}: {model: HallModel}){
  const halls = useMemo(() => compareRacks(CAT, state.utility, GRID), [state.utility]);
  const counts = new Map<string, number>();
  model.all.forEach(i => { if (CAT[i.type].gpus) counts.set(i.type, (counts.get(i.type) || 0) + 1); });
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const maxCells = Math.max(...halls.map(hallCells));
  return (
    <>
      <h2>{tr('hCompare')}</h2>
      <p className="sub">{tr('compareIntro', {u: state.utility})}</p>
      <div className="compare" id="compare">
        {halls.map(h => {
          const t = CAT[h.type], cells = hallCells(h);
          return (
            <div key={h.type} className="cmp" data-t={h.type} aria-current={h.type === main || undefined}>
              <i style={{background: `var(${t.c})`}}></i>
              <div>
                <strong>{catName(t)}</strong>
                <b>{tr('compareRacks', {n: h.racks, gpus: h.gpus.toLocaleString()})}</b>
                <div className="bar" title={tr('compareCells', {cells})}><i style={{width: `${cells / maxCells * 100}%`, background: `var(${t.c})`}}></i></div>
                <small>{tr('compareDetail', {kw: t.kw || 0, cells, pue: h.pue.toFixed(2), m: h.capex.toFixed(0)})}</small>
                {h.limit === 'floor' && <small>{tr('compareFloor')}</small>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="sub" style={{marginTop: 6}}>{tr('compareNote')} <MethodLink section="planning" /></p>
    </>
  );
}

function FabricGrowth({model, asOf}: {model: HallModel; asOf: number}){
  // Selection, phase viewing and failure drills do not change the deployment plan.
  const key = JSON.stringify([state.fabric, model.all.map(i => [i.type, i.x, i.z, i.phase])]);
  const plan = useMemo(() => fabricGrowth(model.all, CAT, state.fabric), [key]);
  if (!plan.length) return null;
  const {oversubscription, railOptimized} = state.fabric, network = networkOf(state.fabric);
  const names = {name: tr(network === 'spectrumx' ? 'fabricNetSpectrumx' : 'fabricNetX800'), net: netLabel(network)};
  return (
    <section id="growthFabric" data-network={network} aria-labelledby="growthFabricTitle">
      <h3 id="growthFabricTitle">{tr('growthFabricTitle', names)}</h3>
      <p className="sub">{tr('repFabricOptions', {net: names.name, r: oversubscription, rails: tr(railOptimized ? 'repRailsOn' : 'repRailsOff')})}</p>
      <ol>
        {plan.map(p => {
          const text = fabricPhaseText(p, CAT);
          return (
            <li key={p.phase} data-phase={p.phase} aria-current={p.phase === asOf ? 'step' : undefined}>
              <div className="phaseSummary">
                <strong>{text.phase}</strong>
                <span>{text.racks}</span>
                <span className={p.missing ? 'short' : p.needed ? 'fits' : ''}>{text.status}</span>
              </div>
              {text.gaps.map(gap => <div className="slotGap" key={gap}>{gap}</div>)}
            </li>
          );
        })}
      </ol>
      <p className="sub">{tr('growthFabricNote', names)}</p>
    </section>
  );
}

function Growth({model}: {model: HallModel}){
  const phases = phasesIn(model.all);
  const plan = growthPlan(model.all, CAT, state.utility);
  const toggleView = (n: number) => actions.setViewPhase(state.viewPhase === n ? null : n);
  let body: ReactNode = null;
  if (plan.length){
    const fails = plan.filter(p => p.reasons.length);
    // Headroom defaults to the most common GPU rack type in the layout
    const counts = new Map<string, number>();
    model.planned.forEach(i => { if (CAT[i.type].gpus) counts.set(i.type, (counts.get(i.type) || 0) + 1); });
    const type = state.headroomType || [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || 'vr200';
    const room = headroom(model.planned, CAT, state.utility, type);
    const asOf = state.viewPhase ?? plan[plan.length - 1].phase;
    body = <>
      <table className="growth">
        <thead><tr><th>{tr('colPhase')}</th><th>GPU</th><th>{tr('hudIt')}</th><th>{tr('colTightest')}</th><th>{tr('colStatus')}</th></tr></thead>
        <tbody>
          {plan.map(p => {
            const ok = !p.reasons.length, current = state.viewPhase === p.phase || (state.viewPhase === null && p === plan[plan.length - 1]);
            return (
              // The whole row stays clickable, but the control a keyboard or screen reader gets is a real button in the
              // phase cell: a row carrying role="button" would take its cells out of the table
              <tr key={p.phase} data-phase={p.phase} className={current ? 'current' : ''} onClick={() => toggleView(p.phase)}>
                <td><button type="button" aria-pressed={current} aria-label={tr('viewUpTo', {n: p.phase})}
                  onClick={e => { e.stopPropagation(); toggleView(p.phase); }}>{p.phase}</button></td>
                <td>{p.gpus.toLocaleString()}</td><td>{fmt(p.itKw)}</td>
                <td>{tr(KIND_LABEL[p.tightest.kind])} {pct(p.tightest.ratio)}</td>
                <td style={{color: `var(${ok ? '--ok' : '--bad'})`}}>{tr(ok ? 'statusOk' : 'statusFail')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {fails.length > 0 && <ul className="issues">{fails.map(p => <li key={p.phase} className="bad">{tr('growthFail', {n: p.phase, reasons: p.reasons.map(reasonText).join(tr('listSep'))})}</li>)}</ul>}
      {state.ui.mode === 'design' && <FabricGrowth model={model} asOf={asOf} />}
      <p className="room">
        <select id="headroomType" aria-label={tr('headroomType')} value={type} onChange={e => actions.setHeadroomType(e.target.value)}>
          {CATALOG.filter(t => t.gpus).map(t => <option key={t.id} value={t.id}>{catName(t)}</option>)}
        </select>{' '}
        {tr('headroom', {phase: asOf, n: room.count === Infinity ? '∞' : room.count, limit: room.limit ? tr(KIND_LABEL[room.limit]).toLowerCase() : '–'})}
      </p>
      <p className="sub">{tr('headroomNote')}</p>
    </>;
  }
  return (
    <>
      <h2>{tr('hGrowth')}</h2>
      <p className="sub">{tr('growthIntro')}</p>
      <div className="h2row sub-row" id="viewPhaseRow" hidden={phases.length < 2}>
        <span>{tr('viewLabel')}</span>
        <div className="row seg mini" id="viewPhase" role="group" aria-label={tr('viewLabel')}>
          <button type="button" data-phase="all" aria-pressed={state.viewPhase === null} onClick={() => actions.setViewPhase(null)}>{tr('viewAll')}</button>
          {phases.slice(0, -1).map(n => <button key={n} type="button" data-phase={n} aria-pressed={state.viewPhase === n} onClick={() => actions.setViewPhase(n)}>{n}</button>)}
        </div>
      </div>
      <div id="growth">{body}</div>
    </>
  );
}

// Guided tutorial card at the top of the panel, or the first-visit offer. The current step's control gets a pulsing outline
// Steps whose text has no variables
const TUTORIAL_TEXT = {
  pick: 'tutPick', why: 'tutWhy', power: 'tutPower', liquid: 'tutLiquid', air: 'tutAir',
  network: 'tutNetwork', utility: 'tutUtility', powerOn: 'tutPowerOn',
} as const satisfies Record<Exclude<TutorialStep['id'], 'place' | 'done'>, MessageKey>;

function stepText(id: TutorialStep['id'], model: HallModel): string{
  if (id === 'place') return tr('tutPlace', {n: RACKS, gap: RACKS - 1});
  if (id === 'done') return tr('tutDone', {gpus: model.totals.gpus.toLocaleString(), pue: model.totals.it ? model.totals.pue.toFixed(2) : '–'});
  return tr(TUTORIAL_TEXT[id]);
}

function Tutorial({model, version}: {model: HallModel; version: number}){
  const index = state.tutorial, step = index === null ? null : STEPS[index];
  // Re-apply after every render: React may rewrite the target's className (for example the power button)
  useEffect(() => {
    const el = step?.target ? document.querySelector(step.target) : null;
    el?.classList.add('tut-target');
    return () => el?.classList.remove('tut-target');
  }, [step, version]);
  // When the step changes, scroll the panel so the highlighted control sits below the card, which is sticky at the top
  useEffect(() => {
    const el = step?.target ? document.querySelector(step.target) : null, panel = document.querySelector('#panel');
    if (!el || !panel) return;
    const t = el.getBoundingClientRect(), p = panel.getBoundingClientRect();
    const top = (document.querySelector('#tutorial')?.getBoundingClientRect().bottom ?? p.top) + 12, bottom = p.bottom - 12;
    if (t.top < top) panel.scrollBy({top: t.top - top});
    else if (t.bottom > bottom) panel.scrollBy({top: Math.min(t.bottom - bottom, t.top - top)});
  }, [step]);
  if (!step || index === null){
    // The offer waits while a scenario is on: two cards asking for attention at once is one too many
    if (!state.ui.tutorialOffer || state.scenario) return null;
    return (
      <div className="tutorial" id="tutorialOffer">
        <p>{tr('tutorialOffer')}</p>
        <div className="row">
          <button type="button" id="tutorialStart" onClick={() => actions.startTutorial()}>{tr('tutorialStart')}</button>
          <button type="button" id="tutorialDismiss" onClick={() => actions.dismissTutorialOffer()}>{tr('tutorialDismiss')}</button>
        </div>
      </div>
    );
  }
  return (
    <section className="tutorial" id="tutorial" data-step={step.id} aria-live="polite">
      <div className="tutorial-head"><strong>{tr('tutorialTitle')}</strong><span>{tr('tutorialStep', {n: index + 1, total: STEPS.length})}</span></div>
      <p>{stepText(step.id, model)}</p>
      <div className="row">
        {step.manual && index < LAST && <button type="button" id="tutorialNext" onClick={() => actions.tutorialNext()}>{tr('tutorialNext')}</button>}
        {index === LAST
          ? <button type="button" id="tutorialClose" onClick={() => actions.exitTutorial()}>{tr('tutorialClose')}</button>
          : <button type="button" id="tutorialExit" onClick={() => actions.exitTutorial()}>{tr('tutorialExit')}</button>}
      </div>
    </section>
  );
}

const PRESET_BUTTONS = [['empty', 'presetEmpty'], ['gb200', 'presetGb200'], ['gb200n1', 'presetGb200n1'], ['rubin', 'presetRubin']] as const;
// Generate a starting layout from a goal (goal.ts). The form fields are a draft kept in the component; generating replaces the hall
const GOAL_LIMIT_TEXT = {utility: 'goalLimitUtility', floor: 'goalLimitFloor', layout: 'goalLimitLayout', n1: 'goalLimitN1'} as const;
function GoalForm(){
  const [type, setType] = useState('vr200');
  const [gpus, setGpus] = useState('576');
  const [utility, setUtility] = useState(state.utility);
  const [n1, setN1] = useState(false);
  const g = state.ui.goal;
  const asked = Math.round(Number(gpus));
  let message: string | null = null;
  if (g && !g.found) message = tr('goalNone');
  else if (g){
    const support = list(g.support.map(([t, n]) => tr(SUPPORT_TEXT[t as SupportType], {n})));
    message = tr('goalDone', {racks: g.racks, name: catName(CAT[g.type]), gpus: g.gpus.toLocaleString(), support});
    if (g.limit) message = tr('goalWithLimit', {done: message, limit: tr(GOAL_LIMIT_TEXT[g.limit], {asked: g.asked.toLocaleString(), u: g.utility, max: g.maxRacks})});
  }
  return (
    <>
      <h2>{tr('hGoal')}</h2>
      <p className="sub">{tr('goalIntro')}</p>
      <form className="goal" id="goal" onSubmit={e => { e.preventDefault(); if (asked > 0) actions.generateGoal({type, gpus: asked, utility, n1}); }}>
        <label className="wide"><span>{tr('goalType')}</span>
          <select id="goalType" value={type} onChange={e => setType(e.target.value)}>
            {CATALOG.filter(t => t.gpus).map(t => <option key={t.id} value={t.id}>{catName(t)}</option>)}
          </select>
        </label>
        <label><span>{tr('goalGpus')}</span>
          <input id="goalGpus" type="number" inputMode="numeric" min={1} max={100000} step={1} value={gpus} onChange={e => setGpus(e.target.value)} />
        </label>
        <label><span>{tr('goalUtility')}</span>
          <select id="goalUtility" value={utility} onChange={e => setUtility(Number(e.target.value))}>
            {UTILITY_OPTIONS.map(u => <option key={u} value={u}>{u} MW</option>)}
          </select>
        </label>
        <label className="check"><input id="goalN1" type="checkbox" checked={n1} onChange={e => setN1(e.target.checked)} /><span>{tr('goalN1')}</span></label>
        <button type="submit" id="goalGenerate" disabled={!(asked > 0)}>{tr('goalGenerate')}</button>
      </form>
      {message && <p className="sub" id="goalMsg" role="status" style={{marginTop: 6}}>{message}</p>}
    </>
  );
}

// Scenario library (scenarios.ts): a card at the top of the panel while one runs, and the list of scenarios to start
const SCEN_TITLE = {powerOn: 'scenPowerOnTitle', sameFeed: 'scenSameFeedTitle', redundancy: 'scenRedundancyTitle', phases: 'scenPhasesTitle'} as const;
const SCEN_GOAL = {powerOn: 'scenPowerOnGoal', sameFeed: 'scenSameFeedGoal', redundancy: 'scenRedundancyGoal', phases: 'scenPhasesGoal'} as const;

function conclusion(id: ScenarioId, model: HallModel): string{
  const r = scenarioResult(id === 'phases' ? model.all : model.active, CAT, state.utility);
  if (id === 'powerOn') return tr('scenPowerOnDone', {gpus: r.gpus.toLocaleString(), support: r.support, pue: r.pue});
  if (id === 'redundancy') return tr('scenRedundancyDone', {cdu: r.cdu, rpp: r.rpp, crah: r.crah, ib: r.ib});
  if (id === 'phases') return tr('scenPhasesDone', {racks: r.racks});
  const before = scenarioResult(toItems(startLayout('sameFeed', CAT, GRID).list), CAT, state.utility);
  return tr('scenSameFeedDone', {racks: r.racks, gpus: r.gpus.toLocaleString(), oldRacks: before.racks, oldGpus: before.gpus.toLocaleString(), u: state.utility});
}

function ScenarioCard({model}: {model: HallModel}){
  const s = state.scenario;
  if (!s) return null;
  return (
    <section className="tutorial" id="scenario" data-scenario={s.id} data-done={s.done || undefined} aria-live="polite">
      <div className="tutorial-head"><strong>{tr(SCEN_TITLE[s.id])}</strong><span>{tr(s.done ? 'scenarioDoneLabel' : 'hScenarios')}</span></div>
      <p>{s.done ? conclusion(s.id, model) : tr(SCEN_GOAL[s.id])}</p>
      <div className="row">
        {s.done && <button type="button" id="scenarioShare" onClick={() => actions.copyShareLink()}>{tr('shareCopy')}</button>}
        <button type="button" id="scenarioExit" onClick={() => actions.exitScenario()}>{tr(s.done ? 'scenarioFinish' : 'scenarioExit')}</button>
      </div>
    </section>
  );
}

function Scenarios(){
  return (
    <>
      <h2>{tr('hScenarios')}</h2>
      <p className="sub">{tr('scenariosIntro')}</p>
      <div className="palette" id="scenarios">
        {SCENARIO_IDS.map(id => (
          <button key={id} type="button" className="chip" data-scenario={id} aria-pressed={state.scenario?.id === id} onClick={() => actions.startScenario(id)}>
            <i style={{background: 'var(--coolant)'}}></i>
            <div><strong>{tr(SCEN_TITLE[id])}</strong><small>{tr(SCEN_GOAL[id])}</small></div>
          </button>
        ))}
      </div>
    </>
  );
}

function Presets(){
  return (
    <>
      <h2>{tr('hPresets')}</h2>
      <div className="row">
        {PRESET_BUTTONS.map(([name, label]) => <button key={name} type="button" data-preset={name} onClick={() => actions.loadPreset(name)}>{tr(label)}</button>)}
        <button type="button" id="tutorialRestart" onClick={() => actions.startTutorial()}>{tr('tutorialStart')}</button>
      </div>
    </>
  );
}

// Warnings can contain prim names from imported files; React renders them as text, never as HTML
const MAX_WARNINGS = 8;
function Warnings({id, warnings}: {id: string; warnings: string[]}){
  const shown = warnings.slice(0, MAX_WARNINGS);
  return (
    <ul className="issues" id={id}>
      {shown.map((w, i) => <li key={i} className="warn">{w}</li>)}
      {warnings.length > MAX_WARNINGS && <li className="warn">{tr('moreMessages', {n: warnings.length - MAX_WARNINGS})}</li>}
    </ul>
  );
}

function Share({notice}: {notice: typeof state.ui.share}){
  return (
    <>
      <h2>{tr('hShare')}</h2>
      <div className="row">
        <button type="button" id="shareCopy" onClick={() => actions.copyShareLink()}>{tr('shareCopy')}</button>
        <button type="button" id="embedCopy" onClick={() => actions.copyEmbed()}>{tr('embedCopy')}</button>
        <button type="button" id="imageSave" disabled={!state.ui.exportReady || state.ui.exporting} onClick={() => actions.saveImage()}>{tr('imageSave')}</button>
      </div>
      <p className="sub" id="shareMsg" role="status" style={{marginTop: 6}}>{notice.text ?? tr('shareHint')}</p>
      {notice.embedCode && <textarea id="embedCode" readOnly aria-labelledby="shareMsg" rows={4} value={notice.embedCode} onFocus={e => e.target.select()} />}
      <Warnings id="shareWarnings" warnings={notice.warnings} />
    </>
  );
}

function Usd({notice}: {notice: Notice}){
  const file = useRef<HTMLInputElement>(null);
  return (
    <div id="usdBox" hidden={!state.ui.exportReady}>
      <h2>OpenUSD</h2>
      <div className="row">
        <button type="button" id="usdExport" disabled={state.ui.exporting} onClick={() => actions.exportUsd()}>{tr('usdExport')}</button>
        <button type="button" id="usdImport" onClick={() => file.current?.click()}>{tr('usdImport')}</button>
        <button type="button" id="layoutExport" disabled={state.ui.exporting} onClick={() => actions.exportLayout()}>{tr('layoutExport')}</button>
        <button type="button" id="reportExport" disabled={state.ui.exporting} onClick={() => actions.exportReport()}>{tr('reportExport')}</button>
        <input type="file" id="usdFile" accept=".usda,.usd" hidden ref={file} onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';   // allow choosing the same file again
          if (f) actions.importUsdFile(f);
        }} />
      </div>
      <p className="sub" id="usdMsg" role="status" style={{marginTop: 6}}>{notice.text ?? (state.ui.exportReady ? actions.exportHint() : '')}</p>
      <Warnings id="usdWarnings" warnings={notice.warnings} />
    </div>
  );
}
