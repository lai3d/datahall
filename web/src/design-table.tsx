// Shared presentation for the editor pin and read-only comparisons in the local library.
import {panelSummary} from './panel-analysis.ts';
import {DEFAULT_FABRIC, sameFabric} from './fabric.ts';
import {CAT} from './catalog.ts';
import {delta, METRICS} from './designs.ts';
import type {DesignSummary, Metric} from './designs.ts';
import {fmtEnergy, fmtMoney} from './energy.ts';
import type {EnergyInputs} from './energy.ts';
import {REASON_TEXT, catName, tr} from './i18n.ts';
import type {MessageKey} from './i18n.ts';
import {fmt} from './sim.ts';
import type {Layout} from './types.ts';

const METRIC_LABEL = {gpus: 'rowGpu', devices: 'designsDevices', cells: 'designsCells', itKw: 'hudIt', facilityKw: 'repFacility', pue: 'hudPue',
  utilityMw: 'hUtility', capexM: 'gaugeCapex', energyMWh: 'designsEnergy', costUsd: 'rowCost'} as const satisfies Record<Metric, MessageKey>;
function metricText(key: Metric, v: number): string{
  switch (key){
    case 'itKw': case 'facilityKw': return fmt(v);
    case 'pue': return v ? v.toFixed(2) : '–';
    case 'utilityMw': return `${v} MW`;
    case 'capexM': return tr('capex', {m: v.toFixed(1)});
    case 'energyMWh': return fmtEnergy(v);
    case 'costUsd': return fmtMoney(v);
    default: return v.toLocaleString();
  }
}
const deltaText = (key: Metric, d: number): string =>
  d === 0 ? '=' : (d > 0 ? '+' : '−') + (key === 'pue' ? Math.abs(d).toFixed(2) : key === 'capexM' ? `$${Math.abs(d).toFixed(1)}M` : metricText(key, Math.abs(d)));
const networkText = (f = DEFAULT_FABRIC) =>
  tr('fabricOversubValue', {r: f.oversubscription}) + ' · ' + tr(f.railOptimized ? 'repRailsOn' : 'repRailsOff');
const racksText = (s: DesignSummary) => s.racks.length ? s.racks.map(([t, n]) => `${n} × ${catName(CAT[t])}`).join(tr('listSep')) : '–';
const statusText = (s: DesignSummary) => !s.devices ? '–' : !s.problems.length ? tr('designsOk')
  : tr('designsBlocked', {reasons: s.problems.map(k => k === 'overload' ? tr('designsOverload') : tr(REASON_TEXT[k])).join(tr('listSep'))});
const spofText = (s: DesignSummary) => s.spof === null ? '–' : s.spof ? tr('designsSpof', {n: s.spof}) : tr('designsN1');

interface Props {left: Layout; right: Layout; leftName: string; rightName: string; energy: EnergyInputs}

export function DesignTable({left, right, leftName, rightName, energy}: Props){
  const pin = panelSummary(left, energy);
  const cur = panelSummary(right, energy);
  return (
    <table className="designs">
      <thead><tr><th></th><th scope="col">{leftName}</th><th scope="col">{rightName}</th><th>{tr('designsChange')}</th></tr></thead>
      <tbody>
        <tr><td>{tr('designsRacks')}</td><td>{racksText(pin)}</td><td>{racksText(cur)}</td><td></td></tr>
        {!sameFabric(left.fabric, right.fabric) && <tr data-metric="fabric">
          <td>{tr('hFabric')}</td><td>{networkText(left.fabric)}</td><td>{networkText(right.fabric)}</td><td></td>
        </tr>}
        {METRICS.map(({key}) => {
          const {d, verdict} = delta(pin, cur, key);
          return <tr key={key} data-metric={key}><td>{tr(METRIC_LABEL[key])}</td><td>{metricText(key, pin[key])}</td><td>{metricText(key, cur[key])}</td>
            <td className={'delta ' + verdict} data-verdict={verdict}>{deltaText(key, d)}</td></tr>;
        })}
        <tr data-metric="status"><td>{tr('designsStatus')}</td><td>{statusText(pin)}</td><td>{statusText(cur)}</td><td></td></tr>
        <tr data-metric="spof"><td>{tr('designsRedundancy')}</td><td>{spofText(pin)}</td><td>{spofText(cur)}</td><td></td></tr>
      </tbody>
    </table>
  );
}
