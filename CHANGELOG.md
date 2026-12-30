# Changelog

All notable changes to **Cad-Lab 2026** are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [7.4.0] — 2026-12-30
Scripting, Plugin & AI-Agent Automation Foundation release (**`cad-lab-core`** expanded from `25 → 26` pure modules), plus **4 community bugfix/test PRs** (`#99`, `#100`, `#101`, `#102`) from `@DushsK`, `@DaiRozan`, and `@Phoenix0531-sudo`.

### Added
- **Sandboxed JS Macro v2 (`ui/src/autocad/cadScript.ts`, closes `#90`):** Static escape guard (blocks `constructor`, `__proto__`, `prototype`, `eval`, `Function`, `import()`, `Reflect`, `Proxy` outside comments/strings, including nested template expressions), 26 shadowed globals, `deepFreeze()` snapshots, `cad.query()` / `cad.layerList()` / `cad.bounds()` / `cad.transform()` / `cad.translate()` / `cad.rotate()` / `cad.remove()` with locked-layer guards, creation helpers (`polyline`, `polygon`, `dim`, `block`, `solid3d`, `promptIR`), `dryRun` preview, and op/time telemetry.
- **Zero-`eval` AutoLISP-lite v2 (`ui/src/autocad/cadScript.ts`):** Line-tracked balanced-paren tokenizer/parser, `defun`, `if`/`cond`/`when`/`progn`, `while`/`repeat`/`foreach`, `and`/`or`/`not`, comparisons, `mod`/`abs`/`sqrt`/`pow`/`sin`/`cos`/`atan2`/`pi`, `list`/`car`/`cdr`/`cadr`/`nth`/`length`/`cons`/`append`/`strcat`/`rtos`/`strcase`/`princ`, `getvar`/`setvar`, recursion-depth & wall-clock limits, and `LINE`/`RECT`/`CIRCLE`/`ARC`/`POLYGON`/`DIM`/`TEXT`/`BLOCK`/`SOLID3D`/`LAYER`/`TRANSLATE`/`ROTATE`/`ERASE` commands.
- **Plugin & Agent Tool Bus (`ui/src/autocad/cadPluginApi.ts`):** Permission-gated `CadPluginManifest` registry (`read:doc`, `write:entities`, `write:layers`, `run:script`, `read:3d`), immutable `invokeCadTool()` with `dryRun`, MCP/OpenAI/Anthropic-compatible `exportAgentToolSchemas()`, and `BUILTIN_CORE_PLUGIN`.
- **Macro Console v2 UI (`P3Panels.tsx`):** `Dry Run` button, `API Ref` quick cheat-sheet, local `Save/Delete` macros (`localStorage`), `.js`/`.lsp` Export & Import, new samples (`query_recolor`, `tower_3d`, `lisp_truss`), and telemetry badge.
- **Tests:** Added `ui/test/cadScriptV2.test.ts` (total **106/106 passing UI tests**).
- **MCP quickstart & regression suite (`#101`, fixes `#96`, by `@Phoenix0531-sudo`):** Added `cad_mcp/README.md` and `tests/test_cad_mcp.py`.

### Fixed
- **Macro Console transform/delete commits:** `handleRunMacro` now commits edits/deletions (`added + modified + deleted > 0`) instead of only `addedCount > 0`, and fits camera via `entitiesOverride`.
- **Hatch translation (`#99`, fixes `#77`, by `@DushsK`):** `translateEntity` now moves hatch `holes`, `hatchLines`, and `hatchCentroid` cleanly via shared `mapNestedCoordinates`.
- **Mirror orientation (`#100`, fixes `#78`, `#79`, `#80`, by `@DaiRozan`):** `mirrorEntity` reflects & swaps arc angles, negates polyline `bulges`, and flips explicit/implicit `dimOffset` sides.
- **Rigid revcloud transforms (`#102`, fixes `#81`, by `@DushsK`):** Preserves revcloud side lengths through oblique rotations/mirrors consistently across bbox, hit-test, canvas, and Y-flipped SVG.

## [7.3.0] — 2026-12-30
Foundation release introducing the pure Prompt-to-2D/3D **DesignIR + 3D Kernel + AI Pipeline** base (`cad-lab-core` expanded from 22 → 25 pure modules), plus community PRs `#97` (`@ciweilanqiu`) and `#98` (`@magixx259`).

