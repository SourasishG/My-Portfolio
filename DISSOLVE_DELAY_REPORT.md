# DISSOLVE_DELAY_REPORT.md — Step 1 Root-Cause Diagnosis & Fix Plan

> Diagnosis of the **2–5 second delay** before the Hero portrait dissolve (`PortraitDissolve`) responds to scrolling immediately after the preloader finishes (`fix/dissolve-instant-ready`, baseline tagged `v-before-dissolve-ready` on `main` @ `2990f4f`).

---

## 1. Timeline Measurements (`ms` from `navigationStart`)

Measured in headless Chrome (`--disable-blink-features=AutomationControlled`, `1440×900`, SwiftShader WebGL) against a temporarily instrumented production build (`next build && next start`) and live production (`https://my-portfolio-s7ven.vercel.app/`):

| Milestone (`performance.mark`) | Cold Load (`next start`) | Hard Reload (`next start`, cache disabled) | 2nd Visit (`loader skipped` via `sessionStorage`) | Cold Load (`4x CPU + Fast 3G`) |
|---|---:|---:|---:|---:|
| `loader:start` / `loader:skipped` | `482.7 ms` | `360.2 ms` | `133.4 ms` *(skipped)* | `3,179.2 ms` |
| `scrolltrigger:created` / `refreshed` | `587.4 ms` | `457.0 ms` | `248.2 ms` | `3,358.3 ms` |
| `loader:100` | `3,176.1 ms` | `2,053.3 ms` | — | `4,839.6 ms` |
| `lenis:started` | `3,202.6 ms` | `2,202.1 ms` | `872.7 ms` | `6,278.3 ms` |
| `loader:exit-complete` / `scroll:unlocked` | `3,951.9 ms` | `2,817.9 ms` | `145.2 ms` | `5,623.6 ms` |
| **`canvas-portal:trigger`** *(after reveal + input)* | `4,291.3 ms` | `2,999.4 ms` | `859.1 ms` | `6,039.7 ms` |
| `sceneroot:mounted` | `5,365.2 ms` | `3,844.6 ms` | `2,028.7 ms` | `8,864.8 ms` |
| `canvas:created` | `7,358.4 ms` | `5,266.6 ms` | `4,200.7 ms` | `11,110.0 ms` |
| `dissolve:chunk-loaded` | `7,492.3 ms` | `5,472.0 ms` | `4,650.7 ms` | *not reached by `11.4 s`* |
| `textures:decoded` | `7,845.5 ms` | `5,607.4 ms` | `4,994.4 ms` | *not reached by `11.4 s`* |
| `uProgress:first-nonzero` | `7,846.1 ms` | `5,607.8 ms` | `4,994.9 ms` | *not reached by `11.4 s`* |
| `textures:uploaded` + `shader:compiled` + `pointcloud:first-frame` | **`8,121.9 ms`** | **`6,445.2 ms`** | **`5,276.1 ms`** | *not reached by `11.4 s`* |
| **Dead Delay After Reveal Until First Dissolve Draw** | **`+4,170.0 ms`** | **`+3,627.3 ms`** | **`+5,130.9 ms`** | **`> +5,774 ms`** |

### Live Vercel Production Verification (`https://my-portfolio-s7ven.vercel.app/`)
- Cold load revealed Hero (`loader` gone) at **`4,003.7 ms`**, then immediately scrolled (`mouseWheel` + `scrollTo(0, 40)`):
  - `+25 ms` → `+2,200 ms` (`8,407.3 ms`): `#hero-portrait-stage[data-dissolve-active]` remained **`"false"`** (portrait stayed a static `<img>` with subtle CSS fade, zero WebGL dissolve particles).
  - By `+3,500 ms` (`9,724.8 ms`): `data-dissolve-active` finally flipped to **`"true"`**.

---

## 2. Immediate-Scroll Reproduction (Failing Before Fix)

Right when the loader exited (`scroll:unlocked = 3,951.9 ms`), the Playwright/CDP test dispatched one wheel tick (`deltaY = 40`) + `window.scrollTo(0, 40)` and polled `window.__dissolve`:

| Time After Reveal | `scrollY` | `canvasCount` | `uProgress` | `pointsVisible` | `isDissolveActive` | `fallbackOpacity` |
|---:|---:|---:|---:|---|---:|---:|
| `+25 ms` (`4,347.6 ms`) | `40 px` | `1` | **`0`** | `false` | `false` | `1.000` |
| `+80 ms` (`4,467.6 ms`) | `28 px` | `1` | **`0`** | `false` | `false` | `1.000` |
| `+200 ms` (`7,489.3 ms`) | `38 px` | `2` | **`0`** | `false` | `false` | `0.957` |
| `+500 ms` (`7,798.2 ms`) | `38 px` | `2` | **`0`** | `false` | `false` | `0.957` |
| `+1,000 ms` (`8,309.2 ms`) | `38 px` | `2` | **`0.0257`** | `true` | `true` | `0.931` |
| `+2,000 ms` (`9,326.9 ms`) | `38 px` | `2` | **`0.0329`** | `true` | `true` | `0.919` |

