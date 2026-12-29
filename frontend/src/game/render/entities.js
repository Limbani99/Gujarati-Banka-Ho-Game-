// Hero 3D entities builder:
// - Riverbed, curved water ribbon, wet sandy banks, grass terrain & distant hills
// - Player Raft (3D timber deck + supplied artist-boat.png + emissive puff flash)
// - Concert Stages (obs.type === 'rock') with velvet dais, metallic speakers, chrome mic, HDR bulbs & light cones
// - Dharal Moving Boat (obs.type === 'log') with rose-gold emissive rim & supplied wife.png
// - Gaman Toran Gates (obs.type === 'gate') with pillar 1/2 portraits, flags & celebration glow
// - Desi Tea Stall Pier & Finish Zone beacon
// - Instanced bridge for ParticleSystem (puff clouds, water ripples, confetti)

import * as THREE from 'three';
import { getRiverBounds } from '../collision';
import {
  WORLD_SCALE,
  PALETTE,
  LAYER_MAIN,
  LAYER_NO_REFLECT,
  setLayerRecursive,
} from './sceneConfig';
import { createVolumetricConeMesh } from './shaders/volumetricShader';

const TEXTURE_CACHE = new Map();
const TEXTURE_LOADER = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;

function loadAvatarTexture(url, maxAnisotropy = 8) {
  if (!TEXTURE_LOADER) return null;
  const aniso = Math.max(4, maxAnisotropy || 8);
  if (TEXTURE_CACHE.has(url)) {
    const cached = TEXTURE_CACHE.get(url);
    cached.anisotropy = Math.max(cached.anisotropy || 1, aniso);
    return cached;
  }
  const tex = TEXTURE_LOADER.load(url, (loaded) => {
    loaded.colorSpace = THREE.SRGBColorSpace;
    loaded.minFilter = THREE.LinearMipmapLinearFilter;
    loaded.magFilter = THREE.LinearFilter;
    loaded.anisotropy = aniso;
    loaded.needsUpdate = true;
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = aniso;
  TEXTURE_CACHE.set(url, tex);
  return tex;
}

export function buildRiverTerrain(world, textures, waterMaterial, preset) {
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
  const step = 28;

  const ySamples = [];
  for (let y = -180; y <= worldHeight + 180; y += step) {
    ySamples.push(y);
  }
  if (ySamples[ySamples.length - 1] < worldHeight + 180) {
    ySamples.push(worldHeight + 180);
  }

  // Helper to build indexed ribbon mesh from row generator
  const makeRibbon = (cols, getPoint, getUv) => {
    const rows = ySamples.length;
    const verts = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const indices = [];

    for (let r = 0; r < rows; r++) {
      const yWorld = ySamples[r];
      const clampedY = Math.max(0, Math.min(worldHeight, yWorld));
      const b = getRiverBounds(waypoints, clampedY, worldWidth);
      for (let c = 0; c < cols; c++) {
        const vi = r * cols + c;
        const p = getPoint(b, yWorld, c, r);
        verts[vi * 3] = p[0];
        verts[vi * 3 + 1] = p[1];
        verts[vi * 3 + 2] = p[2];
        const uv = getUv(b, yWorld, c, r);
        uvs[vi * 2] = uv[0];
        uvs[vi * 2 + 1] = uv[1];
      }
      if (r < rows - 1) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c;
          const bIdx = a + 1;
          const d = (r + 1) * cols + c;
          const e = d + 1;
          indices.push(a, d, bIdx, bIdx, d, e);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return trackGeo(geo);
  };

  // 1. Reflective Water Surface (LAYER_NO_REFLECT so water never self-reflects)
  const waterGeo = makeRibbon(
    2,
    (b, y, c) => [(c === 0 ? b.leftBank : b.rightBank) * WORLD_SCALE, 0, y * WORLD_SCALE],
    (_b, y, c) => [c, (y * WORLD_SCALE) / 10]
  );
  const waterMesh = new THREE.Mesh(waterGeo, waterMaterial);
  waterMesh.receiveShadow = false;
  setLayerRecursive(waterMesh, LAYER_NO_REFLECT);
  group.add(waterMesh);

  // 2. Sandy Sloping Shorelines (Left & Right)
  const sandMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.sand.map,
    normalMap: textures.sand.normalMap,
    roughnessMap: textures.sand.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
  }));
  const bankTopY = 0.42;

  const leftSandGeo = makeRibbon(
    2,
    (b, y, c) => [
      (c === 0 ? b.leftBank - 22 : b.leftBank + 4) * WORLD_SCALE,
      c === 0 ? bankTopY : -0.22,
      y * WORLD_SCALE,
    ],
    (_b, y, c) => [c, (y * WORLD_SCALE) / 6]
  );
  const rightSandGeo = makeRibbon(
    2,
    (b, y, c) => [
      (c === 0 ? b.rightBank - 4 : b.rightBank + 22) * WORLD_SCALE,
      c === 0 ? -0.22 : bankTopY,
      y * WORLD_SCALE,
    ],
    (_b, y, c) => [c, (y * WORLD_SCALE) / 6]
  );
  const leftSand = new THREE.Mesh(leftSandGeo, sandMat);
  const rightSand = new THREE.Mesh(rightSandGeo, sandMat);
  leftSand.receiveShadow = preset.shadows;
  rightSand.receiveShadow = preset.shadows;
  setLayerRecursive(leftSand, LAYER_MAIN);
  setLayerRecursive(rightSand, LAYER_MAIN);
  group.add(leftSand, rightSand);

  // 3. Elevated Grass Riverbanks extending far beyond viewport
  const grassMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.grass.map,
    normalMap: textures.grass.normalMap,
    roughnessMap: textures.grass.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
  }));

  const leftGrassGeo = makeRibbon(
    3,
    (b, y, c) => {
      const z = y * WORLD_SCALE;
      const hill = c === 0 ? 2.2 + Math.sin(z * 0.14) * 0.9 : c === 1 ? bankTopY + 0.18 : bankTopY;
      const wx = c === 0 ? b.leftBank - 460 : c === 1 ? b.leftBank - 140 : b.leftBank - 20;
      return [wx * WORLD_SCALE, hill, z];
    },
    (_b, y, c) => [c * 3.5, (y * WORLD_SCALE) / 14]
  );
  const rightGrassGeo = makeRibbon(
    3,
    (b, y, c) => {
      const z = y * WORLD_SCALE;
      const hill = c === 2 ? 2.2 + Math.cos(z * 0.12) * 0.9 : c === 1 ? bankTopY + 0.18 : bankTopY;
      const wx = c === 0 ? b.rightBank + 20 : c === 1 ? b.rightBank + 140 : b.rightBank + 460;
      return [wx * WORLD_SCALE, hill, z];
    },
    (_b, y, c) => [c * 3.5, (y * WORLD_SCALE) / 14]
  );
  const leftGrass = new THREE.Mesh(leftGrassGeo, grassMat);
  const rightGrass = new THREE.Mesh(rightGrassGeo, grassMat);
  leftGrass.receiveShadow = preset.shadows;
  rightGrass.receiveShadow = preset.shadows;
  setLayerRecursive(leftGrass, LAYER_MAIN);
  setLayerRecursive(rightGrass, LAYER_MAIN);
  group.add(leftGrass, rightGrass);

  // 4. Distant misty upstream hills framing the horizon behind the Tea Stall
  const hillMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#213a3f',
    roughness: 0.95,
    metalness: 0.0,
  }));
  for (let i = 0; i < 6; i++) {
    const hGeo = trackGeo(new THREE.SphereGeometry(7 + (i % 3) * 3, 14, 10));
    const hill = new THREE.Mesh(hGeo, hillMat);
    hill.position.set(-14 + i * 9.5, -1.2 + (i % 2) * 1.4, -22 - (i % 3) * 6);
    hill.scale.set(1.5, 0.55, 0.8);
    setLayerRecursive(hill, LAYER_MAIN);
    group.add(hill);
  }

  return {
    group,
    waterMesh,
    dispose: () => disposables.forEach((d) => d.dispose?.()),
  };
}