### Added
- **Pure headless 3D kernel (`ui/src/autocad/solid3d.ts`):** Zero-DOM / zero-Three.js mesh builders (`box`, `cylinder`, `cone`, `sphere`, `wedge`, ear-clipping concave/convex `extrude`, `revolve`, `sweep`), BBox3D/surface area/divergence-theorem volume/normals/manifold validation, unit conversions, `compileDocToScene3D`, and contributor registries (`registerMaterialPreset`, `registerSolidNodeBuilder`).
- **Unified Prompt ↔ 2D ↔ 3D IR (`ui/src/autocad/designIR.ts`):** `DesignIR` schema with strict `validateDesignIR` bounds clamping, dual deterministic compilers (`compileDesignIRTo2D` / `compileDesignIRTo3D`), and `computeDesignIRMetrics`.
- **Deterministic Prompt Engine (`ui/src/autocad/promptEngine.ts`):** Offline `classifyDesignPrompt` (`2d-plan`, `3d-solid`, `hybrid`, `ft`/`m`/`mm`, compact dimensions like `10x6x4m` / `30x20 ft`), `compilePromptToDesignIR`, and token-budgeted `summarizeDocForAi`.
- **AI Design Pipeline Orchestrator (`ui/src/ai/designPipeline.ts`):** Immutable `runPromptDesignPipeline` (never mutates `doc.entities`) + `registerPipelinePostProcessor` hook registry for future PRs (`#59`–`#70`).
- **Live 3D solid rendering (`CadViewport3D.tsx` + `types.ts`):** Added optional `solid3d?: Solid3DSpec` on `CadEntity` and `SolidMeshGeometry` rendering with proper GPU geometry disposal and selection highlights.
- **DXF R2000 ezdxf round-trip fixtures (`#98`, fixes `#6`, by `@magixx259`):** Emits missing `AcDbEntity` / `AcDbPolyline` / `AcDbHatch` subclass markers, hatch seed count (`98`), and `LAYER` table handle + subclass; adds audited fixtures (`flange.dxf`, `room.dxf`, `doors.dxf`) and `auditDxf.py` (`EZDXF_PYTHON=python3 npm test`).
- **Icon-only button accessibility (`#97`, fixes `#33`, by `@ciweilanqiu`):** Added explicit `aria-label` attributes to header, ribbon toggle, navigation bar, and status bar icon buttons in `AutoCadWorkbench.tsx`.
- **Tests & Architecture Docs:** Added `ui/test/designBase.test.ts` (12 tests; total **88/88 passing tests**) and `docs/ARCHITECTURE_2D_3D_AI_BASE.md`.

### Fixed
- Fixed `buildExtrudedPolygonMesh` side-wall triangle winding after CAD `y → -z` reflection so extruded concave/convex polygons report exact positive manifold volume.
- Fixed stale `handleZoomExtents` closure after `AI ...` prompt commits (passes `entitiesOverride`) so generated plans and 3D footprints auto-center immediately.
- Fixed `detectUnits` regex (`x4 m` / `x4m` word-boundary miss) and synced active `doc.units` + `activeDimStyleId` when a prompt specifies explicit units (`m`, `mm`, `ft`).

## [7.2.0] — 2026-12-30
Community Contributor Release! Thank you to `@Song-d-s`, `@SuNeK9`, `@Sinan2114`, `@SatyaA27`, `@4onv`, and `@chiragdhunna` for shipping 6 merged pull requests.

### Added
- **DXF entity linetypes & lineweights round-trip** (`#44`, closes `#20`, by `@SatyaA27`): Preserves `Continuous`, `Dashed`, `Center`, and `Hidden` (group code `6`) plus discrete positive `AcDb::LineWeight` values (group code `370`) with clean `ByLayer` fallback.
- **Coordinate & QuickCalc unit test suites** (`#42` by `@SuNeK9` fixes `#30`; `#43` by `@Sinan2114` fixes `#28`): Extracted pure `quickCalcLogic.ts` and expanded UI tests from **45 → 73 passing tests**.

