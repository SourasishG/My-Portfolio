# EARTH_PLAN.md — Phase 1 Audit & Architecture Plan

> Replacement of the circled chrome-ribbon 3D figure (`ChromeArches` inside `#aspirations-s5-stage`) with a real-time rotating low-poly Earth matching the reference poster on branch `feat/lowpoly-earth` (after tag `v-before-earth`).

---

## 1. Phase 1 Audit Findings

### 1.1 Exact Target Slot & Current 3D Figure (Important Clarification)
- **Target Screenshot Identification (`Section 0` & `TARGET` image):**
  - The circled glossy chrome figure in your **TARGET** screenshot is **`ChromeArches` (`S5`)** ([`components/canvas/ChromeArches.tsx`](components/canvas/ChromeArches.tsx)), mounted inside **`#aspirations-s5-stage`** within Section 07 **`Aspirations`** ([`components/sections/Aspirations.tsx`](components/sections/Aspirations.tsx) and [`Aspirations.module.scss`](components/sections/Aspirations.module.scss)), sitting beside `[01] END-TO-END OWNERSHIP`, `[02] FIRST-PRINCIPLES PROBLEM SOLVING`, and `[03] HUMAN + AI WORKFLOWS` under the heading *"Becoming a full-stack engineer who owns the whole system."*
  - Measured card dimensions at `1440 x 900`:
    - Outer bracket frame (`.stageFrame`): **`644 x 491 px`** (with cyan & chrome L-brackets on all 4 corners).
    - Inner 3D aperture (`#aspirations-s5-stage` / `.stageAperture`): **`610 x 457 px`** (`4:3` aspect ratio).
  - *Note:* Section 02 [`About.tsx`](components/sections/About.tsx) holds your cafe portrait + `#about-s2-aperture` (`502 x 290 px` right-column slot running `ContourSphere` `S2`, also reused on `404`), and stays completely untouched.
- **Lazy Loading & Current Pipeline:**
  - Loaded via `next/dynamic(..., { ssr: false })` in [`SceneRoot.tsx`](components/canvas/SceneRoot.tsx), pre-mounted when `activeSection` reaches `"aspirations"`, `"beyond"`, or `"contact"`.
  - Renders `<ChromeArchesFallback />` inside `.stageFallback` until WebGL signals readiness (`chromeArchesReady` -> transitioning cleanly to the new `earthReady` state once approved, and deleting `ChromeArches` / `ChromeArchesFallback` only at final approval per Section 6).

