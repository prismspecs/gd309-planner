// GD309 studio planner — geometry comes from plan.json (or a tracer export).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

const STORE = 'studioBBK.plan';

async function loadPlan() {
  const cached = localStorage.getItem(STORE);
  if (cached) {
    try { return { ...JSON.parse(cached), _cached: true }; } catch { /* fall through */ }
  }
  const res = await fetch('plan.json', { cache: 'no-store' });
  return res.json();
}

const plan = await loadPlan();
const H = plan.ceiling ?? 3.0;
const pts = plan.footprint.map(([x, z]) => new THREE.Vector2(x, z));

// ---------- scene ----------
const canvas = document.getElementById('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ec7e8); // sunny sky

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 500);

// fit room bounds
const box = new THREE.Box2().setFromPoints(pts);
const size = new THREE.Vector2(); box.getSize(size);
const center2 = new THREE.Vector2(); box.getCenter(center2);
const target = new THREE.Vector3(center2.x, 1.0, center2.y);
const span = Math.max(size.x, size.y);

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.09;
orbit.target.copy(target);
orbit.maxPolarAngle = Math.PI / 2 + 0.32;
orbit.minDistance = 1.0;
orbit.maxDistance = span * 6;
orbit.update();

const walk = new PointerLockControls(camera, canvas);
let walking = false;

// ---------- lights ----------
scene.add(new THREE.HemisphereLight(0xd6e6f6, 0x55524a, 1.4)); // sunny
const sun = new THREE.DirectionalLight(0xfff3da, 3.0);
sun.position.set(center2.x + span, H * 4, center2.y + span);
sun.target.position.set(center2.x, 0, center2.y);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const c = sun.shadow.camera;
c.left = -span; c.right = span; c.top = span; c.bottom = -span; c.near = 0.5; c.far = span * 8;
scene.add(sun, sun.target);

// ---------- materials ----------
const matFloor = new THREE.MeshStandardMaterial({ color: 0x8c8c8a, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide });
const matWall = new THREE.MeshStandardMaterial({ color: 0xd8d6d1, roughness: 0.92, side: THREE.DoubleSide });
const matGlass = new THREE.MeshStandardMaterial({
  color: 0xcfe4f2, roughness: 0.06, metalness: 0.0,
  emissive: 0x2e3d47, emissiveIntensity: 0.4,
  transparent: true, opacity: 0.38, side: THREE.DoubleSide
});
const matAccent = new THREE.MeshStandardMaterial({ color: 0xc8a05a, roughness: 0.6 });

// ---------- floor + ceiling ----------
const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y)));
const floorGeo = new THREE.ShapeGeometry(shape);
floorGeo.rotateX(Math.PI / 2);           // shape XY -> XZ, normals up
const floor = new THREE.Mesh(floorGeo, matFloor);
floor.receiveShadow = true;
scene.add(floor);

const ceiling = new THREE.Mesh(floorGeo.clone(), new THREE.MeshStandardMaterial({ color: 0xeeece7, roughness: 0.95, side: THREE.DoubleSide }));
ceiling.position.y = H;
ceiling.visible = false;
ceiling.castShadow = false; // never blocks the sun, visible or not
scene.add(ceiling);

// reference grid: solid lines every 1 m, faint half-metre subdivisions
const gridGroup = new THREE.Group();
{
  const metre = [], half = [];
  const x0 = Math.floor(box.min.x), x1 = Math.ceil(box.max.x);
  const z0 = Math.floor(box.min.y), z1 = Math.ceil(box.max.y);
  const near = (v) => Math.abs(v - Math.round(v)) < 1e-6; // integer metre?
  for (let x = x0; x <= x1 + 1e-6; x += 0.5) (near(x) ? metre : half).push(x, 0, box.min.y, x, 0, box.max.y);
  for (let z = z0; z <= z1 + 1e-6; z += 0.5) (near(z) ? metre : half).push(box.min.x, 0, z, box.max.x, 0, z);
  const mk = (arr, color, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
    l.position.y = 0.004;
    return l;
  };
  gridGroup.add(mk(metre, 0x8a8a86, 0.38), mk(half, 0x6f6f6f, 0.14));
}
scene.add(gridGroup);

