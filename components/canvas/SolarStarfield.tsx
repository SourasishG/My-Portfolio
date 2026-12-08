"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { ensureGsapRegistered, gsap } from "@/lib/gsap";
import { GpuTierLevel, useSceneStore } from "@/lib/store";
import styles from "./SolarStarfield.module.scss";

type StarTier = "high" | "mid" | "mobile";

interface ShootingStarState {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  duration: number;
  cooldown: number;
  warmTint: boolean;
}

interface StarSprites {
  coolWhite: HTMLCanvasElement;
  softWhite: HTMLCanvasElement;
  warmBright: HTMLCanvasElement;
  warmEmber: HTMLCanvasElement;
  sunCool: HTMLCanvasElement;
  sunWarm: HTMLCanvasElement;
  cornerAura: HTMLCanvasElement;
}

const PAD = 36;
const DRIFT_VX = 0.935;
const DRIFT_VY = -0.355;
const LAYER_DRIFT_PX_PER_SEC = [2.4, 5.2, 10.2] as const;
const LAYER_SCROLL_PARALLAX = [0.025, 0.065, 0.12] as const;
const LAYER_POINTER_PARALLAX = [4.0, 9.5, 17.0] as const;
const MAX_LINK_SUBSET = 30;
const LINK_MAX_DIST_SQ = 138 * 138;
const MAX_ACTIVE_LINKS = 18;

/**
 * Deterministic PRNG hash in [0, 1) so every tier produces a repeatable sky layout.
 */
function seeded01(index: number, salt: number): number {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function resolveTier(
  width: number,
  storeTier: GpuTierLevel
): {
  tier: StarTier;
  isMobile: boolean;
  count: number;
} {
  const isMobile = width < 768;
  if (isMobile || storeTier === "low") {
    return { tier: "mobile", isMobile, count: 200 };
  }
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  if (width >= 1024 && storeTier === "high" && cores >= 4) {
    return { tier: "high", isMobile: false, count: 960 };
  }
  return { tier: "mid", isMobile: false, count: 560 };
}

function createStarSprite(
  sizePx: number,
  dpr: number,
  coreColor: string,
  haloColor: string,
  withFlare: boolean
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const px = Math.max(16, Math.round(sizePx * dpr));
  canvas.width = px;
  canvas.height = px;

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const half = px * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, coreColor);
  grad.addColorStop(0.14, haloColor);
  grad.addColorStop(0.42, haloColor.replace(/[\d.]+\)$/, "0.10)"));
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, px, px);

  if (withFlare) {
    ctx.save();
    ctx.translate(half, half);

    const drawSpike = (angle: number, len: number, thick: number) => {
      ctx.save();
      ctx.rotate(angle);
      const spikeGrad = ctx.createLinearGradient(-len, 0, len, 0);
      spikeGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      spikeGrad.addColorStop(0.5, haloColor.replace(/[\d.]+\)$/, "0.55)"));
      spikeGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = spikeGrad;
      ctx.fillRect(-len, -thick * 0.5, len * 2, thick);
      ctx.restore();
    };

    const flareLen = half * 0.88;
    const lineThick = Math.max(1, dpr * 0.85);
    drawSpike(0, flareLen, lineThick);
    drawSpike(Math.PI * 0.5, flareLen * 0.88, lineThick);
    ctx.restore();
  }

  return canvas;
}

function createCornerAuraSprite(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const size = 256;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, "rgba(255, 138, 87, 0.045)");
  grad.addColorStop(0.55, "rgba(255, 91, 31, 0.016)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function buildSprites(dpr: number): StarSprites {
  return {
    coolWhite: createStarSprite(14, dpr, "rgba(243, 245, 249, 0.96)", "rgba(220, 233, 255, 0.42)", false),
    softWhite: createStarSprite(14, dpr, "rgba(244, 242, 238, 0.96)", "rgba(244, 242, 238, 0.36)", false),
    warmBright: createStarSprite(16, dpr, "rgba(255, 242, 232, 0.95)", "rgba(255, 138, 87, 0.48)", false),
    warmEmber: createStarSprite(16, dpr, "rgba(255, 214, 192, 0.90)", "rgba(255, 91, 31, 0.44)", false),
    sunCool: createStarSprite(42, dpr, "rgba(255, 255, 255, 0.96)", "rgba(220, 233, 255, 0.42)", true),
    sunWarm: createStarSprite(42, dpr, "rgba(255, 244, 234, 0.96)", "rgba(255, 138, 87, 0.46)", true),
    cornerAura: createCornerAuraSprite(),
  };
}

