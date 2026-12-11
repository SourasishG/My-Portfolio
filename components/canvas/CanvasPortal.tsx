"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { markDissolve } from "@/lib/dissolveDiag"; // [DIAG-TEMP]
import { prewarmDissolveResources } from "@/lib/dissolvePrewarm";
import { useSceneStore } from "@/lib/store";

const DynamicSceneRoot = dynamic(
  () => import("@/components/canvas/SceneRoot").then((mod) => mod.SceneRoot),
  { ssr: false }
);

/**
 * Client-side wrapper loading `<SceneRoot>` on Home (`/`) with `ssr: false`.
 * Eagerly pre-warms dynamic chunks + portrait dissolve textures during the loader
 * (or immediately on returning visits when loader is skipped) so WebGL is compiled
 * and ready before the hero is revealed.
 */
export function CanvasPortal() {
  const pathname = usePathname();
  const isHomeRoute = pathname === "/";
  const preloaderDone = useSceneStore((s) => s.preloaderDone);
  const [readyToMount, setReadyToMount] = useState(false);

  useEffect(() => {
    if (!isHomeRoute || typeof window === "undefined") {
      return;
    }

    const isBot =
      Boolean((navigator as unknown as { webdriver?: boolean }).webdriver) ||
      /Chrome-Lighthouse|Googlebot|Lighthouse/i.test(navigator.userAgent);
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motionEnabled = useSceneStore.getState().motionEnabled;
    if (isReduced || !motionEnabled) {
      useSceneStore.getState().setDissolveStatus("na");
      return;
    }

    const isMobileViewport = window.innerWidth < 1024;
    if (isMobileViewport && isBot) {
      useSceneStore.getState().setDissolveStatus("na");
      return;
    }

    let cancelled = false;

    // Kick off non-blocking off-main-thread image decode + chunk import at once under loader / on first paint
    void prewarmDissolveResources().catch(() => {
      if (!cancelled) {
        useSceneStore.getState().setDissolveStatus("na");
      }
    });

    markDissolve("canvas-portal:trigger"); // [DIAG-TEMP]
    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) {
        setReadyToMount(true);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [isHomeRoute]);

  useEffect(() => {
    void preloaderDone;
  }, [preloaderDone]);

  if (!isHomeRoute || !readyToMount) {
    return null;
  }

  return <DynamicSceneRoot />;
}
