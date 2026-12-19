// Back-end (scale-out) fabric topology for the GPU racks in the hall, pure functions, no DOM dependency.
// Informational: it does not take part in compute() or the power-on check, which counts one switch port per GPU.
// Fat-tree arithmetic for radix-k switches (k ports at the endpoint speed): one switch carries up to k endpoints;
// two tiers carry k²/2 non-blocking (every leaf gives half its ports to endpoints and half to spines);
// three tiers carry k³/4. An oversubscription ratio r gives each leaf k·r/(r+1) endpoint ports and k/(r+1) uplinks.
// Rail-optimized fabrics give every rail (the same NIC position in every server) its own leaves, so traffic between
// GPUs of the same local rank stays on one leaf; that can cost extra leaves when a rail does not fill its last one.
import type {CableClass, Catalog, CatalogItem, Item, Network, Pos, RackFabric} from './types.ts';
import {tr, catName} from './i18n.ts';

export interface FabricPlanInput {
  endpoints: number;       // back-end NIC ports to connect
  balanceUplinks?: boolean; // round up to equal bundles across the published spine count
  minSpines?: number;      // per-plane minimum for a matching reference design
  radix: number;           // switch ports at the endpoint speed (a split 800G port counts as two 400G ports)
  oversubscription: number;   // 1 = non-blocking; 2 = twice as much endpoint bandwidth as uplink bandwidth
  rails: number;           // 1 = plain leaf/spine; n = rail-optimized with n rails
  maxDown?: number;        // most endpoints a leaf takes in a reference design that leaves ports free
}

export interface FabricPlan {
  tiers: 0 | 1 | 2 | 3;     // 0 = nothing to connect
  leaves: number;
  spines: number;          // second tier
  cores: number;           // third tier
  downPerLeaf: number;     // endpoints per leaf (the busiest one)
  upPerLeaf: number;       // uplinks per leaf
  switches: number;
  endpointLinks: number;   // NIC-to-leaf cables
  uplinks: number;         // leaf-to-spine cables
  coreLinks: number;       // spine-to-core cables
  maxTwoTier: number;      // most endpoints two tiers can carry at this radix and ratio
}

const EMPTY: FabricPlan = {tiers: 0, leaves: 0, spines: 0, cores: 0, downPerLeaf: 0, upPerLeaf: 0, switches: 0, endpointLinks: 0, uplinks: 0, coreLinks: 0, maxTwoTier: 0};

// Smallest divisor of `up` that is at least `min`; `min` when none is (the links then cannot spread evenly)
function evenSpines(min: number, up: number): number{
  for (let d = Math.max(1, min); d <= up; d++) if (up % d === 0) return d;
  return min;
}

