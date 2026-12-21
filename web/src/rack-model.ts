// A schematic close-up built from the same ordered parts as the hall texture.
// Only the selected unit needs internal detail. Two batches cover the whole rack.
import * as THREE from 'three';
import {newWidth} from './grid.ts';
import type {RackUnit} from './rack-layout.ts';
import type {CatalogItem} from './types.ts';

const steel = '#8195a5', frame = '#374b5d', dark = '#101d28', edge = '#afc5ce', light = '#59eac8';
const highlight = '#ffb441';
const palette = {
  compute: '#80cc78', npunode: '#6caaff', system: '#80cc78', power: '#f6a953',
  nvswitch: '#6ccedb', scaleup: '#6ccedb', tor: '#af9cea', ibswitch: '#af9cea', ethswitch: '#af9cea',
};

class Boxes {
  transforms: THREE.Matrix4[] = [];
  colors: THREE.Color[] = [];
  owners: number[] = [];
  owner = -1;
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string){
    this.transforms.push(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    this.colors.push(new THREE.Color(color));
    this.owners.push(this.owner);
  }
  mesh(geometry: THREE.BoxGeometry, material: THREE.Material){
    const mesh = new THREE.InstancedMesh(geometry, material, this.transforms.length);
    this.transforms.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, this.colors[i]); });
    return mesh;
  }
}

function cabinet(b: Boxes, width: number, height: number, lowest: RackUnit){
  for (const sign of [-1, 1]){
    const x = sign * (width / 2 - .015);
    for (const z of [-.515, .515]){
      b.box(x, height / 2, z, .03, height, .048, steel);
      b.box(x, height / 2, z + .026, .012, height - .04, .008, dark);
    }
    b.box(x, height / 2, -.4, .023, height - .08, .05, '#466c84');
    for (const y of [.2, .5, .8]) b.box(x, height * y, 0, .024, .027, 1, frame);
  }
  // Blanking panels below the last occupied position and perforated mounting rails.
  const blankHeight = lowest.center - lowest.height / 2 - .055;
  const panels = Math.max(1, Math.round(blankHeight / .16));
  if (blankHeight > .04){
    for (let i = 0; i < panels; i++){
      const y = .055 + (i + .5) * blankHeight / panels;
      b.box(0, y, .491, width - .064, blankHeight / panels - .006, .035, frame);
      b.box(0, y + blankHeight / panels * .35, .51, width - .09, .004, .005, '#52697b');
      for (const sign of [-1, 1]) b.box(sign * (width / 2 - .051), y, .511, .01, .01, .006, dark);
    }
  }
  for (const sign of [-1, 1]) for (let i = 0; i < 42; i++)
    b.box(sign * (width / 2 - .015), .075 + i * (height - .15) / 41, .546, .01, .011, .009, steel);
  b.box(0, height / 2, -.53, width - .06, height - .09, .024, dark);
  for (const y of [.025, height - .025]) b.box(0, y, 0, width, .05, 1.09, frame);
  b.box(0, height - .023, .549, width * .8, .009, .008, light);
  for (let i = 0; i < 16; i++) b.box(0, height + .002, -.38 + i * .05, width * .68, .004, .013, dark);
  for (const x of [-1, 1]) for (const z of [-1, 1])
    b.box(x * width * .39, -.022, z * .44, .065, .044, .08, dark);
}

// One raised package per catalog GPU/NPU or CPU. Package positions, heat
// spreaders, vents and the board itself are illustrative, not a PCB diagram.
function board(b: Boxes, unit: RackUnit, w: number, y: number, lid: string){
  const {gpus = 0, cpus = 0} = unit.part;
  b.box(0, y, .06, w * .94, .004, .88, '#10655d');
  // Fine parallel traces and edge rails give the packages distinct silhouettes.
  for (const sign of [-1, 1]){
    b.box(sign * w * .479, y, .02, .012, .022, .94, edge);
    for (let i = 0; i < 4; i++){
      const x = sign * w * (.392 + .017 * i);
      b.box(x, y + .003, .17, .003, .002, .53, '#53b4a3');
      b.box(x, y + .005, .434, .005, .006, .018, '#e3bf7e');
    }
  }
  const chips = (count: number, columns: number, z: number, color: string) => {
    if (!count) return;
    const spacing = w * .78 / columns;
    const width = Math.min(.145, spacing * .83);
    for (let i = 0; i < count; i++){
      const x = (i % columns - (columns - 1) / 2) * spacing, depth = z - Math.floor(i / columns) * .153;
      b.box(x, y + .005, depth, width, .008, .128, '#122534');
      for (let pad = 0; pad < 8; pad++){
        for (const sign of [-1, 1]) b.box(x + (pad - 3.5) * width / 9, y + .006, depth + sign * .066, .005, .003, .006, '#e5bf82');
      }
      b.box(x, y + .011, depth, width * .86, .005, .11, color);
      b.box(x, y + .016, depth, width * .58, .005, .07, '#dbe6e6');
      for (const sign of [-1, 1]) b.box(x, y + .015, depth + sign * .045, width * .6, .003, .006, '#50646a');
      for (let ridge = -2; ridge <= 2; ridge++)
        b.box(x, y + .019, depth + ridge * .011, width * .47, .002, .004, '#849ba8');
    }
  };
  chips(gpus, gpus > 4 ? 4 : 2, .36, lid);
  chips(cpus, Math.min(4, cpus), .026, '#f6b34d');
  for (let i = 0; i < 10; i++){
    const x = (i - 4.5) * w * .075;
    b.box(x, y + .008, -.22, .013, .013, .15, dark);
    b.box(x, y + .016, -.22, .01, .003, .136, steel);
  }
}

