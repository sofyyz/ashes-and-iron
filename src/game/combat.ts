import { add, clamp, cross, dist, dot, flatDist, len, lerp, mul, norm, rotY, segSeg, sub, v, type V3 } from "./math";
import { ARMOR, WEAPONS, type DamageType, type Material, type WeaponDef, type Zone } from "./data";
import {
  CAPSULES, armHealth, bodyMass, gripWorld, hasWeapon, knockDown, local2world, shieldWorld,
  weaponDef, weaponInertia, weaponLength, type Fighter, type Part,
} from "./fighter";
import { emit, log, onKill, sense, type World } from "./world";

// Energy (J) a committed blow must carry to start penetrating each material.
// Calibrated to the honest energies of the current physics: a full longsword
// cut ≈ 40 J, a half-grip spear thrust ≈ 55–85 J, a halberd cut ≈ 85 J,
// a mace swing ≈ 50 J. Consequences by design:
//  - cuts skate off mail and plate; cloth/leather barely stop a committed edge
//  - thrusts bite mail, and plate only through the gaps (see applyHit)
//  - blunt energy is mostly *transferred* through armour (TRANSFER below):
//    plate stops the edge, not the thump — ribs, wrists and helmets still suffer
const THRESHOLD: Record<Material, Record<DamageType, number>> = {
  none: { cut: 3, pierce: 3, blunt: 3 },
  cloth: { cut: 18, pierce: 14, blunt: 10 },
  leather: { cut: 15, pierce: 16, blunt: 8 },
  mail: { cut: 72, pierce: 36, blunt: 12 },
  plate: { cut: 175, pierce: 98, blunt: 20 },
};
const TRANSFER: Record<Material, number> = { none: 1, cloth: 0.8, leather: 0.85, mail: 0.72, plate: 0.52 };
const ZONE_NAMES: Record<Zone, string> = { head: "голову", torso: "корпус", arms: "руку", hands: "кисть", legs: "ногу" };

export const PART_NAMES: Record<Part, string> = {
  head: "Голова", torso: "Корпус", lArm: "Левая рука", rArm: "Правая рука", lLeg: "Левая нога", rLeg: "Правая нога",
};

export const isEnemy = (a: Fighter, b: Fighter) => a.id !== b.id && a.team !== b.team;

export interface HitInfo {
  energy: number;
  type: DamageType;
  capsule: number;
  t: number; // position along the capsule
  point: V3;
  dir: V3; // direction of travel
  incidence: number; // 1 = square on, 0 = glancing
  attacker: Fighter | null;
  weapon: WeaponDef;
  fire?: boolean;
}

export interface HitResult {
  penetrated: number;
  zone: Zone;
  material: Material;
}