export function buildTeaStallAndFinish(world, textures, preset) {
  const group = new THREE.Group();
  const disposables = [];
  const volumetricMats = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const fx = (world.finishX || 180) * WORLD_SCALE;
  const fy = (world.finishY || 130) * WORLD_SCALE;
  const fr = (world.finishRadius || 46) * WORLD_SCALE;

  // Finish Line Glowing Ribbon across river
  const bFinish = getRiverBounds(world.waypoints, world.finishY || 130, world.width);
  const lineW = bFinish.width * WORLD_SCALE;
  const finishLineGeo = trackGeo(new THREE.PlaneGeometry(lineW, 0.28));
  const finishLineMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#fde047',
    emissive: '#facc15',
    emissiveIntensity: 1.9,
    roughness: 0.3,
    toneMapped: false,
  }));
  const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
  finishLine.rotation.x = -Math.PI / 2;
  finishLine.position.set(bFinish.cx * WORLD_SCALE, 0.08, fy);
  setLayerRecursive(finishLine, LAYER_NO_REFLECT);
  group.add(finishLine);

  // Finish Zone Glowing Ring
  const ringGeo = trackGeo(new THREE.RingGeometry(fr * 0.88, fr, 40));
  const ringMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#ffbe2e',
    emissiveIntensity: 2.0,
    side: THREE.DoubleSide,
    toneMapped: false,
  }));
  const finishRing = new THREE.Mesh(ringGeo, ringMat);
  finishRing.rotation.x = -Math.PI / 2;
  finishRing.position.set(fx, 0.1, fy);
  setLayerRecursive(finishRing, LAYER_NO_REFLECT);
  group.add(finishRing);

  // Checkered Finish Flag
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 8));
  const poleMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.metal.map,
    metalness: 0.9,
    roughness: 0.25,
  }));
  const flagPole = new THREE.Mesh(poleGeo, poleMat);
  flagPole.position.set(fx - 0.8, 1.6, fy);
  flagPole.castShadow = preset.shadows;
  group.add(flagPole);

  const bannerGeo = trackGeo(new THREE.PlaneGeometry(1.9, 1.0, 6, 1));
  const bannerMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.checkerBanner,
    roughness: 0.65,
    side: THREE.DoubleSide,
  }));
  const flagBanner = new THREE.Mesh(bannerGeo, bannerMat);
  flagBanner.position.set(fx + 0.18, 2.7, fy);
  group.add(flagBanner);

  // Subtle volumetric finish beacon shaft (High quality)
  if (preset.volumetrics) {
    const beacon = createVolumetricConeMesh(fr * 0.55, fr * 0.95, 11, PALETTE.finishGold, 0.18, true);
    beacon.position.set(fx, 5.5, fy);
    setLayerRecursive(beacon, LAYER_NO_REFLECT);
    volumetricMats.push(beacon.material);
    group.add(beacon);
  }

  // ---- Desi Tea Stall Pier at Riverhead ----
  const stallYWorld = Math.max(38, Math.min(65, (world.finishY || 130) - 75));
  const bStall = getRiverBounds(world.waypoints, stallYWorld, world.width);
  const sx = bStall.cx * WORLD_SCALE;
  const sz = stallYWorld * WORLD_SCALE;
  const stallGroup = new THREE.Group();
  stallGroup.position.set(sx, 0, sz);

  const woodMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    roughnessMap: textures.wood.roughnessMap,
    roughness: 0.85,
    metalness: 0.0,
  }));
  const metalMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.metal.map,
    normalMap: textures.metal.normalMap,
    roughnessMap: textures.metal.roughnessMap,
    metalnessMap: textures.metal.metalnessMap,
    metalness: 0.92,
    roughness: 0.22,
  }));
  const awningMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.awning.map,
    normalMap: textures.awning.normalMap,
    roughnessMap: textures.awning.roughnessMap,
    roughness: 0.82,
    side: THREE.DoubleSide,
  }));

  // Pier Deck & Support Pilings
  const dockW = Math.min(bStall.width * 0.88, 230) * WORLD_SCALE;
  const dockDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(dockW, 0.36, 2.2)), woodMat);
  dockDeck.position.set(0, 0.42, 0.4);
  dockDeck.castShadow = preset.shadows;
  dockDeck.receiveShadow = preset.shadows;
  stallGroup.add(dockDeck);

  for (let i = 0; i < 5; i++) {
    const px = -dockW * 0.42 + (i * dockW * 0.84) / 4;
    const piling = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.4, 8)), woodMat);
    piling.position.set(px, -0.08, 1.2);
    stallGroup.add(piling);
  }

  // Counter body & smooth zinc/marble slab
  const counter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 1.5, 1.5)), woodMat);
  counter.position.set(0, 1.35, -0.1);
  counter.castShadow = preset.shadows;
  stallGroup.add(counter);

  const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.0, 0.16, 1.8)), metalMat);
  slab.position.set(0, 2.15, -0.1);
  stallGroup.add(slab);

  // Crisp readable signboard ("DESI TEA STALL") — un-bloomed so letters stay razor-sharp
  const signMat = trackMat(new THREE.MeshBasicMaterial({
    map: textures.teaSign,
    color: '#ffffff',
    fog: false,
    toneMapped: true,
  }));
  const signBoard = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.8, 1.05)), signMat);
  signBoard.position.set(0, 1.38, 0.68);
  stallGroup.add(signBoard);

  // Canopy Poles & Striped Awning Roof
  for (const px of [-2.85, 2.85]) {
    const cPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 3.3, 8)), woodMat);
    cPole.position.set(px, 2.25, 0.55);
    cPole.castShadow = preset.shadows;
    stallGroup.add(cPole);
  }
  const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.12, 2.8)), awningMat);
  awning.position.set(0, 3.9, 0.05);
  awning.rotation.x = 0.24;
  awning.castShadow = preset.shadows;
  stallGroup.add(awning);

  // Silver Chai Kitli (shiny chrome metal!)
  const kitliMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#dce6f2',
    metalness: 0.96,
    roughness: 0.14,
  }));
  const kitli = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.42, 14, 12)), kitliMat);
  kitli.position.set(-1.55, 2.62, 0.08);
  stallGroup.add(kitli);

  // Warm Hanging Lantern (emissive filament + volumetric downward cone)
  const lanternMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#fff4c2',
    emissive: '#ffab3d',
    emissiveIntensity: 3.1,
    roughness: 0.12,
    toneMapped: false,
  }));
  const lantern = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), lanternMat);
  lantern.position.set(-2.35, 3.15, 0.72);
  stallGroup.add(lantern);

  if (preset.id === 'high') {
    const stallLight = new THREE.PointLight('#ffbd61', 8, 16, 1.8);
    stallLight.position.set(-2.0, 3.2, 1.2);
    stallGroup.add(stallLight);
  }
  if (preset.volumetrics) {
    const lanternCone = createVolumetricConeMesh(0.28, 2.3, 4.2, '#ffb850', 0.24, false);
    lanternCone.position.set(-2.35, 1.2, 0.72);
    setLayerRecursive(lanternCone, LAYER_NO_REFLECT);
    volumetricMats.push(lanternCone.material);
    stallGroup.add(lanternCone);
  }

  // Animated rising chai steam sprites
  const steamSprites = [];
  const steamMat = trackMat(new THREE.SpriteMaterial({
    map: textures.softGlow,
    color: '#fff4e0',
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  }));
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(steamMat.clone());
    trackMat(sp.material);
    sp.position.set(-1.55, 3.1 + i * 0.45, 0.08);
    sp.scale.setScalar(0.55 + i * 0.18);
    setLayerRecursive(sp, LAYER_NO_REFLECT);
    steamSprites.push({ sp, offset: i * 0.33 });
    stallGroup.add(sp);
  }

  setLayerRecursive(stallGroup, LAYER_MAIN);
  // Keep volumetric cone & steam out of reflection pass
  stallGroup.traverse((c) => {
    if (c.isSprite || (c.material && c.material.blending === THREE.AdditiveBlending)) {
      c.layers.set(LAYER_NO_REFLECT);
    }
  });
  group.add(stallGroup);

  const update = (time) => {
    const pulse = 1 + Math.sin(time * 4.5) * 0.045;
    finishRing.scale.setScalar(pulse);
    flagBanner.rotation.y = Math.sin(time * 5.2) * 0.2;
    steamSprites.forEach(({ sp, offset }) => {
      const p = (time * 0.65 + offset) % 1;
      sp.position.y = 3.05 + p * 1.9;
      sp.position.x = -1.55 + Math.sin(time * 2.4 + offset * 6) * 0.22;
      sp.material.opacity = (1 - p) * 0.42;
      sp.scale.setScalar(0.45 + p * 0.85);
    });
    volumetricMats.forEach((m) => { m.uniforms.uTime.value = time; });
  };

  return {
    group,
    update,
    dispose: () => disposables.forEach((d) => d.dispose?.()),
  };
}

