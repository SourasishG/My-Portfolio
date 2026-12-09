# PORTRAIT_NEEDLE_PLAN.md — Phase 1 Audit & Engineering Plan

> Scope: **Hero Compass Portrait & Dial Needle Only** (`#hero` / [`Hero.tsx`](components/sections/Hero.tsx) + Hero portrait/dissolve components). Everything else (moon, starfield, preloader, cursor design, nav, toggles, copy, SEO, routes, contact form) stays untouched.

---

## 1. Phase 1 Audit Findings

### 1.1 Current Portrait Rendering Pipeline
1. **DOM / LCP Layer — [`components/canvas/fallbacks/PortraitFallback.tsx`](components/canvas/fallbacks/PortraitFallback.tsx) & [`components/canvas/PortraitHalftone.module.scss`](components/canvas/PortraitHalftone.module.scss):**
   - Renders `<Image src="/images/profile/portrait-bw-420.webp" width={420} height={420} priority ... />` inside `.fallbackContainer` (`z-index: 1`) over `.dotScreenOverlay` (`9px x 9px` subtle radial dot grid at `z-index: 0`).
   - Although named `portrait-bw-420.webp`, that `420x420` asset is **already a colour cutout**, but it is only `420x420` (below `1000x1000`), shows slight cutout hair-edge haloes, and is hidden on desktop (`opacity: 0`) whenever `[data-dissolve-active="true"]`.
2. **WebGL Layer — [`components/canvas/SceneRoot.tsx`](components/canvas/SceneRoot.tsx) & [`components/canvas/PortraitDissolve.tsx`](components/canvas/PortraitDissolve.tsx):**
   - Mounts `<PortraitDissolve>` (`THREE.Points`, `94x112` on High tier) synced to `#hero-portrait-stage`.
   - [`shaders/portraitDissolve.vert.glsl`](shaders/portraitDissolve.vert.glsl) & [`shaders/portraitDissolve.frag.glsl`](shaders/portraitDissolve.frag.glsl) sample monochrome `portrait-luminance.webp` (`768x768`), `portrait-alpha.webp` (`768x768`), and `portrait-weight.webp` (`256x256`) at rest (`uProgress = 0`), turning the portrait into a **monochrome bone-white/amber halftone dot mosaic** on desktop (and mobile after interaction).
   - **Cursor reaction currently:** `PortraitDissolve.tsx` reads `useSceneStore.getState().pointer` in `useFrame`, computing a radial `uPointer` push (`0.011`) + `z` lift + `rotation.x/y` tilt (`0.16`/`0.12` rad).
   - Legacy [`components/canvas/PortraitHalftone.tsx`](components/canvas/PortraitHalftone.tsx) / `shaders/e2PortraitHalftone.*.glsl` remain used only by [`app/lab/ShaderLabClient.tsx`](app/lab/ShaderLabClient.tsx).

### 1.2 Colour Original Search (`/public`, `/assets`, `/content`, `git log --all --stat -- public`)
- **Working tree (`public/images/profile/`):**
  - `portrait-bw.webp`: `1024x1024` sRGB RGBA (`170.4 KB`, desaturated B&W cutout, `avgRGBDiff = 0.00`).
  - `portrait-bw-420.webp`: `420x420` sRGB RGBA (`28.7 KB`, colour cutout, `avgRGBDiff = 13.89` — below `1000x1000`).
  - `portrait-bw-280.webp`: `280x280` sRGB RGBA (`14.2 KB`, unused colour cutout).
  - `portrait-luminance.webp` (`768x768`), `portrait-alpha.webp` (`768x768`), `portrait-weight.webp` (`256x256`): monochrome derived dissolve maps.
  - `portrait-depth.png` (`1024x1024`, B&W), `portrait-alt.jpg` (`768x1024`, B&W), `portrait-about.jpg` (`768x1024`, colour cafe photo for About section).
- **Recovered from Git History (`169bc408d0ca0e1fa2a1fba842f1568b452df945~1`):**
  - `public/images/profile/portrait-main.jpg`: **`1024 x 1024`** sRGB JPEG (`162,438` bytes) — **original full-colour studio portrait** against a soft slate-blue studio background (`avgRGBDiff = 25.90`). Sharp eyes, glasses, skin texture, dark shirt & charcoal blazer.
  - `public/images/profile/portrait-cutout.png`: **`1024 x 1024`** sRGB RGBA PNG (`734,396` bytes) — full-colour transparent cutout (shows minor dark edge fringe around outer hair curls on inspection).
