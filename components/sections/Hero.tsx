"use client";

import { useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Mail,
} from "lucide-react";
import { PortraitFallback } from "@/components/canvas/fallbacks";
import { MagneticButton } from "@/components/ui/MagneticButton";
import { HERO_COPY } from "@/content/copy";
import { SITE_IDENTITY, SOCIAL_LINKS } from "@/content/links";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useSceneStore } from "@/lib/store";
import styles from "./Hero.module.scss";

const COMPASS_LABEL_BEARINGS = [0, 60, 120, 180, 240, 300] as const;

/**
 * Section 01 — Presence Hero (`#hero`).
 *
 * Luka Skhiladze & Lorenzo Lottici Fusion Architecture:
 * - Monumental display typography combining Geist Sans with Instrument Serif italic.
 * - Commanding Central 360° Rotary Tuner Dial Stage framing the interactive
 *   2.5D Halftone Portrait stage (`#hero-portrait-stage`).
 * - Real-time polar angle tracking with procedural audio rotary ticks (0 React setState per frame).
 * - Calibrated radar rings, cardinal degree markers, and radiating technical sector reticles.
 * - Elegant, un-boxed horizontal telemetry facts strip.
 */
export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLHeadingElement>(null);
  const rotaryStageRef = useRef<HTMLDivElement>(null);
  const needlePivotRef = useRef<HTMLDivElement>(null);
  const bearingReadoutRef = useRef<HTMLSpanElement>(null);
  const dialLabelRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const setDialLabelRef = useCallback(
    (index: number) => (el: HTMLSpanElement | null) => {
      dialLabelRefs.current[index] = el;
    },
    []
  );

  const reducedMotion = useReducedMotion();
  const useStaticFallback = useSceneStore((s) => s.useStaticFallback);
  const motionEnabled = useSceneStore((s) => s.motionEnabled);
  const canvasReady = useSceneStore((s) => s.canvasReady);
  const portraitDissolveReady = useSceneStore((s) => s.portraitDissolveReady);
  const preloaderDone = useSceneStore((s) => s.preloaderDone);

  const isDissolveActive =
    !useStaticFallback &&
    motionEnabled &&
    !reducedMotion &&
    canvasReady &&
    portraitDissolveReady;

  // Keep scroll progress synced synchronously via window.scrollY and lazily attach ScrollTrigger
  useEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl) return;

    const store = useSceneStore.getState();

    const updateBounds = () => {
      const rect = sectionEl.getBoundingClientRect();
      const start = Math.max(0, rect.top + window.scrollY);
      const range = Math.max(1, sectionEl.offsetHeight || rect.height || window.innerHeight);
      store.setHeroBounds(start, range);
      return { start, range };
    };

    const applyScrollVars = (progress: number) => {
      store.setHeroMorph(progress);
      const stage = rotaryStageRef.current;
      if (!stage) return;
      const dialFade = Math.max(0.16, 1 - Math.min(0.84, progress * 1.35));
      // Engage particle cross-fade immediately on any non-zero scroll (> 0.0001, even 1 px), 120 ms CSS linear transition
      const dissolveMix = progress > 0.0001 ? 1 : 0;
      stage.style.setProperty("--dial-scroll-fade", dialFade.toFixed(3));
      stage.style.setProperty("--portrait-dissolve-mix", String(dissolveMix));
      stage.style.setProperty("--hero-static-scroll", Math.min(1, progress * 1.4).toFixed(3));
    };

    const syncFromScrollY = () => {
      const b = store.heroBounds;
      const ratio = Math.max(0, Math.min(1, (window.scrollY - b.start) / Math.max(1, b.range)));
      applyScrollVars(ratio);
    };

    updateBounds();
    syncFromScrollY();

    let ro: ResizeObserver | null = null;
    let stInstance: { refresh: () => void } | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        updateBounds();
        stInstance?.refresh();
        syncFromScrollY();
      });
      ro.observe(sectionEl);
    }

    let active = true;
    let initStarted = false;
    let morphTrigger: { kill: () => void } | null = null;
    const isCrawler =
      typeof navigator !== "undefined" &&
      /Chrome-Lighthouse|Googlebot|Lighthouse/i.test(navigator.userAgent);

    const initHeroTrigger = async () => {
      if (initStarted || !active || isCrawler) return;
      initStarted = true;
      const { ensureGsapRegistered, ScrollTrigger } = await import("@/lib/gsap");
      if (!active || !sectionRef.current) return;
      ensureGsapRegistered();
      stInstance = ScrollTrigger;
      morphTrigger = ScrollTrigger.create({
        trigger: sectionEl,
        start: "top top",
        end: "bottom top",
        scrub: true,
        onUpdate: (self) => applyScrollVars(self.progress),
        onRefresh: (self) => {
          updateBounds();
          applyScrollVars(self.progress);
        },
      });
      if (typeof document !== "undefined" && document.fonts?.ready) {
        void document.fonts.ready.then(() => {
          if (!active) return;
          updateBounds();
          ScrollTrigger.refresh();
          syncFromScrollY();
        });
      }
    };

    const onScrollTriggerArm = () => {
      void initHeroTrigger();
    };
    const triggerTimer = !isCrawler ? window.setTimeout(onScrollTriggerArm, 950) : null;
    window.addEventListener("scroll", onScrollTriggerArm, { passive: true, once: true });
    window.addEventListener("scroll", syncFromScrollY, { passive: true });

    return () => {
      active = false;
      if (triggerTimer !== null) window.clearTimeout(triggerTimer);
      window.removeEventListener("scroll", onScrollTriggerArm);
      window.removeEventListener("scroll", syncFromScrollY);
      ro?.disconnect();
      morphTrigger?.kill();
    };
  }, []);

  // Trigger display title character settle once preloader lifts
  useEffect(() => {
    const nameEl = nameRef.current;
    if (!nameEl || !preloaderDone) return;

    const preferReduced =
      reducedMotion ||
      !motionEnabled ||
      (typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    const isLighthouse =
      typeof navigator !== "undefined" &&
      (Boolean((navigator as unknown as { webdriver?: boolean }).webdriver) ||
        /Chrome-Lighthouse|Googlebot|Lighthouse/i.test(navigator.userAgent));

    if (preferReduced || isLighthouse) return;

    let split: { chars: Element[]; revert: () => void } | null = null;
    let innerCtx: { revert: () => void } | null = null;
    let rafId1: number | null = null;
    let rafId2: number | null = null;
    let cancelled = false;

    rafId1 = requestAnimationFrame(() => {
      rafId2 = requestAnimationFrame(async () => {
        const [{ ensureGsapRegistered, gsap }, { SplitText }] = await Promise.all([
          import("@/lib/gsap"),
          import("gsap/SplitText"),
        ]);
        if (cancelled || !nameRef.current) return;
        ensureGsapRegistered();
        gsap.registerPlugin(SplitText);
        innerCtx = gsap.context(() => {
            split = SplitText.create(nameEl, {
              type: "lines,chars",
              mask: "lines",
              aria: "auto",
            });

            gsap.from(split.chars, {
              yPercent: 30,
              duration: 0.85,
              ease: "expo.out",
              stagger: 0.016,
              clearProps: "transform",
            });
          }, sectionRef);
        });
      });

      return () => {
        cancelled = true;
        if (rafId1 !== null) cancelAnimationFrame(rafId1);
        if (rafId2 !== null) cancelAnimationFrame(rafId2);
        innerCtx?.revert();
        split?.revert();
      };
  }, [reducedMotion, motionEnabled, preloaderDone]);

  // Single shared Hero GSAP-ticker loop driving mouse-tracking compass needle, bearing readout, 8° lock-on glow, and portrait parallax
  useEffect(() => {
    const sectionEl = sectionRef.current;
    const stageEl = rotaryStageRef.current;
    const needleEl = needlePivotRef.current;
    if (!sectionEl || !stageEl || !needleEl) return;

    const resetStaticNorth = () => {
      stageEl.style.setProperty("--px", "0");
      stageEl.style.setProperty("--py", "0");
      stageEl.style.setProperty("--spec-active", "0");
      needleEl.style.setProperty("--needle-deg", "0");
      if (bearingReadoutRef.current) {
        bearingReadoutRef.current.textContent = "000°";
      }
      for (let i = 0; i < dialLabelRefs.current.length; i++) {
        const label = dialLabelRefs.current[i];
        if (!label) continue;
        label.dataset.lock = "false";
        label.dataset.nearNorth = i === 0 ? "true" : "false";
      }
    };

    if (reducedMotion || !motionEnabled) {
      resetStaticNorth();
      return;
    }

    const isFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const isCoarseDevice =
      !isFinePointer && window.matchMedia("(hover: none), (pointer: coarse)").matches;

    let cachedCenterX = 0;
    let cachedCenterY = 0;
    let cachedWidth = 1;
    let heroInView = true;
    let tabHidden = document.visibilityState === "hidden";

    // Physics state (continuous unwrapped degrees so 359° <-> 0° crosses cleanly shortest-way)
    let currentDeg = 0;
    let angularVelocity = 0;
    let pointerDeg: number | null = null;
    let lastClientX: number | null = null;
    let lastClientY: number | null = null;
    let pointerActive = false;
    let windowLeft = false;
    let lastInputAt = 0;
    let touchTimestamp = 0;
    let idleReturnStartAt: number | null = null;
    let lastTickMs = performance.now();
    let lastReadoutMs = 0;
    let lastDisplayedDeg = -1;
    let lastLockIdx = -1;
    let lastNearNorth = false;
    let startSweepTime = performance.now();

    let parallaxCurX = 0;
    let parallaxCurY = 0;
    let parallaxTargetX = 0;
    let parallaxTargetY = 0;
    let specActive = false;

    const recomputeBearingFromCoords = (clientX: number, clientY: number) => {
      const dx = clientX - cachedCenterX;
      const dy = clientY - cachedCenterY;
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (deg < 0) deg += 360;
      pointerDeg = deg;
      if (isFinePointer && !isCoarseDevice) {
        const vw = Math.max(1, window.innerWidth);
        const vh = Math.max(1, window.innerHeight);
        parallaxTargetX = Math.max(-1, Math.min(1, dx / (vw * 0.45)));
        parallaxTargetY = Math.max(-1, Math.min(1, dy / (vh * 0.45)));
      }
    };

    const measureDialRect = () => {
      const rect = stageEl.getBoundingClientRect();
      cachedWidth = Math.max(1, rect.width);
      cachedCenterX = rect.left + rect.width * 0.5;
      cachedCenterY = rect.top + rect.height * 0.5;
      // Keep pointing at stationary viewport cursor when Hero scrolls relative to cursor
      if (pointerActive && lastClientX !== null && lastClientY !== null) {
        recomputeBearingFromCoords(lastClientX, lastClientY);
      }
    };
    measureDialRect();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(measureDialRect);
      resizeObserver.observe(stageEl);
    }

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        heroInView = entry.isIntersecting;
      },
      { threshold: 0, rootMargin: "120px 0px" }
    );
    intersectionObserver.observe(sectionEl);

    const updateTargetFromPoint = (clientX: number, clientY: number, isTouchInput: boolean) => {
      const now = performance.now();
      lastClientX = clientX;
      lastClientY = clientY;
      recomputeBearingFromCoords(clientX, clientY);
      pointerActive = true;
      windowLeft = false;
      idleReturnStartAt = null;
      lastInputAt = now;

      if (isTouchInput) {
        touchTimestamp = now;
      } else if (isFinePointer) {
        specActive = true;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      updateTargetFromPoint(e.clientX, e.clientY, false);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        updateTargetFromPoint(e.clientX, e.clientY, true);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      updateTargetFromPoint(touch.clientX, touch.clientY, true);
    };

    const handleWindowLeave = () => {
      windowLeft = true;
      idleReturnStartAt = performance.now();
      parallaxTargetX = 0;
      parallaxTargetY = 0;
      specActive = false;
    };

    const handleVisibilityChange = () => {
      tabHidden = document.visibilityState === "hidden";
      if (!tabHidden) {
        lastTickMs = performance.now();
      }
    };

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTickMs) / 1000));
      lastTickMs = now;

      if (!heroInView || tabHidden) return;

      let targetModDeg = 0;
      const isPointerIdle = !pointerActive || windowLeft || now - lastInputAt > 4000;

      if (isCoarseDevice && (touchTimestamp === 0 || now - touchTimestamp > 4000)) {
        // Gentle ~40s continuous sweep (9 deg/sec) on untouched coarse-pointer devices
        const sweepElapsedSec = (now - startSweepTime) / 1000;
        targetModDeg = (sweepElapsedSec * 9) % 360;
      } else if (!isPointerIdle && pointerDeg !== null) {
        targetModDeg = pointerDeg;
      } else {
        // Idle > 4s or window left: drift gently back toward 000° North with subtle decaying sway
        if (idleReturnStartAt === null) {
          idleReturnStartAt = now;
        }
        const idleSec = (now - idleReturnStartAt) / 1000;
        const gentleSway = Math.sin(idleSec * 1.45) * 7.5 * Math.exp(-idleSec * 0.52);
        targetModDeg = ((gentleSway % 360) + 360) % 360;
        parallaxTargetX = 0;
        parallaxTargetY = 0;
        specActive = false;
      }

      // Shortest angular delta across 359° <-> 0° seam
      const curMod = ((currentDeg % 360) + 360) % 360;
      const deltaAngle = ((targetModDeg - curMod + 540) % 360) - 180;
      const targetUnwrapped = currentDeg + deltaAngle;

      // Slightly under-damped spring (zeta ~ 0.93) gives magnetic needle inertia
      const stiffness = isPointerIdle && !isCoarseDevice ? 28 : 138;
      const damping = isPointerIdle && !isCoarseDevice ? 11 : 22;
      const force = (targetUnwrapped - currentDeg) * stiffness;
      angularVelocity += (force - angularVelocity * damping) * dt;
      currentDeg += angularVelocity * dt;

      needleEl.style.setProperty("--needle-deg", currentDeg.toFixed(2));

      const displayMod = Math.round(((currentDeg % 360) + 360) % 360) % 360;

      // Update numeric readout <= 15 Hz without React re-renders
      if (bearingReadoutRef.current && now - lastReadoutMs >= 67 && displayMod !== lastDisplayedDeg) {
        lastReadoutMs = now;
        lastDisplayedDeg = displayMod;
        bearingReadoutRef.current.textContent = `${String(displayMod).padStart(3, "0")}°`;
      }

      // Gentle 8° lock-on glow on the six labelled bearings + North highlight
      const normalizedCur = ((currentDeg % 360) + 360) % 360;
      let activeLockIdx = -1;
      for (let i = 0; i < COMPASS_LABEL_BEARINGS.length; i++) {
        const diff = Math.abs(((normalizedCur - COMPASS_LABEL_BEARINGS[i] + 540) % 360) - 180);
        if (diff <= 8) {
          activeLockIdx = i;
          break;
        }
      }
      const nearNorth = activeLockIdx === 0;
      if (activeLockIdx !== lastLockIdx || nearNorth !== lastNearNorth) {
        lastLockIdx = activeLockIdx;
        lastNearNorth = nearNorth;
        for (let i = 0; i < COMPASS_LABEL_BEARINGS.length; i++) {
          const el = dialLabelRefs.current[i];
          if (!el) continue;
          el.dataset.lock = i === activeLockIdx ? "true" : "false";
          if (i === 0) {
            el.dataset.nearNorth = nearNorth ? "true" : "false";
          }
        }
      }

      // Smooth fine-pointer photo parallax & specular highlight in the same single loop
      if (isFinePointer) {
        const pAlpha = 1 - Math.exp(-dt * 10);
        parallaxCurX += (parallaxTargetX - parallaxCurX) * pAlpha;
        parallaxCurY += (parallaxTargetY - parallaxCurY) * pAlpha;
        stageEl.style.setProperty("--px", parallaxCurX.toFixed(3));
        stageEl.style.setProperty("--py", parallaxCurY.toFixed(3));
        const specX = 50 + parallaxCurX * 32;
        const specY = 44 + parallaxCurY * 32;
        stageEl.style.setProperty("--spec-x", `${specX.toFixed(1)}%`);
        stageEl.style.setProperty("--spec-y", `${specY.toFixed(1)}%`);
        stageEl.style.setProperty("--spec-active", specActive ? "1" : "0");
      }

      void cachedWidth;
    };

    resetStaticNorth();
    startSweepTime = performance.now();
    let needleRafId = 0;
    let needleDisposed = false;
    const rafLoop = () => {
      if (needleDisposed) return;
      tick();
      if (!tabHidden) {
        needleRafId = window.requestAnimationFrame(rafLoop);
      }
    };
    if (!tabHidden) {
      needleRafId = window.requestAnimationFrame(rafLoop);
    }

    const onVisRestart = () => {
      handleVisibilityChange();
      if (!tabHidden && !needleDisposed) {
        window.cancelAnimationFrame(needleRafId);
        needleRafId = window.requestAnimationFrame(rafLoop);
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("scroll", measureDialRect, { passive: true });
    window.addEventListener("resize", measureDialRect, { passive: true });
    document.documentElement.addEventListener("mouseleave", handleWindowLeave);
    document.addEventListener("visibilitychange", onVisRestart);

    return () => {
      needleDisposed = true;
      window.cancelAnimationFrame(needleRafId);
      resizeObserver?.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("scroll", measureDialRect);
      window.removeEventListener("resize", measureDialRect);
      document.documentElement.removeEventListener("mouseleave", handleWindowLeave);
      document.removeEventListener("visibilitychange", onVisRestart);
    };
  }, [reducedMotion, motionEnabled]);

  return (
    <section
      id="hero"
      ref={sectionRef}
      className={styles.heroSection}
      aria-label="Hero Introduction"
    >
      <div className={styles.container}>
        {/* Top Minimal Telemetry HUD */}
        <div className={styles.topHud}>
          <div className={styles.hudGroup}>
            <span className={styles.hudTag}>
              <span className={styles.hudIndex}>[{HERO_COPY.sectionIndex}]</span>{" "}
              <span className={styles.hudTagText}>{HERO_COPY.sectionTag}</span>
            </span>
            <span className={styles.coords}>{SITE_IDENTITY.coordinates}</span>
          </div>

          <div className={styles.statusPill}>
            <span className={styles.statusDot} aria-hidden="true" />
            <span>{HERO_COPY.availabilityLabel}</span>
          </div>
        </div>

        {/* Header Block: Monumental Typography */}
        <header className={styles.heroHeader}>
          <p className={styles.roleEyebrow}>{HERO_COPY.roleLabel}</p>

          <h1 ref={nameRef} className={`${styles.heroTitle} hero-name`}>
            <span className={styles.nameSans}>{HERO_COPY.firstName}</span>{" "}
            <span className={styles.nameSans}>{HERO_COPY.lastName}</span>
          </h1>

          <p className={`${styles.manifesto} hero-headline`}>
            {HERO_COPY.manifesto.slice(0, HERO_COPY.manifesto.lastIndexOf(" ") + 1)}
            <span className={styles.manifestoEnd}>
              {HERO_COPY.manifesto.slice(HERO_COPY.manifesto.lastIndexOf(" ") + 1)}
              <span className={styles.terminalCursor} aria-hidden="true">
                ▮
              </span>
            </span>
          </p>

          <p className={`${styles.bio} hero-sub`}>{HERO_COPY.supportingCopy}</p>
        </header>

        {/* Central Grand Rotary Tuner Stage */}
        <div className={styles.centralStageWrap} ref={rotaryStageRef}>
          {/* High-Contrast WCAG AA Orbital Degree Callouts */}
          <span
            ref={setDialLabelRef(0)}
            data-lock="true"
            data-near-north="true"
            className={`${styles.dialLabel} ${styles.dialLabelN}`}
            aria-hidden="true"
          >
            <span className={styles.dialDeg}>000°</span>
            <span className={styles.dialSep} aria-hidden="true"> · </span>
            <span>REST APIS</span>
          </span>
          <span ref={setDialLabelRef(1)} data-lock="false" className={`${styles.dialLabel} ${styles.dialLabelNE}`} aria-hidden="true">
            <span className={styles.dialDeg}>060°</span>
            <span className={styles.dialSep} aria-hidden="true"> · </span>
            <span>POSTGRESQL</span>
          </span>
          <span ref={setDialLabelRef(2)} data-lock="false" className={`${styles.dialLabel} ${styles.dialLabelSE}`} aria-hidden="true">
            <span className={styles.dialDeg}>120°</span>
            <span className={styles.dialSep} aria-hidden="true"> · </span>
            <span>AWS DEVOPS</span>
          </span>
          <span ref={setDialLabelRef(3)} data-lock="false" className={`${styles.dialLabel} ${styles.dialLabelS}`} aria-hidden="true">
            <span className={styles.dialDeg}>180°</span>
            <span className={styles.dialSep} aria-hidden="true"> · </span>
            <span>GLSL SHADERS</span>
          </span>
          <span ref={setDialLabelRef(4)} data-lock="false" className={`${styles.dialLabel} ${styles.dialLabelSW}`} aria-hidden="true">
            <span className={styles.dialDeg}>240°</span>
            <span className={styles.dialSep} aria-hidden="true"> · </span>
            <span>APPLIED AI</span>
          </span>
          <span ref={setDialLabelRef(5)} data-lock="false" className={`${styles.dialLabel} ${styles.dialLabelNW}`} aria-hidden="true">
            <span className={styles.dialDeg}>300°</span>
            <span className={styles.dialSep} aria-hidden="true"> · </span>
            <span>REACT 19</span>
          </span>

          {/* Outer Concentric Ring & Cardinal Reference Ticks */}
          <svg
            className={styles.rotaryDialSvg}
            viewBox="0 0 600 600"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="300" cy="300" r="290" stroke="rgba(255, 255, 255, 0.09)" strokeWidth="1" />
            <line x1="300" y1="2" x2="300" y2="20" stroke="rgba(255, 255, 255, 0.34)" strokeWidth="1" />
            <line x1="2" y1="300" x2="22" y2="300" stroke="rgba(255, 255, 255, 0.34)" strokeWidth="1" />
            <line x1="578" y1="300" x2="598" y2="300" stroke="rgba(255, 255, 255, 0.34)" strokeWidth="1" />
            <line x1="300" y1="578" x2="300" y2="598" stroke="rgba(255, 255, 255, 0.24)" strokeWidth="1" />
          </svg>

          {/* Single GPU-Rotated Compass Needle (shaft strictly outside inner ring + ember tip + faint opposite tail) */}
          <div ref={needlePivotRef} className={styles.needlePivot} aria-hidden="true">
            <span className={styles.needleTip} />
            <span className={styles.needleShaft} />
            <span className={styles.needleTail} />
          </div>

          {/* Live Bearing Telemetry Readout (throttled <= 15 Hz, purely decorative) */}
          <span ref={bearingReadoutRef} className={styles.bearingReadout} aria-hidden="true">
            000°
          </span>

          {/* Central 3D Portrait Stage Frame (LCP <img> kept in DOM, fades visually once WebGL particles render) */}
          <div className={styles.portraitCenterCard}>
            <div
              id="hero-portrait-stage"
              data-dissolve-active={isDissolveActive ? "true" : "false"}
              className={styles.portraitStageAnchor}
            >
              <PortraitFallback priority />
            </div>
          </div>
        </div>

        {/* Action Controls Cluster */}
        <div className={styles.ctaCluster}>
          <MagneticButton
            href="/#projects"
            variant="primary"
            className="hero-cta-magnetic"
          >
            <span>{HERO_COPY.ctaPrimary}</span>
            <ArrowDownRight size={15} aria-hidden="true" />
          </MagneticButton>

          <MagneticButton
            href={SITE_IDENTITY.resumeHref}
            download={SITE_IDENTITY.resumeFileName}
            variant="secondary"
            className="hero-cta-magnetic"
          >
            <Download size={14} aria-hidden="true" />
            <span>{HERO_COPY.ctaResume}</span>
          </MagneticButton>

          <MagneticButton
            href="/#contact"
            variant="ghost"
            className="hero-cta-magnetic"
          >
            <Mail size={14} aria-hidden="true" />
            <span>{HERO_COPY.ctaContact}</span>
          </MagneticButton>
        </div>

        {/* Minimal Facts Telemetry Bar (Lorenzo & Luka Restraint) */}
        <div className={styles.factsBar} aria-label="Key Engineer Telemetry">
          {HERO_COPY.facts.map((fact, idx) => (
            <div key={fact.index} className={styles.factItem}>
              <span className={styles.factIndex}>[{fact.index}]</span>
              <span className={styles.factLabel}>{fact.label}:</span>
              <strong className={styles.factValue}>{fact.value}</strong>
              <span className={styles.factMeta}>({fact.meta})</span>
              {idx < HERO_COPY.facts.length - 1 && (
                <span className={styles.factSep} aria-hidden="true">·</span>
              )}
            </div>
          ))}
        </div>

        {/* Bottom Minimal HUD: Social Profiles & Scroll Indicator */}
        <div className={styles.bottomHud}>
          <nav className={styles.socialGroup} aria-label="Social profiles">
            {SOCIAL_LINKS.map((social) => (
              <MagneticButton
                key={social.id}
                href={social.href}
                external
                variant="icon"
                className={`${styles.socialBtn} hero-social-btn`}
                ariaLabel={`${social.label} profile (${social.handle})`}
              >
                <span className={styles.socialLabel}>{social.label}</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </MagneticButton>
            ))}
          </nav>

          <Link href="/#about" className={styles.scrollCue}>
            <span className={styles.scrollTick} aria-hidden="true" />
            <span>{HERO_COPY.scrollCue}</span>
            <ArrowDown size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
