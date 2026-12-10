"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Canvas } from "@react-three/fiber";
import { Leva, useControls } from "leva";
import { ArrowLeft } from "lucide-react";
import { LowPolyEarth } from "@/components/canvas/LowPolyEarth";
import { EARTH_DATA } from "@/content/earth/earthData";
import { GpuTierLevel } from "@/lib/store";
import styles from "./earth-lab.module.scss";

const emptySubscribe = () => () => {};

function getParam(name: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

export function EarthLabClient() {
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

  return <EarthLabInteractive />;
}

function EarthLabInteractive() {
  const qTier = getParam("tier");
  const initialTier: GpuTierLevel =
    qTier === "high" || qTier === "mid" || qTier === "low" ? qTier : "high";
  const freezeInitial = getParam("freeze") === "1";

  const controls = useControls({
    tier: { value: initialTier, options: ["high", "mid", "low"] },
    rotationSpeed: { value: 0.14, min: 0, max: 0.45, step: 0.01 },
    axialTiltDeg: { value: 10, min: -30, max: 30, step: 1 },
    overheadPitchDeg: { value: 32, min: 0, max: 45, step: 1 },
    initialYawDeg: { value: 12, min: -180, max: 180, step: 1 },
    lightAzimuthDeg: { value: 32, min: -90, max: 90, step: 1 },
    lightElevationDeg: { value: 22, min: -45, max: 60, step: 1 },
    lightIntensity: { value: 3.55, min: 0.5, max: 6.0, step: 0.05 },
    ambientIntensity: { value: 0.92, min: 0, max: 2.5, step: 0.02 },
    rimIntensity: { value: 0.5, min: 0, max: 1.5, step: 0.02 },
    treeCount: { value: EARTH_DATA.high.treeCount, min: 0, max: EARTH_DATA.high.treeCount, step: 10 },
    cloudCount: { value: EARTH_DATA.high.cloudCount, min: 0, max: EARTH_DATA.high.cloudCount, step: 1 },
    freezeForCapture: { value: freezeInitial },
  });

  const activeLod = EARTH_DATA[controls.tier as GpuTierLevel];

  return (
    <main id="main-content" className={styles.labMain}>
      <Leva collapsed={false} />

      <div className={styles.topBar}>
        <Link href="/" className={styles.backLink}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to Portfolio</span>
        </Link>
        <div className={styles.headingWrap}>
          <span className={styles.eyebrow}>DEV-ONLY // 3D CALIBRATION LAB</span>
          <h1 className={styles.title}>Low-Poly Earth Calibration (`/lab/earth`)</h1>
        </div>
      </div>

      <div className={styles.hudRow}>
        <span className={styles.hudPill}>
          TIER: <span className={styles.hudAccent}>{String(controls.tier).toUpperCase()}</span>
        </span>
        <span className={styles.hudPill}>
          GLOBE FACES: <span className={styles.hudAccent}>{activeLod.faceCount.toLocaleString()}</span>
        </span>
        <span className={styles.hudPill}>
          TREES (INSTANCED): <span className={styles.hudAccent}>{controls.treeCount}</span>
        </span>
        <span className={styles.hudPill}>
          CLOUDS (INSTANCED): <span className={styles.hudAccent}>{controls.cloudCount}</span>
        </span>
        <span className={styles.hudPill}>
          DRAW CALLS: <span className={styles.hudAccent}>6 (backdrop + stars + corona + globe + trees + clouds)</span>
        </span>
      </div>

      <div id="lab-earth-stage" className={styles.stageFrame}>
        <div className={styles.cornerTL} aria-hidden="true" />
        <div className={styles.cornerTR} aria-hidden="true" />
        <div className={styles.cornerBL} aria-hidden="true" />
        <div className={styles.cornerBR} aria-hidden="true" />

        <Canvas
          camera={{ position: [0, 0, 5.2], fov: 25 }}
          dpr={[1, 1.5]}
          gl={{
            antialias: true,
            alpha: false,
            preserveDrawingBuffer: true,
            powerPreference: "high-performance",
          }}
        >
          <color attach="background" args={["#030407"]} />
          <LowPolyEarth
            tier={controls.tier as GpuTierLevel}
            isMobile={controls.tier === "low"}
            visible
            labOverrides={{
              rotationSpeed: controls.rotationSpeed,
              axialTiltDeg: controls.axialTiltDeg,
              overheadPitchDeg: controls.overheadPitchDeg,
              initialYawDeg: controls.initialYawDeg,
              lightAzimuthDeg: controls.lightAzimuthDeg,
              lightElevationDeg: controls.lightElevationDeg,
              lightIntensity: controls.lightIntensity,
              ambientIntensity: controls.ambientIntensity,
              rimIntensity: controls.rimIntensity,
              treeCount: controls.treeCount,
              cloudCount: controls.cloudCount,
              freezeForCapture: controls.freezeForCapture,
            }}
          />
        </Canvas>
      </div>
    </main>
  );
}
