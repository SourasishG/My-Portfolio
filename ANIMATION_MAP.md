# ANIMATION_MAP.md — SIGNAL Portfolio

Single source of truth for **animation ownership, scroll triggers, and WebGL shader budget**.

> **Invariant:** One animation library owns one element/property. Never animate the same element or CSS property with both GSAP and Framer Motion. Never write scroll/pointer values to React `useState` per frame; use `useSceneStore` (Zustand transient reads inside `useFrame`).

---

## 1. Core Engines & Synchronization

| System | Owner | Mechanism | Cleanup / Reduced-Motion Behavior |
|---|---|---|---|
| Smooth scroll | **Lenis** (`SmoothScrollProvider`) | Dynamic `import("lenis")` post-idle/interaction on non-touch desktop (`lenis.on('scroll', ScrollTrigger.update)` + `gsap.ticker.add(...)`, `lagSmoothing(0)`). Native scroll on touch/reduced motion | Destroyed on unmount. **Disabled** under `prefers-reduced-motion: reduce` and touch-only devices. |
| Shared frame state | **Zustand (`useSceneStore`)** | Transient mutable getters (`scrollY`, `scrollProgress`, `velocity`, `pointer`, `activeSection`) read inside R3F `useFrame` | Zero React re-renders per frame. |
| Scroll triggers | **GSAP + ScrollTrigger (`lib/gsap.ts`)** | `ScrollTrigger` registered once cleanly; below-the-fold sections defer initialization via `useSectionActiveTrigger` (`IntersectionObserver` / scroll / idle). `SplitText` dynamically loaded in Hero only | `useGSAP` auto-reverts animations & kills ScrollTriggers on unmount. |
| Persistent Starfield | **Canvas 2D (`StarfieldPortal` / `SolarStarfield`)** | Idle mount once in `app/layout.tsx` (`#solar-starfield`, `z-index: 1`, `dpr <= 1.25` mobile / `1.5` desktop, `200/560/960` stars), mobile ~30fps cadence post-Preloader, pauses when tab hidden | Pre-baked glow sprites + typed arrays; pauses when tab hidden or `!preloaderDone`; single crisp static frame cleanly (`0` ticker callbacks) under Motion OFF / reduced motion. |
| Persistent 3D | **R3F `<Canvas>` (`CanvasPortal` / `SceneRoot`)** | Single fixed canvas (`next/dynamic`, `ssr: false`, `aria-hidden="true"`), desktop `/` only, deferred until `preloaderDone` + interaction or idle settle; local-only GPU tiering (no third-party CDN fetch); `dpr` `[1, 1.5]` mobile / `[1, 2]` desktop | Disposes geometries, materials, textures on unmount; pauses when tab hidden; falls back to static SVG/image on low GPU / WebGL error / reduced motion. |

---

## 2. Shader Catalog Mapping (`S1–S8`) & Per-Viewport Budget

**Hard Budget:** Maximum **2** active WebGL effects in any single viewport (`01–08`).

