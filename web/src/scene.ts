// three.js scene: floor grid, device models, supply links, selection box, placement preview, picking, render loop
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {FabricBundle, SwitchAnchor} from './fabric-links.ts';
import {clearFaces, faceMaps, sideMaps, switchSlotBand, METER_X} from './rack-faces.ts';
import {CAT} from './catalog.ts';
import {aisleRoom} from './aisle-room.ts';
import type {Pose} from './aisle.ts';
import {GRID, clamp, keyOf, centerX, newWidth, fits, occupiedCells} from './grid.ts';
import {toItem} from './edit.ts';
import {DEFAULT_FABRIC} from './fabric.ts';
import {supplyLoads} from './supply.ts';
import {state, isActive, inView} from './state.ts';
import type {PlacedItem} from './state.ts';
import type {FeedField, Item, Layout, Pos} from './types.ts';
import type {Loads} from './supply.ts';
import {METER_SEGMENTS, flowPositions, meterFor, pathLength, pointAlong} from './viz.ts';
import type {Meter, Vec} from './viz.ts';

const {GW, GD, CX, CZ} = GRID;
const css = (n: string): string => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const col = (n: string): THREE.Color => new THREE.Color(css(n));

// Set only after initScene
export let camera: THREE.PerspectiveCamera;
let renderer: THREE.WebGLRenderer, scene: THREE.Scene, itemRoot: THREE.Group;
let floor: THREE.Mesh | undefined, gridLines: THREE.LineSegments | undefined, linkObj: THREE.Group | undefined, outline: THREE.LineSegments | null = null;
type Ghost = THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
// Render on demand: a frame is drawn only when the scene changed (every exported mutator sets `dirty`), the camera moved,
// or something animates (a placement pop, or the powered-on glow and flow). An idle hall costs no GPU time, which matters
// for laptop batteries and for CI, where WebGL is software rendered
let dirty = true;
let aisle: ReturnType<typeof aisleRoom> | null = null;
const lastView = new THREE.Matrix4();
// Powering on turns the hall lights down so the racks' own lights and the flow along the links carry the picture:
// `ambience` runs from 0 (off) to 1 (on), turns the two lights down and fades the background, the floor and the grid lines toward NIGHT,
// the same in both themes (the dark theme starts closer to it)
const HEMI = .75 * Math.PI, SUN = .75 * Math.PI, AMBIENCE_MS = 600, NIGHT = new THREE.Color(0x0B1116);
let hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight;
let ambience = 0, hallColor = new THREE.Color(), gridColor = new THREE.Color(), floorColor = new THREE.Color();
function applyAmbience(){
  hemi.intensity = HEMI * (1 - .72 * ambience);
  sun.intensity = SUN * (1 - .8 * ambience);
  (scene.background as THREE.Color).lerpColors(hallColor, NIGHT, ambience);
  (floor?.material as THREE.MeshStandardMaterial | undefined)?.color.lerpColors(floorColor, NIGHT, .6 * ambience);
  (gridLines?.material as THREE.LineBasicMaterial | undefined)?.color.lerpColors(gridColor, NIGHT, .7 * ambience);
}
// Move the ambience toward the power state; returns whether it is still on its way. dt in ms, Infinity finishes it
function stepAmbience(dt: number): boolean{
  const target = state.powered ? 1 : 0;
  if (ambience === target) return false;
  const step = dt / AMBIENCE_MS;
  ambience = target > ambience ? Math.min(target, ambience + step) : Math.max(target, ambience - step);
  applyAmbience();
  return ambience !== target;
}
const ghosts: Ghost[] = [];   // Placement previews, one per cell during row placement
const ray = new THREE.Raycaster();
const FOV = 45;   // vertical field of view in degrees for landscape and square views

const cellPos = (x: number, z: number): THREE.Vector3 => new THREE.Vector3((x - (GW - 1) / 2) * CX, 0, (z - (GD - 1) / 2) * CZ);