- **Failing screenshot (`+80 ms` after immediate scroll):** `dissolve-before-fix-fail.png` (static portrait unchanged; even `SceneRoot`'s `<Canvas>` and cosmic horizon haven't mounted yet!).
- **Late catch-up screenshot (`+3,200 ms`):** `dissolve-before-fix-late.png`.

---

## 3. Exact Causes Found (File, Line & Measured Delay)

1. **`Preloader.tsx` (`L66–85`, `L104–134`) — Un-gated fixed timer + `760 ms` post-100% gate + no scroll lock:**
   - Preloader runs a synthetic `1,650 ms` eased counter (`L105`), waits `140 ms` after `100%` (`L84`), triggers CSS exit, and then waits **another `620 ms`** (`L80–83`) before calling `setPreloaderDone(true)`.
   - Preloader never checks whether `<Canvas>`, `PortraitDissolve`, textures, or shaders are ready before reaching `100%` or unlocking exit.
   - Neither `Preloader.tsx` nor `styles/base/_reset.scss` locks scroll during loading, so early wheel/touch input hits the page underneath before reveal.
2. **`CanvasPortal.tsx` (`L25–106`) — Hard block on `preloaderDone` + `3,200 ms` idle defer (~`340–4,700 ms` loss):**
   - `if (!isHomeRoute || !preloaderDone) return;` (`L26`): Three.js / `SceneRoot` does **zero work** during the loader (`0%–100%` + `620 ms` exit = ~`3.95 s` completely wasted!).
   - After `preloaderDone`, `CanvasPortal` still waits for user input OR a **`3,200 ms` `setTimeout` + `1,500 ms` `requestIdleCallback`** (`L93–99`). When user scrolls right at reveal, `SceneRoot` chunk download only starts at `+339 ms` (`Cold`) / `+714 ms` (`2nd visit`).
3. **Serial Double `next/dynamic` Waterfall (`CanvasPortal.tsx` `L8–11` → `SceneRoot.tsx` `L33–36` → `hooks/useGpuTier.ts` `L42–105`):**
   - `CanvasPortal` dynamically imports `SceneRoot` (`+1,074 ms`), `<Canvas>` initializes WebGL (`+1,993 ms`) and waits on async `getGPUTier` inside `useGpuTier`, and **only then** starts importing `DynamicPortraitDissolve` (`+134 ms`). Total cold serial gap: **`3,201 ms` (`4,291 → 7,492 ms`)**.
4. **No Head Preloads & Late Texture Fetch (`app/layout.tsx` `L126–132`, `PortraitDissolve.tsx` `L125–160`):**
   - The 4 WebP dissolve maps (`portrait-colour-diffuse.webp`, `portrait-luminance.webp`, `portrait-alpha.webp`, `portrait-weight.webp`) have no `<link rel="preload" as="image">` hints and are only requested via `THREE.TextureLoader` **after** `PortraitDissolve` mounts (`+353 ms` in Cold, failing completely past `11.4 s` on `Fast 3G + 4x CPU`).
5. **Rest Draw Skip Defers Shader Compile & GPU Upload Until Scroll (`PortraitDissolve.tsx` `L258–268`):**
   - At rest (`uProgress <= 0.015`), `points.visible = false; return;` (`L262–267`) skips drawing completely. Consequently, WebGL **neither compiles** `portraitDissolve.vert.glsl` / `.frag.glsl` **nor uploads** the 4 textures (`gl.texImage2D`) during rest — pushing another **`+276 ms` (`Cold`) / `+838 ms` (`Hard Reload`)** stall directly onto the user's very first scroll frame!
6. **Delayed `Lenis` / `ScrollTrigger` + Deadzone + Damping Lag (`SmoothScrollProvider.tsx` `L212–230`, `Hero.tsx` `L78`, `L85–96`, `PortraitDissolve.tsx` `L247–260`):**
   - `SmoothScrollProvider` defers importing `lenis` + `gsap` behind input or `1,800 ms` timeout (`L223–229`). Note `lenis:started` happened at `+727 ms` (`2nd visit`) and `+655 ms` (`throttled`) **after** reveal.
   - `Hero.tsx` creates `ScrollTrigger` inside `setTimeout(..., 100)` (`L85`), and `uProgress` only updates when ScrollTrigger fires events — never directly computed from `window.scrollY / heroRange` in `useFrame`.
   - Two deadzones (`smoothProgressRef <= 0.015` in `PortraitDissolve.tsx` `L260–263` and `progress <= 0.025` in `Hero.tsx` `L78`) hide particles for the first ~`18–29 px` of scroll, while `THREE.MathUtils.damp(..., 10, dt)` smears startup across ~150–250 ms.

