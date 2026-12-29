import { add, clamp, cross, dot, len, mul, norm, rotY, sub, v, type V3 } from "./math";
import { ARMOR, HEROES, TREE, WEAPONS, type Stats, type WeaponDef, type Zone } from "./data";

export type Kind = "hero" | "hollow" | "hound" | "bell" | "graveknight";
export type Part = "head" | "torso" | "lArm" | "rArm" | "lLeg" | "rLeg";
export type Stance = "high" | "mid" | "low" | "hang";
export type Grip = "normal" | "half" | "long";

export const STANCES: Stance[] = ["high", "mid", "low", "hang"];
export const STANCE_NAMES: Record<Stance, string> = { high: "Верхняя · Vom Tag", mid: "Длинное острие · Langort", low: "Нижняя · Alber", hang: "Бычьи рога · Ochs" };
export const GRIP_NAMES: Record<Grip, string> = { normal: "Обычный хват", half: "Полухват", long: "Дальний хват" };

export interface Input {
  mx: number; // strafe (right +)
  mz: number; // forward +
  yaw: number;
  aimX: number;
  aimY: number;
  attack: boolean;
  guard: boolean;
  thrust: boolean;
  kick: boolean;
  dash: boolean;
  stance: Stance;
  grip: Grip;
}

export const emptyInput = (yaw = 0): Input => ({
  mx: 0, mz: 0, yaw, aimX: 0, aimY: 0, attack: false, guard: false,
  thrust: false, kick: false, dash: false, stance: "mid", grip: "normal",
});

export interface Particle {
  p: V3;
  prev: V3;
  off: V3;
  vel: V3;
  free: boolean;
}

export interface Injury {
  trauma: number;
  bleed: number;
  fracture: boolean;
  severed: boolean;
}

export interface ArmorPiece {
  id: string;
  cond: number;
}

export interface Stuck {
  targetId: number;
  where: "shield" | "body";
  local: V3; // position relative to the target root (target space)
  depth: number;
  pull: number;
  time: number;
}

export interface WeaponState {
  id: string;
  hand: V3;
  handVel: V3;
  dir: V3;
  omega: V3;
  integrity: number;
  broken: boolean;
  fire: number;
  stuck: Stuck | null;
}

export const PARTS: Part[] = ["head", "torso", "lArm", "rArm", "lLeg", "rLeg"];

/** [particleA, particleB, radius, part] */
export const CAPSULES: [number, number, number, Part][] = [
  [2, 3, 0.12, "head"],
  [0, 1, 0.17, "torso"],
  [1, 2, 0.14, "torso"],
  [4, 5, 0.07, "lArm"],
  [5, 6, 0.06, "lArm"],
  [7, 8, 0.07, "rArm"],
  [8, 9, 0.06, "rArm"],
  [10, 11, 0.095, "lLeg"],
  [11, 12, 0.075, "lLeg"],
  [13, 14, 0.095, "rLeg"],
  [14, 15, 0.075, "rLeg"],
];

const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [1, 4], [1, 7], [2, 4], [2, 7], [4, 7], [4, 5], [5, 6], [7, 8], [8, 9],
  [0, 10], [0, 13], [10, 13], [10, 11], [11, 12], [13, 14], [14, 15], [0, 4], [0, 7], [1, 3],
];

export interface Fighter {
  id: number;
  name: string;
  team: number;
  kind: Kind;
  heroId: string;
  scale: number;
  pos: V3;
  vel: V3;
  yaw: number;
  lean: V3;
  leanVel: V3;
  parts: Particle[];
  rest: number[];
  weapon: WeaponState;
  secondary: string | null;
  shield: { hp: number; max: number; off: V3 } | null;
  armor: Record<Zone, ArmorPiece | null>;
  injuries: Record<Part, Injury>;
  blood: number;
  consciousness: number;
  fatigue: number;
  alive: boolean;
  deadTime: number;
  ragdoll: number; // seconds remaining on the ground
  getUp: number; // 0..1 muscle ramp
  gait: number;
  stats: Stats;
  nodes: Set<string>;
  flags: Set<string>;
  input: Input;
  prevDash: boolean;
  prevKick: boolean;
  prevThrust: boolean;
  thrustT: number;
  kickT: number;
  cooldowns: Record<string, number>;
  buffs: Record<string, number>;
  ash: number;
  iron: number;
  xp: number;
  level: number;
  points: number;
  relics: string[];
  kills: number;
  deaths: number;
  isDouble: boolean;
  ownerId: number;
  home: V3;
  lastHitBy: number;
  noise: number;
  usedUndying: boolean;
  hitCooldown: Map<number, number>;
  prevTip: V3;
  prevGrip: V3;
}

