# GD309 — 3D Studio Planner

Interactive WebGL planning tool for atelier **GD309** (56.1 m², 3. OG Westflügel,
Gottlieb-Dunkel-Str. 43–44, 12099 Berlin — bbk-kulturwerk Atelierförderprogramm,
available 01.02.2027).

**Open the planner:** https://prismspecs.github.io/gd309-planner/

## What's measured

- **Footprint** traced from the BBK Lageplan's highlighted room fill
  (measured 56.5 m² vs 56.10 m² listing — 0.7% off):
  - south facade 10.03 m (glazed)
  - SE diagonal facade 8.64 m (glazed)
  - corridor wall 4.96 m + 0.81 m chamfer
  - west party wall 7.07 m (with ~0.3 m column pilaster)
- **Windows** (sill ≈ 0.87 m, head ≈ 2.30 m, from the interior photo) with radiators
  under each — 5 south, 4 diagonal
- Ceiling 3.00 m, door ~1.0 m at the west end of the corridor wall

Sill/head heights and window rhythm are estimates — verify at the viewing on 16.11.

## Layouts (LAYOUTS group)

| Preset | Split |
|---|---|
| **Open floor** | 56.5 m², no partitions |
| **Two studios** | ~28.3 + 28.2 m² — partition on the half-area line (z = 3.10 m), stopping 1.8 m short of the west wall so the door keeps a passage; extended wall-to-wall it halves the floor exactly (28.24 + 28.24) |

Partition layouts can be edited freely after applying (see wall tool below).

## Using it

- **Views:** cutaway orbit · stand inside (1.62 m eye height) · top/plan · walk (WASD, `Esc` exits)
- **Furniture:** click to select, drag to move, `R` rotates (`Shift` = 15°), `Del` removes.
  Furniture can't be dragged or rotated through a wall (containment against the plan polygon)
- **Draw walls:** click a chain of points — each click places a 3.0 m (or 1.2 m half-height)
  segment and the chain continues; translucent preview follows the cursor; `Enter`/`Esc`
  finishes. Points snap to existing walls (25 cm) and the 5 cm grid; segments can end *on*
  a wall but never outside the room
- **Windows toggle** (SCENE group): default **off** = openings are bare holes; **on** =
  double-casement sashes swung open 40° into the room
- **Measure:** two-point distances on the floor
- **Undo / redo:** `Ctrl+Z` / `Ctrl+Y` (or the SCENE buttons) — covers adding, moving, rotating,
  deleting furniture and partitions, wall drawing, layout switches, and Clear (60 steps)
- Everything persists in your browser's localStorage only — nothing is uploaded

## Light

Sunny exterior (bright sky, hard sun). Cutaway hides the walls between you and the room
but **their shadows stay** — hidden walls keep casting, so the light character of each
zone is honest from any angle. The ceiling never blocks the sun.

## Running locally

```
python3 dev_server.py        # serves on :8081 with no-cache headers
# → http://localhost:8081
```

(`python3 -m http.server 8081` also works, but the browser may cache stale files.)

`trace.html` is a standalone helper: load a floorplan image, click its corners, scale by
known area or edge, and hand the traced footprint to the 3D view (stored per-browser).

Geometry data lives in `plan.json`. Three.js r160 is vendored in `vendor/` — no build step.
