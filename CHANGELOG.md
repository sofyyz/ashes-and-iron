# Changelog

## 1.0.0 — Combat & Presentation Release

### Combat and controls
- Separated free-look camera input from weapon gesture input.
- Removed target-lock camera steering and weapon-input hijacking.
- Added pointer-lock fallback tracking while a mouse button is held, including movement beyond the canvas edge.
- Added exclusive attack/guard mouse modes, explicit gesture centring on press and immediate target return on release (the simulated blade still recovers under inertia).
- Increased usable lateral/vertical hand travel, added a small input dead zone and adjustable weapon sensitivity with `[` / `]`.
- Reworked guard-relative hand targets: horizontal hand travel creates a cross-body cut, vertical travel changes the striking line; thrust remains a separate action.
- Reworked the four historically inspired guards so their resting hand and blade directions differ: Vom Tag, Langort, Alber and Ochs.
- Corrected clash attacker selection using closing velocity at the actual weapon contact instead of absolute fighter speed.
- Tightened the active parry check to require a forward-facing threat and stable weapon control.

### Presentation
- Converted fighter material palette to Babylon.js PBR materials.
- Added roughness/metallic response, albedo maps and tangent-space normal maps.
- Bundled an original six-face 512px dusk cubemap for the visible skybox and local PBR reflections; no external environment CDN call is needed.
- Changed sword blade mesh to a thin four-sided forged profile with fuller and bright edge fittings; improved polearm head details.
- Stabilised shoulder camera follow using the fighter root instead of pelvis jitter.
- Increased shadow map detail and refined tone mapping.

### Movement and documentation
- Made heavy armour and weapon mass more influential on acceleration and turning.
- Added a practical combat manual with gesture, guards, grips, block/parry and armour notes.
- Updated controls, combat tutorial and project boundaries.
- Set package version to 1.0.0.

## 1.0.0 — Art and material integration
- Added tileable albedo, tangent-space normal, height and ORM texture sets for cobblestone, mud, masonry and weathered steel.
- Applied texture sets to arena ground, stone walls, and armor/weapon material families using Babylon.js PBRMaterial.
- Added a panoramic visible sky while preserving the environment cubemap for reflections.
- Integrated the supplied key art and individual character portraits into the home and hero selection screens.
- Added the material atlas to the Codex and documented asset channels and limitations.

## 1.0.0 — Rigged character and armor simulation upgrade
- Replaced humanoid primitive mannequins with six skinned glTF 2.0 character assets: knight, pyromancer, hunter, witness, hollow and graveknight.
- Added continuous anatomical body meshes split into independently switchable torso, head, upper/lower arms, hands, thighs, calves and feet.
- Added 35-joint skeletons and normalized four-weight skinning on every character mesh.
- Added independent helmet/hood, cuirass/mail, pauldron/leather guard, vambrace/bracer, gauntlet/glove and greave/chausses mesh alternatives.
- Connected the rendered rig joints to the physical fighter body points so melee movement, ragdoll response and limb separation drive the visible character.
- Added mass-dependent damped-spring secondary motion for rigid armor plates and a four-joint skinned cloak.
- Added character-specific PBR skin, undead skin, cloth, leather and chainmail textures; the chainmail material uses a repeating ring-weave texture.
- Added a reproducible character asset generator, GLB validator and technical rig specification.

## 1.0.0 — Performance and GitHub readiness
- Replaced per-fighter repeated GLB parsing with one cached `AssetContainer` load per archetype and independent skeleton instances.
- Deferred skinned character loading until a fighter is near the controlled character; retained a playable fallback during loading and after asset failure.
- Disposed temporary procedural humanoid geometry after a successful rig load and cleaned up cached asset containers when the renderer is disposed.
- Limited character shadow casters to major body/armor meshes and selected medium PCF filtering at a 1024 shadow-map resolution.
- Throttled distant character bone/cloth updates to 30 Hz while keeping their root transforms current every render frame.
- Reduced AI decision updates from 120 Hz to 30 Hz while retaining the 120 Hz fixed-step weapon, contact, injury and movement simulation.
- Added adaptive quality with hysteresis for glow, shadows, render resolution, ash motes and auxiliary torch lights.
- Repacked material normal/height/ORM images as high-quality WebP and corrected chainmail albedo references to use the smaller PNG file.
- Added deterministic 60-second simulation smoke tests for all three match modes and wired them into GitHub Actions.
- Added GitHub publishing instructions, `.gitattributes`, CI workflow and expanded `.gitignore`.
