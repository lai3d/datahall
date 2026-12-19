// Shared snapshot of the full installation. Drill faults, the phase viewer
// and the 3D focus filter never alter the exchange formats.
import {CABLES} from './catalog.ts';
import {DEFAULT_FABRIC, hallFabric, networkOf, type FabricOptions} from './fabric.ts';
import {equipmentName} from './grid.ts';
import type {Catalog, Item} from './types.ts';

export function exportFabric(items: Item[], cat: Catalog, options: FabricOptions = DEFAULT_FABRIC){
  const plan = hallFabric(items, cat, CABLES, options);
  if (!plan.planes.length) return undefined;
  return {
    network: networkOf(options),
    oversubscription: options.oversubscription,
    railOptimized: options.railOptimized,
    cables: Object.entries(plan.byClass).map(([id, count]) => ({id, count})),
    beyond: plan.beyond,
    unplaced: plan.unplaced,
    planes: plan.planes.map(({type, number, switches, access, trunks}) => ({
      type, number,
      switches: switches.map(({role, number, rack, slot}) => ({
        role, number, rack: rack ? equipmentName(rack) : '', slot: rack ? slot : 0,
      })),
      access: access.map(({rack, leaf, count}) => ({rack: equipmentName(rack), leaf, count})),
      trunks,
    })),
  };
}

export type ExportFabric = NonNullable<ReturnType<typeof exportFabric>>;
