// Two water loops coupled through counterflow CDUs. Flows are available
// maxima for the whole hall, so the two sides can throttle independently.
// Temperatures are °C, flow is L/s and heat rates are kW.
import {equipmentName} from './grid.ts';
import {over} from './sim.ts';
import type {Loads} from './supply.ts';

export const SIDES = ['facility', 'equipment'] as const;
export type Side = typeof SIDES[number];
export interface Loop {supply: number; returnLimit: number; flow: number}
export type CoolingInputs = Record<Side, Loop>;
export const DEFAULT_LOOPS: CoolingInputs = {
  facility: {supply: 20, returnLimit: 30, flow: 30},
  equipment: {supply: 26, returnLimit: 36, flow: 25},
};
export const WATER_HEAT = 4.18; // kJ/(L·K), assuming 1 kg/L
export const APPROACH = 4; // exercise assumption at each end, not a CDU performance curve

function valid({supply, returnLimit, flow}: Loop){
  return [supply, returnLimit, flow].every(Number.isFinite) && supply >= 0 && supply < returnLimit &&
    returnLimit <= 100 && flow >= 0 && Number.isFinite(flow * WATER_HEAT * (returnLimit - supply));
}

function loop(heat: number, input: Loop, maxReturn = input.returnLimit){
  const delta = maxReturn - input.supply;
  const capacity = input.flow * WATER_HEAT * delta;
  return {
    ...input, maxReturn, delta, capacity,
    requiredFlow: heat / (WATER_HEAT * delta),
    short: over(heat, capacity),
  };
}

export function coolingLoops(heat: number, loads: Pick<Loads, 'supplies'>, inputs: CoolingInputs){
  const {facility, equipment} = inputs;
  if (!valid(facility) || !valid(equipment)) return null;

  // The cold end must allow the requested equipment supply temperature.
  // At the warm end the equipment return limits how warm facility water can get.
  const gap = equipment.supply - facility.supply;
  const warmLimit = equipment.returnLimit - APPROACH;
  const approachShort = over(APPROACH, gap) || warmLimit <= facility.supply;
  const primary = loop(heat, facility, approachShort ? facility.returnLimit : Math.min(facility.returnLimit, warmLimit));
  const secondary = loop(heat, equipment);
  if (![primary, secondary].every(l => Number.isFinite(l.requiredFlow * 100))) return null;

  // A spare CDU cannot absorb another unit's excess without changing the
  // assignments. The active supply map already includes failures and phases.
  const cdus = [...loads.supplies].filter(([, s]) => s.kind === 'cdu')
    .map(([item, s]) => ({name: equipmentName(item), load: s.loadKw, capacity: s.capacityKw, short: s.overloaded}))
    .sort((a, b) => a.name.localeCompare(b.name));
  const assigned = cdus.reduce((sum, c) => sum + Math.min(c.load, c.capacity), 0);
  const available = Math.min(heat, primary.capacity, secondary.capacity, approachShort ? 0 : assigned);
  const shortfall = over(heat, available) ? heat - available : 0;
  return {
    heat, removed: heat - shortfall, shortfall, gap, approachShort, cdus,
    cduCapacity: cdus.reduce((sum, c) => sum + c.capacity, 0),
    cduShort: over(heat, assigned),
    facility: primary, equipment: secondary,
  };
}

export type CoolingResult = NonNullable<ReturnType<typeof coolingLoops>>;