export function initScene(stage: HTMLElement): HTMLCanvasElement{
  renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  stage.prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.layers.enable(1); // Only the editor sees selection outlines and placement previews.
  // Since three r155 lighting uses physical units; multiply intensity by π to match r128 brightness
  hemi = new THREE.HemisphereLight(0xffffff, 0x333333, HEMI);
  scene.add(hemi);
  sun = new THREE.DirectionalLight(0xffffff, SUN); sun.position.set(6, 14, 9);
  // Device shadows on the floor: the shadow camera covers the whole hall
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40});
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  itemRoot = new THREE.Group(); scene.add(itemRoot);
  buildHall();
  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1);
    // Portrait views (a phone with the panel folded away) keep the horizontal field of view of a square one, so the hall still fits across
    camera.fov = camera.aspect >= 1 ? FOV : Math.min(2 * Math.atan(Math.tan(FOV * Math.PI / 360) / camera.aspect) * 180 / Math.PI, 100);
    camera.updateProjectionMatrix();
    aisle?.resize(camera.aspect);
    dirty = true;
  };
  new ResizeObserver(resize).observe(stage);
  resize();
  return renderer.domElement;
}

function buildHall(){
  [floor, gridLines].forEach(o => { if (o) scene.remove(o); });
  hallColor = col('--hall'); gridColor = col('--grid'); floorColor = col('--floor');
  scene.background = hallColor.clone();
  floor = new THREE.Mesh(new THREE.PlaneGeometry(GW * CX + .6, GD * CZ + .6),
    new THREE.MeshStandardMaterial({color: floorColor.clone(), roughness: .95}));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const pts: THREE.Vector3[] = [], w = GW * CX / 2, d = GD * CZ / 2;
  for (let i = 0; i <= GW; i++){ const x = -w + i * CX; pts.push(new THREE.Vector3(x, .002, -d), new THREE.Vector3(x, .002, d)); }
  for (let j = 0; j <= GD; j++){ const z = -d + j * CZ; pts.push(new THREE.Vector3(-w, .002, z), new THREE.Vector3(w, .002, z)); }
  gridLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({color: gridColor.clone()}));
  scene.add(gridLines);
  applyAmbience();
}

