// Final post-processing cinematic color grading + ACES Filmic tone mapping pass
// Performs tone mapping EXACTLY ONCE (no double tone-mapping) after HDR selective bloom.

import * as THREE from 'three';

export const CinematicGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.08 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.12 },
    uVignetteStrength: { value: 0.28 },
    uVignetteRadius: { value: 0.78 },
    uShadowTint: { value: new THREE.Color(0.90, 0.97, 1.06) }, // Cool teal-indigo shadows
    uHighlightTint: { value: new THREE.Color(1.06, 1.01, 0.92) }, // Warm golden-hour highlights
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignetteStrength;
    uniform float uVignetteRadius;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;

    varying vec2 vUv;

    // ACES Filmic tone mapping approximation (Krzysztof Narkowicz)
    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 color) {
      vec3 lo = color * 12.92;
      vec3 hi = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), color));
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 color = max(texel.rgb, vec3(0.0)) * uExposure;

      // Single ACES Filmic tone mapping from linear HDR -> [0, 1]
      color = acesFilm(color);

      // Subtle split-toning: cool shadows, warm golden-hour highlights
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color *= mix(uShadowTint, uHighlightTint, smoothstep(0.18, 0.84, luma));

      // Gentle cinematic S-curve contrast around mid-gray
      color = clamp((color - 0.5) * uContrast + 0.5, 0.0, 1.0);

      // Balanced saturation boost for golden dusk warmth
      luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uSaturation);

      // Subtle edge vignette keeping playfield crisp and bright
      vec2 centered = (vUv - 0.5) * vec2(1.12, 0.92);
      float dist = length(centered);
      float vig = smoothstep(uVignetteRadius, uVignetteRadius - 0.44, dist);
      color *= mix(1.0 - uVignetteStrength, 1.0, vig);

      // Convert final linear color to sRGB for display
      gl_FragColor = vec4(clamp(linearToSRGB(color), 0.0, 1.0), texel.a);
    }
  `,
};
