# Ashes and Iron — Character Rig & Equipment Simulation

## Runtime assets

The game now loads skinned glTF 2.0 binary character assets from `public/assets/characters/`:

| Asset | Role | Visual language |
|---|---|---|
| `knight.glb` | Starting knight / armored human NPC | Plate, mail, oxblood tabard and cloak |
| `pyro.glb` | Pyromancer | Hood, ritual harness, cloth and leather |
| `hunter.glb` | Hunter | Light leather, hood, quiver and layered cloth |
| `witness.glb` | Mirror / double specialist | Dark ritual clothing and mask ornaments |
| `hollow.glb` | Hollow undead | Gaunt body, exposed rib details and worn cloth |
| `graveknight.glb` | Heavy elite / bell wretch | Heavy plate, layered pauldrons and crest |

Each file contains a real glTF skin and weighted mesh attributes (`JOINTS_0`, `WEIGHTS_0`), separate body/armor/cloth meshes, PBR materials and texture references. Each rig contains 35 joints. The anatomical body is split into torso, head, upper/lower arms, hands, thighs, calves and feet so the renderer can hide a severed limb section while the combat simulation retains the physical body state.

## Skeleton map

The main skinning joints are:

- `pelvis`, `spine`, `chest`, `neck`, `head`
- `shoulder.L`, `forearm.L`, `hand.L`
- `shoulder.R`, `forearm.R`, `hand.R`
- `thigh.L`, `calf.L`, `foot.L`
- `thigh.R`, `calf.R`, `foot.R`

Additional joints drive separate armor/cloth groups:

- `armor.chest`, `armor.shoulder.L/R`, `armor.forearm.L/R`
- `armor.thigh.L/R`, `armor.greave.L/R`, `armor.helmet`, `armor.gauntlet.L/R`
- `cape.top`, `cape.mid`, `cape.lower`, `cape.tip`
- `cloth.hood`, `cloth.robe`

The 16 physical body points already used by melee collision and ragdoll simulation are converted from world space into character-local space and applied to the corresponding skeleton joints every render update. This keeps the visual skeleton attached to the physical fighter instead of running an unrelated canned combat animation.

## Armor secondary physics

Plate meshes are separate skinned meshes with rigid vertex weights to dedicated armor joints. Those joints are updated with damped spring integration:

- equipment mass reduces spring stiffness, increasing inertial lag;
- the cuirass, helmet, bracers, gauntlets and greaves have different response constants;
- cloth uses four lower-stiffness joints, allowing the cape to trail movement and turns;
- the underlying armor coverage / hit resolution remains in the combat simulation, while the render rig provides secondary motion and visual articulation.

This is a secondary-motion model, not a full rigid-body armor collision solver. Weapon-to-armor hit resolution still comes from the game's physical combat model and armor zones.

## Equipment visibility

The GLBs include swappable alternatives for helmet/hood, cuirass/mail, bracers/vambraces, gloves/gauntlets and chausses/greaves. `updateRigArmorVisibility` switches the matching mesh groups when the fighter's equipment changes. Unavailable alternatives are hidden; the body and cloth underlayer remain.

## Regeneration and validation

The model source is `tools/build_rigged_characters.py`. It builds the meshes, bind poses, skin weights, inverse-bind matrices and GLB files. It uses Python, NumPy, SciPy, scikit-image and Pillow.

```bash
pip install -r requirements-assets.txt
python tools/build_rigged_characters.py
python tools/validate_character_assets.py
```

The validator checks GLB headers, skin joint count, required bone names, vertex attribute presence, index ranges, normalized skin weights, finite vertex data, model bounds and all external texture references.