- **Resolution Assessment (Sections 2.3 & 2.4):**
  - On Hero, `.portraitCenterCard` renders at `<= 300px` (`< 640px`), `~264px` (`1024px`), `~321px` (`1440px`), and `360px` (`1920px`).
  - The recovered `1024 x 1024` studio master satisfies **`>= 1000 x 1000 px`** (`2.8x–3.2x` desktop diameter), **but does not reach `1400 px` or `2000 px` tall** (no higher-res file exists anywhere in git history or the workspace). **STOP 1 asks user whether to proceed with the `1024x1024` git master or supply a `>= 2000 px` original file.**

### 1.3 Current Needle Architecture
- Inside `.centralStageWrap` ([`Hero.tsx`](components/sections/Hero.tsx) L231–L295, [`Hero.module.scss`](components/sections/Hero.module.scss) L207–L370):
  - `.rotaryDialSvg` (`viewBox="0 0 600 600"`) draws the outer ring (`r="290"`, i.e., `96.67%` half-width / `48.33%` full-width), static `W/E/S` ticks, and a **fixed North ember tick (`y1=0..20`) + dot (`cx=300, cy=10`)**.
  - `<span className={styles.northGuide} />` renders a **fixed vertical dashed ember line** (`border-left: 1.5px dashed #FF5B1F`) at top center.
  - Currently **not animated**: `Hero.tsx` L155–L182 only listens to `pointermove` inside `0.85 * width` to trigger rotary sector audio (`playRotaryTick()`).
  - Six orbital `.dialLabel` spans sit around the circle (`000°`, `060°`, `120°`, `180°`, `240°`, `300°`), where `.dialLabelN` currently hardcodes `color: #FF5B1F`.

### 1.4 Scroll Dissolve Compatibility
- Scroll-scrubbed GPU particle dissolve (`PortraitDissolve.tsx`, `dissolveConfig.ts`, `portraitDissolve.*.glsl`) **already exists** on `main` (`029ad5a`). It must remain functional and visually continuous when scrolling off the colour portrait.

### 1.5 Current Baselines (`main` @ `029ad5a6`)
- **Desktop Lighthouse (`1440` preset):** Perf **`100`** | A11y **`100`** | BP **`100`** | SEO **`100`** (`FCP 354 ms`, `LCP 354 ms`, `TBT 0 ms`, `CLS 0`).
- **Mobile Lighthouse:** Perf **`97`** | A11y **`100`** | BP **`100`** | SEO **`100`** (`FCP 1224 ms`, `LCP 1294 ms`, `TBT 176 ms`, `CLS 0`).
- **Hero Screenshots (current `main`):**
  - `1440px` rest: `dissolve-1440-rest.png` (currently renders monochrome particle halftone mosaic over portrait).
  - `390px` rest: `dissolve-390-rest.png` (currently renders `420x420` `portrait-bw-420.webp` before interaction).

---

## 2. Implementation Plan

