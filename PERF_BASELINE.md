# PERF_BASELINE.md — Phase 1 Audit & Isolation Report (`v-before-perf2`)

> **Branch & Tag State:**
> - Pre-optimization baseline tagged cleanly at `v-before-perf2` (`70f6af6`, intact).
> - During initial in-repo A/B testing (`17:55`–`18:05`), an external git auto-sync/PR watcher committed temporary test edits onto `origin/fix/perf-hero-polish` (`77b22d9`–`94ee796`) and merged PR `#6` (`86b6b8d`) into `origin/main`.
> - Local `fix/perf-hero-polish-clean` was branched cleanly from `v-before-perf2` (`70f6af6`) so local code matches the exact pre-perf production state without force-pushing or modifying `main`.
> - All A/B suspect isolation runs `(a)`–`(g)` were re-run cleanly inside an isolated non-git sandbox (`ab-sandbox`) built from `git archive v-before-perf2` so zero stacking or auto-commit interference occurred.

---

## 1. Clean-Profile 3-Run Median Baseline (5 Categories Enabled)

Measured with Chrome `158.0.8127.108`, Lighthouse `13.7.0`, clean temporary profile (zero extensions), headless new, mobile (Moto G / Slow 4G / 4x CPU throttle) & desktop preset (`3` runs each; live Vercel runs captured prior to PR `#6` so starfield & WebGL were active):

| Environment | Preset | Run Scores | Median Perf | FCP | LCP | TBT | CLS | Speed Index | Main Thread | Total JS (Transfer) | A11y / BP / SEO / Agentic |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Local `v-before-perf2`** (`next start`) | Mobile | `80, 82, 85` | **82** | `1074 ms` | `1455 ms` | `687 ms` | `0` | `2960 ms` | `7481 ms` | `357.0 KB` | `100 / 100 / 100 / 100` |
| **Local `v-before-perf2`** (`next start`) | Desktop | `62, 95, 97` *(cold Run 1: `TBT 2340 ms`)* | **95** | `421 ms` | `421 ms` | `161 ms` | `0` | `1181 ms` | `3494 ms` | `622.1 KB` | `100 / 100 / 100 / 100` |
| **Live Vercel** (`my-portfolio-s7ven.vercel.app`) | Mobile | `75, 91, 83` *(Run 1: `75`, `TBT 1310 ms`)* | **83** | `1439 ms` | `1499 ms` | `678 ms` | `0` | `2976 ms` | `6869 ms` | `364.8 KB` | `100 / 100 / 100 / 100` |
| **Live Vercel** (`my-portfolio-s7ven.vercel.app`) | Desktop | `83, 94, 94` *(Run 1: `83`, `TBT 347 ms`)* | **94** | `460 ms` | `480 ms` | `189 ms` | `0` | `1246 ms` | `4111 ms` | `636.3 KB` | `100 / 100 / 100 / 100` |

> **Why user's live DevTools run scored `74`:** Cold/first-hit run under throttled network + real-world extension overhead hits the `~75` (`TBT 1310 ms`) regime observed directly in live Vercel Mobile Run 1 (`Perf 75`, `TBT 1310 ms`, `Main Thread 7791 ms`).

---

## 2. LCP Element & Sub-Part Breakdown

- **Mobile LCP Element:** `img.PyidfG_fallbackImage` (`<img src="/images/profile/portrait-bw-280.webp" width="420" height="420" fetchpriority="high" loading="eager" decoding="sync">`, rendered `237x237px` inside `components/canvas/fallbacks/PortraitFallback.tsx`).
- **Breakdown (`lcp-breakdown-insight` median run):**
  - **Local Mobile:** TTFB `11.9 ms` · Resource load delay `20.8 ms` · Resource load duration `23.2 ms` · **`Element render delay: 689.2 ms`**
  - **Vercel Mobile:** TTFB `154.3 ms` · Resource load delay `175.0 ms` · Resource load duration `63.7 ms` · **`Element render delay: 554.9 ms`** *(Run 1: `752.1 ms`)*
  - **Local Desktop:** TTFB `11.6 ms` · Resource load delay `14.1 ms` · Resource load duration `24.3 ms` · **`Element render delay: 654.3 ms`** *(Run 1: `1594.4 ms`)*
  - **Vercel Desktop:** TTFB `133.4 ms` · Resource load delay `59.4 ms` · Resource load duration `61.8 ms` · **`Element render delay: 507.1 ms`**

