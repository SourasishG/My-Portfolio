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
import {
  DissolveTexturePack,
  getCachedDissolveTextures,
  prewarmDissolveResources,
  resetCachedDissolveTextures,
} from "@/lib/dissolvePrewarm";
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
  const crossfadeRef = useRef(allowRestVisible ? 1 : 0);
  const hasSyncedFirstScrollRef = useRef(false);
  const smoothPointerRef = useRef(new THREE.Vector2(0, 0));
  const readySignaledRef = useRef(false);
  const texturesBoundRef = useRef(false);
  const warmRenderPendingRef = useRef(false);
  const onReadyRef = useRef(onReady);
  const onDisposeRef = useRef(onDispose);

  useEffect(() => {
    onReadyRef.current = onReady;
    onDisposeRef.current = onDispose;
  }, [onReady, onDispose]);

  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const glPixelRatio = useThree((state) => state.gl.getPixelRatio());
  const glDomElement = useThree((state) => state.gl.domElement);
  const gridSpec = useMemo(() => getDissolveGridSpec(tier, isMobile), [tier, isMobile]);

  const geometry = useMemo(
    () => buildDissolveLatticeGeometry(gridSpec.cols, gridSpec.rows),
    [gridSpec.cols, gridSpec.rows]
  );

  // 1x1 transparent placeholder textures keep initial ShaderMaterial valid before ImageBitmap pack binds
  const fallbackPlaceholders = useMemo(() => {
    const makeOnePx = () => {
      const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
      t.needsUpdate = true;
      return t;
    };
    return {
      colorTexture: makeOnePx(),
      luminanceTexture: makeOnePx(),
      alphaTexture: makeOnePx(),
      weightTexture: makeOnePx(),
    };
  }, []);

  const initialPack = useMemo(() => getCachedDissolveTextures() ?? fallbackPlaceholders, [
    fallbackPlaceholders,
  ]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      readySignaledRef.current = false;
      texturesBoundRef.current = false;
      warmRenderPendingRef.current = false;
      hasSyncedFirstScrollRef.current = false;
      fallbackPlaceholders.colorTexture.dispose();
      fallbackPlaceholders.luminanceTexture.dispose();
      fallbackPlaceholders.alphaTexture.dispose();
      fallbackPlaceholders.weightTexture.dispose();
      resetCachedDissolveTextures();
      onDisposeRef.current?.();
    };
  }, [fallbackPlaceholders]);

  // Decode off-main-thread (`createImageBitmap`), upload to GPU, and pre-compile GLSL in separate micro-tasks under the loader
  useEffect(() => {
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;

    const bindAndWarm = (pack: DissolveTexturePack) => {
      if (cancelled) return;
      markDissolve("textures:decoded"); // [DIAG-TEMP]

      raf1 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        const mat = materialRef.current;
        if (!mat) return;

        mat.uniforms.uColorMap.value = pack.colorTexture;
        mat.uniforms.uLuminanceMap.value = pack.luminanceTexture;
        mat.uniforms.uAlphaMap.value = pack.alphaTexture;
        mat.uniforms.uWeightMap.value = pack.weightTexture;

        gl.initTexture(pack.colorTexture);
        gl.initTexture(pack.luminanceTexture);
        gl.initTexture(pack.alphaTexture);
        gl.initTexture(pack.weightTexture);
        markDissolve("textures:uploaded"); // [DIAG-TEMP]

        raf2 = window.requestAnimationFrame(() => {
          if (cancelled) return;
          const pts = pointsRef.current;
          if (!pts) return;
          // Temporarily visible with uRestFadeIn=0 so shader compiles + 1 warm frame draws invisibly under loader
          pts.visible = true;
          gl.compile(scene, camera);
          markDissolve("shader:compiled"); // [DIAG-TEMP]
          texturesBoundRef.current = true;
          warmRenderPendingRef.current = true;
        });
      });
    };

    const cached = getCachedDissolveTextures();
    if (cached) {
      bindAndWarm(cached);
    } else {
      void prewarmDissolveResources().then(bindAndWarm).catch(() => {
        if (!cancelled) {
          useSceneStore.getState().setDissolveStatus("na");
        }
      });
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [gl, scene, camera]);

  const uniforms = useMemo(
    () => ({
      uColorMap: { value: initialPack.colorTexture },
      uLuminanceMap: { value: initialPack.luminanceTexture },
      uAlphaMap: { value: initialPack.alphaTexture },
      uWeightMap: { value: initialPack.weightTexture },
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
      initialPack,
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

    const needsWarmDraw = warmRenderPendingRef.current && !readySignaledRef.current;

    if (reducedMotion || !texturesBoundRef.current || (!visible && !needsWarmDraw)) {
      points.visible = false;
      return;
    }

    const clampedDelta = Math.min(delta, 0.05);
    const storeState = useSceneStore.getState();

    // Compute progress directly as a pure function of current scrollY every frame (zero delay if scrolled early)
    let targetProgress = 0;
    if (labProgressOverride !== undefined) {
      targetProgress = THREE.MathUtils.clamp(labProgressOverride, 0, 1);
    } else if (typeof window !== "undefined") {
      const bounds = storeState.heroBounds;
      targetProgress = THREE.MathUtils.clamp(
        (Math.max(0, window.scrollY) - bounds.start) / Math.max(1, bounds.range),
        0,
        1
      );
    }

    // Snap instantaneously on first non-zero scroll from rest or first mount so 1 px scrolls respond on Frame 1
    const wasAtRest = smoothProgressRef.current <= 0.0001 && crossfadeRef.current <= 0.001;
    if ((!hasSyncedFirstScrollRef.current && readySignaledRef.current) || (wasAtRest && targetProgress > 0.0001)) {
      hasSyncedFirstScrollRef.current = true;
      smoothProgressRef.current = targetProgress;
    } else {
      const alpha = 1 - Math.exp(-clampedDelta * 22);
      smoothProgressRef.current += (targetProgress - smoothProgressRef.current) * alpha;
    }

    // Smooth ~120ms crossfade whenever uProgress > 0 (even 1 px scroll, zero deadzone)
    const wantsParticles = allowRestVisible || targetProgress > 0.0001 || smoothProgressRef.current > 0.0001;
    if (allowRestVisible) {
      crossfadeRef.current = 1.0;
    } else if (wantsParticles) {
      crossfadeRef.current = Math.min(1.0, crossfadeRef.current + clampedDelta / 0.12);
    } else {
      crossfadeRef.current = Math.max(0.0, crossfadeRef.current - clampedDelta / 0.12);
      if (crossfadeRef.current <= 0.001) {
        smoothProgressRef.current = 0;
      }
    }
    const restFadeIn = needsWarmDraw ? 0.0 : crossfadeRef.current;

    if (
      !needsWarmDraw &&
      ((!allowRestVisible && restFadeIn <= 0.001 && targetProgress <= 0.0001) ||
        (smoothProgressRef.current >= 0.996 && targetProgress >= 0.996))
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

    if (!readySignaledRef.current) {
      points.onAfterRender = () => {
        if (readySignaledRef.current) return;
        readySignaledRef.current = true;
        warmRenderPendingRef.current = false;
        markDissolve("pointcloud:first-frame"); // [DIAG-TEMP]
        onReadyRef.current?.();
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