export function applyHit(world: World, target: Fighter, hit: HitInfo): HitResult {
  const [, , , part] = CAPSULES[hit.capsule];
  let zone: Zone = part === "head" ? "head" : part === "torso" ? "torso" : part.endsWith("Arm") ? "arms" : "legs";
  if ((hit.capsule === 4 || hit.capsule === 6) && hit.t > 0.75) zone = "hands";

  const piece = target.armor[zone];
  let material: Material = piece ? ARMOR[piece.id].material : "none";
  // Joints, armpits, throat and face are not covered by rigid armour.
  const gap =
    piece !== null &&
    ((hit.capsule === 2 && hit.t > 0.55) ||
      ((hit.capsule === 3 || hit.capsule === 5) && hit.t > 0.82) ||
      ((hit.capsule === 4 || hit.capsule === 6) && hit.t < 0.14) ||
      ((hit.capsule === 7 || hit.capsule === 9) && hit.t > 0.86) ||
      (piece.id === "kettle" && hit.capsule === 0 && hit.t < 0.45));
  if (gap && material === "plate") material = hit.type === "pierce" ? "cloth" : "mail";

  const angle = 0.35 + 0.65 * hit.incidence;
  const E = hit.energy * angle;
  const cond = piece ? 0.4 + 0.6 * piece.cond : 1;
  const th = THRESHOLD[material][hit.type] * cond;
  const attackerStats = hit.attacker?.stats;

  let pen: number;
  let concussive = 0;
  if (hit.type === "blunt") {
    // Blunt force does not "penetrate" — it is transmitted. Only a small
    // share is absorbed by the material itself (th·0.45); the rest arrives
    // in the limb/ribs/head behind the armour, scaled by TRANSFER.
    pen = Math.max(0, E * TRANSFER[material] - th * 0.45);
    concussive = pen * 0.35;
  } else {
    pen = Math.max(0, E * (hit.type === "pierce" ? attackerStats?.pierce ?? 1 : 1) - th);
    concussive = Math.max(0, E * (material === "mail" || material === "plate" ? 0.12 : 0) - 3);
  }

  if (piece) {
    const wear = (hit.energy / (material === "plate" ? 1500 : 700)) * (attackerStats?.armorBreak ?? 1) * (hit.type === "blunt" ? 1.5 : 1);
    piece.cond -= wear;
    if (piece.cond <= 0) {
      target.armor[zone] = null;
      log(world, `Доспех разрушен: ${ARMOR[piece.id].name} (${target.name})`);
      emit(world, "metalbreak", hit.point, hit.dir);
    }
  }

  const inj = target.injuries[part];
  const headMul = part === "head" ? 1.7 : part === "torso" ? 1 : 0.9;
  const scaleResist = target.kind === "bell" ? 4.5 : 1;
  const trauma = ((hit.type === "cut" ? pen / 95 : hit.type === "pierce" ? pen / 78 : pen / 115) + concussive / 260) * headMul / scaleResist;
  inj.trauma += trauma;
  if (hit.type !== "blunt" && pen > 0) {
    const limb = part === "head" || part === "torso" ? 1 : 0.65;
    inj.bleed += ((pen / 120) * (hit.type === "pierce" ? 0.022 : 0.016) * limb) / scaleResist;
  }

  if (part === "head") {
    target.consciousness -= (E * TRANSFER[material] * (hit.type === "blunt" ? 1 : 0.55)) / 210 / scaleResist;
  }
  if (part === "torso") target.fatigue = clamp(target.fatigue + (E * TRANSFER[material]) / 650, 0, 1);

  const limbPart = part !== "head" && part !== "torso";
  if (limbPart && !inj.fracture && hit.type === "blunt" && pen > 34 && target.kind !== "bell") {
    inj.fracture = true;
    emit(world, "crack", hit.point, hit.dir);
    log(world, `Перелом: ${PART_NAMES[part].toLowerCase()} (${target.name})`);
  }

  // Dismemberment depends on the physics of the blow, not on accumulated damage alone.
  // Only a truly committed cut through a poorly protected limb/head severs:
  // a halberd or axe through cloth/bare flesh, never through plate.
  const severAt = (part === "head" ? 62 : part.endsWith("Arm") ? 44 : 58) * (hit.attacker?.flags.has("executioner") ? 0.72 : 1);
  if (part !== "torso" && !inj.severed && hit.type === "cut" && hit.weapon.edge >= 0.6 && material !== "plate" && pen > severAt && hit.incidence > 0.45 && target.kind !== "bell" && target.kind !== "hound") {
    inj.severed = true;
    inj.bleed += part === "head" ? 0.2 : 0.035;
    const free = part === "head" ? [3] : part === "lArm" ? [5, 6] : part === "rArm" ? [8, 9] : part === "lLeg" ? [11, 12] : [14, 15];
    for (const i of free) {
      const p = target.parts[i];
      p.free = true;
      p.prev = { ...p.p };
      p.vel = add(mul(hit.dir, 2.5), v(0, 2.2, 0));
    }
    emit(world, "sever", hit.point, hit.dir);
    log(world, `${target.name} теряет: ${PART_NAMES[part].toLowerCase()}`);
    if (part === "rArm") dropWeapon(world, target, mul(hit.dir, 2));
    if (part === "lArm") target.shield = null;
  }

  // Heavy blows to the hand or arm can knock the weapon loose.
  if ((part === "rArm" || (part === "lArm" && weaponDef(target).twoHanded)) && !inj.severed) {
    const gripPower = target.stats.grip * (zone === "hands" ? 46 : 78);
    if (pen + concussive * 2 > gripPower) disarm(world, target, mul(hit.dir, 3));
  }

  target.lastHitBy = hit.attacker?.id ?? target.lastHitBy;

  if (pen > 0) {
    emit(world, "blood", hit.point, hit.dir, clamp(pen / 80, 0.4, 2));
  } else {
    emit(world, material === "plate" || material === "mail" ? "clang" : "thud", hit.point, hit.dir);
  }

  if (hit.attacker && hit.attacker.id === world.controlledId) {
    if (pen > 60) sense(world, `Тяжёлое попадание в ${ZONE_NAMES[zone]}!`);
    else if (pen > 0) sense(world, `Вы ранили противника в ${ZONE_NAMES[zone]}.`);
    else sense(world, material === "plate" ? "Клинок скользнул по латам." : "Защита выдержала.");
  }
  if (target.id === world.controlledId && pen > 0) {
    sense(world, gap ? "Удар нашёл щель в доспехе!" : `Вас ранили в ${ZONE_NAMES[zone]}.`);
    world.hurtFlash = clamp(world.hurtFlash + pen / 120, 0, 1);
  }

  checkDeath(world, target);
  if (target.alive && target.consciousness < 0.28 && target.ragdoll <= 0) {
    knockDown(target, 3.2, mul(hit.dir, 1.5));
    log(world, `${target.name} теряет сознание`);
  }
  return { penetrated: pen, zone, material };
}

