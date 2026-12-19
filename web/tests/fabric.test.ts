import {describe, expect, it} from 'vitest';
import {planFabric, hallFabric, fabricText, DEFAULT_FABRIC, IN_RACK_M, CABLE_LABEL} from '../src/fabric.ts';
import {CABLES, CAT} from '../src/catalog.ts';
import type {Item} from '../src/types.ts';

const plan = (endpoints: number, radix = 144, oversubscription = 1, rails = 1) => planFabric({endpoints, radix, oversubscription, rails});

describe('fat-tree arithmetic', () => {
  it('connects nothing when there is nothing to connect', () => {
    expect(plan(0).tiers).toBe(0);
    expect(plan(10, 0).tiers).toBe(0);
  });

  it('uses one switch while every endpoint fits on it', () => {
    expect(plan(144)).toMatchObject({tiers: 1, leaves: 1, spines: 0, switches: 1, endpointLinks: 144});
  });

  it('carries k²/2 endpoints non-blocking in two tiers (10,368 at radix 144)', () => {
    const p = plan(144 * 144 / 2);
    expect(p).toMatchObject({tiers: 2, leaves: 144, spines: 72, downPerLeaf: 72, upPerLeaf: 72, maxTwoTier: 10368});
    expect(p.uplinks).toBe(144 * 72);
    // Every spine port is used exactly once
    expect(p.spines * 144).toBe(p.uplinks);
  });

  it('goes to three tiers one endpoint past the two-tier limit', () => {
    const p = plan(10369);
    expect(p.tiers).toBe(3);
    expect(p.cores).toBeGreaterThan(0);
  });

  it('carries up to k³/4 in three tiers without running out of core ports', () => {
    const k = 16, p = plan(k ** 3 / 4, k);
    expect(p.tiers).toBe(3);
    expect(p.leaves).toBe(k * k / 2);
    expect(p.spines).toBe(k * k / 2);
    expect(p.cores).toBe(k * k / 4);
  });

  it('trades uplinks for endpoint ports when oversubscribed', () => {
    const p = plan(96 * 11, 144, 2);
    expect(p).toMatchObject({leaves: 11, downPerLeaf: 96, upPerLeaf: 48});
    expect(p.maxTwoTier).toBe(96 * 144);
    // Leaves share the endpoints evenly and take only the uplinks they need
    expect(plan(1000, 144, 2)).toMatchObject({leaves: 11, downPerLeaf: 91, upPerLeaf: 46});
  });

  it('gives each rail its own leaves, which can cost a leaf a rail', () => {
    // 576 endpoints on 4 rails: 144 per rail, 72 per leaf, so two leaves per rail either way
    expect(plan(576, 144, 1, 4).leaves).toBe(8);
    // 600 endpoints: 150 per rail needs three leaves per rail (12), where a plain fabric needs ceil(600 / 72) = 9
    expect(plan(600, 144, 1, 4).leaves).toBe(12);
    expect(plan(600).leaves).toBe(9);
    // Rails always need spines, even when one switch would hold everything
    expect(plan(100, 144, 1, 4)).toMatchObject({tiers: 2, leaves: 4});
  });
});

