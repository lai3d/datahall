// Deployment planning uses all equipment installed by each phase, including
// racks temporarily offline in a drill. The independent port check stays in growth.ts.
import {networkOf, placeFabric, rackFabric, type FabricOptions, type FabricSwitch} from './fabric.ts';
import {phaseOf, phasesIn} from './growth.ts';
import {catName, tr} from './i18n.ts';
import type {Catalog, Item} from './types.ts';

interface MissingRange {role: FabricSwitch['role']; first: number; last: number}
export interface FabricPhase {
  phase: number;
  needed: number;
  placed: number;
  missing: number;
  ethernet?: {gbps: number; placed: number; needed: number}[];
  gaps: {type: string; plane: number; ranges: MissingRange[]}[];
}

export function fabricGrowth(items: Item[], cat: Catalog, options: FabricOptions): FabricPhase[]{
  const network = networkOf(options);
  if (!items.some(i => rackFabric(cat[i.type], network))) return [];
  const plan = phasesIn(items).map(phase => {
    const f = placeFabric(items.filter(i => phaseOf(i) <= phase), cat, options);
    const gaps: FabricPhase['gaps'] = [];
    let missing = 0;
    for (const {type, number, switches} of f.planes){
      // Switch numbers restart for each role and plane. Collapse consecutive
      // missing slots so a large hall still fits in the phase list.
      const ranges: MissingRange[] = [];
      for (const s of switches){
        if (s.rack) continue;
        missing++;
        const prev = ranges.at(-1);
        if (prev?.role === s.role && prev.last + 1 === s.number) prev.last = s.number;
        else ranges.push({role: s.role, first: s.number, last: s.number});
      }
      if (ranges.length) gaps.push({type, plane: number, ranges});
    }
    const ethernet = network === 'spectrumx' && f.pools.filter(p => p.needed || p.placed).map(({gbps, placed, needed}) => ({gbps, placed, needed}));
    return {phase, needed: f.ibRacksNeeded, placed: f.ibRacks, missing, gaps,
      ...(ethernet && ethernet.length ? {ethernet} : {})};
  });
  return plan.some(p => p.needed) ? plan : [];
}

const roles = {leaf: 'ibLeaf', spine: 'ibSpine', core: 'ibCore'} as const;

// Format after planning so language changes can reuse the same placement.
export function fabricPhaseText(p: FabricPhase, cat: Catalog){
  return {
    phase: tr('phaseN', {n: p.phase}),
    racks: p.ethernet?.map(s => s.gbps + 'G · ' + tr('rowFabricIbRacksValue', {need: s.needed, placed: s.placed})).join(' / ')
      ?? tr('rowFabricIbRacksValue', {need: p.needed, placed: p.placed}),
    status: !p.needed ? tr('growthNoFabric') : p.missing ? tr('growthSlotsShort', {n: p.missing}) : tr('growthSlotsFit'),
    gaps: p.gaps.map(({type, plane, ranges}) => {
      const names = ranges.map(({role, first, last}) => tr(roles[role]) + ' ' + (first === last ? first : first + '–' + last));
      return [catName(cat[type]), tr('ibPlane') + ' ' + plane, names.join(tr('listSep'))].join(' · ');
    }),
  };
}
