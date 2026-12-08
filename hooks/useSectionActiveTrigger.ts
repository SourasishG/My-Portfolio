"use client";

import { RefObject, useEffect, useState } from "react";

/**
 * Defers heavy ScrollTrigger / layout initialization on below-the-fold sections
 * until the visitor approaches the section, starts scrolling, or idle settles
 * after first paint — eliminating eager layout thrash (`styleLayout`) on load.
 */
export function useSectionActiveTrigger(
  targetRef: RefObject<Element | null>,
  fallbackDelayMs = 3600
): boolean {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (armed || typeof window === "undefined") return;

    // Immediate arm if user landed on a deep link / scrolled position
    if (window.scrollY > 24 || window.location.hash.length > 1) {
      const raf = requestAnimationFrame(() => setArmed(true));
      return () => cancelAnimationFrame(raf);
    }

    let done = false;
    const trigger = () => {
      if (done) return;
      done = true;
      setArmed(true);
    };

    const el = targetRef.current;
    let observer: IntersectionObserver | null = null;
    if (el && "IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            trigger();
          }
        },
        { rootMargin: "180px 0px" }
      );
      observer.observe(el);
    }

    const onScrollOrNav = () => {
      if (window.scrollY > 12) trigger();
    };
    window.addEventListener("scroll", onScrollOrNav, { passive: true });
    window.addEventListener("hashchange", trigger, { passive: true });

    let idleId: number | null = null;
    const timerId = window.setTimeout(() => {
      if ("requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(trigger, { timeout: 1200 });
      } else {
        trigger();
      }
    }, fallbackDelayMs);

    return () => {
      done = true;
      observer?.disconnect();
      window.removeEventListener("scroll", onScrollOrNav);
      window.removeEventListener("hashchange", trigger);
      window.clearTimeout(timerId);
      if (idleId !== null && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [armed, fallbackDelayMs, targetRef]);

  return armed;
}
