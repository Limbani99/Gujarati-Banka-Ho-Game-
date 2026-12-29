// Custom GLSL reflective river surface shader combining:
// - Optional real-time half-res planar reflection render target (High quality)
// - Dual-scrolling procedural normal maps for multi-scale animated ripples
// - Roughness-based reflection clarity variation (calm glassy vs wind-rippled patches)
// - Schlick Fresnel blend, golden-hour sun specular glints, bank shallow tint & foam
// - Exponential atmospheric fog matching scene.fog

import * as THREE from 'three';

const WATER_VERTEX = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec4 vClipPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    // Subtle vertical wave breathing so shorelines feel alive without clipping raft
    float wave = sin(worldPosition.z * 0.9 + uTime * 2.2) * 0.028
               + cos(worldPosition.x * 1.15 - uTime * 1.6) * 0.02;
    worldPosition.y += wave;
    vWorldPos = worldPosition.xyz;
    vClipPos = projectionMatrix * viewMatrix * worldPosition;
    gl_Position = vClipPos;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  uniform sampler2D uReflectionMap;
  uniform sampler2D uNormalMapA;
  uniform sampler2D uNormalMapB;
  uniform sampler2D uRoughnessMap;
  uniform float uHasReflection;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyTop;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec2 uRaftPos;
  uniform float uRaftSpeed;
  uniform float uEncodeSRGB;

  varying vec3 vWorldPos;
  varying vec4 vClipPos;
  varying vec2 vUv;

  vec3 acesApprox(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  vec3 toSRGB(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  void main() {
    // vUv.x = 0 at left bank, 1 at right bank; vUv.y scales along river length
    float bankDist = min(vUv.x, 1.0 - vUv.x);
    float shallowFactor = 1.0 - smoothstep(0.0, 0.22, bankDist);

    // Dual-scrolling tangent normal maps
    vec2 uvA = vWorldPos.xz * 0.085 + vec2(uTime * 0.014, uTime * 0.042);
    vec2 uvB = vWorldPos.xz * 0.145 + vec2(-uTime * 0.018, uTime * 0.029);
    vec3 nA = texture2D(uNormalMapA, uvA).rgb * 2.0 - 1.0;
    vec3 nB = texture2D(uNormalMapB, uvB).rgb * 2.0 - 1.0;
    vec3 normal = normalize(vec3((nA.x + nB.x) * 0.42, 1.0, (nA.y + nB.y) * 0.42));

    // Roughness variation (calm glassy lanes vs rippled gusts)
    float roughSample = texture2D(uRoughnessMap, vWorldPos.xz * 0.032 + vec2(0.0, uTime * 0.01)).r;
    float roughness = clamp(roughSample, 0.08, 0.52);

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(normal, viewDir), 0.0, 1.0);
    // Schlick Fresnel (base F0 = 0.035 for water)
    float fresnel = clamp(0.055 + 0.945 * pow(1.0 - ndotv, 3.6), 0.0, 1.0);

    // Base water body color (deep center → turquoise-teal shallows)
    vec3 baseWater = mix(uDeepColor, uShallowColor, shallowFactor * 0.85);

    // Fallback analytic sky reflection gradient
    vec3 reflDir = reflect(-viewDir, normal);
    float skyT = clamp(reflDir.y * 0.85 + 0.25, 0.0, 1.0);
    vec3 envRefl = mix(uSkyHorizon, uSkyTop, pow(skyT, 0.72));

    // Planar reflection sampling (screen-space projected with normal distortion)
    vec3 reflectionColor = envRefl;
    if (uHasReflection > 0.5) {
      vec2 ndc = vClipPos.xy / max(vClipPos.w, 0.0001);
      vec2 reflUv = ndc * 0.5 + 0.5;
      // Reflection camera mirrors X/Y cleanly via mirrored projection matrix
      reflUv.y = 1.0 - reflUv.y;
      float distortScale = mix(0.022, 0.055, roughness);
      reflUv += normal.xz * distortScale;
      reflUv = clamp(reflUv, vec2(0.002), vec2(0.998));
      vec3 planar = texture2D(uReflectionMap, reflUv).rgb;
      reflectionColor = mix(envRefl, planar, 0.82 * (1.0 - roughness * 0.35));
    }

    // Mix base water & reflection via Fresnel (slightly boosted so reflections read cleanly from elevated camera)
    float reflMix = clamp(fresnel * 1.15 + (1.0 - roughness) * 0.24, 0.14, 0.76);
    vec3 color = mix(baseWater, reflectionColor, reflMix);

    // Subtle animated current streaks down the center channel
    float flowLine = sin(vWorldPos.z * 0.55 + uTime * 2.6 + sin(vWorldPos.x * 0.7) * 1.6);
    float flowMask = smoothstep(0.92, 1.0, flowLine) * (1.0 - shallowFactor) * 0.09;
    color += vec3(0.65, 0.88, 1.0) * flowMask;

    // Animated golden-hour sun specular highlights (GGX-inspired lobe)
    vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
    float ndoth = max(dot(normal, halfVec), 0.0);
    float specPower = mix(240.0, 42.0, roughness);
    float spec = pow(ndoth, specPower) * mix(1.35, 0.42, roughness);
    color += uSunColor * spec * 0.88;

    // Dynamic raft bow/stern wake ring foam around moving player boat
    float distToRaft = length(vWorldPos.xz - uRaftPos);
    float wakeRadius = 1.35 + sin(uTime * 6.0 - distToRaft * 4.2) * 0.18;
    float wakeRing = exp(-pow((distToRaft - wakeRadius) * 2.3, 2.0));
    float wakeTrail = exp(-pow(vWorldPos.x - uRaftPos.x, 2.0) * 0.65)
                    * smoothstep(0.0, 1.2, vWorldPos.z - uRaftPos.y)
                    * exp(-(vWorldPos.z - uRaftPos.y) * 0.22)
                    * clamp(uRaftSpeed * 0.16, 0.0, 0.55);
    color += vec3(0.84, 0.94, 1.0) * (wakeRing * 0.18 + wakeTrail * 0.22);

    // Soft sandy shoreline lap foam
    float foamWave = sin(vWorldPos.z * 1.35 + uTime * 2.1 + nA.x * 2.6) * 0.015;
    float foamMask = 1.0 - smoothstep(0.0, 0.055 + foamWave, bankDist);
    float foamBreakup = smoothstep(0.32, 0.82, nB.x * 0.5 + 0.5 + foamMask * 0.35);
    color = mix(color, vec3(0.90, 0.95, 0.98), foamMask * foamBreakup * 0.55);

    // Exponential squared atmospheric fog matching scene.fog
    float fogDist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    // When rendering straight to canvas on Low quality (no EffectComposer), apply ACES + sRGB here
    if (uEncodeSRGB > 0.5) {
      color = toSRGB(acesApprox(color * 1.08));
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function createWaterMaterial({ textures, reflectionTarget, preset, palette }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uReflectionMap: { value: reflectionTarget ? reflectionTarget.texture : null },
      uNormalMapA: { value: textures.waterNormalA },
      uNormalMapB: { value: textures.waterNormalB },
      uRoughnessMap: { value: textures.waterRoughness },
      uHasReflection: { value: reflectionTarget && preset.planarReflection ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.38, -0.74).normalize() },
      uSunColor: { value: new THREE.Color(palette.sunColor) },
      uDeepColor: { value: new THREE.Color(palette.waterDeep) },
      uShallowColor: { value: new THREE.Color(palette.waterShallow) },
      uSkyHorizon: { value: new THREE.Color(palette.skyHorizon) },
      uSkyTop: { value: new THREE.Color(palette.skyMid) },
      uFogColor: { value: new THREE.Color(palette.fogColor) },
      uFogDensity: { value: preset.fogDensity },
      uRaftPos: { value: new THREE.Vector2(9, 40) },
      uRaftSpeed: { value: 0 },
      uEncodeSRGB: { value: preset.postProcessing ? 0.0 : 1.0 },
    },
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
    depthWrite: true,
    transparent: false,
  });
}

// Compute planar reflection mirror camera across horizontal plane y = waterY
export function updatePlanarReflectionCamera(mainCamera, reflCamera, waterY = 0) {
  reflCamera.fov = mainCamera.fov;
  reflCamera.aspect = mainCamera.aspect;
  reflCamera.near = mainCamera.near;
  reflCamera.far = mainCamera.far;

  reflCamera.position.set(
    mainCamera.position.x,
    2 * waterY - mainCamera.position.y,
    mainCamera.position.z
  );

  // Mirror look direction across y = waterY plane
  const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(mainCamera.quaternion);
  lookDir.y = -lookDir.y;

  const target = reflCamera.position.clone().add(lookDir);
  reflCamera.up.set(0, 1, 0);
  reflCamera.lookAt(target);
  reflCamera.updateMatrixWorld();
  reflCamera.updateProjectionMatrix();
}