export function planFabric({endpoints, radix, oversubscription, rails, minSpines = 0, maxDown = Infinity, balanceUplinks = false}: FabricPlanInput): FabricPlan{
  if (!(endpoints > 0) || !(radix >= 2)) return EMPTY;
  const r = Math.max(1, oversubscription), k = Math.floor(radix);
  const up = Math.max(1, Math.floor(k / (r + 1))), down = Math.max(1, Math.min(k - up, Math.floor(maxDown)));
  const maxTwoTier = down * k;   // k leaves (each spine has k ports), each with `down` endpoints
  const railCount = Math.max(1, Math.floor(rails));
  // One switch is enough when every endpoint fits and there is only one rail
  if (endpoints <= k && railCount === 1)
    return {...EMPTY, tiers: 1, leaves: 1, downPerLeaf: endpoints, switches: 1, endpointLinks: endpoints, maxTwoTier};
  // Leaves share their rail's endpoints evenly and take only the uplinks their endpoints need at the ratio
  const perRail = Math.ceil(endpoints / railCount), leavesPerRail = Math.ceil(perRail / down);
  const perLeaf = Math.ceil(perRail / leavesPerRail), required = Math.ceil(perLeaf / r);
  // Table 5 rounds 54 uplinks up to 55 or 56 for some Spectrum-6 spine counts.
  const bundle = balanceUplinks && minSpines ? minSpines : 1;
  const upLinks = Math.min(up, Math.ceil(required / bundle) * bundle);
  const leaves = railCount * leavesPerRail;
  const uplinks = leaves * upLinks;
  if (leaves <= k){
    // A reference design can reserve more spines than the port minimum. Keep enough
    // ports and distribute each leaf's uplinks evenly across the spines when possible.
    const spines = evenSpines(Math.max(minSpines, Math.ceil(uplinks / k)), upLinks);
    return {tiers: 2, leaves, spines, cores: 0, downPerLeaf: perLeaf, upPerLeaf: upLinks, switches: leaves + spines,
      endpointLinks: endpoints, uplinks, coreLinks: 0, maxTwoTier};
  }
  // Three tiers: spines (aggregation) match the leaves' uplinks with half their ports, the other half go to cores
  const spines = Math.ceil(uplinks / Math.floor(k / 2));
  const coreLinks = spines * Math.floor(k / 2);
  const cores = Math.ceil(coreLinks / k);
  return {tiers: 3, leaves, spines, cores, downPerLeaf: perLeaf, upPerLeaf: upLinks, switches: leaves + spines + cores,
    endpointLinks: endpoints, uplinks, coreLinks, maxTwoTier};
}

// ---------- cable runs ----------
// A run goes up out of the rack to the overhead tray, along the tray in row and column steps, and down into the other rack.
// Real routing follows the tray layout, so these are estimates of the order of magnitude, and the allowances are named constants
export interface RunGeometry {cellWidthM: number; cellDepthM: number; riseM: number; slackM: number}
export interface Reach {id: string; maxM: number}   // classes in increasing reach; a run takes the first whose reach covers it

export function runLength(a: {x: number; z: number}, b: {x: number; z: number}, g: RunGeometry): number{
  return Math.abs(a.x - b.x) * g.cellWidthM + Math.abs(a.z - b.z) * g.cellDepthM + 2 * g.riseM + g.slackM;
}

export function matchingCables(cables: CableClass[], gbps: number, ends: 'nic' | 'switch'): CableClass[]{
  return cables.filter(c => c.gbps === gbps && (c.ends === ends || c.ends === 'any'));
}

export function classify(lengthM: number, classes: Reach[]): string | null{
  return classes.find(c => lengthM <= c.maxM + 1e-9)?.id ?? null;
}

// Counts per class for a list of runs, each carrying n cables; runs longer than every class count as `beyond`
export function tally(runs: {lengthM: number; n: number}[], classes: Reach[]): {byClass: Record<string, number>; beyond: number; longestM: number}{
  const byClass: Record<string, number> = Object.fromEntries(classes.map(c => [c.id, 0]));
  let beyond = 0, longestM = 0;
  for (const {lengthM, n} of runs){
    if (!(n > 0)) continue;
    longestM = Math.max(longestM, lengthM);
    const id = classify(lengthM, classes);
    if (id) byClass[id] += n; else beyond += n;
  }
  return {byClass, beyond, longestM};
}

// ---------- the hall ----------
// Run allowances, estimates (the only non-sourced figures here): each end rises 1.2 m from a mid-rack port to the tray
// above a 2.2 m rack, 0.5 m of slack for dressing and service loops, and 1 m for a run between two switches in one rack
export const RUN: RunGeometry = {cellWidthM: 0.6, cellDepthM: 1.2, riseM: 1.2, slackM: 0.5};
export const IN_RACK_M = 1;
export const OVERSUBSCRIPTION = [1, 2, 3] as const;

// network: which switches build the fabric. Omitted means Quantum-X800 InfiniBand, so options saved before
// Spectrum-X existed keep their meaning
export interface FabricOptions {oversubscription: number; railOptimized: boolean; network?: Network}
export const DEFAULT_FABRIC: FabricOptions = {oversubscription: 1, railOptimized: true};
export const NETWORKS: readonly Network[] = ['x800', 'spectrumx'];
export const networkOf = (o: FabricOptions): Network => o.network ?? 'x800';

