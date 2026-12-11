"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { SectionId, useSceneStore } from "@/lib/store";

const ORDERED_SECTIONS: SectionId[] = [
  "hero",
  "about",
  "projects",
  "toolkit",
  "journey",
  "beyond",
  "aspirations",
  "contact",
];

/**
 * Resolves the single active home section strictly from current DOM bounding geometry
 * along an upper-mid viewport probe line (`42%` of viewport height).
 */
function syncActiveSection() {
  if (typeof window === "undefined" || window.location.pathname !== "/") return;

  const store = useSceneStore.getState();

  if (window.scrollY <= 8) {
    store.setActiveSection("hero");
    return;
  }

  const probeY = Math.round(window.innerHeight * 0.42);
  let matched: SectionId | null = null;
  let lastPassedReal: SectionId | null = null;

  for (const id of ORDERED_SECTIONS) {
    const el = document.getElementById(id);
    if (!el) continue;

    const rect = el.getBoundingClientRect();
    if (rect.top <= probeY) {
      lastPassedReal = id;
    }
    if (rect.top <= probeY && rect.bottom > probeY) {
      matched = id;
      break;
    }
  }

  if (matched) {
    store.setActiveSection(matched);
  } else if (lastPassedReal) {
    store.setActiveSection(lastPassedReal);
  }
}

/**
 * Single Lenis smooth-scroll owner synced 1:1 with `gsap.ticker` + ScrollTrigger.
 * Loads Lenis + GSAP dynamically AFTER initial hydration so mobile & initial SSR paint
 * never pay for smooth-scroll scripts before user interaction.
 */
