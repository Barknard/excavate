# Material Look & Surface Visualization Research (`docs/MATERIAL_LOOK.md`)

**Context:** Addressing playtest feedback (*"the visualization of the material looks wrong — the art itself"*) and delivering the visual grounding for [`PLAN.md`](./PLAN.md) Part 3b and Part 1.4.

---

## 1. Visual Autopsy of the Previous Terrain Shader

Inspecting full-resolution renders of both Sandbox and Nature Preserve exposed **five specific rendering defects** in the previous `MeshToonMaterial` + vertex-attribute shader (`src/terrain.js`):

1. **Glowing white / phantom sand border halos (`sp` normalization bug):**
   In `src/terrain.js#L214-L255`, vertex material weights were perturbed with non-linear hash noise (`vMat + (gs2 - 0.5) * 2.4 * vMat * (1.0 - vMat)`) and then normalized via `gtot = max(1.0, sum)` ONLY when summing `gcol`. Meanwhile, the surface grain multiplier `sp` multiplied the sand term by unnormalized `sw = max(0.0, 1.0 - gm.x - ...)` and *added* other materials without dividing `sp` by `gtot`! Wherever two materials met, `sp` spiked above `1.4–2.0`, creating bright chalky halos and false cream sand rings around gravel, soil, and mud piles.
2. **Polka-dot gravel (`vXZ * 8.0` aligned grid):**
   Gravel rendered circles inside single square grid cells (`length(fract(vXZ * 8.0) - 0.5 - po * 0.2)`), producing an unmistakable repeating dot pattern rather than interlocking angular crushed stone or river cobbles.
3. **Flattened 4-band posterization (`MeshToonMaterial` on heightfield):**
   Running the continuous terrain heightfield through `toonGradient()` (a 4-texel `NearestFilter` palette) collapsed subtle mound slopes, pit walls, and shovel undulations into flat pastel contours, stripping away micro-surface form.
4. **Blocky pixel hash edges & vertical wall stretching:**
   Sharp cell hashes (`floor(vXZ * 13.0)`, `floor(vXZ * 34.0)`) created visible square texels and stretched vertically down steep cut faces where only `vXZ` was sampled.
5. **Missing tactile wet sheen & pale clay palette:**
   No per-material roughness curve existed—soaked mud, slick NC grey clay, and wet red clay rendered as matte as bone-dry sand, and clay looked like pastel apricot instead of iron-rich Piedmont terracotta or lowland gley grey.

---

## 2. Real-World Excavation Material Reference Spec

| Ground Type | Visual Identity (Dry → Damp → Wet) | Surface Relief & Scale | Sheen / Roughness | Cut-Wall & Pile Cues |
|---|---|---|---|---|
| **Fine Sand** | Pale warm buff `#e6c88a` → warm tan `#b88f54` → dark wet ochre `#8e6a3c` | Subtle asymmetric wind ripples (`~0.25 m`) + crisp quartz micro-grain | Matte dry (`0.94`), satin wet (`0.58`) | Dug sand inside cuts darkens cleanly (`mo` damp core below 15 cm) |
| **Topsoil / Loam** | Warm chestnut `#7d5a3e` → dark organic loam `#563b26` → wet black-brown `#382518` | Two-scale organic crumb + clod clusters (`0.12 m` and `0.35 m`), dark humus flecks | Matte crumbly (`0.93` dry → `0.42` saturated) | Richer dark freshly sheared slopes |
| **Gravel / Crushed Aggregate** | Multi-tone cool slate, warm limestone, and quartz `#a8a39a` → `#6b6863` | **2-layer rotated Voronoi mosaic** (coarse stones + fine angular chips), dark shadowed crevices | Rough stony facets (`0.84` → `0.48` wet gleam) | Individual stone facets catch directional sunlight via derivative micro-normals |
| **NC Piedmont Red Clay** (`clay`, index 3) | Warm iron-oxide terracotta `#c45d36` → deep rust `#963c1f` → dark wet brick `#6b2912` | Angular blocky clod planes when dry/loose; smooth plastic smeared sheen when wet | Dry chalky-firm (`0.86`) → glossy smeared clay when wet (`0.28`) | Horizontal weathering strata bands exposed on steep cut trench walls |
| **NC Grey / Gley Clay** (`grey clay`, index 10) | Cool mineral olive-grey `#8c918b` → slate clay `#676f6b` → dark slick gumbo `#464f4e` | Dense smooth putty & plastic fold ripples, faint mineral mottling | Satin firm (`0.82`) → **slick glossy wet sheen (`0.20`)** | Smooth smeared wheel ruts & wet mirror highlights |
| **Mud** (`mud`, index 5) | Soft taupe `#8a6d4f` → rich wet brown `#563e2a` | Smooth plastic ripples & slumped flow lobes | Wet satin (`0.65` → `0.20`) | Dark puddle-edge transition |
| **Bedrock** (`rock` / `red rock`) | Jointed cool granite blocks / striated red canyon ledges | Horizontal strata seams + sparse vertical fractures | Faceted rocky relief (`0.85` → `0.42`) | Block edges catch directional sunlight |
| **Grass / Autumn Turf** | Tufted meadow green (gold/russet leaves in Autumn) | Fine organic blade tufts + clod soil underneath on steep cuts | Soft matte (`0.90`) | Steep cut walls reveal soil/clay horizons beneath turf |
| **Snow** | Crisp sunlit white `#f3f7fb` with cool ice-blue shadow tint | Soft drifted undulations + rare specular ice crystals | Crisp powder (`0.68` → `0.45`) | Cool sky-blue bounce in shaded hollows |
| **Asphalt** | Charcoal `#5b5b5e` → wet blacktop `#3b3b3f` | Coarse hot-mix chip aggregate when unrolled (`pack < 0.6`), tight smooth binder when rolled | Satin-gloss rolled (`0.72` dry → `0.24` wet) | Clean sharp course borders (`smoothstep`), zero fringe bleeding |

---

## 3. Shader Architecture (`MeshStandardMaterial` Terrain + Toon Fleet)

- **Art Direction Hybrid ("Cozy Tactile Diorama"):** Keep crisp bold-outlined `MeshToonMaterial` on all machines, crew, trees, and toys so vehicles remain ultra-readable on tablets, while giving the **terrain heightfield** `MeshStandardMaterial` (`metalness: 0.0`) with custom fragment roughness, horizon cavity darkening, and tangent-free derivative micro-normals.
- **Zero Extra Texture Fetches (Older iPad WebGL2 Budget):** All grain, FBM soil mottling, strata bands, and rotated dual-layer Voronoi stones run procedurally in the fragment shader, adding `0` extra sampler pressure while using `< 1` normal screen-space derivative pass (`dFdx`/`dFdy` on scalar `bumpH`) faded gracefully with pixel footprint (`fwidth(vXZ)`) so zoomed-out views never shimmer.
- **Strict Convex Weight Normalization:** Every weight `w_i` (`sand`, `soil`, `gravel`, `clay`, `snow`, `mud`, `rock`, `red rock`, `grass`, `asphalt`, `grey clay`) is perturbed gently only inside genuine blend zones and normalized by `1.0 / sum(w_i)` so color, albedo grain, roughness, and bump height always sum strictly to `1.0` — guaranteeing **zero border halos**.
- **Slope & Cut-Wall 3D Projection:** Detail patterns sample `vec2(vXZ.x + vH * 0.45, vXZ.y - vH * 0.35)` plus explicit `vH` strata terms so vertical trench walls and steep mounds never suffer 2D top-down UV stretching.