export function buildObstacles(world, textures, preset, maxAnisotropy = 8) {
  const group = new THREE.Group();
  const disposables = [];
  const dynamicLogs = [];
  const dynamicGates = [];
  const stageBulbs = [];
  const volumetricMats = [];
  const facingPlanes = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  // Shared PBR materials across all obstacles for low GPU state switches
  const woodMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    roughnessMap: textures.wood.roughnessMap,
    roughness: 0.82,
    metalness: 0.0,
  }));
  const velvetMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.velvet.map,
    normalMap: textures.velvet.normalMap,
    roughnessMap: textures.velvet.roughnessMap,
    metalnessMap: textures.velvet.metalnessMap,
    roughness: 1.0,
    metalness: 1.0,
  }));
  const metalMat = trackMat(new THREE.MeshStandardMaterial({
    map: textures.metal.map,
    normalMap: textures.metal.normalMap,
    roughnessMap: textures.metal.roughnessMap,
    metalnessMap: textures.metal.metalnessMap,
    roughness: 0.72,
    metalness: 0.92,
  }));
  const goldMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#ffd24d',
    roughness: 0.24,
    metalness: 0.92,
  }));
  // Crisp un-bloomed nameplate badges (zero fog wash, zero glow bleeding across letters)
  const stageBadgeMat = trackMat(new THREE.MeshBasicMaterial({
    map: textures.stageBadge,
    color: '#ffffff',
    fog: false,
    toneMapped: true,
  }));
  const dharalBadgeMat = trackMat(new THREE.MeshBasicMaterial({
    map: textures.dharalBadge,
    color: '#ffffff',
    fog: false,
    toneMapped: true,
  }));

  const wifeTex = loadAvatarTexture('/avatar/wife.png', maxAnisotropy);
  const pillar1Tex = loadAvatarTexture('/avatar/pillar%201.png', maxAnisotropy);
  const pillar2Tex = loadAvatarTexture('/avatar/pillar%202.png', maxAnisotropy);

  // Crisp photographic cutout materials: unlit + fog-free + <= 1.0 linear so bloom never blurs faces/clothes
  const wifeMat = trackMat(new THREE.MeshBasicMaterial({
    map: wifeTex,
    color: '#ffffff',
    transparent: true,
    alphaTest: 0.04,
    fog: false,
    toneMapped: true,
    side: THREE.DoubleSide,
  }));
  const p1Mat = trackMat(new THREE.MeshBasicMaterial({
    map: pillar1Tex,
    color: '#ffffff',
    transparent: true,
    alphaTest: 0.04,
    fog: false,
    toneMapped: true,
    side: THREE.DoubleSide,
  }));
  const p2Mat = trackMat(new THREE.MeshBasicMaterial({
    map: pillar2Tex,
    color: '#ffffff',
    transparent: true,
    alphaTest: 0.04,
    fog: false,
    toneMapped: true,
    side: THREE.DoubleSide,
  }));

  const speakerGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.72, 0.62));
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 8));
  const micPoleGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.035, 1.05, 6));
  const micHeadGeo = trackGeo(new THREE.SphereGeometry(0.13, 8, 8));

  const obstacles = world.obstacles || [];
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];

    if (obs.type === 'rock') {
      // === Floating Concert Stage ===
      const r = (obs.radius || 22) * WORLD_SCALE;
      const stage = new THREE.Group();
      stage.position.set(obs.x * WORLD_SCALE, 0, obs.y * WORLD_SCALE);

      const deckW = r * 2.25;
      const deckD = r * 1.95;

      const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(deckW, 0.42, deckD)), woodMat);
      deck.position.y = 0.22;
      deck.castShadow = preset.shadows;
      deck.receiveShadow = preset.shadows;
      stage.add(deck);

      // Gold perimeter trim
      const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(deckW + 0.08, 0.1, deckD + 0.08)), goldMat);
      trim.position.y = 0.42;
      stage.add(trim);

      // Velvet royal crimson carpet dais
      const carpet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(deckW * 0.78, 0.08, deckD * 0.78)), velvetMat);
      carpet.position.y = 0.47;
      carpet.receiveShadow = preset.shadows;
      stage.add(carpet);

      // Dual metallic concert speakers
      for (const sx of [-deckW * 0.38, deckW * 0.38]) {
        const spk = new THREE.Mesh(speakerGeo, metalMat);
        spk.position.set(sx, 0.82, -deckD * 0.08);
        spk.castShadow = preset.shadows;
        stage.add(spk);
      }

      // Chrome vintage microphone stand
      const micPole = new THREE.Mesh(micPoleGeo, metalMat);
      micPole.position.set(0, 0.96, 0.06);
      stage.add(micPole);
      const micHead = new THREE.Mesh(micHeadGeo, metalMat);
      micHead.position.set(0, 1.5, 0.06);
      stage.add(micHead);

      // 4 HDR emissive corner stage bulbs (bloom!)
      const corners = [
        [-deckW * 0.44, -deckD * 0.42],
        [deckW * 0.44, -deckD * 0.42],
        [-deckW * 0.44, deckD * 0.42],
        [deckW * 0.44, deckD * 0.42],
      ];
      corners.forEach(([cx, cz], ci) => {
        const cHex = PALETTE.stageLights[ci % PALETTE.stageLights.length];
        const bMat = trackMat(new THREE.MeshStandardMaterial({
          color: '#ffffff',
          emissive: cHex,
          emissiveIntensity: 2.8,
          toneMapped: false,
        }));
        const bulb = new THREE.Mesh(bulbGeo, bMat);
        bulb.position.set(cx, 0.76, cz);
        stage.add(bulb);
        stageBulbs.push({ mat: bMat, phase: i * 0.9 + ci * 1.4 });

        // Lightweight volumetric spotlight beam on front two corners (High only, limited count for 60fps!)
        if (preset.volumetrics && ci < 2 && i < 24) {
          const cone = createVolumetricConeMesh(0.14, 0.95, 3.2, cHex, 0.14, true);
          cone.position.set(cx, 2.3, cz);
          setLayerRecursive(cone, LAYER_NO_REFLECT);
          volumetricMats.push(cone.material);
          stage.add(cone);
        }
      });

      // Stage plaque on front edge
      const plaque = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(deckW * 0.65, 0.34)), stageBadgeMat);
      plaque.position.set(0, 0.25, deckD * 0.5 + 0.06);
      stage.add(plaque);

      setLayerRecursive(stage, LAYER_MAIN);
      stage.traverse((c) => {
        if (c.material && c.material.blending === THREE.AdditiveBlending) c.layers.set(LAYER_NO_REFLECT);
      });
      group.add(stage);
    } else if (obs.type === 'log') {
      // === Dharal Moving Boat ===
      const logGroup = new THREE.Group();
      const bw = obs.width * WORLD_SCALE * 1.42;
      const bh = bw * (1024 / 1536);

      // Subtle rose-gold water rim ring (kept below bloom threshold so it never smears pink glow over Dharal)
      const hullRimGeo = trackGeo(new THREE.TorusGeometry(bw * 0.34, 0.06, 6, 28));
      const hullRimMat = trackMat(new THREE.MeshBasicMaterial({
        color: '#f472b6',
        transparent: true,
        opacity: 0.72,
        fog: false,
        toneMapped: true,
      }));
      const hullRim = new THREE.Mesh(hullRimGeo, hullRimMat);
      hullRim.rotation.x = Math.PI / 2;
      hullRim.scale.set(1.2, 0.55, 1);
      hullRim.position.y = 0.05;
      logGroup.add(hullRim);

      // Dharal cutout boat sprite aligned to camera angle for razor-sharp pixels
      const boatPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(bw, bh)), wifeMat);
      boatPlane.position.y = bh * 0.44;
      boatPlane.rotation.x = -0.9;
      boatPlane.renderOrder = 3;
      facingPlanes.push(boatPlane);
      logGroup.add(boatPlane);

      // Crisp nameplate badge sitting cleanly in front of water rim
      const badge = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.2, 0.55)), dharalBadgeMat);
      badge.position.set(0, 0.34, bh * 0.44);
      badge.rotation.x = -0.9;
      badge.renderOrder = 4;
      facingPlanes.push(badge);
      logGroup.add(badge);

      logGroup.position.set(obs.x * WORLD_SCALE, 0, obs.y * WORLD_SCALE);
      setLayerRecursive(logGroup, LAYER_MAIN);
      group.add(logGroup);
      dynamicLogs.push({ obs, group: logGroup, hullRim, boatPlane, badge, boatH: bh });
    } else if (obs.type === 'gate') {
      // === Gaman Santhal Toran Gate ===
      const lx = obs.leftX * WORLD_SCALE;
      const rx = obs.rightX * WORLD_SCALE;
      const gz = obs.y * WORLD_SCALE;
      const pr = (obs.postRadius || 14) * WORLD_SCALE;
      const midX = (lx + rx) * 0.5;
      const gateW = Math.abs(rx - lx);

      const gateGroup = new THREE.Group();
      const gatePortraits = [];

      [lx, rx].forEach((px, pi) => {
        const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(pr * 0.85, pr, 1.15, 12)), woodMat);
        post.position.set(px, 0.48, gz);
        post.castShadow = preset.shadows;
        gateGroup.add(post);

        const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(pr * 0.82, 0.09, 6, 16)), goldMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(px, 1.06, gz);
        gateGroup.add(ring);

        // Existing pillar 1 / pillar 2 portrait cutout standing above each post (camera-aligned, crisp)
        const pH = pr * 3.8;
        const pW = pH * 0.76;
        const portrait = new THREE.Mesh(
          trackGeo(new THREE.PlaneGeometry(pW, pH)),
          pi === 0 ? p1Mat : p2Mat
        );
        portrait.position.set(px, 1.06 + pH * 0.35, gz);
        portrait.rotation.x = -0.9;
        portrait.renderOrder = 3;
        facingPlanes.push(portrait);
        gatePortraits.push({ mesh: portrait, baseY: 1.06, height: pH });
        gateGroup.add(portrait);
      });

      // Curved toran arch beam
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(lx, 1.12, gz),
        new THREE.Vector3(midX, 0.82, gz + 0.35),
        new THREE.Vector3(rx, 1.12, gz)
      );
      const ropeGeo = trackGeo(new THREE.TubeGeometry(curve, 14, 0.06, 6, false));
      const ropeMat = trackMat(new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#fbbf24',
        emissiveIntensity: 0.45,
        toneMapped: false,
      }));
      const ropeMesh = new THREE.Mesh(ropeGeo, ropeMat);
      gateGroup.add(ropeMesh);

      // Gate status banner (crisp un-bloomed text)
      const badgeMat = trackMat(new THREE.MeshBasicMaterial({
        map: textures.gateBadge,
        color: '#ffffff',
        fog: false,
        toneMapped: true,
      }));
      const badgeMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(Math.min(3.5, gateW * 0.78), 0.58)), badgeMat);
      badgeMesh.position.set(midX, 1.05, gz + 0.42);
      badgeMesh.rotation.x = -0.9;
      badgeMesh.renderOrder = 4;
      facingPlanes.push(badgeMesh);
      gateGroup.add(badgeMesh);

      setLayerRecursive(gateGroup, LAYER_MAIN);
      group.add(gateGroup);
      dynamicGates.push({ obs, badgeMat, ropeMat, gatePortraits, wasPassed: false });
    }
  }

  const update = (time, camPitchX = -0.9) => {
    const cosPitch = Math.cos(Math.abs(camPitchX));

    for (let i = 0; i < dynamicLogs.length; i++) {
      const { obs, group: g, hullRim, boatPlane, badge, boatH } = dynamicLogs[i];
      g.position.x = obs.x * WORLD_SCALE;
      g.position.y = Math.sin(time * 2.8 + i) * 0.05;
      boatPlane.position.y = 0.08 + boatH * 0.5 * cosPitch;
      badge.position.y = 0.34;
      badge.position.z = boatH * 0.5 * Math.sin(Math.abs(camPitchX)) + 0.12;
      hullRim.scale.set(1.2 + Math.sin(time * 3.4 + i) * 0.03, 0.55, 1);
    }

    for (let i = 0; i < facingPlanes.length; i++) {
      facingPlanes[i].rotation.x = camPitchX;
    }

    for (let i = 0; i < stageBulbs.length; i++) {
      const b = stageBulbs[i];
      b.mat.emissiveIntensity = 2.1 + Math.sin(time * 5.0 + b.phase) * 0.85;
    }

    for (let i = 0; i < dynamicGates.length; i++) {
      const dg = dynamicGates[i];
      for (let pi = 0; pi < dg.gatePortraits.length; pi++) {
        const gp = dg.gatePortraits[pi];
        gp.mesh.position.y = gp.baseY + gp.height * 0.5 * cosPitch;
      }
      if (dg.obs.passed && !dg.wasPassed) {
        dg.wasPassed = true;
        dg.badgeMat.map = textures.gatePassedBadge;
        dg.badgeMat.needsUpdate = true;
        dg.ropeMat.emissiveIntensity = 2.4;
      }
    }

    for (let i = 0; i < volumetricMats.length; i++) {
      volumetricMats[i].uniforms.uTime.value = time;
    }
  };

  return {
    group,
    update,
    dispose: () => disposables.forEach((d) => d.dispose?.()),
  };
}

