import {useState} from 'react';
import {CAT, CATALOG} from './catalog.ts';
import {sameLayout, toEntry} from './edit.ts';
import {equipmentName, floorCells} from './grid.ts';
import {catName, reasonText, tr} from './i18n.ts';
import {compute, fmt} from './sim.ts';
import {snapshot, state} from './state.ts';
import {WorkloadTracePanel} from './workload-trace-panel.tsx';
import {acceleratorUnit, jobAllocation, MAX_JOB_INPUT, planWorkload, validCount, workloadHall} from './workload.ts';
import type {Fit, Placement, WorkloadPlan} from './workload.ts';
import type {HallModel} from './model.ts';
import type {Layout} from './types.ts';

type OpenLayout = (layout: Layout) => void;
const LIMIT = {utility: 'workFeedLimit', floor: 'workFloorLimit', layout: 'workLayoutLimit', n1: 'workN1Limit'} as const;

function Comparison({plan}: {plan: WorkloadPlan}){
  const {local, pooled, perRack, racks, demand} = plan;
  const name = acceleratorUnit(plan.type);
  function row(key: keyof Fit, label: string){
    return <tr data-metric={key}>
      <th scope="row">{label}</th>
      {[local, pooled].map((fit, i) => <td key={i}>{fit[key]?.toLocaleString() ?? '—'}</td>)}
    </tr>;
  }
  return (
    <div id="workComparison" aria-live="polite">
      <p>{tr('workDemand', {need: demand.toLocaleString(), name, racks: racks.length, per: perRack, cap: (racks.length * perRack).toLocaleString()})}</p>
      <table>
        <thead><tr><th scope="col">{tr('workPlacement')}</th><th scope="col">{tr('workLocal')}</th><th scope="col">{tr('workPooled')}</th></tr></thead>
        <tbody>
          {row('placed', tr('workFit'))}
          {row('idle', tr('workIdle', {name}))}
          {row('required', tr('workRequired'))}
          {row('extra', tr('workExtra'))}
        </tbody>
      </table>
      {local.required === null
        ? <p className="sub">{tr('workTooLarge', {per: perRack, name})}</p>
        : pooled.placed > local.placed && <p className="sub">{tr('workFragments', {n: perRack % plan.perJob, name, gap: pooled.placed - local.placed})}</p>}
    </div>
  );
}

function Allocation({plan, mode}: {plan: WorkloadPlan; mode: Placement}){
  const [job, setJob] = useState('1');
  const n = Number(job), valid = validCount(n) && n <= plan.jobs;
  const parts = jobAllocation(plan, mode, n);
  return (
    <div id="workAllocation">
      <div className="goal">
        <label><span>{tr('workJob', {max: plan.jobs})}</span>
          <input id="workJob" type="number" min={1} max={plan.jobs} step={1} value={job} aria-invalid={!valid} onChange={e => setJob(e.target.value)} />
        </label>
      </div>
      <div aria-live="polite">
        {!valid ? <p role="alert">{tr('workRange', {max: plan.jobs})}</p>
          : !parts.length ? <p>{tr('workUnplaced', {n})}</p>
          : <ul>{parts.map(({rack, first, last}) => <li key={equipmentName(rack)}>
              <code>{equipmentName(rack)}</code> · {acceleratorUnit(plan.type)} {first === last ? first : first + '–' + last} ({last - first + 1})
            </li>)}</ul>}
      </div>
    </div>
  );
}

