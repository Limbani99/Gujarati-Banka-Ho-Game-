// RiverSceneRenderer: Modular Three.js orchestrator for Gujarati Banka Ho / First Puff
// Integrates all 6 rendering upgrades:
// 1. Procedural Instancing (InstancedMesh)
// 2. PBR Materials & Procedural Seamless Textures + PMREM Environment
// 3. Real-Time Half-Res Planar Water Reflections (High) / Single-Pass Fresnel (Low)
// 4. Emissive Lighting & Selective HDR UnrealBloom
// 5. Volumetric Lighting & Exponential Atmospheric Haze
// 6. Cinematic Color Grading & ACES Filmic Tone Mapping

import * as THREE from 'three';
import {
  WORLD_SCALE,
  PALETTE,
  LAYER_NO_REFLECT,
  getQualityPreset,
} from './sceneConfig';
import { createProceduralTextures } from './textures';
import { createWaterMaterial, updatePlanarReflectionCamera } from './shaders/waterShader';
import { createVolumetricConeMesh } from './shaders/volumetricShader';
import { buildInstancedWorld } from './instancedWorld';
import {
  buildRiverTerrain,
  buildTeaStallAndFinish,
  buildObstacles,
  buildRaftMesh,
  buildParticleBridge,
} from './entities';
import { createPostProcessingPipeline } from './postProcessing';

export class RiverSceneRenderer {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    this.quality = quality;
    this.preset = getQualityPreset(quality);
    this.disposed = false;
    this.contextLost = false;
    this.time = 0;

