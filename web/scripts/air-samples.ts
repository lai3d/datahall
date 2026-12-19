// Both the generator and browser tests start from the share links in samples/dsx-air/README.md.
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync, writeFileSync} from 'node:fs';
import {deepStrictEqual, equal, ok} from 'node:assert/strict';
import {CAT, CABLES} from '../src/catalog.ts';
import {toItems} from '../src/edit.ts';
import {hallFabric} from '../src/fabric.ts';
import {GRID} from '../src/grid.ts';
import {airText, buildLab, DEFAULT_LAB} from '../src/lab-export.ts';
import {blockingReasons} from '../src/redundancy.ts';
import {decodeLayout} from '../src/share-link.ts';

export const AIR_DIR = new URL('../../samples/dsx-air/', import.meta.url);
export const AIR_SAMPLES = [
  {type: 'gb300', hash: '#layout=4,5,gb300:5.3-6.3,sx:5.5-6.5-7.5,cdu:3.5,rpp:8.5,crah:9.5,@f:1_rail_sx', preconfigure: false},
  {type: 'vr200', hash: '#layout=4,5,vr200:5.3-6.3-7.3,sx6:5.5-6.5,cdu:3.5,rpp:8.5,crah:9.5,@f:1_rail_sx', preconfigure: true},
];

export function renderAirSample({type, hash, preconfigure}: typeof AIR_SAMPLES[number]){
  const layout = decodeLayout(hash, CAT, GRID);
  ok(layout?.fabric);
  deepStrictEqual(layout.warnings, []);
  const items = toItems(layout.list);
  deepStrictEqual(blockingReasons(items, CAT, layout.u), []);
  const fabric = hallFabric(items, CAT, CABLES, layout.fabric);
  equal(fabric.network, 'spectrumx');
  equal(fabric.unplaced, 0);
  const plane = fabric.planes[0];
  equal(plane.type, type);
  equal(plane.number, 1);
  const lab = buildLab(plane, fabric.modeled[0].rails, {...DEFAULT_LAB, preconfigure});
  if (typeof lab === 'string') throw new Error(lab);
  return airText(lab);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  const args = process.argv.slice(2);
  if (args.length > 1) throw new Error('Pass --write or one downloaded JSON file');
  const download = args.length && args[0] !== '--write' ? JSON.parse(readFileSync(args[0], 'utf8')) : undefined;
  const samples = download === undefined ? AIR_SAMPLES : AIR_SAMPLES.filter(s => download?.name === `datahall-${s.type}-plane1`);
  if (!samples.length){
    console.error('Expected the GB300 or Vera Rubin plane 1 example');
    process.exitCode = 1;
  }
  for (const sample of samples){
    const file = new URL(sample.type + '.json', AIR_DIR);
    const expected = renderAirSample(sample);
    if (args[0] === '--write') writeFileSync(file, expected);
    const actual = download ?? JSON.parse(readFileSync(file, 'utf8'));
    const reference = JSON.parse(expected);
    if (!isDeepStrictEqual(actual, reference)){
      const changed = ['nodes', 'links', 'instructions'].filter(key =>
        !isDeepStrictEqual(actual?.content?.[key], reference.content[key]));
      console.error(`${reference.name} differs from the example in ${changed.join(', ') || 'topology metadata'}`);
      process.exitCode = 1;
      continue;
    }
    console.log(`${actual.name} matches the example (${Object.keys(actual.content.nodes).length} nodes, ${actual.content.links.length} links)`);
  }
}