function moduleBoxes(b: Boxes, unit: RackUnit, width: number, selected: boolean, gpu: string){
  const {part, center: y} = unit, w = width - .074, h = unit.height * .9;
  const color = selected ? highlight : part.gpus ? gpu : palette[part.kind];
  const exposed = selected && !!(part.gpus || part.psus);
  // Chassis, faceplate, paired handles and runners on each side.
  b.box(0, y - (exposed ? .012 : 0), 0, w, h - (exposed ? .024 : 0), .998, selected ? steel : frame);
  b.box(0, y, .507, w, h, .026, selected ? '#405265' : dark);
  for (const sign of [-1, 1]){
    b.box(sign * w * .475, y, .535, .013, h * .82, .027, color);
    b.box(sign * w * .494, y - h * .33, 0, .01, .009, 1, selected ? highlight : steel);
  }
  b.box(0, y - h * .4, .523, w * .9, .005, .006, color);
  b.box(-w * .427, y + h * .2, .524, .012, .006, .008, light);
  if (part.ports){
    // One indicator per logical port. Breakout cages are intentionally not inferred.
    const columns = part.ports === 144 ? 24 : 32;
    const rows = Math.ceil(part.ports / columns);
    for (let i = 0; i < part.ports; i++){
      const x = ((i % columns + .5) / columns - .5) * w * .78;
      const cy = y + (.55 - (Math.floor(i / columns) + .5) / rows) * h * .73;
      b.box(x, cy, .524, w * .58 / columns, h * .46 / rows, .01, selected ? '#c1a9ff' : steel);
    }
  } else if (part.psus){
    for (let i = 0; i < part.psus; i++){
      const x = ((i + .5) / part.psus - .5) * w * .82;
      b.box(x, y, .23, w * .75 / part.psus, h * .86, .59, steel);
      b.box(x, y, .53, w * .54 / part.psus, h * .56, .015, dark);
      b.box(x, y, .542, .013, h * .26, .009, light);
      if (selected){
        const panel = w * .76 / part.psus, top = y + h / 2;
        b.box(x, top - .01, .02, panel, .021, .965, '#597085');
        b.box(x, top + .002, .34, panel * .86, .004, .18, edge);
        b.box(x, top + .003, .44, panel * .8, .006, .014, highlight);
        for (let vent = 0; vent < 12; vent++)
          b.box(x, top + .002, -.29 + vent * .04, panel * .72, .004, .017, dark);
      }
    }
  } else {
    for (let i = 0; i < 18; i++) b.box((i - 8.5) * w * .04, y + h * .035, .522, w * .023, h * .46, .006, frame);
  }
  if (selected && part.gpus) board(b, unit, w, y + h / 2 - .022, gpu);
  else if (selected && !part.psus){
    const top = y + h / 2;
    b.box(0, top, .01, w * .94, .006, .92, '#53677b');
    for (const sign of [-1, 1]){
      const x = sign * w * .22;
      for (let i = 0; i < 17; i++) b.box(x, top + .004, -.31 + i * .038, w * .35, .003, .018, dark);
      b.box(x, top + .005, .38, w * .34, .004, .018, palette[part.kind]);
      for (const z of [-.42, .44]) b.box(sign * w * .435, top + .005, z, .016, .004, .016, edge);
    }
  }
}

export function buildRackModel(rack: CatalogItem, units: RackUnit[], active: number){
  const width = newWidth(rack.id) === 2 ? 1.12 : .56;
  const fixed = new Boxes(), movable = new Boxes();
  const gpu = rack.c === '--huawei' ? '#70aaff' : rack.c === '--amd' ? '#ef78aa' : '#87df90';
  cabinet(fixed, width, rack.h, units[units.length - 1]);
  units.forEach((unit, i) => {
    const batch = i === active ? movable : fixed;
    batch.owner = i;
    moduleBoxes(batch, unit, width, i === active, gpu);
  });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial({metalness: .18, roughness: .58});
  const body = fixed.mesh(geometry, material), tray = movable.mesh(geometry, material);
  const group = new THREE.Group();
  group.add(body, tray);
  const owner = (hit: THREE.Intersection) => hit.object === tray ? active : fixed.owners[hit.instanceId ?? -1] ?? -1;
  return {
    group, body, tray, width, owner,
    dispose(){
      body.dispose();
      tray.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
