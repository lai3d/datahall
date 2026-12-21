// A light enclosure for the first-person view only. The editor's floor,
// racks, links, shadows, lighting and power transitions stay in the same scene.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {CAT} from './catalog.ts';
import {GRID, equipmentName, occupiedCells, keyOf} from './grid.ts';
import {inView, state} from './state.ts';
import {HALF_X, HALF_Z, DEG, EYE, type Pose} from './aisle.ts';

// One texture and one draw call for the equipment IDs on every side. The
// markings match the floor plan and exports, even when a device spans two cells.
function nameplates(){
  const cols = 8, rows = Math.ceil(state.items.size / cols);
  const canvas = document.createElement('canvas');
  canvas.width = 192 * cols;
  canvas.height = 56 * rows;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!rows || !ctx) return null;
  const taken = occupiedCells(state.items.values());
  const faces: THREE.PlaneGeometry[] = [];
  let i = 0;
  for (const [key, item] of state.items){
    const col = i % cols, row = Math.floor(i++ / cols);
    ctx.save();
    ctx.translate(col * 192, row * 56);
    ctx.fillStyle = '#101923';
    ctx.fillRect(0, 0, 192, 56);
    ctx.fillStyle = !inView(item) ? '#849096' : state.failed.has(key) ? '#ff9d91' : '#a9efea';
    ctx.fillRect(5, 6, 182, 44);
    ctx.font = 'bold 37px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#10222e';
    ctx.fillText(equipmentName(item), 96, 41);
    ctx.restore();
    const {x, z} = item.mesh.position, y = CAT[item.type].h - .09;
    for (let side = 0; side < 4; side++){
      // Leave shared faces blank, even behind a translucent failed neighbor.
      let shift = 0;
      if (side % 2){
        const neighbor = side === 1 ? item.x + (item.widthCells ?? 1) : item.x - 1;
        if (taken.has(keyOf(neighbor, item.z))) continue;
      } else {
        const row = item.z + (side === 0 ? 1 : -1);
        const left = taken.has(keyOf(item.x, row));
        const right = item.widthCells === 2 ? taken.has(keyOf(item.x + 1, row)) : left;
        if (left && right) continue;
        if (left !== right) shift = left ? GRID.CX / 2 : -GRID.CX / 2;
      }
      const angle = side * Math.PI / 2;
      const offset = (side % 2 ? GRID.CX * .46 * (item.widthCells ?? 1) : GRID.CZ * .47) + .005;
      const face = new THREE.PlaneGeometry(.405, .118);
      const uv = face.getAttribute('uv');
      for (let v = 0; v < uv.count; v++)
        uv.setXY(v, (col + uv.getX(v)) / cols, (rows - row - 1 + uv.getY(v)) / rows);
      faces.push(face.rotateY(angle).translate(x + shift + Math.sin(angle) * offset, y, z + Math.cos(angle) * offset));
    }
  }
  if (!faces.length) return null;
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(mergeGeometries(faces), new THREE.MeshBasicMaterial({map}));
  faces.forEach(f => f.dispose());
  return {mesh, dispose(){ mesh.geometry.dispose(); mesh.material.dispose(); map.dispose(); }};
}

export function aisleRoom(){
  const camera = new THREE.PerspectiveCamera(70, 1, .04, 50);
  const group = new THREE.Group();
  const plates = nameplates();
  if (plates) group.add(plates.mesh);
  const fill = new THREE.DirectionalLight(0xd4ebff, 1.25);
  fill.position.set(-5, 3, 4);
  group.add(fill);
  const geometry = new THREE.BoxGeometry();
  const metal = new THREE.MeshStandardMaterial({roughness: .78});
  const strip = new THREE.MeshBasicMaterial();
  const solid: [THREE.Matrix4, string][] = [], lit: typeof solid = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, glow = false) =>
    (glow ? lit : solid).push([new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z), color]);

  // The highest cable runs are just under four metres. Keep the ceiling clear.
  const ceiling = 4.6, wall = '#8598a5', post = '#455769', base = '#253545';
  const width = 2 * HALF_X + .52, depth = 2 * HALF_Z + .52;
  box(0, ceiling, 0, width, .1, depth, post);
  for (const sign of [-1, 1]){
    for (const end of [true, false]){
      const length = end ? width : depth, cross = end ? depth : width;
      const panel = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, glow = false) => {
        const outside = (cross / 2 - z) * sign;
        if (end) box(x, y, outside, w, h, d, color, glow);
        else box(outside, y, x, d, h, w, color, glow);
      };
      panel(0, ceiling / 2, 0, length, ceiling, .08, wall);
      panel(0, .17, .05, length, .34, .05, base);
      panel(0, 1, .064, length, .09, .06, post);
      panel(0, 2.83, .06, length, .26, .064, post);
      panel(0, 2.83, .1, length, .028, .012, end ? '#8ce8ed' : '#ffd096', true);
      const count = Math.floor(length / 1.2);
      for (let i = 0; i <= count; i++){
        const x = (i - count / 2) * 1.2;
        panel(x, 2.3, .05, .026, ceiling, .024, post);
        if (i % 2 === 0){
          panel(x, 3.65, .06, .81, .54, .038, post);
          for (let j = -3; j <= 3; j++) panel(x, 3.65 + j * .064, .09, .74, .033, .04, base);
        }
      }
    }
  }
  for (let n = -5; n <= 5; n++) box(0, 4.49, n * 1.2, width, .14, .065, base);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++){
    box(i * 2.1, 4.38, j * 2.4, .34, .1, 2.16, base);
    for (const dx of [-.075, .075]) box(i * 2.1 + dx, 4.32, j * 2.4, .092, .025, 2, '#ecfbff', true);
  }

  function batch(data: typeof solid, material: THREE.Material){
    const mesh = new THREE.InstancedMesh(geometry, material, data.length);
    data.forEach(([matrix, color], i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, new THREE.Color(color)); });
    group.add(mesh);
    return mesh;
  }
  const walls = batch(solid, metal), lights = batch(lit, strip);
  return {
    group, camera,
    resize(aspect: number){
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    },
    aim(pose: Pose){
      camera.position.set(pose.x, EYE, pose.z);
      camera.rotation.set(pose.pitch * DEG, -pose.yaw * DEG, 0, 'YXZ');
      camera.updateMatrixWorld();
    },
    dispose(){
      plates?.dispose();
      walls.dispose();
      lights.dispose();
      geometry.dispose();
      metal.dispose();
      strip.dispose();
    },
  };
}