### 1.2 Single Persistent WebGL Context Verification
- Root layout renders **one persistent `<Canvas>`** via `<CanvasPortal />` -> `<DynamicSceneRoot />` (`app/layout.tsx`, `ssr: false`, `dpr={[1, 1.5]}`).
- Total `<canvas>` count in DOM when scrolled to `#aspirations`: **`2`** (`#solar-starfield` Canvas 2D backdrop + `1` persistent R3F WebGL `<Canvas>`). Zero second WebGL context will be created.
- **Straight-On Narrow-FOV Framing Inside the Shared `<Canvas>`:**
  - `<Canvas>` uses `fov: 42` at `z = 5.05` desktop (`6.75` mobile). Because `#aspirations-s5-stage` occupies `457 / 900 px` (`~51%`) of viewport height, scaling the globe to `~74%` of stage height means the Earth sphere subtends only `~16°–20°` vertically (matching the reference's flat isometric narrow-FOV compression without adding a second `<Canvas>` or scissor pass).
  - Counter-yawing the Earth container by `-atan2(worldX, camZ)` compensates the left-column offset so the globe faces straight toward the viewer (`0°` perspective skew) centered cleanly inside `#aspirations-s5-stage`.

### 1.3 Scroll, Pointer, Motion, GPU Tier & Cursor Ownership
- **Scroll & Section Detection:** [`SmoothScrollProvider.tsx`](components/layout/SmoothScrollProvider.tsx) owns the single `Lenis` + `gsap.ticker` loop and computes `activeSection` via a `42%` viewport probe. Native scroll is used on coarse-pointer touch & `prefers-reduced-motion`.
- **Pointer & Viewfinder Reticle:** `SmoothScrollProvider` passively writes normalized pointer coords (`-1..1`) to `useSceneStore.pointer` (no React `setState`). [`CustomCursor.tsx`](components/layout/CustomCursor.tsx) renders the persistent blue targeting reticle independently above everything and continues working over `#aspirations-s5-stage` unchanged.
- **Motion & Fallback:** `useSceneStore.motionEnabled`, `useReducedMotion()`, and [`hooks/useGpuTier.ts`](hooks/useGpuTier.ts) (`detect-gpu` local hardware classification, `"high" | "mid" | "low"`) control `useStaticFallback`.

### 1.4 Current Baselines (`main` @ `54b0e24`)
- **Stage FPS (`#aspirations-s5-stage`, SwiftShader 2s run):** **`7.3` avg FPS** (`15` frames, `430.4 ms` max frame delta — bottlenecked by `ChromeArches`'s procedural PMREM + `MeshPhysicalMaterial` clearcoat reflection pass).
- **Desktop Lighthouse:** Perf **`100`** · A11y **`100`** · BP **`100`** · SEO **`100`** (`FCP 334 ms`, `LCP 380 ms`, `TBT 0 ms`, `CLS 0`).
- **Mobile Lighthouse (single audit run; 3x median will be captured post-build):** Perf **`89`** · A11y **`100`** · BP **`100`** · SEO **`100`** (`FCP 1069 ms`, `LCP 1519 ms`, `TBT 446 ms`, `CLS 0`).
- **Baseline Screenshots:** [1440px Target (`audit-aspirations-live.png`)](audit-aspirations-live.png) · [390px Target (`earth-before-aspirations-390.png`)](earth-before-aspirations-390.png).

### 1.5 Dependencies
- **Zero new npm dependencies required.** All building blocks (`three@0.182.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `leva@0.10.1`, `sharp`) are already installed.
- **Public-Domain Land Source:** Natural Earth `1:50m` Physical Land Polygons (`ne_50m_land.geojson`, Public Domain, verified `HTTP 200`), attributed in `CREDITS.md` and `content/`.

---

## 2. Engineering Architecture (`LowPolyEarth`)

### 2.1 Build-Time Asset Generator ([`/scripts/build-earth.mjs`](/scripts/build-earth.mjs))
- Notice Three.js `IcosahedronGeometry(r, detail)` produces `20 * (detail + 1)^2` triangles (`detail=11` -> `2,880`, `detail=15` -> `5,120`, `detail=22` -> `10,580`, `detail=24` -> `12,500`, `detail=31` -> `20,480`).
- Build script downloads/reads public-domain Natural Earth `ne_50m_land.geojson` once at build time (`assets/geo/ne_50m_land.geojson`, kept outside `/public`), evaluates point-in-polygon + coastal distance + biome rules table (latitude + regional overrides for Sahara/Arabia/Gobi/Australia deserts, Rockies/Andes/Himalaya mountains, Greenland/Arctic/Antarctic chunky ice caps, temperate/tropical forest & grasslands, ocean coastal shelves vs deep abyssal blue) for all 3 LOD levels (`high`, `mid`, `mobile`), and emits compact deterministic JSON/binary data imported directly or fetched cleanly only when the Earth component mounts:
  - Per-face biome ID (`Uint8Array` base64), coast-distance byte, per-face jitter seed, plus seeded **forest cone placement** (`~1,200` desktop / `~420` mobile matrices + green tint colors on forest faces) and **cloud cluster placement** (`~30` fluffy low-poly clusters at `r = 1.045..1.072`).
  - Also exports a static **biome reference map PNG** for visual verification at STOP 2.
- **3D Coastline Extrusion (Watertight Single Mesh):**
  - Ocean faces remain at `r = 1.0`. Land faces extrude radially (`1.018` land, `1.026` Greenland/polar ice caps). Any shared edge between land and ocean emits compact brown coastal cliff wall triangles so continents look cleanly elevated from oblique angles inside one non-indexed flat-shaded vertex-colored `BufferGeometry` (`1` draw call).

### 2.2 Scene Rendering inside Single `<Canvas>` + `/lab/earth`
1. **Globe Mesh (`1` draw call):** `MeshLambertMaterial` (or `MeshStandardMaterial({ roughness: 0.92, metalness: 0.0 })`) with `vertexColors: true`, `flatShading: true`. Saturated palette (`#0A3F8F` -> `#1FA3E0`, `#52B33A`, `#2E8B2E`, `#D9B56B`, `#8B6B3E`, `#F4F8FB`) with `±5%` faceted lightness variation.
2. **Forests (`1` draw call):** `THREE.InstancedMesh` of low-poly 6-sided double-cone trees oriented along surface normals, `flatShading: true`, `#2FB52F` / `#1F7A25` per-instance tones.
3. **Clouds (`1` draw call):** `THREE.InstancedMesh` of clustered low-poly rounded blocks floating cleanly at `1.045–1.072`, drifting gently faster than planetary rotation so clusters overlap silhouettes naturally (`#FFFFFF` lit / `#BFD4EA` shadow side).
4. **Lighting & Rim (`0` sun streaks):**
   - One crisp warm directional key light from the **right** (`#FFF1D6`, slight +Y/+Z offset for clear day/night terminator across Atlantic/Europe/Africa).
   - Low cool navy ambient fill (`#1B2A5A`, ~`0.16`) + faint dark-navy night hemisphere feel so flat facets read cleanly even on the night limb.
   - Subtle additive **back-face Fresnel rim glow shader** (`pow(clamp(...), ...)`, warm yellow-white on the right lit limb only; no rays or streaks).
5. **Card Space Backdrop & Stars:**
   - Inside `#aspirations-s5-stage`, deep dark space card (`#030407`) + `THREE.Points` starfield (~`400` desktop / `200` mobile tiny crisp round white/subtle warm stars `1–2.5 px` constrained strictly within the aperture stage bounds behind the globe, gentle per-star twinkle, zero drift).
6. **Motion & Orienting:**
   - Atlantic / Europe / Africa / Greenland visible near center/top, axial tilt `~18°`, slow constant west-to-east (`+Y`) rotation (`~45s` full turn using clamped `delta`), gentle fine-pointer tilt (`<= 6°`), smooth `0.92 -> 1.0` scale/opacity entrance on view entry, paused off-screen (`IntersectionObserver`) and on hidden tabs.
   - **Static Fallback (Motion Off / Reduced Motion / No WebGL):** Pre-rendered static WebP/AVIF exported directly from the live `/lab/earth` WebGL render, wrapped with `next/image` (`role="img"`, `aria-label="Rotating low-poly Earth"`).

---

## 3. Checkpoints
- **STOP 1 (Now):** Approve plan, confirm target replacement slot (`#aspirations-s5-stage` Chrome Arches card), caption preference (`none` vs `EARTH // LIVE`), and drag-to-spin preference.
- **STOP 2:** Dev-only [`/lab/earth`](/lab/earth) (`leva` sliders, `noindex`, excluded from sitemap/prod) + biome map visual + **side-by-side comparison** (your reference poster vs live WebGL render).
- **STOP 3:** Integrated preview deployment on `feat/lowpoly-earth` with 8-frame rotation, responsive breakpoints (`360–1920`), all edge cases, and before/after FPS & Lighthouse.
- **Final Release (Post-Approval):** Merge to `main`, remove unused `ChromeArches` / `ChromeArchesFallback` code & list deleted items.