### 2.1 Asset Pipeline & Colour Portrait (`Change 1`)
1. **Tag & Branch:** Create tag `v-before-colour-needle` on `main` (`029ad5a`) and work in branch `feat/portrait-colour-needle`.
2. **Preserve Master & Reproducible Script (`/scripts/process-portrait.mjs`):**
   - Store the untouched full-colour master in `assets/source-portraits/` (outside `/public`, so large source masters are never served publicly).
   - Process via `sharp`: clean hair-edge alpha de-fringing / smooth alpha feathering (against dark background #07080A, zero haloing), subtle neutral studio white-balance & gentle tonal curve + clarity without altering skin texture or facial features, subtle bottom shoulder alpha fade so shoulders blend smoothly into the circular edge.
   - Output compact sRGB assets into `public/images/profile/` (`each < 150 KB`):
     - `portrait-colour-1024.avif` & `portrait-colour-1024.webp` (primary `1024x1024` cutout — or `1400x1400+` if high-res master supplied)
     - `portrait-colour-640.webp` (optional mid density / dissolve texture, plus tiny inline blur placeholder data URL derived from the colour master)
     - Refresh `portrait-alpha.webp` / `portrait-weight.webp` (`derive-portrait-textures.mjs` / unified pipeline) matching the exact colour cutout geometry.
   - Verify before/after visual comparison + **400% hair-edge zoom crop** on `#000000` background at **STOP 2**.
3. **Hero Rest State (`PortraitFallback` + CSS Studio Rim & Parallax):**
   - Keep `next/image` (`<PortraitFallback priority />`) ALWAYS visible at scroll rest (`progress <= 0.03`) for true-colour sharpness, best LCP, and zero halftone dot-screen over the face!
   - Keep `.dotScreenOverlay` behind the cutout (`z-index: 0`), add soft CSS-only ember warm rim on one side + faint cool cyan rim on opposite side + gentle lower vignette inside `.fallbackContainer` (`pointer-events: none`), strictly behind/around edges without tinting skin.
   - Subtle fine-pointer reaction (`2–4 px` translate + `<= 2 deg` inverse tilt + soft moving radial specular highlight via CSS variables written from the single shared Hero loop; disabled on touch / Motion Off / reduced motion).
4. **Scroll Dissolve Colour Compatibility (Section 2.5):**
   - Update [`PortraitDissolve.tsx`](components/canvas/PortraitDissolve.tsx) and `shaders/portraitDissolve.{vert,frag}.glsl` to sample a full-colour diffuse texture (`uColorMap`) alongside `uAlphaMap` and `uWeightMap`.
   - At rest (`uProgress <= 0.03`), `PortraitDissolve` alpha/visibility stays `0` while `next/image` shows crisp photography. Between `uProgress = 0.03 -> 0.14`, DOM fades `1 -> 0` cleanly as `THREE.Points` cross-fades `0 -> 1` in **true skin/hair/jacket colours**, then transitions center face toward `#F4F2EE` and drifting edges/wave toward `#FF8A57` / `#FF5B1F`.

### 2.2 Mouse-Tracking Compass Needle (`Change 2`)
1. **Single GPU-Rotated Needle Element:**
   - Replace the static vertical `.northGuide` and static SVG North ember tick/dot with a single `aria-hidden="true"` radial needle overlay layer inside `.centralStageWrap`, rotated around `50% 50%` via `transform: rotate(calc(var(--needle-deg, 0) * 1deg))`.
   - Geometry stays strictly **outside the inner circle** (`31.25%` -> `48.33%` radius on desktop; matching mobile ring ratio), ending in the glowing `#FF5B1F` dot tip at the outer ring, plus a short faint opposite tail starting just outside the opposite side of the inner ring — **never crossing Sourasish's face**.
   - Keep **ember `#FF5B1F` only on the needle shaft/tip** (max 2 ember elements on needle; default `000° · REST APIS` to `#C2C7D4`, illuminating when locked near North; static SVG North tick becomes subtle grey matching E/W/S).
2. **Physics, Tracking & Readout (`Hero.tsx` — zero per-frame React state):**
   - Single passive `window` `pointermove` listener (`pointerType !== 'touch'`) + passive `pointerdown`/`touchstart` for touch points, plus cached dial `getBoundingClientRect()` updated only on `scroll`, `resize`, and `ResizeObserver` (**no per-frame layout reads**).
   - Single animation callback plugged into GSAP's existing shared ticker (`gsap.ticker.add`) — zero extra `requestAnimationFrame` loops — auto-paused when offscreen (`IntersectionObserver`), tab hidden (`visibilitychange`), or `reducedMotion || !motionEnabled` (needle fixed at `000°`).
   - Shortest-path angular wrap `((target - current + 540) % 360) - 180` + critically-damped spring / `1 - exp(-dt * k)` smoothing.
   - Idle & touch behavior: `000°` at load; drifts gently back to `000°` after `4 s` pointer inactivity or `pointerleave` with subtle sweep; slow `40 s` continuous sweep on untouched coarse-pointer devices.
   - Compact `aria-hidden="true"` mono bearing readout (`072°`) updated via ref DOM text throttle (`<= 15 Hz`) + momentary `#FFFFFF` lock-on glow when passing within `8°` of `000° / 060° / 120° / 180° / 240° / 300°`. (Sector audio ticks remain gated safely behind sound toggle.)

---

## 3. Checkpoints
- **STOP 1 (Now):** Approve plan & confirm whether to use the recovered `1024x1024` full-colour studio master (`portrait-main.jpg`) or supply a `>= 2000 px` original camera portrait.
- **STOP 2:** Present processed colour AVIF/WebP portrait before/after + **400% zoomed cutout edge on pure black**.
- **STOP 3:** Live needle + colour dissolve preview deployment + all Playwright/CDP/Lighthouse verification checks.
