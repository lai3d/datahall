// Practice lab (lab-sim.ts): a flat topology of one plane next to a terminal for the selected device.
// Everything here is view state of the open dialog: which links are disconnected, the scrollback of every device and
// the drafts and command history. Closing the dialog keeps the session in memory. Nothing reaches the hall, the layout or the exports
import {useEffect, useMemo, useRef, useState, type KeyboardEvent} from 'react';
import {getLang, tr} from './i18n.ts';
import {caseParam, readStarterCase, repairLink, roundSetup, starterCaseId, starterLabUrl, type PracticeMode, type StarterGuide, type StarterRequest} from './lab-config.ts';
import {mixedProgress, recordPrediction, startMixed, type MixedSession, type Prediction} from './lab-mixed.ts';
import {mixedDebrief} from './lab-mixed-review.ts';
import {MixedDiagnosis, MixedResults} from './lab-mixed-panel.tsx';
import {firstNetwork, observeFirstWalk, syncFirstWalk, type FirstWalk} from './lab-first-checks.ts';
import {firstDebrief} from './lab-first-review.ts';
import {uplinkDebrief} from './lab-uplink-review.ts';
import {syncUplinks, type UplinkDrill} from './lab-uplinks.ts';
import {FirstChecks} from './lab-first-panel.tsx';
import {checkEcmp, ecmpBaseline, previewEcmp} from './lab-ecmp.ts';
import {ecmpDebrief} from './lab-ecmp-review.ts';
import {EcmpExercise, EcmpPreviewRows} from './lab-ecmp-panel.tsx';
import {ExerciseMenu} from './lab-exercise-menu.tsx';
import {EvpnExercise} from './lab-evpn-panel.tsx';
import {TENANT} from './lab-evpn.ts';
import {RoceExercise} from './lab-roce-panel.tsx';
import {LAB_DIR, type Lab, type LabLink, type LabNode} from './lab-export.ts';
import {challengeHints, challengeReview, diagnosisOptions, guidedRepair, linkProbe, neighborCommand, neighborProbe, routeCommand, stagedChanges} from './lab-review.ts';
import {browseHistory, editLine, EMPTY_INPUT, inputLine, recordCommand, unfinishedDevices, type TerminalInput} from './lab-terminal.ts';
import {adminUp, buildSim, checkRepair, complete, localAs, previewSwitch, prompt, run, solve, START, type Net, type NoteKey, type Sim, type SimState} from './lab-sim.ts';

interface Line {text: string; kind: 'cmd' | 'out' | 'note'}
const W = 66, H = 30, GAP = 10, ROW = {spine: 34, leaf: 144, host: 254} as const;

function noteText(key: NoteKey, arg: string): string{
  switch (key){
    case 'challengeReference': return tr('simChallengeReference');
    case 'unsupported': return tr('simUnsupported', {cmd: arg});
    case 'invalidEdit': return tr('simInvalidEdit');
    case 'staged': return tr('simStaged', {name: arg});
    case 'unchanged': return tr('simUnchanged');
    case 'applied': return tr('simApplied', {name: arg});
    case 'noPending': return tr('simNoPending', {name: arg});
    case 'noInterface': return tr('simNoInterface', {name: arg});
    case 'noNeighbor': return tr('simNoNeighbor', {name: arg});
    case 'noRoute': return tr('simNoRoute', {name: arg});
    case 'noFile': return tr('simNoFile', {name: arg});
    case 'noHost': return tr('simNoHost', {name: arg});
    case 'noRoce': return tr('simNoRoce', {name: arg});
    case 'noVni': return tr('simNoVni', {name: arg});
    case 'noVrf': return tr('simNoVrf', {name: arg});
    case 'incomplete': return tr('simIncomplete');
    case 'ambiguous': return '';
    case 'help': return tr('simHelp');
  }
}

type Inspect = (node: string, line: string) => void;

function ExerciseHints({target, checks, inspect}: {
  target: LabLink; checks: ReturnType<typeof checkRepair>; inspect: Inspect;
}){
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const hints = step ? challengeHints(target, checks) : undefined;
  return <div id="simHints">
    <button type="button" className="link" aria-expanded={step > 0} aria-controls="simHintSteps"
      onClick={() => setStep(step ? 0 : 1)}>{tr(step ? 'simHideHint' : 'simHint')}</button>
    <div id="simHintSteps" hidden={!step}>
      {hints && <>
        <p>{hints.inspect}</p>
        {!checks.asMatch && <div className="row">
          {[target.a, target.b].map(({node}) =>
            <button key={node} type="button" onClick={() => inspect(node, 'nv show router bgp')}>
              {tr('simInspectLocalAs', {name: node})}
            </button>)}
        </div>}
        <button type="button" className="link" aria-expanded={step === 2} aria-controls="simHintReading"
          onClick={() => setStep(step === 2 ? 1 : 2)}>{tr(step === 2 ? 'simHideReading' : 'simReadOutput')}</button>
        <div id="simHintReading" aria-live="polite" hidden={step !== 2}>
          {step === 2 && <>
            {hints.explain}
            {hints.probes && <div className="row">
              {hints.probes.map(({node, command, label}) =>
                <button key={node + ' ' + command} type="button" onClick={() => inspect(node, command)}>{label}</button>)}
            </div>}
          </>}
        </div>
      </>}
    </div>
  </div>;
}

