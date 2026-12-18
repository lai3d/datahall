// A panel render gets fresh snapshots even when only a selection or text field
// changed. Keep a few recent results for the live hall, pin and library pair.
// Keys include device order, cell coordinates, manual feeds, phases and utility.
// Only immutable catalog data and plain items enter these calculations.
import {CAT} from './catalog.ts';
import {summarize} from './designs.ts';
import type {DesignSummary} from './designs.ts';
import type {EnergyInputs} from './energy.ts';
import {singlePointsOfFailure} from './redundancy.ts';
import type {FailureCheck} from './redundancy.ts';
import type {Layout} from './types.ts';

function recent<T>(){
  const entries = new Map<string, T>();
  return (inputs: unknown[], calculate: () => T): T => {
    const key = JSON.stringify(inputs);
    // Refresh a hit so repeated edits to one side do not evict the other.
    const result = entries.has(key) ? entries.get(key)! : calculate();
    entries.delete(key);
    if (entries.size >= 6) entries.delete(entries.keys().next().value!);
    entries.set(key, result);
    return result;
  };
}

const failures = recent<ReturnType<FailureCheck>>();
const summaries = recent<DesignSummary>();

// Drill passes the planned phase, scenarios pass active devices, and design
// comparisons pass every phase. Equal inputs can share a single failure sweep.
export const panelFailures: FailureCheck = (items, catalog, utility) => {
  if (catalog !== CAT) return singlePointsOfFailure(items, catalog, utility);
  return failures([utility, items], () => singlePointsOfFailure(items, CAT, utility));
};

export function panelSummary(layout: Layout, energy: EnergyInputs): DesignSummary{
  return summaries([layout.u, layout.list, energy.price, energy.load],
    () => summarize(layout, CAT, energy, panelFailures));
}