### Fixed
- **Rotate & mirror fidelity** (`#46`, fixes `#14`, by `@chiragdhunna`): Closed polylines keep `hatchPattern` fills across canvas/SVG/DXF; `leader`, `angular_dim`, `revcloud`, and `hatch` (lines, holes, angles) transform cleanly; blocks support true reflection via `mirrored` (round-tripped as negative DXF `INSERT` scale and tracked in visual diff).
- **Image Tracer corner-spur pruning** (`#45`, fixes `#5`, by `@4onv`): Prunes short skeleton dead-end spurs at junctions without shortening diagonal walls or dropping doorway returns.
- **Dead code cleanup** (`#7`, fixes `#3`, by `@Song-d-s`): Removed unused orphaned `ui/src/autocad/BottomManagers.tsx` (`-218` lines).

## [7.1.0] — 2026-12-29
### Added
- **Offline `Image Tracer`** (`TRACE` / `IMAGETRACE` / `RASTER`): client-side PNG/JPG/WebP floor-plan vectorization (Otsu plateau-midpoint threshold, invert support, Zhang-Suen skeleton thinning, H/V run extraction, RDP contour simplification, ortho-snap & collinear merging), live `<canvas>` preview, built-in `Load Sample Plan`, faded raster underlay, and 1-step Undo commit on layer `TRACED`.
- **Real `Activity Insights` Visual DXF Diff** (`DIFF` / `COMPARE` / `ACTIVITY` / `INSIGHTS`): 20-entry revision snapshot ring buffer, 4-phase geometric diff engine (ID + cross-DXF signature + move arrows), compare against snapshots/tabs/DXF/JSON files, green/red/amber live canvas overlay, floating legend pill, and 1-click Restore.
- **Open-Source Community Ecosystem & `cad-lab-core` npm package**: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `ROADMAP.md`, `CHANGELOG.md`, structured issue/PR templates, UI GitHub Actions CI, and zero-dependency TypeScript core package.

### Fixed
- Fixed `computeOtsuThreshold()` plateau bug on bimodal 2-color images (midpoint selection prevents dropping foreground pixels).
- Added slim autosave guard in `localPersistence.ts` to skip raster data URLs `>= 120 KB` from `localStorage`.

## [7.0.0] — 2026-12-29
### Added
- **P0 — Precision Drafting Core:** 2D R-Tree multi-box spatial index (`DIAG`), atomic Delta Undo/Redo (`500` depth, `Hist` popover), 10-mode OSNAP w/ N-midpoints & AutoTrack guides (`OS▾`), drag-sweep **PowerTrim** (`Shift` = Extend), 2-entity **Fillet/Chamfer**, safeguarded **Offset**, and **Rect/Polar Array**.
- **P1 — Interop & Hatch Engine:** DXF R2000 (`AC1015`) full round-trip (bulge group `42`, real `BLOCK`/`INSERT`/`ATTRIB`, `HATCH`, `ELLIPSE`, `SPLINE`, `ARC`, `DIMENSION`), `.pat` compiler (`IMPORTPAT`), and pick-point closed-loop island hatching with exact **Area, Centroid, `Ixx`/`Iyy`**.
- **P2 — Smart UX & Printing:** `BLOCKIFY`, `CopyGuided` (auto-align & break walls), `Quad Cursor` (`Q`), right-drag `Mouse Gestures` (`MG`), editable `CTB/STB` plot style tables, `Layout1`/`Layout2` Paper Space `MVIEW` viewports, Annotative Scale, and multi-sheet `Publish All`.
- **P3 — Parametric Studio, Dynamic Blocks, Macros & XREF:** Live 2D Constraint Solver + **Minimal Unsatisfiable Core (MUC)** conflict isolation; Design Table presets, Visibility States (`Open`/`Closed`/`Double Swing`), inline `ATTRIB` editor & **BOM CSV/Table**; **sandboxed JS Macro & zero-`eval` AutoLISP-lite console**; and live faded **XREF** underlays.

### Fixed
- Synced version strings across `desktop/`, `ui/`, `install.ps1`, `install.cmd`, and `README.md` (`ISS-17`), and fixed `ui/package.json` `test` script.

## [6.3.0] — 2026-12-29
- Resolved 10 live-test issues across desktop dialogs (replacing `window.prompt()`), DXF handling, and API endpoints.

## [6.2.0] — 2026-12-27
- Local autosave & crash recovery, multi-provider `AI Key` modal, and double-click inline prompt editing.

## [6.1.0] — 2026-12-27
- In-app SHA-256 GitHub Release auto-updater and top-right `Update` button.

## [6.0.0] — 2026-12-27
- Blank-canvas drafting (`Drawing1`), Dynamic Input HUD, direct-distance entry, chained `LINE`, and marquee Window/Crossing selection.
