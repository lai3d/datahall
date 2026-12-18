import {useState} from 'react';
import {APPROACH, coolingLoops, DEFAULT_LOOPS, SIDES, WATER_HEAT} from './cooling.ts';
import type {CoolingResult, Loop, Side} from './cooling.ts';
import {tr} from './i18n.ts';
import type {HallModel} from './model.ts';
import {state} from './state.ts';

const SIDE = {facility: 'coolFacility', equipment: 'coolEquipment'} as const;
const FIELDS = ['supply', 'returnLimit', 'flow'] as const;
const LABEL = {supply: 'coolSupply', returnLimit: 'coolReturn', flow: 'coolFlow'} as const;
const fmt = (v: number) => v > 0 && v < .005 ? '<0.01' : String(+v.toFixed(2));
const kw = (v: number) => fmt(v) + ' kW';
type Draft = Record<Side, Partial<Record<keyof Loop, string>>>;

function LoopBand({side, result}: {side: Side; result: CoolingResult}){
  const l = result[side];
  return (
    <div className="loop-band" data-side={side} data-short={l.short}>
      <div className="loop-pipe supply"><span>{tr('coolCold')}</span><b>{fmt(l.supply)}°C</b><i aria-hidden="true">↓</i></div>
      <div className="loop-body">
        <strong>{tr(SIDE[side])}</strong>
        <div>ΔT {fmt(l.delta)}°C · {kw(l.capacity)}</div>
        <div>{fmt(l.flow)} L/s</div>
        <small>{tr('coolRequired', {n: Math.ceil(l.requiredFlow * 100 - 1e-9) / 100})}</small>
        {l.short && <b>{tr('coolShort', {gap: fmt(result.heat - l.capacity)})}</b>}
      </div>
      <div className="loop-pipe return"><span>{tr('coolWarm')}</span><b>{fmt(l.maxReturn)}°C</b><i aria-hidden="true">↑</i></div>
    </div>
  );
}

function Diagram({result: r}: {result: CoolingResult}){
  const pass = !r.shortfall;
  return <>
    <div id="coolStatus" role="status" data-pass={pass}>
      <strong>{pass ? tr('coolPass') : tr('coolShort', {gap: fmt(r.shortfall)})}</strong>
      <span>{tr('coolRemoved', {used: fmt(r.removed), total: fmt(r.heat)})}</span>
    </div>
    <figure id="coolDiagram" aria-labelledby="coolTitle">
      <div className="loop-node">{tr('coolPlant')}</div>
      <LoopBand side="facility" result={r} />
      <div className="loop-node exchanger" data-side="cdu" data-short={r.cduShort || r.approachShort}>
        <strong>CDU × {r.cdus.length} · {kw(r.cduCapacity)}</strong>
        <div>{tr('coolGap', {gap: fmt(r.gap), n: APPROACH})}</div>
        {r.approachShort && <b>{tr('coolApproachShort')}</b>}
        {!r.cdus.length && <b>{tr('coolMissing')}</b>}
        {r.cdus.filter(c => c.short).map(c => <b key={c.name}>{c.name} · {tr('coolShort', {gap: fmt(c.load - c.capacity)})}</b>)}
      </div>
      <LoopBand side="equipment" result={r} />
      <div className="loop-node">{tr('coolPlates')} · {kw(r.heat)}</div>
      {r.facility.maxReturn < r.facility.returnLimit &&
        <figcaption>{tr('coolCapped', {n: fmt(r.facility.maxReturn), gap: APPROACH})}</figcaption>}
    </figure>
    {r.cdus.length > 0 && <details id="coolUnits">
      <summary>{tr('coolUnits')}</summary>
      {r.cdus.map(c => <div className="cool-unit" data-short={c.short} key={c.name}>
        <span>{c.name}</span><span>{fmt(c.load)} / {kw(c.capacity)}</span>
      </div>)}
    </details>}
  </>;
}

export function CoolingPanel({model}: {model: HallModel}){
  const [draft, setDraft] = useState<Draft>({facility: {}, equipment: {}});
  if (state.ui.mode !== 'drill') return null;
  function loop(side: Side): Loop{
    function value(field: keyof Loop){
      const raw = draft[side][field];
      return raw === '' ? NaN : Number(raw ?? DEFAULT_LOOPS[side][field]);
    }
    return {supply: value('supply'), returnLimit: value('returnLimit'), flow: value('flow')};
  }
  const heat = model.totals.liqHeat;
  const result = heat && coolingLoops(heat, model.loads, {facility: loop('facility'), equipment: loop('equipment')});
  return (
    <section id="coolingLoops" aria-labelledby="coolTitle">
      <h2 id="coolTitle">{tr('coolTitle')}</h2>
      {!heat ? <p className="sub">{tr('coolEmpty')}</p> : <>
        <p className="sub">{tr('coolIntro')}</p>
        <table aria-labelledby="coolTitle">
          <thead><tr><th></th>{SIDES.map(side => <th key={side} scope="col">{tr(SIDE[side])}</th>)}</tr></thead>
          <tbody>{FIELDS.map(field => <tr key={field}>
            <th scope="row">{tr(LABEL[field])}</th>
            {SIDES.map(side => <td key={side}>
              <input type="number" inputMode="decimal" min={0} max={field === 'flow' ? undefined : 100} step="any"
                required id={`cool-${side}-${field}`} aria-label={tr(SIDE[side]) + ' ' + tr(LABEL[field])}
                value={draft[side][field] ?? String(DEFAULT_LOOPS[side][field])}
                onChange={ev => {
                  const text = ev.target.value;
                  setDraft(d => ({...d, [side]: {...d[side], [field]: text}}));
                }} />
            </td>)}
          </tr>)}</tbody>
        </table>
        <button type="button" id="coolReset" onClick={() => setDraft({facility: {}, equipment: {}})}>{tr('coolReset')}</button>
        {result ? <Diagram result={result} /> : <p role="alert">{tr('coolInvalid')}</p>}
        <details id="coolMethod">
          <summary>{tr('coolMethod')}</summary>
          <p>{tr('coolFormula', {k: WATER_HEAT, gap: APPROACH})}</p>
          <p>{tr('coolScope')}</p>
        </details>
      </>}
    </section>
  );
}
