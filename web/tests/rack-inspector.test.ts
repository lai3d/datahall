import {expect, it} from 'vitest';
import * as THREE from 'three';
import {CAT, CATALOG} from '../src/catalog.ts';
import {rackUnits} from '../src/rack-layout.ts';
import {buildRackModel} from '../src/rack-model.ts';
import {frameRack} from '../src/rack-view.ts';

const supported = CATALOG.filter(t => t.parts?.length);
it('numbers every documented unit from the top and leaves unsourced racks without a model', () => {
  for (const rack of CATALOG){
    const units = rackUnits(rack);
    if (!rack.parts){ expect(units).toEqual([]); continue; }
    expect(units.length).toBe(rack.parts.reduce((n, part) => n + part.n, 0));
    let top = rack.h;
    for (const {center, height} of units){
      expect(height).toBeGreaterThan(.03);
      expect(center + height / 2).toBeLessThanOrEqual(top + 1e-9);
      top = center - height / 2;
      expect(top).toBeGreaterThan(0);
    }
    for (const part of rack.parts){
      expect(units.filter(u => u.part === part).map(u => u.number)).toEqual(Array.from({length: part.n}, (_, i) => i + 1));
    }
    expect(units.reduce((n, u) => n + (u.part.gpus ?? 0), 0)).toBe(rack.gpus ?? 0);
    expect(units.reduce((n, u) => n + (u.part.ports ?? 0), 0)).toBe(rack.ports ?? 0);
  }
  const trays = rackUnits(CAT.gb300);
  expect(trays.slice(0, 7).map(u => u.part.kind)).toEqual(['tor', 'tor', 'power', 'power', 'power', 'power', 'compute']);
  expect(trays[15].number).toBe(10);
  expect(trays[16].part.kind).toBe('nvswitch');
  expect(trays[25].number).toBe(11);
});

it('keeps internal detail on the movable unit with two render batches and positive finite dimensions', () => {
  const matrix = new THREE.Matrix4();
  for (const rack of supported){
    const units = rackUnits(rack);
    for (const part of rack.parts!){
      const active = units.findIndex(u => u.part === part);
      const model = buildRackModel(rack, units, active);
      expect(model.group.children).toHaveLength(2);
      expect(model.width).toBe(rack.id === 'helios' ? 1.12 : .56);
      expect(model.tray.count).toBeGreaterThanOrEqual(part.ports ?? 1);
      for (const mesh of [model.body, model.tray]){
        expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
        for (let i = 0; i < mesh.count; i++){
          mesh.getMatrixAt(i, matrix);
          if (!(matrix.determinant() > 0)) throw new Error(rack.id + ' component ' + i);
        }
      }
      const body = new THREE.Box3().setFromObject(model.body);
      model.tray.position.z = .96;
      const tray = new THREE.Box3().setFromObject(model.tray);
      expect(tray.max.z).toBeGreaterThan(body.max.z + .85);
      model.dispose();
    }
  }
});

it('frames every corner in full and isolated modes at steep and edge-on camera angles', () => {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .05, 20);
  for (const rack of supported){
    const model = buildRackModel(rack, rackUnits(rack), 0);
    model.tray.position.z = .96;
    for (const part of [model.tray, model.group]){
      const bounds = new THREE.Box3().setFromObject(part);
      for (const aspect of [.65, 1, 1.8]) for (const [yaw, pitch] of [[38, 21], [90, 2], [-180, 82], [-40, 49]]){
        frameRack(camera, bounds, aspect, yaw, pitch);
        for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]){
          const p = new THREE.Vector3(x, y, z).project(camera);
          if (!p.toArray().every(n => Math.abs(n) < 1)) throw new Error(JSON.stringify({rack: rack.id, aspect, yaw, pitch, p}));
        }
      }
    }
    model.dispose();
  }
});

it('maps a ray hitting the face of a different tray back to its exact index', () => {
  const units = rackUnits(CAT.gb300), active = 6;
  const model = buildRackModel(CAT.gb300, units, active);
  model.tray.position.z = .96;
  model.group.updateMatrixWorld(true);
  for (let index = 0; index < units.length; index++){
    const ray = new THREE.Raycaster(new THREE.Vector3(0, units[index].center, 4), new THREE.Vector3(0, 0, -1));
    const first = ray.intersectObject(model.group)[0];
    expect(model.owner(first)).toBe(index);
  }
  model.dispose();
});
