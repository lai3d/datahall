// layout.json: the hall layout exchange format for the Unity version, defined in spec/layout.schema.json. Pure function, no DOM dependency.
// The same content is also generated from .usda by tools/usd_to_unity.py; both must match (tools/test_usd_to_unity.py compares them).
// The structure is deliberately flat with no dictionaries, so Unity's JsonUtility can deserialize it directly.
import {equipmentName, supplyLinks} from './grid.ts';
import {exportFabric, type ExportFabric} from './fabric-export.ts';
import type {ExportMeta} from './usd-export.ts';
import type {Catalog, CatalogItem, Grid, Item} from './types.ts';
import {CATALOG_VERSION} from './catalog.ts';
import {MODEL_VERSION} from './sim.ts';

// Structure of spec/layout.schema.json
export interface LayoutCatalogEntry {
  id: string; name: string; category: string; powerKw: number; gpuCount: number; liquidFraction: number;
  liquidCoolingKw: number; airCoolingKw: number; overheadKw: number; distributionKw: number; fabricPorts: number;
  capexMusd: number; roadmap: boolean; heightM: number;
}
export interface LayoutEquipment {name: string; type: string; column: number; row: number; widthCells?: 2; phase: number; powerFeed: string; coolantSource: string}
export interface LayoutJson {
  format: string; version: number; generator: string; generated: string; catalogVersion: string; modelVersion: string;
  grid: {columns: number; rows: number; cellWidthM: number; cellDepthM: number};
  fabric?: ExportFabric;
  utilityMw: number; catalog: LayoutCatalogEntry[]; equipment: LayoutEquipment[];
}

export const LAYOUT_FORMAT = 'dchall.layout';
export const LAYOUT_VERSION = 1;

export function catalogEntry(id: string, t: CatalogItem): LayoutCatalogEntry{
  return {
    id, name: t.name, category: t.group,
    powerKw: t.kw || 0, gpuCount: t.gpus || 0, liquidFraction: t.liq || 0,
    liquidCoolingKw: t.liqCool || 0, airCoolingKw: t.airCool || 0, overheadKw: t.ovh || 0,
    distributionKw: t.dist || 0, fabricPorts: t.ports || 0, capexMusd: t.cap || 0,
    roadmap: !!t.future, heightM: t.h,
  };
}

// list: [{type, x, z}]; meta.date: generation date YYYY-MM-DD
export function buildLayout(list: Item[], CAT: Catalog, utility: number, g: Grid, meta: ExportMeta): LayoutJson{
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta?.date || '')) throw new Error('buildLayout: meta.date must be YYYY-MM-DD');
  const placed = list.filter(i => CAT[i.type]);
  const links = supplyLinks(placed, CAT);
  const used = [...new Set(placed.map(i => i.type))];
  return {
    format: LAYOUT_FORMAT,
    version: LAYOUT_VERSION,
    generator: 'GPU Data Hall Builder web',
    generated: meta.date,
    catalogVersion: CATALOG_VERSION,
    modelVersion: MODEL_VERSION,
    grid: {columns: g.GW, rows: g.GD, cellWidthM: g.CX, cellDepthM: g.CZ},
    utilityMw: utility,
    fabric: exportFabric(placed, CAT, meta.fabric),
    catalog: used.map(id => catalogEntry(id, CAT[id])),
    equipment: placed.map(it => {
      const {coolantSource, powerFeed} = links.get(it)!;
      return {
        name: equipmentName(it), type: it.type, column: it.x, row: it.z, phase: it.phase || 1,
        ...(it.widthCells ? {widthCells: it.widthCells} : {}),
        powerFeed: powerFeed ? equipmentName(powerFeed) : '',
        coolantSource: coolantSource ? equipmentName(coolantSource) : '',
      };
    }),
  };
}

export const layoutToText = (layout: LayoutJson): string => JSON.stringify(layout, null, 2) + '\n';