// ---------- walls ----------
const walls = [];
const wallGroups = new THREE.Group();
scene.add(wallGroups);
const T = 0.22; // wall thickness

// casement sashes: two leaves per window, hinged at the jambs; disable entirely
// for bare openings (default — "essentially no windows")
const matFrame = new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.55 });
const OPEN_ANGLE = THREE.MathUtils.degToRad(40);
const openableLeaves = []; // { group, closed, open }
let windowsEnabled = localStorage.getItem('studioBBK.windows') === 'on'; // default: off (bare holes)


function wallSegment(a, b, thickness, y0, y1, mat) {
  const dx = b.x - a.x, dz = b.y - a.y;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6 || y1 - y0 < 1e-6) return null;
  const geo = new THREE.BoxGeometry(len, y1 - y0, thickness);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((a.x + b.x) / 2, (y0 + y1) / 2, (a.y + b.y) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

for (let i = 0; i < pts.length; i++) {
  const a = pts[i];
  const b = pts[(i + 1) % pts.length];
  const dx = b.x - a.x, dz = b.y - a.y;
  const len = Math.hypot(dx, dz);
  const dir = new THREE.Vector2(dx / len, dz / len);
  // outward normal (CCW footprint assumed; flip if needed)
  const nrm = new THREE.Vector2(dir.y, -dir.x);

  const windows = (plan.windows || []).filter(w => w.wall === i);
  const door = plan.door && plan.door.wall === i ? plan.door : null;

  const group = new THREE.Group();
  const at = (u) => new THREE.Vector2(a.x + dir.x * u, a.y + dir.y * u);

  // solid runs between openings
  const openings = [
    ...windows.map(w => ({ u0: w.u0, u1: w.u1, kind: 'window', sill: w.sill ?? 0, top: w.top ?? H })),
    ...(door ? [{ u0: door.u0, u1: door.u0 + (door.width ?? 1.1), kind: 'door', sill: 0, top: door.top ?? 2.1 }] : [])
  ].sort((p, q) => p.u0 - q.u0);

  let cursor = 0;
  for (const o of openings) {
    if (o.u0 > cursor) {
      const m = wallSegment(at(cursor), at(o.u0), T, 0, H, matWall);
      if (m) group.add(m);
    }
    if (o.kind === 'window') {
      if (o.sill > 0) { const m = wallSegment(at(o.u0), at(o.u1), T, 0, o.sill, matWall); if (m) group.add(m); }
      if (o.top < H) { const m = wallSegment(at(o.u0), at(o.u1), T, o.top, H, matWall); if (m) group.add(m); }
      // two casement leaves hinged at the outer edges, opening into the room
      makeCasements(group, at, o, nrm);
    } else {
      if (o.top < H) { const m = wallSegment(at(o.u0), at(o.u1), T, o.top, H, matWall); if (m) group.add(m); }
    }
    cursor = Math.max(cursor, o.u1);
  }
  if (cursor < len) { const m = wallSegment(at(cursor), at(len), T, 0, H, matWall); if (m) group.add(m); }

  group.userData = { wallIndex: i, normal: nrm, mid: new THREE.Vector2((a.x + b.x) / 2, (a.y + b.y) / 2) };
  wallGroups.add(group);
  walls.push(group);
}

function makeCasements(group, at, o, nrm) {
  const w = (o.u1 - o.u0) / 2 - 0.02;
  const hgt = o.top - o.sill;
  const off = nrm.clone().multiplyScalar(T / 2 - 0.06);  // sash sits near the outer face
  const buildLeaf = (uHinge, mirrored) => {
    const hinge = at(uHinge);
    const g = new THREE.Group();
    g.position.set(hinge.x + off.x, 0, hinge.y + off.y);
    const wallAngle = -Math.atan2(
      at(uHinge + 0.1).y - at(uHinge - 0.1).y,
      at(uHinge + 0.1).x - at(uHinge - 0.1).x
    );
    const s = mirrored ? -1 : 1; // local +x direction of the leaf
    const add = (geo, x, y) => {
      const m = new THREE.Mesh(geo, matFrame);
      m.position.set(x, y, 0);
      m.castShadow = true;
      g.add(m);
    };
    add(new THREE.BoxGeometry(0.055, hgt, 0.06), s * 0.028, o.sill + hgt / 2);
    add(new THREE.BoxGeometry(0.055, hgt, 0.06), s * (w - 0.028), o.sill + hgt / 2);
    add(new THREE.BoxGeometry(w - 0.05, 0.05, 0.06), s * w / 2, o.top - 0.025);
    add(new THREE.BoxGeometry(w - 0.05, 0.07, 0.06), s * w / 2, o.sill + 0.035);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w - 0.11, hgt - 0.11, 0.014), matGlass);
    glass.position.set(s * w / 2, o.sill + hgt / 2, 0);
    g.add(glass);
    g.rotation.y = wallAngle;
    group.add(g);
    openableLeaves.push({ g, closed: wallAngle, open: wallAngle - s * OPEN_ANGLE, current: wallAngle });
  };
  buildLeaf(o.u0, false);
  buildLeaf(o.u1, true);
}