function makeMesh(key: string, it: Item): THREE.Group{
  const t = CAT[it.type], h = t.h, g = new THREE.Group();
  const accent = col(t.c), rack = css('--rack'), w = CX * .92 * (it.widthCells ?? 1), d = CZ * .94;
  // Front panel drawn per device type (rack-faces.ts); its status lights glow in the accent color and follow the
  // power-on animation, so it doubles as the stripe material the render loop drives
  const front = faceMaps(t, w, {body: rack, accent: css(t.c)}), side = sideMaps(h, d, rack);
  const stripeMat = new THREE.MeshStandardMaterial({map: front.map, bumpMap: front.bumpMap, bumpScale: 2, emissive: accent,
    emissiveMap: front.emissiveMap, emissiveIntensity: .12, roughness: .5, metalness: .3});
  const sideMat = new THREE.MeshStandardMaterial({map: side.map, bumpMap: side.bumpMap, bumpScale: 2, roughness: .55, metalness: .35});
  const plainMat = new THREE.MeshStandardMaterial({color: col('--rack'), roughness: .55, metalness: .35});
  // Box faces: +x, -x, top, bottom, front (+z), back
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sideMat, sideMat.clone(), plainMat, plainMat.clone(), stripeMat, sideMat.clone()]);
  body.position.y = h / 2; body.castShadow = body.userData.castsShadow = true; g.add(body);
  // CDUs and RPPs show a load meter on the front: segments light from the bottom, set by setLoads
  const metered = !!(t.liqCool || t.dist);
  const offMat = metered ? new THREE.MeshStandardMaterial({color: col('--rack').lerp(col('--grid'), .08), roughness: .8}) : null;
  const litMat = metered ? new THREE.MeshStandardMaterial({color: accent, emissive: accent, emissiveIntensity: .12}) : null;
  const segments: THREE.Mesh[] = [];
  if (metered){
    // In the recess the front panel leaves for it, from 14% to 84% of the height
    const sGeo = new THREE.BoxGeometry(w * .26, .16, .02);
    for (let i = 0; i < METER_SEGMENTS; i++){
      const s = new THREE.Mesh(sGeo, offMat!);
      s.position.set((METER_X - .5) * w, h * .16 + .12 + i * (h * .66 - .24) / (METER_SEGMENTS - 1), CZ * .47 + .012);
      g.add(s); segments.push(s);
    }
  }
  if (t.liq || t.liqCool){
    const pipeMat = new THREE.MeshStandardMaterial({color: col('--coolant'), roughness: .3});
    [-.12, .12].forEach(dx => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, CZ * .8, 10), pipeMat);
      p.rotation.x = Math.PI / 2; p.position.set(dx, h + .05, 0); g.add(p);
    });
  }
  if (t.future){
    const tag = new THREE.Mesh(new THREE.BoxGeometry(w, .06, d),
      new THREE.MeshStandardMaterial({color: col('--warn')}));
    tag.position.y = h + .02; g.add(tag);
  }
  // Red cap shown when overloaded or unconnected, controlled by setAlerts
  const bad = col('--bad');
  const alert = new THREE.Mesh(new THREE.BoxGeometry(w, .08, d),
    new THREE.MeshStandardMaterial({color: bad, emissive: bad, emissiveIntensity: .45}));
  alert.position.y = h + (t.future ? .1 : .04);
  alert.visible = false;
  g.add(alert);
  g.position.copy(cellPos(centerX(it), it.z));
  g.userData = {key, stripeMat, glowMats: litMat ? [stripeMat, litMat] : [stripeMat], alert, accent, meter: metered ? {segments, offMat, litMat, state: meterFor(0, 0)} : null};
  g.traverse(o => o.userData.key = key);
  return g;
}

function addMesh(key: string, it: Item): THREE.Group{
  dirty = true;
  const mesh = makeMesh(key, it);
  itemRoot.add(mesh);
  return mesh;
}

export function placeItem(it: Item): void{
  if (!Object.hasOwn(CAT, it.type) || !fits(it, occupiedCells(state.items.values()), GRID)) return;
  const key = keyOf(it.x, it.z);
  state.items.set(key, {...it, mesh: addMesh(key, it)});
}

// Editor and article views use the same layout, including legacy footprints and manual feeds.
export function replaceLayout(p: Layout): void{
  state.items.forEach(removeMesh);
  state.items.clear();
  state.selected = null;
  state.utility = p.u;
  state.fabric = {...(p.fabric ?? DEFAULT_FABRIC)};
  for (const entry of p.list) placeItem(toItem(entry));
}
// Drag move: the device already has its new position and key in state; only move the model here
export function moveMesh(it: PlacedItem, key: string): void{
  dirty = true;
  it.mesh.position.copy(cellPos(centerX(it), it.z));
  it.mesh.traverse(o => o.userData.key = key);
}
export function removeMesh(it: PlacedItem): void{
  dirty = true;
  itemRoot.remove(it.mesh);
  it.mesh.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
}

