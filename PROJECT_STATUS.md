# Ashes and Iron — Project Status

## Character upgrade

The runtime now imports six skinned GLB character assets instead of relying on the old primitive mannequin for human-sized heroes and humanoid enemies. Each asset has a 35-joint skin, weighted anatomy, separate armor/cloth meshes and external PBR texture maps. The renderer drives the main joints from the existing physical body points and applies mass-dependent damped-spring secondary motion to hard armor plates and a four-joint cloth cape.

Character assets:

- `knight.glb`
- `pyro.glb`
- `hunter.glb`
- `witness.glb`
- `hollow.glb`
- `graveknight.glb`

The hound remains on its dedicated quadruped renderer. If a humanoid GLB fails to load, the game falls back to the existing procedural model so the match remains playable.

## Validation performed

- All six GLB files parse as glTF 2.0 binary containers.
- All six assets contain one skin with 35 joints and all required bone names.
- All skinned primitives contain positions, normals, UVs, four joint indices and four weights.
- All weight rows sum to approximately 1.0; all joint indices are within the skin joint range.
- No non-finite vertex positions or weights were found.
- All referenced external PBR textures exist in the project.
- Meshes were loaded with `trimesh` for structural inspection.
- TypeScript/TSX source syntax was transpiled with the globally installed TypeScript compiler.

## Limits not claimed as complete

A full Next.js production build and in-browser Babylon.js runtime could not be executed in this environment because npm dependency installation was unavailable. The project adds `@babylonjs/loaders` alongside `@babylonjs/core`; run `npm install`, `npm run typecheck` and `npm run build` locally to complete the browser build check.

Armor secondary motion is a damped spring simulation. It is not a full rigid-body collision solver for every separate armor plate. The underlying combat/armor damage continues to use the existing physical combat model. This is a rigged, skinned character upgrade, not a claim that the project is a finished AAA release.

## Performance and repository readiness

The current optimization pass caches one `AssetContainer` load per character archetype, creates independent skinned instances from the shared source, loads models by player proximity, disposes fallback geometry after a successful rig load, and avoids re-request loops after a failed model. Main character/armor parts alone cast shadows; distant rig bone poses are updated at 30 Hz while roots continue updating each rendered frame. AI decision logic runs at 30 Hz, while the fixed-step weapon/contact/injury simulation remains at 120 Hz. Adaptive quality can disable glow/shadows, scale the render resolution, reduce ash motes and auxiliary torch lights when FPS remains low.

Material directory size decreased from 29,561,532 bytes in the supplied pre-optimization archive to 10,504,117 bytes in this build (64.5% smaller). The full tracked project payload decreased from 57,326,969 to 38,285,459 bytes (33.2% smaller, excluding caches and dependencies).

A deterministic smoke test now runs 7,200 fixed steps (60 seconds) in each mode and checks fighter position, velocity, lean and body-particle state for non-finite numbers. It is included in `npm run check` and GitHub Actions.

The actual browser/WebGL runtime, full ESLint/type-check and Next.js production build still need to be run on a machine where npm dependencies can be installed. The archive does not bundle `node_modules` or a generated `package-lock.json`.
