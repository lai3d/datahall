import {useState} from 'react';
import type {ReactNode} from 'react';
import {MAX_CELLS, planBudget} from './budget.ts';
import type {Budget, BudgetPlan} from './budget.ts';
import {SensitivityPanel} from './sensitivity-panel.tsx';
import {CAT} from './catalog.ts';
import {sameLayout} from './edit.ts';
import {fmtMoney} from './energy.ts';
import {catName, tr} from './i18n.ts';
import {ownership} from './ownership.ts';
import {UTILITY_OPTIONS} from './sim.ts';
import {snapshot, state} from './state.ts';
import type {Layout} from './types.ts';

function shortfall({usd, kw, cells, layout}: BudgetPlan['short']){
  return [
    usd && tr('budgetNeedMoney', {m: '$' + (usd / 1e6) + 'M'}),
    kw && tr('budgetNeedPower', {kw}),
    cells && tr('budgetNeedCells', {n: cells}),
    layout && tr('budgetNoLayout'),
  ].filter(Boolean).join(tr('listSep'));
}

type OpenLayout = (layout: Layout) => void;

function Results({plans, onOpen}: {plans: BudgetPlan[]; onOpen: OpenLayout}){
  const current = snapshot();
  const {price, load} = state.energy;
  const {maint} = state.ownership;
  const costs = plans.map(({hall}) => hall && ownership(hall.totals, state.energy, {years: 3, maint}));
  function row(key: string, label: string, value: (p: BudgetPlan, i: number) => ReactNode){
    return <tr data-metric={key}><th scope="row">{label}</th>
      {plans.map((p, i) => <td key={p.type}>{value(p, i)}</td>)}</tr>;
  }
  return (
    <div id="budgetResults">
      <table aria-labelledby="budgetTitle">
        <thead><tr><th></th>{plans.map(p => <th key={p.type} scope="col">{catName(CAT[p.type])}</th>)}</tr></thead>
        <tbody>
          {row('gpus', tr('rowGpu'), ({hall}) => (hall?.totals.gpus ?? 0).toLocaleString())}
          {row('racks', tr('designsRacks'), ({hall}) => hall?.racks ?? 0)}
          {row('cells', tr('budgetUsed'), ({hall}) => hall?.layout.list.length ?? 0)}
          {row('power', tr('repFacility'), ({hall}) => hall ? Math.ceil(hall.totals.facility) + ' kW' : '–')}
          {row('hardware', tr('rowOwnHardware'), (_, i) => costs[i] ? fmtMoney(costs[i].hardware) : '–')}
          {row('total', tr('rowOwnTotal', {n: 3}), (_, i) => costs[i] ? fmtMoney(costs[i].total) : '–')}
          {row('short', tr('budgetNext'), p => shortfall(p.short))}
          {row('use', tr('budgetEditor'), ({type, hall}) => {
            if (!hall) return tr('budgetNone');
            const active = sameLayout(current, hall.layout);
            return <button data-apply={type} disabled={active} onClick={() => onOpen(hall.layout)}
              aria-label={tr(active ? 'budgetCurrent' : 'budgetApply') + ' ' + catName(CAT[type])}>
              {tr(active ? 'budgetCurrent' : 'budgetApply')}
            </button>;
          })}
        </tbody>
      </table>
      <p className="sub">{tr('budgetAssumptions', {rate: price, load: +(100 * load).toFixed(2), pct: +(100 * maint).toFixed(2)})}</p>
    </div>
  );
}

export function BudgetPanel({onOpen}: {onOpen: OpenLayout}){
  const [amount, setAmount] = useState('50');
  const [cells, setCells] = useState(String(MAX_CELLS));
  const [utility, setUtility] = useState(UTILITY_OPTIONS.includes(state.utility) ? state.utility : UTILITY_OPTIONS[0]);
  const [comparison, setComparison] = useState<{budget: Budget; plans: BudgetPlan[]} | null>(null);
  return (
    <section id="budget" aria-labelledby="budgetTitle">
      <h2 id="budgetTitle">{tr('budgetTitle')}</h2>
      <p className="sub">{tr('budgetIntro')}</p>
      <form className="goal" onChange={() => setComparison(null)} onSubmit={ev => {
        ev.preventDefault();
        const budget = {usd: Math.round(Number(amount) * 1e6), utility, cells: Number(cells)};
        const plans = planBudget(budget);
        setComparison(plans && {budget, plans});
      }}>
        <label className="wide">{tr('budgetAmount')}
          <input id="budgetAmount" type="number" inputMode="decimal" required min={0} step={0.000001}
            max={Math.floor(Number.MAX_SAFE_INTEGER / 1e6)} value={amount} onChange={ev => setAmount(ev.target.value)} />
        </label>
        <label>{tr('goalUtility')}
          <select id="budgetUtility" value={utility} onChange={ev => setUtility(Number(ev.target.value))}>
            {UTILITY_OPTIONS.map(u => <option key={u} value={u}>{u} MW</option>)}
          </select>
        </label>
        <label>{tr('budgetCells', {max: MAX_CELLS})}
          <input id="budgetCells" type="number" inputMode="numeric" required min={1} max={MAX_CELLS} step={1}
            value={cells} onChange={ev => setCells(ev.target.value)} />
        </label>
        <button id="budgetCompare" type="submit">{tr('budgetCompare')}</button>
      </form>
      <div aria-live="polite">{comparison && <Results plans={comparison.plans} onOpen={onOpen} />}</div>
      <SensitivityPanel budget={comparison?.budget} />
    </section>
  );
}
