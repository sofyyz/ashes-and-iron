# Art Asset Guide — Ashes and Iron

## Character assets

The humanoid characters are standalone glTF 2.0 binary assets in `public/assets/characters/`:

- `knight.glb` — armored knight with layered plate, mail, tabard and cape;
- `pyro.glb` — hooded ritual fighter;
- `hunter.glb` — light leather fighter with quiver and hood;
- `witness.glb` — masked ritualist / mirror specialist;
- `hollow.glb` — gaunt undead with exposed rib details;
- `graveknight.glb` — heavy elite armor variant.

Each model has a 35-joint skin. The anatomical surface is split into torso, head, upper/lower arms, hands, thighs, calves and feet; each part carries four normalized vertex influences. Separate armor pieces are rigidly weighted to armor helper joints, while cloth meshes use blended weights across body and cape joints.

The Babylon renderer maps the existing physical body-point simulation to the GLB joints every frame. Hard armor uses mass-dependent damped spring motion to add inertia; the four-joint cape reacts with lower stiffness. The equipment system switches helmet/hood, breastplate/mail, bracers/vambraces, gloves/gauntlets and chausses/greaves mesh groups.

For technical details, bone names, update mapping and regeneration instructions see `CHARACTER_RIG_SPEC.md`.

## PBR material sets

`public/assets/materials/` contains environment maps:

- `cobble` — irregular wet stone pavement;
- `mud` — dark battlefield soil;
- `stonewall` — old masonry;
- `weathered_steel` — scratched medieval metal.

`public/assets/materials/character/` contains:

- `skin` and `undead_skin`;
- `oxblood_cloth` and `charcoal_cloth`;
- `dark_leather`;
- `chainmail` with a repeating interlinked-ring albedo and tangent-space normal map.

Each character PBR set uses base color, tangent-space normal and packed ORM (R = AO, G = roughness, B = metallic). The oxblood cloth albedo is sourced from the AI-generated material swatch in `art_source/oxblood-cloth-ai.png`; its normal map is derived from the fiber relief.

## Environment references

The environment materials were built from the reference images supplied for the project and are tiled through Babylon PBR materials. Sky/key-art and portrait images are used as art/UI assets, not as 3D geometry.

## Regeneration

```bash
pip install -r requirements-assets.txt
python tools/build_rigged_characters.py
python tools/validate_character_assets.py
```

The generator builds the skinned glTF assets and material maps. The validator checks GLB structure, skin joints, skin weights, geometry data and texture references.