function setWindowsEnabled(on) {
  windowsEnabled = on;
  localStorage.setItem('studioBBK.windows', on ? 'on' : 'off');
  const btn = document.getElementById('btn-windows');
  for (const leaf of openableLeaves) leaf.g.visible = on;
  if (btn) btn.textContent = on ? 'Windows: on' : 'Windows: off';
}

// fixed elements: radiators under windows + column pilasters, read from plan.json
function wallBasis(wallIndex) {
  const a = pts[wallIndex];
  const b = pts[(wallIndex + 1) % pts.length];
  const dx = b.x - a.x, dz = b.y - a.y;
  const len = Math.hypot(dx, dz);
  const dir = new THREE.Vector2(dx / len, dz / len);
  const nrm = new THREE.Vector2(dir.y, -dir.x); // outward for CCW footprint
  const at = (u) => new THREE.Vector2(a.x + dir.x * u, a.y + dir.y * u);
  return { len, dir, nrm, at };
}

const matRadiator = new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.5, metalness: 0.15 });
const matColumn = new THREE.MeshStandardMaterial({ color: 0xd8d6d1, roughness: 0.92 });

for (const w of plan.windows || []) {
  if ((w.sill ?? 0) < 0.5) continue; // only floor-standing rads under band windows
  const { len, nrm, at } = wallBasis(w.wall);
  if (w.u1 > len) continue;
  const radW = w.u1 - w.u0 - 0.15;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(radW, 0.55, 0.13), matRadiator);
  const mid = at((w.u0 + w.u1) / 2);
  mesh.position.set(mid.x - nrm.x * (T / 2 + 0.07), 0.28, mid.y - nrm.y * (T / 2 + 0.07));
  mesh.rotation.y = -Math.atan2(nrm.y, nrm.x) - Math.PI / 2;
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

for (const col of plan.columns || []) {
  const { nrm, at } = wallBasis(col.wall);
  const a = at(col.u0), b = at(col.u1);
  const cx = (a.x + b.x) / 2, cz = (a.y + b.y) / 2;
  const segLen = Math.hypot(b.x - a.x, b.y - a.y);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(segLen, H, col.depth), matColumn);
  mesh.position.set(cx - nrm.x * (T / 2 + col.depth / 2), H / 2, cz - nrm.y * (T / 2 + col.depth / 2));
  mesh.rotation.y = -Math.atan2(nrm.y, nrm.x) - Math.PI / 2;
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

// ground outside so the windows look onto something
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400),
  new THREE.MeshStandardMaterial({ color: 0x6b675e, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.set(center2.x, -0.02, center2.y);
scene.add(ground);

// ---------- people-scale reference ----------
const figure = new THREE.Group();
{
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.9 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.74, 4, 12), bodyMat);
  torso.position.y = 1.08;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), bodyMat);
  head.position.y = 1.72;
  figure.add(torso, head);
}
figure.position.set(box.min.x + 0.8, 0, box.min.y + 0.8);
figure.traverse(o => { if (o.isMesh) o.castShadow = true; });
scene.add(figure);