// The preview is a separate, complete hall. A key on the parent discards it
// when an input changes, including the editor's utility feed.
function Proposal({plan, mode, utility, n1, onOpen}: {
  plan: WorkloadPlan; mode: Placement; utility: number; n1: boolean; onOpen: OpenLayout;
}){
  const [result, setResult] = useState<ReturnType<typeof workloadHall>>(null);
  const layout = result && {u: utility, list: result.list.map(toEntry)};
  const same = layout && sameLayout(snapshot(), layout);
  return (
    <>
      <button type="button" id="workPreview" disabled={plan[mode].required === null}
        onClick={() => setResult(workloadHall(plan, mode, utility, n1))}>{tr('workPreview', {u: utility})}</button>
      {result && layout && <div id="workProposal" role="status">
        <p>{tr('workResult', {placed: result.placed, total: plan.jobs, racks: result.racks, cells: floorCells(result.list),
          facility: fmt(compute(result.list, CAT, utility).facility)})}</p>
        {result.limit ? <p className="short">{tr(LIMIT[result.limit])}</p> : <>
          <p className="sub">{tr('workReplaceNote')}</p>
          <button type="button" id="workApply" disabled={!!same} onClick={() => onOpen(layout)}>{tr(same ? 'workApplied' : 'workApply')}</button>
        </>}
      </div>}
    </>
  );
}

export function WorkloadPanel({model, onOpen}: {model: HallModel; onOpen: OpenLayout}){
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('');
  const [jobs, setJobs] = useState('9');
  const [perJob, setPerJob] = useState('64');
  const [mode, setMode] = useState<Placement>('local');
  const [n1, setN1] = useState(false);
  const {utility, viewPhase} = state;
  const plan = open && planWorkload(model.active, {type, jobs: Number(jobs), perJob: Number(perJob)});
  return (
    <details id="workloadPanel" onToggle={e => {
      setOpen(e.currentTarget.open);
      if (!type) setType(model.active.find(i => CAT[i.type].gpus)?.type ?? 'gb200');
    }}>
      <summary>{tr('workTitle')}</summary>
      {open && <>
        <p className="sub">{tr('workIntro')}</p>
        <div className="goal">
          <label className="wide"><span>{tr('goalType')}</span>
            <select id="workType" value={type} onChange={e => setType(e.target.value)}>
              {CATALOG.filter(t => t.gpus).map(t => <option key={t.id} value={t.id}>{catName(t)}</option>)}
            </select>
          </label>
          <WorkloadTracePanel type={type} items={model.active} onUse={(n, size) => {
            setJobs(String(n));
            setPerJob(String(size));
          }} />
          <label><span>{tr('workJobs')}</span>
            <input id="workJobs" type="number" min={1} max={MAX_JOB_INPUT} step={1} value={jobs}
              aria-invalid={!validCount(Number(jobs))} onChange={e => setJobs(e.target.value)} />
          </label>
          <label><span>{tr('workSize', {name: acceleratorUnit(type)})}</span>
            <input id="workSize" type="number" min={1} max={MAX_JOB_INPUT} step={1} value={perJob}
              aria-invalid={!validCount(Number(perJob))} onChange={e => setPerJob(e.target.value)} />
          </label>
        </div>
        {viewPhase !== null && <p className="sub">{tr('viewIssues', {n: viewPhase})}</p>}
        {model.blocking && <p className="short" role="status">{tr('workBlocked', {reason: reasonText(model.reasons[0])})}</p>}
        {!plan ? <p role="alert">{tr('workRange', {max: MAX_JOB_INPUT})}</p> : <>
          <Comparison plan={plan} />
          <div className="goal">
            <label className="check wide"><input type="checkbox" id="workSplit" checked={mode === 'pooled'}
              onChange={e => setMode(e.target.checked ? 'pooled' : 'local')} />{tr('workSplit')}</label>
          </div>
          <Allocation key={jobs} plan={plan} mode={mode} />
          <p className="sub">{tr('workAssumption')}</p>
          <div className="goal">
            <label className="check wide"><input type="checkbox" id="workN1" checked={n1}
              onChange={e => setN1(e.target.checked)} />{tr('workN1')}</label>
          </div>
          <Proposal key={[type, jobs, perJob, mode, utility, n1].join('/')} plan={plan} mode={mode} utility={utility} n1={n1} onOpen={onOpen} />
        </>}
      </>}
    </details>
  );
}
