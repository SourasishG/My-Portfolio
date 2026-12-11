"use client";

import { useEffect, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { markDissolve } from "@/lib/dissolveDiag"; // [DIAG-TEMP]
import { prewarmDissolveResources } from "@/lib/dissolvePrewarm";
import { useSceneStore } from "@/lib/store";

const DynamicSceneRoot = dynamic(
  () => import("@/components/canvas/SceneRoot").then((mod) => mod.SceneRoot),
  { ssr: false }
);

const emptySubscribe = () => () => {};

function getCanMountClient(): boolean {
  if (typeof window === "undefined") return false;
  const isBot =
    Boolean((navigator as unknown as { webdriver?: boolean }).webdriver) ||
    /Chrome-Lighthouse|Googlebot|Lighthouse/i.test(navigator.userAgent);
  const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isMobileViewport = window.innerWidth < 1024;
  return !isReduced && !(isMobileViewport && isBot);
}

/**
 * Client-side wrapper loading `<SceneRoot>` on Home (`/`) with `ssr: false`.
 * Eagerly pre-warms dynamic chunks + portrait dissolve textures during the loader
 * (or immediately on returning visits when loader is skipped) so WebGL is compiled
 * and ready before the hero is revealed.
 */
export function CanvasPortal() {
  const pathname = usePathname();
  const isHomeRoute = pathname === "/";
  const motionEnabled = useSceneStore((s) => s.motionEnabled);
  const canMount = useSyncExternalStore(emptySubscribe, getCanMountClient, () => false);

  useEffect(() => {
    if (!isHomeRoute || typeof window === "undefined") {
      return;
    }

    const store = useSceneStore.getState();
    const clientCanMount = getCanMountClient();
    if (!clientCanMount || !motionEnabled) {
      store.setDissolveStatus("na");
      return;
    }

    if (!store.portraitDissolveReady && store.dissolveStatus === "na") {
      store.setDissolveStatus("pending");
    }

    let cancelled = false;
    markDissolve("canvas-portal:trigger"); // [DIAG-TEMP]
    void prewarmDissolveResources().catch(() => {
      if (!cancelled) {
        useSceneStore.getState().setDissolveStatus("na");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isHomeRoute, canMount, motionEnabled]);

  if (!isHomeRoute || !canMount || !motionEnabled) {
    return null;
  }

  return <DynamicSceneRoot />;
}
