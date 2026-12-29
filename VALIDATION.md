# Validation — skinned character asset upgrade

## Completed checks

| Check | Result |
|---|---|
| TypeScript/TSX syntax transpile | 22 files, 0 syntax diagnostics |
| Character GLB containers | 6/6 valid glTF 2.0 binary files |
| Character skin structure | 35 joints per model; required anatomy and armor joints present |
| Skinned mesh attributes | Every skinned primitive has POSITION, NORMAL, TEXCOORD_0, JOINTS_0 and WEIGHTS_0 |
| Vertex weights | Four influences per vertex; weights normalize to 1.0 within 0.002 tolerance |
| Skin joint indices | All indices within the 35-joint skin range |
| Geometry data | Finite positions and weights; plausible humanoid bounds |
| PBR texture references | 100% of external image paths resolve in the project |
| Model structural inspection | All six GLBs loaded through `trimesh` without parse errors |
| 1×1 / 3×3 / 5×5 simulation | Previous 3,600-step finite-coordinate simulation checks remain applicable to game logic |
| NPM dependencies / Next build | Not verified: npm registry DNS failed (`EAI_AGAIN`) in this environment |
| Babylon browser render | Not verified in this environment; requires installed npm dependencies and WebGL browser |

The character validator checks GLB headers, skins, required joints, vertex attributes, weights, joint-index ranges, geometry values, model bounds and texture references. The simulation checks are logic-level checks and do not constitute a browser-render or animation-quality test.

## Run locally

```bash
npm install
npm run typecheck
npm run build
npm run dev
```

## Rebuild character assets

```bash
python -m pip install -r requirements-assets.txt
python tools/build_rigged_characters.py
python tools/validate_character_assets.py
```

## Rebuild environment PBR maps

```bash
python -m pip install -r requirements-assets.txt
python tools/build_pbr_maps.py
```

## Performance optimization checks

| Check | Result |
|---|---|
| 60-second deterministic simulation, duel | 7,200 steps; 3 fighters; finite state |
| 60-second deterministic simulation, siege3 | 7,200 steps; 17 fighters; finite state |
| 60-second deterministic simulation, siege5 | 7,200 steps; 21 fighters; finite state |
| Material payload | 29,561,532 → 10,504,117 bytes (−64.5%) |
| Full project payload | 57,326,969 → 38,285,459 bytes (−33.2%) |
| Repeated GLB loading | One cached source container per character archetype per scene |
| AI decision frequency | 120 Hz → 30 Hz; physical fixed step unchanged at 120 Hz |
| Browser/GPU benchmark | Not measured here; run on target hardware |