// A configured neighbor can be idle on one switch and absent on the other.
function PeerChecks({sim, net, target, inspect, hidden}: {
  sim: Sim; net: Net; target: LabLink; inspect: Inspect; hidden: boolean;
}){
  return [target.a, target.b].map(end => {
    const {node, command, label} = neighborProbe(end);
    if (hidden) return <div key={node} className="row">
      <button type="button" onClick={() => inspect(node, command)}>{label}</button>
      <button type="button" onClick={() => inspect(node, 'nv show router bgp')}>{tr('simInspectLocalAs', {name: node})}</button>
    </div>;
    const session = net.sessions[node].find(s => s.iface === end.iface);
    const as = localAs(sim, node);
    return <div key={node} className="row">
      <button type="button" data-ok={!!session?.up} title={label} onClick={() => inspect(node, command)}>
        BGP · {node} {end.iface} · {session ? session.up ? 'established' : 'idle' : tr('simMissing')}
      </button>
      <button type="button" data-ok={as.matches}
        title={tr('simInspectLocalAs', {name: node})} onClick={() => inspect(node, 'nv show router bgp')}>
        {node} · AS {as.value ?? tr('simAsUnset')}
      </button>
    </div>;
  });
}

// Check each route on the switch that should learn it from its peer.
function RepairExercise({sim, net, target, checks, mixed, choose, caseId, starter, hasDraft, inspect, fill}: {
  checks: ReturnType<typeof checkRepair>; mixed?: MixedSession; choose(value: Prediction): void;
  sim: Sim; net: Net; target: LabLink; caseId?: string; starter?: boolean;
  hasDraft(node: string): boolean; inspect: Inspect; fill(node: string, line: string): void;
}){
  const {a: {node: leaf, iface: port}, b: {node: spine}} = target;
  const {mode} = sim;
  const {session, spineSessions, prefix, spinePrefix, returnRoute, forwardRoute, replied, asMatch, complete} = checks;
  const hidden = !!sim.challenge && !complete;
  const routeRound = mode === 'route-challenge';
  const blind = mode === 'peer-challenge' || routeRound;
  const [choice, setChoice] = useState('');
  const diagnosis = mixed ? mixed.rounds[mixed.index].prediction ?? '' : choice;
  const review = sim.challenge && challengeReview(sim.challenge, checks, {caseId, starter, diagnosis});
  const forwardExercise = mode === 'forward-route' || routeRound;
  const peerExercise = mode === 'peer-challenge' || mode === 'missing-peer' || mode === 'missing-local-as';
  const ports = mode === 'disabled-uplink' && [target.a, target.b].map(end => ({
    ...linkProbe(end), iface: end.iface, admin: adminUp(sim.devices[end.node], end.iface), oper: net.portUp[end.node][end.iface],
  }));
  function goal(){
    if (hidden && routeRound) return 'simRouteChallengeGoal';
    if (hidden) return blind ? 'simPeerChallengeGoal' : 'simChallengeGoal';
    if (complete) return spineSessions ? 'simSpineFixed' : 'simFixed';
    if (spineSessions && session?.reason === 'Waiting for peer' && sim.devices[spine].asn === undefined) return 'simLocalAsGoal';
    if (!asMatch) return 'simChangedAs';
    if (!session) return 'simFault';
    if (ports && session.reason === 'Interface down') return ports.every(p => p.admin) ? 'simCableGoal' : 'simUplinkGoal';
    if (peerExercise && session.reason === 'Waiting for peer') return 'simPeerGoal';
    if (!session.up) return 'simIdle';
    if (spineSessions?.down.length) return 'simRemainingSessions';
    return forwardExercise && returnRoute && !forwardRoute ? 'simForwardGoal' : 'simNoPing';
  }
  function instructions(){
    if (routeRound) return tr('simRoutePlan', {leaf, spine, leafAs: checks.leafAs, spineAs: checks.spineAs});
    if (blind) return tr('simPeerPlan', {leaf, spine, leafAs: checks.leafAs, spineAs: checks.spineAs});
    if (spineSessions && sim.devices[spine].asn === undefined) return tr('simLocalAsInspect');
    if (peerExercise && !asMatch) return tr('simHintReadLocal', {leaf, spine, leafAs: checks.leafAs, spineAs: checks.spineAs});
    if (peerExercise && !spineSessions) return tr('simHintReadPeer', {spine, port: target.b.iface});
    return tr(ports ? 'simHintReadLink' : forwardExercise ? 'simForwardInspect' : 'simInspect', {leaf, spine});
  }
  const repair = guidedRepair(sim, target, checks);
  const probe = repair?.probe;
  return <>
    <p id="simGoal" role="status" data-complete={complete}>{tr(goal(), {leaf, spine})}</p>
    {review && <p id="simReview" role="status">
      {review.feedback && review.feedback + ' '}
      {review.cause}
    </p>}
    <div id={hidden ? 'simProbe' : 'simChecks'} className="row">
      {ports && ports.map(({node, iface, admin, oper, command, label}) =>
        <button type="button" key={node} data-ok={oper} title={label} onClick={() => inspect(node, command)}>
          {node} {iface} · admin {admin ? 'up' : 'down'} · oper {oper ? 'up' : 'down'}
        </button>)}
      {peerExercise ? <PeerChecks hidden={hidden} sim={sim} net={net} target={target} inspect={inspect} /> :
        <button type="button" data-ok={hidden ? undefined : !!session?.up} onClick={() => inspect(leaf, neighborCommand(port))}>
          {hidden ? tr('simInspectBgp') : <>BGP · {session ? session.up ? 'established' : 'idle' : tr('simMissing')}</>}
        </button>}
      {spineSessions && <button type="button" id="simSpineSessions" data-ok={hidden ? undefined : !spineSessions.down.length}
        onClick={() => inspect(spine, 'nv show vrf default router bgp neighbor')}>
        {tr('simSpineSessions', {spine})}{!hidden && ` · ${spineSessions.up}/${spineSessions.total}`}
      </button>}
      <button type="button" data-ok={hidden ? undefined : returnRoute} onClick={() => inspect(spine, routeCommand(prefix))}>
        {hidden && !routeRound ? tr('simInspectRoute') :
          <>{tr('simReturnRoute')} · {hidden ? `${spine} · ${prefix}` : tr(returnRoute ? 'simPresent' : 'simMissing')}</>}
      </button>
      {forwardExercise && <button type="button" data-ok={hidden ? undefined : forwardRoute} onClick={() => inspect(leaf, routeCommand(spinePrefix))}>
        {tr('simForwardRoute')} · {hidden ? `${leaf} · ${spinePrefix}` : tr(forwardRoute ? 'simPresent' : 'simMissing')}
      </button>}
      <button type="button" data-ok={hidden ? undefined : replied} onClick={() => inspect(leaf, `ping ${spine}`)}>
        {hidden ? `ping ${spine}` : <>Ping · {tr(replied ? 'simPingOk' : 'simPingFail')}</>}
      </button>
    </div>
    {!hidden && spineSessions && asMatch && spineSessions.down.length > 0 && <div className="row" id="simDownPeers">
      {spineSessions.down.map(({name, peer}) =>
        <button type="button" key={name} onClick={() => inspect(spine, neighborCommand(name))}>
          {spine} {name} ↔ {peer.node} {peer.iface}
        </button>)}
    </div>}
    <p className="sub">{instructions()}</p>
    {mixed && hidden && <MixedDiagnosis session={mixed} choose={choose} />}
    {blind && hidden && !mixed && <div className="row">
      <label htmlFor="simDiagnosis">{tr('simDiagnosis')}</label>
      <select id="simDiagnosis" value={diagnosis} onChange={e => setChoice(e.target.value)}>
        <option value="">{tr('simUndecided')}</option>
        {diagnosisOptions(mode).map(({value, label}) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>}
    {(!blind && (hidden || (!asMatch && !peerExercise))) && <ExerciseHints target={target} checks={checks} inspect={inspect} />}
    {review?.debrief && <ShareDebrief key={caseId} kind={mixed ? 'round' : blind ? 'blind' : 'case'} debrief={review.debrief} />}
    {repair && <details key={repair.node + repair.command}>
      <summary>{tr('simHint')}</summary>
      <p>{repair.text}</p>
      {probe && <button type="button" onClick={() => inspect(probe.node, probe.command)}>{probe.label}</button>}
      <code>{repair.command}</code>
      <button type="button" className="link" id="simFill" onClick={() => fill(repair.node, repair.command)}>
        {tr(hasDraft(repair.node) ? 'simReplaceDraft' : 'simFill', {name: repair.node})}
      </button>
    </details>}
  </>;
}

// Each button owns its clipboard state. Unmounting it also clears any manual copy field.
function usePracticeCopy(){
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'manual'>('idle');
  const [manual, setManual] = useState('');
  async function copy(text: string){
    setStatus('copying');
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setManual(text);
      setStatus('manual');
    }
  }
  return {copy, status, manual};
}

const singleDebrief = {id: 'simDebrief', button: 'simCopyDebrief', rows: 7};
const debriefOptions = {
  case: {...singleDebrief, label: 'simCopyDebrief', hint: 'simDebriefHint'},
  blind: {...singleDebrief, label: 'simCopyDebrief', hint: 'simBlindLink'},
  round: {...singleDebrief, label: 'simCopyRound', hint: 'simBlindLink'},
  set: {id: 'simMixedDebrief', button: 'simCopyMixed', label: 'simCopyMixed', hint: 'simMixedLink', rows: 10},
  first: {id: 'simFirstDebrief', button: 'simCopyFirst', label: 'simCopyFirst', hint: 'simFirstSummaryHint', rows: 15},
  ecmp: {id: 'simEcmpDebrief', button: 'simCopyEcmp', label: 'simCopyEcmp', hint: 'simEcmpSummaryHint', rows: 15},
  uplink: {id: 'simUplinkDebrief', button: 'simCopyUplink', label: 'simCopyUplink', hint: 'simUplinkSummaryHint', rows: 12},
} as const;

function ShareDebrief({debrief, kind}: {debrief(href: string): string; kind: keyof typeof debriefOptions}){
  const {copy, status, manual} = usePracticeCopy();
  const {id, button, label, hint, rows} = debriefOptions[kind];
  return <div id={id} className="sim-debrief">
    <div className="row">
      <button type="button" id={button} disabled={status === 'copying'}
        onClick={() => copy(debrief(location.href))}>{tr(label)}</button>
      <span className="sub" role="status">{tr(status === 'copied' ? 'simDebriefCopied' : status === 'manual' ? 'simDebriefManual' : hint)}</span>
    </div>
    {status === 'manual' && <textarea id={id + 'Text'} rows={rows} readOnly value={manual} aria-label={tr(label)}
      onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()} />}
  </div>;
}