| Shader ID | Title | Section(s) | Key Uniforms / Props | Active Co-Shader | Total WebGL in Viewport | Fallback (Low GPU / Reduced Motion / No WebGL) |
|---|---|---|---|---|---|---|
| **S1** | Hero Point-Cloud Blob | `01 Hero` (morphs toward `02`) | `uTime`, `uPointer`, `uScroll`, `uDisplacement`, `uColorA` (`$cyan`), `uColorB` (`$violet`) | **S8** (subtle grain/vignette) | **2** | Static rendered silhouette + subtle CSS radial glow |
| **S2** | Topographic Contour Sphere | `Preloader`, `02 About`, dividers, `Footer` mark | `uTime`, `uNoiseScale`, `uContourCount`, `uSplitProgress` | **S8** (or none on dividers) | **1–2** | Crisp inline SVG contour spheres & dividers |
| **S3** | Halftone Project Reveal | `03 Selected Projects` (MUZO & Office Aid previews) | `uTexture`, `uMouse`, `uRevealRadius`, `uDotDensity`, `uResolution` | **S8** | **2** | Unprocessed full-colour `next/image` (also default on touch & reduced motion) |
| **S4** | Chromatic Glass Object | `08 Contact` (`#contact-s4-stage`) | Drei `MeshTransmissionMaterial` (`chromaticAberration`, `thickness`, `ior: 1.45`, procedural PMREM env + optical filament rig) | **S8** | **2** | Static faceted prism SVG + CSS `conic-gradient` dispersion glow (`GlassObjectFallback`) |
| **S5** | Chrome Fluid Arches | `07 Aspirations` (`#aspirations-s5-stage`) | `MeshPhysicalMaterial` (`metalness: 1`, `roughness: 0.08`, procedural PMREM env) + `uScrollSection`, `uTime`, `uRippleAmp` | **S8** | **2** | Crisp monochrome metallic arch SVG (`ChromeArchesFallback`) |
| **S6** | Particle Dissolve | Optional `02 About` portrait (if photo supplied) / section transitions | `uTexture`, `uProgress` (`0..1`), `uTime`, `uScatterStrength` | **S8** *(mutually exclusive with S2 when portrait active)* | **2** | Smooth CSS `opacity` cross-fade & unprocessed `next/image` |
| **S7** | Scroll-Velocity Distortion | `06 Beyond the screen` (`$paper` light band) | `uVelocity` (clamped Lenis velocity), `uRgbShift`, `uStreakDir` | **S8** (vignette disabled on `$paper`) | **1–2** | Effect disabled; crisp static editorial layout |
| **S8** | Film Grain & Vignette | Global (`01–05`, `07–08`; muted/off on `06`) | `uTime`, `uOpacity` (`<= 0.06`), `uVignette` | Combined with at most 1 scene shader | **<= 2** | Disabled (`0` overhead) under reduced motion & low GPU |

*(Note: Section 04 Toolkit now shares the root Canvas 2D `SolarStarfield` with an ultra-subtle desktop-only constellation link overlay inside `#solar-starfield`, preserving `<= 2` active WebGL effects across all sections.)*

---

## 3. Complete Element Ownership Table (`Section -> Element -> Library -> Trigger -> Properties`)

