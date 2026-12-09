# DISSOLVE_PLAN.md — Phase 1 Audit & Engineering Plan (`feat/portrait-dissolve`)

> **Pre-Condition Branch Status:**
> - Branch `fix/restore-compass-portrait` (`1b42df6`) holds the restored large circular compass portrait (`HTTP 200` preview live at `https://my-portfolio-git-fix-restore-compass-portrait-herric-s-team.vercel.app`) and awaits approval to merge into `main` (`0f7a450`).
> - Immediately after `fix/restore-compass-portrait` merges into `main`, we will tag `v-before-dissolve` on `main` and branch `feat/portrait-dissolve` cleanly before writing any application/shader code.

---

## 1. Visual Reference Study (Observed Only)

Studied visually across `y = 0` -> `900` px and scrolled back to `y = 0` at `1440×900` (via isolated headless Chrome screenshots `ref-scroll-0.png` through `ref-scroll-5-back.png` because local `chrome_devtools` MCP `DevToolsActivePort` was unavailable):
1. **At rest (`y = 0`):** Sharp black-and-white halftone-dotted portrait emerging from a dark background with subtle edge rim warmth, dark lower torso fading cleanly behind large hero typography and CTAs.
2. **Early/mid scroll (`y = 200–420` px):** The silhouette breaks into a particle lattice where shoulders and outer hair disperse first into warm copper/ember specks while the central facial region clusters as bright additive white dots; the particle mass shears sideways/upward as it disperses, remaining behind typography and buttons.
3. **Late scroll (`y = 650–900` px):** Dispersed particles drift down and flatten into a wide, low-opacity wavy dot-grid ripple band behind/alongside the next section before fading cleanly out.
4. **Reverse scrub:** Scrolling immediately back to `y = 0` pulls particles smoothly inward back into the intact face (time-damped progression; zero hard snap or one-shot animation).

All visuals below are built **from scratch** for Sourasish Ghosh's **SIGNAL** design tokens (`#07080A` void ground, `#F4F2EE` bone white, `#FF5B1F` ember, `#FF8A57` ember-bright, `#4DA8FF` faint rim highlight only on resting edge contrast) inside the restored circular compass dial (`#hero-portrait-stage`).

---

## 2. Codebase Architecture Audit