describe('Spectrum-X Ethernet', () => {
  const eth = {...DEFAULT_FABRIC, network: 'spectrumx' as const};
  const row = (type: string, z: number, n: number, x0 = 0): Item[] => Array.from({length: n}, (_, i) => ({type, x: x0 + i, z}));
  const hall = (racks: number, sx: number) => hallFabric([...row('gb300', 2, racks), ...row('sx', 4, sx)], CAT, CABLES, eth);

  // Table 6 of NVIDIA's Enterprise Reference Architecture for GB300 NVL72 counts both planes together
  it.each([[2, 8, 4, 18], [4, 16, 8, 9], [8, 32, 12, 6]])('matches the reference design at %i racks: %i leaves, %i spines, %i links per leaf and spine', (racks, leaves, spines, perPair) => {
    const f = hall(racks, 11);
    expect(f.network).toBe('spectrumx');
    expect(f.pools.filter(p => p.needed)).toMatchObject([{type: 'sx', radix: 128, perRack: 4}]);
    const [m] = f.modeled;
    expect(m).toMatchObject({type: 'gb300', planes: 2, rails: 4, endpoints: racks * 144});
    expect([m!.plan.leaves * 2, m!.plan.spines * 2]).toEqual([leaves, spines]);
    // Each leaf serves two racks of its rail and keeps as many uplinks
    expect(m!.plan).toMatchObject({downPerLeaf: 36, upPerLeaf: 36, tiers: 2});
    expect(f.planes).toHaveLength(2);
    for (const p of f.planes) for (const t of p.trunks) expect(t.count).toBe(perPair);
    expect(f.ibRacksNeeded).toBe(Math.ceil((leaves + spines) / 4));
    expect(f.unplaced).toBe(0);
    expect(f.nicRuns).toBe(racks * 144);
    expect(f.switchRuns).toBe(racks * 144);
  });

  // NVIDIA Vera Rubin NVL72 Enterprise Reference Architecture, Table 5 (both planes).
  it.each([
    [3, 8, 4, 432], [6, 16, 8, 896], [9, 24, 12, 1296], [12, 32, 14, 1792], [15, 40, 18, 2160],
    [18, 48, 22, 2640], [21, 56, 28, 3136], [24, 64, 28, 3584], [27, 72, 36, 3888],
  ])('matches Vera Rubin at %i racks with %i leaves, %i spines and %i ISLs', (n, leaves, spines, isls) => {
    const racks = [...row('vr200', 1, Math.min(16, n)), ...row('vr200', 2, Math.max(0, n - 16))];
    const needed = Math.ceil((leaves + spines) / 8);
    const f = hallFabric([...racks, ...row('sx6', 5, needed)], CAT, CABLES, eth);
    expect(f.modeled).toMatchObject([{type: 'vr200', planes: 2, rails: 4, endpoints: n * 144}]);
    expect(f.ibRacksNeeded).toBe(needed);
    expect([f.nicRuns, f.switchRuns, f.unplaced, f.beyond]).toEqual([n * 144, isls, 0, 0]);
    expect(f.byClass).toEqual({dr4: n * 144 + isls});
    expect(f.planes).toHaveLength(2);
    for (const p of f.planes){
      expect(p.switches.filter(s => s.role === 'leaf')).toHaveLength(leaves / 2);
      expect(p.switches.filter(s => s.role === 'spine')).toHaveLength(spines / 2);
      expect(p.access).toHaveLength(n * 4);
      expect(p.access.every(a => a.count === 18)).toBe(true);
      expect(p.trunks).toHaveLength(leaves * spines / 4);
      expect(p.trunks.every(t => t.count === 2 * isls / (leaves * spines))).toBe(true);
      expect(p.switches.every(s => s.rack?.z === 5 && s.slot <= 8)).toBe(true);
    }
  });

  it('keeps spare 400G slots out of an undersupplied 800G fabric', () => {
    const items = [...row('gb300', 1, 2), ...row('vr200', 2, 3), ...row('sx', 3, 5), ...row('sx6', 4, 1)];
    const f = hallFabric(items, CAT, CABLES, eth);
    expect(f.pools).toMatchObject([{gbps: 400, needed: 3, placed: 5}, {gbps: 800, needed: 2, placed: 1}]);
    expect(f.ibRacks).toBeGreaterThan(f.ibRacksNeeded);
    const {status} = fabricText(f, CAT, CABLES);
    expect(status?.lvl).toBe('warn');
    expect(status?.txt).toContain('800G');
    expect(f.byClass.dac + f.byClass.sr4).toBe(576);
    expect(f.byClass.dr4 + f.unplaced).toBe(864);
    expect(f.unplaced).toBeGreaterThan(0);
  });

  it('uses passive copper only inside a rack and multimode optics between racks', () => {
    const f = hall(2, 3);
    expect(f.beyond).toBe(0);
    expect(f.byClass.sr4! + f.byClass.dac!).toBe(f.nicRuns + f.switchRuns);
    expect(f.byClass.dac).toBeGreaterThan(0);
    expect(Object.keys(f.byClass)).toEqual(['dac', 'sr4']);
    // Runs between racks start at 2.9 m, past the 2 m copper
    expect(f.byClass.sr4).toBeGreaterThanOrEqual(f.nicRuns);
  });

  it('fills leaves to the switch limit once the reference options are changed', () => {
    const plain = hallFabric([...row('gb300', 2, 8), ...row('sx', 4, 11)], CAT, CABLES, {...eth, railOptimized: false});
    expect(plain.modeled[0]!.plan.downPerLeaf).toBe(64);
    const over = hallFabric([...row('gb300', 2, 8), ...row('sx', 4, 11)], CAT, CABLES, {...eth, oversubscription: 2});
    expect(over.modeled[0]!.plan.downPerLeaf).toBeGreaterThan(36);
  });

  it('keeps the two networks apart: each uses its own switch racks and rack designs', () => {
    const items = [...row('gb300', 2, 2), ...row('vr200', 3, 1), ...row('gb200', 6, 1), ...row('helios', 7, 1), ...row('sx', 4, 3), ...row('ib', 5, 2)];
    const e = hallFabric(items, CAT, CABLES, eth), ib = hallFabric(items, CAT, CABLES, DEFAULT_FABRIC);
    expect(e.modeled.map(m => m.type)).toEqual(['gb300', 'vr200']);
    expect(e.skipped.map(s => [s.type, s.reason])).toEqual([['gb200', 'noSpectrumx'], ['helios', 'noSpectrumx']]);
    expect(e.ibRacks).toBe(3);
    expect(e.planes.every(p => p.switches.every(s => !s.rack || s.rack.z === 4))).toBe(true);
    expect(ib.network).toBe('x800');
    expect(ib.modeled.map(m => m.type)).toEqual(['gb300', 'vr200']);
    expect(ib.ibRacks).toBe(2);
    // The power-on check counts ports of both kinds of switch rack
    expect(e.gpuPorts).toBe(ib.gpuPorts);
  });

  it('says in both languages why a rack is left out', () => {
    const f = hallFabric([...row('gb200', 2, 1), ...row('sx', 4, 1)], CAT, CABLES, eth);
    const text = fabricText(f, CAT, CABLES);
    expect(text.rows).toEqual([]);
    expect(text.skipped[0]).toMatch(/GB200.*Spectrum-X/);
  });
});