// ---------- furniture ----------
const PRESETS = {
  table:   { w: 1.80, h: 0.75, d: 0.80, color: 0x8a6a44 },
  worktop: { w: 2.40, h: 0.90, d: 0.70, color: 0x7d6a52 },
  shelf:   { w: 1.00, h: 1.80, d: 0.35, color: 0x6a5a48 },
  desk:    { w: 1.40, h: 0.74, d: 0.70, color: 0x5c4d3d },
  sofa:    { w: 2.00, h: 0.80, d: 0.90, color: 0x4a5f72 },
  plant:   { w: 0.45, h: 0.85, d: 0.45, color: 0x3f5f3f },
  easel:   { w: 0.55, h: 1.70, d: 0.55, color: 0x8b7355 },
  saw:     { w: 1.20, h: 0.85, d: 0.80, color: 0x55595e }
};

const furniture = new THREE.Group();
scene.add(furniture);

// proposed (semi-permanent) stud walls — distinct warm accent so they read as "not building fabric"
const matPartition = new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.7 });
const partitions = new THREE.Group();
scene.add(partitions);

// snap a floor point to room walls (within 25 cm) or the 5 cm grid
function snapPoint(p) {
  const q = { x: Math.round(p.x / 0.05) * 0.05, z: Math.round(p.z / 0.05) * 0.05 };
  const cands = [
    { x: 0, z: q.z },                                  // west party wall
    { x: q.x, z: 0 },                                  // south facade
    { x: Math.min(q.x, 4.96), z: 7.07 },               // corridor wall
    (() => {                                           // diagonal facade
      const a = new THREE.Vector2(10.03, 0), b = new THREE.Vector2(5.67, 7.46);
      const ab = b.clone().sub(a), ap = new THREE.Vector2(p.x, p.z).sub(a);
      const t = Math.max(0, Math.min(1, ap.dot(ab) / ab.lengthSq()));
      return { x: a.x + ab.x * t, z: a.y + ab.y * t };
    })()
  ];
  let best = q, bestD = Infinity;
  for (const c of cands) {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d < 0.25 && d < bestD) { bestD = d; best = c; }
  }
  return best;
}

let wallMode = null; // null | { h, last }
const wallMarker = new THREE.Mesh(new THREE.SphereGeometry(0.06), matPartition);
wallMarker.name = 'wallMarker';
wallMarker.visible = false;
scene.add(wallMarker);
// rubber-band preview for the wall being drawn (unit box, scaled per segment)
const wallPreview = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 0.12),
  new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.7, transparent: true, opacity: 0.45 })
);
wallPreview.visible = false;
scene.add(wallPreview);

function addPartition(x1, z1, x2, z2, h) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  if (len < 0.1) return false;
  // endpoints must be inside the room or on a wall line (within 15 cm)
  for (const [px, pz] of [[x1, z1], [x2, z2]]) {
    if (!inFootprint(px, pz) && distToBoundary(px, pz) > 0.15) return false;
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.12), matPartition);
  mesh.position.set((x1 + x2) / 2, h / 2, (z1 + z2) / 2);
  mesh.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData = { kind: 'partition', w: len, d: 0.12 };
  pushUndo();
  partitions.add(mesh);
  select(mesh);
  save();
  return true;
}

function enterWallMode(h) {
  wallMode = { h, last: null };
  wallMarker.visible = false;
  wallPreview.visible = false;
  document.getElementById('hint').innerHTML = '<b>drawing walls</b> — click to place each segment… Enter/Esc to finish';
}

function exitWallMode() {
  wallMode = null;
  wallMarker.visible = false;
  wallPreview.visible = false;
  document.getElementById('hint').innerHTML = HINT_HTML;
}

// named layout configurations — areas verified against the traced polygon:
//   open: 56.5 m²
//   two:  ~28.3 m² each (partition on the half-area line z=3.095, 1.8 m passage at west)
const CONFIGS = {
  open: [],
  two: [
    { x: 5.01, z: 3.10, rot: 0, len: 6.42, h: 3.0 }
  ]
};