### 2.1 How the Hero Portrait Is Built Today
- **DOM / LCP Element:** [`PortraitFallback`](file:///d:/My%20Portfolio/components/canvas/fallbacks/PortraitFallback.tsx) inside `#hero-portrait-stage` ([`Hero.tsx`](file:///d:/My%20Portfolio/components/sections/Hero.tsx)), rendering `<Image src="/images/profile/portrait-bw-420.webp" width={420} height={420} priority fetchPriority="high" />` (`z-index: 1`) over `.dotScreenOverlay` (`z-index: 0`, faint regular `9×9 px` background dot grid in [`PortraitHalftone.module.scss`](file:///d:/My%20Portfolio/components/canvas/PortraitHalftone.module.scss)). Circular mask (`border-radius: 50%; overflow: hidden`) and responsive sizing live in [`Hero.module.scss`](file:///d:/My%20Portfolio/components/sections/Hero.module.scss) (`min(78vw, 300px)` mobile; `clamp(368px, 21.8vw + 200px, 576px)` dial with `62.5%` inner circle on `>= 640 px`: `263 px` at `1024`, `319 px` at `1440`, `358 px` at `1920`).
- **Desktop WebGL Stage (`>= 1024 px` post-idle/interaction):** [`PortraitHalftone`](file:///d:/My%20Portfolio/components/canvas/PortraitHalftone.tsx) renders a `PlaneGeometry(1, 1, 96, 96)` tracked to `#hero-portrait-stage`'s DOM rect (`viewportSelector="#hero-portrait-stage"`) using [`e2PortraitHalftone.vert.glsl`](file:///d:/My%20Portfolio/shaders/e2PortraitHalftone.vert.glsl) + [`e2PortraitHalftone.frag.glsl`](file:///d:/My%20Portfolio/shaders/e2PortraitHalftone.frag.glsl). Pointer UV repulsion/clarity lens (`uPointer`, `uRevealRadius`) and subtle 3D parallax (`±7°` yaw / `±5°` pitch) already run per-frame via `useSceneStore.getState().pointer`.
- **Compass Overlay & Stacking Catch Identified:** Currently `<CanvasPortal />` (`z-index: 2`, fixed) precedes `<main>` in [`app/layout.tsx`](file:///d:/My%20Portfolio/app/layout.tsx), and `.heroSection .container` creates a `z-index: 2` stacking context after it. To allow dissolving particles on `<Canvas>` (`z-index: 2`) to leave the circular compass freely **while keeping hero typography, compass rings, labels, and buttons on top (`z-index: 3`) and `.dotScreenOverlay` / `<img>` behind the particles (`z-index: 1`)**, we will lift `.container`'s stacking context barrier so child layers obey explicit `z-index` ordering (`1` interior dot backdrop/fallback -> `2` fixed WebGL `<Canvas>` -> `3` dial rings, labels, headings, CTAs, facts strip).

### 2.2 Persistent WebGL Context & Engines
- **Single `<Canvas>` Context:** Confirmed in [`app/layout.tsx`](file:///d:/My%20Portfolio/app/layout.tsx), [`CanvasPortal.tsx`](file:///d:/My%20Portfolio/components/canvas/CanvasPortal.tsx), and [`SceneRoot.tsx`](file:///d:/My%20Portfolio/components/canvas/SceneRoot.tsx) — one persistent fixed R3F `<Canvas>` (`next/dynamic` `ssr: false`, `aria-hidden="true"`, pauses when `tabHidden` is true). Root [`StarfieldPortal`](file:///d:/My%20Portfolio/components/canvas/StarfieldPortal.tsx) and Preloader use Canvas 2D / SVG (`0` extra WebGL contexts). **Zero new WebGL contexts will be added.**
- **Scroll & Motion Store Ownership (`ANIMATION_MAP.md` verified):**
  - **Lenis (`SmoothScrollProvider`)**: single desktop smooth-scroll loop synced to `gsap.ticker` + `ScrollTrigger.update` (native scroll on touch / reduced motion).
  - **GSAP + ScrollTrigger (`Hero.tsx`)**: owns hero scroll progress (`start: "top top"`, `end: "bottom top"`, `scrub: true`), writing `useSceneStore.getState().setHeroMorph(self.progress)`. Notice `SceneRoot.tsx` currently hides the hero WebGL object whenever `activeSection !== "hero"` (~`heroMorph ~ 0.6` when `42%` probe enters `#about`). For the wave field (`0.55–1.00`), visibility will smoothly hold until `heroMorph >= 0.995` (while keeping active WebGL scenes `<= 2` per viewport as `#about`'s `ContourSphere` enters cleanly).
  - **Motion Store (`lib/store.ts`)**: `motionEnabled`, `useStaticFallback`, `webglFailed`, `gpuTier`, `preloaderDone`, `canvasReady`.

### 2.3 Portrait Source Asset Audit & Need From User
Existing files in `public/images/profile/`:
- `portrait-bw.webp`: `1024×1024`, `170.4 KB` (RGBA transparent background cutout).
- `portrait-bw-420.webp`: `420×420`, `28.7 KB` (current SSR LCP `next/image`).
- `portrait-bw-280.webp`: `280×280`, `14.2 KB`.
- `portrait-depth.png`: `54.0 KB` (depth map).

**Optional Asset Request (Section 3):** If you have the original uncropped portrait cutout at `>= 1600 px` height (PNG/WebP with transparent background), you can provide it now. Otherwise, the plan derives all optimized textures directly from the existing `portrait-bw.webp` (`1024×1024`, untouched original) via a deterministic Sharp/Canvas Node script committed under `/scripts` (never altering/beautifying facial features).

### 2.4 Pre-Feature Baseline Performance (`fix/restore-compass-portrait` @ `1b42df6`)
- **Desktop Lighthouse (`3` runs):** Perf **`100`** (`100, 100, 100`), FCP `298 ms`, LCP `314 ms`, TBT `0 ms`, CLS `0`, A11y / BP / SEO / Agentic **`100 / 100 / 100 / 100`**.
- **Mobile Lighthouse (`3` runs):** Perf **`98`** (`98, 98, 95`), FCP `1186 ms`, LCP `1288 ms`, TBT `152 ms`, CLS `0`, A11y / BP / SEO / Agentic **`100 / 100 / 100 / 100`**.
- **Runtime Hero Scroll (`1440×900`, active WebGL):** `139` avg FPS, max frame delta `27.9 ms`, **`0` long tasks**.

---

## 3. Technical Architecture Plan

### 3.1 Rendering Technique: Hybrid Resting Photo -> Single-Draw-Call GPU `THREE.Points` Lattice
We replace `<PortraitHalftone />` with an upgraded single-draw-call **`<PortraitDissolve />`** (`THREE.Points` + custom GLSL `ShaderMaterial`) mounted inside `SceneRoot.tsx`:
- **Lattice Grid & Tier Budget (one `THREE.Points` geometry per tier, built once via `useMemo` and disposed on unmount):**

| Tier / Viewport | Raw Lattice (`cols × rows`) | Active Silhouette Points (est.) | Pointer Repulsion | Wave Field (`0.55–1.00`) | DPR Cap |
|---|---:|---:|---|---|---|
| **Desktop High** (`tier === "high"`) | `94 × 112` (`10,528` slots) | `~6,200–7,400` points | Smooth push + clarity boost | Full curled ribbon fade | `1.5` |
| **Desktop Mid** (`tier === "mid"`) | `68 × 82` (`5,576` slots) | `~3,400–4,200` points | Smooth push + clarity boost | Lighter sine ribbon fade | `1.5` |
| **Mobile Capable** (`360–430 px`, interaction-gated) | `48 × 56` (`2,688` slots) | `~1,800–2,300` points | Disabled (`0` cost) | Short clean downward fade (no heavy wave loop) | `1.25–1.5` |
| **Motion Off / `reduced-motion` / `low` GPU / WebGL Fail** | `0` WebGL points | DOM `<PortraitFallback>` only | Disabled | Subtle CSS `opacity` + `translateY` scroll transition only | N/A |

- **Why `THREE.Points` + derived texture sampling:**
  1. Single draw call, zero per-frame JS array loops or buffer uploads (`aGridUv`, `aSeed`, `aWaveUv` static vertex attributes).
  2. Discards background pixels (`alpha < 0.05 -> gl_PointSize = 0.0`) inside the vertex/fragment stage so `.dotScreenOverlay` / clean compass interior remains sharp at rest without obscuring starfield depth.
  3. Preserves intact portrait clarity at `0.00–0.12` by cross-fading smoothly from crisp photo-luminance sampling (high point density = coherent grayscale tonal portrait with subtle halftone grain, zero heavy dark blotches on face; `<img>` LCP stays in DOM underneath with CSS visibility crossfade once WebGL compiles cleanly).

### 3.2 Scroll Phase Config (`content/dissolveConfig.ts` or named constants in `PortraitDissolve.tsx`)
All thresholds live in a single typed constants object (`PORTRAIT_DISSOLVE_PHASES`):

| Progress (`uProgress`, damped) | Visual Behaviour |
|---|---|
| **`0.00 – 0.12`** | **Intact Portrait:** Coherent monochrome halftone portrait inside compass dial; subtle fine-pointer micro-repulsion & clarity boost only (`uPointer`). Zero ember particles while intact. |
| **`0.12 – 0.55`** | **Shear & Outer Release:** Per-point release mask (`portrait-weight.webp`) releases shoulders & hair edge (`0.0`) first, keeping face center (`1.0`) cohesive longest. Simplex/curl noise expands particles along 3D vectors while vertical-axis swirl/shear (`shear(progress, y)`) twists the head silhouette sideways. Center cluster radiates bright additive white (`#F4F2EE`); outer drifting specks warm cleanly from `#FF8A57` -> `#FF5B1F`. Compass rings & labels gently dim (`opacity: 1 -> 0.25`). |
| **`0.55 – 0.85`** | **Face Breakup -> Wave Drift:** Center facial cluster unlocks, accelerates downward across hero bottom, and flattens in `Z` onto a wide horizontal sinusoidal wave lattice behind CTA buttons (`blending: THREE.AdditiveBlending`, `depthWrite: false`). |
| **`0.85 – 1.00`** | **Wave Attenuate & Rest:** Wave amplitude settles and opacity smoothly tapers to `0.0`, disabling point-cloud draw work (`points.visible = false`) before `#about` settles cleanly into view. Reverse scroll dampens `uProgress` smoothly downward (`THREE.MathUtils.damp`), reassembling the face symmetrically. |

### 3.3 Derived Texture Pipeline (`/scripts/derive-portrait-textures.mjs`)
- Deterministic build script reading `public/images/profile/portrait-bw.webp` (leaving original untouched) and emitting under `public/images/profile/`:
  1. `portrait-luminance.webp` (`~768×768` or `1024×1024`, tone-curved monochrome luminance map, `< 120 KB`).
  2. `portrait-alpha.webp` (soft edge silhouette mask, `< 40 KB`).
  3. `portrait-weight.webp` (`256×256` blurred radial/vertical falloff texture: `1.0` over eyes/nose/center face, `0.0` over blazer shoulders/outer hair perimeter, `< 20 KB`).
- Notice: Zero AI filters, zero facial reshaping; before/after previews verified visually before STOP 2.

### 3.4 Performance & Lighthouse Guardrails
- **Mobile Lighthouse `98` Protection:** Keep `CanvasPortal` lazy-loaded (`ssr: false`) after first paint AND on mobile `< 1024 px` gate point-cloud mount behind real scroll/touch interaction (`scroll > 8px` or `touchstart`), so initial Lighthouse Mobile load pays **`0 KB` extra Three.js** and keeps Mobile Perf within `<= 2` points (`98 -> 96–98`) while mobile human visitors still see the smooth ~`2.3k` particle dissolve cleanly on scroll! *(If `gpuTier === "low"` or `reducedMotion`, static CSS scroll fade runs cleanly with zero WebGL.)*
- **Idle / Offscreen / Leak Safety:** Pause hero `useFrame` updates cleanly when `heroMorph >= 0.995` or `IntersectionObserver` sees Hero scrolled away or `document.visibilityState === "hidden"`. Explicitly call `geometry.dispose()`, `material.dispose()`, and `.dispose()` on all 3 loaded textures on unmount.

### 3.5 Planned Files to Touch
- New: `scripts/derive-portrait-textures.mjs` (+ 3 derived WebPs under `public/images/profile/`)
- New dev-only lab route: `app/lab/portrait-dissolve/page.tsx` + `PortraitDissolveLabClient.tsx` (`robots: { index: false, follow: false }`, excluded from `sitemap.ts`, dev-only or gated cleanly)
- New WebGL component & shaders: `components/canvas/PortraitDissolve.tsx`, `shaders/portraitDissolve.vert.glsl`, `shaders/portraitDissolve.frag.glsl`
- Updates: `components/sections/Hero.tsx`, `components/sections/Hero.module.scss`, `components/canvas/SceneRoot.tsx`, `components/canvas/CanvasPortal.tsx` (optional gated mobile activation + DPR cap `1.5`), `lib/store.ts`, `ANIMATION_MAP.md`, `LEARNING.md`.

*(Zero changes to starfield, moon, loader, cursor, navigation, Motion/Sound toggles, copy, routes, projects/contact/resume/SEO, fonts, or dependencies.)*