---

## 4. Proposed Fix Plan (Step 2 — Pending STOP 1 Approval)

Implement cleanly on `fix/dissolve-instant-ready` (no visual/palette look changes, no second `<Canvas>`, no new dependencies):

1. **Early Resource Pre-Warm Without Blocking Hero LCP:**
   - Preload the 4 dissolve maps (`portrait-colour-diffuse.webp`, `portrait-luminance.webp`, `portrait-alpha.webp`, `portrait-weight.webp`) in `<head>` (`app/layout.tsx` or Hero mount preload).
   - Eagerly warm `SceneRoot` + `PortraitDissolve` imports during `Preloader` mount (and immediately after first paint on returning `skip` visits, removing `3,200 ms` idle delay on desktop Hero canvas while keeping `< 1024 px` Lighthouse mobile LCP/TBT guard intact).
   - Switch initial GPU tiering (`hooks/useGpuTier.ts`) to a synchronous WebGL renderer heuristic first (zero network/async block before mount), refining in the background if needed.
   - Decode the 4 WebP images asynchronously off the main thread via `createImageBitmap` (with HTMLImage fallback) paired cleanly into Three.js textures without stalling `< 50 ms` tasks.
2. **Pre-Mount `<Canvas>` Under Preloader + Warm GPU Compile & Upload (`SceneRoot.tsx` + `PortraitDissolve.tsx`):**
   - Render `CanvasPortal` & `<SceneRoot>` + `DynamicPortraitDissolve` **under** the fixed `Preloader` overlay immediately while loading.
   - Remove the rest skip that prevented shader compilation: during rest (`under loader`), issue a hidden/zero-alpha warm draw (`renderer.compile` / 1 rendered frame with `opacity ~ 0` if `uProgress === 0`, or minimal warm draw) so textures upload (`textures:uploaded`) and GLSL shaders compile (`shader:compiled`) **before** the loader reaches `100%`.
   - Track exact readiness milestones in `useSceneStore` (`dissolveChunkLoaded`, `dissolveTexturesReady`, `dissolveGpuCompiled`, `dissolveFirstFrameRendered`, `scrollReady`).
3. **Gate `Preloader` Completion on Real Dissolve Readiness (~4.5s Hard Cap) + Synchronous Scroll Lock/Unlock:**
   - During the existing `Preloader` progress ramp (`0% -> 94%`), keep telemetry counting smoothly while waiting on real dissolve + `ScrollTrigger` + `Lenis` readiness (with a `4.5 s` hard ceiling so Fallback static photo reveals safely on WebGL failure / slow networks, logging dev-only warning if hit).
   - Lock body scroll cleanly (`overflow: hidden` + `lenis.stop()`) only while Preloader is covering the viewport; release the lock and call `lenis.start()` + mark `preloaderDone(true)` **in the exact frame exit begins (`setIsExiting(true)`)** rather than waiting `620 ms` after exit animation completes, so wheel/touch input works instantaneously the moment Hero becomes visible.
4. **Make `uProgress` a Pure Function of `window.scrollY` Per Frame + Zero Deadzone + Fast 120 ms Crossfade (`Hero.tsx` + `PortraitDissolve.tsx` + `PortraitHalftone.module.scss`):**
   - Measure Hero bounds cleanly via `ResizeObserver` + `document.fonts.ready` (`heroStart`, `heroRange` cached cleanly in store/ref without per-frame DOM reflow) and refresh `ScrollTrigger` + ensure `scrollRestoration = "manual"` / pre-reveal sync.
   - Every frame inside `PortraitDissolve.useFrame`: compute `target = clamp((scrollY - heroStart) / heroRange, 0, 1)` directly (fallback to `storeState.heroMorph` if ScrollTrigger active), skip damping on frame 1 so late/early scrolls snap immediately, and use fast damping `1 - Math.exp(-dt * 20)` (`18+`) so **1 px** scroll produces visible particles within 1–2 frames (`zero 0.015 / 0.025 deadzone` when `uProgress > 0.0005`, paired with a crisp `120 ms` photo-to-particle cross-fade).
5. **Fast Returning Visits (Preloader Skipped) + Safe Fallbacks Kept:**
   - When `sessionStorage` skips the loader (`Hero` paints SSR `<img>` immediately at LCP = 0 delay), `CanvasPortal` mounts immediately alongside hydration (`no 3,200 ms wait`), pre-warms textures with `createImageBitmap`, and if the user scrolls before frame 1 arrives, frame 1 reads current `scrollY` (`target`) and catches up immediately.
   - Preserve Motion Off, `prefers-reduced-motion`, and WebGL-failed static fallback (`Preloader` marks dissolve N/A immediately on WebGL unavailability so loader never hangs).

**STOP 1: Ready for your approval of this diagnosis & fix plan before implementing Step 2.**
