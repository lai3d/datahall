import {useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {budgetSensitivity, RANGE_RACKS} from './budget.ts';
import type {Budget, BudgetPlan, Variation} from './budget.ts';
import {CAT} from './catalog.ts';
import {fmtMoney} from './energy.ts';
import {catName, catNote, tr} from './i18n.ts';
import {ownership} from './ownership.ts';
import {SourceList} from './source-list.tsx';
import {state} from './state.ts';

const CASE_LABEL = {low: 'sensitivityLow', base: 'sensitivityBase', high: 'sensitivityHigh'} as const;

function limits(short: BudgetPlan['short']){
  return [
    short.usd && tr('sensitivityBudget'),
    short.kw && tr('goalUtility'),
    short.cells && tr('sensitivitySpace'),
    short.layout && tr('budgetNoLayout'),
  ].filter(Boolean).join(tr('listSep'));
}

export function SensitivityPanel({budget}: {budget?: Budget}){
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('vr200');
  const [choice, setChoice] = useState<Variation>('both');
  const rack = CAT[type];
  const power = rack.ranges?.kw, price = rack.ranges?.cap;
  const vary = power && price ? choice : power ? 'kw' : 'cap';
  // Changes to operating costs only reprice these halls. Rebuild them when a
  // sizing input changes, and only after the user expands the comparison.
  const cases = useMemo(() => open && budget ? budgetSensitivity(budget, type, vary) : null, [open, budget, type, vary]);
  const base = cases?.find(c => c.key === 'base')?.totals?.gpus ?? 0;
  function row(key: string, label: string, value: (c: NonNullable<typeof cases>[number]) => ReactNode){
    return <tr data-metric={key}><th scope="row">{label}</th>
      {cases?.map(c => <td key={c.key}>{value(c)}</td>)}</tr>;
  }
  if (!budget) return null;
  return (
    <details id="sensitivity" open={open} onToggle={ev => setOpen(ev.currentTarget.open)}>
      <summary id="sensitivityTitle">{tr('sensitivityTitle')}</summary>
      <p className="sub">{tr('sensitivityIntro')}</p>
      <div className="goal">
        <label className="wide">{tr('goalType')}
          <select id="sensitivityRack" value={type} onChange={ev => setType(ev.target.value)}>
            {RANGE_RACKS.map(t => <option key={t.id} value={t.id}>{catName(t)}</option>)}
          </select>
        </label>
        <label className="wide">{tr('sensitivityVary')}
          <select id="sensitivityVary" value={vary} disabled={!power || !price}
            onChange={ev => setChoice(ev.target.value as Variation)}>
            {power && price && <option value="both">{tr('sensitivityBoth')}</option>}
            {power && <option value="kw">{tr('sensitivityPower')}</option>}
            {price && <option value="cap">{tr('sensitivityPrice')}</option>}
          </select>
        </label>
      </div>
      {(!power || !price) && <p className="sub">{tr('sensitivityFixed')}</p>}
      <div aria-live="polite">
        {cases && <table aria-labelledby="sensitivityTitle">
          <thead><tr><th></th>{cases.map(c => <th scope="col" key={c.key}>{tr(CASE_LABEL[c.key])}</th>)}</tr></thead>
          <tbody>
            {row('kw', tr('sensitivityKw'), c => c.kw)}
            {row('cap', tr('sensitivityCap'), c => '$' + c.cap + 'M')}
            {row('racks', tr('designsRacks'), c => c.racks)}
            {row('gpus', tr('rowGpu'), c => (c.totals?.gpus ?? 0).toLocaleString())}
            {row('change', tr('sensitivityChange'), c => {
              const d = (c.totals?.gpus ?? 0) - base;
              return c.key === 'base' ? '–' : (d > 0 ? '+' : '') + d.toLocaleString();
            })}
            {row('hardware', tr('rowOwnHardware'), c => c.totals ? fmtMoney(c.totals.capex * 1e6) : '–')}
            {row('total', tr('rowOwnTotal', {n: 3}), c => c.totals
              ? fmtMoney(ownership(c.totals, state.energy, {years: 3, maint: state.ownership.maint}).total) : '–')}
            {row('limits', tr('sensitivityLimits'), c => limits(c.short))}
          </tbody>
        </table>}
      </div>
      <p className="sub">{catNote(rack)}</p>
      <SourceList t={rack} compact />
    </details>
  );
}