function SharePracticeLink(props: {id: string} | {guide: StarterGuide | 'ecmp'}){
  const {copy, status, manual} = usePracticeCopy();
  const guide = 'guide' in props;
  const param = guide ? props.guide : caseParam(props.id);
  const label = tr(guide ? 'simCopyGuide' : 'simCopyCase');
  const name = tr(param === 'ecmp' ? 'simEcmpTitle' : param === 'dual-uplink' ? 'simUplinkTitle' : 'simFirstTitle');
  const hint = guide ? tr('simGuideHint', {name}) : tr('simCaseHint');
  const copied = tr(guide ? 'simGuideCopied' : 'simCaseCopied');
  return <div id="simShare">
    <div className="row">
      {!guide && <strong id="simCaseId">{tr('simCase', {id: props.id})}</strong>}
      <button type="button" id={guide ? 'simCopyGuide' : 'simCopyCase'} disabled={status === 'copying'}
        onClick={() => copy(starterLabUrl(location.href, getLang(), param))}>{label}</button>
      <span className="sub" role="status">{status === 'copied' ? copied : status === 'manual' ? tr('simCaseManual') : hint}</span>
    </div>
    {status === 'manual' && <input type="text" id={guide ? 'simGuideUrl' : 'simCaseUrl'} readOnly value={manual} aria-label={label}
      onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()} />}
  </div>;
}