export function checkDeath(world: World, f: Fighter) {
  if (!f.alive) return;
  const head = f.injuries.head;
  const torso = f.injuries.torso;
  let cause = "";
  if (head.severed) cause = "обезглавлен";
  else if (head.trauma >= 1.5) cause = "травма головы";
  else if (torso.trauma >= 1.6) cause = "смертельная рана";
  else if (f.blood <= 0.5) cause = "кровопотеря";
  if (!cause) return;
  if (f.flags.has("undying") && !f.usedUndying && !head.severed) {
    f.usedUndying = true;
    head.trauma = Math.min(head.trauma, 1);
    torso.trauma = Math.min(torso.trauma, 1);
    f.blood = Math.max(f.blood, 0.65);
    for (const i of Object.values(f.injuries)) i.bleed *= 0.2;
    log(world, `${f.name} отказывается умирать`);
    return;
  }
  onKill(world, f, cause);
}

/** A weapon that was just drawn or picked up is held tight for a few seconds. */
function disarm(world: World, f: Fighter, impulse: V3) {
  if ((f.hitCooldown.get(-700) ?? 0) > world.time) return;
  f.hitCooldown.set(-700, world.time + 7);
  dropWeapon(world, f, impulse);
}

export function dropWeapon(world: World, f: Fighter, impulse: V3) {
  if (!hasWeapon(f) || f.kind === "hound" || f.kind === "bell") return;
  const grip = gripWorld(f);
  world.drops.push({
    id: world.nextId++, weapon: f.weapon.id, broken: f.weapon.broken, integrity: f.weapon.integrity,
    pos: { ...grip }, vel: add(impulse, v(0, 2, 0)), dir: rotY(f.weapon.dir, f.yaw), age: 0, owner: f.id,
  });
  f.weapon.id = "";
  f.weapon.stuck = null;
  f.weapon.fire = 0;
  if (f.alive) {
    log(world, `${f.name} роняет оружие`);
    if (f.id === world.controlledId) sense(world, "Оружие выбито! Подберите (G) или достаньте запасное (X).");
  }
}

function damageShield(world: World, target: Fighter, amount: number, point: V3, dir: V3) {
  if (!target.shield) return;
  target.shield.hp -= amount;
  emit(world, "wood", point, dir);
  if (target.shield.hp <= 0) {
    target.shield = null;
    emit(world, "shieldbreak", point, dir);
    target.leanVel = add(target.leanVel, mul(v(dir.x, 0, dir.z), 1.2));
    log(world, `Щит разлетается в щепки (${target.name})`);
    if (target.id === world.controlledId) sense(world, "Ваш щит расколот!");
    // any weapon lodged in it comes free
    for (const f of world.fighters) if (f.weapon.stuck?.targetId === target.id && f.weapon.stuck.where === "shield") f.weapon.stuck = null;
  }
}

