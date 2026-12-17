# Excavate — Ethos, Design Principles & Architecture North Star

## Purpose & Core Identity

**Excavate** is a calm, tactile earthmoving and geomechanics sandbox built on **one genuinely deep real-world simulation engine underneath**, presented through **two live-toggleable play modes** (**Simple Mode** and **Advanced Mode**).

- **No ads, no accounts, no tracking, no scores, no punishing fail states, and nothing tips over.**
- **Plays directly in a web browser or Home Screen PWA**, designed from the ground up to run smoothly on an **older iPad (3 GB RAM, Safari WebGL2)** as well as desktop Mac/PC without App Store installs or jailbreaking.
- **Grounded in real-world construction & soil science:** What you see on screen—how a heap settles, how a trench wall stands or slumps, how clay clings, how water pools or seeps, how buried rocks pop free, and how shadows reveal depth—must come directly from physical state underneath.

---

## The Ten Core Principles

Every new feature, bug fix, refactor, and agent decision must uphold these ten principles:

### Principle 1 — One Deep Real-World Physics Engine Underneath
Both Simple Mode and Advanced Mode run on the exact same mass-conserving geomechanics, hydrology, and stratified-earth simulation. Nothing is faked purely in shaders without matching physical state underneath.
- **Scientific Mohr-Coulomb & Vanapalli Soil Mechanics:** Shear strength follows $\tau_f = c_{\text{eff}}(m, e) + \sigma'\tan\phi_{\text{eff}}(m, e)$ with strictly clamped saturation $S = \operatorname{clamp}(m / m_{\max}, 0, 1)$, angle-space interpolation (never $\tan\theta$ nonlinearity or unclamped negative slopes), and stable isotropic flux.
- **Separate Repose vs. Cohesive Cut Stability:** Freshly dumped soil lands loose (`compaction = 0`) and settles smoothly to its true **Angle of Repose** ($\alpha_{\text{repose}}$), never locking into needle spires or pancaking flat. Undisturbed or compacted cohesive cuts hold steep faces up to the **Rankine/Culmann Critical Cut Height** $H_c = \frac{4c_{\text{eff}}}{\gamma_{\text{eff}}}\tan(45^\circ + \phi_{\text{eff}}/2)$ and fail along a shear wedge into realistic toe slumps when over-steepened or saturated.
- **Multiscale Hybrid Representation (Holz 2009 / Servin-Algoryx 2021 / Benes-Peytavie):** Stratified multi-interval columns (up to 6 vertical soil strata plus sparse secondary span intervals for culverts, bridges, and overhangs) coupled in active dig/pour zones to lightweight cohesive clods and rigid embedded rocks.
- **Randomized Stratigraphy, Regional Sub-Variants & Embedded Rocks:** Ground is never one uniform slab. Terrain features randomized 3D soil horizons and distinct regional sub-variants—such as stiff, blocky **North Carolina Piedmont Red Clay** (kaolinite/hematite iron oxide) vs. gummy, poorly drained **Grey/Gley Clay** (reduced iron/smectite), Topsoil/Loam, Fine & Coarse Alluvial Sand, Gravel, Saprolite, Silt/Mud, Snow, Grey/Red Bedrock, real Fresh-to-Cured Structural Concrete, and Asphalt—with cobbles and boulders deterministically embedded inside strata so they physically emerge when uncovered.

### Principle 2 — Two Seamless Modes, Toggleable At Any Time
Excavate serves both young pre-literate children and older builders/grown-ups through one shared engine and one live switch inside the **Grown-up Corner** (two-finger 2-second hold or `P`, plus desktop hotkey `M`) with **zero reload** so toddlers never trigger it accidentally:
- **Simple (Toddler) Mode:**
  - **100% wordless child-facing UI** (`OrderLog` hidden; radial action rings, pour pickers, radio speech bubbles, and controls use pure icons/visuals with zero English words).
  - Calm one-tap / drag controls and simple Quick-Build cards.
  - Forgiving traction and breakout resistance: machines visibly feel weight, clods, and rocks without ever stalling or becoming frustratingly trapped.
- **Advanced Mode:**
  - Cozy, failure-free all-ages earthmoving and civil-engineering simulator.
  - Exposes readable engineering HUD (`OrderLog`, labeled radial rings, `TaskWizard`, Soil Strata Inspector probe showing real layers/clay type/moisture/compaction/safe cut $H_c$, blueprints, specs, and optional projects).
  - Full geotechnical pushback: sticky grey-clay bucket cling, stiff dry red-clay breakout resistance, wet-clay bogging (recoverable via winch, gravel stabilization, or tracked machines), trench slumping, multi-layer road specs, and manual driving with live attachments.

