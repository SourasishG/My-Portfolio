"use client";

export interface DissolveDiagSnapshot {
  uProgress: number;
  targetProgress: number;
  restFadeIn: number;
  pointsVisible: boolean;
  isDissolveActive: boolean;
  heroMorph: number;
  canvasReady: boolean;
  portraitDissolveReady: boolean;
  preloaderDone: boolean;
  scrollY: number;
  naStack?: string;
  marks: Record<string, number>;
  durationsMs: Record<string, number>;
}

declare global {
  interface Window {
    __dissolve?: DissolveDiagSnapshot;
  }
}

function getDiagObj(): DissolveDiagSnapshot | null {
  if (typeof window === "undefined") return null;
  if (!window.__dissolve) {
    window.__dissolve = {
      uProgress: 0,
      targetProgress: 0,
      restFadeIn: 0,
      pointsVisible: false,
      isDissolveActive: false,
      heroMorph: 0,
      canvasReady: false,
      portraitDissolveReady: false,
      preloaderDone: false,
      scrollY: 0,
      marks: {},
      durationsMs: {},
    };
  }
  return window.__dissolve;
}

export function markDissolve(name: string, once = true): number {
  if (typeof window === "undefined" || typeof performance === "undefined") return 0;
  const diag = getDiagObj();
  if (!diag) return 0;
  if (once && diag.marks[name] !== undefined) {
    return diag.marks[name];
  }
  const t = Number(performance.now().toFixed(1));
  try {
    performance.mark(`dissolve:${name}`);
  } catch {
    // Ignore mark failures
  }
  diag.marks[name] = t;
  return t;
}

export function patchDissolveDiag(partial: Partial<DissolveDiagSnapshot>): void {
  const diag = getDiagObj();
  if (!diag) return;
  Object.assign(diag, partial);
}
