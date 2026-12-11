"use client";

import { useEffect, useRef, useState } from "react";

import dynamic from "next/dynamic";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Canvas, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { CanvasErrorBoundary } from "@/components/canvas/CanvasErrorBoundary";
import { GrainOverlay } from "@/components/canvas/GrainOverlay";
import { useGpuTier } from "@/hooks/useGpuTier";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { markDissolve, patchDissolveDiag } from "@/lib/dissolveDiag"; // [DIAG-TEMP]
import { prewarmDissolveResources } from "@/lib/dissolvePrewarm";
import { useSceneStore } from "@/lib/store";
import styles from "./SceneRoot.module.scss";

const DynamicContourSphere = dynamic(
  () => import("@/components/canvas/ContourSphere").then((m) => m.ContourSphere),
  { ssr: false }
);
const DynamicProjectReveal = dynamic(
  () => import("@/components/canvas/ProjectReveal").then((m) => m.ProjectReveal),
  { ssr: false }
);
const DynamicLowPolyEarth = dynamic(
  () => import("@/components/canvas/LowPolyEarth").then((m) => m.LowPolyEarth),
  { ssr: false }
);
const DynamicHeroBlob = dynamic(
  () => import("@/components/canvas/HeroBlob").then((m) => m.HeroBlob),
  { ssr: false }
);
import { PortraitDissolve } from "@/components/canvas/PortraitDissolve";

function ResponsiveSceneCamera({ isDesktop }: { isDesktop: boolean }) {
  const { camera } = useThree();

  useEffect(() => {
    camera.position.set(0, 0, isDesktop ? 5.05 : 6.75);
    camera.updateProjectionMatrix();
  }, [camera, isDesktop]);

  return null;
}

/**
 * Single persistent fixed WebGL `<Canvas>` mounted lazily after client hydration.
 * Enforces:
 * - Max 2 active WebGL shaders per viewport (active section shader + S8 GrainOverlay)
 * - Section-adjacent lazy chunk loading via `next/dynamic` so offscreen shaders never
 *   block Hero boot CPU/GPU compilation
 * - Automatic GPU tier scaling & fallback trigger on context loss or low GPU
 * - Pauses loop cleanly when browser tab is hidden (`visibilitychange`)
 * - Full bypass when `prefers-reduced-motion: reduce` is enabled
 */