export function buildRaftMesh(textures, maxAnisotropy = 8) {
  const group = new THREE.Group();
  const disposables = [];
  const trackGeo = (g) => { disposables.push(g); return g; };
  const trackMat = (m) => { disposables.push(m); return m; };

  const r = 26 * WORLD_SCALE;

  // Soft water contact shadow under the boat (no chunky box sticking out behind the singers' heads)
  const shadowMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#061322',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  }));
  const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(r * 1.15, 28)), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.04;
  group.add(shadowDisc);

  // Supplied artist-boat.png artwork plane: crisp unlit + fog-free + camera-aligned (zero bloom blur on faces/kurtas!)
  const boatTex = loadAvatarTexture('/avatar/artist-boat.png', maxAnisotropy);
  const boatMat = trackMat(new THREE.MeshBasicMaterial({
    map: boatTex,
    color: '#ffffff',
    transparent: true,
    alphaTest: 0.04,
    fog: false,
    toneMapped: true,
    side: THREE.DoubleSide,
  }));
  const boatW = r * 3.1;
  const boatH = boatW * (615 / 639);
  const boatPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(boatW, boatH)), boatMat);
  boatPlane.rotation.x = -0.9;
  boatPlane.position.y = 0.56;
  boatPlane.renderOrder = 5;
  group.add(boatPlane);

  // Active puff glow ring around raft
  const puffGlowMat = trackMat(new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#fbbf24',
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    toneMapped: false,
  }));
  const puffGlow = new THREE.Mesh(trackGeo(new THREE.RingGeometry(r * 0.9, r * 1.38, 28)), puffGlowMat);
  puffGlow.rotation.x = -Math.PI / 2;
  puffGlow.position.y = 0.14;
  group.add(puffGlow);

  const crewGlowColors = {
    hippo: '#a855f7',
    frog: '#22c55e',
    pig: '#ec4899',
    penguin: '#06b6d4',
  };

  setLayerRecursive(group, LAYER_MAIN);
  shadowDisc.layers.set(LAYER_NO_REFLECT);
  puffGlow.layers.set(LAYER_NO_REFLECT);

  const update = (raft, time, camPitchX = -0.9) => {
    group.position.set(raft.x * WORLD_SCALE, 0.04 + Math.sin(time * 3.5) * 0.04, raft.y * WORLD_SCALE);
    group.rotation.y = -raft.angle * 0.55;
    group.rotation.z = -raft.vx * 0.015;
    boatPlane.rotation.x = camPitchX;
    boatPlane.position.y = 0.08 + boatH * 0.5 * Math.cos(Math.abs(camPitchX));

    if (raft.activePuffCrew && raft.puffTimer > 0) {
      const col = crewGlowColors[raft.activePuffCrew] || '#fbbf24';
      const intensity = Math.min(1, raft.puffTimer / 0.35);
      puffGlowMat.emissive.set(col);
      puffGlowMat.color.set(col);
      puffGlowMat.emissiveIntensity = intensity * 2.2;
      puffGlowMat.opacity = intensity * 0.8;
      puffGlow.scale.setScalar(1 + (1 - intensity) * 0.45);
    } else {
      puffGlowMat.opacity = 0;
      puffGlowMat.emissiveIntensity = 0;
    }
  };

  return {
    group,
    update,
    dispose: () => disposables.forEach((d) => d.dispose?.()),
  };
}

