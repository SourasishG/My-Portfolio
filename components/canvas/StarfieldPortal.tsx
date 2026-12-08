"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

const DynamicSolarStarfield = dynamic(
  () => import("@/components/canvas/SolarStarfield").then((mod) => mod.SolarStarfield),
  { ssr: false }
);

/**
 * Single root-level portal mounting `<SolarStarfield />` once across all routes
 * and viewports (desktop & mobile) after initial paint idle slice so Hero LCP stays clean.
 */
export function StarfieldPortal() {
  const pathname = usePathname();
  const isLabRoute = pathname?.startsWith("/lab") ?? false;
  const [readyToMount, setReadyToMount] = useState(false);

  useEffect(() => {
    if (isLabRoute || typeof window === "undefined") {
      return;
    }

    let timeoutId: number | null = null;
    let idleId: number | null = null;

    const scheduleMount = () => {
      if ("requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(() => setReadyToMount(true), {
          timeout: 1200,
        });
      } else {
        timeoutId = setTimeout(() => setReadyToMount(true), 250) as unknown as number;
      }
    };

    if (document.readyState === "complete") {
      scheduleMount();
    } else {
      window.addEventListener("load", scheduleMount, { once: true });
    }

    return () => {
      window.removeEventListener("load", scheduleMount);
      if (idleId !== null && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    };
  }, [isLabRoute]);

  if (isLabRoute || !readyToMount) {
    return null;
  }

  return <DynamicSolarStarfield />;
}