export function baseStats(): Stats {
  return { strength: 1, control: 1, balance: 1, speed: 1, fatigue: 1, recovery: 1, carry: 0, bleed: 1, pierce: 1, armorBreak: 1, magic: 1, grip: 1, dash: 1 };
}

export function recomputeStats(f: Fighter) {
  const s = baseStats();
  const h = HEROES[f.heroId];
  if (h) {
    s.strength = h.strength;
    s.balance = h.balance;
    s.speed = h.speed;
  }
  f.flags = new Set();
  for (const n of TREE) {
    if (!f.nodes.has(n.id)) continue;
    if (n.flag) f.flags.add(n.flag);
    for (const [k, val] of Object.entries(n.mods ?? {})) s[k as keyof Stats] += val as number;
  }
  if (f.isDouble) {
    const m = f.relics.includes("mirror") ? 0.95 : 0.82;
    s.strength *= m;
    s.balance *= m;
    s.grip *= m;
  }
  if (f.relics.includes("bloodstone")) s.bleed *= 0.6;
  f.stats = s;
}

export function armorMass(f: Fighter) {
  let m = 0;
  for (const piece of Object.values(f.armor)) if (piece) m += ARMOR[piece.id].mass;
  return m;
}

export function bodyMass(f: Fighter) {
  return (78 + armorMass(f)) * f.scale * f.scale;
}

export const weaponDef = (f: Fighter): WeaponDef => WEAPONS[f.weapon.id] ?? WEAPONS.dagger;
export const hasWeapon = (f: Fighter) => f.weapon.id !== "";

/**
 * Effective blade length beyond the grip for a given grip / broken state.
 * Half-grip shortens the lever, long grip lengthens it — the same factors
 * weaponLength() applies, exposed here in unscaled metres for physics.
 */
export function effectiveWeaponLength(def: WeaponDef, grip: Grip, broken = false): number {
  let l = def.length * (broken ? 0.45 : 1);
  if (def.halfGrip && grip === "half") l *= 0.62;
  if (def.halfGrip && grip === "long") l *= 1.1;
  return l;
}

/**
 * Moment of inertia of the weapon about the grip, kg·m².
 * Modelled as a tapered rod whose mass is concentrated toward the centre
 * of mass: I ≈ m·L²·(0.18 + 0.35·com) + hand. A dagger (short, com near
 * the grip) is an order of magnitude easier to flick than a halberd
 * (long, head-heavy) — this single number drives wind-up time, peak
 * angular speed, fatigue cost and how much momentum a swing carries.
 */
export function weaponInertia(def: WeaponDef, grip: Grip = "normal", broken = false): number {
  const L = effectiveWeaponLength(def, grip, broken);
  return def.mass * L * L * (0.18 + 0.35 * def.com) + 0.04;
}

/** Human-readable heft 0..1 for HUD/tests: 0 = dagger, 1 = bell. */
export function weaponHeft(def: WeaponDef, grip: Grip = "normal"): number {
  return clamp(weaponInertia(def, grip) / 2.6, 0, 1);
}

/**
 * Full duration of a thrust action for this fighter. A thrust is mostly a
 * hand-and-body extension, but a long, head-heavy haft cannot be punched
 * out and recovered at dagger speed: duration grows with the square root
 * of inertia (≈0.34 s rondel … ≈0.51 s spear … ≈0.59 s halberd, capped
 * for the bell). The hound's lunge keeps its own fixed profile.
 */
export function thrustDuration(f: Fighter): number {
  if (f.kind === "hound") return 0.62;
  const def = hasWeapon(f) ? weaponDef(f) : WEAPONS.dagger;
  const grip = def.halfGrip ? f.input.grip : "normal";
  return clamp(0.3 + Math.sqrt(weaponInertia(def, grip, f.weapon.broken)) * 0.16, 0.34, 0.72);
}

export function weaponLength(f: Fighter) {
  if (!hasWeapon(f)) return 0.08;
  const d = weaponDef(f);
  let l = d.length * (f.weapon.broken ? 0.45 : 1);
  if (d.halfGrip && f.input.grip === "half") l *= 0.62;
  if (d.halfGrip && f.input.grip === "long") l *= 1.1;
  return l * f.scale;
}

export function local2world(f: Fighter, p: V3): V3 {
  const s = f.scale;
  const h = p.y / 1.7;
  const r = rotY(mul(p, s), f.yaw);
  return v(f.pos.x + r.x + f.lean.x * h * s, f.pos.y + r.y, f.pos.z + r.z + f.lean.z * h * s);
}

export function gripWorld(f: Fighter): V3 {
  return f.ragdoll > 0 || !f.alive ? f.parts[9].p : local2world(f, f.weapon.hand);
}

export function tipWorld(f: Fighter): V3 {
  return add(gripWorld(f), mul(rotY(f.weapon.dir, f.yaw), weaponLength(f)));
}