// The roof entries mark the planned switch slots. Keep same-rack jumpers
// below the supply lines and stagger overhead bundles above both supply layers.
export function fabricTube({leaf, spine, count, trace}: FabricBundle): THREE.TubeGeometry{
  const anchor = ({x, z, slot}: SwitchAnchor) => {
    // Slots 1–4 use the original four corners. Slots 5–8 use a second pair of rows.
    const offset = slot % 2 === 1 ? -1 : 1, side = (slot - 1) % 4 >= 2 ? -1 : 1;
    return cellPos(x, z).add(new THREE.Vector3(.13 * offset * side, CAT.ib.h, (slot > 4 ? .42 : .2) * offset));
  };
  const a = anchor(leaf), b = anchor(spine);
  const local = leaf.x === spine.x && leaf.z === spine.z;
  const lane = ((leaf.z * GW + leaf.x) * 2 + leaf.slot + spine.slot * 3) % 8;
  const top = local ? CAT.ib.h + .35 : 3.42 + lane * .065;
  const u = a.clone().setY(top), v = b.clone().setY(top);
  const points = [a, u];
  // Follow the planner's row and column trays between racks. A jumper
  // within a single rack crosses directly between its two roof entries.
  if (!local && u.x !== v.x && u.z !== v.z) points.push(new THREE.Vector3(v.x, top, u.z));
  points.push(v, b);
  const curve = new THREE.CurvePath<THREE.Vector3>();
  let prev = a;
  for (let i = 1; i < points.length - 1; i++){
    const corner = points[i], before = points[i - 1], after = points[i + 1];
    const radius = Math.min(.22, corner.distanceTo(before) * .4, corner.distanceTo(after) * .4);
    const start = corner.clone().lerp(before, radius / corner.distanceTo(before));
    const end = corner.clone().lerp(after, radius / corner.distanceTo(after));
    curve.add(new THREE.LineCurve3(prev, start));
    curve.add(new THREE.QuadraticBezierCurve3(start, corner, end));
    prev = end;
  }
  curve.add(new THREE.LineCurve3(prev, b));
  const radius = (trace ? .024 : .013) + Math.log2(count) * .002;
  return new THREE.TubeGeometry(curve, Math.ceil(curve.getLength() * 12), radius, 6);
}

// The traced path stays still even with power off. A short jumper gets a single
// arrow. Longer runs get several, spaced by arc length in the offered direction.
export function traceArrows(path: THREE.Curve<THREE.Vector3>, reverse: boolean){
  const length = path.getLength();
  const n = Math.max(1, Math.floor(length / 1.3));
  return Array.from({length: n}, (_, i) => {
    const t = (i + .5) / n;
    const direction = path.getTangentAt(t).multiplyScalar(reverse ? -1 : 1);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const {x, y, z} = path.getPointAt(t);
    return new THREE.ConeGeometry(.083, .2, 12).applyQuaternion(rotation).translate(x, y, z);
  });
}

function traceMarkers(bundle: FabricBundle, tube: THREE.TubeGeometry): THREE.BufferGeometry[]{
  const path = tube.parameters.path;
  const markers: THREE.BufferGeometry[] = traceArrows(path, bundle.trace!.reverse);
  for (const [end, anchor] of [bundle.leaf, bundle.spine].entries()){
    const {x, y, z} = path.getPointAt(end);
    markers.push(new THREE.CylinderGeometry(.052, .078, .09, 12).translate(x, y + .045, z));
    const item = state.items.get(keyOf(anchor.x, anchor.z));
    const band = item && switchSlotBand(CAT[item.type], anchor.slot);
    if (!band) continue;
    const pos = cellPos(anchor.x, anchor.z);
    const front = pos.z + CZ * .47 + .01, w = CX * .84, edge = .014;
    for (const sign of [-1, 1]){
      markers.push(new THREE.BoxGeometry(w + edge, edge, .018).translate(pos.x, band.center + sign * band.height / 2, front));
      markers.push(new THREE.BoxGeometry(edge, band.height, .018).translate(pos.x + sign * w / 2, band.center, front));
    }
  }
  return markers;
}

const fabricMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
export function setFabricLinks(bundles: FabricBundle[]): void{
  if (!fabricMeshes.length && !bundles.length) return;
  dirty = true;
  for (const mesh of fabricMeshes.splice(0)){
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  // One draw call per color. Keep cables outside itemRoot so picking still
  // reaches the rack underneath, and independent of animated supply flows.
  const parts = new Map<string, THREE.BufferGeometry[]>();
  for (const bundle of bundles){
    const tint = bundle.trace?.overloaded ? '--bad' : bundle.degraded ? '--warn' : '--net';
    const tubes = parts.get(tint) ?? [];
    const tube = fabricTube(bundle);
    tubes.push(tube);
    if (bundle.trace) tubes.push(...traceMarkers(bundle, tube));
    parts.set(tint, tubes);
  }
  for (const [tint, tubes] of parts){
    const color = col(tint);
    if (state.powered) color.lerp(new THREE.Color(0xffffff), .24);
    const mesh = new THREE.Mesh(mergeGeometries(tubes), new THREE.MeshBasicMaterial({color}));
    tubes.forEach(tube => tube.dispose());
    fabricMeshes.push(mesh);
    scene.add(mesh);
  }
}

// Coolant and power links, same topology as the USD export (supplyLinks). Links to overloaded CDUs/RPPs are drawn red, manual assignments dashed
export function rebuildLinks(): void{
  dirty = true;
  if (linkObj){
    scene.remove(linkObj);
    linkObj.traverse(o => {
      if (!(o instanceof THREE.LineSegments || o instanceof THREE.Points)) return;
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
  }
  flows.length = 0;
  linkObj = new THREE.Group();
  const list = [...state.items].filter(([key, it]) => isActive(key, it)).map(([, it]) => it);
  const {supplies, links} = supplyLoads(list, CAT);
  const group = linkObj;
  const run = (field: FeedField, y: number, cssVar: string) => {
    const pts: Record<'ok' | 'bad' | 'okManual' | 'badManual', THREE.Vector3[]> = {ok: [], bad: [], okManual: [], badManual: []};
    const paths: {pts: Vec[]; color: THREE.Color}[] = [];
    list.forEach(it => {
      const source = links.get(it)?.[field]; if (!source) return;
      const A = cellPos(centerX(it), it.z), B = cellPos(source.x, source.z);
      const ha = CAT[it.type].h, hb = CAT[source.type].h;
      const want = it.feeds?.[field], manual = !!want && want[0] === source.x && want[1] === source.z;
      const overloaded = supplies.get(source)!.overloaded;
      pts[`${overloaded ? 'bad' : 'ok'}${manual ? 'Manual' : ''}` as const].push(
        A.clone().setY(ha), A.clone().setY(y), A.clone().setY(y), B.clone().setY(y), B.clone().setY(y), B.clone().setY(hb));
      // Flow runs from the supply device to the consumer
      paths.push({pts: [B.clone().setY(hb), B.clone().setY(y), A.clone().setY(y), A.clone().setY(ha)], color: col(overloaded ? '--bad' : cssVar).lerp(new THREE.Color(0xffffff), .3)});
    });
    if (paths.length) addFlow(group, paths);
    for (const [kind, p] of Object.entries(pts)){
      if (!p.length) continue;
      const bad = kind.startsWith('bad'), manual = kind.endsWith('Manual');
      // While flow dots run, lines step back so the dots read; without motion, powered lines are drawn bright instead
      const opts = {color: col(bad ? '--bad' : cssVar), transparent: true, opacity: bad ? .95 : flowing() ? .5 : state.powered ? .95 : manual ? .75 : .35};
      const m = manual ? new THREE.LineDashedMaterial({...opts, dashSize: .14, gapSize: .09}) : new THREE.LineBasicMaterial(opts);
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(p), m);
      if (manual) lines.computeLineDistances();
      group.add(lines);
    }
  };
  run('coolantSource', 2.85, '--coolant');
  run('powerFeed', 3.15, '--copper');
  scene.add(linkObj);
}

// Load meters on CDUs and RPPs: lit segments and color follow the nearest-assigned load (supply.ts). Devices left out of the
// calculation (failed, later phase) show an empty meter. Call before setDimmed: swapping materials resets the dimming cache
const LEVEL_COLOR = {ok: '', warn: '--warn', bad: '--bad'} as const;
export function setLoads(loads: Loads): void{
  dirty = true;
  const byKey = new Map([...loads.supplies].map(([it, s]) => [keyOf(it.x, it.z), s]));
  state.items.forEach((it, key) => {
    const {meter, accent} = it.mesh.userData;
    if (!meter) return;
    const s = byKey.get(key), next: Meter = s ? meterFor(s.loadKw, s.capacityKw) : meterFor(0, 0);
    if (next.lit === meter.state.lit && next.level === meter.state.level) return;
    meter.state = next;
    const c = LEVEL_COLOR[next.level] ? col(LEVEL_COLOR[next.level]) : accent;
    meter.litMat.color.copy(c); meter.litMat.emissive.copy(c);
    meter.segments.forEach((m: THREE.Mesh, i: number) => { m.material = i < next.lit ? meter.litMat : meter.offMat; });
    it.mesh.userData.opacity = undefined;
  });
}
export const meters = (): Record<string, Meter> => Object.fromEntries([...state.items].filter(([, it]) => it.mesh.userData.meter).map(([key, it]) => [key, it.mesh.userData.meter.state]));

// Flow dots along the links while powered: one Points object per supply kind, positions rewritten every frame by updateFlows
const FLOW_SPACING = .45, FLOW_SPEED = .7;   // meters between dots, meters per second
const flows: {points: THREE.Points; paths: {pts: Vec[]; length: number; count: number}[]}[] = [];
// Round dots: points are squares unless their texture cuts them
let dotTexture: THREE.CanvasTexture | null = null;
function dot(): THREE.CanvasTexture{
  if (dotTexture) return dotTexture;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  return dotTexture = new THREE.CanvasTexture(c);
}
function addFlow(group: THREE.Group, paths: {pts: Vec[]; color: THREE.Color}[]){
  const sized = paths.map(p => { const length = pathLength(p.pts); return {...p, length, count: flowPositions(length, FLOW_SPACING, 0).length}; });
  const total = sized.reduce((n, p) => n + p.count, 0);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3));
  const colors = new Float32Array(total * 3);
  let i = 0;
  sized.forEach(p => { for (let k = 0; k < p.count; k++, i++) colors.set([p.color.r, p.color.g, p.color.b], i * 3); });
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geom, new THREE.PointsMaterial({size: .15, map: dot(), alphaTest: .5, vertexColors: true, transparent: true, opacity: .95, depthWrite: false}));
  points.frustumCulled = false;
  group.add(points);
  flows.push({points, paths: sized});
}
const flowing = (): boolean => state.powered && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function updateFlows(now: number){
  const on = flowing();
  const travel = (now - state.powerStart) / 1000 * FLOW_SPEED;
  flows.forEach(({points, paths}) => {
    points.visible = on;
    if (!on) return;
    const pos = points.geometry.getAttribute('position') as THREE.BufferAttribute;
    let i = 0;
    paths.forEach(p => flowPositions(p.length, FLOW_SPACING, travel).forEach(s => { const v = pointAlong(p.pts, s); pos.setXYZ(i++, v.x, v.y, v.z); }));
    pos.needsUpdate = true;
  });
}
export const flowDots = (): number => flows.reduce((n, f) => n + (f.points.visible ? f.paths.reduce((m, p) => m + p.count, 0) : 0), 0);

