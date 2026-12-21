// An isolated comparison against the current construction phase. No editor actions.
import {useState} from 'react';
import {CAT, CATALOG} from './catalog.ts';
import {catName, reasonText, tr} from './i18n.ts';
import {state} from './state.ts';
import {displayValue, trialCatalog, trialFields, trialReading, trialRule, type TrialDraft} from './equipment-trial.ts';
import type {HallModel} from './model.ts';
import type {Item, RangeField} from './types.ts';

const LABEL = {
  kw: 'trialKw', gpus: 'rowGpu', liq: 'trialLiquid', ports: 'rowPorts', cap: 'trialPrice',
  liqCool: 'rowLiquidCap', airCool: 'rowAirCap', dist: 'rowDistCap', ovh: 'rowOverhead',
} as const;
function label(field: RangeField){
  const unit = ['liqCool', 'airCool', 'dist', 'ovh'].includes(field) ? ' (kW)' : '';
  return tr(LABEL[field]) + unit;
}

const number = new Intl.NumberFormat('en-US', {maximumFractionDigits: 3});
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
type Reading = ReturnType<typeof trialReading>;

function verdict({reasons, loads}: Reading){
  if (!reasons.length) return tr('designsOk');
  const failures = reasons.map(reason => {
    if (reason.kind !== 'overload') return reasonText(reason);
    const supply = loads.supplies.get(reason.item)!;
    return reasonText(reason) + ' (' + number.format(supply.loadKw) + ' / ' + number.format(supply.capacityKw) + ' kW)';
  });
  return tr('designsBlocked', {reasons: failures.join(' · ')});
}

function TrialResults({items, trial}: {items: Item[]; trial: typeof CAT}){
  const {utility, energy, ownership} = state;
  const base = trialReading(items, CAT, utility, energy, ownership);
  const user = trialReading(items, trial, utility, energy, ownership);
  const rows: [string, string, (r: Reading) => string][] = [
    ['it', tr('trialIt'), r => number.format(r.totals.it)],
    ['facility', tr('trialFacility'), r => number.format(r.totals.facility)],
    ['pue', 'PUE', r => r.totals.it ? r.totals.pue.toFixed(3) : '—'],
    ['dist', tr('gaugeDist') + ' (kW)', r => number.format(r.totals.dist)],
    ['liquid', tr('gaugeLiquid') + ' (kW)', r => number.format(r.totals.liqHeat) + ' / ' + number.format(r.totals.liqCap)],
    ['air', tr('gaugeAir') + ' (kW)', r => number.format(r.totals.airHeat) + ' / ' + number.format(r.totals.airCap)],
    ['ports', tr('trialPorts'), r => number.format(r.totals.gpus) + ' / ' + number.format(r.totals.ports)],
    ['capex', tr('gaugeCapex'), r => usd.format(r.totals.capex * 1e6)],
    ['energy', tr('designsEnergy') + ' (MWh)', r => number.format(r.annual.totalMWh)],
    ['cost', tr('rowCost'), r => usd.format(r.annual.cost)],
    ['total', tr('rowOwnTotal', {n: ownership.years}), r => usd.format(r.total)],
  ];
  return <>
    <p className="sub">{tr('trialBasis', {u: utility, pct: Math.round(energy.load * 100), rate: energy.price, price: Number((ownership.maint * 100).toFixed(2))})}</p>
    <table id="trialResults">
      <thead><tr><th scope="col">{tr('trialHall')}</th><th scope="col">{tr('sensitivityBase')}</th><th scope="col">{tr('trialUser')}</th></tr></thead>
      <tbody>
        <tr data-metric="status"><th scope="row">{tr('designsStatus')}</th>
          {[base, user].map((reading, i) => <td key={i} data-blocked={!!reading.reasons.length}>{verdict(reading)}</td>)}
        </tr>
        {rows.map(([key, name, show]) => {
          const before = show(base), after = show(user);
          return <tr key={key} data-metric={key}><th scope="row">{name}</th><td>{before}</td><td data-changed={before !== after}>{after}</td></tr>;
        })}
      </tbody>
    </table>
    <p className="sub">{tr('trialLimits')}</p>
  </>;
}

export function EquipmentTrialPanel({model}: {model: HallModel}){
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<TrialDraft>({});
  const items = model.planned;
  const comparison = open && state.ui.mode === 'design' ? trialCatalog(items, CAT, draft) : null;
  const devices = CATALOG.filter(d => comparison?.counts.has(d.id));
  const device = devices.find(d => d.id === selected) ?? devices[0];
  function change(id: string, field: RangeField, raw?: string){
    setDraft(old => ({...old, [id]: {...old[id], [field]: raw}}));
  }
  return <details id="equipmentTrial" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{tr('trialTitle')}</summary>
    {comparison && <>
      <p className="sub">{tr('trialIntro')}</p>
      {device ? <>
        <div className="goal"><label className="wide">{tr('trialSelect')}
          <select id="trialDevice" value={device.id} onChange={e => setSelected(e.target.value)}>
            {devices.map(d => <option key={d.id} value={d.id}>{catName(d)} × {comparison.counts.get(d.id)}</option>)}
          </select>
        </label></div>
        <table id="trialInputs">
          <thead><tr><th scope="col">{tr('trialEach')}</th><th scope="col">{tr('sensitivityBase')}</th><th scope="col">{tr('trialUser')}</th></tr></thead>
          <tbody>{trialFields(device).map(field => {
            const base = displayValue(device, field);
            const edit = comparison.edits.find(e => e.device === device && e.field === field);
            return <tr key={device.id + field}>
              <th scope="row"><label htmlFor={'trial-' + field}>{label(field)}</label></th><td>{base}</td>
              <td data-changed={!!edit}><input id={'trial-' + field} inputMode={trialRule(field) === 'trialCount' ? 'numeric' : 'decimal'}
                aria-invalid={edit?.value === null} title={tr(trialRule(field))}
                value={draft[device.id]?.[field] ?? String(base)} onChange={e => change(device.id, field, e.target.value)} /></td>
            </tr>;
          })}</tbody>
        </table>
      </> : <p className="sub">{tr('issueEmpty')}</p>}
      {comparison.edits.length > 0 && <div id="trialEdits">
        <strong>{tr('trialChanges')}</strong>
        {comparison.edits.map(({device: d, field, count, base, value}) =>
          <div key={d.id + field} data-field={field} data-active={!!count} role={count && value === null ? 'alert' : undefined}>
            <span>{catName(d)} {count ? '× ' + count : tr('trialInactive')} · {label(field)} {base} → {value ?? tr(trialRule(field))}</span>
            <button className="link" aria-label={[tr('trialReset'), catName(d), label(field)].join(' ')}
              onClick={() => change(d.id, field)}>{tr('trialReset')}</button>
          </div>)}
        <button onClick={() => setDraft({})}>{tr('trialResetAll')}</button>
      </div>}
      {device && (comparison.trial ? <TrialResults items={items} trial={comparison.trial} /> : <p className="sub">{tr('trialFix')}</p>)}
    </>}
  </details>;
}
