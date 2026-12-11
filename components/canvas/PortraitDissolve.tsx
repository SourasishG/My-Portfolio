"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  getDissolveGridSpec,
  PORTRAIT_DISSOLVE_PALETTE,
  PORTRAIT_DISSOLVE_PHASES,
} from "@/content/dissolveConfig";
import { markDissolve, patchDissolveDiag } from "@/lib/dissolveDiag"; // [DIAG-TEMP]
import { GpuTierLevel, useSceneStore } from "@/lib/store";
import vertexShader from "@/shaders/portraitDissolve.vert.glsl";
import fragmentShader from "@/shaders/portraitDissolve.frag.glsl";

export interface PortraitDissolveProps {
  tier?: GpuTierLevel;
  isMobile?: boolean;
  reducedMotion?: boolean;
  visible?: boolean;
  viewportSelector?: string;
  /** Optional explicit progress override in `/lab/portrait-dissolve` (0..1) */
  labProgressOverride?: number;
  /** Optional curl noise scale override for lab calibration */
  labCurlScale?: number;
  /** Optional twist/shear multiplier for lab calibration */
  labShearAmp?: number;
  /** Optional world scale when mounted standalone inside `/lab` canvas */
  standaloneScale?: number;
  /** Fired once textures finish decoding cleanly on first frame */
  onReady?: () => void;
  /** Fired on unmount so DOM fallback reappears cleanly */
  onDispose?: () => void;
  /** Keep particles visible at uProgress = 0 (used in `/lab` inspection only; Hero shows crisp photo at rest) */
  allowRestVisible?: boolean;
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Builds a single static GPU lattice BufferGeometry for one `THREE.Points` draw call.
 * Zero per-frame vertex uploads; all dissolve turbulence, shear, and waves run on GPU.
 */
function buildDissolveLatticeGeometry(cols: number, rows: number): THREE.BufferGeometry {
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const gridUvs = new Float32Array(count * 2);
  const seeds = new Float32Array(count * 3);
  const isBgGrid = new Float32Array(count);

  let ptr = 0;
  let uvPtr = 0;
  let seedPtr = 0;

  for (let row = 0; row < rows; row++) {
    const v = rows > 1 ? row / (rows - 1) : 0.5;
    for (let col = 0; col < cols; col++) {
      const u = cols > 1 ? col / (cols - 1) : 0.5;
      const idx = row * cols + col;

      positions[ptr++] = u - 0.5;
      positions[ptr++] = v - 0.5;
      positions[ptr++] = 0;

      gridUvs[uvPtr++] = u;
      gridUvs[uvPtr++] = v;

      seeds[seedPtr++] = deterministicHash(idx * 3 + 1);
      seeds[seedPtr++] = deterministicHash(idx * 3 + 2);
      seeds[seedPtr++] = deterministicHash(idx * 3 + 3);
      isBgGrid[idx] = col % 3 === 0 && row % 3 === 0 ? 1 : 0;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aGridUv", new THREE.BufferAttribute(gridUvs, 2));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute("aIsBgGrid", new THREE.BufferAttribute(isBgGrid, 1));
  // Large bounding sphere prevents frustum culling when particles burst beyond rest plane
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 6.0);
  return geometry;
}

markDissolve("dissolve:chunk-loaded"); // [DIAG-TEMP]

export function PortraitDissolve({
  tier = "high",
  isMobile = false,
  reducedMotion = false,
  visible = true,
  viewportSelector,
  labProgressOverride,
  labCurlScale = 2.6,
  labShearAmp = 1.45,
  standaloneScale = 2.75,
  onReady,
  onDispose,
  allowRestVisible = false,
}: PortraitDissolveProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const anchorElRef = useRef<HTMLElement | null>(null);
  const smoothProgressRef = useRef(0);
  const smoothPointerRef = useRef(new THREE.Vector2(0, 0));
  const readySignaledRef = useRef(false);
  const firstGpuDrawRef = useRef(false); // [DIAG-TEMP]
  const onReadyRef = useRef(onReady);
  const onDisposeRef = useRef(onDispose);

  useEffect(() => {
    onReadyRef.current = onReady;
    onDisposeRef.current = onDispose;
  }, [onReady, onDispose]);

  const glPixelRatio = useThree((state) => state.gl.getPixelRatio());
  const glDomElement = useThree((state) => state.gl.domElement);
  const gridSpec = useMemo(() => getDissolveGridSpec(tier, isMobile), [tier, isMobile]);

  const geometry = useMemo(
    () => buildDissolveLatticeGeometry(gridSpec.cols, gridSpec.rows),
    [gridSpec.cols, gridSpec.rows]
  );

  // Load 4 compact derived textures lazily on client mount and dispose strictly on unmount
  const { colorTexture, luminanceTexture, alphaTexture, weightTexture } = useMemo(() => {
    const loader = new THREE.TextureLoader();

    const color = loader.load("/images/profile/portrait-colour-diffuse.webp");
    color.minFilter = THREE.LinearMipmapLinearFilter;
    color.magFilter = THREE.LinearFilter;
    color.wrapS = THREE.ClampToEdgeWrapping;
    color.wrapT = THREE.ClampToEdgeWrapping;

    const lum = loader.load("/images/profile/portrait-luminance.webp");
    lum.minFilter = THREE.LinearMipmapLinearFilter;
    lum.magFilter = THREE.LinearFilter;
    lum.wrapS = THREE.ClampToEdgeWrapping;
    lum.wrapT = THREE.ClampToEdgeWrapping;

    const alpha = loader.load("/images/profile/portrait-alpha.webp");
    alpha.minFilter = THREE.LinearFilter;
    alpha.magFilter = THREE.LinearFilter;
    alpha.generateMipmaps = false;
    alpha.wrapS = THREE.ClampToEdgeWrapping;
    alpha.wrapT = THREE.ClampToEdgeWrapping;

    const weight = loader.load("/images/profile/portrait-weight.webp");
    weight.minFilter = THREE.LinearFilter;
    weight.magFilter = THREE.LinearFilter;
    weight.generateMipmaps = false;
    weight.wrapS = THREE.ClampToEdgeWrapping;
    weight.wrapT = THREE.ClampToEdgeWrapping;

    return {
      colorTexture: color,
      luminanceTexture: lum,
      alphaTexture: alpha,
      weightTexture: weight,
    };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      readySignaledRef.current = false;
      colorTexture.dispose();
      luminanceTexture.dispose();
      alphaTexture.dispose();
      weightTexture.dispose();
      onDisposeRef.current?.();
    };
  }, [colorTexture, luminanceTexture, alphaTexture, weightTexture]);

  const uniforms = useMemo(
    () => ({
      uColorMap: { value: colorTexture },
      uLuminanceMap: { value: luminanceTexture },
      uAlphaMap: { value: alphaTexture },
      uWeightMap: { value: weightTexture },
      uProgress: { value: 0 },
      uRestFadeIn: { value: allowRestVisible ? 1 : 0 },
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uPointerStrength: { value: gridSpec.enablePointer ? 1.0 : 0.0 },
      uPointSizeBase: { value: gridSpec.basePointScale },
      uPixelRatio: { value: Math.min(glPixelRatio, gridSpec.dprCap) },
      uDotPitchPx: { value: 3.4 },
      uBaseCamZ: { value: 5.05 },
      uPhaseIdleEnd: { value: PORTRAIT_DISSOLVE_PHASES.idleEnd },
      uPhaseDissolveEnd: { value: PORTRAIT_DISSOLVE_PHASES.dissolveEnd },
      uPhaseWaveEnd: { value: PORTRAIT_DISSOLVE_PHASES.waveEnd },
      uWaveSpreadX: { value: 2.6 },
      uWaveSpreadY: { value: 0.72 },
      uEnableWave: { value: gridSpec.enableWave ? 1.0 : 0.0 },
      uCurlScale: { value: labCurlScale },
      uShearAmp: { value: labShearAmp },
      uBoneWhite: { value: new THREE.Color(PORTRAIT_DISSOLVE_PALETTE.boneWhite) },
      uEmber: { value: new THREE.Color(PORTRAIT_DISSOLVE_PALETTE.ember) },
      uEmberBright: { value: new THREE.Color(PORTRAIT_DISSOLVE_PALETTE.emberBright) },
      uCyanRim: { value: new THREE.Color(PORTRAIT_DISSOLVE_PALETTE.cyanRim) },
    }),
    [
      colorTexture,
      luminanceTexture,
      alphaTexture,
      weightTexture,
      allowRestVisible,
      gridSpec.basePointScale,
      gridSpec.dprCap,
      gridSpec.enablePointer,
      gridSpec.enableWave,
      glPixelRatio,
      labCurlScale,
      labShearAmp,
    ]
  );

  useFrame((state, delta) => {
    const points = pointsRef.current;
    const mat = materialRef.current;
    if (!points || !mat) return;

    if (!visible || reducedMotion) {
      points.visible = false;
      return;
    }

    // Signal readiness once all textures finish decoding, even before scrolling
    if (
      !readySignaledRef.current &&
      colorTexture.image &&
      luminanceTexture.image &&
      alphaTexture.image &&
      weightTexture.image
    ) {
      markDissolve("textures:decoded"); // [DIAG-TEMP]
      readySignaledRef.current = true;
      onReadyRef.current?.();
    }

    const clampedDelta = Math.min(delta, 0.05);
    const storeState = useSceneStore.getState();
    const targetProgress =
      labProgressOverride !== undefined ? labProgressOverride : storeState.heroMorph;

    // Smooth scrub damping prevents snapping on fast scroll jumps while keeping responsive lock
    smoothProgressRef.current = THREE.MathUtils.damp(
      smoothProgressRef.current,
      THREE.MathUtils.clamp(targetProgress, 0, 1),
      10,
      clampedDelta
    );

    const restFadeIn = allowRestVisible
      ? 1.0
      : THREE.MathUtils.smoothstep(smoothProgressRef.current, 0.015, 0.125);

    if (
      (!allowRestVisible && restFadeIn <= 0.002 && targetProgress <= 0.015) ||
      (smoothProgressRef.current >= 0.996 && targetProgress >= 0.996)
    ) {
      points.visible = false;
      patchDissolveDiag({
        uProgress: Number(smoothProgressRef.current.toFixed(4)),
        targetProgress: Number(targetProgress.toFixed(4)),
        restFadeIn: Number(restFadeIn.toFixed(4)),
        pointsVisible: false,
        isDissolveActive: readySignaledRef.current,
        scrollY: typeof window !== "undefined" ? window.scrollY : 0,
      }); // [DIAG-TEMP]
      return;
    }

    let currentFitScale = standaloneScale;
    let pointerLocalX = 0;
    let pointerLocalY = 0;

    if (viewportSelector) {
      if (!anchorElRef.current || !anchorElRef.current.isConnected) {
        anchorElRef.current = document.querySelector(viewportSelector);
      }
      const el = anchorElRef.current;
      if (!el) {
        points.visible = false;
        return;
      }

      const rect = el.getBoundingClientRect();
      const canvasRect = glDomElement.getBoundingClientRect();
      const cw = Math.max(1, canvasRect.width);
      const ch = Math.max(1, canvasRect.height);

      if (rect.width <= 0 || rect.height <= 0 || cw <= 0 || ch <= 0) {
        points.visible = false;
        return;
      }

      // Track hero compass anchor while smoothly stabilizing the late wave field inside lower Hero viewport
      const normX = (rect.left - canvasRect.left + rect.width * 0.5) / cw - 0.5;
      const normY = 0.5 - (rect.top - canvasRect.top + rect.height * 0.5) / ch;
      const worldX = normX * state.viewport.width;
      const stageWorldY = normY * state.viewport.height;
      const wavePhaseAnchor = gridSpec.enableWave && stageWorldY > 0.35
        ? THREE.MathUtils.smoothstep(smoothProgressRef.current, 0.48, 0.82)
        : 0;
      const desiredWaveWorldY = -state.viewport.height * 0.14;
      const worldY = THREE.MathUtils.lerp(stageWorldY, desiredWaveWorldY, wavePhaseAnchor);

      const worldW = (rect.width / cw) * state.viewport.width;
      const worldH = (rect.height / ch) * state.viewport.height;
      currentFitScale = Math.min(worldW, worldH);

      points.position.set(worldX, worldY, 0);
      points.scale.setScalar(currentFitScale);

      if (gridSpec.enablePointer) {
        const vw = Math.max(1, window.innerWidth);
        const vh = Math.max(1, window.innerHeight);
        const mouseWindowX = (storeState.pointer.x * 0.5 + 0.5) * vw;
        const mouseWindowY = (1.0 - (storeState.pointer.y * 0.5 + 0.5)) * vh;
        pointerLocalX = (mouseWindowX - (rect.left + rect.width * 0.5)) / Math.max(1, rect.width);
        pointerLocalY = ((rect.top + rect.height * 0.5) - mouseWindowY) / Math.max(1, rect.height);
      }
    } else {
      points.position.set(0, 0, 0);
      points.scale.setScalar(standaloneScale);
      if (gridSpec.enablePointer) {
        pointerLocalX = storeState.pointer.x * 0.8;
        pointerLocalY = storeState.pointer.y * 0.8;
      }
    }

    points.visible = true;

    smoothPointerRef.current.x = THREE.MathUtils.lerp(
      smoothPointerRef.current.x,
      THREE.MathUtils.clamp(pointerLocalX, -0.8, 0.8),
      Math.min(1, clampedDelta * 9)
    );
    smoothPointerRef.current.y = THREE.MathUtils.lerp(
      smoothPointerRef.current.y,
      THREE.MathUtils.clamp(pointerLocalY, -0.8, 0.8),
      Math.min(1, clampedDelta * 9)
    );

    const cappedDpr = Math.min(glPixelRatio, gridSpec.dprCap);
    const pxPerWorldUnit = (state.size.height / Math.max(0.1, state.viewport.height)) * cappedDpr;
    const dotPitchPx = (currentFitScale / Math.max(1, gridSpec.cols)) * pxPerWorldUnit;

    const u = mat.uniforms;
    u.uTime.value = (u.uTime.value as number) + clampedDelta;
    u.uProgress.value = smoothProgressRef.current;
    u.uRestFadeIn.value = restFadeIn;

    if (!firstGpuDrawRef.current) {
      points.onAfterRender = () => {
        if (firstGpuDrawRef.current) return;
        firstGpuDrawRef.current = true;
        markDissolve("textures:uploaded"); // [DIAG-TEMP]
        markDissolve("shader:compiled"); // [DIAG-TEMP]
        markDissolve("pointcloud:first-frame"); // [DIAG-TEMP]
      };
    }
    if (smoothProgressRef.current > 0.0001) {
      markDissolve("uProgress:first-nonzero"); // [DIAG-TEMP]
    }
    patchDissolveDiag({
      uProgress: Number(smoothProgressRef.current.toFixed(4)),
      targetProgress: Number(targetProgress.toFixed(4)),
      restFadeIn: Number(restFadeIn.toFixed(4)),
      pointsVisible: true,
      isDissolveActive: readySignaledRef.current,
      scrollY: typeof window !== "undefined" ? window.scrollY : 0,
    }); // [DIAG-TEMP]
    (u.uPointer.value as THREE.Vector2).copy(smoothPointerRef.current);
    u.uPointerStrength.value = gridSpec.enablePointer ? 1.0 : 0.0;
    u.uDotPitchPx.value = Math.max(1.5, dotPitchPx);
    u.uBaseCamZ.value = Math.max(1.5, state.camera.position.z);
    u.uPixelRatio.value = cappedDpr;
    u.uPointSizeBase.value = gridSpec.basePointScale;
    u.uWaveSpreadX.value = viewportSelector ? 3.15 : 2.65;
    u.uWaveSpreadY.value = 0.92;
    u.uEnableWave.value = gridSpec.enableWave ? 1.0 : 0.0;
    u.uCurlScale.value = labCurlScale;
    u.uShearAmp.value = labShearAmp;

    // Gentle subtle 3D tilt when resting/starting to dissolve
    const tiltAttenuation = 1.0 - THREE.MathUtils.smoothstep(smoothProgressRef.current, 0.15, 0.6);
    points.rotation.y = THREE.MathUtils.lerp(
      points.rotation.y,
      smoothPointerRef.current.x * 0.16 * tiltAttenuation,
      Math.min(1, clampedDelta * 5)
    );
    points.rotation.x = THREE.MathUtils.lerp(
      points.rotation.x,
      -smoothPointerRef.current.y * 0.12 * tiltAttenuation,
      Math.min(1, clampedDelta * 5)
    );
  });

  return (
    <points ref={pointsRef} geometry={geometry} visible={visible} frustumCulled={false}>
      <shaderMaterial
        ref={materialRef}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.NormalBlending}
      />
    </points>
  );
}
