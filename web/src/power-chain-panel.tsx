import {useState} from 'react';
import {CAT} from './catalog.ts';
import {tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {PATHS, STAGES, powerChain} from './power-chain.ts';
import type {Path, PathLoad, Ratings, Reading, Stage} from './power-chain.ts';
import {state} from './state.ts';

const LABEL = {transformer: 'chainTransformer', switchgear: 'chainSwitchgear', ups: 'chainUps', pdu: 'chainPdu'} as const;
const number = (v: number) => String(+v.toFixed(2));
const margin = (v: number) => v < 0 ? '−' + number(-v) : '+' + number(v);

function Meter({value}: {value: Reading}){
  const {load, capacity, spare, short} = value;
  const width = capacity ? Math.min(100, load * 100 / capacity) : load ? 100 : 0;
  return <div className="chain-meter" data-short={short}>
    <span>{number(load)} / {number(capacity)}</span>
    <div className="bar" aria-hidden="true"><i style={{width: width + '%'}} /></div>
    <small>{margin(spare)}</small>
  </div>;
}

// A positive combined RPP margin can hide an overload on one branch.
function deficits(path: PathLoad){
  const parts = path.stages.filter(s => s.short).map(s => tr(LABEL[s.stage]) + ' ' + margin(s.spare));
  if (path.distribution.short) parts.push('RPP ' + margin(path.distribution.spare));
  else for (const r of path.rpps) if (r.short) parts.push(r.name + ' ' + margin(r.spare));
  return parts.join(tr('listSep'));
}

function Readings({model, ratings, failed}: {model: HallModel; ratings: Ratings; failed: Path | null}){
  const {current, solo, utility, dual, fits} = powerChain(model.active, model.planned, CAT, model.totals,
    state.utility, ratings, failed);
  const online = PATHS.filter(p => p !== failed);
  const issues = online.filter(p => !current[p].fits).map(p => p + ' · ' + deficits(current[p]));
  if (utility.short) issues.unshift(tr('gaugeUtility') + ' ' + margin(utility.spare));
  return <>
    <div id="chainNow" role="status" data-pass={fits}>
      <strong>{tr(fits ? 'chainPass' : 'chainFail')}</strong>
      {issues.length > 0 && <div>{issues.join(' · ')} kW</div>}
    </div>
    <p className="sub">{tr('chainLegend')}</p>
    <table id="chainFlows" aria-labelledby="chainTitle">
      <thead><tr><th scope="col">kW</th>
        {PATHS.map(p => <th key={p} scope="col" data-path={p}>
          {p} · {p === failed ? tr('chainOff') : current[p].share * 100 + '%'}
        </th>)}
      </tr></thead>
      <tbody>
        <tr data-stage="utility"><th scope="row">{tr('gaugeUtility')}</th><td colSpan={2}><Meter value={utility} /></td></tr>
        {STAGES.map((stage, i) => <tr key={stage} data-stage={stage}>
          <th scope="row">{tr(LABEL[stage])}</th>
          {PATHS.map(p => <td key={p} data-path={p}>{p === failed ? '–' : <Meter value={current[p].stages[i]} />}</td>)}
        </tr>)}
        <tr data-stage="rpp"><th scope="row">RPP</th>
          {PATHS.map(p => <td key={p} data-path={p}>{p === failed ? '–' : <Meter value={current[p].distribution} />}</td>)}
        </tr>
        <tr data-stage="racks"><th scope="row">{tr('chainRacks')}</th>
          <td colSpan={2}>{number(model.totals.it)} kW</td></tr>
      </tbody>
    </table>
    <details id="chainPanels">
      <summary>{tr('chainPanels')}</summary>
      {online.map(p => <div key={p}>
        {!current[p].rpps.length && <p>{p} · {tr('chainMissing')}</p>}
        {current[p].rpps.map(r => <div key={r.name} className="chain-branch" data-panel={r.name}>
          <b>{p} · {r.name}</b><Meter value={r} />
          <small>{r.racks.join(tr('listSep')) || tr('chainUnused')}</small>
        </div>)}
      </div>)}
    </details>
    <div id="chainDual" data-pass={dual}>
      <strong>{tr(dual ? 'chainDualPass' : 'chainDualFail')}</strong>
      {PATHS.map(p => <div key={p} data-alone={p}>
        {tr('chainAlone', {name: p})} · {solo[p].fits ? tr('chainEnough') : deficits(solo[p]) + ' kW'}
      </div>)}
      {utility.short && <p>{tr('chainUpstream')}</p>}
    </div>
    <p className="sub">{tr('chainScope')}</p>
  </>;
}

export function PowerChainPanel({model}: {model: HallModel}){
  const [failed, setFailed] = useState<Path | null>(null);
  const [ratings, setRatings] = useState<Ratings>({A: {}, B: {}});
  if (state.ui.mode !== 'drill') return null;
  function rate(p: Path, stage: Stage, value: string){
    setRatings(prev => ({...prev, [p]: {...prev[p], [stage]: value === '' ? undefined : Number(value)}}));
  }
  const invalid = PATHS.some(p => Object.values(ratings[p]).some(v => v !== undefined && (!Number.isFinite(v) || v < 0)));
  return (
    <section id="powerChain" aria-labelledby="chainTitle">
      <h2 id="chainTitle">{tr('chainTitle')}</h2>
      <p className="sub">{tr('chainIntro')}</p>
      {!model.totals.it ? <p className="sub">{tr('chainEmpty')}</p> : <>
        <div className="row seg" id="chainOutage" role="group" aria-label={tr('chainTitle')}>
          {([null, ...PATHS] as const).map(p => <button type="button" key={p ?? 'both'} data-fail={p ?? 'none'}
            aria-pressed={failed === p} onClick={() => setFailed(p)}>
            {p ? tr('chainDrop', {name: p}) : tr('chainNormal')}
          </button>)}
        </div>
        <details id="chainRatings">
          <summary>{tr('chainRatings')}</summary>
          <p className="sub">{tr('chainDefaults')}</p>
          <table>
            <thead><tr><th>kW</th>{PATHS.map(p => <th key={p} scope="col">{p}</th>)}</tr></thead>
            <tbody>{STAGES.map(stage => <tr key={stage}>
              <th scope="row">{tr(LABEL[stage])}</th>
              {PATHS.map(p => <td key={p}><input type="number" min={0} step="any" inputMode="decimal"
                id={`chain-${p}-${stage}`} aria-label={p + ' ' + tr(LABEL[stage]) + ' kW'}
                placeholder={number(state.utility * 1000)} value={ratings[p][stage] ?? ''}
                onChange={e => rate(p, stage, e.target.value)} /></td>)}
            </tr>)}</tbody>
          </table>
          <button type="button" id="chainReset" onClick={() => setRatings({A: {}, B: {}})}>{tr('chainReset')}</button>
        </details>
        {invalid ? <p role="alert">{tr('chainInvalid')}</p> : <Readings model={model} ratings={ratings} failed={failed} />}
        <details id="chainMethod">
          <summary>{tr('chainMethod')}</summary>
          <p className="sub">{tr('chainRouting')}</p>
          <p className="sub">{tr('chainLoads')}</p>
        </details>
      </>}
    </section>
  );
}
