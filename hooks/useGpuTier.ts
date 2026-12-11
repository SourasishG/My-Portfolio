"use client";

import { useEffect, useState } from "react";
import { getGPUTier } from "detect-gpu";
import { GpuTierLevel, useSceneStore } from "@/lib/store";

export interface GpuProfile {
  tier: GpuTierLevel;
  webglSupported: boolean;
  webglViable: boolean;
  isMobile: boolean;
  ready: boolean;
}

function checkWebGLSupport(): { supported: boolean; renderer: string } {
  if (typeof window === "undefined") return { supported: false, renderer: "" };
  try {
    const canvas = document.createElement("canvas");
    const gl =
      (canvas.getContext("webgl2") as WebGL2RenderingContext | null) ||
      (canvas.getContext("webgl") as WebGLRenderingContext | null);
    if (!gl) return { supported: false, renderer: "" };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "")
      : String(gl.getParameter(gl.RENDERER) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return { supported: true, renderer };
  } catch {
    return { supported: false, renderer: "" };
  }
}

function heuristicTier(renderer: string): GpuTierLevel {
  const isMobileViewport = typeof window !== "undefined" && window.innerWidth < 768;
  if (isMobileViewport) return "low";
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  if (
    typeof window !== "undefined" &&
    window.innerWidth >= 1024 &&
    cores >= 4 &&
    /nvidia|geforce|radeon|apple m|intel.*(iris|arc)|swiftshader/i.test(renderer)
  ) {
    return "high";
  }
  return "mid";
}

/**
 * Classifies client GPU capability asynchronously via `detect-gpu` so scenes
 * degrade gracefully from full particle density -> reduced density -> static SVG/image fallbacks.
 */
export function useGpuTier(): GpuProfile {
  const setStoreTier = useSceneStore((s) => s.setGpuTier);
  const [profile, setProfile] = useState<GpuProfile>({
    tier: "mid",
    webglSupported: true,
    webglViable: true,
    isMobile: false,
    ready: false,
  });

  useEffect(() => {
    let active = true;

    async function probe(): Promise<void> {
      const { supported, renderer } = checkWebGLSupport();
      if (!supported) {
        await Promise.resolve();
        if (!active) return;
        setStoreTier("low");
        setProfile({
          tier: "low",
          webglSupported: false,
          webglViable: false,
          isMobile: window.innerWidth < 768,
          ready: true,
        });
        return;
      }

      // Synchronous immediate classification so Three.js mounts right under the loader without awaiting async tier promises
      const immediateTier = heuristicTier(renderer);
      setStoreTier(immediateTier);
      setProfile({
        tier: immediateTier,
        webglSupported: true,
        webglViable: true,
        isMobile: window.innerWidth < 768,
        ready: true,
      });

      try {
        const result = await getGPUTier({
          override: {
            // Avoid third-party unpkg.com CDN requests; classify hardware cleanly from local WebGL renderer info
            loadBenchmarks: async () => ["5.0.0"] as unknown as never[],
          },
        });
        if (!active) return;

        // Tier 0 / BLOCKLISTED / <15 FPS hardware cannot sustain smooth interactive WebGL.
        const isBenchmarkedFail =
          result.type === "BLOCKLISTED" ||
          result.type === "WEBGL_UNSUPPORTED" ||
          (result.type === "BENCHMARK" && result.tier === 0);

        let mapped: GpuTierLevel = "mid";
        if (result.type === "FALLBACK") {
          const gpuName = result.gpu ?? "";
          const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
          const isDesktopCapable =
            window.innerWidth >= 1024 &&
            cores >= 4 &&
            /nvidia|geforce|radeon|apple m|intel.*(iris|arc)/i.test(gpuName);
          if (window.innerWidth < 768) {
            mapped = "low";
          } else if (isDesktopCapable) {
            mapped = "high";
          } else {
            mapped = "mid";
          }
        } else if (result.tier >= 3) {
          mapped = "high";
        } else if (result.tier === 2) {
          mapped = "mid";
        } else {
          mapped = "low";
        }

        setStoreTier(mapped);
        setProfile({
          tier: mapped,
          webglSupported: true,
          webglViable: !isBenchmarkedFail,
          isMobile: Boolean(result.isMobile) || window.innerWidth < 768,
          ready: true,
        });
      } catch {
        if (!active) return;
        setStoreTier("mid");
        setProfile({
          tier: "mid",
          webglSupported: true,
          webglViable: true,
          isMobile: window.innerWidth < 768,
          ready: true,
        });
      }
    }

    void probe();

    return () => {
      active = false;
    };
  }, [setStoreTier]);

  return profile;
}