// The switch rack of a network, and what a GPU rack needs from it: the top-level fields describe the
// InfiniBand design, `spectrumx` the Ethernet one
export function rackFabric(t: CatalogItem, network: Network): RackFabric | null{
  if (network === 'spectrumx') return t.spectrumx ?? null;
  return t.fabric === 'x800' && t.nics && t.nicGbps
    ? {nics: t.nics, rails: t.rails ?? 1, planes: t.planes, nicGbps: t.nicGbps, referenceSpines: t.referenceSpines} : null;
}

// Drafts, shared designs and USD imports all use the same supported choices.
export function isFabricOptions(value: unknown): value is FabricOptions{
  if (!value || typeof value !== 'object') return false;
  const {oversubscription, railOptimized, network} = value as Partial<FabricOptions>;
  return OVERSUBSCRIPTION.some(r => r === oversubscription) && typeof railOptimized === 'boolean'
    && (network === undefined || NETWORKS.includes(network));
}

// Older snapshots omit the options and use the original 1:1 rail plan.
export function sameFabric(a = DEFAULT_FABRIC, b = DEFAULT_FABRIC): boolean{
  return a.oversubscription === b.oversubscription && a.railOptimized === b.railOptimized && networkOf(a) === networkOf(b);
}

// One GPU rack type's fabric. Each plane is an independent fabric of the same shape, so `plan` is per plane
export interface TypeFabric {type: string; racks: number; planes: number; rails: number; endpoints: number; plan: FabricPlan; switches: number}
export type NotModeled = 'quantum2' | 'ethernet' | 'unsourced' | 'speed' | 'noSpectrumx';

// Switch indices are local to a plane. A run groups parallel logical links,
// preserving multiplicity for both cable counts and single-link failures.
export interface FabricSwitch {
  role: 'leaf' | 'spine' | 'core';
  number: number;
  rack: Pos | null;
  slot: number;
}
export interface FabricPlane {
  type: string;
  number: number;
  switches: FabricSwitch[];
  access: {rack: Pos; leaf: number; count: number}[];
  trunks: {from: number; to: number; count: number}[];
}

export interface SwitchPool {
  type: string;
  gbps: number;
  radix: number;
  perRack: number;
  placed: number;
  needed: number;
  endpoints: number;
}

interface FabricSizing {
  modeled: TypeFabric[];
  skipped: {type: string; racks: number; reason: NotModeled}[];
  network: Network;
  pools: SwitchPool[];
  switchesNeeded: number;
  ibRacks: number;             // switch racks placed
  ibRacksNeeded: number;
  gpuPorts: number;            // ports the power-on check asks for: one per GPU of every rack type
  endpoints: number;           // back-end NIC ports of the modeled racks
  switchPorts: number;         // switch ports the modeled fabrics use (endpoint, uplink and core ports)
}

export interface HallFabric extends FabricSizing {
  planes: FabricPlane[];
  byClass: Record<string, number>;   // cables per class id, for the classes at the switch port speed
  beyond: number;              // runs longer than every class
  unplaced: number;            // cables to switches that have no rack slot
  longestM: number;
  nicRuns: number;             // GPU rack to leaf cables
  switchRuns: number;          // leaf to spine (and spine to core) cables
}

const byPos = (a: Pos, b: Pos) => a.z - b.z || a.x - b.x;

// Growth planning needs the same physical slot assignments as the full
// fabric, but can skip building every access and trunk bundle in every phase.
interface PlacedPlane extends Pick<FabricPlane, 'type' | 'number' | 'switches'> {
  racks: Item[]; rails: number; perRackPlane: number; plan: FabricPlan;
  leaves: number[]; spines: number[]; cores: number[];
}

