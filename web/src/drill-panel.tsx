import {useState, type ReactNode} from 'react';
import type {Actions} from './ui.tsx';
import {AisleVisit} from './aisle-panel.tsx';
import {DrillImpact} from './drill-impact.tsx';
import {CAT} from './catalog.ts';
import {equipmentName, keyOf} from './grid.ts';
import {catName, loc, reasonText, tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {panelFailures} from './panel-analysis.ts';
import {canFail} from './redundancy.ts';
import {state} from './state.ts';

// Failure drill: current failure count, and the N+1 check of the planned layout ignoring the drill
const MAX_SPOF = 5;
type DrillActions = Pick<Actions, 'restoreAll' | 'toggleFailed' | 'cascade' | 'backDrill' | 'aimAisle'>;
export function DrillPanel({model, actions}: {model: HallModel; actions: DrillActions}){
  const [choice, setChoice] = useState('');
  if (state.ui.mode !== 'drill') return null;
  const planned = model.planned;
  const facilities = planned.filter(i => canFail(CAT[i.type])).sort((a, b) => a.z - b.z || a.x - b.x)
    .map(i => ({key: keyOf(i.x, i.z), label: equipmentName(i) + ' · ' + catName(CAT[i.type])}));
  const target = facilities.find(f => f.key === choice) ?? facilities.find(f => f.key === state.selected) ?? facilities[0];
  let items: ReactNode = null;
  if (target){
    const spof = panelFailures(planned, CAT, state.utility);
    if (spof === null) items = <li className="warn">{tr('n1Blocked')}</li>;
    else if (!spof.length) items = <li className="ok">{tr('n1Ok')}</li>;
    else items = <>
      <li className="warn">{tr('n1Bad', {n: spof.length})}</li>
      {spof.slice(0, MAX_SPOF).map(r =>
        <li key={keyOf(r.item.x, r.item.z)} className="warn">{tr('n1Item', {name: catName(CAT[r.item.type]), loc: loc(r.item.x, r.item.z), reasons: r.reasons.map(reasonText).join(tr('listSep'))})}</li>)}
      {spof.length > MAX_SPOF && <li className="warn">{tr('moreMessages', {n: spof.length - MAX_SPOF})}</li>}
    </>;
  }
  return (
    <>
      <h2>{tr('hDrill')}</h2>
      <p className="sub">{tr(target ? 'drillIntro' : 'drillEmpty')}</p>
      <div id="drillControls">
        {target && <div className="row">
          <select id="drillUnit" aria-label={tr('drillUnit')} value={target.key} onChange={e => setChoice(e.target.value)}>
            {facilities.map(f => <option key={f.key} value={f.key}>{f.label}{state.failed.has(f.key) && ' · ' + tr('statusFailed')}</option>)}
          </select>
          <button type="button" id="drillToggle" onClick={() => actions.toggleFailed(target.key)}>
            {tr(state.failed.has(target.key) ? 'drillRestore' : 'drillFail')}
          </button>
        </div>}
        <div className="row" id="drillBar" hidden={!state.failed.size && !state.drill.length}>
          {state.failed.size > 0 && <span id="drillStatus">{tr('drillActive', {n: state.failed.size})}</span>}
          {state.drill.length > 0 && <button type="button" id="drillBack" onClick={actions.backDrill}>{tr('drillBack')}</button>}
          {state.failed.size > 0 && <button type="button" id="drillRestoreAll" onClick={actions.restoreAll}>{tr('drillRestoreAll')}</button>}
        </div>
      </div>
      {state.drill.length > 0 && <DrillImpact steps={state.drill} onCascade={actions.cascade} />}
      <ul className="issues" id="n1">{items}</ul>
      <AisleVisit model={model} aim={actions.aimAisle} />
    </>
  );
}