export function armHealth(f: Fighter, part: "lArm" | "rArm") {
  const i = f.injuries[part];
  if (i.severed) return 0;
  return clamp(1 - i.trauma * 0.6 - (i.fracture ? 0.35 : 0), 0.12, 1);
}
export function legHealth(f: Fighter) {
  const a = f.injuries.lLeg;
  const b = f.injuries.rLeg;
  if (a.severed || b.severed) return 0;
  return clamp(1 - (a.trauma + b.trauma) * 0.4 - (a.fracture ? 0.3 : 0) - (b.fracture ? 0.3 : 0), 0.15, 1);
}

function solveElbow(s: V3, h: V3, side: number): V3 {
  const mid = mul(add(s, h), 0.5);
  const axis = sub(h, s);
  const d = len(axis);
  const bend = Math.sqrt(Math.max(0, 0.1 - (d * d) / 4));
  let pole = v(side * 0.8, -0.6, -0.25);
  const n = norm(axis);
  pole = norm(sub(pole, mul(n, dot(pole, n))));
  return add(mid, mul(pole, bend));
}

/** Procedural pose targets in local, unscaled space. */
export function poseTargets(f: Fighter): V3[] {
  if (f.kind === "hound") return houndPose(f);
  const speed = Math.hypot(f.vel.x, f.vel.z);
  const stride = clamp(speed * 0.12, 0, 0.42);
  const g = f.gait;
  const legs = legHealth(f);
  const tired = f.fatigue;
  const breath = Math.sin(performanceNow(f) * (2 + tired * 7)) * (0.008 + tired * 0.02);
  const crouch = (f.input.guard ? 0.06 : 0) + (1 - legs) * 0.18 + tired * 0.06 + (f.kickT > 0 ? 0.04 : 0);
  // movement direction in local space
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  const lf = speed > 0.1 ? (f.vel.x * s + f.vel.z * c) / speed : 1;
  const lr = speed > 0.1 ? (f.vel.x * c - f.vel.z * s) / speed : 0;
  const limp = (side: "lLeg" | "rLeg") => f.injuries[side].trauma * 0.12;
  const sinL = Math.sin(g);
  const sinR = Math.sin(g + Math.PI);
  const footL = v(-0.16 + sinL * stride * lr, 0.06 + Math.max(0, Math.cos(g)) * stride * 0.4, 0.12 + sinL * stride * lf);
  const footR = v(0.16 + sinR * stride * lr, 0.06 + Math.max(0, Math.cos(g + Math.PI)) * stride * 0.4, -0.12 + sinR * stride * lf);
  if (f.kickT > 0) {
    const k = Math.sin((1 - f.kickT / (f.buffs.kickDur ?? 0.55)) * Math.PI);
    footR.z += k * 0.85;
    footR.y += k * 0.75;
  }
  const bob = Math.abs(Math.sin(g)) * stride * 0.08;
  const twist = f.input.attack ? clamp(f.weapon.hand.x * 0.25, -0.12, 0.12) : Math.sin(g * 0.5) * Math.min(0.035, stride * 0.08);
  const pelvis = v(0, 0.94 - crouch - bob - limp("lLeg") * Math.max(0, sinL), 0);
  const chest = v(twist * 0.5, pelvis.y + 0.32 + breath, 0.03 + tired * 0.06);
  const neck = v(twist * 0.5, chest.y + 0.24, 0.04 + tired * 0.09);
  const head = v(twist * 0.4, neck.y + 0.18 - (1 - f.consciousness) * 0.08, 0.06 + tired * 0.12 + (1 - f.consciousness) * 0.1);
  const lSh = v(-0.22, neck.y - 0.07, -twist);
  const rSh = v(0.22, neck.y - 0.07, twist);
  const lHip = v(-0.12, pelvis.y - 0.02, 0);
  const rHip = v(0.12, pelvis.y - 0.02, 0);
  const knee = (hip: V3, foot: V3) => v((hip.x + foot.x) / 2, (hip.y + foot.y) / 2 + 0.02, (hip.z + foot.z) / 2 + 0.1);

  const clampArm = (sh: V3, h: V3) => {
    const d = sub(h, sh);
    const l = len(d);
    return l > 0.62 ? add(sh, mul(d, 0.62 / l)) : h;
  };
  const rHand = clampArm(rSh, f.weapon.hand);
  let lHand: V3;
  const def = hasWeapon(f) ? weaponDef(f) : null;
  if (f.shield) {
    lHand = f.shield.off;
  } else if (def?.twoHanded && armHealth(f, "lArm") > 0.2) {
    const along = f.input.grip === "half" ? 0.45 : -0.17;
    lHand = add(f.weapon.hand, mul(f.weapon.dir, along));
  } else {
    lHand = v(-0.3 + Math.sin(g + Math.PI) * stride * 0.17, 1.05 + Math.max(0, Math.cos(g + Math.PI)) * stride * 0.12, 0.22);
  }
  lHand = clampArm(lSh, lHand);
  if (f.injuries.lArm.trauma > 0.75) lHand = v(-0.3, 0.85, 0.02);

  return [
    pelvis, chest, neck, head,
    lSh, solveElbow(lSh, lHand, -1), lHand,
    rSh, solveElbow(rSh, rHand, 1), rHand,
    lHip, knee(lHip, footL), footL,
    rHip, knee(rHip, footR), footR,
  ];
}