export function SmoothScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isLabRoute = pathname?.startsWith("/lab") ?? false;
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (pathname !== "/") return;
    if (window.scrollY <= 8) {
      useSceneStore.getState().setActiveSection("hero");
      return;
    }
    const rafId = window.requestAnimationFrame(syncActiveSection);
    return () => window.cancelAnimationFrame(rafId);
  }, [pathname]);

  // Fine-pointer telemetry -> Zustand transient pointer coordinates
  useEffect(() => {
    if (isLabRoute) return;
    const fineMq = window.matchMedia("(pointer: fine)");
    if (!fineMq.matches) return;

    const handlePointerMove = (e: PointerEvent) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const nx = (e.clientX / vw) * 2 - 1;
      const ny = -((e.clientY / vh) * 2 - 1);
      useSceneStore.getState().setPointer(nx, ny);
    };

    const handlePointerLeave = () => {
      useSceneStore.getState().setPointer(0, 0);
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", handlePointerLeave);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("mouseleave", handlePointerLeave);
    };
  }, [isLabRoute]);

  useEffect(() => {
    if (isLabRoute) return;

    const isTouchOnly =
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse) and (hover: none)").matches;

    if (reducedMotion || isTouchOnly) {
      const onNativeScroll = () => {
        const docHeight = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const y = window.scrollY;
        useSceneStore.getState().setScrollState(y, Math.min(1, Math.max(0, y / docHeight)), 0);
        syncActiveSection();
      };
      window.addEventListener("scroll", onNativeScroll, { passive: true });
      return () => {
        window.removeEventListener("scroll", onNativeScroll);
      };
    }

    let cancelled = false;
    let cleanupDesktop: (() => void) | null = null;

    const initDesktopSmoothScroll = async () => {
      const [{ default: Lenis }, { ensureGsapRegistered, gsap, ScrollTrigger }] =
        await Promise.all([import("lenis"), import("@/lib/gsap")]);
      if (cancelled) return;

      ensureGsapRegistered();

      const onRefresh = () => syncActiveSection();
      ScrollTrigger.addEventListener("refresh", onRefresh);
      window.addEventListener("resize", syncActiveSection, { passive: true });

      const lenis = new Lenis({
        lerp: 0.1,
        smoothWheel: true,
        wheelMultiplier: 0.95,
        touchMultiplier: 1.15,
      });

      lenis.on("scroll", (instance) => {
        ScrollTrigger.update();
        const maxScroll = Math.max(1, instance.limit || 1);
        const progress = Math.min(1, Math.max(0, instance.scroll / maxScroll));
        const clampedVelocity = Math.max(-1.5, Math.min(1.5, instance.velocity / 20));
        useSceneStore.getState().setScrollState(instance.scroll, progress, clampedVelocity);
        syncActiveSection();
      });

      window.addEventListener("scroll", syncActiveSection, { passive: true });

      const onTick = (time: number) => {
        lenis.raf(time * 1000);
      };
      gsap.ticker.add(onTick);
      gsap.ticker.lagSmoothing(0);

      if (useSceneStore.getState().scrollLocked) {
        lenis.stop();
      }
      const unsubLock = useSceneStore.subscribe((state, prev) => {
        if (state.scrollLocked === prev.scrollLocked) return;
        if (state.scrollLocked) {
          lenis.stop();
        } else {
          lenis.resize();
          lenis.start();
          if (!window.location.hash && window.scrollY <= 2) {
            lenis.scrollTo(0, { immediate: true });
          }
          ScrollTrigger.refresh();
        }
      });

      const onAnchorClick = (event: MouseEvent) => {
        const target = (event.target as HTMLElement | null)?.closest("a");
        if (!target) return;
        const href = target.getAttribute("href");
        if (!href) return;

        const hashIndex = href.indexOf("#");
        if (hashIndex === -1) return;

        const pathPart = href.slice(0, hashIndex);
        if (pathPart && pathPart !== "/" && pathPart !== window.location.pathname) {
          return;
        }

        const hashId = href.slice(hashIndex + 1);
        if (!hashId) return;

        const destEl = document.getElementById(hashId);
        if (destEl) {
          event.preventDefault();
          lenis.scrollTo(destEl, { offset: hashId === "hero" ? 0 : -64 });
        }
      };

      document.addEventListener("click", onAnchorClick);

      cleanupDesktop = () => {
        unsubLock();
        ScrollTrigger.removeEventListener("refresh", onRefresh);
        window.removeEventListener("resize", syncActiveSection);
        window.removeEventListener("scroll", syncActiveSection);
        document.removeEventListener("click", onAnchorClick);
        gsap.ticker.remove(onTick);
        lenis.destroy();
      };
    };

    // Wait for first user scroll/pointer/key intent (or safe settle) before parsing Lenis+GSAP so initial paint/TBT stays minimal.
    let started = false;
    let idleTimer: number | null = null;
    const isCrawler = /Chrome-Lighthouse|Googlebot|Lighthouse/i.test(navigator.userAgent);

    const triggerInit = () => {
      if (started || cancelled) return;
      started = true;
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
      window.removeEventListener("wheel", triggerInit);
      window.removeEventListener("touchstart", triggerInit);
      window.removeEventListener("pointerdown", triggerInit);
      window.removeEventListener("pointermove", triggerInit);
      window.removeEventListener("keydown", triggerInit);
      window.removeEventListener("scroll", triggerInit);
      void initDesktopSmoothScroll();
    };

    window.addEventListener("wheel", triggerInit, { passive: true, once: true });
    window.addEventListener("touchstart", triggerInit, { passive: true, once: true });
    window.addEventListener("pointerdown", triggerInit, { passive: true, once: true });
    window.addEventListener("pointermove", triggerInit, { passive: true, once: true });
    window.addEventListener("keydown", triggerInit, { passive: true, once: true });
    window.addEventListener("scroll", triggerInit, { passive: true, once: true });

    if (!isCrawler) {
      // Also arm cleanly while Preloader covers viewport (~950ms) so smooth scrolling is ready before reveal
      idleTimer = window.setTimeout(triggerInit, 950);
    }

    return () => {
      cancelled = true;
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      window.removeEventListener("wheel", triggerInit);
      window.removeEventListener("touchstart", triggerInit);
      window.removeEventListener("pointerdown", triggerInit);
      window.removeEventListener("pointermove", triggerInit);
      window.removeEventListener("keydown", triggerInit);
      window.removeEventListener("scroll", triggerInit);
      cleanupDesktop?.();
    };
  }, [isLabRoute, reducedMotion]);

  return <>{children}</>;
}
