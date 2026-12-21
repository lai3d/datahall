import {expect, it} from 'vitest';
import {CAT} from '../src/catalog.ts';
import {ethernetComparison, sizeEthernetSwitch} from '../src/ethernet-comparison.ts';
import {ETHERNET_SWITCHES} from '../src/ethernet-specs.ts';
import {DEFAULT_FABRIC, OVERSUBSCRIPTION} from '../src/fabric.ts';
import {ETHERNET_REVIEWS, freshness} from '../scripts/catalog-freshness.ts';

function group(type: string, n = 1, railOptimized = true, oversubscription = 1){
  return ethernetComparison(Array.from({length: n}, () => ({type})), CAT, {railOptimized, oversubscription}).groups[0];
}

it('counts only covered compute types, in catalog order, and is independent of installed switches', () => {
  const items = ['mi355', 'gb300', 'vr200', 'gb300', 'sx6', 'cdu', 'gb200', 'cm384', 'stor', 'helios'].map(type => ({type}));
  const result = ethernetComparison(items, CAT, DEFAULT_FABRIC);
  expect(result.groups.map(g => [g.device.id, g.racks, g.nicGbps, g.planes, g.rails, g.perPlane])).toEqual([
    ['gb300', 2, 400, 2, 4, 144], ['vr200', 1, 800, 2, 4, 72],
    ['helios', 1, 800, 1, 8, 144], ['mi355', 1, 400, 1, 8, 64],
  ]);
  expect(result.skipped.map(d => d.id)).toEqual(['gb200', 'cm384']);
  expect(ethernetComparison(items.toReversed(), CAT, DEFAULT_FABRIC)).toEqual(result);
  expect(ethernetComparison([], CAT, DEFAULT_FABRIC)).toEqual({groups: [], skipped: []});
  const partial = {...CAT, mi355: {...CAT.mi355, parts: []}};
  expect(ethernetComparison([{type: 'mi355'}], partial, DEFAULT_FABRIC).groups).toEqual([]);
});

it('distinguishes switch ports, logical links and rack units across two GB300 planes', () => {
  const {choices} = group('gb300');
  expect(choices.map(({card, radix}) => [card.id, radix])).toEqual([['32pe', 64], ['64pe', 128], ['gx2a', 64]]);
  expect(choices[0].totals).toEqual({
    tiers: 2, leaves: 8, spines: 4, cores: 0, switches: 12, endpoints: 144,
    uplinks: 144, coreLinks: 0, ports: 432, spare: 336, rackUnits: 12,
  });
  expect(choices[1].totals).toMatchObject({leaves: 8, spines: 2, switches: 10, rackUnits: 20});
  expect(choices[2].totals).toEqual({...choices[0].totals, rackUnits: 24});
  expect(group('gb300', 1, true, 2).choices.map(c => c.totals?.uplinks)).toEqual([72, 72, 72]);
  expect(group('gb300', 1, false, 2).choices[1].totals).toMatchObject({tiers: 1, leaves: 2, spines: 0, ports: 144});
});

it('matches only the selected Ethernet speed and drops the vendor-specific reference spine floors', () => {
  const {choices} = group('vr200');
  expect(choices.map(({card, radix}) => [card.id, radix])).toEqual([['32pe', 32], ['64pe', 64], ['sg2', 64]]);
  expect(choices[2].totals).toEqual(choices[1].totals);
  expect(group('gb300', 2).choices[1].totals).toMatchObject({leaves: 8, spines: 4});
  expect(sizeEthernetSwitch(ETHERNET_SWITCHES[0], 200, 1, 72, 4, 1)).toBeNull();
});

it('reserves a whole third-tier pod for the last leaf group and reports the three-tier ceiling', () => {
  const sw = ETHERNET_SWITCHES[0];
  // 33 leaves, 16 uplinks each, three pods of 16 spines, 16 groups of 16 cores.
  const result = sizeEthernetSwitch(sw, 800, 1, 528, 1, 1);
  expect(result?.totals).toMatchObject({tiers: 3, leaves: 33, spines: 48, cores: 256, coreLinks: 768});
  expect(sizeEthernetSwitch(sw, 800, 1, 8192, 1, 1)?.totals?.leaves).toBe(512);
  expect(sizeEthernetSwitch(sw, 800, 1, 8193, 1, 1)?.totals).toBeNull();
  expect(group('helios', 60).choices.map(c => !!c.totals)).toEqual([false, true, true]);
});

it('respects both the port budget and the requested ratio for every phase size, speed and rail mode', () => {
  for (const type of ['gb300', 'vr200', 'helios', 'mi355']){
    for (const rails of [true, false]) for (const ratio of OVERSUBSCRIPTION) for (let n = 1; n <= 160; n++){
      const g = group(type, n, rails, ratio);
      for (const {radix, totals: t} of g.choices){
        if (!t) continue;
        const balanced = t.ports === t.endpoints + 2 * (t.uplinks + t.coreLinks) &&
          t.switches * radix === t.ports + t.spare && t.spare >= 0 &&
          t.leaves * radix >= t.endpoints + t.uplinks && t.spines * radix >= t.uplinks + t.coreLinks &&
          t.cores * radix >= t.coreLinks && (t.tiers === 1 || t.uplinks * ratio >= t.endpoints);
        if (!balanced) throw new Error(JSON.stringify({type, n, rails, ratio, radix, t}));
      }
    }
  }
});

it('includes every comparison specification in the quarterly evidence check', () => {
  expect(ETHERNET_REVIEWS).toHaveLength(6);
  for (const entry of ETHERNET_REVIEWS){
    expect(entry.sources[0].url).toMatch(/^https:\/\//);
    const date = Date.parse(entry.sources[0].checked);
    expect(freshness([entry], new Date(date + 90 * 86400000)).stale).toEqual([]);
    const stale = freshness([entry], new Date(date + 91 * 86400000)).stale;
    expect(stale.map(x => x.field).sort()).toEqual(Object.keys(entry).filter(k => typeof entry[k as keyof typeof entry] === 'number').sort());
  }
});