function applyConfig(name) {
  const cfg = CONFIGS[name];
  if (!cfg) return;
  pushUndo();
  partitions.clear();
  select(null);
  for (const w of cfg) partitions.add(buildPartitionMesh(w));
  save();
}

function addFurniture(type, x = center2.x, z = center2.y) {
  const p = PRESETS[type]; if (!p) return;
  pushUndo();
  const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.72, metalness: 0.05 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), mat);
  mesh.position.set(x, p.h / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData = { kind: 'furniture', type, w: p.w, h: p.h, d: p.d };
  furniture.add(mesh);
  select(mesh);
  save();
}

let selected = null;
const outline = new THREE.Box3Helper(new THREE.Box3(), 0xc8a05a);
outline.visible = false;
scene.add(outline);

// keep objects inside the room: all 4 footprint corners must stay in the plan polygon
const FP = plan.footprint.map(([x, z]) => ({ x, z }));
function inFootprint(x, z) {
  let inside = false;
  for (let i = 0, j = FP.length - 1; i < FP.length; j = i++) {
    const a = FP[i], b = FP[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
function distToBoundary(x, z) {
  let best = Infinity;
  for (let i = 0, j = FP.length - 1; i < FP.length; j = i++) {
    const a = FP[i], b = FP[j];
    const abx = b.x - a.x, abz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
    best = Math.min(best, Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t)));
  }
  return best;
}
function cornersInside(mesh, x, z, rot) {
  const hw = Math.max(0.01, mesh.userData.w / 2 - 0.015), hd = Math.max(0.01, mesh.userData.d / 2 - 0.015);
  const c = Math.cos(rot), s = Math.sin(rot);
  for (const [ux, uz] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
    if (!inFootprint(x + ux * c + uz * s, z - ux * s + uz * c)) return false;
  }
  return true;
}

function select(mesh) {
  selected = mesh;
  if (mesh) {
    outline.box.setFromObject(mesh);
    outline.visible = true;
  } else outline.visible = false;
}

function buildFurnitureMesh(it) {
  const p = PRESETS[it.type]; if (!p) return null;
  const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.72 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), mat);
  mesh.position.set(it.x, p.h / 2, it.z);
  mesh.rotation.y = it.rot || 0;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData = { kind: 'furniture', type: it.type, w: p.w, h: p.h, d: p.d };
  return mesh;
}

function buildPartitionMesh(w) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w.len, w.h, 0.12), matPartition);
  mesh.position.set(w.x, w.h / 2, w.z);
  mesh.rotation.y = w.rot || 0;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData = { kind: 'partition', w: w.len, d: 0.12 };
  return mesh;
}

// ---------- undo / redo ----------
function snapshot() {
  return {
    items: furniture.children.map(m => ({
      type: m.userData.type,
      x: +m.position.x.toFixed(3), z: +m.position.z.toFixed(3),
      rot: +m.rotation.y.toFixed(4)
    })),
    walls: partitions.children.map(m => ({
      x: +m.position.x.toFixed(3), z: +m.position.z.toFixed(3),
      rot: +m.rotation.y.toFixed(4), len: +m.geometry.parameters.width.toFixed(3),
      h: +m.geometry.parameters.height.toFixed(2)
    }))
  };
}
const undoStack = [], redoStack = [];
function pushUndo() {
  undoStack.push(JSON.stringify(snapshot()));
  if (undoStack.length > 60) undoStack.shift();
  redoStack.length = 0;
}
function applySnapshot(s) {
  furniture.clear(); partitions.clear(); select(null);
  for (const it of s.items) { const m = buildFurnitureMesh(it); if (m) furniture.add(m); }
  for (const w of s.walls) partitions.add(buildPartitionMesh(w));
  localStorage.setItem('studioBBK.items', JSON.stringify(s.items));
  localStorage.setItem('studioBBK.partitions', JSON.stringify(s.walls));
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(snapshot()));
  applySnapshot(JSON.parse(undoStack.pop()));
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(snapshot()));
  applySnapshot(JSON.parse(redoStack.pop()));
}

function save() {
  const s = snapshot();
  localStorage.setItem('studioBBK.items', JSON.stringify(s.items));
  localStorage.setItem('studioBBK.partitions', JSON.stringify(s.walls));
}

