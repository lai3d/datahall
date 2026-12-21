// Two independent, one-way capacity exercises. Rates and link counts are
// hypothetical inputs, separate from catalog equipment and back-end ports.
import type {Catalog, Item} from './types.ts';

export type Service = 'front' | 'storage';
export interface ServiceInputs {
  demand: number;          // Gb/s requested by each compute rack
  accessLinks: number;     // on each compute rack
  accessRate: number;      // Gb/s per link
  serviceLinks: number;    // per gateway or storage rack
  serviceRate: number;     // Gb/s per link
}

// Workloads chosen for the eight-rack teaching example. A pair of 100G gateway
// links or a pair of 400G storage links is exactly enough before a failure.
export const SERVICE_EXAMPLES: Record<Service, ServiceInputs> = {
  front: {demand: 25, accessLinks: 2, accessRate: 25, serviceLinks: 2, serviceRate: 100},
  storage: {demand: 100, accessLinks: 1, accessRate: 100, serviceLinks: 2, serviceRate: 400},
};

export function serviceRacks(items: Item[], cat: Catalog){
  return {
    compute: items.filter(i => cat[i.type].gpus).length,
    storage: items.filter(i => i.type === 'stor').length,
  };
}

export function serviceNetwork(racks: ReturnType<typeof serviceRacks>, service: Service, inputs: ServiceInputs){
  const {compute} = racks, peers = service === 'front' ? 1 : racks.storage;
  const {demand, accessLinks, accessRate, serviceLinks, serviceRate} = inputs;
  const requested = compute * demand;
  const access = accessLinks * accessRate;
  const capacity = peers * serviceLinks * serviceRate;
  if (![compute, peers, demand, accessLinks, accessRate, serviceLinks, serviceRate,
    requested + 1, access, capacity].every(n => Number.isSafeInteger(n) && n >= 0)
    || !compute || !demand || !accessRate || !serviceRate) return null;

  // Each rack has its own access links. Idle capacity on other racks cannot
  // replace a lost link. The service side pools its links across all peers.
  function reading(lostAccess: boolean, lostService: boolean){
    const intact = Math.min(access, demand);
    const accessBudget = lostAccess ? (compute - 1) * intact + Math.min(access - accessRate, demand) : compute * intact;
    const serviceBudget = capacity - (lostService ? serviceRate : 0);
    const carried = Math.min(accessBudget, serviceBudget);
    return {accessBudget, serviceBudget, carried, gap: requested - carried};
  }
  const normal = reading(false, false);
  const loseAccess = accessLinks ? reading(true, false) : null;
  const loseService = capacity ? reading(false, true) : null;
  // One extra pooled link survives any one service-side loss. Equal provisioning
  // means rounding the aggregate count up to whole links on each storage rack.
  const minAccess = Math.ceil(demand / accessRate) + 1;
  const minService = peers ? Math.ceil((Math.ceil(requested / serviceRate) + 1) / peers) : null;
  if (!Number.isSafeInteger(minAccess * accessRate)
    || (minService !== null && !Number.isSafeInteger(minService * peers * serviceRate))) return null;
  const resilient = loseAccess?.gap === 0 && loseService?.gap === 0;
  return {requested, access, capacity, normal, loseAccess, loseService, minAccess, minService, resilient};
}