// keys: devices that should show the red cap (overloaded CDUs/RPPs, unconnected devices)
export function setAlerts(keys: Set<string>): void{
  dirty = true;
  state.items.forEach((it, key) => { it.mesh.userData.alert.visible = keys.has(key); });
}

// Devices excluded from computation are drawn semi-transparent without shadows (red caps unaffected): failed facilities in the failure drill, and devices after the viewed phase (fainter)
export function setDimmed(): void{
  dirty = true;
  state.items.forEach((it, key) => {
    const opacity = !inView(it) ? .12 : state.failed.has(key) ? .25 : 1, g = it.mesh;
    if (g.userData.opacity === opacity) return;
    g.userData.opacity = opacity;
    const dim = opacity < 1;
    g.traverse(o => {
      if (!(o instanceof THREE.Mesh) || o === g.userData.alert) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) Object.assign(m, {transparent: dim, opacity, depthWrite: !dim, needsUpdate: true});
      o.castShadow = !dim && o.userData.castsShadow;
    });
  });
}

export function setOutline(): void{
  dirty = true;
  // Rebuilt on every selection change and on every cell a drag passes through, so the old one has to go
  if (outline){ scene.remove(outline); outline.geometry.dispose(); (Array.isArray(outline.material) ? outline.material : [outline.material]).forEach(m => m.dispose()); outline = null; }
  const it = state.selected && state.items.get(state.selected); if (!it) return;
  const h = CAT[it.type].h;
  outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(CX * .98 * (it.widthCells ?? 1), h + .1, CZ)),
    new THREE.LineBasicMaterial({color: col('--warn')}));
  outline.position.copy(cellPos(centerX(it), it.z)).setY((h + .1) / 2);
  outline.layers.set(1);
  scene.add(outline);
}