function restore() {
  try {
    const items = JSON.parse(localStorage.getItem('studioBBK.items') || '[]');
    for (const it of items) {
      const p = PRESETS[it.type]; if (!p) continue;
      const mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.72 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), mat);
      mesh.position.set(it.x, p.h / 2, it.z);
      mesh.rotation.y = it.rot || 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData = { kind: 'furniture', type: it.type, w: p.w, h: p.h, d: p.d };
      furniture.add(mesh);
    }
    const firstRun = localStorage.getItem('studioBBK.seed') !== 'v3';
    let walls;
    if (firstRun) {
      // green line repositioned: z=3.095 halves the floor area (28.24 | 28.24) if extended wall-to-wall;
      // actual wall stops 1.80 m short of the west wall -> passage by the door
      walls = [{ x: 5.01, z: 3.1, rot: 0, len: 6.42, h: 3.0 }];
      localStorage.setItem('studioBBK.partitions', JSON.stringify(walls));
      localStorage.setItem('studioBBK.seed', 'v3');
    } else {
      walls = JSON.parse(localStorage.getItem('studioBBK.partitions') || '[]');
    }
    for (const w of walls) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w.len, w.h, 0.12), matPartition);
      mesh.position.set(w.x, w.h / 2, w.z);
      mesh.rotation.y = w.rot || 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData = { kind: 'partition', w: w.len, d: 0.12 };
      partitions.add(mesh);
    }
  } catch { /* ignore corrupt state */ }
}

// ---------- picking / dragging ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();
let dragging = null, dragOffset = new THREE.Vector3();
let measuring = false, measureA = null;
const measureLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineDashedMaterial({ color: 0xc8a05a, dashSize: 0.12, gapSize: 0.08 })
);
measureLine.visible = false;
scene.add(measureLine);

function updateRay(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}

function pick(ev) {
  updateRay(ev);
  const hits = ray.intersectObjects([...furniture.children, ...partitions.children], false);
  return hits[0]?.object ?? null;
}

canvas.addEventListener('pointerdown', (ev) => {
  if (walking || ev.button !== 0) return;
  updateRay(ev);
  if (wallMode) {
    if (!ray.ray.intersectPlane(plane, hitPoint)) return;
    const p = snapPoint({ x: hitPoint.x, z: hitPoint.z });
    if (!wallMode.last) {
      wallMode.last = p;
      wallMarker.position.set(p.x, 0.06, p.z);
      wallMarker.visible = true;
      document.getElementById('hint').innerHTML = '<b>drawing walls</b> — click to place next segment… Enter to finish';
    } else {
      const ok = addPartition(wallMode.last.x, wallMode.last.z, p.x, p.z, wallMode.h);
      wallMode.last = ok ? p : wallMode.last; // chain continues from the placed end
    }
    return;
  }
  if (measuring) {
    if (ray.ray.intersectPlane(plane, hitPoint)) {
      if (!measureA) measureA = hitPoint.clone();
      else {
        const d = measureA.distanceTo(hitPoint);
        document.getElementById('measure-out').textContent = `${d.toFixed(2)} m`;
        measureLine.geometry.setFromPoints([measureA, hitPoint.clone()]);
        measureLine.computeLineDistances();
        measureLine.visible = true;
        measureA = null;
      }
    }
    return;
  }
  const obj = pick(ev);
  select(obj);
  if (obj) {
    pushUndo(); // dragged without moving? pointerup drops the no-op entry
    dragging = obj;
    orbit.enabled = false;
    canvas.setPointerCapture(ev.pointerId);
    if (ray.ray.intersectPlane(plane, hitPoint)) {
      dragOffset.set(obj.position.x - hitPoint.x, 0, obj.position.z - hitPoint.z);
    }
  }
});

