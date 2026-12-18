import type {ReactNode} from 'react';
import {CAT} from './catalog.ts';
import {keyOf} from './grid.ts';
import {catName, loc, reasonText, tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {panelFailures} from './panel-analysis.ts';
import {canFail} from './redundancy.ts';
import {state} from './state.ts';

// Failure drill: current failure count, and the N+1 check of the planned layout ignoring the drill
const MAX_SPOF = 5;
export function DrillPanel({model, onRestore}: {model: HallModel; onRestore(): void}){
  if (state.ui.mode !== 'drill') return null;
  const planned = model.planned;
  let items: ReactNode = null;
  if (planned.some(i => canFail(CAT[i.type]))){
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
      <p className="sub">{tr('drillIntro')}</p>
      <div className="row" id="drillBar" style={{alignItems: 'center', marginBottom: 6}} hidden={!state.failed.size}>
        <span id="drillStatus">{tr('drillActive', {n: state.failed.size})}</span>
        <button type="button" id="drillRestoreAll" onClick={onRestore}>{tr('drillRestoreAll')}</button>
      </div>
      <ul className="issues" id="n1">{items}</ul>
    </>
  );
}
