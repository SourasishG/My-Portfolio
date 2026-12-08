"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let isRegistered = false;

/**
 * Registers GSAP ScrollTrigger once on the client.
 * `SplitText` is code-split cleanly out of the shared runtime and loaded
 * dynamically in Hero only when motion animations actually execute.
 */
export function ensureGsapRegistered() {
  if (typeof window === "undefined" || isRegistered) return;
  gsap.registerPlugin(ScrollTrigger);
  isRegistered = true;
}

export { gsap, ScrollTrigger };
