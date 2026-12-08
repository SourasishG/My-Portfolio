# STARFIELD_PLAN.md — Site-Wide Solar Starfield & Toolkit Next.js Audit and Implementation Plan

> **Status:** Phase 1 Audit Complete — Waiting for **STOP 1** explicit written approval before modifying any application files.  
> **Git State:** `main` (`15b92a0`) tagged cleanly as `v-before-starfield`; active work branch `feat/starfield-nextjs` created from `main`.

---

## 1. Current Codebase Audit

### 1.1 Existing Moving-Stars / Constellation Background (Section 04 Toolkit Only)
- **Component & Shaders:** [`components/canvas/ToolkitConstellation.tsx`](file:///d:/My%20Portfolio/components/canvas/ToolkitConstellation.tsx), [`shaders/toolkitConstellation.vert.glsl`](file:///d:/My%20Portfolio/shaders/toolkitConstellation.vert.glsl), and [`shaders/toolkitConstellation.frag.glsl`](file:///d:/My%20Portfolio/shaders/toolkitConstellation.frag.glsl) (imported via `TOOLKIT_CONSTELLATION_SHADERS` in [`lib/shaders.ts`](file:///d:/My%20Portfolio/lib/shaders.ts)).
- **Technique:** React Three Fiber `<points>` (`THREE.BufferGeometry` + custom `ShaderMaterial`) paired with `<lineSegments>` (`LineBasicMaterial`) connecting up to 2 nearest neighbors within `1.25` world units across the first `min(84, count)` nodes.
- **Particle Count (`nodeCount`):** `420` stars on desktop mid/high GPU tiers, `160` on low tier (`180` in the `isMobile` branch, though unreachable on mobile because `CanvasPortal` gates `<SceneRoot>` at `innerWidth >= 1024`).
- **Animation:** Driven inside R3F `useFrame` advancing `uTime` (gentle `sin`/`cos` wobble on x/y/z), lerping pointer offset (`uPointer` + group tilt `±0.045 / ±0.03`), and smoothly blending `toolkitAccentMix` (`$cyan` `#4DA8FF` ↔ `$violet` `#B388F5`) and `toolkitPulse` from `useSceneStore.getState()`.
- **Why It Only Appears in Section 04:** In [`components/canvas/SceneRoot.tsx`](file:///d:/My%20Portfolio/components/canvas/SceneRoot.tsx#L209-L211), `showToolkitConstellation = isHomeRoute && activeSection === "toolkit"`, causing `ToolkitConstellation` to set `group.visible = false` everywhere outside `#toolkit`.
- **DOM Static Fallback:** [`components/sections/Toolkit.tsx`](file:///d:/My%20Portfolio/components/sections/Toolkit.tsx#L165-L167) renders `.constellationFallbackBg` (a static 48px/72px CSS `radial-gradient` dot pattern inside [`Toolkit.module.scss`](file:///d:/My%20Portfolio/components/sections/Toolkit.module.scss#L13-L24)) whenever `useStaticFallback` is true. *(Audit finding: because `SceneRoot` never mounts below `1024px`, `setUseStaticFallback` never runs on mobile viewports.)*

### 1.2 Root Layout, Persistent Scene, Loader & Cursor
- **Root Architecture ([`app/layout.tsx`](file:///d:/My%20Portfolio/app/layout.tsx)):** Mounts `<SmoothScrollProvider>`, `<PersistentFrame />`, `<CanvasPortal />`, `<Preloader />`, `<Navigation />`, `{children}`, `<Footer />`, and `<CustomCursor />`.
- **WebGL Portal ([`components/canvas/CanvasPortal.tsx`](file:///d:/My%20Portfolio/components/canvas/CanvasPortal.tsx)):** Defers mounting `<SceneRoot />` (`next/dynamic`, `ssr: false`) via `load` + `requestIdleCallback` (`timeout: 2500ms`) **strictly on desktop (`window.innerWidth >= 1024`) outside `/lab`**. Mobile viewports return `null` so Three.js is not loaded or compiled on phones/small tablets.
- **Persistent WebGL `<Canvas>` ([`components/canvas/SceneRoot.tsx`](file:///d:/My%20Portfolio/components/canvas/SceneRoot.tsx)):** Renders one `<Canvas>` (`dpr={[1, 2]}` desktop, `frameloop={tabHidden ? "never" : "always"}`) enforcing **at most 2 simultaneous WebGL effects per viewport** (1 active section shader + `GrainOverlay` S8), wrapped in an outer container `div` at `z-index: 0` with `backgroundColor: "#000000"` (`hero`) / `"#07080B"` (rest of site) plus `.heroCosmicBackdrop` (moon horizon `Image` visible on `/` for `scrollY <= 1.15 * vh`).
- **Preloader & Custom Cursor:** [`Preloader.tsx`](file:///d:/My%20Portfolio/components/layout/Preloader.tsx) ("SIGNAL // SYS.INIT v2.4") uses pure DOM + SVG (`z-index: 80`) and updates `useSceneStore.preloaderDone` upon completion/bypass; [`CustomCursor.tsx`](file:///d:/My%20Portfolio/components/layout/CustomCursor.tsx) uses DOM elements + vanilla `requestAnimationFrame` (`z-index: 90`). Neither opens a second WebGL context. Neither file will be modified.
- **Transient Telemetry Store ([`lib/store.ts`](file:///d:/My%20Portfolio/lib/store.ts)):** Zustand store (`useSceneStore`) already tracks `scrollY`, `scrollProgress`, `velocity`, `pointer`, `activeSection`, `motionEnabled`, `preloaderDone`, `webglFailed`, and `useStaticFallback` with zero React re-renders per frame.

### 1.3 Styling System, Scroll & Section Surface Transparency Audit
- **Styling:** **SCSS Modules** + [`styles/abstracts/_tokens.scss`](file:///d:/My%20Portfolio/styles/abstracts/_tokens.scss) & [`styles/globals.scss`](file:///d:/My%20Portfolio/styles/globals.scss) (Zero Tailwind CSS). Palette tokens: `$black` `#000000`, `$ink` `#07080B`, `$charcoal` `#101218`, `$white` `#F3F5F9` (`--white: #F4F2EE` in Hero/Preloader), `$muted` `#8A90A0`, `$cyan` `#4DA8FF`, `$violet` `#B388F5`, `$signal` / `--ember` `#FF5B1F`, `$paper` `#F4F4F2`. *(Note: `#FF8A57` `--ember-bright` only exists locally inside `/lab/type` SCSS; we will use `#FF8A57` and `#FF5B1F` directly in the starfield canvas renderer without touching UI palette tokens.)*
- **Scroll & Animation Ownership ([`ANIMATION_MAP.md`](file:///d:/My%20Portfolio/ANIMATION_MAP.md)):**
  - **Lenis** (`SmoothScrollProvider`) owns desktop smooth scroll, synced to `gsap.ticker` (`lagSmoothing(0)`). Disabled on touch-only `(pointer: coarse) and (hover: none)` and `prefers-reduced-motion: reduce`, falling back to passive `window` scroll listener that still updates `useSceneStore.scrollY` and `scrollProgress`.
  - **GSAP + ScrollTrigger + SplitText** (`lib/gsap.ts` + `useGSAP`): owns HUD SVG draws, entrance reveals, Hero split/morph, and Projects desktop pin.
  - **Framer Motion**: owns interactive chips, drawers, accordions, cards, buttons, and alerts.
- **Section Backgrounds Blocking a Site-Wide Starfield Today:**
  - Already transparent: `Hero`, `About`, `Projects`, `Toolkit`, `Journey`, `CaseStudyView` (`/projects/[slug]`).
  - Currently opaque / blocking canvas:
    1. `SceneRoot.tsx` outer wrapper (`backgroundColor: canvasBackdrop` `#000000`/`#07080B` at `z-index: 0`) — would hide any root layer placed behind `SceneRoot`.
    2. `Aspirations.module.scss` (`.aspirationsSection` paints solid `$ink` `#07080B` whenever `!s5ShaderVisible` — on mobile, WebGL off, or outside active section).
    3. `Contact.module.scss` (`.contactSection` paints solid `$ink` `#07080B` whenever `!s4ShaderVisible`).
    4. `Footer.module.scss` (`.footer` paints solid `$black` `#000000` at `z-index: 1`).
    5. `app/not-found.module.scss` (`.page` paints solid `$ink` `#07080B`).
    6. **Section 06 `Beyond.module.scss` (`#beyond`):** Intentionally renders `$paper` `#F4F4F2` (`#0A0A0A` ink) as SIGNAL's single light paper interruption. *(Recommendation: keep Section 06 opaque `$paper` so light-mode editorial typography keeps its designed `17.98:1` contrast, while stars show continuously across `Hero`, `About`, `Projects`, `Toolkit`, `Journey`, `Aspirations`, `Contact`, `Footer`, `/projects/[slug]`, and `404`.)*

### 1.4 Toolkit Rendering & Next.js Audit (Important Finding)
- **How Toolkit Renders ([`components/sections/Toolkit.tsx`](file:///d:/My%20Portfolio/components/sections/Toolkit.tsx), [`content/skills.ts`](file:///d:/My%20Portfolio/content/skills.ts), [`components/ui/SkillIcon.tsx`](file:///d:/My%20Portfolio/components/ui/SkillIcon.tsx)):**
  - Single source of truth in `content/skills.ts` (`CORE_SKILL_GROUPS` `[04.1–04.6]` + `CURRENTLY_EXPLORING_SKILLS`).
  - Every chip **already displays a `15px` inline SVG logo** via `<SkillIcon id={skill.id} size={15} className={styles.chipLogo} />` beside `{skill.name}`, scaling `1.18x` on hover.
  - Card counts (`"{group.skills.length} ITEMS"`) are already dynamically computed from `group.skills.length`.
  - Hover / focus / click trace panel reads `inspectedSkill.summary` and `inspectedSkill.connections[]`.
- **Current Next.js State Found in Audit:**
  1. **`Next.js` is already present in `CURRENTLY_EXPLORING_SKILLS`** (`content/skills.ts` lines 338–348), **not** in `[04.2] Frontend`.
  2. **`SkillIcon.tsx` (`case "nextjs"`, lines 223–229) currently uses a custom hand-drawn circle + `N` stroke SVG**, whereas the official Next.js icon mark (`simple-icons` `nextdotjs`) uses the signature round circle with the diagonal-extending `N` cutout.
  3. **Project Verification Against Actual Codebases (GitHub `package.json` & directory trees):**
     - **MedBuddy** (`SourasishG/MedBuddy-Medicine-Expiry-Refill-Tracker`): Verified `"next": "^16.4.6"`, `src/app/` App Router, `src/proxy.ts` scoped middleware, Serwist PWA (`https://medbuddy-s7ven.vercel.app/`). **Eligible & linked (`/projects/medbuddy`).**
     - **Support Ticket Dashboard** (`SourasishG/support-ticket-dashboard`): Verified `"next": "16.3.7"`, `app/` App Router, Redux Toolkit (`https://support-ticket-dashboard-lime.vercel.app/`). **Eligible & linked.**
     - **SIGNAL Portfolio** (this repo, `My-Portfolio`): Verified `"next": "^16.4.6"`, `app/` App Router (`content/skills.ts` already includes `"SIGNAL Portfolio"` as an unlinked connection entry on `html5`, `scss`, `gsap`, `lenis`, `nextjs`, etc.). **Eligible.**
     - **Office Aid**, **MUZO**, **Pokémon Atlas 3D**: Verified Vite + React in `package.json` (NOT Next.js — will not link).
     - **Face Recognition System**, **Gradient Descent Visualizer**: Verified Python (NOT Next.js — will not link).
  4. **Rule/Copy Nuance Requiring Confirmation at STOP 1:**
     - Prompt Section 3.1 specifies: **Category: Frontend (`[04.2]`)** near React, updating item count automatically, and asks: *"Do not mark it 'Currently exploring' unless that is true; check with the data. If unsure, ask me."*
     - Meanwhile `.agents/rules/signal-portfolio.md` Section 3 Rule 2 originally listed `Next.js` in "Currently exploring", and `content/copy.ts` (`TOOLKIT_COPY.exploringNote` & `ABOUT_COPY.paragraphs[2]`) mentions Next.js as part of building SIGNAL.
     - **Proposed resolution for STOP 1 approval:** Move `Next.js` from `CURRENTLY_EXPLORING_SKILLS` into `[04.2] Frontend` right after `React.js` (updating Frontend dynamically from `8 ITEMS` to `9 ITEMS`, factual usage summary reflecting App Router Server/Client Components, static dynamic routes, API routes & Vercel deployment across MedBuddy, Support Ticket Dashboard & SIGNAL Portfolio), and replace the hand-drawn `case "nextjs"` SVG with the exact official `simple-icons` `nextdotjs` white (`currentColor` / `#F4F2EE`) mark — **while leaving narrative prose in `content/copy.ts` untouched** (unless you explicitly want `"Next.js,"` removed from `TOOLKIT_COPY.exploringNote` too).

---

## 2. Baseline Performance & FPS Measurements (Verified on `main` @ `15b92a0`)

Measured against a clean production build (`npm run build && npm run start -p 3050`) in headless Chrome (`lighthouse@13.7.0` + CDP frame timing probe over 90 frames):

| Metric | Mobile Baseline | Desktop Baseline (`--preset=desktop`) |
|---|---|---|
| **Lighthouse Performance** | **90** | **99** |
| **Accessibility / Best Practices / SEO** | **100 / 100 / 100** | **100 / 100 / 100** |
| **FCP / LCP / TBT / CLS / Speed Index** | `1.2s` / `1.5s` / `380ms` / `0` / `3.4s` | `0.3s` / `0.4s` / `30ms` / `0` / `1.4s` |
| **Lighthouse Long Tasks (Load)** | `8` (max initial task `418ms`) | `2` (`111ms`, `80ms`) |
| **Steady-State Frame Rate (Hero / Toolkit)** | **144 FPS** (`6.94ms` avg, `7.0ms` p95, `0` `<canvas>`) | **144 FPS** (`6.94ms` avg, `7.1ms` p95, `1` `<canvas>`) |
| **Idle Runtime Long Tasks (90 frames)** | `0` long tasks | `[151, 52, 59, 125]` startup/WebGL idle init |

---

## 3. Proposed Technical Design (Change 1 & Change 2)

### 3.1 Chosen Technique for Solar Starfield: Single Root Canvas 2D Layer (`<SolarStarfield />`) Hooked Into `gsap.ticker`
Even though a persistent desktop R3F `<Canvas>` exists in `SceneRoot`, **Canvas 2D in a single root-mounted element (`#solar-starfield`)** is the cleanest architectural choice here because:
1. **Desktop + Mobile Parity With Zero Mobile Three.js Bloat:** `CanvasPortal` intentionally skips mounting Three.js/`<SceneRoot>` on viewports `< 1024px` (`Mobile Performance = 90`, `0` WebGL contexts). Putting stars inside R3F `<Canvas>` would either exclude mobile `< 1024px` or force Three.js onto mobile devices (regressing mobile Lighthouse & hurting long tasks) or require a second separate mobile starfield layer (violating the single-element rule).
2. **Respects Hard `<= 2` Active WebGL Shaders Budget & Zero New WebGL Contexts:** `SceneRoot` already pairs each active section shader with S8 `GrainOverlay` (`2/2` budget). A Canvas 2D layer adds `0` WebGL contexts and `0` shader compilations.
3. **True Static Frame on `Motion [OFF]`, `prefers-reduced-motion`, & WebGL-Disabled:** R3F `<Canvas>` unmounts (`shouldRenderCanvas = false`) when `motionEnabled === false`, `reducedMotion === true`, or WebGL fails. Canvas 2D stays mounted and paints **one crisp static frame of the exact same seeded stars** with `0` active ticker callbacks (`0%` idle CPU), plus CSS gradient fallback if `<canvas>` 2D context itself fails.
4. **Single Animation Loop (`gsap.ticker`):** Instead of spawning a second `requestAnimationFrame` loop, `<SolarStarfield />` attaches a single listener to `gsap.ticker` (shared with Lenis on desktop) and removes the listener whenever `tabHidden`, `!motionEnabled`, or `reducedMotion` is active.
5. **Visual Quality & Allocation-Free Rendering:**
   - Pre-renders 4–6 small offscreen radial-gradient glow sprites (cool-white `#F3F5F9`, soft ice-blue `#DCE8FF`, warm ember `#FF8A57` / `#FF5B1F`, plus crisp bright-sun diffraction cross core) at mount/DPR change -> **zero per-frame gradient allocations, zero `ctx.shadowBlur`, zero DOM/layout reads during frames.**
   - All star coordinates, depths, speeds, twinkle phases, and warm tints live in flat reusable `Float32Array`s (`x`, `y`, `layer`, `radius`, `phase`, `twinkleSpeed`, `tintType`, `isSun`).
   - Three depth layers (`far` 58%, `mid` 30%, `near` 12%): consistent slow cosmic drift + subtle sinusoidal float + independent asynchronous per-star twinkle (`~90%` cool/soft white, `~10%` warm ember tint at restrained alpha, `3–6` subtle "bright suns" with soft radial aura + faint diffraction cross).
   - Rare shooting star / solar flare streak (desktop/motion-ON only, max 1 every `10–15s`, subtle warm-to-white head fade, `alpha <= 0.45`, strictly skipped in reduced motion / Motion OFF).
   - Optional ultra-subtle fixed corner distant-sun warm radial tint (`<= 5%` alpha).
   - Gentle pointer parallax (`±4px / ±9px / ±16px` across far/mid/near layers on fine pointer only) + subtle scroll parallax / tiny velocity stretch read transiently from `useSceneStore.getState()`.
   - Text legibility safeguard: cap star brightness under main center typography bands via subtle background luminance restraint & keep card surfaces opaque enough (`rgba($charcoal, 0.88)`); avoid orange wash (`ember` stays restrained to ~10% of tiny points).

> **Toolkit Constellation Decision:** Remove `ToolkitConstellation` (`components/canvas/ToolkitConstellation.tsx`) from `SceneRoot.tsx` and remove `.constellationFallbackBg` from `Toolkit.tsx` / `Toolkit.module.scss` so **no duplicate background layer exists**. Optionally, inside `#solar-starfield`, when desktop `activeSection === "toolkit"` and `motionEnabled`, draw faint short constellation links among nearby near-layer points (`alpha <= 0.055`, max ~20 links, `0` links on mobile) so Section 04 keeps a subtle geometric echo cleanly in one single draw pass. *(Please confirm in STOP 1 if you want that subtle Toolkit line overlay kept or prefer pure stars everywhere.)*

### 3.2 Device Tiers, `dpr`, Lifecycle & Reduced-Motion Budget

| Tier / Mode | Star Count | Max `dpr` | Animation / Features |
|---|---|---|---|
| **Desktop High** (`tier === "high"`, `>= 1024px`) | **850** (`far` 500, `mid` 255, `near` 95, `5` suns) | `1.5` | `gsap.ticker`, parallax, scroll velocity micro-streak, shooting star (`10–15s`), optional subtle Toolkit links |
| **Desktop Mid / Tablet** (`tier === "mid"` or `768–1023px`) | **500** (`far` 295, `mid` 150, `near` 55, `4` suns) | `1.5` | `gsap.ticker`, parallax, subtle scroll shift, shooting star (`12–16s`) |
| **Mobile** (`< 768px` or `tier === "low"`) | **220** (`far` 120, `mid` 70, `near` 30 — slightly larger `1.1–2.6px`, `3` suns) | `1.5` | `gsap.ticker`, NO pointer parallax, NO constellation links, subtle scroll parallax only |
| **Motion `[OFF]` or `prefers-reduced-motion: reduce`** | Same seeded array | `1.5` | **Single static frame** painted cleanly, zero drift/twinkle/shooting stars/parallax, `gsap.ticker` listener removed (`0%` CPU) |
| **Tab Hidden (`visibilitychange`)** | Preserved | — | `gsap.ticker` callback paused immediately (`document.hidden`) |
| **2D Canvas Failure** | — | — | Lightweight CSS static subtle radial dot fallback |

- **SSR & Mount Choreography:** Renders an empty SSR-safe placeholder / `null` pre-hydration (root `html`/`body` `$ink` `#07080B` prevents flash), initializes canvas after `requestIdleCallback` (just like `CanvasPortal`) so LCP (`1.5s` mobile / `0.4s` desktop) is untouched, and fades opacity cleanly (`0 -> 1` over `600ms` CSS transition) once `useSceneStore.preloaderDone === true`. Zero React re-renders during scroll or pointer motion; debounced `ResizeObserver` / `resize` handles viewport resizes cleanly.

### 3.3 Z-Index Map Across Full Document

| `z-index` | Element | Role & Transparency |
|---|---|---|
| Base (`html`/`body`) | `$ink` (`#07080B`) | Pre-paint & no-JS obsidian ground |
| `0` | `.heroCosmicBackdrop` (inside `SceneRoot` on `/` top `1.15vh`) | Hero moon horizon image fading smoothly on scroll |
| `1` | **`<SolarStarfield />` (`#solar-starfield`)** | **Single fixed full-viewport Canvas 2D starfield** (`pointer-events: none`, skips `/lab`), fades in over `600ms` after preloader |
| `2` | `SceneRoot` `<Canvas>` (`alpha: true`, transparent wrapper) | Desktop persistent WebGL canvas (`<= 2` active shaders: S1/S2/S3/S5/S1 + S8) |
| `10` (`$z-content`) | `<main>`, Section bands (`01–08`, `#beyond` stays opaque `$paper` `#F4F4F2`), `/projects/[slug]`, `/404`, `<Footer>` | Page content & semi-opaque/opaque readable card surfaces |
| `40` (`$z-nav`) | `<PersistentFrame />`, `<Navigation />` | Fixed HUD frame corners & translucent top navbar |
| `60–61` (`$z-drawer`) | Mobile navigation drawer | Slide-out mobile menu |
| `80` (`$z-preloader`) | `<Preloader />` | Temporary `SIGNAL // SYS.INIT` curtain |
| `90` (`$z-cursor`) | `<CustomCursor />` | Precision crosshair cursor |
| `100` (`$z-skip`) | `.skip-link` | Keyboard skip-to-content accessibility link |

### 3.4 Planned File Changes
1. **`components/canvas/StarfieldPortal.tsx`** & **`components/canvas/SolarStarfield.tsx`** *(new — single Canvas 2D background + dynamic `ssr: false` idle portal mounted once in `app/layout.tsx`)*.
2. **`app/layout.tsx`** *(mount `<StarfieldPortal />` once cleanly alongside `<CanvasPortal />` without remounting on route changes)*.
3. **`components/canvas/SceneRoot.tsx`** *(change outer backdrop `backgroundColor` to `transparent` so Canvas `#solar-starfield` shows through, give `.heroCosmicBackdrop` `zIndex: 0` & `<Canvas>` layer `zIndex: 2`, and remove `DynamicToolkitConstellation` so no duplicate background remains)*.
4. **`components/sections/Toolkit.tsx` & `components/sections/Toolkit.module.scss`** *(remove `.constellationFallbackBg` duplicate background div/styles)*.
5. **`components/sections/Aspirations.module.scss` & `Contact.module.scss`** *(change base `.aspirationsSection` / `.contactSection` background to `transparent` so stars remain visible site-wide on all viewports)*.
6. **`components/layout/Footer.module.scss` & `app/not-found.module.scss`** *(make `<Footer>` translucent gradient + `z-index: $z-content` and `404` `.page` `transparent` so stars are visible through both)*.
7. **`content/skills.ts` & `components/ui/SkillIcon.tsx`** *(Move/add `Next.js` in `[04.2] Frontend` next to `React.js`, derive card count dynamically, keep verified links to `SIGNAL Portfolio`, `MedBuddy`, `Support Ticket Dashboard`; update `SkillIcon` `"nextjs"` case to the exact official `simple-icons` `nextdotjs` round white mark `#F4F2EE`/`$white`)*.
8. **`ANIMATION_MAP.md` & `LEARNING.md`** *(Update ownership map replacing `ToolkitConstellation` with `SolarStarfield`, and append clear plain-language explanations + 3 interview questions/answers each for the starfield and Toolkit data architecture)*.

> **Note on Browser Verification:** Checking `%LOCALAPPDATA%\Google\Chrome\User Data\DevToolsActivePort` returned `False` (Chrome remote debugging is not active in the current desktop browser session, which `browser` subagent needs). For STOPs 2 & 3 we will verify via headless Chrome + Lighthouse + captured screenshots unless you enable `chrome://inspect/#remote-debugging` in your open Chrome window for interactive Antigravity browser inspection.

---

## STOP 1 — Questions & Approval Needed Before Writing Code

Please confirm in writing:
1. **Approve overall `STARFIELD_PLAN.md`** (single root Canvas 2D `<SolarStarfield />` via `gsap.ticker` at `z-index: 1`, `dpr <= 1.5`, idle mount + 600ms fade after loader, transparent section/footer surfaces, removing `ToolkitConstellation`).
2. **Next.js in Toolkit (`[04.2] Frontend` vs `Currently exploring`):** Confirm moving `Next.js` cleanly into **`[04.2] Frontend`** right after `React.js` (`9 ITEMS`) and replacing its icon with the official white round `simple-icons` Next.js mark (`#F4F2EE`). Should `TOOLKIT_COPY.exploringNote` & `ABOUT_COPY.paragraphs[2]` (which mention Next.js under active exploration) remain unchanged to preserve existing copy, or should I trim `"Next.js,"` from that sentence too?
3. **Section 06 (`#beyond`, `$paper` `#F4F4F2`) & Toolkit Constellation Lines:**
   - Confirm keeping Section 06 `#beyond` opaque `$paper` (`#F4F4F2`) for `17.98:1` editorial contrast.
   - Confirm whether you want ultra-subtle (`<= 5.5%` alpha, ~20 links) desktop-only constellation lines while viewing `#toolkit` inside the single starfield canvas, or pure stars with zero lines anywhere.
