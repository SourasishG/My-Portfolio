import type { GpuTierLevel } from "@/lib/store";

/**
 * Single tuned configuration object for the Hero portrait GPU particle dissolve.
 * Scroll phases and per-tier point budgets live here so Hero and `/lab/portrait-dissolve`
 * always render identical phase curves.
 */
export const PORTRAIT_DISSOLVE_PHASES = {
  /** 0.00 - 0.12: Coherent halftone portrait at rest + subtle fine-pointer clarity/push */
  idleEnd: 0.12,
  /** 0.12 - 0.55: Outer edges/shoulders release first, center glows white, sideways shear/twist */
  dissolveEnd: 0.55,
  /** 0.55 - 0.85: Remaining core breaks apart and drifts down into wavy copper/ember wave ribbons */
  waveEnd: 0.85,
  /** 0.85 - 1.00: Wave field attenuates to ~0 opacity before Section 02 enters center frame */
  fadeEnd: 1.0,
} as const;

export const PORTRAIT_DISSOLVE_PALETTE = {
  boneWhite: "#F4F2EE",
  ember: "#FF5B1F",
  emberBright: "#FF8A57",
  cyanRim: "#4DA8FF",
} as const;

export interface DissolveGridSpec {
  cols: number;
  rows: number;
  basePointScale: number;
  enablePointer: boolean;
  enableWave: boolean;
  dprCap: number;
}

export function getDissolveGridSpec(
  tier: GpuTierLevel,
  isMobile: boolean
): DissolveGridSpec {
  if (isMobile || tier === "low") {
    return {
      cols: 48,
      rows: 56, // 2,688 grid slots (~1.8k-2.3k active silhouette points)
      basePointScale: 1.48,
      enablePointer: false,
      enableWave: false,
      dprCap: 1.5,
    };
  }
  if (tier === "mid") {
    return {
      cols: 68,
      rows: 82, // 5,576 grid slots (~3.6k-4.4k active silhouette points)
      basePointScale: 1.26,
      enablePointer: true,
      enableWave: true,
      dprCap: 1.5,
    };
  }
  return {
    cols: 94,
    rows: 112, // 10,528 grid slots (~6.5k-7.6k active silhouette points)
    basePointScale: 1.08,
    enablePointer: true,
    enableWave: true,
    dprCap: 1.5,
  };
}