function lodge(world: World, a: Fighter, b: Fighter, where: "shield" | "body", point: V3, depth: number) {
  a.weapon.stuck = { targetId: b.id, where, local: sub(point, b.pos), depth: clamp(depth, 0.25, 1), pull: 0, time: 0 };
  a.weapon.omega = v();
  emit(world, "stuck", point, v(0, 1, 0));
  log(world, `${WEAPONS[a.weapon.id].name} застревает ${where === "shield" ? "в щите" : "в теле"} (${b.name})`);
  if (a.id === world.controlledId) sense(world, "Оружие застряло! Пятьтесь (S) и дёргайте мышью.");
}

interface Sample {
  grip: V3;
  tip: V3;
  vGrip: V3;
  vTip: V3;
}

const flat = (a: V3) => v(a.x, 0, a.z);

export function combatStep(world: World, dt: number) {
  const samples = new Map<number, Sample>();
  for (const f of world.fighters) {
    if (!f.alive || !hasWeapon(f) || f.kind === "hound") continue;
    const grip = gripWorld(f);
    const tip = add(grip, mul(rotY(f.weapon.dir, f.yaw), weaponLength(f)));
    // teleports, re-draws and grip changes must not register as impossibly fast swings
    const reach = weaponLength(f);
    const fresh = f.buffs.sampled !== world.steps - 1 || Math.abs((f.buffs.reach ?? 0) - reach) > 0.01;
    f.buffs.sampled = world.steps;
    f.buffs.reach = reach;
    samples.set(f.id, {
      grip, tip,
      vGrip: fresh ? v() : mul(sub(grip, f.prevGrip), 1 / dt),
      vTip: fresh ? v() : mul(sub(tip, f.prevTip), 1 / dt),
    });
    f.prevGrip = grip;
    f.prevTip = tip;
  }

  const armed = world.fighters.filter((f) => samples.has(f.id) && f.ragdoll <= 0);
  for (let i = 0; i < armed.length; i++) {
    for (let j = i + 1; j < armed.length; j++) {
      if (flatDist(armed[i].pos, armed[j].pos) < 4.6) clash(world, armed[i], armed[j], samples);
    }
  }

  for (const a of armed) {
    const s = samples.get(a.id)!;
    if (a.weapon.stuck) continue;
    const def = weaponDef(a);
    for (const b of world.fighters) {
      if (!isEnemy(a, b) || !b.alive || flatDist(a.pos, b.pos) > 4.5) continue;
      if ((a.hitCooldown.get(b.id) ?? 0) > world.time) continue;
      if (hitShield(world, a, b, s, def)) continue;
      hitBody(world, a, b, s, def, dt);
    }
    hitRelic(world, a, s, def);
  }
}

function hitShield(world: World, a: Fighter, b: Fighter, s: Sample, def: WeaponDef): boolean {
  const sh = shieldWorld(b);
  if (!sh) return false;
  for (let k = 0; k <= 8; k++) {
    const u = 0.15 + (k / 8) * 0.85;
    const p = lerp(s.grip, s.tip, u);
    const rel = sub(p, sh.c);
    const d = dot(rel, sh.n);
    if (Math.abs(d) > 0.09) continue;
    const radial = len(sub(rel, mul(sh.n, d)));
    if (radial > sh.r) continue;
    const vel = sub(lerp(s.vGrip, s.vTip, u), b.vel);
    const speed = len(vel);
    if (dot(vel, sh.n) > 0 || speed < 1.6) continue;
    const dir = norm(vel);
    const energy = 0.5 * (def.mass * (0.5 + 0.5 * def.com) + 0.25) * speed * speed * a.stats.strength;
    a.hitCooldown.set(b.id, world.time + 0.38);
    damageShield(world, b, energy * def.shieldDamage * a.stats.armorBreak, p, dir);
    b.leanVel = add(b.leanVel, mul(flat(dir), (def.mass * speed * 1.8) / bodyMass(b) / b.stats.balance));
    b.fatigue = clamp(b.fatigue + energy / 2500, 0, 1);
    if (b.shield && energy * def.bite > (a.flags.has("livingblade") ? 110 : 38)) {
      lodge(world, a, b, "shield", p, (energy * def.bite) / 220);
    } else {
      a.weapon.omega = mul(a.weapon.omega, -0.35);
      a.weapon.handVel = mul(a.weapon.handVel, -0.3);
    }
    return true;
  }
  return false;
}