### Principle 3 — Play Never Interrupts Unless Invited (Timer OFF by Default)
- **No default sunset cutoff:** The session timer defaults to **OFF** in both Simple Mode and Advanced Mode. Play continues uninterrupted (moving through a gentle natural day/night cycle rather than forcing a 10-minute shutdown).
- **Optional grown-up timer:** Whenever a parent explicitly chooses a play duration (`Off [default] / 5 / 10 / 15 / 30 min`) inside the Grown-up Corner, the gentle golden-hour sunset, dusk, and sleepy moon ending activates cleanly for that session.

### Principle 4 — Always-Unique Procedural Worlds, Safely Persisted
- **Never loads the same twice:** Every newly created world—first boot with no existing save, and every "Fresh World" reset in both the compact Sandbox and the large World—generates a brand-new random seed driving procedural biomes, randomized stratigraphic horizons, red/grey clay pockets, alluvial lenses, embedded rock distributions, watersheds/rivers, flora, and layouts.
- **Optional seed inspection/entry:** Grown-ups and Advanced Mode builders can view or enter a specific seed when desired, while default new worlds are always freshly randomized.
- **Automatic on-device persistence:** Active worlds (terrain strata edits, water, structures, fleet positions, and props) persist automatically in **IndexedDB** via compact sparse chunk deltas until the player explicitly triggers a "Fresh World" reset.

### Principle 5 — Directional Light & Shadows as a First-Class Depth Cue
Watching a real excavator makes it unmistakable: directional sunlight and crisp shadows are vital to judging bucket elevation above the ground or truck bed, trench depth, pile steepness, clod chunkiness, and terrain slope. Lighting and shadows are a core architectural pillar, never an optional garnish:
- **View-fitted, texel-snapped directional sun shadows:** Tight shadow frustums snapped to shadow-map texel increments so shadows never shimmer or crawl while panning (single crisp high-value frustum on older iPads; 2-cascade CSM on modern tablets/desktops).
- **True terrain self-shadowing & trench cavity AO:** Dug pits, steep clay cuts, dumped mounds, and clods both cast and receive shadows, paired with subtle cavity/trench/under-track ambient occlusion so excavations read clearly at a glance.
- **Grounded machine & load shadows:** Booms, sticks, buckets, falling clods, and props cast crisp shadows directly onto soil and truck beds to convey height and alignment visually.
- **Natural sun arc & trench worklights:** Gentle time-of-day sun movement (plus an optional sun-angle slider in Advanced/Parent settings) alongside boom/cab worklights that illuminate trenches and faces during golden hour, dusk, and night.

### Principle 6 — Total Cross-Mechanic Interoperability
No siloed mechanics, dead modules, or decorative-only tools:
- **Every material survives every machine:** Digging, pushing, hauling, dumping, and particle effects track the full material table without coercing newer materials back into Sand.
- **One unified fleet & safety contract:** Every machine—including the Excavator—shares unified chassis/drivetrain/traffic/safety rules (`RightOfWay`, curing-concrete `freshGate`, `stuckTick`, and `Winch` handling) plus dynamic collision buffers covering the full fleet.
- **Fully coupled world systems:** Structural `concrete` cures from pourable mix into rigid rock-breaker-demolishable concrete; winter precipitation deposits real `snow` that Snowplow blades clear and Snowplow salt chemically melts on `ice`; Quick-Build trees, roads, and quarries use unified `Flora`, `Asphalt`, and `RockBreaker` systems; Hand tools and the Crane load trucks anywhere on the map; Backhoe front buckets, RockBreaker blades/depot restocking, and the interactive `hose.js` standpipe all perform real work; animals and crew respond to weather, seasons, dusk shelter/sleep, and machines gently yield to them.

### Principle 7 — Zero-Install Older-iPad Web PWA & Constant-Memory `100×` Streaming
- **Accessible everywhere:** Deploys as a plain static web/PWA bundle (no App Store/jailbreak, no `SharedArrayBuffer` / COOP-COEP header requirement) using zero-copy transferable `ArrayBuffer` messages and universal baseline `wasm32` (with optional WASM SIMD128 detection).
- **Rust/WASM Core + Vite/TypeScript/Three.js Renderer:** Core geomechanics, hydrology, procedural worldgen, macro world state, hierarchical pathfinding (`HPA*`), and border-stitched meshing run in a dedicated **Rust/WASM Web Worker**, while a unified **Three.js WebGL2 Chunk-LOD Renderer** (`LOD 0..4`) renders one seamless world with a single ground shader, a precomputed tileable water normal LUT, and atomic LOD swaps (zero section seams, zero sky-holes, zero double-blended water flashes).
- **Constant `O(visible + active)` Memory:** RAM + VRAM stay bounded (`~100–140 MB` on Tier 0 older 3 GB iPads) regardless of whether the map is `1×` or `100×` (`~2 km × 2 km`) via **sparse active-chunk islands**, a **lightweight macro world simulator** (keeping distant rivers, haul trucks, curing concrete, and plants continuously alive off-screen without flash floods), device-tiered budgets, lazy audio decoding, and IndexedDB LRU eviction.

