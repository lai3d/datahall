// Loaded only for an open rack dialog. Render on change, with no animation loop.
import * as THREE from 'three';
import type {CatalogItem} from './types.ts';
import type {RackUnit} from './rack-layout.ts';
import {buildRackModel} from './rack-model.ts';

export interface RackViewState {active: number; pull: number; isolated: boolean}
const radians = Math.PI / 180;

// Keep the projected cabinet and the extended unit inside the canvas, including
// edge-on views of a double-width rack. A drag changes only the camera.
export function frameRack(camera: THREE.OrthographicCamera, bounds: THREE.Box3, aspect: number, yaw: number, pitch: number){
  const center = bounds.getCenter(new THREE.Vector3());
  const eye = new THREE.Vector3().setFromSphericalCoords(6, (90 - pitch) * radians, yaw * radians);
  camera.position.copy(center).add(eye);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  const size = bounds.clone().applyMatrix4(camera.matrixWorldInverse).getSize(new THREE.Vector3());
  const half = .55 * Math.max(size.y, size.x / aspect);
  camera.left = -half * aspect;
  camera.right = half * aspect;
  camera.top = half;
  camera.bottom = -half;
  camera.updateProjectionMatrix();
}

export function createRackView(canvas: HTMLCanvasElement, rack: CatalogItem, units: RackUnit[], pick: (index: number) => void){
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true, preserveDrawingBuffer: import.meta.env.MODE === 'e2e'});
  if (!context) throw new Error('WebGL 2 unavailable');
  const renderer = new THREE.WebGLRenderer({canvas, context, alpha: true, antialias: true});
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .05, 20);
  const key = new THREE.DirectionalLight(0xfff3dd, 2.5);
  const rim = new THREE.DirectionalLight(0x88caff, 2.1);
  key.position.set(3, 5, 4);
  rim.position.set(-4, 3, -2);
  scene.add(key, rim, new THREE.HemisphereLight(0xeaf8ff, 0x849db6, 1.8));
  let model: ReturnType<typeof buildRackModel> | undefined;
  let state: RackViewState = {active: -1, pull: 0, isolated: false};
  let yaw = 38, pitch = 21;
  const render = () => {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!model || !width || !height) return;
    const bounds = new THREE.Box3().setFromObject(model.tray);
    if (!state.isolated) bounds.expandByObject(model.body);
    frameRack(camera, bounds, width / height, yaw, pitch);
    renderer.render(scene, camera);
  };
  const resize = new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    render();
  });
  resize.observe(canvas);
  const reset = () => {
    const {part} = units[state.active];
    // Boards and power modules read best from above. Switches need a clear view of the front ports.
    const orbit = !state.isolated ? [38, 21] : part.gpus ? [24, 51] : part.psus ? [21, 31] : [11, 9];
    [yaw, pitch] = orbit;
  };
  const update = (next: RackViewState) => {
    if (!model || state.active !== next.active){
      if (model){ scene.remove(model.group); model.dispose(); }
      model = buildRackModel(rack, units, next.active);
      scene.add(model.group);
    }
    const changedMode = state.isolated !== next.isolated ||
      (next.isolated && units[state.active]?.part !== units[next.active].part);
    state = next;
    if (changedMode) reset();
    model.body.visible = !state.isolated;
    model.tray.position.z = state.isolated ? 0 : state.pull * .0096;
    render();
  };
  const orbit = (dx: number, dy: number) => {
    yaw = (yaw + dx) % 360;
    pitch = Math.min(82, Math.max(2, pitch + dy));
    render();
  };
  const hit = (x: number, y: number) => {
    if (!model || state.isolated) return;
    const rect = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(2 * (x - rect.left) / rect.width - 1, 1 - 2 * (y - rect.top) / rect.height), camera);
    const first = ray.intersectObject(model.group)[0];
    const index = first ? model.owner(first) : -1;
    if (index >= 0) pick(index);
  };
  return {update, hit, orbit, reset(){ reset(); render(); }, dispose(){
    resize.disconnect();
    model?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }};
}
