// Lightweight additive GLSL volumetric light cone / god-ray shader
// Fresnel edge falloff + longitudinal fade + subtle animated haze shimmer

import * as THREE from 'three';

const VOLUMETRIC_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const VOLUMETRIC_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uInvertY;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    // Edge-softness so cone silhouette never reads as hard geometry
    float ndotv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float edgeFade = pow(ndotv, 1.65);

    // Longitudinal fade: bright near emitter, fading gently into atmosphere
    float along = uInvertY > 0.5 ? (1.0 - vUv.y) : vUv.y;
    float lengthFade = smoothstep(0.0, 0.22, along) * pow(1.0 - along, 1.45);

    // Subtle floating haze / dust shimmer
    float shimmer = 0.88 + 0.12 * sin(vWorldPos.y * 1.4 - uTime * 1.8 + vWorldPos.x * 0.7);

    float alpha = edgeFade * lengthFade * uIntensity * shimmer;
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`;

export function createVolumetricBeamMaterial(color, intensity = 0.26, invertY = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
      uInvertY: { value: invertY ? 1.0 : 0.0 },
    },
    vertexShader: VOLUMETRIC_VERTEX,
    fragmentShader: VOLUMETRIC_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createVolumetricConeMesh(topRadius, bottomRadius, height, color, intensity = 0.26, invertY = false) {
  const geom = new THREE.CylinderGeometry(topRadius, bottomRadius, height, 18, 1, true);
  const mat = createVolumetricBeamMaterial(color, intensity, invertY);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 10;
  return mesh;
}