function performanceNow(f: Fighter) {
  return f.gait * 0.05 + f.buffs.clock;
}

/** Quadruped: arms become front legs. */
function houndPose(f: Fighter): V3[] {
  const speed = Math.hypot(f.vel.x, f.vel.z);
  const stride = clamp(speed * 0.09, 0, 0.35);
  const g = f.gait * 1.2;
  const lunge = f.thrustT > 0 ? Math.sin((1 - f.thrustT / 0.62) * Math.PI) : 0;
  const leg = (x: number, z: number, ph: number) => {
    const foot = v(x, 0.05 + Math.max(0, Math.cos(g + ph)) * stride * 0.5, z + Math.sin(g + ph) * stride);
    const hip = v(x, 0.55, z);
    const knee = v(x, 0.3, (hip.z + foot.z) / 2 - 0.08);
    return [hip, knee, foot];
  };
  const fl = leg(-0.17, 0.32 + lunge * 0.3, 0);
  const fr = leg(0.17, 0.32 + lunge * 0.3, Math.PI);
  const bl = leg(-0.17, -0.42, Math.PI);
  const br = leg(0.17, -0.42, 0);
  return [
    v(0, 0.62, -0.4),
    v(0, 0.66 + lunge * 0.2, 0.25 + lunge * 0.3),
    v(0, 0.78 + lunge * 0.25, 0.52 + lunge * 0.45),
    v(0, 0.76 + lunge * 0.2, 0.8 + lunge * 0.6),
    ...fl, ...fr, ...bl, ...br,
  ];
}

export function createParticles(f: Fighter) {
  const targets = poseTargets(f).map((t) => local2world(f, t));
  f.parts = targets.map((p) => ({ p: { ...p }, prev: { ...p }, off: v(), vel: v(), free: false }));
  f.rest = BONES.map(([a, b]) => len(sub(targets[a], targets[b])));
}

export function updateBody(f: Fighter, dt: number) {
  const targets = poseTargets(f);
  const down = f.ragdoll > 0 || !f.alive;
  const ramp = f.getUp;
  const s = f.scale;
  for (let i = 0; i < f.parts.length; i++) {
    const pt = f.parts[i];
    const last = pt.p;
    if (down || pt.free) {
      // verlet ragdoll
      const vx = (pt.p.x - pt.prev.x) * 0.992;
      const vy = (pt.p.y - pt.prev.y) * 0.992;
      const vz = (pt.p.z - pt.prev.z) * 0.992;
      pt.prev = last;
      pt.p = v(last.x + vx + pt.vel.x * dt, last.y + vy + pt.vel.y * dt - 9.8 * dt * dt, last.z + vz + pt.vel.z * dt);
      pt.vel = v();
    } else {
      const target = local2world(f, targets[i]);
      // Body follows its pose through a damped spring, not rigidly: armour
      // mass makes the spring softer, so a plated fighter's torso and limbs
      // lag, sway and settle instead of snapping to the target pose.
      const armor = armorMass(f);
      const k = (68 * ramp * ramp + 10) / (1 + armor * 0.012);
      const c = 7 + 9 * ramp;
      pt.vel.x += (-k * pt.off.x - c * pt.vel.x) * dt;
      pt.vel.y += (-k * pt.off.y - c * pt.vel.y) * dt;
      pt.vel.z += (-k * pt.off.z - c * pt.vel.z) * dt;
      pt.off.x += pt.vel.x * dt;
      pt.off.y += pt.vel.y * dt;
      pt.off.z += pt.vel.z * dt;
      pt.prev = last;
      pt.p = add(target, pt.off);
    }
  }
  const anyFree = down || f.parts.some((p) => p.free);
  if (!anyFree) return;
  for (let it = 0; it < 4; it++) {
    for (let k = 0; k < BONES.length; k++) {
      const [a, b] = BONES[k];
      const A = f.parts[a];
      const B = f.parts[b];
      if (f.kind === "hound") break;
      const freeA = down || A.free;
      const freeB = down || B.free;
      if (!freeA && !freeB) continue;
      // severed connections
      if (A.free !== B.free) continue;
      const d = sub(B.p, A.p);
      const l = len(d) || 0.001;
      const diff = (l - f.rest[k]) / l;
      A.p = add(A.p, mul(d, diff * 0.5));
      B.p = sub(B.p, mul(d, diff * 0.5));
    }
    for (const pt of f.parts) {
      if (!(down || pt.free)) continue;
      if (pt.p.y < 0.08 * s) {
        pt.p = v(pt.p.x + (pt.prev.x - pt.p.x) * 0.3, 0.08 * s, pt.p.z + (pt.prev.z - pt.p.z) * 0.3);
      }
    }
  }
  if (f.ragdoll > 0 && f.alive) {
    // the root follows the fallen pelvis
    f.pos = v(f.parts[0].p.x, 0, f.parts[0].p.z);
  }
}