/**
 * Single persistent site-wide Solar Starfield (Canvas 2D) mounted once in RootLayout.
 * - Hooks into existing `gsap.ticker` (zero extra RAF loop; pauses when tab hidden).
 * - Renders 3 parallax star depth layers with ~11% warm `#FF8A57`/`#FF5B1F` solar tints,
 *   a handful of soft "bright suns" with diffraction flares, and rare shooting streaks.
 * - Draws one crisp static frame and removes ticker listeners when Motion OFF or reduced motion.
 */
export function SolarStarfield() {
  const pathname = usePathname();
  const isLabRoute = pathname?.startsWith("/lab") ?? false;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const preloaderDone = useSceneStore((s) => s.preloaderDone);
  const motionEnabled = useSceneStore((s) => s.motionEnabled);

  const [contextFailed, setContextFailed] = useState(false);

  const engineRef = useRef<{
    width: number;
    height: number;
    dpr: number;
    count: number;
    isMobile: boolean;
    tier: StarTier;
    simTime: number;
    smoothPtrX: number;
    smoothPtrY: number;
    smoothVel: number;
    constellationAlpha: number;
    sprites: StarSprites | null;
    x: Float32Array;
    y: Float32Array;
    layer: Uint8Array;
    radius: Float32Array;
    baseAlpha: Float32Array;
    phase: Float32Array;
    twinkleSpeed: Float32Array;
    wobbleSpeed: Float32Array;
    tint: Uint8Array;
    isSun: Uint8Array;
    linkScratchX: Float32Array;
    linkScratchY: Float32Array;
    shooting: ShootingStarState;
  }>({
    width: 0,
    height: 0,
    dpr: 1,
    count: 0,
    isMobile: false,
    tier: "mid",
    simTime: 0,
    smoothPtrX: 0,
    smoothPtrY: 0,
    smoothVel: 0,
    constellationAlpha: 0,
    sprites: null,
    x: new Float32Array(0),
    y: new Float32Array(0),
    layer: new Uint8Array(0),
    radius: new Float32Array(0),
    baseAlpha: new Float32Array(0),
    phase: new Float32Array(0),
    twinkleSpeed: new Float32Array(0),
    wobbleSpeed: new Float32Array(0),
    tint: new Uint8Array(0),
    isSun: new Uint8Array(0),
    linkScratchX: new Float32Array(MAX_LINK_SUBSET),
    linkScratchY: new Float32Array(MAX_LINK_SUBSET),
    shooting: {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      duration: 0.45,
      cooldown: 6.5,
      warmTint: true,
    },
  });

  useEffect(() => {
    if (isLabRoute) return;
    ensureGsapRegistered();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) {
      queueMicrotask(() => setContextFailed(true));
      return;
    }

    const st = engineRef.current;
    const isAnimated = motionEnabled && !reducedMotion;

    const rebuildField = (vw: number, vh: number, gpuTierSnapshot: GpuTierLevel) => {
      const safeW = Math.max(320, vw);
      const safeH = Math.max(320, vh);
      const resolved = resolveTier(safeW, gpuTierSnapshot);
      const nextDpr = Math.min(window.devicePixelRatio || 1, resolved.isMobile ? 1.25 : 1.5);

      const sizeChanged = Math.abs(st.width - safeW) > 1 || Math.abs(st.height - safeH) > 1;
      const dprChanged = Math.abs(st.dpr - nextDpr) > 0.01 || !st.sprites;
      const tierChanged = st.count !== resolved.count || st.tier !== resolved.tier;

      if (!sizeChanged && !dprChanged && !tierChanged) {
        return;
      }

      st.width = safeW;
      st.height = safeH;
      st.dpr = nextDpr;
      st.isMobile = resolved.isMobile;
      st.tier = resolved.tier;

      canvas.width = Math.round(safeW * nextDpr);
      canvas.height = Math.round(safeH * nextDpr);

      if (dprChanged) {
        st.sprites = buildSprites(nextDpr);
      }

      if (tierChanged) {
        const count = resolved.count;
        st.count = count;
        st.x = new Float32Array(count);
        st.y = new Float32Array(count);
        st.layer = new Uint8Array(count);
        st.radius = new Float32Array(count);
        st.baseAlpha = new Float32Array(count);
        st.phase = new Float32Array(count);
        st.twinkleSpeed = new Float32Array(count);
        st.wobbleSpeed = new Float32Array(count);
        st.tint = new Uint8Array(count);
        st.isSun = new Uint8Array(count);

        const wrapW = safeW + PAD * 2;
        const wrapH = safeH + PAD * 2;
        const sunTarget = resolved.tier === "high" ? 6 : resolved.tier === "mid" ? 5 : 4;

        for (let i = 0; i < count; i++) {
          const rLayer = seeded01(i, 1);
          const l = rLayer < 0.60 ? 0 : rLayer < 0.89 ? 1 : 2;
          st.layer[i] = l;
          st.x[i] = seeded01(i, 2) * wrapW - PAD;
          st.y[i] = seeded01(i, 3) * wrapH - PAD;
          st.phase[i] = seeded01(i, 4) * Math.PI * 2;
          st.twinkleSpeed[i] = 0.45 + seeded01(i, 5) * 1.15;
          st.wobbleSpeed[i] = 0.25 + seeded01(i, 6) * 0.45;

          const sizeBoost = resolved.isMobile ? 1.18 : 1.0;
          if (l === 0) {
            st.radius[i] = (0.55 + seeded01(i, 7) * 0.42) * sizeBoost;
            st.baseAlpha[i] = 0.28 + seeded01(i, 8) * 0.26;
          } else if (l === 1) {
            st.radius[i] = (0.85 + seeded01(i, 7) * 0.5) * sizeBoost;
            st.baseAlpha[i] = 0.42 + seeded01(i, 8) * 0.26;
          } else {
            st.radius[i] = (1.15 + seeded01(i, 7) * 0.62) * sizeBoost;
            st.baseAlpha[i] = 0.56 + seeded01(i, 8) * 0.24;
          }

          // ~89% cool/soft white, ~11% warm solar tint (#FF8A57 / #FF5B1F)
          const tintRoll = seeded01(i, 9);
          if (tintRoll < 0.52) {
            st.tint[i] = 0;
          } else if (tintRoll < 0.89) {
            st.tint[i] = 1;
          } else if (tintRoll < 0.965) {
            st.tint[i] = 2;
          } else {
            st.tint[i] = 3;
          }
          st.isSun[i] = 0;
        }

        // Place bright suns intentionally along outer sky framing margins (avoiding central text overlap)
        const sunSlots: Array<[number, number, number]> = [
          [0.08, 0.14, 1], // upper-left warm sun
          [0.91, 0.20, 0], // upper-right cool sun
          [0.10, 0.78, 0], // lower-left cool sun
          [0.89, 0.84, 1], // lower-right warm sun
          [0.05, 0.46, 0], // left-mid perimeter cool sun
          [0.94, 0.54, 1], // right-mid perimeter warm sun
        ];
        const sunStart = Math.max(0, count - sunTarget);
        for (let s = 0; s < sunTarget; s++) {
          const idx = sunStart + s;
          const [fx, fy, warm] = sunSlots[s % sunSlots.length];
          st.layer[idx] = 2;
          st.x[idx] = safeW * fx;
          st.y[idx] = safeH * fy;
          st.radius[idx] = (resolved.isMobile ? 1.65 : 1.9) + s * 0.08;
          st.baseAlpha[idx] = 0.52;
          st.tint[idx] = warm ? 2 : 0;
          st.isSun[idx] = 1;
        }
      }
    };

    const drawFrame = (dtSec: number, staticOnly: boolean) => {
      const sprites = st.sprites;
      if (!sprites || st.width <= 0 || st.height <= 0) return;

      const dpr = st.dpr;
      const w = st.width;
      const h = st.height;
      const wrapW = w + PAD * 2;
      const wrapH = h + PAD * 2;
      const storeState = useSceneStore.getState();

      if (!staticOnly) {
        st.simTime += dtSec;

        const targetPtrX = st.isMobile ? 0 : storeState.pointer.x;
        const targetPtrY = st.isMobile ? 0 : storeState.pointer.y;
        const ptrLerp = Math.min(1, dtSec * 4.5);
        st.smoothPtrX += (targetPtrX - st.smoothPtrX) * ptrLerp;
        st.smoothPtrY += (targetPtrY - st.smoothPtrY) * ptrLerp;

        const targetVel = Math.max(-1.5, Math.min(1.5, storeState.velocity));
        st.smoothVel += (targetVel - st.smoothVel) * Math.min(1, dtSec * 8);

        const targetLinks =
          !st.isMobile && storeState.activeSection === "toolkit" ? 1 : 0;
        st.constellationAlpha += (targetLinks - st.constellationAlpha) * Math.min(1, dtSec * 4);
      } else {
        st.smoothPtrX = 0;
        st.smoothPtrY = 0;
        st.smoothVel = 0;
        st.constellationAlpha = 0;
        st.shooting.active = false;
      }

      const simT = st.simTime;
      const scrollY = staticOnly ? 0 : storeState.scrollY || 0;
      const ptrShiftFactor = staticOnly || st.isMobile ? 0 : 1;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Subtle pre-baked distant-sun ambient corner aura (<= 4.5% alpha in lower-left)
      const auraSize = Math.max(w, h) * 0.84;
      ctx.globalAlpha = 1;
      ctx.drawImage(
        sprites.cornerAura,
        w * 0.08 - auraSize * 0.5,
        h * 0.92 - auraSize * 0.5,
        auraSize,
        auraSize
      );

      let subsetCount = 0;
      const showLinks = !staticOnly && !st.isMobile && st.constellationAlpha > 0.015;
      const count = st.count;
      const streakStretch = staticOnly ? 0 : Math.min(4.2, Math.abs(st.smoothVel) * 2.8);

      for (let i = 0; i < count; i++) {
        const l = st.layer[i];
        if (!staticOnly && dtSec > 0) {
          const speed = LAYER_DRIFT_PX_PER_SEC[l];
          let nx = st.x[i] + DRIFT_VX * speed * dtSec;
          let ny = st.y[i] + DRIFT_VY * speed * dtSec;

          if (nx > w + PAD) nx -= wrapW;
          else if (nx < -PAD) nx += wrapW;
          if (ny > h + PAD) ny -= wrapH;
          else if (ny < -PAD) ny += wrapH;

          st.x[i] = nx;
          st.y[i] = ny;
        }

        const wobbleAmp = l === 0 ? 1.8 : l === 1 ? 3.2 : 5.0;
        const wobbleX = Math.sin(simT * st.wobbleSpeed[i] + st.phase[i]) * wobbleAmp;
        const wobbleY = Math.cos(simT * st.wobbleSpeed[i] * 0.84 + st.phase[i]) * wobbleAmp;

        const parallaxPtr = LAYER_POINTER_PARALLAX[l] * ptrShiftFactor;
        const parallaxScroll = scrollY * LAYER_SCROLL_PARALLAX[l];

        let screenX = st.x[i] + wobbleX - st.smoothPtrX * parallaxPtr;
        let screenY = st.y[i] + wobbleY + st.smoothPtrY * parallaxPtr - parallaxScroll;

        screenX = ((screenX + PAD) % wrapW + wrapW) % wrapW - PAD;
        screenY = ((screenY + PAD) % wrapH + wrapH) % wrapH - PAD;

        if (screenX < -24 || screenX > w + 24 || screenY < -24 || screenY > h + 24) {
          continue;
        }

        if (showLinks && l >= 1 && subsetCount < MAX_LINK_SUBSET && st.isSun[i] === 0) {
          st.linkScratchX[subsetCount] = screenX;
          st.linkScratchY[subsetCount] = screenY;
          subsetCount++;
        }

        // Keep starlight crisp and visible across the entire sky while dampening large bright halos near central text
        const dxCenter = (screenX / w - 0.5) / 0.45;
        const dyCenter = (screenY / h - 0.5) / 0.46;
        const radialNorm = Math.sqrt(dxCenter * dxCenter + dyCenter * dyCenter);
        const contrastSafety = Math.min(1, 0.62 + Math.max(0, radialNorm - 0.5) * 0.58);

        const twinkle = staticOnly
          ? 0.88
          : 0.68 + 0.32 * Math.sin(simT * st.twinkleSpeed[i] + st.phase[i]);
        const alpha = st.baseAlpha[i] * twinkle * contrastSafety;

        const r = st.radius[i];
        const sun = st.isSun[i] === 1;
        const tintIdx = st.tint[i];

        if (sun) {
          const sunSprite = tintIdx >= 2 ? sprites.sunWarm : sprites.sunCool;
          const drawSize = r * 14.0;
          // Dampen large halo if drift brings a bright sun temporarily into central text zone
          const sunZoneAlpha = radialNorm < 0.85 ? alpha * 0.48 : alpha * 1.18;
          ctx.globalAlpha = Math.min(0.74, sunZoneAlpha);
          ctx.drawImage(
            sunSprite,
            screenX - drawSize * 0.5,
            screenY - drawSize * 0.5,
            drawSize,
            drawSize
          );
        } else {
          const sprite =
            tintIdx === 0
              ? sprites.coolWhite
              : tintIdx === 1
                ? sprites.softWhite
                : tintIdx === 2
                  ? sprites.warmBright
                  : sprites.warmEmber;
          const drawSize = r * 4.4;
          ctx.globalAlpha = Math.min(0.76, alpha);
          ctx.drawImage(
            sprite,
            screenX - drawSize * 0.5,
            screenY - drawSize * 0.5 - streakStretch * (l === 2 ? 0.5 : 0.15),
            drawSize,
            drawSize + (l === 2 ? streakStretch : 0)
          );
        }
      }

      // Ultra-subtle desktop-only constellation links inside `#toolkit`
      if (showLinks && subsetCount > 3) {
        const mix = storeState.toolkitAccentMix;
        const red = Math.round(77 + (179 - 77) * mix);
        const green = Math.round(168 + (136 - 168) * mix);
        const blue = Math.round(255 + (245 - 255) * mix);
        ctx.strokeStyle = `rgb(${red}, ${green}, ${blue})`;
        ctx.lineWidth = 0.75;
        ctx.globalAlpha = st.constellationAlpha * 0.052;
        ctx.beginPath();

        let drawnLinks = 0;
        for (let a = 0; a < subsetCount && drawnLinks < MAX_ACTIVE_LINKS; a++) {
          const ax = st.linkScratchX[a];
          const ay = st.linkScratchY[a];
          let nodeLinks = 0;
          for (let b = a + 1; b < subsetCount && nodeLinks < 2 && drawnLinks < MAX_ACTIVE_LINKS; b++) {
            const dx = ax - st.linkScratchX[b];
            const dy = ay - st.linkScratchY[b];
            if (dx * dx + dy * dy < LINK_MAX_DIST_SQ) {
              ctx.moveTo(ax, ay);
              ctx.lineTo(st.linkScratchX[b], st.linkScratchY[b]);
              nodeLinks++;
              drawnLinks++;
            }
          }
        }
        ctx.stroke();
      }

      // Rare shooting star streak (allocation-free dual-segment trail, strictly skipped in static mode)
      if (!staticOnly) {
        const s = st.shooting;
        if (!s.active) {
          s.cooldown -= dtSec;
          if (s.cooldown <= 0) {
            s.active = true;
            s.age = 0;
            s.duration = 0.38 + Math.random() * 0.18;
            s.x = w * (0.12 + Math.random() * 0.58);
            s.y = h * (0.08 + Math.random() * 0.42);
            const speed = 780 + Math.random() * 340;
            const angle = 0.28 + Math.random() * 0.24;
            s.vx = Math.cos(angle) * speed;
            s.vy = Math.sin(angle) * speed;
            s.warmTint = Math.random() < 0.45;
            s.cooldown = 10 + Math.random() * 5.0;
          }
        } else {
          s.age += dtSec;
          const progress = s.age / s.duration;
          if (progress >= 1) {
            s.active = false;
          } else {
            const headX = s.x + s.vx * s.age;
            const headY = s.y + s.vy * s.age;
            const tailLen = 58 * Math.sin(progress * Math.PI);
            const invMag = 1 / Math.max(1, Math.hypot(s.vx, s.vy));
            const dx = (s.vx * invMag) * tailLen;
            const dy = (s.vy * invMag) * tailLen;

            const fade = Math.sin(progress * Math.PI);
            ctx.lineCap = "round";

            ctx.globalAlpha = fade * 0.2;
            ctx.strokeStyle = s.warmTint ? "#FF8A57" : "#DCE9FF";
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(headX - dx, headY - dy);
            ctx.lineTo(headX - dx * 0.25, headY - dy * 0.25);
            ctx.stroke();

            ctx.globalAlpha = fade * 0.5;
            ctx.strokeStyle = "#FFFDF9";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(headX - dx * 0.32, headY - dy * 0.32);
            ctx.lineTo(headX, headY);
            ctx.stroke();
          }
        }
      }

      ctx.globalAlpha = 1;
    };

    const preservedTier: GpuTierLevel =
      st.count > 0
        ? st.tier === "high"
          ? "high"
          : st.tier === "mid"
            ? "mid"
            : "low"
        : isAnimated
          ? useSceneStore.getState().gpuTier
          : "mid";
    rebuildField(window.innerWidth, window.innerHeight, preservedTier);
    drawFrame(0, !isAnimated);

    let resizeTimer: number | null = null;
    const handleResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        const tierNow: GpuTierLevel =
          st.count > 0 && !isAnimated
            ? st.tier === "high"
              ? "high"
              : st.tier === "mid"
                ? "mid"
                : "low"
            : isAnimated
              ? useSceneStore.getState().gpuTier
              : "mid";
        rebuildField(window.innerWidth, window.innerHeight, tierNow);
        drawFrame(0, !isAnimated || document.hidden);
      }, 150);
    };

    window.addEventListener("resize", handleResize, { passive: true });

    let mobileAccumMs = 0;
    const onTick = (_time: number, deltaMs: number) => {
      if (document.hidden || !isAnimated || !useSceneStore.getState().preloaderDone) return;
      if (st.tier === "mobile") {
        mobileAccumMs += deltaMs;
        if (mobileAccumMs < 32) return;
        const dt = Math.min(mobileAccumMs, 64) * 0.001;
        mobileAccumMs = 0;
        drawFrame(dt, false);
        return;
      }
      const dt = Math.min(deltaMs, 50) * 0.001;
      drawFrame(dt, false);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        gsap.ticker.remove(onTick);
      } else if (isAnimated) {
        gsap.ticker.add(onTick);
      }
    };

    if (isAnimated && !document.hidden) {
      gsap.ticker.add(onTick);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    // Only react to post-mount GPU tier discovery while animation is enabled (never pop static frames)
    const unsubTier = isAnimated
      ? useSceneStore.subscribe((state, prev) => {
          if (state.gpuTier !== prev.gpuTier) {
            rebuildField(window.innerWidth, window.innerHeight, state.gpuTier);
            drawFrame(0, false);
          }
        })
      : undefined;

    return () => {
      unsubTier?.();
      gsap.ticker.remove(onTick);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", handleResize);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    };
  }, [isLabRoute, motionEnabled, reducedMotion]);

  if (isLabRoute) {
    return null;
  }

  if (contextFailed) {
    return (
      <div
        id="solar-starfield"
        data-fallback="css"
        data-visible={preloaderDone ? "true" : "false"}
        className={styles.starfieldFallback}
        aria-hidden="true"
      />
    );
  }

  return (
    <canvas
      id="solar-starfield"
      ref={canvasRef}
      data-visible={preloaderDone ? "true" : "false"}
      className={styles.starfieldCanvas}
      aria-hidden="true"
    />
  );
}