canvas.addEventListener('pointermove', (ev) => {
  if (wallMode && wallMode.last) {
    updateRay(ev);
    if (ray.ray.intersectPlane(plane, hitPoint)) {
      const p = snapPoint({ x: hitPoint.x, z: hitPoint.z });
      const len = Math.hypot(p.x - wallMode.last.x, p.z - wallMode.last.z);
      if (len > 0.05) {
        wallPreview.scale.set(len, wallMode.h, 1);
        wallPreview.position.set((wallMode.last.x + p.x) / 2, wallMode.h / 2, (wallMode.last.z + p.z) / 2);
        wallPreview.rotation.y = -Math.atan2(p.z - wallMode.last.z, p.x - wallMode.last.x);
        wallPreview.visible = true;
      } else wallPreview.visible = false;
    }
    return;
  }
  if (!dragging) return;
  // re-project the CURRENT cursor, not the ray captured at pointerdown
  updateRay(ev);
  if (ray.ray.intersectPlane(plane, hitPoint)) {
    const nx = hitPoint.x + dragOffset.x, nz = hitPoint.z + dragOffset.z;
    if (cornersInside(dragging, nx, nz, dragging.rotation.y)) {
      dragging.position.x = nx;
      dragging.position.z = nz;
      outline.box.setFromObject(dragging);
    }
  }
});

addEventListener('pointerup', () => {
  if (dragging) {
    dragging = null; orbit.enabled = true; save();
    // click without movement: drop the no-op undo entry
    const s = JSON.stringify(snapshot());
    if (undoStack.length && undoStack[undoStack.length - 1] === s) undoStack.pop();
  }
});

addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && wallMode) { exitWallMode(); return; }
  if (ev.key === 'Enter' && wallMode) { exitWallMode(); return; }
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
    const k = ev.key.toLowerCase();
    if (k === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { ev.preventDefault(); redo(); return; }
  }
  if (walking && /^[wasd]$/i.test(ev.key)) { keys[ev.key.toLowerCase()] = true; return; }
  if (!selected) return;
  if (ev.key === 'r' || ev.key === 'R') {
    const nr = selected.rotation.y + (ev.shiftKey ? Math.PI / 12 : Math.PI / 36);
    if (cornersInside(selected, selected.position.x, selected.position.z, nr)) {
      pushUndo();
      selected.rotation.y = nr;
      outline.box.setFromObject(selected); save();
    }
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    pushUndo();
    (selected.parent || furniture).remove(selected); select(null); save();
  }
});
addEventListener('keyup', (ev) => { if (/^[wasd]$/i.test(ev.key)) keys[ev.key.toLowerCase()] = false; });

// ---------- walk mode ----------
const keys = { w: false, a: false, s: false, d: false };
walk.addEventListener('lock', () => { walking = true; orbit.enabled = false; });
walk.addEventListener('unlock', () => { walking = false; orbit.enabled = true; });
addEventListener('keydown', e => { if (e.code === 'Space' && walking) e.preventDefault(); });

// ---------- view presets ----------
const views = {
  orbit: () => { cutaway = false; ceiling.visible = false; setCam(span * 0.70, span * 0.62, span * 0.70); },
  interior: () => { cutaway = false; ceiling.visible = true; camera.position.set(0.7, 1.62, 6.4); orbit.target.set(6.5, 1.3, 1.8); orbit.update(); },
  top: () => { cutaway = false; ceiling.visible = false; camera.position.set(center2.x, span * 1.35, center2.y + 0.01); orbit.target.set(center2.x, 0, center2.y); orbit.update(); },
  cutaway: () => { cutaway = true; ceiling.visible = false; setCam(span * 0.70, span * 0.62, span * 0.70); }
};
let cutaway = true;

function setCam(dx, dy, dz) {
  camera.position.set(center2.x + dx, dy, center2.y + dz);
  orbit.target.copy(target);
  orbit.update();
}

// hide walls that sit between the camera and the room, but keep their SHADOWS:
// three's shadow pass skips objects the main camera can't see (it tests main-camera layers),
// so instead of hiding we swap in a material that writes nothing — invisible, still casting
const matHidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
function setWallHidden(w, hidden) {
  w.traverse(o => {
    if (!o.isMesh) return;
    if (hidden) {
      if (!o.userData._mat) o.userData._mat = o.material;
      o.material = matHidden;
    } else if (o.userData._mat) {
      o.material = o.userData._mat;
      delete o.userData._mat;
    }
  });
}
function updateCutaway() {
  if (!cutaway) { walls.forEach(w => setWallHidden(w, false)); return; }
  walls.forEach(w => {
    const camRel = new THREE.Vector2(camera.position.x - w.userData.mid.x, camera.position.z - w.userData.mid.y);
    setWallHidden(w, w.userData.normal.dot(camRel) > 0.001);
  });
}

