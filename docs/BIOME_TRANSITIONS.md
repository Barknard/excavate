# Natural Nature Preserve Biome Progression & Ecotones (`docs/BIOME_TRANSITIONS.md`)

**Context:** Addressing playtest feedback (*"the map in the nature preserve. It needs to naturally progress from one biome to the next. it just a hard cut now, not ok"*) and specifying the replacement for fixed radial biome patches in both Phase 0 JS ([`src/biomes.js`](../src/biomes.js), [`src/chunks.js`](../src/chunks.js), [`src/flora.js`](../src/flora.js)) and Phase 1+ Rust (`crates/excavate-sim/src/worldgen.rs`).

---

## 1. Autopsy of Hard Biome Cuts Today

Inspecting [`src/biomes.js`](../src/biomes.js), [`src/chunks.js`](../src/chunks.js), and [`src/flora.js`](../src/flora.js) revealed **four exact root causes** producing abrupt, unnatural borders across the Nature Preserve (`192 × 176 m`):

1. **Winner-take-all `switch (b)` surface cut ([`src/biomes.js#L698-L771`](../src/biomes.js#L698-L771)):**
   `World.weights(x, z)` computes smooth blended weights `w[0..7]` and interpolates terrain **height** smoothly across biomes—then throws all weights away when picking surface ground kind `g`, subsoil `u`, and moisture `wet` by picking the single index `b` with maximum `w[q]`. Crossing `w[DESERT] === 0.501` vs `0.499` snaps instantly from lush meadow `GRASS` (`wet = 0.08`) to arid `DESERT` `SAND` (`wet = 0.0`) over one `0.5 m` cell.
2. **Boolean winter snow wall ([`src/chunks.js#L153-L161`](../src/chunks.js#L153-L161)):**
   `snowOn()` skips snow wherever `NO_SNOW.has(o.b)` (`DESERT`, `BEACH`, `JUNGLE`). Because `o.b` is the single winning biome index, winter snowfall cuts off along a razor-sharp contour line across hills and dirt tracks.
3. **Contradictory radial biome placements ([`src/biomes.js#L68-L77`](../src/biomes.js#L68-L77)):**
   Biomes are arranged as fixed compass circles around the central gravel yard (`mountain` north, `canyon` northeast, `desert` east, `beach/lake` southeast, `swamp` south, `jungle` southwest, `forest` west). Without an underlying climate model, snowy alpine peaks sit adjacent to baked red-rock canyon mesas, and scorching desert dunes sit beside lush meadow and coastal beach.
4. **Hard square yard edge & abrupt flora gates ([`src/chunks.js#L156`](../src/chunks.js#L156), [`src/flora.js#L338-L350`](../src/flora.js#L338-L350)):**
   - `Math.max(|x|, |z|) < YARD_CLEAR` carves a dead-straight square border out of winter snow and topsoil.
   - Even with stochastic flora weighting (`Wd.weights`), hard single-ground checks (`g !== G.SAND` for palms, `g === G.ROCK || G.RED` rejecting meadow shrubs, `g === G.SNOW` gating snow pines) amplify the razor cut visually whenever surface soil snaps across one cell.

---

## 2. Research-Backed Target Model: Continuous Whittaker Climate Fields & Ecotones

Following established procedural biogeography (Whittaker temperature × moisture biome diagram, continuous domain-warped fBM environmental fields, and ecological **ecotone** transition belts of `15–30 m`):

### 2.1 Continuous Environmental Fields

Every world position `(x, z)` evaluates three smooth, domain-warped continuous fields (never hard circles):

1. **Macro Relief & Elevation `E(x, z)`:**
   Base topography, drainage valleys, lake basin, and river carving (`h - base`).
2. **Temperature Field `T(x, z)` (`0.0 = freezing alpine .. 1.0 = arid/tropical hot`):**
   $$T(x, z) = \operatorname{clamp}\!\big(T_{\text{macro}}(x, z) + \Delta T_{\text{warp}}(x, z) - \lambda_{\text{lapse}} \max(0,\, h - h_{\text{yard}}),\; 0,\; 1\big)$$
   - Driven smoothly across the map (cool highlands on one side, warm lowlands on the other) plus elevation lapse cooling (`~0.14` per metre above the yard), so high ridges naturally transition through subalpine scrub into alpine scree and snow peaks.
3. **Moisture / Aridity & Hydrology Field `M(x, z)` (`0.0 = parched desert .. 1.0 = inundated wetland`):**
   $$M(x, z) = \operatorname{clamp}\!\big(M_{\text{macro}}(x, z) + \Delta M_{\text{rainShadow}}(x, z) + M_{\text{riparian}}(h - \text{waterTable}),\; 0,\; 1\big)$$
   - Combines regional precipitation gradient, an orographic rain-shadow belt leeward of the mountain ridge (producing arid steppe → badlands → desert dunes naturally), and hydrology proximity (`M_riparian` rising along the meandering river, lake shoreline, and low drainage swales).

### 2.2 Ecologically Coherent Progression Chains

Instead of conflicting neighbors, biomes arrange continuously along `(T, M, E)` gradients so every step makes geological, hydrological, and ecological sense:

| Progression Axis | Ordered Biome Sequence & Ecological Transition (Ecotones) |
|---|---|
| **Altitudinal (Warm Valley → Peak)** | Meadow / Piedmont Loam over **NC Red Clay** → Montane Mixed Forest (soil + pine litter) → Subalpine Meadow & Shrubs → Gravel Scree Apron → Alpine Granite Rock → Alpine Snowfield |
| **Aridity / Rain-Shadow (Meadow → Desert)** | Moist Meadow → Dry Grass / Steppe Soil → Exposed **NC Red Clay** & Cobble Badlands → Stratified Red-Rock Canyon & Talus → Sandy Dry Wash → Wind-Rippled Desert Dunes |
| **Hydrological (Upland → Wetland / Lake)** | Upland Meadow → Damp Lowland Turf over **NC Grey/Gley Clay** → Reed Fen & Dark Wet Loam → Swamp Mud & Standing Puddles → Sandy Shore → Clear Lake |

*Note on navigation:* Tracks/roads from the central yard still connect cleanly to the main play landmarks (alpine quarry, red canyon, desert dunes, sandy lake beach, logging forest, wetland), while regional orientation stays seed-randomized or macro-coherent without razor borders.

---

## 3. Zero-Hard-Cut Material, Snow & Flora Synthesis

### 3.1 Multi-Material Ecotone Synthesis (`biomes.js` & `worldgen.rs`)
- **No `switch (b)` on winner-take-all biome ID.**
- Compute **continuous physical properties** first:
  - `wet` from weighted moisture mix `sum_q(w[q] * wet_q) + riparianWet + puddleWet` (always clamped safely to `G_MMAX[g]`).
  - Dominant and secondary environmental zone probabilities blended smoothly across `15–30 m` ecotone belts using multi-octave domain-warped fBM noise `eNoise(x, z)`.
- **Patchwork Ecotone Transitions (Real Soil Continuity):**
  Because a heightfield cell stores a discrete primary surface kind (`mat`) + deeper subsoil (`under`), a 1-cell binary threshold looks artificial—whereas sampling soil transitions via multi-scale warped threshold dithering (`smooth(ecotoneWeight) + (fbm(x/7, z/7) - 0.5) * 0.55 + (vnoise(x/1.8, z/1.8) - 0.5) * 0.25`) combined with **intermediate transitional materials** produces natural belts:
  - *Desert ↔ Meadow:* `SAND` → patchy `SAND` / dry `SOIL` → `SOIL` with tufts → `GRASS` over `SOIL`.
  - *Canyon ↔ Meadow:* `RED` rock → `GRAVEL` talus + `CLAY` (Piedmont Red Clay) → dry `SOIL` → `GRASS`.
  - *Swamp ↔ Meadow:* `MUD` → wet `GREYCLAY` (NC Grey/Gley Clay) + patchy `GRASS` over `GREYCLAY` → lush `GRASS` over `SOIL`.
  - *Mountain ↔ Forest/Meadow:* `SNOW` → `GRAVEL` scree + rock ledges → `SOIL` & pine litter → `GRASS`.
  - *Subsurface strata (`under`):* Exposed clay (`clay` upland, `grey clay` lowland) and gravel seams extend *under* neighboring topsoil across borders, so digging at a biome edge reveals dipping geological strata!

### 3.2 Continuous Winter Snowline (`chunks.js`)
- Replace `NO_SNOW.has(o.b)` with a **continuous snow-probability mask**:
  $$P_{\text{snow}}(x, z) = \operatorname{smooth}\!\left(\frac{(1 - T(x, z)) + \text{driftNoise}(x, z) - T_{\text{thresh}}}{0.24}\right) \cdot \big(1 - \text{slopeFade}\big)$$
- In Winter, cold forest/meadow/mountain receive continuous snowpack (`SNOW_T`), warm transition margins break up into natural drifts and frosted patches around boulders/bushes, and hot desert dunes / warm lake water stay bare—with zero wall lines!

### 3.3 Organic Yard Apron & Continuous Ecotone Flora
- **Feathered Yard Edge (`biomes.js` & `chunks.js`):** Replace the axis-aligned square `Math.max(|x|, |z|)` with a rounded super-ellipse + organic stone/soil apron (`r_yard + warpNoise`) so compacted yard gravel feathers naturally into dirt tracks and surrounding meadow grass both visually and in winter snowfall.
- **Ecotone Flora (`flora.js`):** Drive tree density, height scale, and ground-rule tolerance continuously from climate `(T, M, wet)` + biome weights (`trees shrink smoothly toward treeline/steppe edges; reeds, bushes, and boulders intermix along riparian and rocky ecotones instead of stopping on a single grid line`).
