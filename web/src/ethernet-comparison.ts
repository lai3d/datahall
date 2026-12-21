// Count equipment for each GPU type separately at the same Ethernet endpoint speed.
// No alternative here reserves a slot on, or changes, the installed back-end fabric.
import {ETHERNET_SWITCHES, ETHERNET_ENDPOINTS, type SwitchCard} from './ethernet-specs.ts';
import {planFabric, type FabricOptions} from './fabric.ts';
import type {Catalog, CatalogItem, Item} from './types.ts';

function endpoints(device: CatalogItem){
  if (device.spectrumx){
    const {nics, nicGbps, planes = 1, rails} = device.spectrumx;
    return {nics, nicGbps, planes, rails: rails / planes, sources: device.sources.filter(s => s.supports.includes('spectrumx') && s.url)};
  }
  const card = ETHERNET_ENDPOINTS.find(c => c.id === device.id);
  const part = device.parts?.find(p => (p.kind === 'compute' || p.kind === 'system') && p.gpus);
  if (!card || !part?.gpus || part.gpus * part.n !== device.gpus) return null;
  const rails = card.linksPerGpu * part.gpus;
  return {nics: part.n * rails, nicGbps: card.nicGbps, planes: 1, rails, sources: [card]};
}

export function sizeEthernetSwitch(card: SwitchCard, gbps: number, planes: number, perPlane: number, rails: number, ratio: number){
  const radix = gbps === 400 ? card.ports400 : gbps === 800 ? card.ports800 : undefined;
  if (!radix) return null;
  // Leave a port free if filling it would exceed the requested oversubscription.
  const maxDown = Math.floor(radix / (ratio + 1)) * ratio;
  const plan = planFabric({endpoints: perPlane, radix, rails, oversubscription: ratio, maxDown});
  const {tiers, leaves, upPerLeaf, uplinks} = plan;
  const half = radix / 2;
  const groups = Math.ceil(leaves / half);
  // A three-tier folded Clos uses up to k pods of k/2 leaves. Within each pod,
  // every leaf has one link to each aggregation switch. Each of those uses k/2
  // core ports. The last, partially filled pod still needs its own aggregation tier.
  if (tiers === 3 && groups > radix) return {card, radix, totals: null};
  const spines = tiers === 3 ? groups * upPerLeaf : plan.spines;
  const cores = tiers === 3 ? half * upPerLeaf : 0;
  const coreLinks = tiers === 3 ? spines * half : 0;
  const switches = (leaves + spines + cores) * planes;
  const ports = (perPlane + 2 * (uplinks + coreLinks)) * planes;
  return {card, radix, totals: {
    tiers, leaves: leaves * planes, spines: spines * planes, cores: cores * planes, switches,
    endpoints: perPlane * planes, uplinks: uplinks * planes, coreLinks: coreLinks * planes,
    ports, spare: switches * radix - ports, rackUnits: switches * card.rackUnits,
  }};
}

export function ethernetComparison(items: Pick<Item, 'type'>[], catalog: Catalog, options: Pick<FabricOptions, 'railOptimized' | 'oversubscription'>){
  const skipped: CatalogItem[] = [];
  const counts = new Map<string, number>();
  for (const {type} of items) counts.set(type, (counts.get(type) ?? 0) + 1);
  const groups = Object.values(catalog).flatMap(device => {
    const racks = counts.get(device.id);
    if (!racks || !device.gpus) return [];
    const nic = endpoints(device);
    if (!nic || ![400, 800].includes(nic.nicGbps)){
      skipped.push(device);
      return [];
    }
    const {nics, nicGbps, planes, sources} = nic;
    const rails = options.railOptimized ? nic.rails : 1;
    const perPlane = nics * racks / planes;
    const choices = ETHERNET_SWITCHES.map(card =>
      sizeEthernetSwitch(card, nicGbps, planes, perPlane, rails, options.oversubscription)
    ).filter(c => c !== null);
    return [{device, racks, nics, nicGbps, planes, rails, perPlane, sources, choices}];
  });
  return {groups, skipped};
}
