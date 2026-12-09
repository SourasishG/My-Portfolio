"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Canvas, useFrame } from "@react-three/fiber";
import { Leva, useControls } from "leva";
import { ArrowLeft } from "lucide-react";
import { PortraitDissolve } from "@/components/canvas/PortraitDissolve";
import { getDissolveGridSpec, PORTRAIT_DISSOLVE_PHASES } from "@/content/dissolveConfig";
import { GpuTierLevel, useSceneStore } from "@/lib/store";
import styles from "./dissolve-lab.module.scss";

const emptySubscribe = () => () => {};

function getInitialParam(name: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

function getPhaseLabel(progress: number): string {
  if (progress < PORTRAIT_DISSOLVE_PHASES.idleEnd) return "0.00–0.12 // INTACT PORTRAIT";
  if (progress < PORTRAIT_DISSOLVE_PHASES.dissolveEnd) return "0.12–0.55 // DISSOLVE, SHEAR & WHITE CORE";
  if (progress < PORTRAIT_DISSOLVE_PHASES.waveEnd) return "0.55–0.85 // WAVE FIELD DRIFT";
  return "0.85–1.00 // WAVE FADE OUT";
}

function AutoPlayDriver({
  active,
  onSample,
}: {
  active: boolean;
  onSample: (val: number) => void;
}) {
  const lastUiSampleRef = React.useRef(-1);

  useFrame((state) => {
    if (!active) return;
    const cycle = (Math.sin(state.clock.elapsedTime * 0.65 - Math.PI * 0.5) + 1) * 0.5;
    useSceneStore.getState().setHeroMorph(cycle);
    const quantized = Math.round(cycle * 50) / 50;
    if (quantized !== lastUiSampleRef.current) {
      lastUiSampleRef.current = quantized;
      onSample(quantized);
    }
  });
  return null;
}

export function PortraitDissolveLabClient() {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!isClient) {
    return (
      <main id="main-content" className={styles.labMain}>
        <div className={styles.stageFrame} />
      </main>
    );
  }

  return <PortraitDissolveLabInteractive />;
}

function PortraitDissolveLabInteractive() {
  const qProgress = Number.parseFloat(getInitialParam("progress") ?? "0");
  const initialProgress = Number.isNaN(qProgress)
    ? 0
    : Math.min(1, Math.max(0, qProgress));

  const qTier = getInitialParam("tier");
  const initialTier: GpuTierLevel =
    qTier === "high" || qTier === "mid" || qTier === "low" ? qTier : "high";

  const [{ uProgress, tier, curlScale, shearAmp, autoPlay }] = useControls(() => ({
    uProgress: { value: initialProgress, min: 0, max: 1, step: 0.005 },
    tier: { value: initialTier, options: ["high", "mid", "low"] },
    curlScale: { value: 2.6, min: 0.8, max: 5.0, step: 0.1 },
    shearAmp: { value: 1.45, min: 0, max: 3.0, step: 0.05 },
    autoPlay: { value: false },
  }));

  const [autoReadout, setAutoReadout] = useState(initialProgress);
  const spec = getDissolveGridSpec(tier as GpuTierLevel, tier === "low");
  const displayedProgress = autoPlay ? autoReadout : uProgress;

  useEffect(() => {
    if (!autoPlay) {
      useSceneStore.getState().setHeroMorph(uProgress);
    }
  }, [uProgress, autoPlay]);

  return (
    <main id="main-content" className={styles.labMain}>
      <Leva collapsed={false} />

      <div className={styles.topBar}>
        <Link href="/" className={styles.backLink}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to Portfolio</span>
        </Link>
        <div className={styles.headingWrap}>
          <span className={styles.eyebrow}>DEV-ONLY // SHADER LAB</span>
          <h1 className={styles.title}>Portrait Dissolve Point Cloud (`/lab/portrait-dissolve`)</h1>
        </div>
      </div>

      <div className={styles.hudRow}>
        <span className={styles.hudPill}>
          PHASE: <span className={styles.hudAccent}>{getPhaseLabel(displayedProgress)}</span>
        </span>
        <span className={styles.hudPill}>
          uProgress: <span className={styles.hudAccent}>{displayedProgress.toFixed(3)}</span>
        </span>
        <span className={styles.hudPill}>
          GRID: {spec.cols}×{spec.rows} ({(spec.cols * spec.rows).toLocaleString()} slots)
        </span>
        <span className={styles.hudPill}>
          TIER: {String(tier).toUpperCase()} · WAVE: {spec.enableWave ? "ON" : "OFF"}
        </span>
      </div>

      <div
        className={styles.stageFrame}
        onPointerMove={(e) => {
          const vw = Math.max(1, window.innerWidth);
          const vh = Math.max(1, window.innerHeight);
          const nx = (e.clientX / vw) * 2 - 1;
          const ny = -((e.clientY / vh) * 2 - 1);
          useSceneStore.getState().setPointer(nx, ny);
        }}
        onPointerLeave={() => {
          useSceneStore.getState().setPointer(0, 0);
        }}
      >
        {/* Inner & Outer Compass Circle Alignment Guides */}
        <div
          id="lab-compass-stage"
          className={styles.compassGuide}
          style={{
            opacity: Math.max(0.18, 1 - Math.min(1, displayedProgress * 1.4)),
          }}
        />
        <div
          className={styles.compassOuterRing}
          style={{
            opacity: Math.max(0.18, 1 - Math.min(1, displayedProgress * 1.3)),
          }}
        />

        <div className={styles.canvasLayer}>
          <Canvas
            camera={{ position: [0, 0, 5.05], fov: 42 }}
            dpr={[1, spec.dprCap]}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
          >
            <AutoPlayDriver active={autoPlay} onSample={setAutoReadout} />
            <PortraitDissolve
              tier={tier as GpuTierLevel}
              isMobile={tier === "low"}
              visible
              allowRestVisible
              viewportSelector="#lab-compass-stage"
              labProgressOverride={autoPlay ? undefined : uProgress}
              labCurlScale={curlScale}
              labShearAmp={shearAmp}
            />
          </Canvas>
        </div>

        <div className={styles.overlayCaption}>
          <span>DETERMINISTIC GPU LATTICE · 1 DRAW CALL · ADDITIVE BLEND</span>
          <span>REVERSIBLE SCRUB CHECK</span>
        </div>
      </div>
    </main>
  );
}