export const visibleGhosts = (): Pos[] => ghosts.filter(g => g.visible).map(g => ({x: +g.position.x.toFixed(2), z: +g.position.z.toFixed(2)}));
// cells: empty cells to preview; type: device type, empty hides all previews
export function setGhost(cells: Pos[], type: string | null): void{
  dirty = true;
  if (!type) cells = [];
  while (ghosts.length < cells.length){
    const g = new THREE.Mesh(new THREE.BoxGeometry(CX * .92, 1, CZ * .94),
      new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: .25, depthWrite: false}));
    g.layers.set(1);
    scene.add(g); ghosts.push(g);
  }
  ghosts.forEach((g, i) => {
    const c = cells[i];
    g.visible = !!c;
    if (!c) return;
    const t = CAT[type!], h = t.h;
    const widthCells = newWidth(type!);
    g.scale.set(widthCells, h, 1);
    g.material.color = col(t.c);
    g.position.copy(cellPos(centerX({...c, widthCells}), c.z)).setY(h / 2);
  });
}

// Theme switch: rebuild the floor and all devices from the new CSS variables
export function retheme(): void{
  dirty = true;
  buildHall();
  clearFaces();
  state.items.forEach((it, key) => { removeMesh(it); it.mesh = addMesh(key, it); });
  ghosts.splice(0).forEach(g => { scene.remove(g); g.geometry.dispose(); });
  rebuildLinks(); setOutline();
}

// Keep orbit controls on their original camera. Only the active view changes.
// The center ray names the same visible device as the reticle, including dimmed racks.
export function aimAisle(pose: Pose | null): string | null{
  dirty = true;
  if (!pose){
    if (aisle){ scene.remove(aisle.group); aisle.dispose(); aisle = null; }
    return null;
  }
  if (!aisle){
    aisle = aisleRoom();
    aisle.resize(camera.aspect);
    scene.add(aisle.group);
    applyPops(Infinity);
    itemRoot.updateMatrixWorld(true);
  }
  aisle.aim(pose);
  ray.setFromCamera(new THREE.Vector2(0, 0), aisle.camera);
  const hit = ray.intersectObjects(itemRoot.children, true).find(h => h.object.visible);
  return hit ? hit.object.userData.key as string : null;
}

function ndc(e: {clientX: number; clientY: number}): THREE.Vector2{
  const r = renderer.domElement.getBoundingClientRect();
  return new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
}
export function pickItem(e: PointerEvent): string | null{
  ray.setFromCamera(ndc(e), camera);
  const hit = ray.intersectObjects(itemRoot.children, true)[0];
  return hit ? hit.object.userData.key as string : null;
}
// Page coordinates (clientX/Y) of a cell center; y is the height above the floor
export function cellToScreen(x: number, z: number, y = 0): {x: number; y: number}{
  const v = cellPos(x, z).setY(y).project(camera);
  const r = renderer.domElement.getBoundingClientRect();
  return {x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height};
}
export function pickCell(e: PointerEvent): Pos | null{
  if (!floor) return null;
  ray.setFromCamera(ndc(e), camera);
  const hit = ray.intersectObject(floor)[0]; if (!hit) return null;
  const x = Math.round(hit.point.x / CX + (GW - 1) / 2), z = Math.round(hit.point.z / CZ + (GD - 1) / 2);
  return x >= 0 && x < GW && z >= 0 && z < GD ? {x, z} : null;
}