| Section | Element / Selector | Owner Library | Trigger | Animated Properties | Reduced-Motion Behavior |
|---|---|---|---|---|---|
| **Preloader** | `.preloader-curtain`, `.preloader-contours` | **GSAP / CSS Pre-paint Gate** | Inline pre-paint `[data-preloader="skip"]` guard (skips bots, reduced motion, `/lab`, & repeat same-session visits via `sessionStorage`), first visit plays `<= 2s` | `clipPath`, `transform (y, scale)`, `opacity` | Hidden pre-paint (`display: none`); hero paints at frame 1 (`0 ms` LCP delay) |
| **Navigation** | `.nav-bar`, `.nav-active-indicator` | **CSS + Geometric Scroll Probe (`SmoothScrollProvider`)** | Scroll, resize, & `ScrollTrigger.refresh` probe (`42%` viewport Y, skipping `data-staging-sentinel`) writing `useSceneStore.activeSection` | CSS `transform: scaleX()` active bottom hairline & color transition | Instant state highlight (works identically on native scroll & instant jumps) |
| **Navigation** | `.mobile-drawer`, `.mobile-backdrop` | **Framer Motion** (`AnimatePresence`) | Menu toggle button click / `Esc` | `x`, `opacity` | Instant show/hide (`duration: 0`) |
| **Global** | `.custom-cursor` | **Vanilla rAF + Pointer Ref** | `pointermove` on `(pointer: fine)` desktop | `transform: translate3d(x, y, 0)`, `scale` on link hover | Disabled (`null`); system cursor never hidden on touch/reduced motion |
| **01 Hero** | `.hero-name`, `.hero-headline`, `.hero-sub` | **GSAP + Dynamic SplitText** | Initial client mount after `preloaderDone` (`import("gsap/SplitText")` only when non-reduced user animates; opacity `1` at SSR) | Subtle `y` settle & char stagger (`0.016s/char`, `expo.out`) | Immediate static layout (`y: 0`, no split animation) |
| **01 Hero** | `.hero-cta-magnetic`, `.hero-social-btn` | **Framer Motion** | Hover / focus / tap / pointer offset | `x`, `y` (spring), `scale` | Hover border/color only; no spring offset |
| **01 Hero** | `HeroBlob` (`S1`) | **R3F (`useFrame`)** | Continuous time + `uPointer` + `uScroll` (GSAP ScrollTrigger writes store) | Vertex noise displacement, point size, morph factor to S2 | Static fallback visual |
| **02 About** | `.about-hud-line` (SVG 1px trace), `.about-reveal`, `.about-caption` | **GSAP + ScrollTrigger** | Scroll enter (`once: true`) & scrub across `#about` / `#about-s2-aperture` | `strokeDashoffset`, subtle `y` reveal/parallax, `aboutSplit` store scrub (`0..0.92`) | Line drawn immediately (`dashoffset: 0`), `y: 0`, `opacity: 1` |
| **02 About** | `ContourSphere` (`S2` in `#about-s2-aperture`) | **R3F (`useFrame`)** | Tracked to `#about-s2-aperture` DOM box + `useSceneStore.aboutSplit` | Screen-space frustum alignment (`position`, `scale`), rotation, `uSplitProgress` | Static `ContourSphereFallback` inline SVG inside `#about-s2-aperture` |
| **03 Projects** | `.projects-hud-line`, `.projects-reveal` | **GSAP + ScrollTrigger** | Scroll enter `#projects` (`once: true`) | `strokeDashoffset`, subtle `y` settle at `opacity: 1` | Immediate drawn line, `y: 0`, `opacity: 1` |
| **03 Projects** | `.projects-showcase-pin` (outer pinned frame + `.railFill`) | **GSAP + ScrollTrigger** | Scroll across `#projects` (`matchMedia("(min-width: 1024px)")` only; linear stack `< 1024px`) | `pin`, active project step (`0 -> 1`), HUD progress bar `scaleX` | No pinning; full stacked showcase for all featured projects |
| **03 Projects** | `ProjectReveal` (`S3` aligned to `#projects-s3-stage`) | **R3F (`useFrame`)** | DOM bounding-box projection + hover / `Full-Color View` lock | `uRevealRadius` lerp `0 <-> 0.54 / 1.45`, `uMouse`, `fitContainUv` | Full-colour `next/image` rendered seamlessly inside stage |
| **03 Projects** | `.project-screen-caption`, `.more-work-hover-preview`, `.more-work-accordion` | **Framer Motion** (`AnimatePresence`) | Screen switch, archive row hover/focus, accordion expand/collapse | `opacity`, `y`, `height` (isolated from GSAP nodes) | Instant expand/collapse (`duration: 0`) |
| **Case Studies** | `.case-study-gallery-frame` | **Framer Motion** (`motion.div` opacity) | Screenshot tab selection on `/projects/[slug]` | `opacity` crossfade across pre-mounted frames | Instant screenshot switch (`duration: 0`) |
| **04 Toolkit** | `.toolkit-hud-line`, `.toolkit-reveal` | **GSAP + ScrollTrigger** | Scroll enter `#toolkit` (`once: true`) | `strokeDashoffset`, subtle `y` settle (`opacity: 1` preserved) | Immediate drawn line, `y: 0`, `opacity: 1` |
| **04 Toolkit** | `.skill-chip`, `.skill-highlight-pill`, `.toolkit-trace-panel` | **Framer Motion** (`motion.button`, `AnimatePresence`) | Hover / focus / tap on skill chip or filter pill | `y`, `scale`, `opacity` crossfade on trace panel (no GSAP conflict) | Instant state highlight (`duration: 0`, no spring shift) |
| **Global** | `#solar-starfield` (`SolarStarfield`) | **Canvas 2D via `gsap.ticker`** | Idle mount once in `app/layout.tsx`, fades in `600ms` after `preloaderDone` (`200/560/960` stars, mobile ~30fps, DPR `<= 1.25` mobile / `1.5` desktop) | 3-depth drift, twinkle, shooting streak, subtle scroll/pointer parallax, desktop-only Toolkit link overlay | Single crisp static frame painted once (`0` ticker callbacks); zero shooting streaks/parallax |
| **04 Toolkit** | `SolarStarfield` accent state | **`useSceneStore` transient state (`setToolkitVisual`)** | Hover / focus / filter change in `Toolkit.tsx` | Shifts desktop-only subtle `#toolkit` link tint (`$cyan <-> $violet`) inside `#solar-starfield` without React re-renders | Static stars behind section (`.starfieldCanvas` / `.starfieldFallback`) |
| **05 Journey** | `.journey-hud-line`, `.journey-spine-line` (SVG vertical spine) | **GSAP + ScrollTrigger** | Scroll reveal (`once: true`) on `#journey` header & scroll scrub across `.timelineWrap` | `strokeDashoffset` (`1 -> 0`) | Full hairline & spine visible immediately (`clearProps: strokeDasharray,strokeDashoffset`) |
| **05 Journey** | `.journey-entry` (spotlight, milestones, education cards) | **GSAP + ScrollTrigger** | Scroll enter `#journey` (`once: true`) | Subtle `y` settle at `opacity: 1` (`clearProps: "transform"`) | Immediate `opacity: 1, y: 0` |
| **05 Journey** | `.cert-detail-panel` (expandable certificate scan & verify drawer) | **Framer Motion** (`AnimatePresence`) | Click toggle on certificate row `<button>` (`aria-expanded`) | `height` (`0 <-> auto`), `opacity` (strictly isolated from GSAP nodes) | Instant expand/collapse (`duration: 0`) |
| **06 Beyond** | `.beyond-hud-line`, `.beyond-headline`, `.beyond-caption`, `.beyond-card` | **GSAP + ScrollTrigger** | Scroll enter `#beyond` (`once: true`) | SVG `strokeDashoffset` (`1 -> 0`) + subtle `y` settle at `opacity: 1` | Immediate static layout (`y: 0`, `opacity: 1`) |
| **06 Beyond** | `VelocityPlane` (`S7` in `#beyond-s7-stage`) | **R3F (`useFrame`)** | DOM bounding-box projection + damped `useSceneStore.velocity` (`[-1.5, 1.5]`) | Vertex scroll shear, wave ripple, chromatic RGB shift & `$signal` streak rim | Crisp unprocessed monochrome `next/image` inside solid `$paper` aperture |
| **07 Aspirations** | `.aspirations-hud-line`, `.aspirations-copy` | **GSAP + ScrollTrigger** | Scroll enter `#aspirations` (`once: true`) & scrub writing `useSceneStore.aspirationsProgress` | SVG `strokeDashoffset` (`1 -> 0`) + subtle `y` settle at `opacity: 1` | Immediate `opacity: 1, y: 0`; progress fixed at `0.35` |
| **07 Aspirations** | `ChromeArches` (`S5` in `#aspirations-s5-stage`) | **R3F (`useFrame`)** | DOM bounding-box projection + `useSceneStore.aspirationsProgress` + fine pointer tilt | Group scroll-arc yaw/pitch + counter-harmonic arch drift + `onBeforeCompile` ripple | Static monochrome SVG (`ChromeArchesFallback`) |
| **08 Contact** | `.contact-hud-line`, `.contact-line-art`, `.contact-intro` | **GSAP + ScrollTrigger** | Scroll enter `#contact` (`once: true`) | SVG `strokeDashoffset` (`1 -> 0`), subtle `y` settle at `opacity: 1` | Immediate drawn paths, `y: 0`, `opacity: 1` |
| **08 Contact** | `.contact-form-feedback` (`AnimatePresence`), `.contact-submit-btn` (`motion.button`) | **Framer Motion** | Form submit status transitions, hover/tap on submit button | `opacity`, `y`, `scale` (strictly isolated from `.contact-intro` GSAP nodes) | Instant alert appearance (`duration: 0`), no hover spring shift |
| **08 Contact** | `HeroBlob` (`S1` interactive particle blob in `#contact-s4-stage`) | **R3F (`useFrame`)** | DOM bounding-box projection + interactive cursor repulsion + curl turbulence | Point-cloud normals displacement + tangential swirl + auto-rotation | Static `HeroBlobFallback` SVG + radial glow |
| **Footer** | `.footer-wordmark`, `.footer-contour-split` (`.footer-contour-upper`, `.footer-contour-lower`) | **GSAP + ScrollTrigger** | Scroll enter `<footer>` (`once: true`) | Split hemisphere translate (`±5px, ±6px`) & subtle wordmark `y` settle | Immediately visible & aligned |
