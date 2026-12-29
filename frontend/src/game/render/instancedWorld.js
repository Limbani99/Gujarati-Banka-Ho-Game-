// Procedural GPU instancing (THREE.InstancedMesh) for dense, low-draw-call riverbanks:
// - Spectator crowd (bodies, heads, Gujarati pagdis, waving flags)
// - Shoreline fence posts & colorful festoon bunting flags
// - Bank trees, lush bushes, and tall reeds
// - Warm glowing riverfront lantern poles (emissive HDR bulbs reflected in water!)
// - Floating lily pads along the river edge

import * as THREE from 'three';
import { getRiverBounds } from '../collision';
import {
  WORLD_SCALE,
  LAYER_MAIN,
  LAYER_NO_REFLECT,
  seededRandom,
  setLayerRecursive,
} from './sceneConfig';

const KURTA_COLORS = [
  '#f97316', '#2563eb', '#16a34a', '#dc2626',
  '#9333ea', '#ca8a04', '#f1f5f9', '#0d9488',
];
const TURBAN_COLORS = [
  '#ea580c', '#dc2626', '#facc15', '#ec4899',
  '#f8fafc', '#0284c7', '#1e293b',
];
const FLAG_COLORS = ['#f97316', '#ef4444', '#10b981', '#facc15', '#ec4899'];
const FOLIAGE_COLORS = ['#2f6f3e', '#3a7d44', '#265934', '#4d7c3f', '#52734d'];