// Render one frame now: during browser automation the window is in the background and requestAnimationFrame may be paused
// Newly placed devices grow up from the floor for a moment, so a tap visibly lands (touch has no hover preview).
// renderOnce finishes them at once: it is used for snapshots and by tests while the render loop may be paused
const POP_MS = 220;
const pops = new Map<THREE.Group, number>();
export function popMesh(it: {mesh?: THREE.Group} | undefined): void{
  dirty = true;
  if (!it?.mesh || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  pops.set(it.mesh, performance.now());
  it.mesh.scale.y = .01;
}
function applyPops(now: number){
  pops.forEach((t0, m) => {
    const k = (now - t0) / POP_MS;
    if (k >= 1 || !m.parent){ m.scale.y = 1; pops.delete(m); }
    else m.scale.y = Math.max(.01, 1 - (1 - k) ** 3);
  });
}

export function renderOnce(): void{
  applyPops(Infinity);
  stepAmbience(Infinity);
  updateFlows(performance.now());
  const active = aisle?.camera ?? camera;
  active.updateMatrixWorld();
  renderer.render(scene, active);
}

// PNG of the 3D view at its current size. toBlob copies the canvas in the same task as the render, so the
// renderer does not need preserveDrawingBuffer
export function snapshotPng(): Promise<Blob | null>{
  renderOnce();
  return new Promise(resolve => renderer.domElement.toBlob(resolve, 'image/png'));
}

// The same frame as a PNG data URL, for embedding in the architecture report. toDataURL also has to run in the
// same task as the render; it returns 'data:,' when the canvas cannot be read
export function snapshotDataUrl(): string{
  renderOnce();
  const url = renderer.domElement.toDataURL('image/png');
  return url.startsWith('data:image/') ? url : '';
}

let lastAmbience = 0;
export function startLoop(): void{
  // Read the preference every frame, like the rest of the code, so turning it on takes effect without a reload
  const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  let last = performance.now();
  function frame(now: number){
    const reduce = reduceMq.matches;
    const fading = stepAmbience(reduce ? Infinity : now - last) || ambience !== lastAmbience;
    last = now; lastAmbience = ambience;
    state.items.forEach((it, key) => {
      const mats: THREE.MeshStandardMaterial[] = it.mesh.userData.glowMats;
      // Failed facilities and overloaded or unconnected devices do not light up
      if (!state.powered || !isActive(key, it) || it.mesh.userData.alert.visible){ mats.forEach(m => { m.emissiveIntensity = .12; }); return; }
      const delay = (Math.abs(it.x - GW / 2) + it.z) * 70;
      const t = (now - state.powerStart - delay) / 400;
      const on = reduce ? 1 : clamp(t, 0, 1);
      const k = .12 + on * (reduce ? 1.2 : 1.1 + .14 * Math.sin(now / 350 + it.x));
      mats.forEach(m => { m.emissiveIntensity = k; });
    });
    const animating = fading || pops.size > 0 || (state.powered && !reduce) || (state.powered && now - state.powerStart < 3000);
    const active = aisle?.camera ?? camera;
    active.updateMatrixWorld();
    const moved = !active.matrixWorld.equals(lastView);
    if (dirty || moved || animating){
      applyPops(now);
      updateFlows(now);
      renderer.render(scene, active);
      lastView.copy(active.matrixWorld);
      dirty = false;
    }
    requestAnimationFrame(frame);
  }
  // Render the first frame inside bootScene so startup can catch renderer failures before enabling edits.
  frame(last);
}
