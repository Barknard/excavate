# Excavate — Unified Architecture, Geomechanics, Lighting & Feature Roadmap Plan

## Goal Description

This unified technical plan consolidates Excavate's core ethos (codified in [`PRINCIPLES.md`](./PRINCIPLES.md)), our full ~48.6k-line codebase audit, all 8 `/grill-me` design decisions, and our latest platform/world/lighting requirements into one coherent engineering roadmap:

1. **Scientifically Grounded Soil Piling, Stratigraphy & Subsurface Geology:** Eliminate the math bugs causing piles to turn into sharp spires or flat pancakes, and replace the lossy 2-layer heightfield with a real **stratified multi-interval column + active clod/rigid-rock model** featuring randomized geological horizons, regional soil sub-variants (such as stiff blocky **NC Piedmont Red Clay** vs. sticky, gummy, poorly drained **NC Grey/Gley Clay**), true Mohr-Coulomb / Rankine-Culmann repose and critical-cut slumping, and deterministically buried cobbles/boulders.
2. **Always-Unique Procedural Worlds & Timer OFF by Default:** Every newly created world (first boot with no save, and every "Fresh World" reset across both Sandbox and the `100×` World) generates a brand-new random seed so it never loads the same twice, while persisting active play automatically in **IndexedDB** between reloads. Remove the forced 10-minute session timer in both Simple and Advanced Mode—timer defaults to **OFF** unless explicitly set in the Grown-up Corner.
3. **Directional Light Source & Shadows as a First-Class Depth Pillar:** Upgrade lighting and shadows from a tiny `20 × 20 m` box with a static midday angle into a core readability system—view-fitted texel-snapped directional shadows, true terrain/pit/mound self-shadowing, trench/track cavity AO, grounded boom/bucket/clod shadows onto dirt and truck beds, natural sun arc, and focused boom/cab worklights.
4. **Performance Overhaul, Crash Immunity & `100×` Streaming on Older iPads:** Fix white-screen crashes, visible scrolling seams, water freezes/flash floods, and unresponsive vehicles immediately (Phase 0), then transition via a strangler-fig rollout to a **Rust/WASM simulation Web Worker + Vite / TypeScript / Three.js WebGL2 seamless Chunk-LOD renderer** (`O(visible + active)` memory, `~100–140 MB` on an older 3 GB iPad) scaling cleanly to `100×` maps (`~2 km × 2 km`) without App Store installs or jailbreaking.
5. **Dual-Mode Surface & Cross-Mechanic Unification:** Close all audited cross-mechanic gaps and silos across all 17+ machine types and 13 gameplay domains while delivering a live, zero-reload toggle between **Simple (Toddler) Mode** (100% wordless, forgiving traction, optional sunset timer) and **Advanced Mode** (engineering HUD, soil strata probe, sticky-clay cling/bogging, manual drive, blueprints/projects).

### Locked-In Design Decisions Summary

- **Audience & Dual Modes:** Toggleable live in Grown-up Corner (`2-finger 2s hold` or `P`, plus desktop hotkey `M`) — **Simple Mode** (pure wordless toddler sandbox with real physics underneath, forgiving traction) vs. **Advanced Mode** (all-ages cozy civil-engineering & earthmoving sim).
- **Target Devices:** Zero-install static web/PWA running smoothly on **older iPad (3 GB RAM, Safari WebGL2)** and desktop Mac/PC (no `SharedArrayBuffer` / COOP-COEP required; baseline `wasm32` + runtime SIMD128 detection).
- **Engineering Stack:** **Rust/WASM simulation core** (`crates/excavate-sim/`) + **Vite / TypeScript / Three.js WebGL2** renderer + Web Worker + IndexedDB sparse chunk persistence.
- **Session Timer:** **OFF by default** in both Simple Mode and Advanced Mode; optional gentle sunset timer (`Off [default] / 5 / 10 / 15 / 30 min`) configurable in Grown-up Corner.
- **World Generation & Persistence:** Always-unique random seed on every new world / "Fresh World" reset (optional seed view/entry in Grown-up Corner / Advanced Mode); both Sandbox and `100×` World persist via IndexedDB between reloads.
- **Lighting & Shadows:** Core depth-perception pillar (texel-snapped frustums, terrain self-shadowing, cavity AO, grounded machine/bucket/clod shadows, sun arc, boom worklights).
- **Off-Screen World Simulation:** **Sparse active-chunk islands** (capped by device tier) + **lightweight macro world graph** (continuous distant rivers, haul trucks, concrete curing, and plants with zero flash floods).
- **Six Future Pillars Designed For From Day 1:** (1) Civil engineering & structures, (2) Rich subsurface geology, (3) Expanded fleet, modular attachments & supply plants, (4) Underground utilities, culverts & true overhangs/tunnels, (5) Deep living world & seasons, (6) Optional Advanced Mode blueprints/specs/projects.
- **Rollout & Orphaned Code:** Phased strangler-fig rollout (Phase 0 JS hotfixes → Phases 1–4 Rust/TS/LOD/features); wire [`hose.js`](./src/hose.js) back in as an interactive standpipe.

---

## User Review Required

> [!IMPORTANT]
> **Older iPad Safari Compatibility (Zero `SharedArrayBuffer` Dependency):**
> Static hosts such as GitHub Pages do not send COOP/COEP headers by default, and older iPads on iOS 15–16.3 lack WASM SIMD. Therefore, the Rust/WASM worker communicates via **zero-copy transferable `ArrayBuffer` dirty-chunk snapshots** (works on every browser/host without COOP/COEP) and compiles both a universal baseline **`wasm32-unknown-unknown`** binary plus an optional SIMD128 bundle selected via `WebAssembly.validate`.

> [!IMPORTANT]
> **Static Output From Modern Toolchain (Phase 1+):**
> Phase 1 introduces `package.json` (Vite + TypeScript + `vite-plugin-pwa`) and `crates/excavate-sim/Cargo.toml` (Rust + `wasm-pack`). Output remains 100% static files (`dist/`) deployable to GitHub Pages or any static server—improving older-iPad startup by replacing 117 unbundled HTTP fetches and manual `sw.js` cache edits with a single bundled PWA.

> [!WARNING]
> **Phased Strangler-Fig Execution:**
> Phase 0 applies surgical hotfixes directly to the live vanilla JS codebase first so crashes, section seams, flash floods, negative-slope clay pancakes, default timer cutoffs, and critical mechanic bugs stop immediately—while creating a verified behavioral baseline before Phase 1–4 cut over to Rust/WASM and TypeScript.

---

## Part 1 — Scientific Soil Piling, Stratigraphy & Subsurface Geology

### 1.1 Autopsy: Why Current Soil Piling Fails

