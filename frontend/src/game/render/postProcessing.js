// Selective HDR Bloom + ACES Filmic Color Grading post-processing composer
// Uses WebGL2 MSAA HalfFloatType render target so bloom glows ONLY bright emissives (> 1.0)
// and edges stay crisp without washing out diffuse surfaces or UI.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { CinematicGradingShader } from './shaders/gradingShader';

export function createPostProcessingPipeline(renderer, scene, camera, width, height, preset) {
  const dpr = renderer.getPixelRatio();
  const rtWidth = Math.max(1, Math.floor(width * dpr));
  const rtHeight = Math.max(1, Math.floor(height * dpr));

  const supportsWebGL2 = renderer.capabilities.isWebGL2;
  const target = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    samples: supportsWebGL2 ? preset.msaaSamples : 0,
  });

  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(dpr);
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Selective bloom at half resolution for mobile 60 FPS
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
    preset.bloomStrength,
    preset.bloomRadius,
    preset.bloomThreshold
  );
  composer.addPass(bloomPass);

  // Single final ACES Filmic + split-tone grading + subtle vignette + linear->sRGB pass
  const gradingPass = new ShaderPass(CinematicGradingShader);
  composer.addPass(gradingPass);

  const setSize = (w, h, nextDpr) => {
    composer.setPixelRatio(nextDpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
  };

  const dispose = () => {
    bloomPass.dispose?.();
    composer.dispose?.();
    target.dispose();
  };

  return { composer, bloomPass, gradingPass, setSize, dispose };
}
