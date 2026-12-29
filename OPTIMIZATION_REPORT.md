# Ashes and Iron — Optimization Report

## Changes in this build

### Asset loading and memory

- Character GLB files are loaded into one `AssetContainer` per character archetype per scene.
- Each fighter receives an independent skeleton instance while immutable mesh geometry, materials, and textures are shared.
- GLB loading is distance-gated: the controlled fighter loads immediately; other skinned characters load when they approach the controlled fighter.
- The procedural fallback is disposed after a successful skinned-model load, preventing both versions from remaining in the scene.
- Failed GLB loads are remembered per fighter so a bad asset does not start a new request every render frame.
- Character asset templates are disposed after the renderer's scene is torn down.

### Render workload

- Only the large body and armor meshes cast character shadows; tiny fittings and secondary details do not enter the shadow map.
- Shadow-map resolution is 1024 with medium PCF filtering.
- Skinned body roots update every render frame. Bone and cloth pose updates for characters more than 16 world units away are throttled to 30 Hz.
- A 3-light nearest-torch selection avoids sorting and allocating a full sorted array on every frame.
- Adaptive quality uses hysteresis: sustained low FPS disables glow and shadows, increases hardware scaling to 1.3, hides half the ash motes and disables two auxiliary torch lights; sustained recovery restores the full effect set.

### Simulation

- AI decision-making runs at 30 Hz rather than 120 Hz. Timers and reaction probabilities receive the elapsed 1/30-second AI interval.
- Weapon inertia, body movement, contacts, injuries, and the fixed-step world simulation remain at 120 Hz (`DT = 1/120`).
- Distant bodies already use a lower-rate physiology pass while retaining per-step movement; this behavior is unchanged.

### Texture delivery

- Material normal, height, and packed ORM maps are delivered as high-quality WebP. The chainmail albedo remains PNG because its measured PNG file is smaller than the corresponding WebP export.
- The repeatable PBR-map build script now emits high-quality WebP (normal 98, height 95, ORM 96), so rebuilding assets does not reintroduce large PNG maps.
- GLB external texture URIs were checked against the final asset tree.

## Verification performed in this environment

- `tools/validate_character_assets.py`: all six GLB models passed header, 35-joint, skin weights, finite vertex data, triangle/geometry, and external texture reference checks.
- TypeScript/TSX parser pass: 22 source files parsed with zero syntax diagnostics.
- World simulation smoke test: 60 seconds of deterministic simulation at 120 fixed steps per second for `duel`, `siege3`, and `siege5`; all fighter position, velocity, lean, and body-part states remained finite.
- Python asset builder and validator scripts passed `py_compile`.

## Not verified here

The browser rendering path and full Next.js production build were not executed in this environment because npm dependency installation could not be completed. Run `npm install` and `npm run check` locally before publishing. The simulation smoke test does not replace browser, GPU, camera-input, or multiplayer network testing.