const HINT_HTML = `
  <b>drag</b> empty space to orbit · <b>click</b> a piece to select · <b>drag</b> it to move ·
  <b>R</b> rotates (Shift = 15°) · <b>Del</b> removes · <b>Ctrl+Z</b> undo · <b>Esc</b> exits walk / cancels wall tool
`;
document.getElementById('hint').innerHTML = HINT_HTML;

// ---------- UI ----------
const ui = {
  'btn-orbit': views.orbit, 'btn-interior': views.interior, 'btn-top': views.top, 'btn-cutaway': views.cutaway,
  'btn-walk': () => walk.lock(),
  'btn-ceiling': () => { ceiling.visible = !ceiling.visible; },
  'btn-grid': () => { gridGroup.visible = !gridGroup.visible; },
  'btn-figure': () => { figure.visible = !figure.visible; },
  'btn-windows': () => setWindowsEnabled(!windowsEnabled),
  'btn-undo': () => undo(),
  'btn-redo': () => redo(),
  'btn-measure': () => { measuring = !measuring; measureA = null; measureLine.visible = false; document.getElementById('measure-out').textContent = '—'; },
  'btn-wall': () => { exitWallMode(); enterWallMode(3.0); },
  'btn-halfwall': () => { exitWallMode(); enterWallMode(1.2); },
  'cfg-open': () => applyConfig('open'),
  'cfg-two': () => applyConfig('two'),
  'btn-clear': () => { pushUndo(); furniture.clear(); select(null); save(); },
  'btn-reset-plan': () => { localStorage.removeItem(STORE); location.reload(); }
};
for (const [id, fn] of Object.entries(ui)) {
  document.getElementById(id)?.addEventListener('click', fn);
}
document.querySelectorAll('[data-add]').forEach(btn => {
  btn.addEventListener('click', () => addFurniture(btn.dataset.add));
});

// provenance banner
const prov = document.getElementById('provenance');
if (prov) {
  const dist = plan.provenance || '';
  prov.textContent = (plan._cached ? 'Footprint: traced locally (browser). ' : '') + dist;
  prov.dataset.state = /PLACEHOLDER/i.test(dist) && !plan._cached ? 'placeholder' : 'ok';
}

document.getElementById('title').textContent = `${plan.name} — ${plan.floorArea ?? '?'} m²`;
document.getElementById('subtitle').textContent = plan.subtitle || '';

// ---------- loop ----------
const clock = new THREE.Clock();
function tick() {
  requestAnimationFrame(tick);
  const dt = clock.getDelta();

  if (walking) {
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const v = 2.4 * dt;
    if (keys.w) camera.position.addScaledVector(dir, v);
    if (keys.s) camera.position.addScaledVector(dir, -v);
    if (keys.a) camera.position.addScaledVector(side, v);
    if (keys.d) camera.position.addScaledVector(side, -v);
    camera.position.y = 1.62;
  } else {
    orbit.update();
  }
  updateCutaway();
  // casement sashes spring toward their target angle
  for (const leaf of openableLeaves) {
    leaf.current += (leaf.open - leaf.current) * Math.min(1, dt * 5);
    leaf.g.rotation.y = leaf.current;
  }
  if (selected) outline.box.setFromObject(selected);
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

restore();
views.cutaway();
setWindowsEnabled(windowsEnabled);
tick();

// expose for smoke tests
window.__studio = { scene, camera, renderer, plan, furniture, addFurniture, views, orbit, figure,
  state: () => ({
    wallMode: !!wallMode, last: wallMode?.last ?? null,
    marker: !!scene.getObjectByName('wallMarker')?.visible,
    rayO: ray.ray.origin.toArray().map(v => +v.toFixed(2)),
    rayD: ray.ray.direction.toArray().map(v => +v.toFixed(2)),
    measuring
  }) };
