// Generates a .usda with one device of each catalog type, so tools/unity_sync.sh can convert every device model for Unity
// Usage: node scripts/all-types-usda.ts <out.usda> [--spectrumx]   (--spectrumx plans the back-end fabric on Spectrum-X Ethernet)
import {writeFileSync} from 'node:fs';
import {buildUsda} from '../src/usd-export.ts';
import {CAT, CATALOG} from '../src/catalog.ts';
import {GRID} from '../src/grid.ts';

writeFileSync(process.argv[2], buildUsda(CATALOG.map((t, i) =>
  t.id === 'helios' ? {type: t.id, x: 0, z: 1, widthCells: 2} : {type: t.id, x: i, z: 0}), CAT, 10, GRID,
  {date: '2026-09-17', fabric: process.argv.includes('--spectrumx') ? {oversubscription: 1, railOptimized: true, network: 'spectrumx'} : undefined}));