export function placeFabric(items: Item[], cat: Catalog, opts: FabricOptions){
  const network = networkOf(opts);
  // GPU types at the same speed share slots. A spare 400G slot cannot host an 800G switch.
  const inventory = Object.values(cat).filter(t => t.radix && t.ports && (t.fabric ?? 'x800') === network).map(sw => {
    const radix = sw.radix!, perRack = Math.floor(sw.ports! / radix);
    const racks = items.filter(i => i.type === sw.id).sort(byPos);
    const pool: SwitchPool = {type: sw.id, gbps: sw.portGbps!, radix, perRack, placed: racks.length, needed: 0, endpoints: 0};
    return {pool, racks, next: 0};
  });
  const gpuRacks = new Map<string, Item[]>();
  for (const i of items) if (cat[i.type].gpus) gpuRacks.set(i.type, [...(gpuRacks.get(i.type) ?? []), i]);
  const out: FabricSizing & {planes: PlacedPlane[]} = {
    planes: [], modeled: [], skipped: [], network, pools: inventory.map(i => i.pool),
    switchesNeeded: 0, ibRacks: inventory.reduce((n, i) => n + i.pool.placed, 0),
    ibRacksNeeded: 0, gpuPorts: items.reduce((n, i) => n + (cat[i.type].gpus ?? 0), 0), endpoints: 0, switchPorts: 0,
  };
  // Fabrics in catalog order, so the result depends only on what is placed and where
  for (const t of Object.values(cat)){
    const racks = gpuRacks.get(t.id)?.sort(byPos);
    if (!racks) continue;
    const f = rackFabric(t, network);
    if (!f || !inventory.length){
      const reason: NotModeled = network === 'spectrumx' ? 'noSpectrumx'
        : t.fabric === 'quantum2' || t.fabric === 'ethernet' ? t.fabric : 'unsourced';
      out.skipped.push({type: t.id, racks: racks.length, reason}); continue;
    }
    const stock = inventory.find(i => i.pool.gbps === f.nicGbps);
    if (!stock){ out.skipped.push({type: t.id, racks: racks.length, reason: 'speed'}); continue; }
    const {pool, racks: switchRacks} = stock;
    const {radix, perRack} = pool;
    const planes = f.planes ?? 1, perRackPlane = f.nics / planes;
    const rails = opts.railOptimized ? Math.max(1, Math.round(f.rails / planes)) : 1;
    // A reference table applies only at the published rack counts, per independent plane.
    const ref = f.referenceSpines, reference = opts.railOptimized && opts.oversubscription === 1;
    const minSpines = reference && ref?.radix === radix ? ref.perPlaneByRacks[racks.length] : undefined;
    const plan = planFabric({endpoints: racks.length * perRackPlane, radix, oversubscription: opts.oversubscription, rails, minSpines,
      maxDown: reference ? f.leafNics : undefined, balanceUplinks: network === 'spectrumx'});
    pool.endpoints += racks.length * f.nics;
    out.modeled.push({type: t.id, racks: racks.length, planes, rails, endpoints: racks.length * f.nics, plan, switches: plan.switches * planes});
    out.endpoints += racks.length * f.nics;
    out.switchPorts += planes * (plan.endpointLinks + 2 * plan.uplinks + 2 * plan.coreLinks);
    for (let p = 0; p < planes; p++){
      const switches: FabricSwitch[] = [];
      const take = (role: FabricSwitch['role'], n: number) => Array.from({length: n}, (_, i) => {
        const index = switches.length;
        const slot = stock.next++, rack = switchRacks[Math.floor(slot / perRack)];
        switches.push({role, number: i + 1, rack: rack ? {x: rack.x, z: rack.z} : null, slot: slot % perRack + 1});
        return index;
      });
      const leaves = take('leaf', plan.leaves), spines = take('spine', plan.spines), cores = take('core', plan.cores);
      out.planes.push({type: t.id, number: p + 1, switches, racks, rails, perRackPlane, plan, leaves, spines, cores});
    }
    out.switchesNeeded += plan.switches * planes;
  }
  for (const {pool, next} of inventory){
    pool.needed = Math.ceil(next / pool.perRack);
    out.ibRacksNeeded += pool.needed;
  }
  return out;
}