describe('cable runs', async () => {
  const {runLength, matchingCables, classify, tally} = await import('../src/fabric.ts');
  const g = {cellWidthM: .6, cellDepthM: 1.2, riseM: 1, slackM: .5};
  const classes = [{id: 'dac', maxM: 3}, {id: 'acc', maxM: 5}, {id: 'mmf', maxM: 50}];

  it('goes up, along the tray in row and column steps, and down again', () => {
    expect(runLength({x: 0, z: 0}, {x: 0, z: 0}, g)).toBeCloseTo(2.5);
    expect(runLength({x: 0, z: 0}, {x: 5, z: 2}, g)).toBeCloseTo(3 + 2.4 + 2.5);
  });

  it('takes the shortest-reach class that covers the run, including its exact limit', () => {
    expect(classify(3, classes)).toBe('dac');
    expect(classify(3.01, classes)).toBe('acc');
    expect(classify(49, classes)).toBe('mmf');
    expect(classify(51, classes)).toBeNull();
  });

  it('applies the 800G reach limits to the matching cable ends', () => {
    const nic = matchingCables(CABLES, 800, 'nic');
    const sw = matchingCables(CABLES, 800, 'switch');
    expect(classify(2, nic)).toBe('acc');
    expect(classify(2.01, nic)).toBe('dr4');
    expect(classify(3, sw)).toBe('aec');
    expect(classify(3.01, sw)).toBe('dr4');
    for (const ends of [nic, sw]){
      expect(classify(500, ends)).toBe('dr4');
      expect(classify(500.01, ends)).toBeNull();
    }
  });

  it('counts cables per class and flags runs beyond every class', () => {
    const t = tally([{lengthM: 2.5, n: 72}, {lengthM: 4, n: 72}, {lengthM: 60, n: 2}, {lengthM: 1, n: 0}], classes);
    expect(t.byClass).toEqual({dac: 72, acc: 72, mmf: 0});
    expect(t.beyond).toBe(2);
    expect(t.longestM).toBe(60);
  });
});