export function SceneRoot() {
  const pathname = usePathname();
  const isLabRoute = pathname?.startsWith("/lab") ?? false;

  const gpuProfile = useGpuTier();
  const reducedMotion = useReducedMotion();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const preloaderDone = useSceneStore((s) => s.preloaderDone);
  const portraitDissolveReady = useSceneStore((s) => s.portraitDissolveReady);
  const activeSection = useSceneStore((s) => s.activeSection);
  const webglFailed = useSceneStore((s) => s.webglFailed);
  const motionEnabled = useSceneStore((s) => s.motionEnabled);
  const setWebglFailed = useSceneStore((s) => s.setWebglFailed);
  const setUseStaticFallback = useSceneStore((s) => s.setUseStaticFallback);
  const setCanvasReady = useSceneStore((s) => s.setCanvasReady);
  const setPortraitDissolveReady = useSceneStore((s) => s.setPortraitDissolveReady);
  const setDissolveStatus = useSceneStore((s) => s.setDissolveStatus);
  const setEarthReady = useSceneStore((s) => s.setEarthReady);

  useEffect(() => {
    markDissolve("sceneroot:mounted"); // [DIAG-TEMP]
    void prewarmDissolveResources();
  }, []);

  const [tabHidden, setTabHidden] = useState(false);
  const [heroInView, setHeroInView] = useState(true);
  const [postRevealSettled, setPostRevealSettled] = useState(false);
  const cleanupContextListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onVisibilityChange = () => {
      setTabHidden(document.visibilityState === "hidden");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (pathname !== "/") return;
    const heroEl = document.getElementById("hero");
    if (!heroEl) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setHeroInView(entry.isIntersecting);
      },
      { threshold: 0, rootMargin: "120px 0px" }
    );
    observer.observe(heroEl);
    return () => {
      observer.disconnect();
    };
  }, [pathname]);

  useEffect(() => {
    if (gpuProfile.ready && (!gpuProfile.webglSupported || !gpuProfile.webglViable)) {
      setWebglFailed(true);
      setDissolveStatus("na");
    }
  }, [gpuProfile.ready, gpuProfile.webglSupported, gpuProfile.webglViable, setWebglFailed, setDissolveStatus]);

  const shouldRenderCanvas =
    !isLabRoute &&
    !reducedMotion &&
    motionEnabled &&
    !webglFailed &&
    gpuProfile.webglSupported &&
    gpuProfile.webglViable;

  useEffect(() => {
    if (reducedMotion || !motionEnabled || webglFailed) {
      setDissolveStatus("na");
    }
    if (!shouldRenderCanvas) {
      setCanvasReady(false);
      setPortraitDissolveReady(false);
      setEarthReady(false);
    }
  }, [
    shouldRenderCanvas,
    reducedMotion,
    motionEnabled,
    webglFailed,
    setCanvasReady,
    setPortraitDissolveReady,
    setDissolveStatus,
    setEarthReady,
  ]);

  useEffect(() => {
    const needsFallback =
      !isLabRoute &&
      (reducedMotion ||
        !motionEnabled ||
        webglFailed ||
        (gpuProfile.ready && (!gpuProfile.webglSupported || !gpuProfile.webglViable)));
    setUseStaticFallback(needsFallback);
  }, [
    gpuProfile.ready,
    gpuProfile.webglSupported,
    gpuProfile.webglViable,
    isLabRoute,
    motionEnabled,
    reducedMotion,
    setUseStaticFallback,
    webglFailed,
  ]);

  useEffect(() => {
    return () => {
      cleanupContextListenersRef.current?.();
      cleanupContextListenersRef.current = null;
    };
  }, []);

  const isHomeRoute = pathname === "/";
  const cosmicBackdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isHomeRoute) return;
    const el = cosmicBackdropRef.current;
    if (!el) return;

    let rafId: number | null = null;
    const updateScrollParallax = () => {
      rafId = null;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const vh = window.innerHeight || 800;

      if (scrollY > vh * 1.15) {
        if (el.style.visibility !== "hidden") {
          el.style.visibility = "hidden";
        }
        return;
      }

      if (el.style.visibility === "hidden") {
        el.style.visibility = "visible";
      }

      const progress = Math.min(1, Math.max(0, scrollY / (vh * 0.85)));
      const opacity = Math.max(0, 1 - progress * 1.25);
      const translateY = -(progress * 130);

      el.style.opacity = opacity.toFixed(3);
      el.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0)`;
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(updateScrollParallax);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    updateScrollParallax();

    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isHomeRoute]);

  useEffect(() => {
    if (!isHomeRoute || !preloaderDone || !portraitDissolveReady) {
      return;
    }
    const timer = window.setTimeout(() => {
      setPostRevealSettled(true);
    }, 450);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isHomeRoute, preloaderDone, portraitDissolveReady]);

  const showHeroPortrait = isHomeRoute && heroInView && shouldRenderCanvas;
  const mountHeroPortrait = isHomeRoute && (heroInView || activeSection === "hero" || activeSection === "about");

  const showAboutSphere = isHomeRoute && activeSection === "about";
  // Defer Section 02 ContourSphere download/compile until Hero reveal interaction window settles (or user scrolls toward S2)
  const mountAboutSphere =
    isHomeRoute &&
    (activeSection === "about" ||
      activeSection === "projects" ||
      postRevealSettled);

  const showProjectReveal = isHomeRoute && activeSection === "projects" && isDesktop;
  const mountProjectReveal =
    isHomeRoute && isDesktop && (activeSection === "projects" || activeSection === "about" || activeSection === "toolkit");

  const showLowPolyEarth = isHomeRoute && activeSection === "aspirations";
  const mountLowPolyEarth =
    isHomeRoute && (activeSection === "aspirations" || activeSection === "beyond" || activeSection === "contact");

  const showContactBlob = isHomeRoute && activeSection === "contact";
  const mountContactBlob =
    isHomeRoute && (activeSection === "contact" || activeSection === "aspirations");

  return (
    <>
      {/* Hero Moon Horizon Backdrop (z-index 0, beneath #solar-starfield at z-index 1) */}
      {isHomeRoute && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 0,
            pointerEvents: "none",
            backgroundColor: "transparent",
          }}
        >
          <div
            ref={cosmicBackdropRef}
            className={styles.heroCosmicBackdrop}
            aria-hidden="true"
          >
            <Image
              src="/images/hero/hero-cosmic-bg.jpg"
              alt=""
              fill
              quality={75}
              sizes="100vw"
              className={styles.heroCosmicImg}
            />
            <div className={styles.heroCosmicVignette} />
            <div className={styles.heroCosmicBottomFade} />
          </div>
        </div>
      )}

      {shouldRenderCanvas && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2,
            pointerEvents: "none",
            backgroundColor: "transparent",
          }}
        >
          <CanvasErrorBoundary
            fallback={null}
            onError={() => {
              setWebglFailed(true);
              setDissolveStatus("na");
            }}
          >
            <Canvas
              camera={{ position: [0, 0, isDesktop ? 5.05 : 6.75], fov: 42 }}
              dpr={[1, 1.5]}
              frameloop={tabHidden ? "never" : "always"}
              gl={(defaultProps) => {
                const canvas = defaultProps.canvas;
                const attrs: WebGLContextAttributes = {
                  antialias: true,
                  alpha: true,
                  powerPreference: "high-performance",
                };
                if ("getContext" in canvas) {
                  const ctx =
                    (canvas.getContext("webgl2", attrs) as WebGL2RenderingContext | null) ||
                    (canvas.getContext("webgl", attrs) as WebGLRenderingContext | null);
                  if (!ctx) {
                    queueMicrotask(() => {
                      setWebglFailed(true);
                      setDissolveStatus("na");
                    });
                    // Return a pending Promise cast as Renderer so R3F unmount cleanup exits cleanly without console noise
                    return new Promise<THREE.WebGLRenderer>(() => {}) as unknown as THREE.WebGLRenderer;
                  }
                  return new THREE.WebGLRenderer({
                    ...defaultProps,
                    context: ctx,
                    antialias: true,
                    alpha: true,
                    powerPreference: "high-performance",
                  });
                }
                return new THREE.WebGLRenderer({
                  ...defaultProps,
                  antialias: true,
                  alpha: true,
                  powerPreference: "high-performance",
                });
              }}
              onCreated={({ gl }) => {
                markDissolve("canvas:created"); // [DIAG-TEMP]
                useSceneStore.getState().setCanvasReady(true);
                patchDissolveDiag({ canvasReady: true }); // [DIAG-TEMP]
                cleanupContextListenersRef.current?.();
                const el = gl.domElement;
                const onLost = (event: Event) => {
                  event.preventDefault();
                  setWebglFailed(true);
                  useSceneStore.getState().setCanvasReady(false);
                  useSceneStore.getState().setPortraitDissolveReady(false);
                  useSceneStore.getState().setEarthReady(false);
                };
                const onRestored = () => {
                  setWebglFailed(false);
                  useSceneStore.getState().setCanvasReady(true);
                };
                el.addEventListener("webglcontextlost", onLost);
                el.addEventListener("webglcontextrestored", onRestored);
                cleanupContextListenersRef.current = () => {
                  el.removeEventListener("webglcontextlost", onLost);
                  el.removeEventListener("webglcontextrestored", onRestored);
                };
              }}
            >
              <ResponsiveSceneCamera isDesktop={isDesktop} />

              {/* Hero GPU Point-Cloud Portrait Dissolve synced to #hero-portrait-stage */}
              {mountHeroPortrait && (
                <PortraitDissolve
                  tier={gpuProfile.tier}
                  isMobile={!isDesktop}
                  reducedMotion={reducedMotion}
                  viewportSelector="#hero-portrait-stage"
                  visible={showHeroPortrait}
                  onReady={() => {
                    setPortraitDissolveReady(true);
                    setDissolveStatus("ready");
                    patchDissolveDiag({ portraitDissolveReady: true }); // [DIAG-TEMP]
                  }}
                  onDispose={() => {
                    setPortraitDissolveReady(false);
                  }}
                />
              )}

              {/* S2 — Procedural Topographic Contour Sphere synced to Section 02 aperture */}
              {mountAboutSphere && (
                <DynamicContourSphere
                  tier={gpuProfile.tier}
                  isMobile={!isDesktop}
                  reducedMotion={reducedMotion}
                  visible={showAboutSphere}
                  viewportSelector="#about-s2-aperture"
                />
              )}

              {/* S3 — Halftone -> True-Color Optical Reveal synced to Section 03 stage (desktop) */}
              {mountProjectReveal && (
                <DynamicProjectReveal
                  visible={showProjectReveal}
                  reducedMotion={reducedMotion}
                  viewportSelector="#projects-s3-stage"
                />
              )}

              {/* S5 — Rotating Low-Poly 3D Earth synced to Section 07 Aspirations aperture */}
              {mountLowPolyEarth && (
                <DynamicLowPolyEarth
                  tier={gpuProfile.tier}
                  isMobile={!isDesktop}
                  reducedMotion={reducedMotion}
                  visible={showLowPolyEarth}
                  viewportSelector="#aspirations-s5-stage"
                  onReady={() => setEarthReady(true)}
                  onDispose={() => setEarthReady(false)}
                />
              )}

              {/* S1 — Interactive Particle Blob synced to Section 08 Contact stage */}
              {mountContactBlob && (
                <DynamicHeroBlob
                  tier={gpuProfile.tier}
                  isMobile={!isDesktop}
                  reducedMotion={reducedMotion}
                  visible={showContactBlob}
                  viewportSelector="#contact-s4-stage"
                />
              )}

              {/* S8 — Subtle Global Grain & Vignette (wait until Hero reveal interaction settles on Home) */}
              {(!isHomeRoute || postRevealSettled) && (
                <GrainOverlay
                  enabled={gpuProfile.tier === "high" || isDesktop}
                  grainOpacity={0.036}
                  vignetteStrength={0.1}
                />
              )}
            </Canvas>
          </CanvasErrorBoundary>
        </div>
      )}
    </>
  );
}