function wirePlane({type, number, switches, racks, rails, perRackPlane, plan, leaves, spines, cores}: PlacedPlane): FabricPlane{
  const plane: FabricPlane = {type, number, switches, access: [], trunks: []};
  // Rail r of every rack fills rail r's leaves in rack order; a plain fabric is one rail holding every NIC
  const down = plan.downPerLeaf, perRail = perRackPlane / rails, leavesPerRail = plan.leaves / rails;
  for (let r = 0; r < rails; r++){
    let filled = 0;
    for (const rack of racks){
      let left = perRail;
      while (left > 0){
        const leaf = r * leavesPerRail + Math.floor(filled / down), n = Math.min(left, down - filled % down);
        plane.access.push({rack: {x: rack.x, z: rack.z}, leaf: leaves[leaf], count: n});
        filled += n; left -= n;
      }
    }
  }
  // Every leaf spreads its uplinks evenly over the spines, and every spine its core links over the cores
  const spread = (from: number[], per: number, to: number[]) => {
    if (!to.length) return;
    from.forEach((f, i) => {
      const count = new Map<number, number>();
      for (let u = 0; u < per; u++){ const j = (i * per + u) % to.length; count.set(j, (count.get(j) ?? 0) + 1); }
      for (const [j, n] of count) plane.trunks.push({from: f, to: to[j], count: n});
    });
  };
  spread(leaves, plan.upPerLeaf, spines);
  spread(spines, plan.coreLinks / (plan.spines || 1), cores);
  return plane;
}

export function hallFabric(items: Item[], cat: Catalog, cables: CableClass[], opts: FabricOptions): HallFabric{
  const placement = placeFabric(items, cat, opts);
  const out: HallFabric = {...placement, planes: placement.planes.map(wirePlane),
    byClass: {}, beyond: 0, unplaced: 0, longestM: 0, nicRuns: 0, switchRuns: 0};
  for (const pool of placement.pools){
    if (!pool.needed) continue;
    // Spectrum-6 is modeled with twin-port DR4 optics, including within a rack.
    // The 800G copper classes in the catalog are for Quantum-X800.
    const classes = cables.filter(c => c.gbps === pool.gbps && (pool.type !== 'sx6' || c.id === 'dr4'));
    for (const c of classes) out.byClass[c.id] = 0;
    const runs = {nic: [] as {lengthM: number; n: number}[], switch: [] as {lengthM: number; n: number}[]};
    function run(kind: keyof typeof runs, a: Pos | null, b: Pos | null, n: number){
      if (!a || !b){ out.unplaced += n; return; }
      runs[kind].push({lengthM: a.x === b.x && a.z === b.z ? IN_RACK_M : runLength(a, b, RUN), n});
      if (kind === 'nic') out.nicRuns += n; else out.switchRuns += n;
    }
    for (const plane of out.planes){
      if (rackFabric(cat[plane.type], out.network)?.nicGbps !== pool.gbps) continue;
      for (const a of plane.access) run('nic', a.rack, plane.switches[a.leaf].rack, a.count);
      for (const b of plane.trunks) run('switch', plane.switches[b.from].rack, plane.switches[b.to].rack, b.count);
    }
    for (const kind of ['nic', 'switch'] as const){
      const t = tally(runs[kind], matchingCables(classes, pool.gbps, kind));
      for (const [id, n] of Object.entries(t.byClass)) out.byClass[id] += n;
      out.beyond += t.beyond;
      out.longestM = Math.max(out.longestM, t.longestM);
    }
  }
  return out;
}

