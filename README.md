# GD309 — 3D Studio Planner

Interactive WebGL planning tool for atelier **GD309** (56.1 m², 3. OG Westflügel,
Gottlieb-Dunkel-Str. 43–44, 12099 Berlin — bbk-kulturwerk Atelierförderprogramm,
available 01.02.2027).

**Open the planner:** https://prismspecs.github.io/gd309-planner/

## What's accurate

- **Footprint** traced from the BBK Lageplan's highlighted room fill
  (measured 56.5 m² vs 56.10 m² listing — 0.7% off):
  - south facade 10.03 m (glazed)
  - SE diagonal facade 8.64 m (glazed)
  - corridor wall 4.96 m + 0.81 m chamfer
  - west party wall 7.07 m (with ~0.3 m column pilaster)
- **Windows** (sill ≈ 0.87 m, head ≈ 2.30 m, from the interior photo) with radiators
  under each — 5 south, 4 diagonal
- Ceiling 3.00 m, door ~1.0 m at the west end of the corridor wall
- **Windows toggle** (SCENE group): default **off** = the openings are bare holes; on =
  double-casement sashes, swung open 40° into the room
- The **amber partition** is a proposal: placed so that, extended wall-to-wall,
  it splits the floor into 28.24 + 28.24 m²; as drawn it stops 1.80 m short of the
  west wall, leaving a passage from the door.

Sill/head heights and window rhythm are estimates — verify at the viewing on 16.11.

## Using it

- **Views:** cutaway orbit · stand inside (1.62 m eye height) · top/plan · walk (WASD, Esc exits)
- **Furniture:** click a piece to select, drag to move, `R` rotates (Shift = 15°), `Del` removes
- **Stud wall tool:** click 2 floor points; snaps to walls within 25 cm; half-wall option
- **Measure:** two-point distances
- Layouts persist in your browser's localStorage only — nothing is uploaded

Furniture cannot be dragged through walls (footprint containment against the plan polygon).

## Running locally

```
python3 -m http.server 8081
# → http://localhost:8081
```

`trace.html` is a standalone helper: load a floorplan image, click its corners, scale by
known area or edge, and hand the traced footprint to the 3D view.

Geometry data lives in `plan.json`. Three.js r160 is vendored in `vendor/` — no build step.