function hitBody(world: World, a: Fighter, b: Fighter, s: Sample, def: WeaponDef, dt: number) {
  const axis = norm(sub(s.tip, s.grip));
  const start = lerp(s.grip, s.tip, 0.12);
  let best: { cap: number; u: number; t: number; c2: V3; depth: number } | null = null;
  for (let c = 0; c < CAPSULES.length; c++) {
    const [i, j, r, part] = CAPSULES[c];
    if (b.injuries[part].severed) continue;
    const res = segSeg(start, s.tip, b.parts[i].p, b.parts[j].p);
    const depth = r * b.scale + 0.025 - res.d;
    if (depth > 0 && (!best || depth > best.depth)) best = { cap: c, u: 0.12 + res.s * 0.88, t: res.t, c2: res.c2, depth };
  }
  if (!best) return;
  const [i, j] = CAPSULES[best.cap];
  const bi = b.parts[i];
  const bj = b.parts[j];
  const targetVel = mul(sub(lerp(bi.p, bj.p, best.t), lerp(bi.prev, bj.prev, best.t)), 1 / Math.max(dt, 1 / 120));
  const weaponVel = lerp(s.vGrip, s.vTip, best.u);
  const rel = sub(weaponVel, len(targetVel) > 12 ? b.vel : targetVel);
  const speed = Math.min(len(rel), 22);
  const dir = norm(rel);
  const point = lerp(s.grip, s.tip, best.u);

  const prevPoint = lerp(sub(s.grip, mul(s.vGrip, dt * 2)), sub(s.tip, mul(s.vTip, dt * 2)), best.u);
  const normal = norm(sub(prevPoint, best.c2));
  const incidence = clamp(-dot(dir, normal), 0, 1);

  const axial = dot(dir, axis);
  const thrusting = axial > 0.62 && def.point > 0.2;
  if (speed < (thrusting ? 3.0 : 2.2) || dot(dir, normal) > 0.35) {
    // slow contact only pushes
    const push = mul(normal, -0.6 * dt * 60 * best.depth);
    bi.vel = add(bi.vel, mul(push, 8));
    bj.vel = add(bj.vel, mul(push, 8));
    return;
  }

  const onHead = def.head < 0.3 ? best.u > 0.3 : best.u >= def.head - 0.1;
  const sweet = def.head < 0.3 ? 1 - Math.max(0, Math.abs(best.u - 0.74) - 0.14) : 1;
  const grip = def.halfGrip ? a.input.grip : "normal";
  let type: DamageType;
  let quality: number;
  if (thrusting) {
    type = "pierce";
    quality = def.point * 2.3 * (grip === "half" ? 1.45 : 1);
  } else if (def.edge > 0 && onHead && !a.weapon.broken) {
    type = "cut";
    quality = def.edge * sweet * (grip === "half" ? 0.5 : 1);
  } else {
    type = "blunt";
    quality = onHead ? Math.max(def.blunt, 0.4) : 0.4;
  }
  const mEff = def.mass * (0.45 + 0.55 * def.com) + 0.3;
  const energy = 0.5 * mEff * speed * speed * quality * (0.55 + 0.45 * a.stats.strength) * (grip === "long" ? 1.12 : 1);

  if (energy < 7) return; // a mere touch is not a blow
  a.hitCooldown.set(b.id, world.time + 0.5);
  const res = applyHit(world, b, { energy, type, capsule: best.cap, t: best.t, point, dir, incidence, attacker: a, weapon: def });

  if (a.weapon.fire > 0 || a.flags.has("emberblood")) {
    const inj = b.injuries[CAPSULES[best.cap][3]];
    inj.trauma += (0.1 * a.stats.magic * (a.relics.includes("ember") ? 1.5 : 1)) / (b.kind === "bell" ? 4 : 1);
    b.fatigue = clamp(b.fatigue + 0.08, 0, 1);
    emit(world, "flame", point, dir);
    checkDeath(world, b);
  }

  const J = mEff * speed * (def.blunt > 1 || def.id === "bell" ? 1.7 : 1);
  bi.vel = add(bi.vel, mul(dir, J / 9));
  bj.vel = add(bj.vel, mul(dir, J / 9));
  // A solid hit must visibly stagger the body: the lean impulse is tuned so
  // a committed longsword cut rocks a knight (~0.15 lean), a halberd or mace
  // blow drives almost anyone backward, and only a truly massive hit on a
  // light, tired fighter puts him on the ground (shove > 2.4 below).
  const shove = (J * 9) / bodyMass(b) / (b.stats.balance * (b.buffs.root > 0 ? 3 : 1));
  b.leanVel = add(b.leanVel, mul(flat(dir), shove));
  if (shove > 2.4 && b.alive) {
    knockDown(b, 1.8, mul(flat(dir), 2.5));
    log(world, `${b.name} сбит с ног`);
  }

  if (res.penetrated > 0) {
    // Follow-through: a blade that bites keeps travelling past the target
    // (dragged by the cut), it does not stop dead on the surface. Only a
    // lodged blade (below) or a clang off armour (else branch) kills it.
    a.weapon.omega = mul(a.weapon.omega, 0.5);
    a.weapon.handVel = mul(a.weapon.handVel, 0.55);
    const bite = res.penetrated * def.bite * (thrusting ? 1 : 0.8);
    if (b.alive && bite > (a.flags.has("livingblade") ? 115 : 48) && !b.injuries[CAPSULES[best.cap][3]].severed) {
      lodge(world, a, b, "body", point, bite / 190);
    }
  } else {
    a.weapon.omega = mul(a.weapon.omega, -0.3);
    a.weapon.handVel = mul(a.weapon.handVel, -0.2);
  }
}

