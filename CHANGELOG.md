# Changelog

## Unreleased — Half Sword combat physics rework

### Weapon inertia and handling
- Reworked the weapon controller around a real moment of inertia per weapon (`weaponInertia`): angular acceleration is capped by human torque divided by inertia, so a dagger snaps around while a halberd needs a committed wind-up and keeps travelling when released.
- Peak angular speed now derives from inertia and blade length; heavy heads still hit hard once moving, but cannot be flicked.
- Reversing a swing that still carries momentum costs torque — frantic mouse movement no longer produces free damage.
- The hand is a slower spring that must drag the weapon's mass, adding visible lag; grip choice (half/long) changes effective length and inertia.
- Head-heavy weapons droop under gravity when hands are weak or fatigued, and exhausted hands tremble.

### Body, armour and fatigue
- Armour load now costs more pace and turning; body pose follows through a softer spring in plate, so the torso lags and settles.
- Walking is a deliberate ~2.9 m/s with roughly a second of acceleration in armour; sudden stops pitch the torso forward through the balance model.
- Turn rate while attacking or guarding is reduced, dash costs more fatigue and has a recovery window, kicks are slower.
- Fatigue costs were rebalanced around real swing effort (inertia-proportional), recover faster while walking, and reduce handling torque at exhaustion.

### Combat resolution and AI
- Active parries are now probabilistic even with a correct guard — tired defenders and very fast strikes slip through.
- Damage thresholds for trauma, bleeding, fractures and severing were retuned to the new swing speeds so clean hits still cripple.
- Bots telegraph heavy weapons with longer wind-ups, react to the strike itself instead of the pose, sometimes misread swings, and take longer breathers when exhausted.
- Projectiles and thrown weapons were slowed to human throwing speeds; thrusts take longer and drive the body less abruptly.
- Default weapon mouse sensitivity lowered for finer control (`[` / `]` still adjust it).

### Stability fixes
- Fixed pre-existing type errors that broke `npm run check`: missing `cape` in fighter views (capes never rendered), missing `flatDist` import in the renderer, and a missing `dot` import.
- Renamed `useAbility` to `castAbility` and lazy-initialised the match world so `npm run lint` passes cleanly.

### Третья итерация: дуга замаха, follow-through и скорость жеста

Предыдущий проход дал инерцию, но не амплитуду: клинок оставался направленным вперёд, а кисть лишь скользила вбок перед корпусом, поэтому фехтования не ощущалось. Исправлено по модели Half Sword:

- Направление клинка теперь задаётся *вращением* вокруг кисти (yaw/pitch от жеста), а не сдвигом вектора вперёд: полный рез разворачивает остриё на 120–160° от замаха до follow-through. Амплитуда и скорость клинка ограничены инерцией оружия и ходом руки, а не маленькой угловой целью.
- Velocity feed-forward в угловом и ручном контроллерах: непрерывное движение мыши — непрерывно движущаяся цель, клинок ведётся за ней со скоростью жеста. Медленное протягивание клинка даёт слабый удар, широкий взмах — пик кончика 12.9 м/с у полуторного меча (на 0.24 с), 12.0 м/с у арминга, 6.5 м/с у алебарды (на 0.41 с). Замеры — `tools/measure_combat.cjs`.
- Единая swept-мapping для атаки, блока и покоя: отпускание ЛКМ больше не переключает формулу цели скачком; затухающий жест плавно ведёт клинок по дуге возврата, follow-through сохраняется.
- Проникший удар больше не останавливает клинок мёртво (остаётся 50% угловой скорости и 55% скорости кисти — сопротивление плоти, а не стена); кольчуга лучше держит режущий край (порог 58→72 Дж) под выросшие энергии полных рубок.
- Разворот корпуса чуть живее без груза (1.85 рад/с), но в замахе всё так же заперт; боты получили более длинную фазу удара под большую дугу.

### Вторая итерация боевки: измеренная инерция и детерминированное парирование

Цифры ниже измерены инструментами `tools/measure_combat.cjs` / `tools/test_combat_feel.cjs` (новая регрессионная проверка в `npm run check`), а не подобраны на глаз:

- Момент рук снижен до физически читаемого бюджета (~11 Н·м одной рукой, ×1.85 двумя): пик скорости клинка полуторного меча теперь наступает через ~0.17 с замаха, алебарды — через ~0.31 с, кинжала — через ~0.11 с. Разворот алебарды на полном ходу занимает ~1 с; резкие взмахи мыши не дают бесплатного урона.
- Ускорение кисти ограничено массой оружия (рондель ~15 м/с², меч ~12, алебарда ~8): рукоять приходит с задержкой, клинок тянется следом. Короткое оружие ведётся от кисти (меньше ход руки, больше поворот клинка), длинное — корпусом и плечом.
- Укол: длительность по оружию 0.34–0.72 с (инерция), выпад корпусом масштабируется длиной и хватом; копьё пикнет позже кинжала и сильнее.
- Тело: ходьба ~2.35 м/с без груза и ~1.8 м/с в полных латах; разворот — с собственной угловой инерцией (90° в латах > 1 с, в замахе почти запрещён); рывок — импульс 2.7 м/с с восстановлением 1.5 с и платой усталостью по грузу; пинок в латах медленнее.
- Броня калибрована под честные энергии ударов (меч ~40 Дж, алебарда ~85 Дж): резы скользят по кольчуге и латам, уколы берут кольчугу, дробящий удар передаёт импульс сквозь пластину (переломы, сотрясение, выматывание), отсечения возможны только от честной рубки сквозь слабую защиту. Шкала травм, кровотечений, износа доспеха и выбивания оружия пересчитана; попадание заметно шатает тело, очень тяжёлое — сбивает с ног.
- Парирование детерминировано: исход решает точка контакта на вашем клинце (ближе к гарде — сильнее), хват, рука и усталость против импульса атакующего. Слабый блок превращается в связывание клинков и съедает темп атаки вместо «пробития».
- Боты: ветры короче/замах длиннее под тяжёлое оружие, сближение на дистанции удара — шагом, реакция на сам удар (не на замах) раньше; восстановление после атаки учитывает инерцию и усталость.

### Запуск: «Разжигаем горн…»

- Экран выбора героя больше не ждёт загрузки Babylon.js: тяжёлый рендерер подгружается лениво только при старте матча. Если сцена или WebGL недоступны, показывается понятная ошибка с перезапуском вместо бесконечной загрузки; для `/play` добавлен error boundary, а в загрузчике — подсказка при долгой компиляции на dev-сервере. `next.config` разрешает preview-хост Arena (`*.e2b.app`) в dev-режиме.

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