export function knockDown(f: Fighter, seconds: number, impulse: V3) {
  if (!f.alive) return;
  if (f.ragdoll <= 0) {
    for (const pt of f.parts) {
      const h = clamp(pt.p.y / (1.7 * f.scale), 0, 1);
      pt.vel = add(pt.vel, mul(impulse, h * 1.6));
    }
  }
  f.ragdoll = Math.max(f.ragdoll, seconds);
  f.lean = v();
  f.leanVel = v();
}

export function standUp(f: Fighter) {
  const targets = poseTargets(f);
  f.getUp = 0.1;
  for (let i = 0; i < f.parts.length; i++) {
    const pt = f.parts[i];
    if (pt.free) continue;
    pt.off = sub(pt.p, local2world(f, targets[i]));
    pt.vel = v();
  }
}

/**
 * Target pose for the weapon controller.
 * aimX/aimY are a centred, relative mouse gesture in a sword-fighting plane:
 * X moves the hand across the body, Y changes the line from low to high.
 * The actual weapon still follows this target through inertia and joint control.
 */
function weaponTarget(f: Fighter): { hand: V3; dir: V3 } {
  const { aimX: rawX, aimY: rawY, attack, guard, stance, grip } = f.input;
  const ax = clamp(rawX, -1.25, 1.25);
  const ay = clamp(rawY, -1.2, 1.2);

  // Historical guards are the actual resting positions of the weapon controller.
  // The values are local to the fighter: +Z is forward, +Y is up, +X is the fighter's right.
  // Vom Tag is held high and back, Langort presents the point, Alber lowers the point,
  // and Ochs holds the hilt high with the point angled into the centre line.
  const base: Record<Stance, [V3, V3]> = {
    high: [v(0.25, 1.48, 0.02), v(0.10, 0.70, -0.70)],
    mid: [v(0.12, 1.2, 0.34), v(0.02, 0.08, 0.99)],
    low: [v(0.12, 0.91, 0.35), v(0.05, -0.66, 0.75)],
    hang: [v(-0.2, 1.38, 0.26), v(-0.55, 0.58, 0.62)],
  };
  const [restHand, restDir] = base[stance];
  const gripReach = grip === "half" ? 0.88 : grip === "long" ? 1.08 : 1;
  // Keep the controlled grip inside the real reach of the right arm. The renderer and
  // weapon collision use this hand point too; allowing the target outside the shoulder
  // envelope made the hilt visibly slide away from the glove at the extremes of a gesture.
  const reachableHand = (hand: V3): V3 => {
    const shoulder = v(0.22, 1.43, 0);
    const delta = sub(hand, shoulder);
    const distance = len(delta);
    return distance > 0.63 ? add(shoulder, mul(delta, 0.63 / distance)) : hand;
  };

  if (f.thrustT > 0) {
    const t = 1 - f.thrustT / thrustDuration(f);
    const extAmp = 0.62 * clamp((WEAPONS[f.weapon.id]?.length ?? 0.8) * 0.55, 0.5, 1.05);
    const ext = t < 0.34 ? -0.22 : Math.sin(Math.min(1, (t - 0.34) / 0.5) * Math.PI * 0.6) * extAmp;
    const dir = norm(v(ax * 0.24, ay * 0.3, 1));
    return {
      hand: reachableHand(v(0.12 + ax * 0.12, 1.19 + ay * 0.12, 0.28 + ext)),
      dir,
    };
  }

  // Blade direction by *rotation*, not by nudging a forward-pointing vector:
  // the gesture swings the point through a real arc around the hand (yaw
  // around the vertical, pitch around the lateral axis). A committed cut
  // therefore sweeps well over a hundred degrees from wind-up to
  // follow-through instead of sliding a forward-pointing blade sideways —
  // that arc, driven by the hand travelling across the body, is the fencing
  // feel. Short weapons rotate mostly at the wrist; long hafts rotate less
  // per unit of gesture because their arc comes from the whole arm and body.
  const wDef = WEAPONS[f.weapon.id] ?? WEAPONS.dagger;
  const heftW = weaponHeft(wDef);
  const yawAmp = clamp(1.3 - heftW * 0.5, 0.85, 1.3);
  const pitchAmp = clamp(1.05 - heftW * 0.3, 0.7, 1.05);
  const sweptDir = (scaleYaw: number, scalePitch: number): V3 => {
    const pt = -ay * scalePitch * pitchAmp;
    const cp = Math.cos(pt), sp = Math.sin(pt);
    const pitched = v(restDir.x, restDir.y * cp - restDir.z * sp, restDir.y * sp + restDir.z * cp);
    return norm(rotY(pitched, ax * scaleYaw * yawAmp));
  };
  const handScale = clamp(wDef.length * 0.85, 0.38, 1);
  const sweptHand = (scale: number): V3 => reachableHand(v(
    restHand.x + ax * 0.5 * handScale * gripReach * scale,
    restHand.y + ay * 0.42 * (0.55 + 0.45 * handScale) * scale,
    restHand.z + (Math.abs(ax) * 0.05 + Math.max(0, ay) * 0.04) * scale,
  ));

  if (guard) {
    // A guard steers the blade through a narrower defensive window; the
    // weapon stays close to the body on a stable, braced line.
    return {
      hand: reachableHand(v(restHand.x + ax * 0.23 * handScale, restHand.y + ay * 0.25, restHand.z + 0.06)),
      dir: sweptDir(0.55, 0.62),
    };
  }

  if (attack) {
    return { hand: sweptHand(1), dir: sweptDir(1, 1) };
  }

  // Resting guard uses the same swept mapping at 0.9 scale. Idle aim is ~0,
  // so the weapon sits in the selected guard; on release the decaying aim
  // glides the target back through the follow-through arc instead of
  // snapping it to a different formula — the blade finishes its swing.
  return { hand: sweptHand(0.9), dir: sweptDir(0.9, 0.9) };
}