// Mount only while there are staged changes. Clearing the last one closes the overview.
function StagedReview({sim, node, resume}: {sim: Sim; node: string; resume(name: string): void}){
  const [open, setOpen] = useState(false);
  const changes = useMemo(() => open ? stagedChanges(sim) : [], [open, sim]);
  return <div id="simStagedReview">
    <button type="button" className="link" id="simReviewChanges" aria-expanded={open} aria-controls="simStagedDiffs"
      onClick={() => setOpen(!open)}>{tr(open ? 'simHideChanges' : 'simReviewChanges')}</button>
    <div id="simStagedDiffs" hidden={!open} role="region" aria-label={tr('simReviewChanges')} tabIndex={0}>
      {open && <div className="sub">{tr('simDiffLegend')}</div>}
      {changes.map(({name, lines}) =>
        <div key={name} data-diff-switch={name}>
          <button type="button" className="link" aria-current={node === name || undefined}
            onClick={() => resume(name)}>{tr('simGoTerminal', {name})}</button>
          {lines.map(line => <code key={line} data-change={line[0]}>{line}</code>)}
        </div>)}
    </div>
  </div>;
}

// Keyed by switch so navigation never opens another device's preview automatically.
function PendingActions({sim, net, state, node, target, execute, discard}: {
  sim: Sim; net: Net; state: SimState; node: string; target?: LabLink; execute(cmd: string): void; discard(): void;
}){
  const [open, setOpen] = useState(false);
  const preview = useMemo(() => {
    if (!open) return;
    return sim.mode === 'ecmp' ? previewEcmp(sim, net, state, node) : previewSwitch(sim, net, state, node, target);
  }, [open, sim, net, state, node, target]);
  const label = tr(sim.mode === 'ecmp' ? 'simEcmpPreview' : target ? 'simPreviewConnectivity' : 'simPreviewSessions');
  const path = preview && 'connectivity' in preview ? preview.connectivity : undefined;
  const ecmp = preview && 'ecmp' in preview ? preview.ecmp : undefined;
  const checks = path ?? ecmp;
  return <>
    <div className="row">
      <button type="button" onClick={() => execute('nv config diff')}>nv config diff</button>
      {(!sim.challenge || sim.mode === 'challenge') && <button type="button" id="simPreviewSessions" aria-expanded={open} aria-controls="simSessionChanges"
        onClick={() => setOpen(!open)}>{open ? tr('simHidePreview') : label}</button>}
      <button type="button" onClick={() => execute('nv config apply')}>nv config apply</button>
      <button type="button" id="simDiscard" onClick={discard}>{tr('simDiscard', {name: node})}</button>
    </div>
    <div id="simSessionChanges" hidden={!open} role="region" aria-label={label} tabIndex={0}>
      {preview && <>
        <div className="sub">{tr('simPreviewScope', {name: node})}</div>
        <div aria-live="polite">
          {preview.sessions.length ? preview.sessions.map(change =>
            <div key={change.iface} data-session-change={change.up ? 'up' : 'down'}>
              <strong>{tr(change.up ? 'simWouldEstablish' : 'simWouldDrop')}</strong>
              <code>{node} {change.iface} ↔ {change.peer} {change.peerIface}</code>
            </div>) : tr(checks ? 'simSessionsStable' : 'simNoSessionChange')}
          {checks && <table id="simConnectivity">
            <caption>
              {path && path.asMismatches.length > 0 && <div>{tr('simAsRequirement')}</div>}
              {tr('simPreviewGrading')}
            </caption>
            <thead><tr>
              <th scope="col">{tr('simCheck')}</th>
              <th scope="col">{tr('simCurrent')}</th>
              <th scope="col">{tr('simProjected')}</th>
            </tr></thead>
            <tbody>
              {ecmp && <EcmpPreviewRows {...ecmp} />}
              {path && target && <>
                <tr>
                  <th scope="row">{tr('simReturnRoute')} · {target.b.node} · {path.current.prefix}</th>
                  <td data-pass={path.current.returnRoute}>{tr(path.current.returnRoute ? 'simPresent' : 'simMissing')}</td>
                  <td data-pass={path.projected.returnRoute}>{tr(path.projected.returnRoute ? 'simPresent' : 'simMissing')}</td>
                </tr>
                {path.current.spineSessions && path.projected.spineSessions && <tr id="simPreviewSpine">
                  <th scope="row">{tr('simSpineSessions', {spine: target.b.node})}</th>
                  {[path.current.spineSessions, path.projected.spineSessions].map(({up, total}, i) =>
                    <td key={i} data-pass={up === total}>{up}/{total}</td>)}
                </tr>}
                {sim.mode === 'forward-route' && <tr>
                  <th scope="row">{tr('simForwardRoute')} · {target.a.node} · {path.current.spinePrefix}</th>
                  <td data-pass={path.current.forwardRoute}>{tr(path.current.forwardRoute ? 'simPresent' : 'simMissing')}</td>
                  <td data-pass={path.projected.forwardRoute}>{tr(path.projected.forwardRoute ? 'simPresent' : 'simMissing')}</td>
                </tr>}
                <tr>
                  <th scope="row">Ping · {target.a.node} → {target.b.node}</th>
                  <td data-pass={path.current.replied}>{tr(path.current.replied ? 'simPingOk' : 'simPingFail')}</td>
                  <td data-pass={path.projected.replied}>{tr(path.projected.replied ? 'simPingOk' : 'simPingFail')}</td>
                </tr>
              </>}
              {checks.asMismatches.map(({node, current, projected}) =>
                <tr key={node} data-local-as={node}>
                  <th scope="row">{tr('simLocalAsPlan', {name: node, n: current.planned})}</th>
                  <td data-pass={current.matches}>{current.value ?? tr('simAsUnset')}</td>
                  <td data-pass={projected.matches}>{projected.value ?? tr('simAsUnset')}</td>
                </tr>)}
            </tbody>
          </table>}
        </div>
      </>}
    </div>
  </>;
}