// ---------- text, shared by the panel and the architecture report ----------
export const CABLE_LABEL: Record<string, 'cableAcc' | 'cableAec' | 'cableDr4' | 'cableDac' | 'cableSr4'> = {acc: 'cableAcc', aec: 'cableAec', dr4: 'cableDr4', dac: 'cableDac', sr4: 'cableSr4'};
export const NETWORK_LABEL = {x800: 'netX800', spectrumx: 'netSpectrumx'} as const;
export const netLabel = (n: Network): string => tr(NETWORK_LABEL[n]);
const WHY = {quantum2: 'fabricWhyQuantum2', ethernet: 'fabricWhyEthernet', unsourced: 'fabricWhyUnsourced', speed: 'fabricWhySpeed', noSpectrumx: 'fabricWhyNoSpectrumx'} as const;
export const cableLabel = (c: CableClass): string => CABLE_LABEL[c.id] ? tr(CABLE_LABEL[c.id]!, {m: c.maxM}) : c.id;

export interface FabricText {rows: [label: string, value: string][]; status: {lvl: 'ok' | 'warn'; txt: string} | null; skipped: string[]}

export function fabricText(f: HallFabric, cat: Catalog, cables: CableClass[]): FabricText{
  const net = netLabel(f.network);
  const skipped = f.skipped.map(s => tr('fabricSkipped', {name: catName(cat[s.type]!), reason: tr(WHY[s.reason], {net})}));
  if (!f.modeled.length) return {rows: [], status: null, skipped};
  const used = f.pools.filter(p => p.needed);
  const label = (p: SwitchPool) => used.length > 1 || p.type === 'sx6' ? p.gbps + 'G ' + net : net;
  const rows: [string, string][] = f.modeled.map(m => [catName(cat[m.type]!), m.planes > 1
    ? tr('fabricTypePlanes', {racks: m.racks, leaves: m.plan.leaves, spines: m.plan.spines, planes: m.planes})
    : tr('fabricTypeValue', {racks: m.racks, leaves: m.plan.leaves, spines: m.plan.spines})]);
  for (const p of used) rows.push([tr('rowFabricNics'), tr('rowFabricNicsValue', {n: p.endpoints.toLocaleString(), gbps: p.gbps})]);
  rows.push(
    [tr('rowFabricTiers'), String(Math.max(...f.modeled.map(m => m.plan.tiers)))],
    [tr('rowFabricSwitches'), f.switchesNeeded.toLocaleString()],
    ...used.map(p => [tr('rowFabricIbRacks', {per: p.perRack, net: label(p)}), tr('rowFabricIbRacksValue', {need: p.needed, placed: p.placed})] as [string, string]),
    [tr('rowFabricPortsPerNic'), (f.switchPorts / f.endpoints).toFixed(1)],
    ...cables.filter(c => Object.hasOwn(f.byClass, c.id)).map(c => [cableLabel(c), (f.byClass[c.id] ?? 0).toLocaleString()] as [string, string]),
  );
  if (f.unplaced) rows.push([tr('rowFabricUnplaced', {net}), f.unplaced.toLocaleString()]);
  if (f.beyond) rows.push([tr('rowFabricBeyond'), f.beyond.toLocaleString()]);
  if (f.longestM) rows.push([tr('rowFabricLongest'), `${f.longestM.toFixed(1)} m`]);
  const deficits = used.filter(p => p.placed < p.needed);
  const ports = f.pools.reduce((sum, p) => sum + p.placed * p.perRack * p.radix, 0);
  const status = !deficits.length
    ? {lvl: 'ok' as const, txt: tr('fabricEnough', {placed: used.reduce((sum, p) => sum + p.placed, 0), net: used.length === 1 ? label(used[0]) : net})}
    : {lvl: 'warn' as const, txt: deficits.map(p => {
      const counts = {need: p.needed, placed: p.placed, net: label(p)};
      return f.gpuPorts <= ports && used.length === 1 && p.placed
        ? tr('fabricShort', {...counts, gpus: f.gpuPorts, ports})
        : tr('fabricShortAlso', counts);
    }).join(' ')};
  return {rows, status, skipped};
}