// NVIDIA DGX SuperPOD reference designs, table 3 of each (spec/catalog.json sources): leaves and spines per plane
describe('matches NVIDIA reference designs', () => {
  const fabric = (type: string, racks: number, opts = DEFAULT_FABRIC) => hallFabric(
    Array.from({length: racks}, (_, i) => ({type, x: i % 16, z: Math.floor(i / 16)})), CAT, CABLES, opts);

  it.each([
    ['gb300', 1, [16, 32, 64, 128], [8, 18, 36, 72]],
    ['vr200', 2, [16, 32, 64, 144], [9, 18, 36, 72]],
  ] as const)('%s reproduces the published counts per plane', (type, planes, sizes, spines) => {
    const refs = CAT[type].referenceSpines!.perPlaneByRacks;
    expect(Object.keys(refs).map(Number)).toEqual(sizes);
    for (const [i, racks] of sizes.entries()){
      const f = fabric(type, racks);
      expect(refs[racks]).toBe(spines[i]);
      expect(f.modeled[0]).toMatchObject({planes, rails: 4, plan: {tiers: 2, leaves: racks, spines: spines[i]}});
      expect(f.switchesNeeded).toBe(planes * (racks + spines[i]));
      expect(f.switchPorts).toBe(3 * f.endpoints);
    }
  });

  it('keeps the port-based calculation outside the reference design', () => {
    expect(fabric('vr200', 16, {...DEFAULT_FABRIC, railOptimized: false}).modeled[0].plan.spines).toBe(8);
    expect(fabric('vr200', 16, {...DEFAULT_FABRIC, oversubscription: 2}).modeled[0].plan.spines).toBe(4);
    expect(fabric('vr200', 12).modeled[0].plan.spines).toBe(6);
  });
});