| Symptom | Root Cause in Current Codebase | Location |
|---|---|---|
| **Far too pointy** | Linearly interpolates slopes in $\tan(\theta)$ space instead of angle $\theta$: clay (`loose=58°`, `angDamp=86°`) snaps to **70.8°** at just 10% compaction (`pack=25`) and **82.8°** at 50% compaction. | [`src/sim.js#L1409`](./src/sim.js#L1409) |
| **Far too pointy** | `addMound()` stamps `pack` up to `230` (`fp = 0.90`) on freshly dumped clods whenever `lump > 0.6`, locking loose mounds at undisturbed cliff angles and full cohesion. | [`src/sim.js#L880-L905`](./src/sim.js#L880-L905) |
| **Far too pointy** | Large static deadband (`slack * G_COH` adds `+26.5°` per cell on clay) + additive per-cell `hcL` + over-relaxation (`chunk` up to `0.85 × 1.3 > 0.5`) + 55% single-neighbor funneling freezes sawtooth spikes. | [`src/sim.js#L1442-L1482`](./src/sim.js#L1442-L1482) |
| **Far too pointy** | `mpm.js` melts particles into a `0.14 m` cone (`+0.23 m` spike in one melt) before grid terrain updates; gravel teleports 80% of sliding mass 2 cells out, forming a spire on a flat skirt. | [`src/mpm.js#L289`](./src/mpm.js#L289), [`src/sim.js#L1491-L1504`](./src/sim.js#L1491-L1504) |
| **Far too flat** | **Unclamped moisture extrapolation yields NEGATIVE resting angles!** Neither `settle()` nor `restingTanG()` clamps `(mm - mP) * G_IMQ <= 1.0`, and `addMound`/`moistWick` leave `m[k]` unclamped above `mMax`. Clay (`mMax=0.72`) at `mm=0.85` evaluates `tanA = -0.028`, pancaking flat. | [`src/sim.js#L169`](./src/sim.js#L169), [`src/sim.js#L1424-L1440`](./src/sim.js#L1424-L1440) |
| **Far too flat** | `tower()` stamps sandcastles at `moist=0.85` (past `mPeak=0.55`, flatter than dry sand); `mpm.js` never calls `cohesionAt`; `loadheap.js` penalizes gravel by `1 - 0.4 * roll` to `28.8°`. | [`src/input.js#L1307-L1309`](./src/input.js#L1307-L1309), [`src/mpm.js#L548`](./src/mpm.js#L548), [`src/loadheap.js#L108`](./src/loadheap.js#L108) |
| **Fake uniformity** | Grid holds only 2 lossy layers (`mat`/`under`), destroying lower layers on a 3rd pour. Preserve fragment shader paints fake clay/gravel/rock strata by depth `refH - h` while physics remains uniform `SOIL`. | [`src/sim.js#L697-L700`](./src/sim.js#L697-L700), [`src/terrain.js#L184-L188`](./src/terrain.js#L184-L188) |

### 1.2 Chosen Simulation Model: Multiscale Stratified Column + Active Clod/Rigid-Rock Hybrid

Grounded in academic real-time earthmoving literature—**Holz, Beer & Kuhlen (2009)** (*Soil Deformation Models for Real-Time Simulation: A Hybrid Approach*), **Servin et al. / Algoryx (2021)** (*A Multiscale Model of Terrain Dynamics for Real-Time Earthmoving Simulation*), **Benes & Forsbach / Peytavie et al.** (multi-interval layered terrains), and **Mohr-Coulomb / Rankine / Culmann / Vanapalli** unsaturated soil mechanics:

- **Why NOT pure particle simulation (DEM / full-world MPM):** Pure particles cannot maintain sharp stratified horizons, require tiny timesteps for stiff clays, and blow past older iPad CPU/RAM budgets by 50–100× at `100×` scale.
- **Why Multiscale Hybrid fits best:**
  1. **Resting Earth → Stratified Multi-Interval Column Grid (Rust/WASM):** Each active `0.125 m` cell stores up to **6 packed vertical strata** (`mat_id: u8`, `thickness_mm: u16`, `moisture: u8`, `compaction: u8`, `cementation: u8`) plus a sparse per-chunk `HashMap<u16, SpanInterval>` for secondary overhead solid spans (roads/soil compacted *over* culverts, pipes, bridges, or mined overhangs—zero memory overhead on normal cells).
  2. **Agitated Earth → Lightweight Discrete Clods + Rigid Embedded Rocks:** Soil actively sheared by buckets/blades, poured from beds, or detached in trench slumps runs through a fast Rust clod/rock solver (capped ~1,024 active bodies/island). Plastic clays break into coherent clods that settle into realistic lumpy piles; dry sand flows smoothly to `32°–34°`; angular gravel bounces/rolls naturally down slopes to form cobble toes.

### 1.3 Core Geomechanical Equations

1. **Clamped Vanapalli Unsaturated Mohr-Coulomb Shear Strength:**
   With strictly clamped saturation $S = \operatorname{clamp}(m / m_{\max},\, 0,\, 1)$:
   $$c_{\text{suction}}(S) = c_{\text{cap}} \cdot 4\,S\,(1 - S)\,\exp\!\left(-2.5\left(\frac{S - S_{\text{opt}}}{1 - S_{\text{opt}} + 0.15}\right)^2\right)$$
   $$c_{\text{eff}}(S, p) = \big(c_{\text{mineral}}(S) + c_{\text{suction}}(S)\big)\big(0.08 + 0.92\,p^{1.4}\big), \qquad \phi_{\text{eff}}(S, p) = \operatorname{lerp}(\phi_{\text{loose}}(S),\, \phi_{\text{dense}}(S),\, p)$$
   - Interpolates strictly in **angle space** ($\phi$ in radians) before $\tan(\cdot)$—preventing both negative slopes and extreme compaction spikes.
   - Freshly dumped soil always lands loose (`compaction p = 0`), settling cleanly to its real **Angle of Repose** ($\alpha_{\text{repose}} \approx 32^\circ\text{–}44^\circ$).

2. **Isotropic Loose Repose (Guaranteed Diffusion Stability):**
   For each 8-neighbor $q$ at distance $d_q \in \{\Delta x, \Delta x\sqrt{2}\}$:
   $$e_q = \max\!\big(0,\; (h_k - h_q) - d_q \tan\alpha_{\text{repose}} - h_{\text{clod}}\big)$$
   Per-step outflow is bounded by $\Delta V \le 0.42 \cdot \max_q e_q$ (never $> 0.5$), weighted smoothly by $e_q^{1.5} / d_q$ across all violating neighbors with **4-corner alternating sweeps** (`(+x,+z), (-x,+z), (+x,-z), (-x,-z)`), eliminating grid-axis diamond artifacts and sawtooth spikes.

3. **Undisturbed Cohesive Cut Stability ($H_c$) & Culmann Slumping:**
   Undisturbed/compacted cohesive strata ($p > 0.35$) resist loose surface creep up to the **Rankine critical cut height**:
   $$H_c = \frac{4\,c_{\text{eff}}}{\gamma_{\text{eff}}}\tan\!\left(45^\circ + \frac{\phi_{\text{eff}}}{2}\right)$$
   When an excavation exceeds $H_c$—or rain/ponding raises pore water pressure $u_w$ ($\sigma' = \sigma - u_w$)—a **Culmann shear wedge** fails along $\theta_{\text{cr}} = \frac{\beta + \phi_{\text{eff}}}{2}$, detaching a cohesive block (`p -> 0`) into active clods that settle into a realistic toe lobe.

### 1.4 Regional Soil Sub-Variants, 3D Stratigraphy & Buried Rocks

| Soil / Stratum | Real-World Analog | Loose Repose (Dry / Damp / Sat) | Undisturbed Cut $H_c$ (Dry / Damp / Sat) | Drainage $k_{\text{sat}}$ | Scoop Feel & Stickiness | Embedded Rocks |
|---|---|---|---|---|---|---|
| **Topsoil / Loam** | Organic A-horizon | 34° / 41° / 24° | 0.2 / 0.5 / 0.05 m | Medium | Easy scoop, slight root-mat tug | Sparse pebbles |
| **NC Red Clay** | Piedmont Ultisol (kaolinite + hematite iron oxide) | 38° / 44° / 26° | 1.6 / 2.2 / 0.6 m | Very slow | **Stiff & blocky:** higher dry breakout force, shears into firm angular red clods, moderate cling, steep clean trench walls | Angular quartz & weathered granite floaters |
| **NC Grey / Gley Clay** | Lowland poorly drained clay (reduced iron + smectite) | 36° / 42° / 18° | 1.2 / 1.5 / 0.25 m | Nearly zero (pools) | **Gummy & slick:** swells when wet, strong bucket adhesion (slow dump release in Adv. Mode), deep rutting & low wet grip (`0.14`) | Rare smooth nodules, high water table |
| **Fine Sand** | Beach / dune sand | 32° / 42° / 16° | 0.0 / 0.35 / 0.0 m | Fast | Smooth low dry cones, crisp damp sandcastles (`m=0.45`), soupy wet | Shells / tiny pebbles |
| **Coarse Alluvial Sand** | Riverbed sand | 35° / 43° / 20° | 0.0 / 0.25 / 0.0 m | Very fast | Drains fast, washes into bars/fans | Rounded river cobbles |
| **Gravel** | River / crushed aggregate | 39° / 40° / 37° | 0.0 / 0.02 / 0.0 m | Instant | Stabilizes muddy clay haul roads; stones roll to pile toe | High cobble density |
| **Saprolite** | Decomposed Piedmont bedrock transition | 40° / 42° / 34° | 1.4 / 1.1 / 0.5 m | Slow-Med | Gritty hard bite; breaks into sandy-gravel rubble | Dense angular rock |
| **Silt / Mud** | Floodplain silt | 31° / 35° / 14° | 0.15 / 0.20 / 0.02 m | Slow | Soupy wet, clouds water, settles slowly | Minimal |
| **Snow** | Seasonal snowpack | 34° / 44° / 20° | 0.05 / 0.6 / 0.03 m | Melt-coupled | Accumulates during winter storms; melted by Snowplow salt | None |
| **Bedrock (Grey / Red)** | Granite / sandstone ledge | 42° (broken) | Infinite | Impermeable | Unscoopable until cracked by Rock Breaker into boulders & gravel | Ledge fractures |
| **Concrete (Fresh → Cured)** | Structural cement mix | 18° (wet) → Rigid | Rigid cured | Impermeable | Flows/levels wet (45 s cure), hardens into rigid breakable concrete | None |
| **Asphalt** | Hot-mix → rolled pavement | 38° (loose) → Rigid | Rigid rolled | Impermeable | Rolls into grippy waterproof deck; breakable by Rock Breaker | None |

- **3D Geological Horizon Generator (`worldgen.rs`):** Domain-warped 3D simplex noise fields vary horizon depths, upland NC Red Clay beds, lowland Grey/Gley Clay pockets, buried sand/gravel lenses, saprolite, and bedrock topography continuously—so every trench reveals authentic, site-specific geology.
- **Deterministic Embedded Rocks:** Buried cobbles and boulders are seeded per stratum as compact chunk metadata until excavation lowers the surface past `rock.y + 0.4 * rock.r`, popping out as real rigid rocks (gently loosening in Simple Mode; straining/deflecting buckets until dug free or cracked by Rock Breaker in Advanced Mode).

---

## Part 2 — Always-Unique Procedural World Generation & Session Timer Policy

### 2.1 Always-Unique Procedural Worlds (Never Loads the Same Twice)
- **Current behavior:** Sandbox always boots with the exact same 6 hardcoded material patches (`src/sim.js:46-53`) and fixed toy placement; Preserve defaults to a single fixed seed unless `?seed=` is manually passed.
- **Target behavior:**
  - Every new world (initial boot with no existing save, and every "Fresh World" / reset action in both Sandbox and the large World) generates a **brand-new cryptographic/entropy random seed** (`crypto.getRandomValues`).
  - **What varies on every seed:**
    - Terrain macro topography (hills, ridges, valleys, drainage basins, river meanders, ponds/lakes).
    - Randomized soil stratigraphy & lateral lenses (varied thicknesses of topsoil, upland NC Red Clay pockets, lowland Grey/Gley Clay swales, sand/gravel seams, saprolite, and bedrock depth—including varied geological patches even inside the compact Sandbox).
    - Deterministic embedded rock/boulder clusters, scattered surface props, wildlife habitats, and flora distribution.
  - **Persistence vs. Freshness:** Once generated, the active seed and any sparse chunk edits persist automatically in **IndexedDB** across browser reloads—so kids don't lose a project mid-week—and tapping **"Fresh World"** generates a brand-new unseen map. Grown-ups / Advanced players can optionally inspect or enter a custom seed in the Grown-up Corner.

### 2.2 Session Timer Policy (OFF by Default Unless Set)
- **Current behavior:** [`src/daylight.js#L45`](./src/daylight.js#L45) hardcodes `this.sessionLength = 600` (10 minutes), and [`src/parent.js#L12`](./src/parent.js#L12) defaults `minutes: 10`, forcing golden hour, dusk, and machine sleep automatically on every session.
- **Target behavior:**
  - Remove the default 10-minute cutoff in **both Simple Mode and Advanced Mode**: `minutes` defaults to `0` (**Off — endless play**) and `Daylight` runs uninterrupted unless a grown-up explicitly selects a duration.
  - **Optional Sunset Timer Presets:** Grown-up Corner retains `Play time before sunset: [Off (default)] [5 min] [10 min] [15 min] [30 min]`. When set to `Off`, both modes enjoy gentle natural daylight cycles without shutting down play; when explicitly set to a duration, the calm golden hour → dusk → sleepy moon sequence runs cleanly.

### 2b. Natural Nature Preserve Biome Progression & Ecotones *(added after playtest feedback — see [`docs/BIOME_TRANSITIONS.md`](./docs/BIOME_TRANSITIONS.md))*
- **Autopsy of Current Hard Cuts:**
  - `src/biomes.js#L698-L771` computes smooth weights `w[0..7]` for terrain elevation, then throws them away via a **winner-take-all `switch (b)`** for surface ground kind `g`, subsoil `u`, and moisture `wet`—snapping from meadow `GRASS` straight to arid `DESERT` `SAND`, `SWAMP` `MUD`, or `CANYON` `RED` across a single `0.5 m` cell.
  - `src/chunks.js#L153-L161` gates winter snow on `NO_SNOW.has(o.b)` and an axis-aligned square `Math.max(|x|, |z|) < YARD_CLEAR`, drawing razor-sharp walls of snow across hills and around the yard.
  - `src/biomes.js#L68-L77` arranges ecologically contradictory biomes in fixed compass circles (Alpine Mountain ↔ Red Canyon; Desert ↔ Beach/Meadow) with no underlying climate continuity, while `flora.js#L338-L350` mirrors the hard cuts.
- **Target Architecture — Continuous Whittaker Climate Fields + Multi-Zone Ecotones:**
  - **Continuous Climate Fields:** Drive regional ecology from smooth domain-warped elevation `E(x,z)`, temperature `T(x,z)` (macro gradient minus adiabatic elevation lapse), and moisture `M(x,z)` (macro gradient + orographic rain shadow + riparian proximity to rivers/lakes/water table).
  - **Coherent Progression Chains:** Organize regions along realistic transitions—altitudinal (`Meadow / Piedmont Red Clay Foothills → Forest → Subalpine Scree → Alpine Granite → Snowfield`), aridity/rain-shadow (`Meadow → Dry Steppe Soil → Red Clay Badlands → Red-Rock Canyon → Desert Dunes`), and hydrological (`Upland Meadow → Lowland Turf over NC Grey/Gley Clay → Reed Fen → Swamp Mud → Sandy Beach → Lake`).
  - **15–30 m Transition Belts (Zero `switch(b)` Cuts):** Blend `wet` continuously, feather discrete soil/rock boundaries via domain-warped multi-octave noise thresholds + intermediate transitional soils, replace `NO_SNOW.has(o.b)` with a continuous temperature+drift winter snowline, feather the gravel yard into an organic apron, and taper/intermix flora density smoothly across ecotones.

---

## Part 3 — Directional Light Source & Shadows as a First-Class Depth Pillar

### 3.1 Why Shadows Are Vital Here (And Why Today's Shadows Fall Short)
Watching a real excavator makes one visual truth clear: **directional sunlight and grounded shadows are how the eye reads depth, elevation, and spatial alignment.** Without crisp shadows, it is hard to judge how high a bucket hangs above a trench floor or dump truck bed, how deep a pit is, how steep a fresh pile rises, or whether clods/rocks are airborne or resting on dirt.

In the current codebase (`src/daylight.js:32-45`):
- `sun.shadow.camera` is fixed to a tiny `20 × 20 m` box (`left: -10, right: 10`) centered on `focus`, clipping shadows on wide views and machines outside that narrow box.
- Shadow texels swim/shimmer during camera pan because the shadow camera origin is not snapped to texel increments.
- Terrain elevation changes lack subtle trench cavity/contact AO, and midday sun sits static at `55°` until the sunset timer fires—flattening deep trenches and small mounds.

### 3.2 Lighting & Shadows Architecture (Phase 0 + Phase 2)
1. **View-Fitted, Texel-Snapped Directional Shadow Frustum:**
   - Dynamically size the sun shadow frustum to match the active camera zoom (`cam.span`) while **snapping light-space camera bounds to exact shadow-texel multiples** (`texelSize = frustumWidth / mapSize`)—eliminating shadow shimmer completely while panning or zooming.
   - **Device Tiering:** Tier 0 (older iPad) uses a single tightly fitted `1024 × 1024` or `1536 × 1536` PCF shadow map centered over the active camera view; Tier 1/2 (modern tablets & desktop) uses a **2-cascade CSM** (crisp close cascade `2048 × 2048` over the active excavator/work zone + medium cascade covering surrounding terrain/trees).
2. **True Terrain & Excavation Self-Shadowing:**
   - Terrain tiles both **cast and receive** shadows (`castShadow = true, receiveShadow = true`), with tuned `shadow.bias` / `shadow.normalBias` scaled by cell size so steep clay cuts, berms, and mounds cast sharp readable shadows across neighboring ground without shadow acne.
3. **Trench Cavity Ambient Occlusion & Contact Grounding:**
   - Compute fast screen/vertex horizon/concavity AO in `mesher.rs` (`ao: u8` from neighborhood height deficit & overhang span) so deep narrow trenches, tire ruts, and rock recesses have natural soft darkening—making depth immediately legible from overhead and angled cameras.
   - Add crisp soft grounding shadows beneath tracks, tires, outriggers, booms, sticks, buckets, and falling clods onto both terrain and haul truck beds.
4. **Natural Sun Arc & Optional Sun-Angle Control:**
   - Gentle continuous sun azimuth/elevation drift (never stalling static at one flat midday angle when timer is OFF, staying calm and legible) so shadows naturally sweep across pits and heaps—plus an optional **Sun Angle** slider/preset (`Morning / Noon / Afternoon / Auto`) in Advanced / Parent settings.
5. **Trench-Focused Boom & Cab Worklights (`lights.js`):**
   - Enhance [`lights.js`](./src/lights.js) so excavator booms, wheel loaders, rock breakers, and crane trolleys project focused warm worklights into dug pits and truck beds whenever light dims (afternoon shadow troughs, golden hour, dusk, or night in Advanced Mode), always respecting the `< 3 Hz` photosensitive safety rule.

---

## Part 3b — Material Look & Art Direction Research *(completed visual audit — see [`docs/MATERIAL_LOOK.md`](./docs/MATERIAL_LOOK.md))*

**Visual Audit Findings.** Rendering live screenshots of both Sandbox and Nature Preserve exposed five concrete shader defects:
1. **Glowing white / phantom sand border halos:** `sp` grain multiplied sand by unnormalized `sw` while omitting `gtot` normalization on mixed borders.
2. **Polka-dot grid gravel:** Single square-grid circular dots (`vXZ * 8.0`) instead of irregular angular crushed stones.
3. **Flattened 4-band posterization:** `MeshToonMaterial` + 4-texel `NearestFilter` palette flattened smooth dirt mounds and dug walls into flat pastel shapes.
4. **Blocky hash edges & vertical wall stretching:** `floor(vXZ * 13.0)` hash blocks stretched vertically down cut walls.
5. **Washed-out clay & no wet sheen:** No per-material roughness response, and clay rendered pale apricot rather than NC terracotta red or lowland gley grey.

**Chosen Art Direction ("Cozy Tactile Diorama" Hybrid):**
- Keep crisp, bold-outlined `MeshToonMaterial` on all vehicles, crew, flora, and props so gameplay silhouettes stay child-friendly and ultra-legible.
- Upgrade the **terrain surface** (`terrain.js`) to `MeshStandardMaterial` (`metalness: 0.0`) with **strict convex normalization across all 11 ground kinds**, **2-layer rotated Voronoi crushed stones**, **3D/sloped procedural grain & clods** (zero extra texture samplers for older iPad speed), **Mikkelsen screen-space derivative micro-normals** (faded smoothly at distance), and **moisture-driven wet roughness sheen** (glossy smeared NC Red & Grey Clay vs. matte dry sand).
- Ships **ON BY DEFAULT** in Sprint 1 (Build 11), then carries cleanly into Phase 2's unified Chunk-LOD shader with baked trench AO and true subsurface strata bands.

## Part 4 — Performance Overhaul, Crash Immunity & `100×` Older-iPad Streaming Architecture

### 4.1 System Architecture Diagram

```mermaid
flowchart LR
  subgraph MainThread["Main Thread (TypeScript + Three.js WebGL2)"]
    UI["Dual-Mode UI\nSimple (Wordless) / Advanced HUD"]
    Input["Input & Fleet Controller\nComponent Machines + Attachments"]
    Renderer["Unified Seamless Chunk-LOD Renderer\nSingle Shader + Water LUT + Sun/Shadow CSM"]
    Audio["Lazy Audio Pool\nOn-Demand MP3 Decode + LRU"]
  end

  subgraph Worker["Web Worker (Rust/WASM — crates/excavate-sim)"]
    ChunkMgr["Sparse Active-Chunk Manager\nDevice-Tiered Budget (16–64 chunks)"]
    GeoMech["Stratified Geomechanics\nMohr-Coulomb + Culmann + Clods + Rocks"]
    Hydro["Hydrology Engine\nShallow Water + Culverts/Pipes + Groundwater"]
    Macro["Macro World Sim\n100x River Network + Off-Screen Haul/Plants"]
    Nav["HPA* + Road Graph\nSub-1ms 2km Pathfinding"]
    Mesher["WASM Chunk Mesher\nBorder-Stitched Verts/Normals/AO/Indices"]
  end

  subgraph Storage["Browser Storage (IndexedDB / OPFS)"]
    DB["Sparse Compressed Chunk Deltas\n+ Random World Seed + Fleet/Structures"]
  end

  Input -->|"Batched commands"| ChunkMgr
  ChunkMgr --> GeoMech
  ChunkMgr --> Hydro
  ChunkMgr --> Macro
  ChunkMgr --> Nav
  GeoMech --> Mesher
  Hydro --> Mesher
  Mesher -->|"Zero-copy transferable ArrayBuffers"| Renderer
  ChunkMgr <-->|"Async LRU evict / load"| DB
  UI --> Input
```

### 4.2 Root-Cause Resolution Table (Older iPad Web + `100×` Scale)

| Reported Failure | Exact Cause Audited | Architectural Fix | Measurable Target |
|---|---|---|---|
| **White-screen crashes** | Zero `webglcontextlost` recovery; probe GL context leaked in [`index.html#L259`](./index.html#L259); uncaught error in `frame()` triggers 60 Hz synchronous 300 KB `localStorage` writes in `playlog.js`; Preserve hits ~350–500 MB (far worse at `100×`) causing iOS Safari Jetsam kills. | Add `webglcontextlost`/`restored` + probe release + `try/catch` circuit breaker + debounced `playlog` + LRU IndexedDB chunk eviction + lazy audio + device pixel budget. | Zero unrecoverable white screens; **`~100–140 MB` total RAM+VRAM** on Tier 0 older iPad at both `1×` and `100×`. |
| **Scrolling section separations** | [`WindowTerrain`](./src/windowterrain.js#L148-L152) hides 4 outgoing chunks while [`preserve.js#L503`](./src/preserve.js#L503) skips `far.reindex()` for 1 frame (sky hole); incoming chunks double-draw over `FarTerrain` for 1 frame (blue water flash); 4×–16× LOD/contour/normal/flow shader splits. | Retire `WindowTerrain` + `FarTerrain` split; use **one unified Chunk-LOD tile renderer** (`LOD 0..4`) with single shader, border-stitched normals, continuous AO/contours, and atomic swaps after VBO upload. | **Zero** sky holes, **zero** double-blended water flashes, **zero** LOD/contour seams. |
| **Water freezes → flashes → floods** | Outside 64×64 `SimWindow` water is frozen; `Preserve.reach()` shifts window without refreshing window-local `s.springs` (`SPRING_Q = 100` blasts wrong shifted cells for up to 16 substeps); `SimWindow.shift()` omits `wKey/rainAt/rbM/dryB/riverMark/wdirty/sed/ice`. | World-coordinate sparse active chunks + **Macro River Discharge Graph** supplying exact continuous depth/velocity on chunk activation; `SimWindow.shift()` & `reach()` fixed immediately in Phase 0. | Continuous river flow everywhere across the `2 km × 2 km` world; zero flash floods. |
| **Unresponsive vehicles** | `Preserve.mayRun()` freezes `'waking'` and working machines outside window; [`input.js#L754-L762`](./src/input.js#L754-L762) drops taps `> 280 ms` outside window; 30% map border dead zone (`BOUND=78`). | Off-screen machines progress cleanly on the **macro route simulator** and materialize into active chunks seamlessly; fix `'waking'` & tap filter immediately in Phase 0. | 100% responsive vehicle commands anywhere on the map. |
| **Poor FPS & GPU fill-rate stalls** | Water shader runs **32–48 `sin()`/pixel** over up to 524k unculled water tris; `WindowTerrain` leaks two `1024×1024` textures; `far.update()` uploads 27 chunks (`2.05 MB`); per-frame `Vector3`/`Color`/`Float32Array` GC churn. | Replace water `sin()` math with a `256×256` tileable flow-normal LUT (`2` texture samples/pixel); add per-block `wetIndex` culling; zero hot-loop JS allocations; offload sim & meshing to Rust/WASM worker. | **3–6× faster CPU sim**, **50–70% lower GPU fragment cost**, steady **60 fps** on older iPad. |

### 4.3 Device Tiering Matrix (Auto-Detected + Parent Panel Override)

| Parameter | Tier 0 — Older iPad / 3 GB Mobile | Tier 1 — Modern Tablet / Laptop | Tier 2 — Desktop GPU |
|---|---|---|---|
| **Max Pixel Budget / DPR** | `2.0e6` px (`dpr <= 1.5`) | `3.5e6` px (`dpr <= 2.0`) | `4.5e6` px (`dpr <= 2.0`) |
| **Max Active Fine Chunks (`16×16 m`)** | **16–20 chunks** (`~5 MB` WASM sim) | **36 chunks** | **64+ chunks** |
| **Directional Sun Shadows** | `1024×1024`–`1536×1536` single texel-snapped frustum, terrain + machine self-shadowing | 2-cascade CSM (`2048×2048` near + medium) | 2-cascade CSM (`2048×2048` high PCF) |
| **Water Shader** | 2-tap normal LUT + per-block wet culling | 2-tap LUT + foam + caustics | Full LUT + foam + caustics |
| **Audio Buffer Cache** | Lazy decode on first play, LRU max 16 (`~6 MB`) | Lazy decode, max 32 | Full decode |
| **Chunk Delta RAM Cap (pre-LRU evict)** | `24 MB` (flushed to IndexedDB) | `64 MB` | `128 MB` |

---

## Part 5 — Cross-Mechanic Audit Closure & Dual-Mode Unification

### 5.1 Audited Cross-Mechanic Unification Matrix

| Domain Pair | Audited Bug / Silo | Unified Target Behavior |
|---|---|---|
| **Materials ↔ Fleet / Particles / Shader** | `loadK = new Float32Array(4)` ([`kit.js#L80`](./src/machines/kit.js#L80), [`excavator.js#L30`](./src/excavator.js#L30)) & [`truckbase.js#L99`](./src/machines/truckbase.js#L99) convert materials `>= 4` into Sand; `bite.js` / `particles.js` / Preserve `terrain.js` drop newer kinds. | Full `MAT_COUNT` composition vectors across every machine, particle system, bite profile, and unified shader—red clay, grey clay, snow, rock, concrete, and asphalt survive dig → haul → dump intact. |
| **Excavator ↔ Traffic / Concrete / Winch** | Standalone `Excavator` bypasses `RightOfWay`, `freshGate`, `stuckTick`, and crashes with `TypeError` when winched while driving ([`winch.js#L273-L274`](./src/winch.js#L273-L274) ↔ [`excavator.js#L1173-L1176`](./src/excavator.js#L1173-L1176)). | Unified component `Machine` base (`ChassisDrivetrain` + `HaulBed` + swappable `ToolAttachment`) sharing `RightOfWay`, `freshGate`, `stuckTick`, and safe `Winch` protocols. |
| **Cement Mixer ↔ Terrain / RockBreaker** | `'cement'` dumps wet Sand (`mat: -1`) that stops acting like concrete after 45 s ([`mixer.js#L29-L36`](./src/machines/mixer.js#L29-L36)). | Real `concrete` material with `0 → 1` cure progress (flows/levels wet, blocks driving while curing, hardens into rigid concrete demobilized only by Rock Breaker into rubble). |
| **Weather / Seasons ↔ Snow / Ice / Snowplow / Nav** | Snowfall adds `0` snow ([`weather.js#L588-L590`](./src/weather.js#L588-L590)); winter storms play rain audio ([`extras.js#L713`](./src/extras.js#L713)); salt spreader is cosmetic ([`snowplow.js#L131-L141`](./src/machines/snowplow.js#L131-L141)); ice invisible to nav & leaks `sink` ([`ground.js#L159`](./src/ground.js#L159), [`sim.js#L651`](./src/sim.js#L651)); `rainBand` doesn't wake water/slumps. | Real winter snow accumulation, soft snow/wind audio, functional salt-on-ice melting & traction boost, depth-aware snowplowing, ice-aware HPA* routing, `sink = 0` on ice, and rain waking runoff/slumps. |
| **Quick-Build ↔ Forestry / Roads / Quarry** | Quick-Build trees ([`build.js#L277-L297`](./src/build.js#L277-L297)) can't be felled/uprooted; Quick-Build Road skips `asphalt`; Quarry skips `rock` / RockBreaker. | Quick-Build spawns unified `Flora` trees, multi-course asphalt `RoadLine`s, and rocky `RockBreaker` quarries. |
| **Hand / Crane / Trucks / Backhoe / Breaker** | Hand repels props off truck beds ([`input.js#L975-L993`](./src/input.js#L975-L993)); Crane ignores LogTruck/DumpTruck & clamps `(0,0)`; Flatbed lacks `assistKind`, winch & Radio; Backhoe front bucket & RockBreaker blade decorative; RockBreaker ignores asphalt & Depot restock. | Hand snaps props onto open decks/bunks/beds; Crane loads Flatbed/LogTruck/DumpTruck anywhere; Flatbed winch & Radio wired; Backhoe front bucket fills/loads; RockBreaker breaks rock/asphalt/concrete, grades rubble, and restocks Depot. |
| **Animals & Crew ↔ Weather / Seasons / Night / Fleet** | Ignore rain/snow/seasons/night (freezing at dusk); duplicate 5th worker in `extras.js`; `40`/`48` disc caps drop last ~5 machines ([`extras.js#L279`](./src/extras.js#L279), [`crew.js#L138`](./src/crew.js#L138)). | Dynamic collision buffers covering all machines; single unified `crew.js`; animals & crew react to weather/seasons and shelter/sleep at dusk; machines gently yield for nearby crew & wildlife. |
| **Garden Hose & Manual Drive** | [`hose.js`](./src/hose.js) is orphaned; manual driving ([`handdrive.js`](./src/handdrive.js)) disables blades/rollers/sprays/plows. | Wire [`hose.js`](./src/hose.js) into Sandbox & Depot yards (feeds water sim + refills Water Truck); allow live attachment engagement during manual driving (+ optional touch controls in Advanced Mode). |

### 5.2 Simple Mode vs. Advanced Mode Surface Split

| Aspect | Simple (Toddler) Mode | Advanced Mode |
|---|---|---|
| **Child-Facing Text** | **Zero words** (`OrderLog` & `TaskWizard` hidden; `JobRing`, `PourPick`, `Radio`, `HomeScreen` icon-only) | Full `OrderLog`, labeled radial rings, `TaskWizard`, Soil Strata Inspector probe, blueprint specs |
| **Session Timer** | **OFF by default** (optional `5 / 10 / 15 / 30 min` sunset timer in Grown-up Corner) | **OFF by default** (endless day/night cycle; optional sunset timer in Grown-up Corner) |
| **Soil, Clay & Rock Feel** | Same real strata, NC red/grey clay, piling & popping rocks; forgiving traction & breakout so machines never stall or get trapped | Full sticky grey-clay bucket cling, stiff dry red-clay breakout, wet-clay bogging (winch/gravel/tracks recovery), trench slumping |
| **Procedural Worlds & Saves** | Always fresh random seed on new world / reset; auto-saved in IndexedDB | Always fresh random seed on new world / reset (seed viewable/settable); auto-saved in IndexedDB |
| **Lighting & Shadows** | Crisp texel-snapped sun shadows, pit/mound self-shadowing, natural sun arc, worklights | Same shadow pipeline + optional Sun Angle / lighting controls |
| **Tools & Controls** | Shovel, Hand, Bucket, Water Can, tap/paint machine orders, simple Quick-Build cards | Adds 5-layer Road Tool, Culverts/Utilities, Attachment Swapper, Soil Probe, Blueprint Contracts, Manual Drive |
| **Live Toggle** | Grown-up Corner (2-finger 2s hold or `P`) or desktop hotkey `M` (zero reload) | Same toggle returns cleanly to Simple Mode anytime |

---

## Part 6 — Phased Strangler-Fig Execution Roadmap

### Phase 0 — Emergency Stability, Crash, Seam, Flood, Piling, Timer, Random-Seed & Shadow Quick-Wins *(Existing JS Codebase)*
*Goal: Immediately eliminate white-screen crashes, scrolling voids/flashes, flash floods, broken piles, default 10-min shutdowns, static Sandbox layouts, and shadow clipping on the iPad.*

- **Crash & Memory Immunity ([`index.html`](./index.html), [`main.js`](./src/main.js), [`playlog.js`](./src/playlog.js), [`windowterrain.js`](./src/windowterrain.js), [`chunks.js`](./src/chunks.js)):**
  - Release WebGL2 probe context immediately (`WEBGL_lose_context`); keep fatal error overlay recoverable post-`ready`.
  - Add `webglcontextlost` (`e.preventDefault()`, calm recovery overlay) and `webglcontextrestored` (rebuild GPU state) listeners; wrap `frame()` in `try/catch` circuit breaker; debounce `playlog.store()` to `>= 2 s`.
  - Skip unused `Scenery` creation in Preserve; fix double `marksTex` leak in `groundMaterials()`; add `wetIndex()` triangle culling to `WindowTerrain`; add LRU cap to `ChunkStore.fine`; eliminate per-frame allocations in `sim.js`, `main.js`, `daylight.js`, `flora.js`, `paint.js`.
- **Seamless Handoff, Zero Flash Floods & Responsive Vehicles ([`preserve.js`](./src/preserve.js), [`simwindow.js`](./src/simwindow.js), [`windowterrain.js`](./src/windowterrain.js), [`input.js`](./src/input.js)):**
  - Fix 1-frame `far.reindex()` skip and make outgoing/incoming chunk visibility swaps atomic with `FarTerrain` hiding (no sky holes or double-drawn blue flashes).
  - Call `this.riverEnds()` immediately inside `Preserve.reach()` after `slideNow()`, clear stale `s.springs` inside `SimWindow.shift()`, and deduplicate multi-crossing `SPRING_Q` injectors.
  - Shift `wKey`, `rainAt`, `rbM`, `dryB`, and `riverMark`; include `wdirty` in `noteChanges()`; preserve `sed` and winter `ice` across shifts.
  - Allow `'waking'` inside `Preserve.mayRun()` and remove the `280 ms` tap drop in `input.js` for out-of-window machine orders.
- **Soil Piling Math Fixes ([`sim.js`](./src/sim.js), [`loadheap.js`](./src/loadheap.js), [`input.js`](./src/input.js)):**
  - Clamp moisture extrapolation (`<= 1.0`) in `restingTanG()` / `settle()` and clamp `m[k] <= mMax` in `addMound()` / `moistWick()`.
  - Interpolate slopes in angle space (`rad`) instead of $\tan(\theta)$ space; stop `addMound()` from stamping `pack` up to `230` on dumped clods; cap `settle()` outflow at `<= 0.45 * maxEx`, remove 55% 1-neighbor funneling, alternate 4 sweep corners.
  - Fix `tower()` moisture (`0.50`) and `loadheap.js` gravel penalty.
- **Timer OFF by Default, Always-Unique Procedural Seeds & Shadow Quick-Wins ([`daylight.js`](./src/daylight.js), [`parent.js`](./src/parent.js), [`sim.js`](./src/sim.js), [`preserve.js`](./src/preserve.js)):**
  - Default `minutes: 0` (**Off**) in `Store` & `ParentPanel` (add `Off` button before `5 / 10 / 15 / 30 min`) so neither Sandbox nor Preserve ever terminates play on a 10-min timer unless explicitly configured.
  - Randomize initial Sandbox soil patches/relief/props and Preserve seed (`crypto.getRandomValues`) whenever starting a fresh unseeded session or tapping "Fresh World".
  - Upgrade `Daylight` shadow camera to track `cam.span` with texel snapping, enable terrain `castShadow = true` for self-shadowing pits/mounds, and add a gentle continuous daytime sun arc.
- **Material Art Overhaul & Natural Preserve Biome Ecotones ([`materials.js`](./src/materials.js), [`terrain.js`](./src/terrain.js), [`biomes.js`](./src/biomes.js), [`chunks.js`](./src/chunks.js), [`flora.js`](./src/flora.js)):**
  - Switch terrain to `MeshStandardMaterial` (keeping bold toon machines) with strict weight normalization (no white halos), 2-layer rotated Voronoi stones, derivative micro-normals, moisture wet sheen, and NC Red Clay (`clay`) + NC Grey/Gley Clay (`grey clay`) ON by default.
  - Eliminate Preserve hard biome cuts by driving soil/moisture transitions, continuous winter snowline (no `NO_SNOW` wall), organic yard apron, and ecotone flora from continuous Whittaker temperature/moisture/riparian fields ([`docs/BIOME_TRANSITIONS.md`](./docs/BIOME_TRANSITIONS.md)).
- **Critical Cross-Mechanic Fixes ([`winch.js`](./src/winch.js), [`excavator.js`](./src/excavator.js), [`kit.js`](./src/machines/kit.js), [`truckbase.js`](./src/machines/truckbase.js), [`extras.js`](./src/extras.js), [`crew.js`](./src/crew.js), [`grains.js`](./src/grains.js), [`hose.js`](./src/hose.js)):**
  - Fix `winch.js` ↔ `excavator.js` `TypeError` via dedicated `winchHold` flag; expand `loadK` to `GROUND.length` across all machines, `particles.js`, and Preserve `terrain.js`; remove `40`/`48` disc caps; fix `(0,0)` bounds clamps to `(ox, oz)`; wire `hose.js` into Sandbox.

---

### Phase 1 — Vite + TypeScript Scaffolding & Rust/WASM Geomechanics Core
*Goal: Stand up the static Vite + TypeScript + PWA pipeline and build the Rust/WASM engine (`crates/excavate-sim/`) with full geotechnical & hydrological unit tests.*

- **Build & Tooling (`package.json`, `tsconfig.json`, `vite.config.ts`, `.github/workflows/deploy.yml`):**
  - Static Vite build + `vite-plugin-pwa` (auto-managed offline SW) + `wasm-pack` dual output (`excavate_sim_base.wasm` + `excavate_sim_simd.wasm`).
- **Rust Simulation Core (`crates/excavate-sim/src/`):**
  - `materials.rs`: Full taxonomy (Topsoil/Loam, **NC Red Clay**, **NC Grey/Gley Clay**, Fine Sand, Coarse Sand, Gravel, Saprolite, Silt/Mud, Snow, Grey/Red Bedrock, Fresh→Cured Concrete, Asphalt).
  - `strata.rs`: Sparse `16×16 m` chunks (`128×128` cells, up to 6 packed strata/column + sparse `HashMap<u16, SpanInterval>` overhangs/culverts) + compact binary delta codec.
  - `worldgen.rs`: Always-unique random-seed 3D geological horizons (red/grey clay pockets, alluvial lenses, saprolite, bedrock), continuous Whittaker climate/ecotone biome progression up to `1920 × 1760 m` (`docs/BIOME_TRANSITIONS.md`), and deterministic buried rock fields.
  - `geomech.rs`: Vanapalli unsaturated Mohr-Coulomb solver in angle space, stable 4-orientation loose repose, Rankine/Culmann $H_c$ critical cut slumping, active clod/rigid-rock solver, sticky clay adhesion & breakout resistance (`forgiving_mode` toggleable).
  - `hydro.rs`: Sparse active-chunk shallow water, Green-Ampt infiltration, Hjulström erosion/deposition, winter snowpack & salt-melt chemistry, 1D culvert pipe graph, and Macro River Discharge Graph (seamless continuous river boundary handoff).
  - `nav.rs` & `macro_sim.rs`: `< 1 ms` `HPA*` multi-biome routing + off-screen haul/river/concrete/plant progression.
  - `mesher.rs`: Border-stitched `LOD 0..4` terrain + culled water buffers with baked vertex trench/cavity AO in WASM linear memory.
- **Worker Bridge (`src/worker/simWorker.ts`, `src/worker/simBridge.ts`):** Zero-copy transferable `ArrayBuffer` ping-pong (zero `SharedArrayBuffer` dependency).

---

### Phase 2 — Unified Seamless Chunk-LOD Renderer, Full Lighting/Shadows Pipeline & IndexedDB Persistence
*Goal: Replace `Terrain`, `WindowTerrain`, `FarTerrain`, `SimWindow`, and `ChunkStore` with a single seamless LOD renderer, first-class shadow/lighting pipeline, and IndexedDB persistence within `~100–140 MB` on older iPads.*

- **Unified Renderer (`src/render/ChunkTerrainRenderer.ts`):**
  - Renders `LOD 0..4` tiles from one ground shader (showing real exposed column strata bands, wet darkening, concrete cure, contour lines, and cavity AO) and one water shader (`256×256` flow-normal LUT replacing 32–48 `sin()`/pixel + per-block `wetIndex` culling) with atomic VBO swaps.
- **First-Class Directional Shadows & Lighting (`src/render/ShadowLighting.ts`, [`lights.js`](./src/lights.js)):**
  - View-fitted texel-snapped sun shadow frustum (Tier 0 single crisp frustum, Tier 1/2 2-cascade CSM), terrain & mound self-shadowing, trench/track cavity AO, crisp boom/bucket/clod grounding shadows, natural sun arc (+ optional Sun Angle slider), and focused boom/cab worklights.
- **Persistence, Device Tiering & Audio (`src/storage/chunkDb.ts`, `src/core/deviceTier.ts`, [`audio.js`](./src/audio.js)):**
  - Auto-save sparse compressed chunk deltas, random world seed, fleet, and structures to IndexedDB with LRU RAM eviction and a "Fresh World" reset (generating a brand-new random seed).
  - Lazy on-demand MP3 decode + LRU buffer cache in `audio.js`.

---

### Phase 3 — Unified Fleet Component System, Silo Closure & Live Simple/Advanced Mode Toggle
*Goal: Ship the live Simple/Advanced Mode toggle and unify every machine and gameplay system cleanly.*

- **Live Dual-Mode Controller (`src/core/gameMode.ts`, [`parent.js`](./src/parent.js)):**
  - Toggleable in Grown-up Corner + `M` hotkey without reload; enforces 100% wordless child UI + forgiving resistance in Simple Mode and unlocks `OrderLog`, labeled rings, `TaskWizard`, Soil Strata Inspector probe, sticky-clay cling/bogging, and engineering HUD in Advanced Mode.
- **Component Fleet Refactor (`src/fleet/`):**
  - `ChassisDrivetrain` + `HaulBed` + swappable `ToolAttachment` unifying `Excavator` and all `Machine` subclasses (`RightOfWay`, `freshGate`, `stuckTick`, `Winch`).
- **Complete Cross-Mechanic Integration:**
  - Real structural `concrete` cure & RockBreaker demolition; winter snowpack + functional salt-on-ice + winter audio; Quick-Build unified with `Flora`/Asphalt/`RockBreaker`; Hand & Crane loading onto all haul beds; Backhoe front bucket; RockBreaker asphalt/concrete/depot; live attachments during manual driving; lazy-chunked Flora & Animals reacting to weather/seasons/dusk; unified `crew.js`; [`hose.js`](./src/hose.js) standpipe wired at Sandbox & Depot yards.

---

### Phase 4 — `100×` Always-Unique Procedural World & Six Feature Pillars
*Goal: Scale to `~2 km × 2 km` (`13,200` chunks) and deliver all six long-term expansion pillars on the unified engine.*

1. **Always-Unique `100×` Multi-Region Worlds:** Procedural regional watersheds, NC Piedmont red/grey clay hills, sandy coasts, gravel valleys, alpine snow peaks, red-rock canyons, quarries, and highway corridors.
2. **Civil Engineering & Structures:** Placeable corrugated culverts & buried conduits wired into `hydro.rs` + `strata.rs` span intervals (roads compact directly over flowing culverts), modular retaining walls, bridge abutments/decks, and load-bearing concrete foundations.
3. **Modular Depot Attachments & Processing Plants:** In-world attachment racks (bucket, trencher, breaker, grapple, auger) + working Concrete Batching, Rock Crusher, and Asphalt Plants feeding automated haul loops.
4. **Optional Advanced Mode Blueprints & Projects:** Selectable multi-stage engineering projects (culvert crossings, retention ponds, 5-layer ridge roads, muddy logging spurs) with live grade, compaction, and drainage checks alongside open free play.

---

## Part 6b — 5-Hour-Quota-Safe `/goal` + `/teamwork` Sprint Series

Running the entire overhaul in one unbounded swarm exhausts 5-hour subscription quota during initial repo surveys and long multi-agent fan-outs. Instead, we divide [`PLAN.md`](./PLAN.md) into **focused, standalone Sprints (Sprints 1–4D complete Phase 0; Sprints 5–7B execute Phases 1–4)** — each sized to finish cleanly within **one 5-hour quota window**, produce **one verified playtest build** (`tools/deploy-test.sh` → `https://barknard.github.io/excavate-test/`), and leave a clean handoff on branch `phase0` (or `main` once promoted).

### Lean Swarm Guardrails (Every Sprint Must Follow)
1. **No Step-0 repo-wide survey workers:** All planning & audits are already done in `PLAN.md`, `PRINCIPLES.md`, `docs/MATERIAL_LOOK.md`, and `docs/BIOME_TRANSITIONS.md`. Workers read **only** their explicitly listed target files.
2. **2–3 focused workers max (prefer `flash` when quota is tight; `inherit` only if user confirms quota headroom):** e.g., **1–2 Implementers** on disjoint file sets + **1 Verifier** running harnesses/Playwright screenshots and deploying only after green checks.
3. **Hard visual & automated gate before deploying:** Every rendering/world sprint must run Playwright headless Chrome, verify `ERRS: 0` in console, wait for `document.body.classList.contains('ready')` with `#title`/`#intro`/`#grow` cleared, and visually inspect the actual in-game PNG screenshots (never loading screens!).

### Sprint Schedule Overview

| Sprint | Playtest Build | Scope & Core Objective | Explicit Target Files | Verification Gate |
|---|---|---|---|---|
| **Sprint 1** | **Build 11** *(Done)* | **Material Art Overhaul (ON by default) + NC Red Clay & NC Grey/Gley Clay:** Fix glowing white border halos (`sp` normalization), replace polka-dot gravel with 2-layer rotated Voronoi stone mosaic, upgrade terrain from 4-band toon to `MeshStandardMaterial` + 3D/sloped grain & derivative micro-normals + wet sheen, support Preserve `asphalt` & `grey clay`. | `src/materials.js`, `src/audio.js`, `src/bite.js`, `src/terrain.js`, `src/windowterrain.js`, `src/farterrain.js`, `src/preserve.js`, `index.html`, `docs/MATERIAL_LOOK.md` | `spikes.mjs`, `heaps.mjs`, `perfwater.mjs` + Playwright Sandbox & Preserve PNGs (`ERRS: 0`, inspect visual quality). |
| **Sprint 2** | **Build 12** *(Done)* | **Soil Piling Math Closure + Always-Unique Randomized Sandbox Geology:** Remove `r >= 0.3` gate in `relaxDump()` (so `grains.js`/`mpm.js` don't bypass it), remove `pack=230` on dumped clods, fix clay deadband/55% funneling/4-corner sweep/gravel teleport/`moistWick()`/`tower()`/`loadheap.js`, randomize initial Sandbox soil patches/hollows per `SEED` (respecting `?seed=`). | `src/sim.js`, `src/input.js`, `src/loadheap.js`, `src/main.js`, `tools/world/spikes.mjs`, `tools/world/heaps.mjs` | Expanded `spikes.mjs` (direct + `DumpTruck`), `heaps.mjs`, `perfwater.mjs` (ALL PASS) + Playwright multi-dump PNGs & 2-seed visual diff. |
| **Sprint 3** | **Build 13** *(Done)* | **Natural Nature Preserve Biome Progression & Ecotones (`docs/BIOME_TRANSITIONS.md`):** Eliminate winner-take-all `switch (b)` cuts; implement continuous `(E, T, M)` Whittaker climate + rain-shadow + riparian fields, cohesive transition chains, 15–30 m domain-warped soil ecotones, continuous temperature+drift winter snowline (replacing `NO_SNOW.has`), organic feathered yard apron, and smooth ecotone flora. | `src/biomes.js`, `src/chunks.js`, `src/flora.js`, `src/farterrain.js`, `docs/BIOME_TRANSITIONS.md` | New `tools/world/biomes_transition.mjs` continuity check + `perfwater.mjs` + Playwright Preserve overview & border-crossing PNGs (summer + winter). |
| **Sprint 4** | **Build 14** *(Done)* | **Directional Shadows Quick-Wins + Memory/Seam/Flood + Cross-Mechanic Fixes & `tools/check.mjs`:** View-fitted texel-snapped shadow frustum (`daylight.js`), gentle daytime sun arc + Grown-up `Sunlight` preset, terrain `castShadow`; fix `marksCanvas` leak, `WindowTerrain` `wetIndex()` culling, Preserve `Scenery` skip, `ChunkStore.fine` LRU cap, `springs`/`riverMark`/`280 ms` tap; fix `mat < GROUND.length`, `(ox, oz)` clamps, wire `hose.js`. | `src/daylight.js`, `src/parent.js`, `src/main.js`, `src/terrain.js`, `src/windowterrain.js`, `src/chunks.js`, `src/simwindow.js`, `src/input.js`, `src/machines/truckbase.js`, `src/excavator.js`, `src/extras.js`, `src/crew.js`, `src/crane.js`, `src/team.js`, `src/hose.js` | Full 18-stage `node tools/check.mjs` (install `/tmp/tools` deps), `spikes.mjs`, `heaps.mjs`, `perfwater.mjs` + Playwright shadow/hose PNGs. |
| **Sprint 4B** | **Build 15** *(Done)* | **Build/Seed Badge, Morning Shadow Fix, Continuous Dirt Subtractor, Vertical Cohesive Cuts, Viscous Slump & Well Driller Springs:** Auto-stamped `#build-badge` & `crypto.getRandomValues` fresh seeds; morning-sun shadow acne fix; continuous dirt-removal `shovel` subtractor; preserved cut-wall cohesion (`hc` vertical clay walls) & material-viscous `settle()` slump speeds; **Well Driller** (`driller.js`) boring live artesian `userSprings` + well collars. | `src/version.js`, `tools/deploy-test.sh`, `sw.js`, `src/preserve.js`, `src/daylight.js`, `src/parent.js`, `src/main.js`, `src/input.js`, `src/toolbar.js`, `src/sim.js`, `src/machines/driller.js`, `src/machines/actions.js`, `src/machines/kit.js`, `src/vehicles.js`, `src/tbicons.js`, `src/contact.js`, `src/hull.js`, `src/radio.js`, `PLAN.md` | `node tools/check.mjs`, `spikes.mjs`, `heaps.mjs`, `perfwater.mjs`, `biomes_transition.mjs`, new `claycut.mjs` + Playwright B15 driller/subtractor/badge PNGs. |
| **Sprint 4C** | **Build 16** *(Done)* | **4-Regime Waterfalls, Dynamic Turbidity/Murk Water & Height-Blended Triplanar/Cliff-Strata Terrain:** Add 4-regime waterfall cascade FX & audio, sediment-driven dynamic water turbidity/murk shading, and height-blended triplanar/cliff-strata terrain shader upgrades. | `src/terraintex.js`, `src/scatter.js`, `src/waterfx.js`, `src/falls.js`, `src/terrain.js`, `src/windowterrain.js`, `src/farterrain.js`, `src/sim.js`, `src/main.js`, `sw.js` | Full `tools/check.mjs`, all world harnesses + `turbidity.mjs` + Playwright waterfall/turbidity/triplanar-cliff PNGs. |
| **Sprint 4D** | **Build 17** *(Completes Phase 0)* | **Static Machine Sub-Menu, Move Facing-Drag & Action Controls, One-Shot Drill Well Toggle, Bedrock Floor & Natural Springheads:** Docked static `JobRing` sub-menu with mounted `StopSign`/`X` & explicit `Move` + `Action` buttons; left-drag waypoint facing arrow preview + preemptive move during actions (`machine.js`, `excavator.js`); one-shot default-OFF `Drill` toggle; right-click pair/deselect; paced `digRemove`; fractured dark bedrock floor (`#5a5d62`) + beveled steep trench cuts; calm artesian `addUserSpring` + 7 slope-hugging quarry stones. | `src/jobring.js`, `src/stopsign.js`, `src/input.js`, `src/marker.js`, `src/machines/machine.js`, `src/excavator.js`, `src/terrain.js`, `src/windowterrain.js`, `src/sim.js`, `src/main.js`, `PLAN.md` | Full `tools/check.mjs`, `aircheck.mjs`, `tapcheck.mjs`, `workcheck.mjs`, all 6 world harnesses + Playwright controls/driller/bedrock PNGs. |
| **Sprint 5** | **Build 18** *(Phase 1)* | **Vite + TypeScript + PWA Scaffolding & Rust/WASM Geomechanics Core:** Install `wasm32` / `wasm-pack`, create Vite/TS/PWA skeleton + `crates/excavate-sim/` (`materials.rs`, `strata.rs`, `worldgen.rs` with continuous ecotones, `geomech.rs`, `hydro.rs`, `nav.rs`, `mesher.rs`) + transferable Web Worker bridge. **Requirement:** Carry all Phase 0 controls & physics forward natively—static docked sub-menu, Move facing-drag & Action controls, one-shot Drill Well toggle, preserved cut-wall cohesion, viscous slump rates, continuous subtractor, natural drilled artesian springs + bedrock floor, 4-regime waterfalls, turbidity water, and height-blended triplanar terrain. | `package.json`, `vite.config.ts`, `tsconfig.json`, `crates/excavate-sim/**`, `src/worker/**` | `cargo test --release` (repose ±3°, mass conservation < 0.01%, Culmann slumping, river continuity, 500-chunk stress < 48 MB). |
| **Sprint 6** | **Build 19** *(Phase 2)* | **Unified Seamless Chunk-LOD Renderer, Full CSM Shadows/AO & IndexedDB + Lazy Audio:** Replace `Terrain`/`WindowTerrain`/`FarTerrain` with single Chunk-LOD renderer, 2-tap water LUT, 2-cascade CSM/cavity AO + worklights, IndexedDB sparse chunk deltas + random seed persistence + "Fresh World", lazy LRU audio, carrying all remade controls into TypeScript UI/renderer cleanly. | `src/render/**`, `src/storage/chunkDb.ts`, `src/core/deviceTier.ts`, `src/audio.js`, `src/lights.js` | `npm run typecheck && npm run build && npm test`, Tier 0 memory profile (~100–140 MB), Playwright LOD/shadow/reload persistence tests. |
| **Sprint 7A & 7B** | **Builds 20–21** *(Phases 3–4)* | **7A (Build 20 — Phase 3):** Live Simple↔Advanced Mode toggle (`parent.js` + `M`), component Fleet unification (preserving Move facing-drag, Action modes & one-shot Drill toggle), real concrete cure/break, winter snow accumulation + functional salt, Quick-Build/Crane/Hand/Backhoe/Breaker/Flora/Crew silo closure. **7B (Build 21 — Phase 4):** `100×` continuous-ecotone world, culverts/overhang spans, modular attachments/plants, Advanced blueprints. | `src/core/gameMode.ts`, `src/fleet/**`, `src/world100x/**`, `crates/excavate-sim/**` | Full Rust + Vite + Playwright E2E dual-mode & 100× world traversal audit. |

### Copy-Paste `/goal /teamwork` Prompts (Use One Per Session Window)

- **Sprint 1 Launch Prompt:**
  > `/goal /teamwork [skip-interview] Execute Sprint 1 (Build 11) of PLAN.md & docs/MATERIAL_LOOK.md: fix terrain border halos (strict weight normalization), replace polka-dot gravel with 2-layer rotated Voronoi stones, switch terrain to MeshStandardMaterial + 3D/sloped grain + Mikkelsen micro-normals + wet sheen (keep machines MeshToonMaterial), enable ON BY DEFAULT (remove ?look=new gate), add NC Red Clay & NC Grey Clay (grey clay index 10) across materials.js, audio.js, bite.js, biomes.js, windowterrain.js, farterrain.js, preserve.js. Constraints: keep within 1 5-hr quota window (NO Step-0 full-repo survey; read only listed files; max 2 implementers + 1 verifier on flash if quota tight). Verify with harnesses + Playwright in-game PNG screenshots (wait for ready, strip #title/#intro/#grow, assert ERRS: 0, visually inspect PNGs) then push phase0 & deploy Build 11 via tools/deploy-test.sh.`

- **Sprint 2 Launch Prompt:**
  > `/goal /teamwork [skip-interview] Execute Sprint 2 (Build 12) of PLAN.md: fix all remaining piling math bugs (relaxDump for all pours incl. grains/mpm with preallocated scratch, remove pack=230 dump stamping, isotropic 4-corner settle(), remove 55% 1-neighbor funneling, lower loose clay deadband, tame gravel teleport, clamp moistWick(), fix tower() moist=mPeak*mMax & loadheap gravel) and randomize initial Sandbox geology per SEED in sim.js/main.js. Quota guardrails: NO Step-0 repo survey, max 2 implementers + 1 verifier. Verify all harnesses (spikes.mjs expanded with DumpTruck pours, heaps.mjs, perfwater.mjs = PASS) + Playwright multi-pile & 2-seed PNGs, then push phase0 & deploy Build 12.`

- **Sprint 3 Launch Prompt:**
  > `/goal /teamwork [skip-interview] Execute Sprint 3 (Build 13) of PLAN.md & docs/BIOME_TRANSITIONS.md: eliminate all Nature Preserve hard biome cuts in biomes.js, chunks.js, flora.js, farterrain.js—implement continuous temperature/moisture/rain-shadow/riparian fields, cohesive progression chains, 15–30 m domain-warped soil ecotones (including NC Red & Grey Clay), continuous temperature winter snowline (no NO_SNOW wall), organic feathered yard apron, and continuous ecotone flora. Quota guardrails: NO Step-0 survey, max 2 implementers + 1 verifier. Verify with continuity check script + perfwater.mjs + Playwright Preserve overview/border PNGs (summer & winter, ERRS: 0), inspect PNGs, push phase0 & deploy Build 13.`

- **Sprint 4 Launch Prompt:**
  > `/goal /teamwork [skip-interview] Execute Sprint 4 (Build 14, completes Phase 0) of PLAN.md: view-fitted texel-snapped directional shadows + gentle daytime sun arc + Grown-up Sunlight preset + terrain castShadow (zero acne); WindowTerrain wetIndex culling & noMarks leak fix, skip Scenery in Preserve, ChunkStore.fine LRU cap, SimWindow springs/riverMark/280ms tap fixes; truckbase/excavator mat<GROUND.length, (ox,oz) bounds clamps, wire hose.js; install /tmp/tools deps and pass FULL 18-stage tools/check.mjs + all harnesses + Playwright PNGs. Max 2 implementers + 1 verifier; push phase0 & deploy Build 14.`

---

## Part 7 — Verification Plan

### Automated Verification
- **Phase 0 & Regression Suite:**
  ```bash
  node tools/check.mjs --fast
  node tools/check.mjs
  node tools/world/harness.mjs tools/world/heaps.mjs
  node tools/world/harness.mjs tools/world/perfwater.mjs
  node tools/stress.mjs
  ```
  - Assert realistic angle-of-repose separation (zero negative slopes, zero `> 50°` loose needle spikes), full material survival across all kinds, and per-block water culling in Sandbox & Preserve.
- **Phase 1+ Rust Geomechanics, Procedural World & `100×` Streaming Suite:**
  ```bash
  cargo test --manifest-path crates/excavate-sim/Cargo.toml --release
  ```
  - Angle-of-repose calibration within `±3°` across dry/damp/soaked sand, gravel, NC red clay, NC grey clay, and snow; `< 0.01%` mass drift over 10,000 steps.
  - Rankine/Culmann $H_c$ cut stability & shear-wedge slumping tests; 4+ layer vertical dig stratigraphy & deterministic buried rock emergence tests.
  - Procedural uniqueness tests (two fresh random seeds produce distinct stratigraphy, watersheds, and rock distributions; same seed reproduces deterministically).
  - River discharge continuity across chunk boundaries (zero flash flood), Green-Ampt ordering, salt-on-ice melting, and 1D culvert under-road flow tests.
  - `1,920 × 1,760 m` 500-chunk stream/evict/reload stress benchmark asserting WASM heap `< 48 MB` and median `step() < 2.5 ms`.
- **Phase 2–3 Web & Integration Checks:**
  ```bash
  npm run typecheck && npm run build && npm test
  ```
  - WebGL context loss/restoration, zero play-screen DOM text nodes in Simple Mode, timer **OFF by default**, live Simple↔Advanced toggle without reload, winching driving Excavator, concrete cure/break, and IndexedDB persistence across reloads.

### Manual Verification (Older iPad Safari + Desktop)
1. **Older iPad Safari Stress & Memory Check (Phase 0 & Phase 2):** Open via URL and Add-to-Home-Screen PWA on the older iPad; pan rapidly across rivers, lakes, cliffs, and active fleets for 10+ minutes. Confirm zero white-screen crashes, zero section voids or blue water flashes, smooth pacing, and Web Inspector footprint `~100–140 MB`.
2. **Lighting, Shadows & Depth Perception Check:** Dig a deep pit and load a dump truck under directional sun lighting; confirm texel-snapped non-shimmering shadows, clear terrain pit/mound self-shadowing, trench cavity AO, and grounded boom/bucket/clod shadows onto dirt and truck beds clearly convey elevation and depth.
3. **Fresh World Uniqueness, No Default Timer & Real Soil Feel:** Reload multiple fresh worlds to verify each map generates uniquely; confirm play continues uninterrupted past 10 minutes with timer set to Off (and ends calmly when explicitly set); dig through topsoil → stiff NC Red Clay → gummy Grey Clay → gravel/saprolite → bedrock, observing embedded rocks emerging and natural mound pitch.
4. **Kids + Grown-Up Dual-Mode Playtest:** Hand iPad in **Simple Mode** (pure wordless calm play); open Grown-up Corner → toggle live to **Advanced Mode** (engineering HUD, soil strata probe, sticky-clay resistance, endless day/night, IndexedDB save survives reload).