export function updateWeapon(f: Fighter, dt: number) {
  const w = f.weapon;
  const def = hasWeapon(f) ? weaponDef(f) : WEAPONS.dagger;
  const target = weaponTarget(f);
  const stats = f.stats;
  const twoH = def.twoHanded && !f.shield && armHealth(f, "lArm") > 0.2;
  const rArm = armHealth(f, "rArm");
  const last = f.buffs.lastbreath ?? 0;
  // Fatigue bites hard: at full exhaustion the hands keep only ~45% of
  // their torque, so a tired fighter cannot flick a heavy blade around.
  const control = stats.control * stats.strength * rArm * (1 - f.fatigue * 0.55) * (0.35 + f.consciousness * 0.65) * (1 + last);
  const grip = def.halfGrip ? f.input.grip : "normal";
  const Leff = effectiveWeaponLength(def, grip, w.broken);
  const inertia = weaponInertia(def, grip, w.broken);
  const gripControl = grip === "half" ? 1.35 : grip === "long" ? 0.8 : 1;
  // Torque budget at the grip, in N·m. This is the number the whole feel hangs
  // on: measured against real inertias it gives a rondel ~0.2 s to come around,
  // a longsword ~0.35–0.45 s of committed acceleration, and a halberd a slow
  // ~0.7 s wind-up that cannot be stopped or reversed on a coin flip. The bell
  // bearer is a 1.75-scale giant, hence the larger budget — its inertia is
  // larger still, so it stays the slowest thing on the field.
  const torque = 11 * (twoH ? 1.85 : 1) * control * gripControl * (f.kind === "bell" ? 3 : 1);
  const commit = f.input.attack || f.thrustT > 0;
  const guarding = f.input.guard;
  const heft = weaponHeft(def, grip);

  // ── Angular (blade) controller ──────────────────────────────────────────
  // Human torque is limited, so angular acceleration = torque / inertia.
  // Peak speed is still high for every weapon — the weight is felt in the
  // *start*, the *stop* and the reversal, not in a permanently slow blade.
  // The PD stiffness is tied to the acceleration limit (k = α·gain): a light
  // blade brakes close to its target, a heavy one (low gain) saturates longer,
  // overshoots its line and needs real distance to stop — follow-through you
  // must plan for, the way a committed cut carries past the opponent.
  const maxAlphaRaw = clamp(torque / inertia, 2.0, 130);
  const maxAlpha = maxAlphaRaw * (commit ? 1 : guarding ? 0.9 : 0.55);
  const gainK = commit ? clamp(4.6 - heft * 2.2, 1.6, 4.6) : guarding ? 2.0 : 1.4;
  const k = clamp(maxAlphaRaw * gainK, 4, 320);
  const zeta = commit ? 0.78 : guarding ? 1.15 : 0.95;
  const c = 2 * zeta * Math.sqrt(k);

  const axisRaw = cross(w.dir, target.dir);
  const sinA = len(axisRaw);
  const angle = Math.atan2(sinA, dot(w.dir, target.dir));
  const axis = sinA > 1e-5 ? mul(axisRaw, 1 / sinA) : v(0, 1, 0);
  // Velocity feed-forward: servo the *velocity error* against how fast the
  // target itself is moving. A continuous mouse gesture is a continuously
  // moving target, so the blade is dragged through a continuous arc at
  // gesture speed — sweeping the mouse fences, holding it still brakes.
  // (Position-only PD can only lunge at static targets and stop dead,
  // which reads as wooden and amplitude-less.) The estimate is smoothed
  // and capped; torque/inertia limits still govern how fast it can build.
  let omegaT = v(f.buffs.omtX ?? 0, f.buffs.omtY ?? 0, f.buffs.omtZ ?? 0);
  if (f.buffs.tdx === undefined) {
    f.buffs.tdx = target.dir.x; f.buffs.tdy = target.dir.y; f.buffs.tdz = target.dir.z;
  } else {
    const prevDir = v(f.buffs.tdx, f.buffs.tdy, f.buffs.tdz);
    f.buffs.tdx = target.dir.x; f.buffs.tdy = target.dir.y; f.buffs.tdz = target.dir.z;
    const axv = cross(prevDir, target.dir);
    const sl = len(axv);
    const angT = Math.atan2(sl, dot(prevDir, target.dir));
    if (sl > 1e-6 && angT > 1e-5) {
      let inst = mul(axv, (angT / sl) * (1 / dt));
      const il = len(inst);
      if (il > 14) inst = mul(inst, 14 / il);
      const blend = Math.min(1, dt * 16);
      omegaT = v(
        omegaT.x + (inst.x - omegaT.x) * blend,
        omegaT.y + (inst.y - omegaT.y) * blend,
        omegaT.z + (inst.z - omegaT.z) * blend,
      );
    } else {
      omegaT = mul(omegaT, Math.max(0, 1 - dt * 10));
    }
    f.buffs.omtX = omegaT.x; f.buffs.omtY = omegaT.y; f.buffs.omtZ = omegaT.z;
  }
  let alpha = sub(mul(axis, angle * k), mul(sub(w.omega, omegaT), c));
  // Gravity droop: a head-heavy weapon sags when the hands cannot hold it.
  // The PD controller counters it, so the sag shows as a small steady-state
  // offset that grows with fatigue — the blade visibly sinks when tired.
  const droop = clamp((def.mass * 9.8 * def.com * Leff) / (inertia + 0.2), 0, 9) * 0.22 * clamp(1.15 - control, 0, 1.15);
  alpha = add(alpha, mul(cross(w.dir, v(0, -1, 0)), droop));
  // Reversing a swing that still carries momentum costs torque: you must
  // first brake the blade before you can send it back. The penalty grows
  // with heft — a halberd at full swing keeps travelling ~0.7 s before it
  // can come back, a dagger barely notices. Frantic flicks stay weak.
  if (commit && dot(w.omega, alpha) < 0 && len(w.omega) > 2) alpha = mul(alpha, clamp(1.15 - heft * 0.5, 0.55, 1));
  const al = len(alpha);
  if (al > maxAlpha) alpha = mul(alpha, maxAlpha / al);
  w.omega = add(w.omega, mul(alpha, dt));
  // Peak angular speed from inertia, capped by a realistic tip speed.
  let maxW = clamp(7.2 / Math.sqrt(inertia + 0.05), 3.0, 15);
  maxW = Math.min(maxW, 10.5 / Math.max(0.2, Leff));
  maxW *= (0.62 + 0.38 * clamp(control, 0, 1.3)) * (commit ? 1 : 0.75) * (f.kind === "bell" ? 0.75 : 1);
  const wl = len(w.omega);
  if (wl > maxW) w.omega = mul(w.omega, maxW / wl);
  w.dir = norm(add(w.dir, mul(cross(w.omega, w.dir), dt)));

  // ── Hand (grip) controller ──────────────────────────────────────────────
  // The hand is a second, slower spring: it must drag the weapon's mass.
  // Heavy weapons cap hand acceleration, so the hilt arrives late and the
  // blade trails behind it — the core Half Sword lag.
  const lunging = f.thrustT > 0;
  const clock = f.buffs.clock ?? 0;
  const tremor = clamp((f.fatigue - 0.4) * def.mass * 0.9, 0, 0.7);
  const handTarget = add(target.hand, v(
    Math.sin(clock * 11 + f.id * 1.7) * 0.014 * tremor,
    Math.sin(clock * 13.3) * 0.011 * tremor - clamp((def.mass - 1) * 0.018, 0, 0.045) * clamp(1 - control * 0.5, 0, 1),
    0,
  ));
  // The hand must drag the weapon's mass with it, so its acceleration budget
  // falls as mass rises: a dagger hand snaps (~11 m/s²), a longsword hand
  // hauls (~7–9 m/s²), a halberd hand lumbers (~5–6 m/s²). Because cuts in
  // this model are mostly hand travel + blade lag, this budget is what you
  // actually feel as "the hilt arrives late, the blade trails behind it".
  // A thrust may spend more — the whole body drives it.
  const accMax = clamp((11 * control * (twoH ? 1.35 : 1)) / (0.62 + 0.5 * def.mass), 1.6, 15)
    * (lunging ? 3.2 : 1) * (f.kind === "bell" ? 0.55 : 1);
  const kHand = commit ? 70 : guarding ? 38 : 24;
  const cHand = 2 * (commit ? 0.9 : guarding ? 1.1 : 1.0) * Math.sqrt(kHand);
  // Hand velocity feed-forward, same idea as the blade: a hand target that
  // keeps travelling (continuous gesture) pulls the hand along with it
  // instead of the spring always chasing a step change from rest.
  let handVelT = v(f.buffs.hvtX ?? 0, f.buffs.hvtY ?? 0, f.buffs.hvtZ ?? 0);
  if (f.buffs.thx === undefined) {
    f.buffs.thx = target.hand.x; f.buffs.thy = target.hand.y; f.buffs.thz = target.hand.z;
  } else {
    const prevHand = v(f.buffs.thx, f.buffs.thy, f.buffs.thz);
    f.buffs.thx = target.hand.x; f.buffs.thy = target.hand.y; f.buffs.thz = target.hand.z;
    let instH = mul(sub(target.hand, prevHand), 1 / dt);
    const ih = len(instH);
    if (ih > 7) instH = mul(instH, 7 / ih);
    const blendH = Math.min(1, dt * 14);
    handVelT = v(
      handVelT.x + (instH.x - handVelT.x) * blendH,
      handVelT.y + (instH.y - handVelT.y) * blendH,
      handVelT.z + (instH.z - handVelT.z) * blendH,
    );
    f.buffs.hvtX = handVelT.x; f.buffs.hvtY = handVelT.y; f.buffs.hvtZ = handVelT.z;
  }
  let acc = sub(mul(sub(handTarget, w.hand), kHand), mul(sub(w.handVel, handVelT), cHand));
  const a = len(acc);
  if (a > accMax) acc = mul(acc, accMax / a);
  w.handVel = add(w.handVel, mul(acc, dt));
  w.hand = add(w.hand, mul(w.handVel, dt));

  // ── Effort / fatigue ────────────────────────────────────────────────────
  // Cost follows real exertion: torque used, hand momentum dragged and
  // angular momentum carried. A committed longsword swing now costs
  // ~0.04–0.05 fatigue, a halberd ~0.08–0.1, a dagger flick ~0.015.
  // Holding a heavy blade high also slowly tires you.
  const effortRate = (Math.min(al, maxAlpha) / Math.max(1, maxAlphaRaw) * 0.065
    + len(w.handVel) * def.mass * 0.003
    + len(w.omega) * inertia * 0.0028) * (commit ? 1 : guarding ? 0.26 : 0.12);
  f.fatigue = clamp(f.fatigue + effortRate * dt * stats.fatigue * (twoH ? 0.8 : 1), 0, 1);
  if (w.dir.y > 0.4 && def.mass > 1.8 && !commit) {
    f.fatigue = clamp(f.fatigue + dt * 0.009 * def.mass * clamp(1 - control * 0.3, 0.2, 1), 0, 1);
  }

  if (f.shield) {
    const { aimX, aimY, guard } = f.input;
    const t = guard ? v(-0.08 + aimX * 0.28, 1.25 + aimY * 0.35, 0.46) : v(-0.34, 1.12, 0.26);
    // Raising a shield is a physical act with a heavy board on the forearm:
    // it takes ~0.3 s to come up, slower when tired or hurt — a shield
    // snapped up at the last instant covers less than an early one.
    const rate = clamp(dt * 3.2 * armHealth(f, "lArm") * (1 - f.fatigue * 0.5), 0, 1);
    f.shield.off = v(
      f.shield.off.x + (t.x - f.shield.off.x) * rate,
      f.shield.off.y + (t.y - f.shield.off.y) * rate,
      f.shield.off.z + (t.z - f.shield.off.z) * rate,
    );
  }
}

export function shieldWorld(f: Fighter): { c: V3; n: V3; r: number } | null {
  if (!f.shield || f.injuries.lArm.severed || !f.alive || f.ragdoll > 0) return null;
  const o = f.shield.off;
  const c = local2world(f, v(o.x + 0.05, o.y, o.z + 0.09));
  const n = rotY(norm(v(f.input.guard ? f.input.aimX * 0.3 : -0.55, f.input.guard ? f.input.aimY * 0.35 : 0, 1)), f.yaw);
  return { c, n, r: 0.36 * f.scale };
}
