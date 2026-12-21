// Local, optional what-if inputs. The reference catalog, layout and saved preferences stay read-only.
import type {Catalog, CatalogItem, Item, RangeField} from './types.ts';
import {compute} from './sim.ts';
import {capacityReasons} from './redundancy.ts';
import {supplyLoads} from './supply.ts';
import {annualEnergy, type EnergyInputs} from './energy.ts';
import {ownership, type OwnershipInputs} from './ownership.ts';

export type TrialDraft = Partial<Record<string, Partial<Record<RangeField, string>>>>;
const FIELDS: RangeField[] = ['kw', 'gpus', 'liq', 'ports', 'liqCool', 'airCool', 'dist', 'ovh', 'cap'];
export const trialFields = (device: CatalogItem) => FIELDS.filter(key => typeof device[key] === 'number');
export const displayValue = (device: CatalogItem, key: RangeField) =>
  key === 'liq' ? Number((device.liq! * 100).toFixed(6)) : device[key]!;

export const trialRule = (field: RangeField) => {
  if (field === 'liq') return 'trialPercent';
  if (field === 'ports' || field === 'gpus') return 'trialCount';
  if (field === 'cap' || field === 'ovh') return 'trialNonnegative';
  return 'trialPositive';
};

// Units as entered, including percentage points for liquid and millions of USD for price.
// Keep precision to one dollar for prices and reject partial, non-decimal or unbounded input.
function readValue(field: RangeField, raw: string): number | null{
  if (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(raw.trim())) return null;
  const n = Number(raw);
  if (n > 1_000_000) return null;
  switch (trialRule(field)){
    case 'trialPercent': return n <= 100 ? n : null;
    case 'trialCount': return Number.isInteger(n) && n > 0 ? n : null;
    case 'trialNonnegative': return n;
    case 'trialPositive': return n > 0 ? n : null;
  }
}

export interface TrialEdit {
  device: CatalogItem; field: RangeField; base: number; value: number | null; count: number;
}

export function trialCatalog(items: Item[], catalog: Catalog, draft: TrialDraft){
  const counts = new Map<string, number>();
  for (const {type} of items) counts.set(type, (counts.get(type) ?? 0) + 1);
  const edits: TrialEdit[] = [];
  const trial = {...catalog};
  // Only fields already specified for the device are editable. Keep edits for other
  // phases visible, but never let those edits affect this phase or invalidate its results.
  for (const device of Object.values(catalog)){
    const {id} = device, count = counts.get(id) ?? 0;
    for (const field of trialFields(device)){
      const raw = draft[id]?.[field];
      if (raw === undefined) continue;
      const base = displayValue(device, field), value = readValue(field, raw);
      if (value === base) continue;
      edits.push({device, field, base, value, count});
      if (count && value !== null){
        trial[id] = {...trial[id], [field]: field === 'liq' ? value / 100 : value};
      }
    }
  }
  const invalid = edits.some(e => e.count && e.value === null);
  return {counts, edits, trial: invalid ? null : trial};
}

export function trialReading(items: Item[], catalog: Catalog, utility: number, energy: EnergyInputs, costs: OwnershipInputs){
  const totals = compute(items, catalog, utility);
  const loads = supplyLoads(items, catalog);
  const reasons = capacityReasons(totals, loads, utility);
  const annual = annualEnergy(totals, energy);
  return {totals, reasons, loads, annual, total: ownership(totals, energy, costs).total};
}
