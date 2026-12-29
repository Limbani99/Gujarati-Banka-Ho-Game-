// Procedural PBR texture suite (albedo, normal, roughness, metalness, signage, sky)
// Uses seamless periodic noise so every surface tiles cleanly with zero seams.

import * as THREE from 'three';

function hash2(ix, iy, seed = 0) {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function periodicNoise(x, y, periodX, periodY, seed = 0) {
  const px = ((x % periodX) + periodX) % periodX;
  const py = ((y % periodY) + periodY) % periodY;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = smoothstep(px - ix);
  const fy = smoothstep(py - iy);

  const ix1 = (ix + 1) % periodX;
  const iy1 = (iy + 1) % periodY;

  const a = hash2(ix, iy, seed);
  const b = hash2(ix1, iy, seed);
  const c = hash2(ix, iy1, seed);
  const d = hash2(ix1, iy1, seed);

  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbmPeriodic(u, v, baseFreq = 4, octaves = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u * freq, v * freq, freq, freq, seed + i * 19.3);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function makeCanvas(size, height = size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  return canvas;
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function heightFieldToNormalCanvas(heightField, size, strength = 2.5) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const yUp = (y - 1 + size) % size;
    const yDn = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xLt = (x - 1 + size) % size;
      const xRt = (x + 1) % size;

      const hL = heightField[y * size + xLt];
      const hR = heightField[y * size + xRt];
      const hU = heightField[yUp * size + x];
      const hD = heightField[yDn * size + x];

      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      d[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function configureTexture(canvas, { color = false, repeatX = 1, repeatY = 1, anisotropy = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildWoodPBR(size, isHigh) {
  const albedoC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const hField = new Float32Array(size * size);

  const planks = 6;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const plankF = v * planks;
    const plankIdx = Math.floor(plankF);
    const localV = plankF - plankIdx;
    const seamDist = Math.min(localV, 1 - localV);
    const seamMask = Math.min(1, seamDist / 0.045);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const offsetU = (u + plankIdx * 0.37) % 1;

      // Cross butt-joint seam offset per plank
      const jointU = (offsetU + 0.5) % 1;
      const jointMask = jointU < 0.012 || jointU > 0.988 ? 0.25 : 1.0;

      const grain = fbmPeriodic(offsetU, localV * 0.4 + plankIdx * 0.13, 6, 4, 11 + plankIdx);
      const fiber = Math.sin((localV * 24 + grain * 5.2 + plankIdx) * Math.PI) * 0.5 + 0.5;
      const fineScratch = fbmPeriodic(u, v, 16, 2, 77);
      const wear = fbmPeriodic(offsetU, v, 4, 3, 41);

      // Subtle tint variation across planks
      const toneShift = 0.85 + hash2(plankIdx, 3, 5) * 0.28;
      const grit = (fineScratch - 0.5) * 18;
      const bevelDark = (0.42 + 0.58 * seamMask) * jointMask;

      const baseR = (108 + fiber * 34 + wear * 18) * toneShift * bevelDark + grit;
      const baseG = (62 + fiber * 21 + wear * 11) * toneShift * bevelDark + grit * 0.7;
      const baseB = (30 + fiber * 12 + wear * 7) * toneShift * bevelDark + grit * 0.4;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = clampByte(baseR);
      aImg.data[idx + 1] = clampByte(baseG);
      aImg.data[idx + 2] = clampByte(baseB);
      aImg.data[idx + 3] = 255;

      // Roughness: polished worn patches smoother (0.50), grain grooves & seams rougher (0.90)
      const rough = 0.56 + (1 - fiber) * 0.22 + (1 - seamMask) * 0.2 + (wear - 0.5) * 0.16;
      const rByte = clampByte(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      hField[y * size + x] = (fiber * 0.35 + grain * 0.25 + fineScratch * 0.12) * seamMask * jointMask;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(albedoC, { color: true }),
    roughnessMap: configureTexture(roughC),
    normalMap: isHigh ? configureTexture(heightFieldToNormalCanvas(hField, size, 3.2)) : null,
  };
}

function buildGrassPBR(size, isHigh) {
  const albedoC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const hField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const patch = fbmPeriodic(u, v, 4, 4, 101);
      const blades = fbmPeriodic(u, v, 24, 3, 211);
      const dirtMask = Math.max(0, (patch - 0.62) / 0.38);

      // Rich realistic tropical-riverbank olive & emerald grass blended with warm earth
      const gR = 38 + patch * 38 + blades * 28;
      const gG = 94 + patch * 46 + blades * 36;
      const gB = 42 + patch * 18 + blades * 16;

      const dR = 110 + blades * 26;
      const dG = 86 + blades * 20;
      const dB = 54 + blades * 12;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = clampByte(gR * (1 - dirtMask * 0.55) + dR * (dirtMask * 0.55));
      aImg.data[idx + 1] = clampByte(gG * (1 - dirtMask * 0.55) + dG * (dirtMask * 0.55));
      aImg.data[idx + 2] = clampByte(gB * (1 - dirtMask * 0.55) + dB * (dirtMask * 0.55));
      aImg.data[idx + 3] = 255;

      const rough = 0.84 + blades * 0.14 - dirtMask * 0.06;
      const rByte = clampByte(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      hField[y * size + x] = blades * 0.7 + patch * 0.3;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(albedoC, { color: true }),
    roughnessMap: configureTexture(roughC),
    normalMap: isHigh ? configureTexture(heightFieldToNormalCanvas(hField, size, 2.8)) : null,
  };
}

function buildSandPBR(size, isHigh) {
  const albedoC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const hField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const ripple = Math.sin((u * 8 + fbmPeriodic(u, v, 3, 2, 55) * 1.4) * Math.PI * 2) * 0.5 + 0.5;
      const grit = fbmPeriodic(u, v, 24, 3, 307);
      const damp = fbmPeriodic(u, v, 5, 3, 401);
      const dampDark = 0.78 + damp * 0.22;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = clampByte((196 + grit * 34 + ripple * 14) * dampDark);
      aImg.data[idx + 1] = clampByte((164 + grit * 28 + ripple * 10) * dampDark);
      aImg.data[idx + 2] = clampByte((108 + grit * 22 + ripple * 6) * dampDark);
      aImg.data[idx + 3] = 255;

      // Damp patches gleam softly in golden-hour sunlight
      const rough = 0.48 + damp * 0.42 + grit * 0.08;
      const rByte = clampByte(rough * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      hField[y * size + x] = ripple * 0.45 + grit * 0.55;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(albedoC, { color: true }),
    roughnessMap: configureTexture(roughC),
    normalMap: isHigh ? configureTexture(heightFieldToNormalCanvas(hField, size, 2.2)) : null,
  };
}

function buildVelvetCarpetPBR(size, isHigh) {
  const albedoC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const metalC = makeCanvas(size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const mCtx = metalC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const hField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const weave =
        Math.sin((u * 48 + v * 48) * Math.PI) * 0.25 +
        Math.sin((u * 48 - v * 48) * Math.PI) * 0.25 +
        0.5;
      const wear = fbmPeriodic(u, v, 5, 3, 509);

      // Gold embroidered outer border + inner diamond motif
      const edge = Math.min(u, 1 - u, v, 1 - v);
      const borderGold = edge > 0.045 && edge < 0.095 ? 1 : 0;
      const diamondDist = Math.abs(u - 0.5) + Math.abs(v - 0.5);
      const diamondGold = Math.abs(diamondDist - 0.27) < 0.018 || Math.abs(diamondDist - 0.14) < 0.012 ? 1 : 0;
      const isGold = borderGold || diamondGold;

      const idx = (y * size + x) * 4;
      if (isGold) {
        aImg.data[idx] = clampByte(242 + weave * 12);
        aImg.data[idx + 1] = clampByte(192 + weave * 20);
        aImg.data[idx + 2] = clampByte(58 + weave * 18);
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = clampByte(0.28 * 255);
        mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = clampByte(0.88 * 255);
        hField[y * size + x] = 0.85 + weave * 0.15;
      } else {
        const velvetShade = 0.72 + weave * 0.16 + wear * 0.18;
        aImg.data[idx] = clampByte(168 * velvetShade);
        aImg.data[idx + 1] = clampByte(22 * velvetShade);
        aImg.data[idx + 2] = clampByte(30 * velvetShade);
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = clampByte((0.86 + (1 - weave) * 0.1) * 255);
        mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = 0;
        hField[y * size + x] = weave * 0.35 + wear * 0.2;
      }
      aImg.data[idx + 3] = 255;
      rImg.data[idx + 3] = 255;
      mImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  return {
    map: configureTexture(albedoC, { color: true }),
    roughnessMap: configureTexture(roughC),
    metalnessMap: configureTexture(metalC),
    normalMap: isHigh ? configureTexture(heightFieldToNormalCanvas(hField, size, 2.0)) : null,
  };
}

function buildMetalPBR(size, isHigh) {
  const albedoC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const metalC = makeCanvas(size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const mCtx = metalC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const hField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const brushLine = fbmPeriodic(0.25, v, 32, 2, 601);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const scratch = fbmPeriodic(u * 0.5, v * 4, 8, 2, 613);
      const grime = fbmPeriodic(u, v, 6, 3, 647);

      // Subtle panel seams + rivets along edges
      const edgeU = Math.min(u, 1 - u);
      const edgeV = Math.min(v, 1 - v);
      const seam = edgeU < 0.015 || edgeV < 0.015 ? 0.45 : 1.0;

      const base = (54 + brushLine * 28 + scratch * 18 - grime * 16) * seam;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = clampByte(base);
      aImg.data[idx + 1] = clampByte(base * 1.04 + 2);
      aImg.data[idx + 2] = clampByte(base * 1.12 + 5);
      aImg.data[idx + 3] = 255;

      const rough = Math.min(0.95, 0.28 + grime * 0.36 + (1 - brushLine) * 0.12 + (1 - seam) * 0.3);
      const rByte = clampByte(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const metal = seam < 0.9 ? 0.4 : 0.88 - grime * 0.22;
      const mByte = clampByte(metal * 255);
      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = mByte;
      mImg.data[idx + 3] = 255;

      hField[y * size + x] = (brushLine * 0.35 + scratch * 0.25) * seam;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  return {
    map: configureTexture(albedoC, { color: true }),
    roughnessMap: configureTexture(roughC),
    metalnessMap: configureTexture(metalC),
    normalMap: isHigh ? configureTexture(heightFieldToNormalCanvas(hField, size, 2.4)) : null,
  };
}

function buildAwningPBR(size, isHigh) {
  const albedoC = makeCanvas(size);
  const roughC = makeCanvas(size);
  const aCtx = albedoC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const hField = new Float32Array(size * size);

  const stripes = 8;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const stripe = Math.floor(u * stripes) % 2 === 0;
      const weave = (Math.sin(u * 90 * Math.PI) * 0.5 + 0.5) * 0.5 + (Math.sin(v * 90 * Math.PI) * 0.5 + 0.5) * 0.5;
      const weather = fbmPeriodic(u, v, 5, 3, 709);
      const shade = 0.85 + weather * 0.16 + weave * 0.08;

      const idx = (y * size + x) * 4;
      if (stripe) {
        // Saffron orange canvas
        aImg.data[idx] = clampByte(226 * shade);
        aImg.data[idx + 1] = clampByte(88 * shade);
        aImg.data[idx + 2] = clampByte(22 * shade);
      } else {
        // Warm aged cream canvas
        aImg.data[idx] = clampByte(242 * shade);
        aImg.data[idx + 1] = clampByte(222 * shade);
        aImg.data[idx + 2] = clampByte(168 * shade);
      }
      aImg.data[idx + 3] = 255;

      const rough = 0.78 + weave * 0.16;
      const rByte = clampByte(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      hField[y * size + x] = weave * 0.6 + weather * 0.4;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(albedoC, { color: true }),
    roughnessMap: configureTexture(roughC),
    normalMap: isHigh ? configureTexture(heightFieldToNormalCanvas(hField, size, 1.8)) : null,
  };
}

function buildWaterNormals(size, seed) {
  const hField = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const swell = fbmPeriodic(u, v, 4, 4, seed);
      const chop = fbmPeriodic(u, v, 10, 3, seed + 33);
      const wave =
        Math.sin((u * 3 + v * 5) * Math.PI * 2 + swell * 2.2) * 0.18 +
        Math.sin((u * -5 + v * 4) * Math.PI * 2 + chop * 1.8) * 0.12;
      hField[y * size + x] = swell * 0.45 + chop * 0.25 + wave;
    }
  }
  return configureTexture(heightFieldToNormalCanvas(hField, size, 3.0));
}

function buildWaterRoughness(size) {
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Wind-swept streaks & calm glassy patches
      const streak = fbmPeriodic(u * 1, v * 2, 4, 4, 911);
      const rough = 0.08 + streak * 0.34;
      const byte = clampByte(rough * 255);
      const idx = (y * size + x) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = byte;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(c);
}

function buildSignTexture(
  text,
  {
    bg = '#131633',
    border = '#facc15',
    fg = '#fff3b0',
    width = 1024,
    height = 256,
    font = '900 84px "Segoe UI", Arial, sans-serif',
    anisotropy = 8,
  } = {}
) {
  const c = makeCanvas(width, height);
  const ctx = c.getContext('2d');

  // Rich sharp gradient backing with crisp border (zero shadowBlur so text stays razor-sharp)
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, '#090b1a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = border;
  ctx.lineWidth = Math.max(8, Math.round(height * 0.08));
  const pad = Math.round(ctx.lineWidth * 0.7);
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

  ctx.fillStyle = fg;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildSoftGlowSprite() {
  const size = 128;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,244,214,0.68)');
  g.addColorStop(0.6, 'rgba(255,220,165,0.2)');
  g.addColorStop(1, 'rgba(255,200,120,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSkyEquirectTexture() {
  const width = 512;
  const height = 256;
  const c = makeCanvas(width, height);
  const ctx = c.getContext('2d');

  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0.0, '#0a1830');
  skyGrad.addColorStop(0.28, '#1a355a');
  skyGrad.addColorStop(0.46, '#486085');
  skyGrad.addColorStop(0.54, '#e89457');
  skyGrad.addColorStop(0.60, '#ffd490');
  skyGrad.addColorStop(0.68, '#53453c');
  skyGrad.addColorStop(1.0, '#10202b');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Golden sun disc near horizon
  const sunX = width * 0.62;
  const sunY = height * 0.54;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 96);
  sunGrad.addColorStop(0.0, 'rgba(255,252,235,1)');
  sunGrad.addColorStop(0.18, 'rgba(255,224,160,0.85)');
  sunGrad.addColorStop(0.55, 'rgba(255,154,82,0.28)');
  sunGrad.addColorStop(1.0, 'rgba(255,140,60,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, width, height);

  // Soft sunset clouds catching warm rim light
  for (let i = 0; i < 24; i++) {
    const cx = hash2(i, 1, 7) * width;
    const cy = (0.30 + hash2(i, 2, 7) * 0.22) * height;
    const rx = 28 + hash2(i, 3, 7) * 70;
    const ry = 5 + hash2(i, 4, 7) * 14;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    g.addColorStop(0, 'rgba(255,214,168,0.26)');
    g.addColorStop(1, 'rgba(255,180,120,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildCheckerBannerTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  const cols = 8;
  const rows = 4;
  const cw = 256 / cols;
  const rh = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#ef4444' : '#ffffff';
      ctx.fillRect(col * cw, r * rh, cw, rh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createProceduralTextures(preset, maxAnisotropy = 8) {
  const size = preset.textureSize || 512;
  const isHigh = preset.id === 'high';
  const aniso = Math.max(4, maxAnisotropy || 8);

  const bundle = {
    wood: buildWoodPBR(size, isHigh),
    grass: buildGrassPBR(size, isHigh),
    sand: buildSandPBR(size, isHigh),
    velvet: buildVelvetCarpetPBR(Math.min(size, 512), isHigh),
    metal: buildMetalPBR(size, isHigh),
    awning: buildAwningPBR(Math.min(size, 256), isHigh),
    waterNormalA: buildWaterNormals(Math.min(size, 256), 17),
    waterNormalB: buildWaterNormals(Math.min(size, 256), 83),
    waterRoughness: buildWaterRoughness(Math.min(size, 256)),
    teaSign: buildSignTexture('DESI TEA STALL', {
      bg: '#1c1538',
      border: '#facc15',
      fg: '#fff099',
      width: 1024,
      height: 224,
      font: '900 88px "Segoe UI", Arial, sans-serif',
      anisotropy: aniso,
    }),
    stageBadge: buildSignTexture('★ STAGE ★', {
      bg: '#3f0e12',
      border: '#facc15',
      fg: '#ffe985',
      width: 512,
      height: 128,
      font: '900 64px "Segoe UI", Arial, sans-serif',
      anisotropy: aniso,
    }),
    dharalBadge: buildSignTexture('🌸 Dharal 🌸', {
      bg: '#1f1224',
      border: '#f472b6',
      fg: '#ffffff',
      width: 512,
      height: 128,
      font: '800 62px "Segoe UI", Arial, sans-serif',
      anisotropy: aniso,
    }),
    gateBadge: buildSignTexture('👑 GAMAN BHUVAJI 👑', {
      bg: '#12182b',
      border: '#f59e0b',
      fg: '#fef08a',
      width: 768,
      height: 128,
      font: '900 54px "Segoe UI", Arial, sans-serif',
      anisotropy: aniso,
    }),
    gatePassedBadge: buildSignTexture('🎵 GAMAN SIR 🎵', {
      bg: '#8a2b06',
      border: '#fde047',
      fg: '#fff9cc',
      width: 768,
      height: 128,
      font: '900 58px "Segoe UI", Arial, sans-serif',
      anisotropy: aniso,
    }),
    checkerBanner: buildCheckerBannerTexture(),
    softGlow: buildSoftGlowSprite(),
    skyEquirect: buildSkyEquirectTexture(),
  };

  bundle.dispose = () => {
    const visit = (val) => {
      if (!val) return;
      if (val.isTexture) {
        val.dispose();
      } else if (typeof val === 'object') {
        Object.values(val).forEach(visit);
      }
    };
    Object.values(bundle).forEach((entry) => {
      if (typeof entry !== 'function') visit(entry);
    });
  };

  return bundle;
}
