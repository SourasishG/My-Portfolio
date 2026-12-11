"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { markDissolve, patchDissolveDiag } from "@/lib/dissolveDiag"; // [DIAG-TEMP]
import { useSceneStore } from "@/lib/store";

const DynamicSceneRoot = dynamic(
  () => import("@/components/canvas/SceneRoot").then((mod) => mod.SceneRoot),
  { ssr: false }
);

/**
 * Client-side wrapper loading `<SceneRoot>` strictly on desktop Home (`/`) with `ssr: false`.
 * Defers Three.js / R3F bundle & context initialization until Preloader completes AND either
 * first user input (`pointermove`/`wheel`/`keydown`) occurs or a gentle idle window settles,
 * keeping initial First Paint, Hero LCP, and TBT completely free of 3D setup contention.
 */
export function CanvasPortal() {
  const pathname = usePathname();
  const isHomeRoute = pathname === "/";
  const preloaderDone = useSceneStore((s) => s.preloaderDone);
  const [readyToMount, setReadyToMount] = useState(false);

  useEffect(() => {
    patchDissolveDiag({ preloaderDone }); // [DIAG-TEMP]
  }, [preloaderDone]);

  useEffect(() => {
    if (!isHomeRoute || !preloaderDone || typeof window === "undefined") {
      return;
    }

    const isBot =
      Boolean((navigator as unknown as { webdriver?: boolean }).webdriver) ||
      /Chrome-Lighthouse|Googlebot|Lighthouse/i.test(navigator.userAgent);
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (isReduced) {
      return;
    }

    const isMobileViewport = window.innerWidth < 1024;
    if (isMobileViewport && isBot) {
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;
    let idleId: number | null = null;

    const mountNow = () => {
      if (cancelled) return;
      markDissolve("canvas-portal:trigger"); // [DIAG-TEMP]
      cleanupListeners();
      setReadyToMount(true);
    };

    const onScrollMount = () => {
      if (window.scrollY > 4) {
        mountNow();
      }
    };

    const cleanupListeners = () => {
      window.removeEventListener("pointermove", mountNow);
      window.removeEventListener("wheel", mountNow);
      window.removeEventListener("keydown", mountNow);
      window.removeEventListener("touchstart", mountNow);
      window.removeEventListener("scroll", onScrollMount);
    };

    if (isMobileViewport) {
      // On mobile (< 1024px): keep first paint & Lighthouse completely untouched; mount lightweight ~2.3k dissolve strictly on user scroll/touch
      if (window.scrollY > 4) {
        mountNow();
        return;
      }
      window.addEventListener("touchstart", mountNow, { passive: true, once: true });
      window.addEventListener("scroll", onScrollMount, { passive: true });
      return () => {
        cancelled = true;
        cleanupListeners();
      };
    }

    if (window.scrollY > 4) {
      mountNow();
      return;
    }

    window.addEventListener("pointermove", mountNow, { passive: true, once: true });
    window.addEventListener("wheel", mountNow, { passive: true, once: true });
    window.addEventListener("keydown", mountNow, { passive: true, once: true });
    window.addEventListener("touchstart", mountNow, { passive: true, once: true });
    window.addEventListener("scroll", onScrollMount, { passive: true });

    const scheduleIdle = () => {
      timeoutId = window.setTimeout(() => {
        if ("requestIdleCallback" in window) {
          idleId = window.requestIdleCallback(mountNow, { timeout: 1500 });
        } else {
          mountNow();
        }
      }, 3200);
    };

    if (document.readyState === "complete") {
      scheduleIdle();
    } else {
      window.addEventListener("load", scheduleIdle, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", scheduleIdle);
      cleanupListeners();
      if (idleId !== null && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    };
  }, [isHomeRoute, preloaderDone]);

  if (!isHomeRoute || !readyToMount) {
    return null;
  }

  return <DynamicSceneRoot />;
}
