// Scene scale, golden-hour lighting palette, render layers, and quality presets
// Purely visual configuration — does not affect physics, collision, or gameplay.

export const WORLD_SCALE = 1 / 20;

export const LAYER_MAIN = 0; // Reflected in water planar pass
export const LAYER_NO_REFLECT = 1; // Skipped in reflection pass for GPU performance

export function worldToSceneX(x) {
  return x * WORLD_SCALE;
}

export function worldToSceneZ(y) {
  return y * WORLD_SCALE;
}

export function worldToSceneLen(len) {
  return len * WORLD_SCALE;
}

export function setLayerRecursive(object, layer) {
  object.traverse((child) => {
    child.layers.set(layer);
  });
}

export function seededRandom(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export const PALETTE = {
  skyTop: '#0e1d36',
  skyMid: '#244166',
  skyHorizon: '#e59a5c',
  skyGlow: '#ffd59a',
  fogColor: '#263f5b',
  sunColor: '#ffcb88',
  hemiSky: '#7ab0e3',
  hemiGround: '#3d3324',
  rimColor: '#5fa4e8',
  waterDeep: '#09314d',
  waterShallow: '#1b6d8c',
  waterFoam: '#e4f4ff',
  lanternWarm: '#ffba52',
  finishGold: '#ffd34e',
  stageLights: ['#ff3b6b', '#1de9ff', '#ffca28', '#22ff99'],
};

export const QUALITY_PRESETS = {
  high: {
    id: 'high',
    label: 'High',
    dprCap: 2.5,
    textureSize: 512,
    shadows: true,
    shadowMapSize: 1024,
    planarReflection: true,
    reflectionScale: 0.5,
    postProcessing: true,
    bloom: true,
    bloomStrength: 0.24,
    bloomRadius: 0.18,
    bloomThreshold: 1.55,
    volumetrics: true,
    grading: true,
    crowdDensity: 1.0,
    treeDensity: 1.0,
    msaaSamples: 4,
    fogDensity: 0.0068,
  },
  low: {
    id: 'low',
    label: 'Low',
    dprCap: 1.5,
    textureSize: 256,
    shadows: false,
    shadowMapSize: 512,
    planarReflection: false,
    reflectionScale: 0.25,
    postProcessing: false,
    bloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1.8,
    volumetrics: false,
    grading: false,
    crowdDensity: 0.55,
    treeDensity: 0.55,
    msaaSamples: 0,
    fogDensity: 0.0055,
  },
};

export function getQualityPreset(quality = 'high') {
  return QUALITY_PRESETS[quality] || QUALITY_PRESETS.high;
}

export function detectDefaultQuality() {
  if (typeof window === 'undefined') return 'high';
  try {
    const testCanvas = document.createElement('canvas');
    const gl2 = testCanvas.getContext('webgl2');
    if (!gl2) return 'low';
    const memory = navigator.deviceMemory;
    const cores = navigator.hardwareConcurrency;
    if ((typeof memory === 'number' && memory <= 3) || (typeof cores === 'number' && cores <= 2)) {
      return 'low';
    }
    return 'high';
  } catch {
    return 'low';
  }
}