describe('the hall', () => {
  const row = (type: string, z: number, n: number, x0 = 0): Item[] => Array.from({length: n}, (_, i) => ({type, x: x0 + i, z}));
  const fab = (items: Item[], opts = DEFAULT_FABRIC) => hallFabric(items, CAT, CABLES, opts);

  it('one scalable unit of GB300 needs 12 switches, six IB racks, where the port check asks for two', () => {
    const f = fab([...row('gb300', 2, 8), ...row('ib', 4, 2)]);
    expect(f.modeled).toMatchObject([{type: 'gb300', racks: 8, planes: 1, rails: 4, endpoints: 576, switches: 12}]);
    expect(f.gpuPorts).toBe(576);
    expect(f.ibRacks).toBe(2);
    expect(f.ibRacksNeeded).toBe(6);
    expect(f.switchPorts / f.endpoints).toBe(3);
    // 4 of the 12 switches have a slot; the rest of their cables are counted, not measured
    expect(f.nicRuns + f.switchRuns + f.unplaced).toBe(576 + 576);
    expect(f.unplaced).toBeGreaterThan(0);
  });

  it('every cable has a class when every switch has a rack, and runs between racks are optical at 800G', () => {
    const f = fab([...row('gb300', 2, 8), ...row('ib', 4, 6)]);
    expect(f.unplaced).toBe(0);
    expect(f.beyond).toBe(0);
    expect(f.nicRuns).toBe(576);
    expect(f.switchRuns).toBe(576);
    const total = Object.values(f.byClass).reduce((a, b) => a + b, 0);
    expect(total).toBe(1152);
    // Active copper to a NIC reaches 2 m: nothing between two racks is that short once it rises to the tray
    expect(f.byClass.acc).toBe(0);
    expect(f.byClass.dr4).toBeGreaterThan(0);
    expect(f.longestM).toBeLessThan(40);
  });

  it('links between two switches in one rack use active copper', () => {
    // 1 GB300 rack: 72 NICs on 4 rails → 4 leaves of 18 NICs and 18 uplinks each, and 1 spine
    expect(fab(row('gb300', 2, 1)).modeled[0]!.plan).toMatchObject({leaves: 4, downPerLeaf: 18, upPerLeaf: 18, spines: 1});
    // 3 racks, plain: 3 leaves and 2 spines; the second IB rack holds the third leaf and the first spine
    const f = fab([...row('gb300', 2, 3), ...row('ib', 4, 3)], {...DEFAULT_FABRIC, railOptimized: false});
    expect(f.modeled[0]!.plan).toMatchObject({leaves: 3, spines: 2});
    expect(IN_RACK_M).toBeLessThanOrEqual(CABLES.find(c => c.id === 'aec')!.maxM);
    expect(f.byClass.aec).toBeGreaterThan(0);
  });

  it('Vera Rubin connects each GPU to two planes', () => {
    const f = fab([...row('vr200', 2, 8), ...row('ib', 4, 8)]);
    expect(f.modeled[0]).toMatchObject({planes: 2, rails: 4, endpoints: 1152, switches: 24});
  });

  it('fits 16 Vera Rubin racks into 25 IB racks with every link accounted for', () => {
    const items = [...row('vr200', 2, 16), ...row('ib', 4, 16), ...row('ib', 6, 8)];
    const short = fab(items);
    expect(short).toMatchObject({switchesNeeded: 50, ibRacksNeeded: 25, ibRacks: 24});
    // The last rack holds two spines, each carrying eight links from each of 16 leaves.
    expect(short.unplaced).toBe(2 * 16 * 8);
    const full = fab([...items, {type: 'ib', x: 8, z: 6}]);
    expect(full).toMatchObject({unplaced: 0, nicRuns: 2304, switchRuns: 2304, beyond: 0});
  });

  it('a plain leaf/spine can need fewer leaves than rails do', () => {
    const items = [...row('gb300', 2, 3)];
    const rails = fab(items), plain = fab(items, {...DEFAULT_FABRIC, railOptimized: false});
    expect(rails.modeled[0]!.plan.leaves).toBe(4);
    expect(plain.modeled[0]!.plan).toMatchObject({tiers: 2, leaves: 3});
  });

  it('oversubscription trades spines for endpoint ports', () => {
    const items = row('gb300', 2, 8);
    expect(fab(items, {railOptimized: true, oversubscription: 2}).switchesNeeded).toBeLessThan(fab(items).switchesNeeded);
  });

  it('says why a rack type is left out', () => {
    const f = fab([...row('gb200', 0, 2), ...row('helios', 1, 1), ...row('kyber', 2, 1), ...row('dgx', 3, 1), ...row('mi355', 4, 1), ...row('cm384', 5, 1)]);
    expect(f.modeled).toEqual([]);
    expect(f.skipped.map(s => [s.type, s.reason])).toEqual([['gb200', 'quantum2'], ['dgx', 'quantum2'], ['kyber', 'unsourced'], ['helios', 'ethernet'], ['mi355', 'ethernet'], ['cm384', 'ethernet']]);
    expect(f.gpuPorts).toBe(72 * 2 + 72 + 144 + 32 + 64 + 32);
  });

  it('does not depend on list order', () => {
    const items = [...row('gb300', 2, 8), ...row('ib', 4, 4), ...row('vr200', 6, 4)];
    expect(fab([...items].reverse())).toEqual(fab(items));
  });
});

it('every cable class has a label', () => {
  for (const c of CABLES) expect(CABLE_LABEL[c.id], c.id).toBeDefined();
});
