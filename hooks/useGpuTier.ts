"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { GpuTierLevel, useSceneStore } from "@/lib/store";

export interface GpuProfile {
  tier: GpuTierLevel;
  webglSupported: boolean;
  webglViable: boolean;
  isMobile: boolean;
  ready: boolean;
}

const SSR_PROFILE: GpuProfile = {
  tier: "mid",
  webglSupported: true,
  webglViable: true,
  isMobile: false,
  ready: false,
};

let cachedSyncBaseline: GpuProfile | null = null;
const emptySubscribe = () => () => {};

function getSyncGpuBaseline(): GpuProfile {
  if (typeof window === "undefined") return SSR_PROFILE;
  if (cachedSyncBaseline) return cachedSyncBaseline;

  let webglSupported = false;
  if (typeof window.WebGLRenderingContext !== "undefined") {
    try {
      const probeCanvas = document.createElement("canvas");
      webglSupported = Boolean(
        probeCanvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
          probeCanvas.getContext("webgl", { failIfMajorPerformanceCaveat: false })
      );
    } catch {
      webglSupported = false;
    }
  }
  const isMobile = window.innerWidth < 768;
  const cores = navigator.hardwareConcurrency || 4;
  let tier: GpuTierLevel = "mid";
  if (isMobile) {
    tier = "low";
  } else if (window.innerWidth >= 1024 && cores >= 4) {
    tier = "high";
  }

  cachedSyncBaseline = {
    tier,
    webglSupported,
    webglViable: webglSupported,
    isMobile,
    ready: true,
  };
  return cachedSyncBaseline;
}

/**
 * Classifies client GPU capability using an immediate zero-context synchronous heuristic
 * on mount (avoiding throwaway WebGL context stalls before the persistent `<Canvas>`),
 * refining asynchronously via `detect-gpu` only after idle settle if needed.
 */
export function useGpuTier(): GpuProfile {
  const setStoreTier = useSceneStore((s) => s.setGpuTier);
  const syncBaseline = useSyncExternalStore(
    emptySubscribe,
    getSyncGpuBaseline,
    () => SSR_PROFILE
  );
  const [refinedProfile, setRefinedProfile] = useState<GpuProfile | null>(null);

  useEffect(() => {
    let active = true;
    setStoreTier(syncBaseline.tier);

    if (!syncBaseline.webglSupported) {
      return;
    }

    const timer = window.setTimeout(async () => {
      if (!active) return;
      try {
        const { getGPUTier } = await import("detect-gpu");
        const result = await getGPUTier({
          override: {
            loadBenchmarks: async () => ["5.0.0"] as unknown as never[],
          },
        });
        if (!active) return;

        const isBenchmarkedFail =
          result.type === "BLOCKLISTED" ||
          result.type === "WEBGL_UNSUPPORTED" ||
          (result.type === "BENCHMARK" && result.tier === 0);

        let mapped: GpuTierLevel = syncBaseline.tier;
        if (result.type === "BENCHMARK") {
          mapped = result.tier >= 3 ? "high" : result.tier === 2 ? "mid" : "low";
        } else if (result.type === "FALLBACK") {
          const gpuName = result.gpu ?? "";
          const cores = navigator.hardwareConcurrency || 4;
          const isDesktopCapable =
            window.innerWidth >= 1024 &&
            cores >= 4 &&
            /nvidia|geforce|radeon|apple m|intel.*(iris|arc)|swiftshader/i.test(gpuName);
          mapped = window.innerWidth < 768 ? "low" : isDesktopCapable ? "high" : "mid";
        }

        setStoreTier(mapped);
        setRefinedProfile({
          tier: mapped,
          webglSupported: result.type !== "WEBGL_UNSUPPORTED",
          webglViable: !isBenchmarkedFail,
          isMobile: Boolean(result.isMobile) || window.innerWidth < 768,
          ready: true,
        });
      } catch {
        // Keep sync baseline cleanly
      }
    }, 3800);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [setStoreTier, syncBaseline.tier, syncBaseline.webglSupported]);

  return refinedProfile ?? syncBaseline;
}
