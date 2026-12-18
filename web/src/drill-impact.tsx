import type {DrillStep} from './drill.ts';
import {catName, tr} from './i18n.ts';
import {CAT} from './catalog.ts';
import {KW_EPS} from './sim.ts';

const MARGINS = {dist: 'gaugeDist', liquid: 'gaugeLiquid', air: 'gaugeAir', network: 'drillPorts', utility: 'gaugeUtility'} as const;
const EVENTS = {fail: 'drillFailed', cascade: 'drillTripped', restore: 'drillRestored', restoreAll: 'drillRestoredAll'} as const;
const number = (v: number) => String(+v.toFixed(2));
const margin = (n: number) => Math.abs(n) <= KW_EPS ? '0' : (n < 0 ? '−' : '+') + (Math.abs(n) < .005 ? '<0.01' : number(Math.abs(n)));

const verdict = ({after}: DrillStep) => tr(after.idle ? 'drillIdle' : after.pass ? 'drillPass' : 'drillBlocked');

function event(step: DrillStep){
  const devices = step.changed.map(i => (i.type === 'cdu' || i.type === 'rpp' ? i.type.toUpperCase() : catName(CAT[i.type])) + ' ' + i.name);
  return tr(EVENTS[step.action]) + ' · ' + devices.join(tr('listSep'));
}

export function DrillImpact({steps, onCascade}: {steps: DrillStep[]; onCascade(): void}){
  const step = steps.at(-1)!;
  const {before, after, transfers, candidates} = step;
  const readings = steps.length > 1 ? [steps[0].before, before, after] : [before, after];
  return (
    <div id="drillImpact">
      <div id="drillResult" role="status" data-pass={after.idle ? 'idle' : after.pass}>
        <strong>{tr('drillStep', {n: steps.length})} · {verdict(step)}</strong>
        <div>{event(step)}</div>
      </div>
      {transfers.length > 0 && <div id="drillTransfers">
        <b>{tr('drillTransfers')}</b>
        {transfers.map((route, i) => <details key={i} data-kind={route.kind} data-lost={!route.to}>
          <summary>
            {route.kind.toUpperCase()} · {route.from ?? tr('drillLost')} → {route.to ?? tr('drillLost')}
            <span>{number(route.kw)} kW</span>
          </summary>
          <div>{tr('drillAffected', {n: route.consumers.length})} · {route.consumers.join(tr('listSep'))}</div>
        </details>)}
      </div>}
      {after.overloads.map(o => <div className="drill-over" key={o.key}>
        <b>{o.kind.toUpperCase()} {o.name}</b> · {number(o.load)} / {number(o.capacity)} kW
        <strong>{tr('drillOver', {kw: number(o.load - o.capacity)})}</strong>
      </div>)}
      {candidates.length > 0 && <>
        <button type="button" id="drillCascade" onClick={onCascade} aria-describedby="drillRule">{tr('drillCascade', {n: candidates.length})}</button>
        <div className="sub" id="drillRule">{candidates.map(c => c.name).join(tr('listSep'))} · {tr('drillRule')}</div>
      </>}
      <table id="drillMargins">
        <thead><tr>
          <th scope="col">{tr('drillSpare')}</th>
          {steps.length > 1 && <th scope="col">{tr('drillStart')}</th>}
          <th scope="col">{tr('drillBefore')}</th><th scope="col">{tr('drillNow')}</th>
        </tr></thead>
        <tbody>{(Object.keys(MARGINS) as (keyof typeof MARGINS)[]).map(field =>
          <tr key={field} data-margin={field}>
            <th scope="row">{tr(MARGINS[field])}</th>
            {readings.map((r, i) => <td key={i} data-short={r.spare[field] < -KW_EPS}>{margin(r.spare[field])}</td>)}
          </tr>)}</tbody>
      </table>
      <p className="sub">{tr('drillScope')}</p>
      {steps.length > 1 && <details id="drillHistory">
        <summary>{tr('drillHistory')} ({steps.length})</summary>
        <ol>{steps.map((s, i) => <li key={i}>{event(s)} · {verdict(s)}</li>)}</ol>
      </details>}
    </div>
  );
}