    // 1. WebGL Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.preset.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = this.preset.postProcessing
      ? THREE.NoToneMapping
      : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.onContextLost = (e) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestored = () => {
      this.contextLost = false;
    };
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);

    // 2. Scene, Camera, Reflection Camera & Fog
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(PALETTE.fogColor, this.preset.fogDensity);

    this.camera = new THREE.PerspectiveCamera(44, 0.5, 0.5, 360);
    this.camera.layers.enable(LAYER_NO_REFLECT);

    // Reflection camera renders ONLY LAYER_MAIN (skips water, crowd clutter, volumetrics)
    this.reflectionCamera = new THREE.PerspectiveCamera(44, 0.5, 0.5, 360);
    this.waterClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.04);

    // 3. Procedural PBR textures & golden-hour PMREM environment lighting
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(this.preset, this.maxAnisotropy);
    this.scene.background = this.textures.skyEquirect;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.envRT = this.pmrem.fromEquirectangular(this.textures.skyEquirect);
    this.scene.environment = this.envRT.texture;

    // 4. Lighting rig: Warm golden-hour key sun + cool hemisphere sky + gentle back rim
    this.hemiLight = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(PALETTE.sunColor, 2.35);
    this.sunLight.position.set(18, 28, -16);
    this.sunLight.castShadow = this.preset.shadows;
    this.sunLight.shadow.mapSize.set(this.preset.shadowMapSize, this.preset.shadowMapSize);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 90;
    const sc = 24;
    this.sunLight.shadow.camera.left = -sc;
    this.sunLight.shadow.camera.right = sc;
    this.sunLight.shadow.camera.top = sc;
    this.sunLight.shadow.camera.bottom = -sc;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(PALETTE.rimColor, 0.55);
    this.rimLight.position.set(-16, 12, 18);
    this.scene.add(this.rimLight);

    // 5. Optional angled golden-hour volumetric god-ray shafts following camera
    this.godRaysGroup = new THREE.Group();
    this.godRayMats = [];
    if (this.preset.volumetrics) {
      for (let i = 0; i < 3; i++) {
        const ray = createVolumetricConeMesh(0.8, 3.8, 22, '#ffcf88', 0.085, true);
        ray.position.set(-6 + i * 6, 8.5, -10 - i * 4);
        ray.rotation.set(0.18, 0, -0.45);
        ray.layers.set(LAYER_NO_REFLECT);
        this.godRayMats.push(ray.material);
        this.godRaysGroup.add(ray);
      }
    }
    this.scene.add(this.godRaysGroup);

    // 6. Reflection render target (half-res on High)
    this.reflectionTarget = null;
    this.waterMaterial = createWaterMaterial({
      textures: this.textures,
      reflectionTarget: null,
      preset: this.preset,
      palette: PALETTE,
    });

    // 7. Dynamic level groups
    this.levelRoot = new THREE.Group();
    this.scene.add(this.levelRoot);
    this.levelParts = [];
    this.loadedWorldRef = null;
    this.raftMesh = null;
    this.particlesBridge = null;

    // 8. Post-processing composer (created in resize() once canvas dimensions are known)
    this.composerPipeline = null;
    this.width = 360;
    this.height = 740;
    this.resize(canvas.clientWidth || 360, canvas.clientHeight || 740);
  }

  _rebuildRenderTargets() {
    if (this.reflectionTarget) {
      this.reflectionTarget.dispose();
      this.reflectionTarget = null;
    }
    if (this.preset.planarReflection) {
      const rw = Math.max(64, Math.floor(this.width * this.preset.reflectionScale));
      const rh = Math.max(64, Math.floor(this.height * this.preset.reflectionScale));
      this.reflectionTarget = new THREE.WebGLRenderTarget(rw, rh, {
        type: this.renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
      });
    }
    this.waterMaterial.uniforms.uReflectionMap.value = this.reflectionTarget
      ? this.reflectionTarget.texture
      : null;
    this.waterMaterial.uniforms.uHasReflection.value = this.reflectionTarget ? 1.0 : 0.0;
    this.waterMaterial.uniforms.uFogDensity.value = this.preset.fogDensity;

    if (this.composerPipeline) {
      this.composerPipeline.dispose();
      this.composerPipeline = null;
    }
    if (this.preset.postProcessing) {
      this.composerPipeline = createPostProcessingPipeline(
        this.renderer,
        this.scene,
        this.camera,
        this.width,
        this.height,
        this.preset
      );
    }
  }

  resize(width, height) {
    if (this.disposed) return;
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    const dpr = Math.min(window.devicePixelRatio || 1, this.preset.dprCap);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    if (this.composerPipeline) {
      this.composerPipeline.setSize(this.width, this.height, dpr);
    }
    if (this.reflectionTarget) {
      this.reflectionTarget.setSize(
        Math.max(64, Math.floor(this.width * this.preset.reflectionScale)),
        Math.max(64, Math.floor(this.height * this.preset.reflectionScale))
      );
    } else if (this.preset.planarReflection || this.preset.postProcessing) {
      this._rebuildRenderTargets();
    }
  }

  setQuality(quality, world = null) {
    if (this.disposed || quality === this.quality) return;
    this.quality = quality;
    this.preset = getQualityPreset(quality);

    this.renderer.shadowMap.enabled = this.preset.shadows;
    this.sunLight.castShadow = this.preset.shadows;
    this.renderer.toneMapping = this.preset.postProcessing
      ? THREE.NoToneMapping
      : THREE.ACESFilmicToneMapping;
    this.scene.fog.density = this.preset.fogDensity;

    // Rebuild god rays for volumetric toggle
    this.godRaysGroup.clear();
    this.godRayMats.forEach((m) => m.dispose());
    this.godRayMats = [];
    if (this.preset.volumetrics) {
      for (let i = 0; i < 3; i++) {
        const ray = createVolumetricConeMesh(0.8, 3.8, 22, '#ffcf88', 0.085, true);
        ray.position.set(-6 + i * 6, 8.5, -10 - i * 4);
        ray.rotation.set(0.18, 0, -0.45);
        ray.layers.set(LAYER_NO_REFLECT);
        this.godRayMats.push(ray.material);
        this.godRaysGroup.add(ray);
      }
    }

    // Rebuild textures, sky background, PMREM environment & render targets for new preset
    const oldTex = this.textures;
    const oldEnvRT = this.envRT;
    this.textures = createProceduralTextures(this.preset, this.maxAnisotropy);
    this.scene.background = this.textures.skyEquirect;
    this.envRT = this.pmrem.fromEquirectangular(this.textures.skyEquirect);
    this.scene.environment = this.envRT.texture;
    this.waterMaterial.uniforms.uNormalMapA.value = this.textures.waterNormalA;
    this.waterMaterial.uniforms.uNormalMapB.value = this.textures.waterNormalB;
    this.waterMaterial.uniforms.uRoughnessMap.value = this.textures.waterRoughness;
    this.waterMaterial.uniforms.uEncodeSRGB.value = this.preset.postProcessing ? 0.0 : 1.0;

    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
    this.sunLight.shadow.mapSize.set(this.preset.shadowMapSize, this.preset.shadowMapSize);

    this._rebuildRenderTargets();
    this.resize(this.width, this.height);

    const activeWorld = world || this.loadedWorldRef;
    if (activeWorld) {
      this.loadedWorldRef = null;
      this.loadLevel(activeWorld);
    }
    oldEnvRT?.dispose?.();
    oldTex.dispose();
  }

  _clearLevel() {
    while (this.levelRoot.children.length > 0) {
      this.levelRoot.remove(this.levelRoot.children[0]);
    }
    this.levelParts.forEach((part) => part.dispose?.());
    this.levelParts = [];
    this.terrain = null;
    this.instancedWorld = null;
    this.teaStall = null;
    this.obstaclesPart = null;
    this.raftMesh = null;
    this.particlesBridge = null;
  }

  loadLevel(world) {
    if (this.disposed) return;
    this._clearLevel();
    this.loadedWorldRef = world;

    this.terrain = buildRiverTerrain(world, this.textures, this.waterMaterial, this.preset);
    this.instancedWorld = buildInstancedWorld(world, this.textures, this.preset);
    this.teaStall = buildTeaStallAndFinish(world, this.textures, this.preset);
    this.obstaclesPart = buildObstacles(world, this.textures, this.preset, this.maxAnisotropy);
    this.raftMesh = buildRaftMesh(this.textures, this.maxAnisotropy);
    this.particlesBridge = buildParticleBridge(this.textures);

    this.levelParts.push(
      this.terrain,
      this.instancedWorld,
      this.teaStall,
      this.obstaclesPart,
      this.raftMesh,
      this.particlesBridge
    );

    this.levelRoot.add(
      this.terrain.group,
      this.instancedWorld.group,
      this.teaStall.group,
      this.obstaclesPart.group,
      this.raftMesh.group,
      this.particlesBridge.group
    );
  }

  render(world, raft, particleSystem, cameraY, shake = 0, dt = 0.016) {
    if (this.disposed || this.contextLost) return;
    if (this.loadedWorldRef !== world) {
      this.loadLevel(world);
    }

    this.time += Math.min(0.05, Math.max(0.001, dt));

    // Dynamic camera framing so the full 360px river width stays cleanly readable on mobile portraits
    const worldW = (world.width || 360) * WORLD_SCALE;
    const centerX = worldW * 0.5;
    const raftZ = raft.y * WORLD_SCALE;
    const targetZ = (cameraY + this.height * 0.6) * WORLD_SCALE;

    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovHalfTan = Math.tan(vFovRad * 0.5) * this.camera.aspect;
    // Distance required so full river + shoreline crowd frame comfortably
    const desiredHalfWidth = worldW * 0.64;
    const camDist = Math.max(22, Math.min(54, desiredHalfWidth / Math.max(0.32, hFovHalfTan)));

    const shakeX = shake > 0 ? (Math.random() - 0.5) * 0.5 * shake : 0;
    const shakeZ = shake > 0 ? (Math.random() - 0.5) * 0.5 * shake : 0;

    // Elevated ~60-degree perspective angle looking slightly up-river toward Tea Stall & sunset
    const camHeight = camDist * 0.84;
    const camBack = camDist * 0.52;

    this.camera.position.set(centerX + shakeX, camHeight, targetZ + camBack + shakeZ);
    this.camera.lookAt(centerX, 0.25, targetZ - 3.8);
    this.camera.updateMatrixWorld();

    // Keep shadow frustum centered around active river zone for crisp shadows on 4000px rivers
    this.sunLight.position.set(centerX + 16, 26, raftZ - 14);
    this.sunLight.target.position.set(centerX, 0, raftZ - 4);
    this.sunLight.target.updateMatrixWorld();

    // Drift golden-hour god rays gently alongside camera
    this.godRaysGroup.position.set(centerX, 0, targetZ - 2);
    for (let i = 0; i < this.godRayMats.length; i++) {
      this.godRayMats[i].uniforms.uTime.value = this.time;
    }

    // Update water uniforms
    this.waterMaterial.uniforms.uTime.value = this.time;
    this.waterMaterial.uniforms.uRaftPos.value.set(raft.x * WORLD_SCALE, raftZ);
    this.waterMaterial.uniforms.uRaftSpeed.value = Math.hypot(raft.vx, raft.vy);

    // Update animated entities & instanced crowds (align artwork planes perpendicular to camera pitch)
    const camPitchX = -Math.atan2(camHeight - 0.25, camBack + 3.8);
    this.raftMesh.update(raft, this.time, camPitchX);
    this.obstaclesPart.update(this.time, camPitchX);
    this.teaStall.update(this.time);
    this.instancedWorld.update(this.time, targetZ);
    this.particlesBridge.update(particleSystem, this.camera);

    // Real-time planar reflection pass (High quality only, half resolution)
    if (this.reflectionTarget && this.preset.planarReflection) {
      updatePlanarReflectionCamera(this.camera, this.reflectionCamera, 0);
      const prevTarget = this.renderer.getRenderTarget();
      const prevClipping = this.renderer.clippingPlanes;
      const prevShadowAuto = this.renderer.shadowMap.autoUpdate;

      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.clippingPlanes = [this.waterClipPlane];
      this.renderer.setRenderTarget(this.reflectionTarget);
      this.renderer.clear();
      this.renderer.render(this.scene, this.reflectionCamera);

      this.renderer.clippingPlanes = prevClipping;
      this.renderer.shadowMap.autoUpdate = prevShadowAuto;
      this.renderer.setRenderTarget(prevTarget);
    }

    // Render final frame: HDR EffectComposer (Bloom + ACES Grading) or direct hardware render
    if (this.composerPipeline && this.preset.postProcessing) {
      this.composerPipeline.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);

    this._clearLevel();
    this.godRayMats.forEach((m) => m.dispose());
    this.waterMaterial.dispose();
    this.textures?.dispose?.();
    this.envRT?.dispose?.();
    this.pmrem?.dispose?.();
    this.reflectionTarget?.dispose?.();
    this.composerPipeline?.dispose?.();
    this.renderer.dispose();
  }
}