// A closed lab keeps its session in memory until the page reloads, one per lab, so closing the dialog by mistake loses
// nothing. Restart and switching exercises still clear it. `elapsed` keeps the lab's clock where it stopped
interface Kept {sim: Sim; state: SimState; round: number; node: string; logs: Record<string, Line[]>; inputs: Record<string, TerminalInput>;
  variant: number; invalidCase: boolean; elapsed: number; mixed?: MixedSession; walk?: FirstWalk | UplinkDrill}
const kept = new Map<string, Kept>();
const keptKey = (lab: Lab, starter?: boolean) => JSON.stringify([starter ? 'starter' : 'hall', lab.name, lab.nodes.map(n => n.name), lab.commands]);
const guideParam = (walk: Kept['walk']): StarterGuide | undefined =>
  walk && ('rows' in walk ? 'dual-uplink' : 'first-checks');
const keptParam = ({sim, mixed, walk}: Kept) => {
  const guide = guideParam(walk);
  if (guide) return guide;
  if (mixed) return 'mixed';
  const id = sim.challenge && starterCaseId(sim.challenge);
  return id ? caseParam(id) : sim.mode;
};
// An explicit guide starts at the beginning. A plain open resumes the last session.
function resumes(k: Kept, request: StarterRequest){
  if (typeof request === 'object') return 'caseParam' in request && keptParam(k) === request.caseParam;
  return request === 'ready' || keptParam(k) === request;
}