### Principle 8 — Crash-Immune, Calm & Photosensitive-Safe Craft
- **Never white-screen silently:** Mandatory `webglcontextlost` / `webglcontextrestored` handling, error-isolated frame loop with circuit breaker, debounced storage writes, and safe resource disposal.
- **Calm sensory envelope:** Soft spring-damped collisions, gentle Web Audio + bundled sound effects, and strict photosensitive safety capping light/beacon modulation under 3 Hz.

### Principle 9 — Built for Six Long-Term Feature Pillars
Every core data structure in Rust and TypeScript must natively accommodate all six long-term expansion pillars without architectural rewrites:
1. **Civil engineering & structures:** Foundations, bridges, culverts, retaining walls, real curing concrete, multi-layer roads, drainage.
2. **Rich subsurface geology:** Multi-horizon stratigraphy, regional clay sub-variants, deterministic buried rocks/boulders, water table/seepage, quarries.
3. **Expanded fleet, modular attachments & logistics:** Swappable buckets, trenchers, breakers, grapples, augers, working batching/crusher/asphalt plants, and haul networks.
4. **Underground utilities, culverts & true overhangs/tunnels:** Multi-interval solid columns + 1D hydraulic pipe/conduit graph so roads compact right over flowing culverts.
5. **Deep living world & seasons:** Accumulating snowpack, salting chemistry, freeze-thaw/mud cycles, weather/season/night-aware wildlife and crew.
6. **Optional Advanced Mode progression:** Selectable blueprints, engineering tolerances, and multi-stage projects alongside open sandbox play.

### Principle 10 — Truthful Documentation & Automated Verification
- Documentation, parent-panel notes, and comments must always match actual codebase behavior—never overstating unshipped features or stale constraints.
- Every simulation, streaming, and gameplay change must be verified against automated geotechnical invariants (angle-of-repose bands, mass conservation, $H_c$ slumping, procedural seed uniqueness), performance/memory budgets, and cross-mechanic regression tests.

---

## Simple Mode vs. Advanced Mode Contract

| Dimension | Simple (Toddler) Mode | Advanced Mode |
|---|---|---|
| **Child-Facing Text** | **Zero words** (`OrderLog` & `TaskWizard` hidden; `JobRing`, `PourPick`, `Radio` icon-only) | Full `OrderLog`, labeled radial rings, `TaskWizard`, Soil Strata Inspector probe, blueprint specs |
| **Session Timer** | **OFF by default** (optional gentle sunset timer in Grown-up Corner) | **OFF by default** (endless day/night cycle; optional sunset timer in Grown-up Corner) |
| **Soil, Strata & Rocks** | Same real stratified engine, NC red/grey clay, piling & popping rocks; forgiving traction & breakout so nothing stalls or traps | Full sticky-clay cling, dry-clay breakout force, wet-clay bogging (winch/gravel/tracks recovery), trench slumping |
| **World Generation & Saves** | Brand-new random procedural seed on every new world; auto-saved in IndexedDB | Brand-new random procedural seed on every new world (seed viewable/settable); auto-saved in IndexedDB |
| **Lighting & Shadows** | Crisp texel-snapped sun shadows, pit/mound self-shadowing, natural sun arc, worklights | Same shadow pipeline + optional sun-angle/lighting control in Advanced/Parent panel |
| **Controls & Tools** | One-tap/drag Shovel, Hand, Bucket, Water Can, machine orders, simple Quick-Build cards | Adds multi-layer Road Tool, Culverts/Utilities, Attachment Swapper, Soil Probe, Manual Drive (keyboard + touch) |
| **How to Toggle** | Grown-up Corner (2-finger 2s hold or `P`) or desktop hotkey `M` — switches live with zero reload | Same toggle returns cleanly to Simple Mode at any time |

---

## Pre-Merge Ethos & Interoperability Checklist

Before merging any new feature or refactor, verify:
- [ ] **Dual-mode clean:** Respects `Simple Mode` (zero play-screen words, forgiving feel, calm UX) and unlocks appropriate depth in `Advanced Mode` with zero reload on toggle.
- [ ] **Geomechanically grounded:** Respects Mohr-Coulomb repose/cohesion limits, full material preservation (`0..N-1`), and real physical strata (no shader-only fakes).
- [ ] **Timer & seed compliant:** Never re-enables a mandatory session timer by default; works cleanly on any fresh procedural random seed.
- [ ] **Shadow-aware:** New terrain features, machines, attachments, structures, and props cast and receive crisp directional shadows without breaking texel-snapping or Tier 0 iPad budgets.
- [ ] **Cross-mechanic connected:** Integrates cleanly with water/hydrology, weather/seasons, fleet traffic/safety (`RightOfWay`, `freshGate`, `Winch`), and living crew/wildlife.
- [ ] **Older-iPad safe:** Keeps RAM+VRAM `O(visible + active)`, avoids main-thread allocations/stalls, preserves WebGL context recovery, and runs without `SharedArrayBuffer`.