function clash(world: World, a: Fighter, b: Fighter, samples: Map<number, Sample>) {
  const sa = samples.get(a.id)!;
  const sb = samples.get(b.id)!;
  const res = segSeg(sa.grip, sa.tip, sb.grip, sb.tip);
  if (res.d > (a.kind === "bell" || b.kind === "bell" ? 0.22 : 0.075)) return;
  const va = lerp(sa.vGrip, sa.vTip, res.s);
  const vb = lerp(sb.vGrip, sb.vTip, res.t);
  const rel = sub(va, vb);
  const speed = Math.min(len(rel), 25);
  if (speed < 0.7) return;
  const n = norm(rel);
  const da = weaponDef(a);
  const db = weaponDef(b);
  const eff = (d: WeaponDef) => d.mass * (0.4 + 0.6 * d.com) + 0.2;
  const mu = (eff(da) * eff(db)) / (eff(da) + eff(db));
  const J = mu * speed * 1.25;

  const bounce = (f: Fighter, def: WeaponDef, s: Sample, contact: V3, sign: number) => {
    const r = sub(contact, s.grip);
    const I = weaponInertia(def, def.halfGrip ? f.input.grip : "normal", f.weapon.broken) + 0.12;
    const power = f.stats.grip * (def.twoHanded && !f.shield ? 1.4 : 1) * (f.input.guard ? 1.35 : 1);
    const dw = mul(cross(r, mul(n, sign * J)), 1 / I / power);
    const lw = rotY(dw, -f.yaw);
    f.weapon.omega = add(mul(f.weapon.omega, 0.35), mul(lw, 0.7));
    f.weapon.handVel = add(f.weapon.handVel, mul(rotY(n, -f.yaw), (sign * J * 0.09) / power));
    f.weapon.dir = norm(add(f.weapon.dir, mul(rotY(n, -f.yaw), sign * 0.035)));
    f.fatigue = clamp(f.fatigue + J * 0.0016, 0, 1);
  };
  const key = -b.id;
  const cooled = (a.hitCooldown.get(key) ?? 0) <= world.time;
  bounce(a, da, sa, res.c1, -1);
  bounce(b, db, sb, res.c2, 1);
  if (!cooled) return;
  a.hitCooldown.set(key, world.time + 0.18);
  if (speed < 2) return;
  emit(world, "spark", res.c1, n, clamp(speed / 8, 0.4, 2));
  a.noise = Math.max(a.noise, 0.8);

  // Decide who delivered the bind from the closing velocity along the contact normal,
  // not from absolute world speed. The old comparison of |va| and |vb| incorrectly made
  // a fast-moving defender look like the attacker even when their blade was retreating.
  let aFaster: boolean;
  if (res.d > 0.018) {
    const contactNormal = norm(sub(res.c2, res.c1));
    const closingA = dot(sub(va, vb), contactNormal);
    aFaster = closingA >= 0;
  } else {
    // At an exact intersection the separation normal is undefined. Compare blade motion
    // relative to each fighter's own body so forward footwork is not mistaken for a cut.
    aFaster = len(sub(va, a.vel)) >= len(sub(vb, b.vel));
  }
  const [striker, receiver, sd, rd] = aFaster ? [a, b, da, db] : [b, a, db, da];
  const power = receiver.stats.grip * receiver.stats.strength * Math.max(0.2, armHealth(receiver, "rArm")) * (rd.twoHanded && !receiver.shield ? 1.5 : 1) * (1 - receiver.fatigue * 0.55) * (receiver.input.guard ? 1.35 : 1);

  // A sword-on-sword contact becomes a true active parry when the defender is holding
  // a guard line. The outcome is *deterministic physics*, not a dice roll: the
  // striker's impulse J is compared against the defender's leverage. Contact near
  // the defender's hilt is strong (short lever for the attacker, long for the
  // defender); contact near the defender's tip, tired arms or a one-handed grip
  // let the blow crash through or merely bind. A bound attack is eaten — the
  // striker's weapon is slowed and cannot instantly follow through into the body.
  let deflected = false;
  if (receiver.input.guard && striker.team !== receiver.team) {
    const toAttacker = norm(flat(sub(striker.pos, receiver.pos)));
    const facing = rotY(v(0, 0, 1), receiver.yaw);
    const guardDir = norm(rotY(receiver.weapon.dir, receiver.yaw));
    // The attacker must be in the defender's forward fencing arc, and the real blade
    // contact must be controlled by a stable hand. This avoids parries from behind or
    // while the defender is wildly flailing the weapon.
    const guardFacesThreat = dot(flat(facing), toAttacker) > -0.12 && dot(flat(guardDir), toAttacker) > -0.28;
    const stableHands = len(receiver.weapon.handVel) < 6 && len(receiver.weapon.omega) < 9;
    if (guardFacesThreat && stableHands) {
      const contactU = clamp(aFaster ? res.t : res.s, 0, 1); // 0 at receiver's grip, 1 at tip
      const leverage = Math.max(0.45, 1.35 - contactU * 0.8);
      const parryImpulse = 3.6 * power * leverage;
      if (J < parryImpulse) {
        deflected = true;
        striker.weapon.omega = mul(striker.weapon.omega, -0.52);
        striker.weapon.handVel = mul(striker.weapon.handVel, -0.58);
        receiver.weapon.omega = mul(receiver.weapon.omega, 0.24);
        receiver.weapon.handVel = mul(receiver.weapon.handVel, 0.22);
        receiver.fatigue = clamp(receiver.fatigue + J * 0.0009, 0, 1);
        striker.fatigue = clamp(striker.fatigue + J * 0.0016, 0, 1);
        striker.hitCooldown.set(receiver.id, world.time + 0.3);
        emit(world, "spark", res.c1, n, clamp(speed / 6, 0.65, 2.2));
        if (receiver.id === world.controlledId) sense(world, "Клинок встретил удар — блок принят.");
        if (striker.id === world.controlledId) sense(world, "Ваш удар отведён оружием противника.");
        log(world, `${receiver.name} принимает удар в стойку`);
      } else if (J < parryImpulse * 1.7) {
        // Bind: neither blade wins. Both weapons are dragged down and the
        // attack does not reach the body this beat — push, slide, disengage.
        striker.weapon.omega = mul(striker.weapon.omega, 0.18);
        striker.weapon.handVel = mul(striker.weapon.handVel, 0.3);
        receiver.weapon.omega = mul(receiver.weapon.omega, 0.4);
        striker.hitCooldown.set(receiver.id, world.time + 0.28);
        receiver.fatigue = clamp(receiver.fatigue + J * 0.0012, 0, 1);
        striker.fatigue = clamp(striker.fatigue + J * 0.0012, 0, 1);
        emit(world, "spark", res.c1, n, clamp(speed / 8, 0.4, 1.4));
        if (receiver.id === world.controlledId) sense(world, "Клинки связались — удар не прошёл, но руки трясёт.");
        if (striker.id === world.controlledId) sense(world, "Ваш клинок связан оружием противника.");
      }
    }
  }

  // An overwhelming blow that was not parried can tear the weapon loose —
  // but only a truly one-sided impulse against weak, tired hands.
  if (!deflected && J > 11 * Math.max(0.55, power) && speed > 5 && striker.team !== receiver.team) {
    disarm(world, receiver, mul(n, aFaster ? 3 : -3));
    return;
  }

  if (!receiver.flags.has("livingblade") && speed > 6) {
    receiver.weapon.integrity -= (J * speed * sd.blunt) / (rd.sturdiness * 1900);
    if (receiver.weapon.integrity <= 0 && !receiver.weapon.broken && receiver.kind !== "bell") {
      receiver.weapon.broken = true;
      emit(world, "metalbreak", aFaster ? res.c2 : res.c1, n);
      log(world, `${rd.name} ломается (${receiver.name})`);
      if (receiver.id === world.controlledId) sense(world, "Ваше оружие сломано! Возьмите запасное (X).");
    }
  }
}