export function LabSim({lab, starter, initialMode = 'ready', onParamChange, onClose}: {
  lab: Lab; starter?: boolean; initialMode?: StarterRequest; onParamChange?(param: string): void; onClose(): void;
}){
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), out = useRef<HTMLPreElement>(null);
  const [key] = useState(() => keptKey(lab, starter));
  const [saved] = useState(() => { const k = kept.get(key); return k && resumes(k, initialMode) ? k : undefined; });
  const started = useRef(Date.now() - (saved?.elapsed ?? 0));
  const first = repairLink(lab);
  const hasHostPair = lab.nodes.filter(n => n.role === 'host').length > 1;
  const requestedCase = typeof initialMode === 'object' && 'caseParam' in initialMode ? initialMode.caseParam : undefined;
  const [shared] = useState(() => requestedCase && !saved ? readStarterCase(lab, requestedCase) : undefined);
  const [invalidCase, setInvalidCase] = useState(saved ? saved.invalidCase : !!requestedCase && !shared);
  const [mixed, setMixed] = useState(() => saved?.mixed ?? (initialMode === 'mixed' && first ? startMixed(first) : undefined));
  const [sim, setSim] = useState(() => {
    if (saved) return saved.sim;
    if (initialMode === 'ecmp' && !starter) return buildSim(lab);
    if (initialMode === 'mixed') return buildSim(lab, mixed?.rounds[0]);
    if (typeof initialMode === 'object') return buildSim(lab, shared);
    if ((initialMode === 'evpn' || initialMode === 'evpn-l3') && !hasHostPair) return buildSim(lab, 'ready');
    return buildSim(lab, roundSetup(lab, first || initialMode === 'empty' ? initialMode : 'ready'));
  });
  const {mode, devices, challenge} = sim;
  const caseId = starter && challenge ? starterCaseId(challenge) : undefined;
  const target = challenge?.target ?? first;
  const exercise = mode !== 'ecmp' && mode !== 'empty' && mode !== 'ready' && mode !== 'roce' && mode !== 'evpn' && mode !== 'evpn-l3' && target;
  const [state, setState] = useState<SimState>(saved?.state ?? START);
  // A restart can keep both mode and case. Remount the exercise to close both hint steps.
  const [round, setRound] = useState(saved?.round ?? 0);
  const [variant, setVariant] = useState(saved?.variant ?? 0);
  const net = useMemo(() => solve({devices, lab}, state), [devices, lab, state]);
  const [savedWalk, setWalk] = useState<Kept['walk']>(() => {
    if (saved) return saved.walk;
    if (starter && typeof initialMode === 'object' && 'guide' in initialMode){
      return initialMode.guide === 'first-checks' ? {step: 'neighbors'} : {rows: []};
    }
  });
  const network = useMemo(() => starter && sim.mode === 'ready' ? firstNetwork(sim, net, state) : undefined,
    [starter, sim, net, state]);
  const walk = savedWalk && network && ('rows' in savedWalk
    ? syncUplinks(savedWalk, network) : syncFirstWalk(savedWalk, network));
  useEffect(() => { if (savedWalk !== walk) setWalk(walk); }, [savedWalk, walk]);
  const guide = mode === 'ecmp' ? 'ecmp' : guideParam(walk);
  function changeWalk(next?: Kept['walk']){
    const param = guideParam(next);
    if (param !== guide){
      setInvalidCase(false);
      onParamChange?.(param ?? 'ready');
    }
    setWalk(next);
  }
  const checks = useMemo(() => exercise ? checkRepair(sim, net, exercise) : undefined, [sim, net, exercise]);
  const progress = mixed && checks && mixedProgress(mixed, checks);
  const initialEcmp = useMemo(() => mode === 'ecmp' ? ecmpBaseline(sim.lab) : undefined, [mode, sim.lab]);
  const ecmp = useMemo(() => initialEcmp && {initial: initialEcmp, current: checkEcmp(sim, net, state)}, [initialEcmp, sim, net, state]);
  const ecmpSummary = ecmp && ecmpDebrief(ecmp);
  const summary = mixed && progress && mixedDebrief(mixed, progress);
  const firstSummary = network && walk && 'step' in walk && firstDebrief(walk, network);
  const uplinkSummary = network && walk && 'rows' in walk && uplinkDebrief(walk, network);
  // Once the solution is visible, even an unanswered round is final for scoring.
  useEffect(() => {
    if (mixed && checks?.complete && mixed.rounds[mixed.index].prediction === undefined) setMixed(recordPrediction(mixed, null));
  }, [mixed, checks?.complete]);
  const practiceMode = mixed ? 'mixed' : mode;
  const [node, setNode] = useState(() => saved?.node ?? target?.a.node ?? lab.nodes.find(n => n.role === 'leaf')!.name);
  const [logs, setLogs] = useState<Record<string, Line[]>>(saved?.logs ?? {});
  const [inputs, setInputs] = useState<Record<string, TerminalInput>>(saved?.inputs ?? {});
  const current = inputs[node] ?? EMPTY_INPUT;
  const draft = inputLine(current);
  function updateInput(name: string, change: (input: TerminalInput) => TerminalInput){
    setInputs(prev => ({...prev, [name]: change(prev[name] ?? EMPTY_INPUT)}));
  }
  function setDraft(name: string, line: string){
    updateInput(name, t => editLine(t, line));
  }
  const now = () => 600 + (Date.now() - started.current) / 1000;   // the lab has been up for ten minutes when it opens

  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  // A resumed case puts its own parameter back in the address
  useEffect(() => { if (saved) onParamChange?.(keptParam(saved)); }, []);
  useEffect(() => { kept.set(key, {sim, mixed, walk, state, round, node, logs, inputs, variant, invalidCase, elapsed: 0}); },
    [key, sim, mixed, walk, state, round, node, logs, inputs, variant, invalidCase]);
  useEffect(() => () => { const k = kept.get(key); if (k) k.elapsed = Date.now() - started.current; }, [key]);
  useEffect(() => { if (out.current) out.current.scrollTop = out.current.scrollHeight; }, [logs, node]);

  const device = sim.devices[node]!, log = logs[node] ?? [];
  const pos = useMemo(() => {
    const rows = (['spine', 'leaf', 'host'] as const).map(role => lab.nodes.filter(n => n.role === role));
    const width = Math.max(...rows.map(r => r.length)) * (W + GAP) + GAP;
    const at: Record<string, {x: number; y: number}> = {};
    rows.forEach(r => r.forEach((n, i) => { at[n.name] = {x: width / 2 + (i - (r.length - 1) / 2) * (W + GAP), y: ROW[n.role]}; }));
    return {at, width};
  }, [lab]);

  // Restart keeps the case of a multi-case exercise; another exercise starts at its first case
  function restart(next: PracticeMode, action: 'reset' | 'next' | 'retry' = 'reset', v = next === mode ? variant : 0){
    let session: MixedSession | undefined;
    if (next === 'mixed' && first){
      if (action === 'retry'){
        if (!progress?.retry) return;
        session = progress.retry();
      } else if (!mixed || (action === 'next' && progress?.score)) session = startMixed(first);
      else if (action === 'reset') session = mixed;
      else if (progress?.canAdvance) session = {...mixed, index: mixed.index + 1};
      else return;
    }
    setWalk(undefined);
    setMixed(session);
    const setup = next === 'mixed' ? session?.rounds[session.index] : roundSetup(lab, next, mixed ? undefined : challenge, action === 'next');
    const fresh = buildSim(lab, setup, v);
    setVariant(v);
    const id = fresh.challenge && starterCaseId(fresh.challenge);
    onParamChange?.(id ? caseParam(id) : next);
    setRound(n => n + 1);
    setInvalidCase(false); setSim(fresh); setState(START);
    setNode(fresh.challenge?.target.a.node ?? first?.a.node ?? lab.nodes.find(n => n.role === 'leaf')!.name);
    setLogs({}); setInputs({});
    input.current?.focus();
  }
  const exec = (line: string, deviceName = node, source: 'submit' | 'shortcut' = 'shortcut') => {
    const r = run(sim, net, deviceName, line, now());
    if (walk && !('rows' in walk) && network && r.observation) setWalk(observeFirstWalk(walk, network, deviceName, r.observation));
    if (r.next) setSim(r.next);
    const lines: Line[] = [{text: `${prompt(devices[deviceName])} ${line}`, kind: 'cmd'},
      ...(r.note && r.note.key === 'help' ? [{text: noteText('help', ''), kind: 'note' as const}] : []),
      ...r.out.map(text => ({text, kind: 'out' as const})),
      ...(r.note && r.note.key !== 'help' && noteText(r.note.key, r.note.arg) ? [{text: noteText(r.note.key, r.note.arg), kind: 'note' as const}] : [])];
    setLogs(l => ({...l, [deviceName]: r.clear ? [] : [...(l[deviceName] ?? []), ...lines].slice(-600)}));
    updateInput(deviceName, t => recordCommand(t, line, source));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Tab' && draft.trim() && !e.shiftKey){
      e.preventDefault();
      const c = complete(sim, net, node, draft);
      if (c.line !== draft) setDraft(node, c.line);
      if (c.options.length) setLogs(l => ({...l, [node]: [...(l[node] ?? []), {text: `${prompt(device)} ${draft}`, kind: 'cmd'}, {text: c.options.join('  '), kind: 'out'}]}));
    } else if (e.key === 'ArrowUp' && current.history.length){
      e.preventDefault();
      updateInput(node, t => browseHistory(t, -1));
    } else if (e.key === 'ArrowDown' && current.recall){
      e.preventDefault();
      updateInput(node, t => browseHistory(t, 1));
    }
  };
  const pick = (name: string) => { setNode(name); input.current?.focus(); };
  const inspect = (name: string, cmd: string) => { pick(name); exec(cmd, name); };
  const toggle = (i: number) => setState(s => ({links: {...s.links, [i]: {down: !s.links[i]?.down, at: now()}}}));
  const press = (act: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); act(); } };
  const cut = Object.values(state.links).filter(l => l.down).length;

  // A few commands worth trying on this device, aimed at another device of the lab
  const other = (role: LabNode['role']) => lab.nodes.find(n => n.role === role && n.name !== node && !(role === 'host' && n.rack === lab.nodes.find(m => m.name === node)?.rack))
    ?? lab.nodes.find(n => n.role === role && n.name !== node);
  const tries = device.role === 'host'
    ? ['ip route', ...(other('host') ? [`ping ${other('host')!.name}`, `traceroute ${other('host')!.name}`] : []), 'cat /etc/netplan/60-datahall.yaml']
    : ['nv show interface', 'nv show vrf default router bgp neighbor', 'nv show vrf default router rib ipv4 route', 'nv config show -o commands',
      ...(challenge ? [] : [`cat ${LAB_DIR}/fabric.txt`]), ...(mode === 'empty' ? [`nv config patch ${LAB_DIR}/fabric.txt`] : []),
      ...(mode === 'roce' || mode === 'ready' ? ['nv show qos roce', `cat ${LAB_DIR}/roce-practice.txt`] : []),
      ...(mode === 'evpn' ? ['nv show evpn vni', 'nv show bridge domain br_default mac-table', `cat ${LAB_DIR}/evpn-practice.txt`] : []),
      ...(mode === 'evpn-l3' ? ['nv show vrf', `nv show vrf ${TENANT.name} evpn`, `nv show vrf ${TENANT.name} router rib ipv4 route`, `cat ${LAB_DIR}/evpn-practice.txt`] : []),
      ...(exercise && target.a.node === node ? [`ping ${target.b.node}`] : []),
      ...(other('leaf') ? [`ping ${other('leaf')!.name}`] : [])];

  const up = Object.values(net.sessions).flat().filter(s => s.up).length;
  const unfinished = unfinishedDevices(sim.names, inputs, sim.pending);
  const stagedCount = Object.keys(sim.pending).length;
  function resume(name: string){
    // A draft shortcut returns directly to the unfinished line, even while browsing history.
    // Ordinary topology navigation still preserves the history cursor.
    const saved = inputs[name];
    if (saved?.recall && saved.draft.trim()) setDraft(name, saved.draft);
    pick(name);
  }

  return (
    <dialog ref={dialog} id="sim" className="sim" aria-labelledby="simTitle" data-node={node} data-starter={!!starter} data-links-down={cut}
      data-sessions={challenge ? undefined : up} data-mode={practiceMode} onClose={onClose}>
      <div className="method-head">
        <h2 id="simTitle">{tr('simTitle', {name: lab.name})}</h2>
        <button type="button" id="simClose" onClick={() => dialog.current?.close()}>{tr('methodClose')}</button>
      </div>
      <div className={`sim-body${pos.width > 520 ? ' wide' : ''}`}>
        <div className="sim-map">
          <div className="sim-exercise">
            <ExerciseMenu mode={practiceMode} hasUplink={!!target} hasHostPair={hasHostPair} starter={starter} select={restart}>
              {!progress?.score && <button type="button" id="simRestart" onClick={() => restart(practiceMode)}>
                {tr(mixed ? 'simRetryRound' : 'simRestart')}
              </button>}
              {challenge && <button type="button" id="simNext" disabled={!!mixed && !checks?.complete}
                onClick={() => restart(practiceMode, 'next')}>{tr(progress?.score ? 'simNewSet' : 'simNext')}</button>}
            </ExerciseMenu>
            {mixed && progress ? <MixedResults session={mixed} progress={progress} retry={() => restart('mixed', 'retry')} /> :
              <p className="sub">{tr(challenge ? 'simChallengeReset' : 'simResetHint')}</p>}
            {ecmp && <EcmpExercise key={round} comparison={ecmp} inspect={inspect} />}
            {network && <FirstChecks lab={lab} network={network} walk={walk} change={changeWalk} toggle={toggle} inspect={inspect} />}
            {ecmpSummary && <ShareDebrief kind="ecmp" debrief={ecmpSummary} />}
            {firstSummary && <ShareDebrief kind="first" debrief={firstSummary} />}
            {uplinkSummary && <ShareDebrief kind="uplink" debrief={uplinkSummary} />}
            {summary && <ShareDebrief kind="set" debrief={summary} />}
            {invalidCase && <p id="simInvalidCase" role="alert">{tr('simInvalidCase')}</p>}
            {guide && <SharePracticeLink key={guide + round} guide={guide} />}
            {caseId && <SharePracticeLink key={caseId} id={caseId} />}
            {exercise && checks && <RepairExercise key={round} checks={checks} mixed={mixed}
              sim={sim} net={net} target={exercise} caseId={caseId} starter={starter}
              choose={prediction => setMixed(current => current && recordPrediction(current, prediction))}
              hasDraft={name => !!inputs[name]?.draft.trim()}
              inspect={inspect}
              fill={(name, cmd) => { pick(name); setDraft(name, cmd); }} />}
            {(mode === 'evpn' || mode === 'evpn-l3') && <EvpnExercise key={round} sim={sim} net={net} next={() => restart(mode, 'reset', variant + 1)}
              inspect={inspect} />}
            {mode === 'roce' && <RoceExercise key={round} sim={sim} next={() => restart('roce', 'reset', variant + 1)} inspect={cmd => {
              // These are switch commands: from a host terminal, run them on the first leaf
              const name = device.role === 'host' ? lab.nodes.find(n => n.role === 'leaf')!.name : node;
              pick(name); exec(cmd, name);
            }} />}
            {mode === 'empty' && <p id="simGoal" role="status">{tr('simBuildHint',
              {up: up / 2, total: lab.links.filter(l => l.kind === 'trunk').length})}</p>}
          </div>
          <p className="sub">{tr('simIntro')}{starter && ' ' + tr('simStarter')}</p>
          <div className="sim-scroll">
            <svg id="simTopology" viewBox={`0 0 ${pos.width} 290`} width={pos.width} height={290} role="group" aria-label={tr('simTopology')}>
              {lab.links.map((l, i) => {
                const a = pos.at[l.a.node]!, b = pos.at[l.b.node]!, down = !!state.links[i]?.down;
                const session = net.sessions[l.a.node]?.find(s => s.iface === l.a.iface)?.up;
                const mine = l.a.node === node || l.b.node === node;
                return (
                  <g key={i} className={`sim-link ${down ? 'down' : !challenge && l.kind === 'trunk' && session ? 'bgp' : ''}${mine ? ' mine' : ''}`} role="button" tabIndex={0}
                    data-link={`${l.a.node}:${l.a.iface}`} data-down={down} aria-pressed={down}
                    aria-label={tr('simLink', {from: `${l.a.node} ${l.a.iface}`, to: `${l.b.node} ${l.b.iface}`})}
                    onClick={() => toggle(i)} onKeyDown={press(() => toggle(i))}>
                    <line className="hit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                  </g>
                );
              })}
              {lab.nodes.map(n => {
                const p = pos.at[n.name]!;
                return (
                  <g key={n.name} className={`sim-node ${n.role}${n.name === node ? ' on' : ''}`} role="button" tabIndex={0} data-sim-node={n.name}
                    aria-pressed={n.name === node} aria-label={tr('simNode', {name: n.name, role: n.role})} onClick={() => pick(n.name)} onKeyDown={press(() => pick(n.name))}>
                    <rect x={p.x - W / 2} y={p.y - H / 2} width={W} height={H} rx={n.role === 'host' ? 12 : 4} />
                    <text x={p.x} y={p.y + 4} textAnchor="middle">{n.name}</text>
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="sub">{tr(challenge ? 'simChallengeLinks' : 'simLinkHint')}</p>
          <div className="row">
            <button type="button" id="simReconnect" disabled={!cut} onClick={() => setState(s => ({links: Object.fromEntries(Object.entries(s.links).map(([i, l]) => [i, l.down ? {down: false, at: now()} : l]))}))}>{tr('simReconnect')}</button>
            <span className="sub" id="simCut" role="status">{cut ? tr('simCut', {n: cut}) : ''}</span>
          </div>
        </div>
        <div className="sim-term">
          <div className="sim-pending">
            <div role="status">{stagedCount ? tr('simPending', {n: stagedCount}) : tr(challenge ? 'simChallengeStage' : 'simStageHint')}</div>
            {unfinished.length > 0 && <div id="simPending" role="group" aria-labelledby="simResume">
              <strong id="simResume">{tr('simResume')}</strong>
              {unfinished.map(({name, draft, staged}) =>
                <button key={name} type="button" data-resume={name} aria-current={node === name || undefined} onClick={() => resume(name)}>
                  <strong>{name}</strong>
                  {draft && <span className="sim-draft">{tr('simDraft')}</span>}
                  {staged && <span className="sim-staged">{tr('simStagedConfig')}</span>}
                </button>)}
            </div>}
            {stagedCount > 0 && <StagedReview sim={sim} node={node} resume={resume} />}
            {sim.pending[node] && <PendingActions key={node} sim={sim} net={net} state={state} node={node} target={exercise || undefined}
              execute={cmd => { exec(cmd); input.current?.focus(); }}
              discard={() => {
                const next = {...sim.pending};
                delete next[node]; setSim({...sim, pending: next}); input.current?.focus();
              }} />}
          </div>
          {/* Narrow screens put the terminal above the topology, so the devices are also offered here */}
          <div className="sim-devices" id="simDevices" role="group" aria-label={tr('simDevices')}>
            {lab.nodes.map(n => <button key={n.name} type="button" data-device={n.name} aria-pressed={node === n.name} onClick={() => pick(n.name)}>{n.name}</button>)}
          </div>
          <pre id="simOut" ref={out} role="log" aria-label={tr('simTerminal', {name: node})} tabIndex={0}>
            {log.length ? log.map((l, i) => <span key={i} className={l.kind}>{l.text + '\n'}</span>) : <span className="note">{tr('simWelcome', {name: node})}</span>}
          </pre>
          <form onSubmit={e => { e.preventDefault(); exec(draft, node, 'submit'); }}>
            <label htmlFor="simInput" id="simPrompt">{prompt(device)}</label>
            <input id="simInput" ref={input} type="text" value={draft} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              onChange={e => setDraft(node, e.target.value)} onKeyDown={onKey} />
          </form>
          <div className="sim-try" id="simTry">
            <span className="sub">{tr('simTry')}</span>
            {tries.map(t => <button type="button" className="link" key={t} onClick={() => { exec(t); input.current?.focus(); }}>{t}</button>)}
          </div>
          <p className="sub">{tr('simLimits')}</p>
        </div>
      </div>
    </dialog>
  );
}