export function buildParticleBridge(textures) {
  const MAX_PUFFS = 96;
  const MAX_RIPPLES = 36;
  const MAX_CONFETTI = 90;

  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  const puffGeo = new THREE.PlaneGeometry(1, 1);
  const puffMat = new THREE.MeshBasicMaterial({
    map: textures.softGlow,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PUFFS);
  puffMesh.frustumCulled = false;

  const rippleGeo = new THREE.RingGeometry(0.75, 1.0, 22);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: '#e0f4ff',
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, MAX_RIPPLES);
  rippleMesh.frustumCulled = false;

  const confettiGeo = new THREE.PlaneGeometry(0.32, 0.48);
  const confettiMat = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
  });
  const confettiMesh = new THREE.InstancedMesh(confettiGeo, confettiMat, MAX_CONFETTI);
  confettiMesh.frustumCulled = false;

  setLayerRecursive(puffMesh, LAYER_NO_REFLECT);
  setLayerRecursive(rippleMesh, LAYER_NO_REFLECT);
  setLayerRecursive(confettiMesh, LAYER_NO_REFLECT);
  group.add(puffMesh, rippleMesh, confettiMesh);

  const update = (particleSystem, camera) => {
    let pi = 0;
    let ri = 0;
    let ci = 0;
    const list = particleSystem?.particles || [];

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.type === 'puff' && pi < MAX_PUFFS) {
        const s = (p.currentRadius || p.radius) * WORLD_SCALE * 2.2;
        dummy.position.set(p.x * WORLD_SCALE, 0.65, p.y * WORLD_SCALE);
        dummy.quaternion.copy(camera.quaternion);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        puffMesh.setMatrixAt(pi, dummy.matrix);
        tmpColor.set(p.color || '#ffffff').multiplyScalar(Math.max(0.2, p.alpha));
        puffMesh.setColorAt(pi, tmpColor);
        pi++;
      } else if (p.type === 'ripple' && ri < MAX_RIPPLES) {
        const s = (p.currentRadius || p.radius) * WORLD_SCALE;
        dummy.position.set(p.x * WORLD_SCALE, 0.08, p.y * WORLD_SCALE);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(s, s * 0.72, 1);
        dummy.updateMatrix();
        rippleMesh.setMatrixAt(ri, dummy.matrix);
        ri++;
      } else if (p.type === 'confetti' && ci < MAX_CONFETTI) {
        dummy.position.set(p.x * WORLD_SCALE, 1.4, p.y * WORLD_SCALE);
        dummy.rotation.set(p.rotation * 0.04, p.rotation * 0.06, p.rotation * 0.03);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        confettiMesh.setMatrixAt(ci, dummy.matrix);
        tmpColor.set(p.color || '#fde047');
        confettiMesh.setColorAt(ci, tmpColor);
        ci++;
      }
    }

    puffMesh.count = pi;
    rippleMesh.count = ri;
    confettiMesh.count = ci;
    puffMesh.instanceMatrix.needsUpdate = true;
    rippleMesh.instanceMatrix.needsUpdate = true;
    confettiMesh.instanceMatrix.needsUpdate = true;
    if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;
    if (confettiMesh.instanceColor) confettiMesh.instanceColor.needsUpdate = true;
  };

  const dispose = () => {
    puffGeo.dispose(); puffMat.dispose();
    rippleGeo.dispose(); rippleMat.dispose();
    confettiGeo.dispose(); confettiMat.dispose();
  };

  return { group, update, dispose };
}