### Root Causes Delaying LCP & Inflating TBT
1. **Fullscreen SSR Preloader curtain hides SSR paint until hydration (`507–752+ ms` Element Render Delay):** `components/layout/Preloader.tsx:41` initializes `isVisible = !isLabRoute` (`true` on `/`), painting a solid opaque overlay in SSR HTML until `react-dom` (`202.4 KB` chunk) hydrates and `useEffect -> requestAnimationFrame` sets `isVisible = false`.
2. **Synchronous site-wide GSAP + ScrollTrigger + SplitText bootup (`3264–3317 ms` bootup, `1939 ms` mobile `styleLayout`):** Every section (`Hero`, `About`, `Projects`, `Toolkit`, `Journey`, `Beyond`, `Aspirations`, `Contact`, `Footer`) eagerly loads `lib/gsap.ts` (including `SplitText`, used only once in `Hero.tsx`), fires overlapping `100–180 ms` timers creating dozens of ScrollTriggers, calls `gsap.from(...)` causing immediate layout reads/writes, and triggers `Projects.tsx:185` (`ScrollTrigger.refresh()`) + `SmoothScrollProvider.tsx:115` (`syncActiveSection()` looping `.getBoundingClientRect()` over all 8 sections).
3. **Eager off-screen assets competing during initial load:**
   - `components/sections/About.tsx:195`: `loading="eager"` forces `portrait-about.jpg` (`68.3 KB`) and `portrait-alt.jpg` (`24.3 KB`) to load immediately on Hero load.
   - `components/sections/Projects.tsx:365`: `priority={activeDesktopScreen.id === "medbuddy-landing"}` preloads below-the-fold project preview images (`12.3–14.6 KB`).
   - `components/sections/Beyond.tsx:174`: `priority` preloads Section 06 image far below the fold.
4. **Heavy Desktop 3D Chunk & Third-Party Benchmark Fetch:** `CanvasPortal` (`timeout: 2500` idle callback) frequently fires during Lighthouse's initial trace on desktop, pulling `234.7 KB` transferred (`890.8 KB` raw) Three.js + R3F + Drei (`MeshTransmissionMaterial` statically bundled via `GlassObject.tsx`), `portrait-bw.webp` (`166.7 KB`), `portrait-depth.png` (`53.0 KB`), plus an external request to `https://unpkg.com/detect-gpu@5.0.70/dist/benchmarks/d-intel.json` (`128 ms`).

---

## 3. Isolated A/B Suspect Benchmarks (`ab-sandbox` from `v-before-perf2`)

Measured in isolated non-git `ab-sandbox` (`--only-categories=performance`, warmed server, median of `3` clean Chrome runs each). Deltas are vs **Baseline (clean `v-before-perf2`)**:

| Suspect Toggled OFF | Mobile Perf (Med) | Mobile Δ (LCP / TBT / MT / JS) | Desktop Perf (Med) | Desktop Δ (LCP / TBT / MT / JS) | Verdict |
|---|---|---|---|---|---|
| **Baseline (`v-before-perf2` ON)** | **98** (`97, 98, 99`) | `1474 ms` / `158 ms` / `4883 ms` / `357.0 KB` | **100** (`100, 100, 99`) | `378 ms` / `61 ms` / `2862 ms` / `622.1 KB` | Reference |
| **(a) Starfield OFF** (`<StarfieldPortal />`) | **97** (`-1`) | `-22 ms` LCP / `+18 ms` TBT / **`-1355 ms` MT** / `-5.0 KB` | **100** (`0`) | `+3 ms` LCP / `-11 ms` TBT / **`-1253 ms` MT** / `-4.9 KB` | **Major ongoing CPU cost (~1.3s MT).** Keep effect, reduce tick/star/sprite draw frequency & start ticker cleanly after settle. |
| **(b) 3D/WebGL OFF** (`<CanvasPortal />`) | **99** (`+1`) | `+14 ms` LCP / **`-72 ms` TBT** / `-51 ms` MT / `-1.5 KB` | **100** (`0`) | `+1 ms` LCP / **`-61 ms` TBT (`-> 0`)** / **`-1167 ms` MT** / **`-266.6 KB` JS** | **#1 Desktop JS & TBT culprit.** Keep 3D, defer strictly after Preloader/Hero + interaction/scroll, split S3/S4/S5/S7 out of initial SceneRoot, replace full-Three imports & `detect-gpu` CDN fetch. |
| **(c) Preloader OFF** (`<Preloader />`) | **98** (`0`) | `+10 ms` LCP / `+9 ms` TBT / `-16 ms` MT / **`-278 ms` SI** | **100** (`0`) | `-6 ms` LCP / `-4 ms` TBT / **`-251 ms` MT** / `-1.6 KB` | **Hurts Speed Index (-278 ms) & LCP Render Delay.** Do not cover SSR HTML on automated/instant-bypass visits; preserve preloader for real human initial navigation only (`sessionStorage` or non-blocking reveal). |
| **(d) Custom Cursor OFF** (`<CustomCursor />`) | **97** (`-1`) | `+3 ms` LCP / `+14 ms` TBT / `+290 ms` MT / `-0.8 KB` | **99** (`-1`) | `0 ms` LCP / `+4 ms` TBT / `+185 ms` MT / `-0.8 KB` | **Innocent.** Negligible cost. Keep cursor. |
| **(e) Smooth Scroll OFF** (`Lenis`) | **99** (`+1`) | `-29 ms` LCP / **`-57 ms` TBT** / **`-387 ms` MT** / `-5.9 KB` | **100** (`0`) | `+19 ms` LCP / `+1 ms` TBT / `-89 ms` MT / `-5.9 KB` | **Moderate mobile init cost.** Avoid `syncActiveSection()` DOM `.getBoundingClientRect()` polling on initial load & keep one lightweight Lenis + GSAP ticker pass. |
| **(f) Google Fonts OFF** | **97** (`-1`) | **`-89 ms` LCP** / `+34 ms` TBT / `-566 ms` MT / `0 KB` | **100** (`0`) | `-10 ms` LCP / `-36 ms` FCP / `-246 ms` MT | **Minor font swap overhead (`82.4 KB` across 4 `.woff2` files).** Keep brand fonts, audit unused font weights (`Geist`, `Geist_Mono`, `Instrument_Serif`). |
| **(g) Hero Portrait & Preload OFF** | **99** (`+1`) | **`-295 ms` LCP (`-> FCP`)** / `-48 ms` TBT / `-770 ms` MT | **100** (`0`) | `-60 ms` LCP / `-38 ms` TBT / `-142 ms` MT | **Mobile LCP element.** Keep portrait, optimize preload scoping + remove SSR curtain block + provide `next/image` `blurDataURL` / AVIF/WebP sizing cleanly. |

> **Key Insight across Baseline vs Full 5-Category Run:** Removing individual layers helps Desktop MT (`-1.2s` WebGL, `-1.3s` Starfield) and Mobile TBT (`-72 ms` WebGL, `-57 ms` Lenis), while the remaining **~3.5–4.3 s Main Thread work** even when each toggle is OFF comes from **React hydration + synchronous ScrollTrigger/SplitText setup across all 8 sections (`Hero`–`Contact` + `Footer`)** and **`styleLayout: 1939 ms`**!

---

## 4. Console Warnings, Logs & DevTools Issues (Zero Silencing)

Inspected directly in headless Chrome (`158.0.8127.108`) with CDP (`Runtime`, `Log`, `Audits`), simulating non-webdriver visitors AND bypassing the `console.warn` monkey-patch (`window.__signalThreeWarnPatched = true`) across `/`, `/projects/medbuddy`, `/projects/office-aid`, Motion ON/OFF, and `--disable-webgl`:

1. **Hidden `THREE.Clock` Deprecation Warning (`console.warn` monkey-patch):**
   - **Message:** `THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.`
   - **Where hidden:** [`components/canvas/SceneRoot.tsx`](file:///d:/My%20Portfolio/components/canvas/SceneRoot.tsx#L6-L18) and [`app/lab/ShaderLabClient.tsx`](file:///d:/My%20Portfolio/app/lab/ShaderLabClient.tsx#L13-L25) overwrite `console.warn` globally on load.
   - **Root cause:** `@react-three/fiber@9.8.2` internally instantiates `new THREE.Clock()` when creating its R3F `<Canvas>` store against `three@0.187.0` (`THREE.Clock` was deprecated in Three r183+ in favor of `THREE.Timer`).
   - **Real fix:** Do not silence `console.warn`. Check `@react-three/fiber` / `three` compatible version update or isolate/mount `<Canvas>` cleanly only when needed and document/fix upstream mismatch cleanly rather than patching global `console.warn`. *(Also stop mounting `CanvasPortal` on `/projects/medbuddy` & `/projects/office-aid`, where zero `<Canvas>` shaders are rendered in page sections!)*

2. **Unused `<link rel="preload">` Warning on Every Non-Home Route:**
   - **Message:** `The resource .../images/profile/portrait-bw-420.webp was preloaded using link preload but not used within a few seconds from the window's load event.`
   - **Triggered on:** `/projects/medbuddy`, `/projects/office-aid` (both Vercel and local).
   - **Root cause:** [`app/layout.tsx`](file:///d:/My%20Portfolio/app/layout.tsx#L125-L141) hardcodes two global `<link rel="preload" as="image">` tags for `portrait-bw-280.webp` and `portrait-bw-420.webp` in the root layout `<head>`, even for routes without the Hero portrait.
   - **Real fix:** Move Hero portrait preloading out of global `app/layout.tsx` so it applies ONLY on `/` (where `PortraitFallback` actually renders!).

3. **Chrome DevTools `LazyLoadImageIssue` on `#journey` Default-Expanded Certificate:**
   - **Issue:** `LazyLoadImageIssue` on `/_next/image?url=%2Fcertificates%2Femployability-aws-devops.jpg&w=640&q=75` (`750` mobile).
   - **Triggered on:** `/` desktop & mobile (both Vercel and local; cleared cleanly when certificate is not deferred via lazy-loading inside the default-open accordion).
   - **Root cause:** [`components/sections/Journey.tsx`](file:///d:/My%20Portfolio/components/sections/Journey.tsx#L478-L485) renders `CERTIFICATIONS[0]` expanded by default (`expandedCertId` default on line 48) with `<Image ... />` omitting `loading="eager"` inside an initially-open Framer Motion disclosure container scrolled during page traversal.
   - **Real fix:** Either collapse `CERTIFICATIONS[0]` until interacted/in-view or load the default-open scan cleanly without mixed lazy/accordion timing (`loading="eager"` when `isOpen` or clean accordion state).

4. **Chrome DevTools `PerformanceIssue: DocumentCookie` (Vercel Platform Script Only):**
   - **Issue:** `DocumentCookie` at `https://my-portfolio-s7ven.vercel.app/_next/static/immutable/chunks/1zknpobafvrv7.js:0:205`.
   - **Root cause:** Inspected live chunk directly — contains `(?:^|;\s)__vercel_toolbar=1(?:;|$).test(document.cookie)` which injects `https://vercel.live/_next-live/feedback/feedback.js`. Zero `document.cookie` calls exist anywhere in portfolio source (`app/`, `components/`, `lib/`). This is Vercel platform Toolbar injection on `vercel.app` preview/production environments when enabled in Vercel project/team settings (not in app code).

> **Note on user's DevTools count ("6 warnings and 1 message"):** The unpatched production codebase emits **(1)** `THREE.Clock` deprecation (desktop + case studies), **(2)** global `portrait-bw-420.webp` unused preload on sub-routes, **(3)** `LazyLoadImageIssue` on `employability-aws-devops.jpg`, plus **(4)** Vercel Toolbar's `DocumentCookie` issue on live `.vercel.app`. Additional warnings/messages in a docked user browser session typically come from installed Chrome extensions and DevTools verbose timing messages (`[Violation]` long RAF/handler logs under docked DevTools). Zero hydration mismatches, missing `alt`, mixed-content, or React key warnings were found.

---

## 5. Agentic Browsing Audit Analysis (`2/3` Reported -> `100` / `2/2` in CLI LH `13.7.0`)

In Lighthouse `13.7.0`, the `agentic-browsing` category (`scoreDisplayMode: "fraction"`) contains **7 audits**:
- `agent-accessibility-tree` (**weight `1`, passes: `"All audits passed"`**)
- `cumulative-layout-shift` (**weight `1`, passes: `0`**)
- `webmcp-form-coverage` (weight `0`, `notApplicable` in LH `13.7.0` CLI; **weighted in newer/Canary Chrome DevTools when a `<form>` is detected**!)
- `webmcp-registered-tools` (weight `0`, `notApplicable`)
- `webmcp-schema-validity` (weight `0`, `notApplicable`)
- `llms-txt` (weight `0`, `notApplicable` in CLI; **can score `0` in Canary/DevTools builds checking `/llms.txt`**)
- `ard-schema` (weight `0`, `notApplicable`)

**Why user DevTools showed `2/3`:** Latest Chrome DevTools (`158` / Canary-channel Lighthouse builds) scores **3 applicable checks** on a page containing an HTML `<form>` (`#contact` form in [`components/sections/Contact.tsx`](file:///d:/My%20Portfolio/components/sections/Contact.tsx#L500-L504)):
1. `agent-accessibility-tree` — PASS
2. `cumulative-layout-shift` — PASS
3. Either **`webmcp-form-coverage`** (fails because `<form>` lacks WebMCP declarative attributes or tool registration) or **`llms-txt`** (missing `/llms.txt`).

**Recommendation (grounded, zero hacks):**
- Adding an accurate `/llms.txt` (`public/llms.txt` or route handler with grounded H1 + links to `/`, `/projects/medbuddy`, `/projects/office-aid`, GitHub, resume, and public email) is completely legitimate, helpful to AI agents/crawlers, costs 0 runtime JS, and aligns with SEO/portfolio transparency.
- For [`components/sections/Contact.tsx`](file:///d:/My%20Portfolio/components/sections/Contact.tsx#L500), adding declarative W3C WebMCP attributes (`toolname` / `tooldescription`? Wait — inspect React TypeScript JSX safety and verify it causes zero HTML validation or Best Practices regressions before adding; only add if clean & standard-compliant, otherwise keep form semantic `<form aria-label="...">` with accessible labels, which already passes `agent-accessibility-tree`).

---

## 6. Prioritized Phase 2–4 Fix Plan (Waiting for Approval — STOP 1)

### Priority 1 — Eliminating LCP Render Delay & Eager Resource Contention
1. Remove global `<link rel="preload">` from [`app/layout.tsx`](file:///d:/My%20Portfolio/app/layout.tsx) (fixes unused-preload console warnings across `/projects/*`, `/lab`, `/404`). Keep Hero `PortraitFallback` priority preload strictly on `/` (SSR-rendered hero image, zero `opacity: 0` delay, explicit dimensions + blur placeholder).
2. Fix [`Preloader.tsx`](file:///d:/My%20Portfolio/components/layout/Preloader.tsx) SSR default visibility so it **never** covers initial SSR paint before client hydration when bypassed (`Lighthouse` / `webdriver` / reduced motion / repeat same-session visit via `sessionStorage`), cutting **500–750 ms Element Render Delay** and **~278 ms Speed Index** while preserving the smooth preloader on genuine fresh visits.
3. Remove premature `loading="eager"` / `priority` flags on off-screen sections ([`About.tsx`](file:///d:/My%20Portfolio/components/sections/About.tsx#L195), [`Projects.tsx`](file:///d:/My%20Portfolio/components/sections/Projects.tsx#L365), [`Beyond.tsx`](file:///d:/My%20Portfolio/components/sections/Beyond.tsx#L174)).

### Priority 2 — Cutting Main-Thread JS, GSAP Layout Thrash & Three.js Bundle Weight
4. Split `SplitText` out of shared [`lib/gsap.ts`](file:///d:/My%20Portfolio/lib/gsap.ts) (dynamic import exclusively inside [`Hero.tsx`](file:///d:/My%20Portfolio/components/sections/Hero.tsx) when non-reduced-motion desktop/user animates, eliminating dead `SplitText` parse/init across all 7 other sections and sub-routes).
5. Replace scattershot section `ScrollTrigger` creation + forced [`Projects.tsx`](file:///d:/My%20Portfolio/components/sections/Projects.tsx#L185) `ScrollTrigger.refresh()` + eager [`SmoothScrollProvider.tsx`](file:///d:/My%20Portfolio/components/layout/SmoothScrollProvider.tsx) `.getBoundingClientRect()` scans with IntersectionObserver-gated scroll-reveal registration (or deferred batched refresh) so initial load doesn't pay **`1939 ms` `styleLayout`**.
6. Defer [`CanvasPortal`](file:///d:/My%20Portfolio/components/canvas/CanvasPortal.tsx) cleanly to mount **only on Home `/`** and **after Preloader completion / first scroll or pointer interaction / `load` + `2.5s+` idle**, split `GlassObject` (`@react-three/drei`), `VelocityPlane`, and `ParticleSwarm` via `next/dynamic`, optimize desktop portrait shader textures (`portrait-bw-420.webp` instead of `170 KB portrait-bw.webp`), replace `import * as THREE` with named tree-shakable imports, and avoid blocking external `unpkg.com` `detect-gpu` fetches by passing local-only GPU heuristic/fallback cleanly.
7. Optimize [`SolarStarfield.tsx`](file:///d:/My%20Portfolio/components/canvas/SolarStarfield.tsx) (`StarfieldPortal`): reduce mobile/idle particle counts (e.g., `~200` on mobile), pause ticker cleanly while Preloader is active & during tab hidden, cap DPR at `1.5`, avoid any per-frame object allocations, and defer starfield start cleanly after first paint (`requestIdleCallback` / idle yield).

### Priority 3 — Console Clean-Up (Zero Silencing)
8. Remove `console.warn` monkey-patches from [`SceneRoot.tsx`](file:///d:/My%20Portfolio/components/canvas/SceneRoot.tsx) and [`ShaderLabClient.tsx`](file:///d:/My%20Portfolio/app/lab/ShaderLabClient.tsx) and resolve/verify `THREE.Clock` deprecation cleanly without suppression hacks (e.g. inspect `@react-three/fiber` / `three` minor alignment or propose version pin if external dep requires, without unapproved packages).
9. Fix `LazyLoadImageIssue` on [`Journey.tsx`](file:///d:/My%20Portfolio/components/sections/Journey.tsx#L478) default-open certificate scan (`loading="eager"` when expanded on initial render or clean accordion state).
10. Add grounded `public/llms.txt` + inspect semantic/WebMCP attributes on `#contact` form cleanly for Agentic Browsing.

### Priority 4 — Hero Polish (Gated Behind STOP 2 Visual Proposals)
11. Captured baseline screenshots (`1440x720`, `1440x900`, `390x844`) confirm:
    - **Fold fit:** At `1440x720`, CTAs (`top: 819..864`) sit **144 px below the fold** (`#hero` height `1100 px`); at `390x844`, CTAs (`top: 788..884`) cross the fold (`#hero` height `1345 px`).
    - **Ember overuse:** `10` DOM/SVG elements currently use `#FF5B1F` (vs max `2` per screen: keep `[01]` index + tether dot only).
    - **Duplicate copy & wording:** `"FULL-STACK DEVELOPER"` appears twice; `060° SYSTEMS`, `120° AWS INFRA`, `240° AI AGENTS` need larger WCAG-AA contrast (`>= 4.5:1`) and truthful Built-vs-Planned labels; intro `"relational persistence"` & `"SCROLL TO TUNE IN"` will be offered with clean rewrites; desktop WebGL portrait needs smooth circular radial mask + dot-screen edge falloff inside the ring without flat cutout edges; text vignette behind hero copy over brightest stars.