export function buildInstancedWorld(world, textures, preset) {
  const group = new THREE.Group();
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const waypoints = world.waypoints || [
    { y: world.height, cx: 180, width: 260 },
    { y: 0, cx: 180, width: 260 },
  ];
  const worldWidth = world.width || 360;
  const worldHeight = world.height || 2000;

  const startY = 85;
  const endY = Math.max(120, worldHeight - 50);

  const bankTopY = 0.42;
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // ---- 1. Spectator Crowd (InstancedMesh) ----
  const crowdStep = preset.crowdDensity >= 0.9 ? 46 : 74;
  const crowdData = [];
  let seedIdx = 1;

  for (let y = startY; y <= endY; y += crowdStep) {
    const perSide = preset.crowdDensity >= 0.9 ? 2 + (seededRandom(y * 1.7) > 0.45 ? 1 : 0) : 1 + (seededRandom(y * 1.7) > 0.55 ? 1 : 0);

    for (const side of [-1, 1]) {
      for (let c = 0; c < perSide; c++) {
        seedIdx++;
        const offsetPx = 22 + c * 19 + seededRandom(seedIdx * 7.9) * 14;
        const wy = y + (seededRandom(seedIdx * 3.1) - 0.5) * 20;
        const bLocal = getRiverBounds(waypoints, wy, worldWidth);
        const wx = side < 0 ? bLocal.leftBank - offsetPx : bLocal.rightBank + offsetPx;

        // Slight elevated embankment slope inland
        const inlandFactor = Math.max(0, (offsetPx - 28) / 80);
        const py = bankTopY + inlandFactor * 0.25;

        crowdData.push({
          x: wx * WORLD_SCALE,
          y: py,
          z: wy * WORLD_SCALE,
          side,
          scale: 0.88 + seededRandom(seedIdx * 5.4) * 0.24,
          phase: seedIdx * 1.37,
          kurta: KURTA_COLORS[Math.floor(seededRandom(seedIdx * 4.3) * KURTA_COLORS.length)],
          turban: TURBAN_COLORS[Math.floor(seededRandom(seedIdx * 2.1) * TURBAN_COLORS.length)],
          hasFlag: seededRandom(seedIdx * 9.7) > 0.68,
          flagColor: FLAG_COLORS[Math.floor(seededRandom(seedIdx * 6.3) * FLAG_COLORS.length)],
        });
      }
    }
  }

  const bodyGeo = trackGeo(new THREE.CapsuleGeometry(0.24, 0.48, 4, 8));
  const headGeo = trackGeo(new THREE.SphereGeometry(0.19, 8, 8));
  const turbanGeo = trackGeo(new THREE.TorusGeometry(0.17, 0.08, 6, 10));
  const flagPoleGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.025, 1.05, 5));
  const flagClothGeo = trackGeo(new THREE.PlaneGeometry(0.55, 0.34));

  const bodyMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 }));
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e6b28a', roughness: 0.72, metalness: 0.0 }));
  const turbanMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 }));
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c3416', roughness: 0.9, metalness: 0.0 }));
  const flagMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.0, side: THREE.DoubleSide }));

  const bodiesMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, crowdData.length);
  const headsMesh = new THREE.InstancedMesh(headGeo, skinMat, crowdData.length);
  const turbansMesh = new THREE.InstancedMesh(turbanGeo, turbanMat, crowdData.length);

  const flagItems = crowdData.filter((d) => d.hasFlag);
  const polesMesh = flagItems.length > 0 ? new THREE.InstancedMesh(flagPoleGeo, poleMat, flagItems.length) : null;
  const flagsMesh = flagItems.length > 0 ? new THREE.InstancedMesh(flagClothGeo, flagMat, flagItems.length) : null;

  for (let i = 0; i < crowdData.length; i++) {
    const p = crowdData[i];
    tmpColor.set(p.kurta);
    bodiesMesh.setColorAt(i, tmpColor);
    tmpColor.set(p.turban);
    turbansMesh.setColorAt(i, tmpColor);

    dummy.position.set(p.x, p.y + 0.48 * p.scale, p.z);
    dummy.rotation.set(0, p.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    bodiesMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, p.y + 1.04 * p.scale, p.z);
    dummy.updateMatrix();
    headsMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, p.y + 1.15 * p.scale, p.z);
    dummy.rotation.set(Math.PI * 0.48, 0, 0);
    dummy.updateMatrix();
    turbansMesh.setMatrixAt(i, dummy.matrix);
  }
  if (bodiesMesh.instanceColor) bodiesMesh.instanceColor.needsUpdate = true;
  if (turbansMesh.instanceColor) turbansMesh.instanceColor.needsUpdate = true;

  for (let i = 0; i < flagItems.length; i++) {
    const p = flagItems[i];
    tmpColor.set(p.flagColor);
    flagsMesh.setColorAt(i, tmpColor);

    dummy.position.set(p.x - p.side * 0.25, p.y + 1.05 * p.scale, p.z);
    dummy.rotation.set(0, 0, p.side * 0.24);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    polesMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x - p.side * 0.08, p.y + 1.42 * p.scale, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    flagsMesh.setMatrixAt(i, dummy.matrix);
  }
  if (flagsMesh && flagsMesh.instanceColor) flagsMesh.instanceColor.needsUpdate = true;

  bodiesMesh.castShadow = preset.shadows;
  bodiesMesh.receiveShadow = preset.shadows;
  setLayerRecursive(bodiesMesh, LAYER_NO_REFLECT);
  setLayerRecursive(headsMesh, LAYER_NO_REFLECT);
  setLayerRecursive(turbansMesh, LAYER_NO_REFLECT);
  group.add(bodiesMesh, headsMesh, turbansMesh);
  if (polesMesh && flagsMesh) {
    setLayerRecursive(polesMesh, LAYER_NO_REFLECT);
    setLayerRecursive(flagsMesh, LAYER_NO_REFLECT);
    group.add(polesMesh, flagsMesh);
  }

  // ---- 2. Shoreline Wooden Fence Posts & Bunting Flags ----
  const fenceStep = 44;
  const fencePositions = [];
  const buntingPositions = [];
  for (let y = 40; y <= worldHeight - 30; y += fenceStep) {
    const b = getRiverBounds(waypoints, y, worldWidth);
    const bNext = getRiverBounds(waypoints, y + fenceStep, worldWidth);
    for (const side of [-1, 1]) {
      const fx = (side < 0 ? b.leftBank - 14 : b.rightBank + 14) * WORLD_SCALE;
      fencePositions.push({ x: fx, z: y * WORLD_SCALE });
      if (y + fenceStep <= worldHeight - 30) {
        const fxNext = (side < 0 ? bNext.leftBank - 14 : bNext.rightBank + 14) * WORLD_SCALE;
        buntingPositions.push({
          x: (fx + fxNext) * 0.5,
          z: (y + fenceStep * 0.5) * WORLD_SCALE,
          color: FLAG_COLORS[Math.floor(y / fenceStep + (side > 0 ? 2 : 0)) % FLAG_COLORS.length],
        });
      }
    }
  }

  const fenceGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.72, 0.16));
  const fenceCapGeo = trackGeo(new THREE.SphereGeometry(0.11, 6, 6));
  const fenceMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    roughnessMap: textures.wood.roughnessMap,
    roughness: 0.9,
    metalness: 0.0,
  }));
  const capMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#e6b83f',
    roughness: 0.35,
    metalness: 0.78,
  }));
  const fencesMesh = new THREE.InstancedMesh(fenceGeo, fenceMat, fencePositions.length);
  const fenceCapsMesh = new THREE.InstancedMesh(fenceCapGeo, capMat, fencePositions.length);

  for (let i = 0; i < fencePositions.length; i++) {
    const fp = fencePositions[i];
    dummy.position.set(fp.x, bankTopY + 0.28, fp.z);
    dummy.rotation.set(0, seededRandom(i * 3.3) * 0.2, 0);
    dummy.scale.set(1, 0.92 + seededRandom(i * 7.1) * 0.16, 1);
    dummy.updateMatrix();
    fencesMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(fp.x, bankTopY + 0.68, fp.z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    fenceCapsMesh.setMatrixAt(i, dummy.matrix);
  }
  fencesMesh.castShadow = preset.shadows;
  setLayerRecursive(fencesMesh, LAYER_NO_REFLECT);
  setLayerRecursive(fenceCapsMesh, LAYER_NO_REFLECT);
  group.add(fencesMesh, fenceCapsMesh);

  if (buntingPositions.length > 0) {
    const bGeo = trackGeo(new THREE.ConeGeometry(0.18, 0.36, 3));
    const bMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.0 }));
    const buntingsMesh = new THREE.InstancedMesh(bGeo, bMat, buntingPositions.length);
    for (let i = 0; i < buntingPositions.length; i++) {
      const bp = buntingPositions[i];
      tmpColor.set(bp.color);
      buntingsMesh.setColorAt(i, tmpColor);
      dummy.position.set(bp.x, bankTopY + 0.48, bp.z);
      dummy.rotation.set(Math.PI, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      buntingsMesh.setMatrixAt(i, dummy.matrix);
    }
    if (buntingsMesh.instanceColor) buntingsMesh.instanceColor.needsUpdate = true;
    setLayerRecursive(buntingsMesh, LAYER_NO_REFLECT);
    group.add(buntingsMesh);
  }

  // ---- 3. Bank Trees & Lush Shrubs (LAYER_MAIN so they reflect in water!) ----
  const treeStep = preset.treeDensity >= 0.9 ? 110 : 180;
  const treeData = [];
  const bushData = [];
  let tSeed = 11;

  for (let y = 70; y <= worldHeight - 40; y += treeStep) {
    for (const side of [-1, 1]) {
      tSeed++;
      const wy = y + (seededRandom(tSeed * 4.7) - 0.5) * 45;
      const b = getRiverBounds(waypoints, wy, worldWidth);
      const offsetPx = 76 + seededRandom(tSeed * 9.3) * 90;
      const wx = side < 0 ? b.leftBank - offsetPx : b.rightBank + offsetPx;
      treeData.push({
        x: wx * WORLD_SCALE,
        z: wy * WORLD_SCALE,
        scale: 0.8 + seededRandom(tSeed * 2.9) * 0.65,
        rot: seededRandom(tSeed * 6.1) * Math.PI * 2,
        color: FOLIAGE_COLORS[Math.floor(seededRandom(tSeed * 3.7) * FOLIAGE_COLORS.length)],
      });

      // Paired lush bush closer inland
      bushData.push({
        x: (side < 0 ? b.leftBank - 48 - seededRandom(tSeed * 5.2) * 58 : b.rightBank + 48 + seededRandom(tSeed * 5.2) * 58) * WORLD_SCALE,
        z: (wy + (seededRandom(tSeed * 8.1) - 0.5) * 32) * WORLD_SCALE,
        scale: 0.65 + seededRandom(tSeed * 1.9) * 0.6,
        color: FOLIAGE_COLORS[Math.floor(seededRandom(tSeed * 7.3) * FOLIAGE_COLORS.length)],
      });
    }
  }

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.30, 2.8, 7));
  const crownGeo = trackGeo(new THREE.DodecahedronGeometry(1.18, 1));
  const crownTopGeo = trackGeo(new THREE.DodecahedronGeometry(0.84, 1));
  const bushGeo = trackGeo(new THREE.DodecahedronGeometry(0.62, 1));

  const trunkMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.wood.map,
    roughness: 0.92,
    metalness: 0.0,
    color: '#6b472c',
  }));
  const foliageMat = trackMat(new THREE.MeshStandardMaterial({
    roughness: 0.86,
    metalness: 0.0,
  }));

  const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeData.length);
  const crownsMesh = new THREE.InstancedMesh(crownGeo, foliageMat, treeData.length);
  const crownTopsMesh = new THREE.InstancedMesh(crownTopGeo, foliageMat, treeData.length);
  const bushesMesh = new THREE.InstancedMesh(bushGeo, foliageMat, bushData.length);

  for (let i = 0; i < treeData.length; i++) {
    const t = treeData[i];
    tmpColor.set(t.color);
    crownsMesh.setColorAt(i, tmpColor);
    crownTopsMesh.setColorAt(i, tmpColor.clone().multiplyScalar(1.15));

    dummy.position.set(t.x, bankTopY + 1.35 * t.scale, t.z);
    dummy.rotation.set(0, t.rot, (seededRandom(i * 2.2) - 0.5) * 0.08);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunksMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, bankTopY + 2.9 * t.scale, t.z);
    dummy.scale.set(t.scale * 1.05, t.scale * 0.85, t.scale * 1.05);
    dummy.updateMatrix();
    crownsMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x + 0.15, bankTopY + 3.65 * t.scale, t.z - 0.1);
    dummy.scale.setScalar(t.scale * 0.95);
    dummy.updateMatrix();
    crownTopsMesh.setMatrixAt(i, dummy.matrix);
  }
  if (crownsMesh.instanceColor) crownsMesh.instanceColor.needsUpdate = true;
  if (crownTopsMesh.instanceColor) crownTopsMesh.instanceColor.needsUpdate = true;

  for (let i = 0; i < bushData.length; i++) {
    const bs = bushData[i];
    tmpColor.set(bs.color);
    bushesMesh.setColorAt(i, tmpColor);
    dummy.position.set(bs.x, bankTopY + 0.25 * bs.scale, bs.z);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.set(bs.scale * 1.2, bs.scale * 0.72, bs.scale);
    dummy.updateMatrix();
    bushesMesh.setMatrixAt(i, dummy.matrix);
  }
  if (bushesMesh.instanceColor) bushesMesh.instanceColor.needsUpdate = true;

  trunksMesh.castShadow = preset.shadows;
  crownsMesh.castShadow = preset.shadows;
  trunksMesh.receiveShadow = preset.shadows;
  setLayerRecursive(trunksMesh, LAYER_MAIN);
  setLayerRecursive(crownsMesh, LAYER_MAIN);
  setLayerRecursive(crownTopsMesh, LAYER_MAIN);
  setLayerRecursive(bushesMesh, LAYER_NO_REFLECT);
  group.add(trunksMesh, crownsMesh, crownTopsMesh, bushesMesh);

  // ---- 4. Warm Riverfront Lantern Poles (HDR Emissive bulbs for bloom + water reflection!) ----
  const lanternStep = preset.id === 'high' ? 160 : 260;
  const lanternPositions = [];
  for (let y = 140; y <= worldHeight - 100; y += lanternStep) {
    const b = getRiverBounds(waypoints, y, worldWidth);
    for (const side of [-1, 1]) {
      const lx = (side < 0 ? b.leftBank - 20 : b.rightBank + 20) * WORLD_SCALE;
      lanternPositions.push({ x: lx, z: y * WORLD_SCALE });
    }
  }

  const lampPoleGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.09, 2.7, 6));
  const lampBulbGeo = trackGeo(new THREE.SphereGeometry(0.24, 10, 10));
  const lampCapGeo = trackGeo(new THREE.ConeGeometry(0.32, 0.22, 8));

  const lampPoleMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.metal.map,
    roughnessMap: textures.metal.roughnessMap,
    metalnessMap: textures.metal.metalnessMap,
    roughness: 0.45,
    metalness: 0.85,
  }));
  const lampBulbMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ffe8a8',
    emissive: '#ffaa3b',
    emissiveIntensity: 2.6,
    roughness: 0.15,
    metalness: 0.0,
    toneMapped: false,
  }));

  const lampPoles = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lanternPositions.length);
  const lampBulbs = new THREE.InstancedMesh(lampBulbGeo, lampBulbMat, lanternPositions.length);
  const lampCaps = new THREE.InstancedMesh(lampCapGeo, lampPoleMat, lanternPositions.length);

  for (let i = 0; i < lanternPositions.length; i++) {
    const lp = lanternPositions[i];
    dummy.position.set(lp.x, bankTopY + 1.35, lp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    lampPoles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x, bankTopY + 2.72, lp.z);
    dummy.updateMatrix();
    lampBulbs.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x, bankTopY + 3.0, lp.z);
    dummy.updateMatrix();
    lampCaps.setMatrixAt(i, dummy.matrix);
  }
  setLayerRecursive(lampPoles, LAYER_MAIN);
  setLayerRecursive(lampBulbs, LAYER_MAIN);
  setLayerRecursive(lampCaps, LAYER_MAIN);
  group.add(lampPoles, lampBulbs, lampCaps);

  // ---- 5. Floating Decorative Lily Pads ----
  const lilyCount = Math.max(8, Math.floor(worldHeight / 170));
  const lilyGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 10, 1, false, 0.35, Math.PI * 1.8));
  const lilyMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#22a855',
    roughness: 0.55,
    metalness: 0.0,
  }));
  const lilyMesh = new THREE.InstancedMesh(lilyGeo, lilyMat, lilyCount);
  for (let i = 0; i < lilyCount; i++) {
    const wy = 190 + (i / lilyCount) * (worldHeight - 360);
    const b = getRiverBounds(waypoints, wy, worldWidth);
    const side = i % 2 === 0 ? -1 : 1;
    const dist = Math.min(b.width * 0.36, 48 + seededRandom(i * 11.7) * 52);
    const wx = b.cx + side * dist;
    dummy.position.set(wx * WORLD_SCALE, 0.05, wy * WORLD_SCALE);
    dummy.rotation.set(0, seededRandom(i * 4.9) * Math.PI * 2, 0);
    dummy.scale.setScalar(0.75 + seededRandom(i * 2.3) * 0.55);
    dummy.updateMatrix();
    lilyMesh.setMatrixAt(i, dummy.matrix);
  }
  setLayerRecursive(lilyMesh, LAYER_NO_REFLECT);
  group.add(lilyMesh);

  // Fast batched cheering animation for visible crowd instances only
  const update = (time, cameraZ) => {
    const visMin = cameraZ - 42;
    const visMax = cameraZ + 28;
    let dirty = false;

    for (let i = 0; i < crowdData.length; i++) {
      const p = crowdData[i];
      if (p.z < visMin || p.z > visMax) continue;
      dirty = true;
      const bob = Math.sin(time * 4.6 + p.phase) * 0.11;

      dummy.position.set(p.x, p.y + (0.48 + bob) * p.scale, p.z);
      dummy.rotation.set(0, p.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      bodiesMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + (1.04 + bob) * p.scale, p.z);
      dummy.updateMatrix();
      headsMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + (1.15 + bob) * p.scale, p.z);
      dummy.rotation.set(Math.PI * 0.48, 0, 0);
      dummy.updateMatrix();
      turbansMesh.setMatrixAt(i, dummy.matrix);
    }

    if (dirty) {
      bodiesMesh.instanceMatrix.needsUpdate = true;
      headsMesh.instanceMatrix.needsUpdate = true;
      turbansMesh.instanceMatrix.needsUpdate = true;
    }

    if (flagsMesh) {
      let flagDirty = false;
      for (let i = 0; i < flagItems.length; i++) {
        const p = flagItems[i];
        if (p.z < visMin || p.z > visMax) continue;
        flagDirty = true;
        const sway = Math.sin(time * 5.2 + p.phase) * 0.22;
        dummy.position.set(p.x - p.side * 0.08, p.y + 1.42 * p.scale, p.z);
        dummy.rotation.set(0, sway * 1.4, sway * 0.35);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        flagsMesh.setMatrixAt(i, dummy.matrix);
      }
      if (flagDirty) flagsMesh.instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose?.());
  };

  return { group, update, dispose };
}