function hitRelic(world: World, a: Fighter, s: Sample, def: WeaponDef) {
  if (a.team > 1) return;
  for (const relic of world.relics) {
    if (relic.team === a.team || relic.integrity <= 0) continue;
    if (dist(s.tip, v(relic.pos.x, clamp(s.tip.y, 0.3, 2.3), relic.pos.z)) > 0.65) continue;
    const speed = len(s.vTip);
    if (speed < 3 || (a.hitCooldown.get(-9000 - relic.team) ?? 0) > world.time) continue;
    a.hitCooldown.set(-9000 - relic.team, world.time + 0.45);
    a.weapon.omega = mul(a.weapon.omega, -0.4);
    if (world.barrier[relic.team]) {
      emit(world, "barrier", s.tip, norm(s.vTip));
      if (a.id === world.controlledId) sense(world, "Барьер держится. Захватите два святилища из трёх.");
      continue;
    }
    relic.integrity = Math.max(0, relic.integrity - Math.min(60, (speed * speed * def.mass) / 9));
    emit(world, "spark", s.tip, norm(s.vTip), 2);
  }
}

/** Keep lodged blades pinned and handle wrenching them free. */
export function updateStuck(world: World, f: Fighter, dt: number, mouseWork: number) {
  const st = f.weapon.stuck;
  if (!st) return;
  const target = world.fighters.find((o) => o.id === st.targetId);
  const release = () => (f.weapon.stuck = null);
  if (!target || !f.alive || (st.where === "shield" && !target.shield)) return void release();
  st.time += dt;
  const anchor = add(target.pos, st.local);
  const grip = local2world(f, f.weapon.hand);
  const toward = sub(anchor, grip);
  const d = len(toward);
  if (d > weaponLength(f) + 0.9) {
    sense(world, "Оружие осталось в противнике!");
    dropWeapon(world, f, v());
    return;
  }
  f.weapon.dir = norm(rotY(toward, -f.yaw));
  f.weapon.omega = v();
  const backward = f.input.mz < -0.1 ? 0.75 : 0;
  const stretched = Math.max(0, d - weaponLength(f)) * 3;
  st.pull += (backward + stretched + mouseWork * 1.4) * f.stats.strength * (1 - f.fatigue * 0.4) * dt;
  if (backward > 0 || stretched > 0) {
    const drag = norm(flat(sub(f.pos, target.pos)));
    target.leanVel = add(target.leanVel, mul(drag, (2.6 * dt) / target.stats.balance));
    f.fatigue = clamp(f.fatigue + dt * 0.05, 0, 1);
    if (st.where === "shield" && target.shield) target.shield.off.x -= dt * 0.8;
  }
  if (st.pull > st.depth * 0.8 || st.time > 6) {
    release();
    f.hitCooldown.set(target.id, world.time + 0.5);
    emit(world, st.where === "shield" ? "wood" : "blood", anchor, norm(mul(toward, -1)));
    if (st.where === "body") target.injuries.torso.bleed += 0.006;
    f.weapon.handVel = mul(norm(rotY(toward, -f.yaw)), -1.5);
    if (f.id === world.controlledId) sense(world, "Оружие освобождено.");
  }
}
