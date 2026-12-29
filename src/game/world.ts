import { add, angleDiff, clamp, dist, dot, flatDist, len, mul, norm, rng, rotY, sub, v, type V3 } from "./math";
import { ARMOR, HEROES, RELICS, TREE, WEAPONS, canAllocate, canRefund } from "./data";
import {
  armHealth, armorMass, createParticles, emptyInput, hasWeapon, knockDown, legHealth, local2world, recomputeStats,
  shieldWorld, standUp, thrustDuration, updateBody, updateWeapon, weaponDef, CAPSULES, type Fighter, type Input, type Kind,
} from "./fighter";
import { applyHit, checkDeath, combatStep, dropWeapon, updateStuck } from "./combat";
import { botThink, monsterThink, type Brain } from "./ai";

export type Mode = "siege3" | "siege5" | "duel";

export interface MatchConfig {
  mode: Mode;
  hero: string;
  difficulty: number; // 0..1
  seed: number;
}

export interface Wall { x: number; z: number; w: number; d: number; h: number; kind: "stone" | "wood" | "crypt" | "tree" }
export interface Drop { id: number; weapon: string; broken: boolean; integrity: number; pos: V3; vel: V3; dir: V3; age: number; owner: number }
export interface Projectile { id: number; kind: "flask" | "knife" | "thrown"; weapon: string; pos: V3; vel: V3; owner: number; team: number; age: number; integrity: number }
export interface Fire { id: number; pos: V3; r: number; ttl: number; owner: number }
export interface Trap { id: number; pos: V3; owner: number; team: number; armed: boolean; ttl: number }
export interface Shrine { id: number; name: string; pos: V3; progress: number; owner: number | null }
export interface Relic { team: number; pos: V3; integrity: number }
export interface IronNode { id: number; pos: V3; charge: number }
export interface Fx { type: string; pos: V3; dir: V3; power: number }
export interface LogEntry { t: number; text: string }

export interface World {
  config: MatchConfig;
  time: number;
  rand: () => number;
  nextId: number;
  fighters: Fighter[];
  brains: Map<number, Brain>;
  walls: Wall[];
  drops: Drop[];
  projectiles: Projectile[];
  fires: Fire[];
  traps: Trap[];
  shrines: Shrine[];
  relics: Relic[];
  barrier: [boolean, boolean];
  nodes: IronNode[];
  forges: V3[];
  fx: Fx[];
  log: LogEntry[];
  senses: LogEntry[];
  heroId: number;
  controlledId: number;
  winner: number | null;
  hurtFlash: number;
  aimWork: number;
  record: { active: boolean; playing: number; frames: Input[]; yaw: number; delay: number };
  stats: { kills: number; deaths: number; monsters: number; shrines: number; severed: number; shieldsBroken: number; disarms: number };
  steps: number;
}

export const MAP = { halfX: 62, halfZ: 46, duelHalf: 13 };
export const REGIONS = [
  { name: "Разрушенная крепость", x: 6, z: 28, r: 18 },
  { name: "Затопленные катакомбы", x: 0, z: -30, r: 17 },
  { name: "Проклятый лес", x: -28, z: 24, r: 17 },
  { name: "Заброшенное поселение", x: -20, z: -18, r: 13 },
  { name: "Центральное святилище", x: 0, z: 0, r: 11 },
  { name: "Убежище Пепла", x: -52, z: 0, r: 13 },
  { name: "Убежище Железа", x: 52, z: 0, r: 13 },
];
export const WATER = { x: 0, z: -31, w: 26, d: 15 };

export function emit(world: World, type: string, pos: V3, dir: V3 = v(0, 1, 0), power = 1) {
  if (world.fx.length < 120) world.fx.push({ type, pos: { ...pos }, dir: { ...dir }, power });
  if (type === "shieldbreak") world.stats.shieldsBroken++;
  if (type === "sever") world.stats.severed++;
}
export function log(world: World, text: string) {
  if (text.includes("роняет оружие")) world.stats.disarms++;
  world.log.push({ t: world.time, text });
  if (world.log.length > 200) world.log.shift();
}
export function sense(world: World, text: string) {
  const last = world.senses[world.senses.length - 1];
  if (last && last.text === text && world.time - last.t < 2) return;
  world.senses.push({ t: world.time, text });
  if (world.senses.length > 6) world.senses.shift();
}

export const getFighter = (world: World, id: number) => world.fighters.find((f) => f.id === id);

function buildWalls(mode: Mode): Wall[] {
  const walls: Wall[] = [];
  const W = (x: number, z: number, w: number, d: number, h: number, kind: Wall["kind"]) => walls.push({ x, z, w, d, h, kind });
  if (mode === "duel") {
    const s = MAP.duelHalf;
    W(0, s, s * 2, 1, 2.2, "stone");
    W(0, -s, s * 2, 1, 2.2, "stone");
    W(s, 0, 1, s * 2, 2.2, "stone");
    W(-s, 0, 1, s * 2, 2.2, "stone");
    W(-6, 6, 1.4, 1.4, 4, "stone");
    W(6, -6, 1.4, 1.4, 4, "stone");
    return walls;
  }
  // ruined fortress
  W(-4, 36, 12, 1.2, 3.5, "stone");
  W(14, 36, 10, 1.2, 2.2, "stone");
  W(19, 29, 1.2, 9, 4, "stone");
  W(-8, 30, 1.2, 6, 1.6, "stone");
  W(8, 22, 6, 1.2, 1.8, "stone");
  W(12, 30, 2.4, 2.4, 6, "stone");
  // catacombs: tight corridors where long swings catch the stone
  for (const x of [-12, -4, 4, 12]) {
    W(x, -26, 1, 5, 3, "crypt");
    W(x, -37, 1, 5, 3, "crypt");
  }
  W(-8, -42, 9, 1, 3, "crypt");
  W(8, -42, 9, 1, 3, "crypt");
  // village
  W(-26, -16, 6, 5, 3.2, "wood");
  W(-16, -25, 5, 4, 3, "wood");
  W(-14, -10, 2.5, 1.2, 1.2, "wood");
  W(22, 14, 6, 5, 3.2, "wood");
  // fortresses
  for (const sx of [-1, 1]) {
    W(sx * 43, 11, 1.4, 12, 4.5, "stone");
    W(sx * 43, -11, 1.4, 12, 4.5, "stone");
    W(sx * 52, 17, 18, 1.4, 4.5, "stone");
    W(sx * 52, -17, 18, 1.4, 4.5, "stone");
  }
  // cursed forest
  const r = rng(77);
  for (let i = 0; i < 46; i++) {
    const x = -28 + (r() - 0.5) * 32;
    const z = 25 + (r() - 0.5) * 30;
    W(x, z, 0.8, 0.8, 5 + r() * 3, "tree");
  }
  for (let i = 0; i < 26; i++) {
    const x = 30 + (r() - 0.5) * 24;
    const z = -28 + (r() - 0.5) * 24;
    W(x, z, 0.8, 0.8, 5 + r() * 3, "tree");
  }
  return walls;
}

export interface FighterSpec { name: string; team: number; kind: Kind; heroId: string; pos: V3; yaw: number; weapon: string; secondary?: string | null; armor: string[]; scale?: number }

export function createFighter(world: World, spec: FighterSpec): Fighter {
  const id = world.nextId++;
  const armor: Fighter["armor"] = { head: null, torso: null, arms: null, hands: null, legs: null };
  for (const a of spec.armor) armor[ARMOR[a].zone] = { id: a, cond: 1 };
  const injuries = () => ({ trauma: 0, bleed: 0, fracture: false, severed: false });
  const f: Fighter = {
    id, name: spec.name, team: spec.team, kind: spec.kind, heroId: spec.heroId, scale: spec.scale ?? 1,
    pos: { ...spec.pos }, vel: v(), yaw: spec.yaw, lean: v(), leanVel: v(), parts: [], rest: [],
    weapon: { id: spec.weapon, hand: v(0.2, 1.1, 0.35), handVel: v(), dir: norm(v(-0.1, 0.6, 0.8)), omega: v(), integrity: 1, broken: false, fire: 0, stuck: null },
    secondary: spec.secondary ?? null,
    shield: null, armor,
    injuries: { head: injuries(), torso: injuries(), lArm: injuries(), rArm: injuries(), lLeg: injuries(), rLeg: injuries() },
    blood: 1, consciousness: 1, fatigue: 0, alive: true, deadTime: 0, ragdoll: 0, getUp: 1, gait: 0,
    stats: undefined as unknown as Fighter["stats"], nodes: new Set(), flags: new Set(),
    input: emptyInput(spec.yaw), prevDash: false, prevKick: false, prevThrust: false, thrustT: 0, kickT: 0,
    cooldowns: {}, buffs: { clock: 0, root: 0, lastbreath: 0 },
    ash: 0, iron: 0, xp: 0, level: 1, points: 0, relics: [], kills: 0, deaths: 0,
    isDouble: false, ownerId: 0, home: { ...spec.pos }, lastHitBy: 0, noise: 0, usedUndying: false,
    hitCooldown: new Map(), prevTip: v(), prevGrip: v(),
  };
  recomputeStats(f);
  if (WEAPONS[spec.weapon]?.shield) giveShield(f);
  createParticles(f);
  world.fighters.push(f);
  return f;
}

export function giveShield(f: Fighter) {
  const hp = f.kind === "hollow" ? 220 : 480;
  f.shield = { hp, max: hp, off: v(-0.34, 1.12, 0.26) };
}

function restoreBody(f: Fighter) {
  const h = HEROES[f.heroId];
  for (const i of Object.values(f.injuries)) Object.assign(i, { trauma: 0, bleed: 0, fracture: false, severed: false });
  f.blood = 1;
  f.consciousness = 1;
  f.fatigue = 0;
  f.alive = true;
  f.ragdoll = 0;
  f.getUp = 1;
  f.lean = v();
  f.leanVel = v();
  f.vel = v();
  f.pos = { ...f.home };
  f.usedUndying = false;
  f.weapon.stuck = null;
  f.weapon.fire = 0;
  f.weapon.broken = false;
  f.weapon.integrity = 1;
  if (h && !hasWeapon(f)) f.weapon.id = h.weapon;
  if (h && !f.secondary) f.secondary = h.secondary;
  if (f.kind === "hollow") f.weapon.id = "rusty";
  f.shield = null;
  if (WEAPONS[f.weapon.id]?.shield) giveShield(f);
  for (const piece of Object.values(f.armor)) if (piece) piece.cond = Math.max(piece.cond, 0.7);
  createParticles(f);
}

export function createWorld(config: MatchConfig): World {
  const world: World = {
    config, time: 0, rand: rng(config.seed), nextId: 1, fighters: [], brains: new Map(),
    walls: buildWalls(config.mode), drops: [], projectiles: [], fires: [], traps: [], shrines: [], relics: [],
    barrier: [true, true], nodes: [], forges: [], fx: [], log: [], senses: [], heroId: 0, controlledId: 0,
    winner: null, hurtFlash: 0, aimWork: 0,
    record: { active: false, playing: -1, frames: [], yaw: 0, delay: 0 },
    stats: { kills: 0, deaths: 0, monsters: 0, shrines: 0, severed: 0, shieldsBroken: 0, disarms: 0 },
    steps: 0,
  };
  const heroIds = Object.keys(HEROES);
  const botNames = ["Сигрун", "Отто", "Брант", "Ирса", "Каин", "Велга", "Дитмар", "Нокс", "Ульрика"];
  let nameIdx = 0;
  const makeHero = (heroId: string, team: number, pos: V3, name?: string) => {
    const h = HEROES[heroId];
    const f = createFighter(world, {
      name: name ?? `${botNames[nameIdx++ % botNames.length]} (${h.title})`, team, kind: "hero", heroId,
      pos, yaw: team === 0 ? Math.PI / 2 : -Math.PI / 2, weapon: h.weapon, secondary: h.secondary, armor: h.armor,
    });
    f.points = 2;
    return f;
  };

  if (config.mode === "duel") {
    const me = makeHero(config.hero, 0, v(-4, 0, 0), HEROES[config.hero].name);
    const foe = makeHero(config.hero === "knight" ? "witness" : "knight", 1, v(4, 0, 0));
    world.heroId = world.controlledId = me.id;
    me.ash = 400;
    me.iron = 12;
    me.points = 8;
    world.forges.push(v(0, 0, -10));
    world.brains.set(foe.id, { role: "bot", timer: 0, phase: 0, side: 1, seenAttack: 0 });
    return world;
  }

  const size = config.mode === "siege5" ? 5 : 3;
  for (let team = 0; team < 2; team++) {
    const sx = team === 0 ? -1 : 1;
    const pool = heroIds.filter((h) => !(team === 0 && h === config.hero));
    for (let i = 0; i < size; i++) {
      const isPlayer = team === 0 && i === 0;
      const heroId = isPlayer ? config.hero : pool[(i + team + config.seed) % pool.length];
      const f = makeHero(heroId, team, v(sx * 50, 0, (i - (size - 1) / 2) * 2.4), isPlayer ? HEROES[heroId].name : undefined);
      if (isPlayer) world.heroId = world.controlledId = f.id;
      else world.brains.set(f.id, { role: "bot", timer: world.rand(), phase: 0, side: world.rand() < 0.5 ? -1 : 1, seenAttack: 0 });
    }
    world.relics.push({ team, pos: v(sx * 56, 0, 0), integrity: 1000 });
    world.forges.push(v(sx * 50, 0, 12));
  }
  world.forges.push(v(-18, 0, -14), v(18, 0, 10));
  world.shrines.push(
    { id: 0, name: "Сердце (центр)", pos: v(0, 0, 0), progress: 0, owner: null },
    { id: 1, name: "Крепость", pos: v(2, 0, 29), progress: 0, owner: null },
    { id: 2, name: "Катакомбы", pos: v(0, 0, -31), progress: 0, owner: null },
  );
  world.nodes.push(
    { id: 0, pos: v(-8, 0, -36), charge: 1 }, { id: 1, pos: v(8, 0, -36), charge: 1 },
    { id: 2, pos: v(-8, 0, -24), charge: 1 }, { id: 3, pos: v(14, 0, 33), charge: 1 },
  );

  const monster = (kind: Kind, x: number, z: number) => {
    const spec: FighterSpec =
      kind === "hound"
        ? { name: "Пепельная гончая", team: 2, kind, heroId: "", pos: v(x, 0, z), yaw: 0, weapon: "fangs", armor: [] }
        : kind === "bell"
          ? { name: "Колокольный мучитель", team: 2, kind, heroId: "", pos: v(x, 0, z), yaw: 0, weapon: "bell", armor: ["greathelm", "breastplate", "vambraces", "greaves"], scale: 1.75 }
          : kind === "graveknight"
            ? { name: "Погребальный рыцарь", team: 2, kind, heroId: "", pos: v(x, 0, z), yaw: Math.PI, weapon: "halberd", armor: ["greathelm", "breastplate", "vambraces", "greaves", "gauntlets"], scale: 1.14 }
            : { name: "Полый страж", team: 2, kind, heroId: "", pos: v(x, 0, z), yaw: 0, weapon: "rusty", armor: ["hood", "gambeson"] };
    const f = createFighter(world, spec);
    if (kind === "bell") {
      f.stats.strength = 1.6;
      f.stats.balance = 5;
      f.stats.grip = 10;
    } else if (kind === "graveknight") {
      f.stats.strength = 1.28;
      f.stats.balance = 1.65;
      f.stats.grip = 1.55;
      f.stats.speed = 0.78;
      f.stats.control = 0.92;
    } else if (kind === "hollow") {
      f.stats.strength = 0.75;
      f.stats.balance = 0.8;
      f.stats.grip = 0.6;
      f.stats.speed = 0.7;
    } else f.stats.speed = 1.25;
    world.brains.set(f.id, { role: "monster", timer: world.rand() * 2, phase: 0, side: world.rand() < 0.5 ? -1 : 1, seenAttack: 0 });
  };
  monster("hollow", -6, 26);
  monster("hollow", 8, 33);
  monster("hollow", -10, -31);
  monster("hollow", 9, -30);
  monster("hollow", -22, -22);
  monster("hound", -26, 20);
  monster("hound", -31, 27);
  monster("hound", 29, -26);
  monster("graveknight", 5, 15);
  monster("bell", 24, 30);
  log(world, "Матч начался. Захватите святилища, чтобы сорвать барьер вражеской крепости.");
  return world;
}

/* ───────────────────────── progression ───────────────────────── */

export const xpNeeded = (f: Fighter) => 50 + f.level * 30;
function gainXp(world: World, f: Fighter, amount: number) {
  if (f.isDouble) {
    const owner = getFighter(world, f.ownerId);
    if (owner) gainXp(world, owner, amount);
    return;
  }
  f.xp += amount;
  while (f.xp >= xpNeeded(f)) {
    f.xp -= xpNeeded(f);
    f.level++;
    f.points++;
    if (f.id === world.heroId) sense(world, "Новое очко развития (K).");
  }
}

export function allocate(world: World, f: Fighter, nodeId: string) {
  const h = HEROES[f.heroId];
  if (!h || f.points <= 0 || !canAllocate(f.nodes, h.treeStart, nodeId) || !TREE.some((n) => n.id === nodeId)) return false;
  f.nodes.add(nodeId);
  f.points--;
  recomputeStats(f);
  return true;
}
export const RESPEC_COST = 25;
export function refund(world: World, f: Fighter, nodeId: string) {
  const h = HEROES[f.heroId];
  if (!h || f.ash < RESPEC_COST || !canRefund(f.nodes, h.treeStart, nodeId)) return false;
  f.nodes.delete(nodeId);
  f.points++;
  f.ash -= RESPEC_COST;
  recomputeStats(f);
  return true;
}

export const nearForge = (world: World, f: Fighter) => world.config.mode === "duel" || world.forges.some((p) => flatDist(p, f.pos) < 5);
export const price = (f: Fighter, cost: [number, number]): [number, number] => [f.flags.has("haggler") ? Math.round(cost[0] * 0.75) : cost[0], cost[1]];

export function buy(world: World, f: Fighter, kind: "weapon" | "armor" | "relic" | "repair", id: string) {
  if (!nearForge(world, f) || !f.alive) return false;
  const item = kind === "weapon" ? WEAPONS[id] : kind === "armor" ? ARMOR[id] : kind === "relic" ? RELICS[id] : { cost: [30, 0] as [number, number] };
  if (!item?.cost) return false;
  const [ash, iron] = price(f, item.cost);
  if (f.ash < ash || f.iron < iron) return false;
  if (kind === "relic") {
    if (f.relics.includes(id)) return false;
    const max = f.flags.has("tworelics") ? 2 : 1;
    f.relics = [...f.relics, id].slice(-max);
    recomputeStats(f);
  } else if (kind === "armor") {
    f.armor[ARMOR[id].zone] = { id, cond: 1 };
  } else if (kind === "weapon") {
    if (f.injuries.rArm.severed) return false;
    if (hasWeapon(f)) f.secondary = f.weapon.id;
    equip(f, id);
  } else {
    for (const p of Object.values(f.armor)) if (p) p.cond = 1;
    f.weapon.integrity = 1;
    f.weapon.broken = false;
    if (f.shield) f.shield.hp = f.shield.max;
    else if (hasWeapon(f) && weaponDef(f).shield) giveShield(f);
  }
  f.ash -= ash;
  f.iron -= iron;
  emit(world, "forge", add(f.pos, v(0, 1, 0)));
  return true;
}

function equip(f: Fighter, id: string, broken = false, integrity = 1) {
  f.weapon.id = id;
  f.weapon.broken = broken;
  f.weapon.integrity = integrity;
  f.weapon.stuck = null;
  f.weapon.fire = 0;
  f.weapon.omega = v();
  if (WEAPONS[id].shield && !f.injuries.lArm.severed) {
    if (!f.shield) giveShield(f);
  } else if (WEAPONS[id].twoHanded) f.shield = null;
}

export function swapWeapon(world: World, f: Fighter) {
  if (!f.secondary || f.weapon.stuck || f.injuries.rArm.severed) return;
  const current = hasWeapon(f) ? f.weapon.id : null;
  const next = f.secondary;
  const keepShield = f.shield;
  equip(f, next);
  if (!WEAPONS[next].twoHanded && keepShield) f.shield = keepShield;
  f.secondary = current;
  emit(world, "draw", add(f.pos, v(0, 1, 0)));
}

export function interact(world: World, f: Fighter) {
  const drop = world.drops.find((d) => flatDist(d.pos, f.pos) < 1.8);
  if (drop && !f.injuries.rArm.severed) {
    if (hasWeapon(f)) dropWeapon(world, f, v(0, 0, 0));
    equip(f, drop.weapon, drop.broken, drop.integrity);
    world.drops = world.drops.filter((d) => d !== drop);
    if (f.id === world.controlledId) sense(world, `Подобрано: ${WEAPONS[drop.weapon].name}`);
    return;
  }
  const node = world.nodes.find((n) => n.charge >= 1 && flatDist(n.pos, f.pos) < 2.2);
  if (node) {
    node.charge = 0;
    const owner = f.isDouble ? getFighter(world, f.ownerId) ?? f : f;
    owner.iron += owner.flags.has("miner") ? 4 : 2;
    gainXp(world, owner, 20);
    emit(world, "clang", add(node.pos, v(0, 0.8, 0)));
    if (f.id === world.controlledId) sense(world, "Добыто железо.");
  }
}

export function onKill(world: World, victim: Fighter, cause: string) {
  victim.alive = false;
  victim.ragdoll = 999;
  victim.deadTime = 0;
  victim.deaths++;
  victim.weapon.stuck = null;
  for (const pt of victim.parts) pt.prev = { ...pt.p };
  dropWeapon(world, victim, v(0, 0, 0));
  let killer = getFighter(world, victim.lastHitBy);
  if (killer?.isDouble) killer = getFighter(world, killer.ownerId) ?? killer;
  log(world, `${victim.name} погибает: ${cause}${killer ? ` — ${killer.name}` : ""}`);
  emit(world, "death", add(victim.pos, v(0, 1, 0)));
  if (victim.isDouble) {
    const owner = getFighter(world, victim.ownerId);
    if (owner) owner.cooldowns.double = 25;
    if (world.controlledId === victim.id) world.controlledId = victim.ownerId;
  }
  if (killer && killer.team !== victim.team) {
    const base = victim.kind === "bell" ? 150 : victim.kind === "graveknight" ? 95 : victim.kind === "hero" ? 60 : 25;
    killer.ash += Math.round(base * (killer.flags.has("reaper") ? 1.5 : 1));
    if (victim.kind === "bell") killer.iron += 6;
    if (victim.kind === "graveknight") killer.iron += 4;
    if (victim.kind === "hollow") killer.iron += 1;
    killer.kills++;
    gainXp(world, killer, base * 1.4);
    for (const ally of world.fighters) if (ally.team === killer.team && ally.kind === "hero" && !ally.isDouble && ally.id !== killer.id && flatDist(ally.pos, victim.pos) < 14) {
      gainXp(world, ally, base * 0.6);
      ally.ash += Math.round(base * 0.3);
    }
    if (killer.id === world.heroId) {
      if (victim.kind === "hero") world.stats.kills++;
      else world.stats.monsters++;
    }
  }
  if (victim.id === world.heroId) world.stats.deaths++;
}

/* ───────────────────────── abilities ───────────────────────── */

export function abilityReady(f: Fighter, index: number) {
  const a = HEROES[f.heroId]?.abilities[index];
  return !!a && (f.cooldowns[a.id] ?? 0) <= 0;
}

export function castAbility(world: World, caster: Fighter, index: number) {
  const f = caster.isDouble ? getFighter(world, caster.ownerId) ?? caster : caster;
  const ab = HEROES[f.heroId]?.abilities[index];
  if (!ab || !f.alive || (f.cooldowns[ab.id] ?? 0) > 0 || f.ragdoll > 0) return false;
  let cd = ab.cooldown * (f.flags.has("ritualist") ? 0.75 : 1);
  const forward = rotY(v(0, 0, 1), caster.yaw);
  const power = f.stats.magic;

  switch (ab.id) {
    case "root":
      f.buffs.root = 6;
      emit(world, "dust", f.pos);
      break;
    case "charge": {
      f.vel = add(f.vel, mul(forward, 6.8));
      f.buffs.charge = 0.5;
      f.fatigue = clamp(f.fatigue + 0.1, 0, 1);
      emit(world, "dust", f.pos);
      break;
    }
    case "ignite":
      if (!hasWeapon(f)) return false;
      f.weapon.fire = 8 * power * (f.relics.includes("ember") ? 1.7 : 1);
      emit(world, "flame", add(f.pos, v(0, 1.2, 0)));
      break;
    case "flask":
      world.projectiles.push({ id: world.nextId++, kind: "flask", weapon: "", pos: add(local2world(caster, v(0.2, 1.6, 0.4)), v()), vel: add(mul(forward, 9.5), v(0, 3.2 + caster.input.aimY * 3, 0)), owner: f.id, team: f.team, age: 0, integrity: 1 });
      break;
    case "knife":
      world.projectiles.push({ id: world.nextId++, kind: "knife", weapon: "dagger", pos: local2world(caster, v(0.2, 1.45, 0.45)), vel: add(mul(forward, 15), v(0, 0.6 + caster.input.aimY * 4, 0)), owner: f.id, team: f.team, age: 0, integrity: 1 });
      break;
    case "trap":
      world.traps.push({ id: world.nextId++, pos: add(f.pos, mul(forward, 1.2)), owner: f.id, team: f.team, armed: true, ttl: 60 });
      break;
    case "double": {
      const existing = world.fighters.find((o) => o.isDouble && o.ownerId === f.id);
      if (existing) {
        dismissDouble(world, existing);
        cd = 8;
        break;
      }
      const side = rotY(v(1.6, 0, 0.3), f.yaw);
      const d = createFighter(world, { name: `${f.name} (двойник)`, team: f.team, kind: "hero", heroId: f.heroId, pos: add(f.pos, side), yaw: f.yaw, weapon: hasWeapon(f) ? f.weapon.id : "arming", armor: ["hood"] });
      d.isDouble = true;
      d.ownerId = f.id;
      d.relics = [...f.relics];
      d.nodes = new Set(f.nodes);
      recomputeStats(d);
      d.buffs.command = 0;
      world.brains.set(d.id, { role: "double", timer: 0, phase: 0, side: 1, seenAttack: 0 });
      emit(world, "rift", add(d.pos, v(0, 1, 0)));
      cd = 1;
      break;
    }
    case "record": {
      const rec = world.record;
      if (rec.active) {
        rec.active = false;
        sense(world, `Отпечаток записан (${(rec.frames.length / 120).toFixed(1)} с). Нажмите 3.`);
      } else {
        rec.active = true;
        rec.playing = -1;
        rec.frames = [];
        rec.yaw = caster.yaw;
        sense(world, "Запись отпечатка… двигайтесь и бейте. 2 — закончить.");
      }
      break;
    }
    case "replay": {
      const d = world.fighters.find((o) => o.isDouble && o.ownerId === f.id && o.alive);
      if (!d || !world.record.frames.length || world.record.active) {
        sense(world, d ? "Сначала запишите отпечаток (2)." : "Сначала создайте двойника (1).");
        return false;
      }
      if (world.controlledId === d.id) world.controlledId = f.id;
      world.record.playing = 0;
      world.record.delay = 0.8;
      d.buffs.replayYaw = d.yaw;
      break;
    }
    case "command": {
      const d = world.fighters.find((o) => o.isDouble && o.ownerId === f.id && o.alive);
      if (!d) return false;
      d.buffs.command = ((d.buffs.command ?? 0) + 1) % 3;
      d.home = { ...d.pos };
      sense(world, `Приказ двойнику: ${["держать позицию", "атаковать", "следовать"][d.buffs.command]}.`);
      break;
    }
  }
  if (f.flags.has("bloodvow") && ab.cooldown > 3) {
    cd *= 0.5;
    f.blood -= 0.035;
    checkDeath(world, f);
  }
  f.cooldowns[ab.id] = cd;
  return true;
}

function dismissDouble(world: World, d: Fighter) {
  emit(world, "rift", add(d.pos, v(0, 1, 0)));
  if (world.controlledId === d.id) world.controlledId = d.ownerId;
  world.fighters = world.fighters.filter((f) => f !== d);
  world.brains.delete(d.id);
  world.record.playing = -1;
}

export function switchBody(world: World) {
  const d = world.fighters.find((o) => o.isDouble && o.ownerId === world.heroId && o.alive);
  if (!d) return;
  world.controlledId = world.controlledId === world.heroId ? d.id : world.heroId;
  const now = getFighter(world, world.controlledId)!;
  const other = world.controlledId === d.id ? getFighter(world, world.heroId)! : d;
  other.input = emptyInput(other.yaw);
  other.home = { ...other.pos };
  now.input.yaw = now.yaw;
  if (world.record.playing >= 0 && now.id === d.id) world.record.playing = -1;
  emit(world, "rift", add(now.pos, v(0, 1.8, 0)));
}

export function throwWeapon(world: World, f: Fighter) {
  if (!hasWeapon(f) || f.weapon.stuck || f.ragdoll > 0 || !f.alive) return;
  const forward = rotY(v(0, 0, 1), f.yaw);
  world.projectiles.push({ id: world.nextId++, kind: "thrown", weapon: f.weapon.id, pos: local2world(f, v(0.25, 1.6, 0.5)), vel: add(mul(forward, 10.5 * f.stats.strength / Math.sqrt(weaponDef(f).mass + 0.35)), v(0, 1.5 + f.input.aimY * 3, 0)), owner: f.id, team: f.team, age: 0, integrity: f.weapon.integrity });
  f.weapon.id = "";
  f.weapon.fire = 0;
  f.fatigue = clamp(f.fatigue + 0.08, 0, 1);
}

/* ───────────────────────── simulation ───────────────────────── */

export function collideWalls(world: World, p: V3, radius: number, height = 0): Wall | null {
  for (const w of world.walls) {
    if (height > w.h) continue;
    if (Math.abs(p.x - w.x) < w.w / 2 + radius && Math.abs(p.z - w.z) < w.d / 2 + radius) return w;
  }
  return null;
}

export const inWater = (world: World, p: V3) => world.config.mode !== "duel" && Math.abs(p.x - WATER.x) < WATER.w / 2 && Math.abs(p.z - WATER.z) < WATER.d / 2;

function moveFighter(world: World, f: Fighter, dt: number) {
  const inp = f.input;
  if (f.ragdoll > 0) {
    f.vel = v();
    f.buffs.yawVel = 0;
    return;
  }
  const legs = legHealth(f);
  const armor = armorMass(f);
  const weaponMass = hasWeapon(f) ? weaponDef(f).mass : 0;
  // Everything carried counts: plate, the weapon in the hand (a two-hander
  // mostly in both hands, a one-hander half in each) and a raised shield's
  // board on the forearm. Full plate (~28 kg carried) costs a knight ~25%
  // of his pace and noticeably slows his turn; a hunter in gambeson with a
  // spear keeps almost everything. Armour is a real trade-off.
  const carried = armor + weaponMass * (hasWeapon(f) && weaponDef(f).twoHanded ? 0.8 : 0.5) + (f.shield ? 3.5 : 0);
  const load = clamp(1 / (1 + Math.max(0, carried - 7) * 0.014 * (1 - clamp(f.stats.carry, 0, 0.75))), 0.55, 1);
  // Turning is a physical act too: yaw has its own velocity with a limited
  // angular acceleration, so a laden fighter cannot snap 90° in half a
  // second, and a fighter mid-swing can barely turn at all — you face where
  // your feet were planted when you committed. Spin-flicks die here.
  const maxRate = (f.kind === "bell" ? 0.8 : f.kind === "hound" ? 2.4 : 1.65 * (0.5 + 0.5 * f.consciousness))
    * Math.pow(load, 0.7) * (1 - f.fatigue * 0.35) * (inp.attack || f.thrustT > 0 ? 0.42 : inp.guard ? 0.62 : 1);
  let yawVel = f.buffs.yawVel ?? 0;
  const diffYaw = angleDiff(inp.yaw, f.yaw);
  const wantVel = clamp(diffYaw * 6, -maxRate, maxRate);
  const yawAcc = (f.kind === "bell" ? 2.2 : f.kind === "hound" ? 9 : 5.5) * load;
  yawVel += clamp(wantVel - yawVel, -yawAcc * dt, yawAcc * dt);
  let stepYaw = yawVel * dt;
  if (Math.abs(stepYaw) > Math.abs(diffYaw)) stepYaw = diffYaw;
  f.yaw += stepYaw;
  if (Math.abs(diffYaw) < 0.002) yawVel = 0;
  f.buffs.yawVel = yawVel;

  // Deliberate combat walk, not a jog: ~2.35 m/s unladen, ~1.8 m/s in full
  // plate. Backpedalling and strafing are slower than advancing, as in life.
  const base = f.kind === "hound" ? 3.4 : f.kind === "bell" ? 1.35 : 2.35;
  let speed = base * f.stats.speed * load * (1 - f.fatigue * 0.45) * (legs === 0 ? 0.08 : legs);
  if (inp.guard) speed *= 0.5;
  if (inp.attack) speed *= 0.55;
  if (inWater(world, f.pos)) speed *= 0.6;
  let mx = inp.mx;
  let mz = inp.mz;
  const m = Math.hypot(mx, mz);
  if (m > 1) {
    mx /= m;
    mz /= m;
  }
  if (mz < 0) mz *= 0.68;
  mx *= 0.85; // sidestepping is never as fast as stepping in
  const want = rotY(v(mx * speed, 0, mz * speed), f.yaw);
  // Acceleration is the weight you feel in your legs: over a second to reach
  // full pace in plate. Braking is a little harder than starting, but the
  // torso still overshoots forward (see lean impulse below) — momentum
  // carrying the upper body past the feet is what makes stops feel heavy.
  const accel = (2.35 * load / (1 + weaponMass * 0.06)) * (f.buffs.charge > 0 ? 0.1 : 1);
  const dv = sub(want, f.vel);
  const dl = Math.hypot(dv.x, dv.z);
  const braking = dl > 1e-5 && dot(want, f.vel) < Math.hypot(want.x, want.z) * Math.hypot(f.vel.x, f.vel.z) * 0.5;
  const step = Math.min(dl, (braking ? accel * 1.45 : accel) * dt);
  if (dl > 1e-5) {
    const before = { ...f.vel };
    f.vel = add(f.vel, v((dv.x / dl) * step, 0, (dv.z / dl) * step));
    // The torso leans into acceleration and overshoots on a sudden stop.
    f.leanVel = add(f.leanVel, mul(sub(f.vel, before), 0.55));
  }

  if (inp.dash && !f.prevDash && legs > 0.3 && f.fatigue < 0.65 && (f.buffs.dashT ?? 0) <= 0) {
    const dir = m > 0.1 ? norm(want) : rotY(v(0, 0, -1), f.yaw);
    // A shove, not a teleport: the impulse is smaller and a laden fighter
    // gets less of it, then the legs must haul the mass back down — a dash
    // in plate is a committed stumble, not an escape button.
    f.vel = add(f.vel, mul(dir, 2.7 * f.stats.dash * legs * load));
    f.fatigue = clamp(f.fatigue + (f.flags.has("shadowstep") ? 0.05 : 0.17) * f.stats.fatigue / load, 0, 1);
    f.buffs.dashT = 1.5;
    f.noise = 1;
  }
  if ((f.buffs.dashT ?? 0) > 0) f.buffs.dashT -= dt;
  f.prevDash = inp.dash;

  if (inp.kick && !f.prevKick && f.kickT <= 0 && legs > 0.45 && f.kind === "hero") {
    // A kick under 25 kg of plate legs takes longer to throw and recover.
    f.buffs.kickDur = 0.5 + armor * 0.0035;
    f.kickT = f.buffs.kickDur;
    f.fatigue = clamp(f.fatigue + 0.07 + armor * 0.001, 0, 1);
  }
  f.prevKick = inp.kick;
  if (f.kickT > 0) {
    const before = f.kickT;
    f.kickT -= dt;
    const mid = (f.buffs.kickDur ?? 0.55) * 0.52;
    if (before > mid && f.kickT <= mid) resolveKick(world, f);
  }

  f.pos = add(f.pos, mul(add(f.vel, mul(f.leanVel, 0.45)), dt));
  f.gait += Math.hypot(f.vel.x, f.vel.z) * dt * 3.6;

  const limit = world.config.mode === "duel" ? MAP.duelHalf - 0.8 : MAP.halfX;
  const limitZ = world.config.mode === "duel" ? MAP.duelHalf - 0.8 : MAP.halfZ;
  f.pos.x = clamp(f.pos.x, -limit, limit);
  f.pos.z = clamp(f.pos.z, -limitZ, limitZ);
  const r = 0.34 * f.scale;
  for (const w of world.walls) {
    const dx = f.pos.x - w.x;
    const dz = f.pos.z - w.z;
    const ox = w.w / 2 + r - Math.abs(dx);
    const oz = w.d / 2 + r - Math.abs(dz);
    if (ox > 0 && oz > 0) {
      if (ox < oz) {
        f.pos.x += ox * Math.sign(dx || 1);
        f.vel.x = 0;
      } else {
        f.pos.z += oz * Math.sign(dz || 1);
        f.vel.z = 0;
      }
    }
  }
}

function resolveKick(world: World, f: Fighter) {
  const forward = rotY(v(0, 0, 1), f.yaw);
  for (const o of world.fighters) {
    if (o.team === f.team || !o.alive || o.ragdoll > 0) continue;
    const to = sub(o.pos, f.pos);
    const d = Math.hypot(to.x, to.z);
    if (d > 1.5 * o.scale || (to.x * forward.x + to.z * forward.z) / (d || 1) < 0.6) continue;
    const resist = o.stats.balance * (o.buffs.root > 0 ? 3 : 1) * (o.kind === "bell" ? 4 : 1);
    o.leanVel = add(o.leanVel, mul(forward, (2.3 * f.stats.strength) / resist));
    o.vel = add(o.vel, mul(forward, 2.5 / resist));
    if (o.shield) o.shield.off.x -= 0.4;
    o.fatigue = clamp(o.fatigue + 0.07, 0, 1);
    o.lastHitBy = f.id;
    emit(world, "thud", add(o.pos, v(0, 1, 0)), forward);
  }
}

function separate(world: World) {
  const list = world.fighters;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.alive || a.ragdoll > 0) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b.alive || b.ragdoll > 0) continue;
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const min = 0.33 * (a.scale + b.scale);
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.01;
      const push = min - d;
      const ma = a.scale * a.scale * (1 + armorMass(a) / 80);
      const mb = b.scale * b.scale * (1 + armorMass(b) / 80);
      const nx = dx / d;
      const nz = dz / d;
      a.pos.x -= (nx * push * mb) / (ma + mb);
      a.pos.z -= (nz * push * mb) / (ma + mb);
      b.pos.x += (nx * push * ma) / (ma + mb);
      b.pos.z += (nz * push * ma) / (ma + mb);
      // shoulder charge topples whoever is in the way
      for (const [c, o, sx, sz] of [[a, b, nx, nz], [b, a, -nx, -nz]] as const) {
        if ((c.buffs.charge ?? 0) > 0 && c.team !== o.team) {
          c.buffs.charge = 0;
          o.lastHitBy = c.id;
          if (o.kind !== "bell" && !(o.buffs.root > 0)) knockDown(o, 1.7, v(sx * 4, 1, sz * 4));
          emit(world, "thud", add(o.pos, v(0, 1, 0)));
          log(world, `${c.name} таранит: ${o.name}`);
        }
      }
    }
  }
}

function physiology(world: World, f: Fighter, dt: number) {
  f.buffs.clock = world.time;
  f.noise = Math.max(0, f.noise - dt * 0.4);
  if (f.input.attack) f.noise = Math.max(f.noise, f.flags.has("quiet") ? 0.3 : 0.65);
  for (const k in f.cooldowns) if (f.cooldowns[k] > 0) f.cooldowns[k] -= dt;
  if (f.buffs.root > 0) f.buffs.root -= dt;
  if (f.buffs.charge > 0) f.buffs.charge -= dt;
  if (f.weapon.fire > 0) f.weapon.fire -= dt;

  let bleed = 0;
  let wound = 0;
  for (const i of Object.values(f.injuries)) {
    bleed += i.bleed;
    wound += i.trauma;
    i.bleed *= 1 - dt * 0.035;
  }
  f.blood = Math.min(1, f.blood - bleed * f.stats.bleed * dt + (bleed < 0.002 ? dt * 0.004 : 0));
  f.buffs.lastbreath = f.flags.has("lastbreath") ? clamp(wound * 0.22 + (1 - f.blood) * 0.7, 0, 0.5) : 0;
  const maxC = clamp(1 - f.injuries.head.trauma * 0.35 - (1 - f.blood) * 1.1, 0, 1);
  f.consciousness = f.consciousness < maxC ? Math.min(maxC, f.consciousness + dt * 0.07) : maxC;

  const resting = !f.input.attack && Math.hypot(f.vel.x, f.vel.z) < 0.6;
  const wounds = 1 - clamp(f.injuries.torso.trauma * 0.3, 0, 0.6);
  // Breath comes back slower than it was spent: standing still recovers
  // ~0.06/s, walking half that, holding a guard in front of an enemy less
  // still. A fighter who swings constantly will be winded in half a minute.
  if (!f.input.attack) f.fatigue = clamp(f.fatigue - (resting ? 0.062 : 0.037) * f.stats.recovery * wounds * (f.input.guard ? 0.55 : 1) * dt, 0, 1);
  checkDeath(world, f);

  if (f.ragdoll > 0 && f.alive) {
    f.ragdoll -= dt;
    if (f.ragdoll <= 0) {
      if (f.consciousness < 0.3 || legHealth(f) === 0) f.ragdoll = legHealth(f) === 0 ? 1 : 0.5;
      else {
        f.ragdoll = 0;
        standUp(f);
      }
    }
  }
  if (f.ragdoll <= 0 && f.getUp < 1) f.getUp = Math.min(1, f.getUp + dt * 0.9);

  // balance: inverted pendulum the legs try to keep upright — softer and
  // slower to recover than before, so a laden fighter sways visibly after
  // a stop, a hit or a missed heavy swing before the legs catch him again.
  if (f.ragdoll <= 0 && f.alive) {
    const bal = f.stats.balance * Math.max(0.2, legHealth(f)) * (1 - f.fatigue * 0.45) * (f.buffs.root > 0 ? 3 : 1);
    f.leanVel = add(f.leanVel, mul(add(mul(f.lean, -22 * bal), mul(f.leanVel, -5.6)), dt));
    f.lean = add(f.lean, mul(f.leanVel, dt));
    if (Math.hypot(f.lean.x, f.lean.z) > 0.5 && f.kind !== "bell" && f.kind !== "hound") {
      knockDown(f, 1.5, mul(f.leanVel, 1.2));
      log(world, `${f.name} теряет равновесие`);
    }
    if (legHealth(f) === 0 && f.kind !== "hound") knockDown(f, 2, v());
  }
}

function stepProjectiles(world: World, dt: number) {
  const keep: Projectile[] = [];
  for (const p of world.projectiles) {
    p.age += dt;
    p.vel.y -= 9.8 * dt;
    const next = add(p.pos, mul(p.vel, dt));
    let done = false;
    const def = WEAPONS[p.weapon];
    for (const o of world.fighters) {
      if (done || !o.alive || o.team === p.team || flatDist(o.pos, next) > 2) continue;
      const sh = shieldWorld(o);
      if (sh && dist(sh.c, next) < sh.r && p.kind !== "flask") {
        o.shield!.hp -= p.kind === "knife" ? 30 : 90 * def.shieldDamage;
        emit(world, "wood", next, norm(p.vel));
        if (o.shield!.hp <= 0) {
          o.shield = null;
          emit(world, "shieldbreak", next, norm(p.vel));
        }
        done = true;
        p.vel = mul(p.vel, -0.12);
        break;
      }
      for (let c = 0; c < CAPSULES.length; c++) {
        const [i, j, r] = CAPSULES[c];
        const mid = mul(add(o.parts[i].p, o.parts[j].p), 0.5);
        const hitR = r * o.scale + 0.1;
        if (dist(mid, next) > hitR && dist(o.parts[i].p, next) > hitR && dist(o.parts[j].p, next) > hitR) continue;
        const attacker = getFighter(world, p.owner) ?? null;
        o.lastHitBy = p.owner;
        if (p.kind !== "flask") {
          const speed = len(p.vel);
          const energy = 0.5 * (def.mass * 0.8 + 0.25) * speed * speed * Math.max(def.point, def.blunt);
          applyHit(world, o, { energy, type: def.point >= def.blunt ? "pierce" : "blunt", capsule: c, t: 0.5, point: next, dir: norm(p.vel), incidence: 0.85, attacker, weapon: def });
          o.leanVel = add(o.leanVel, mul(v(p.vel.x, 0, p.vel.z), (def.mass * 0.4) / 80));
        }
        done = true;
        p.vel = mul(p.vel, 0.05);
        break;
      }
    }
    if (!done && (next.y <= 0.08 || collideWalls(world, next, 0.05, next.y))) {
      done = true;
      p.vel = mul(p.vel, -0.1);
      if (p.kind !== "flask") emit(world, "clang", p.pos);
    }
    if (done) {
      if (p.kind === "flask") {
        const owner = getFighter(world, p.owner);
        world.fires.push({ id: world.nextId++, pos: v(next.x, 0, next.z), r: 2.1 * Math.sqrt(owner?.stats.magic ?? 1), ttl: 7 * (owner?.relics.includes("ember") ? 1.5 : 1), owner: p.owner });
        emit(world, "explode", next);
      } else if (p.kind === "thrown") {
        world.drops.push({ id: world.nextId++, weapon: p.weapon, broken: false, integrity: p.integrity, pos: p.pos, vel: p.vel, dir: norm(v(p.vel.x || 1, -0.4, p.vel.z)), age: 0, owner: p.owner });
      }
    } else {
      p.pos = next;
      if (p.age < 6) keep.push(p);
    }
  }
  world.projectiles = keep;
}

function stepHazards(world: World, dt: number) {
  for (const fire of world.fires) {
    fire.ttl -= dt;
    for (const f of world.fighters) {
      if (!f.alive || flatDist(f.pos, fire.pos) > fire.r) continue;
      const k = (dt * (getFighter(world, fire.owner)?.stats.magic ?? 1)) / (f.kind === "bell" ? 3 : 1);
      // fire ignores armour but cloth burns faster than steel heats
      f.injuries.lLeg.trauma += k * 0.07;
      f.injuries.rLeg.trauma += k * 0.07;
      f.injuries.torso.trauma += k * (f.team === getFighter(world, fire.owner)?.team ? 0.05 : 0.14);
      f.fatigue = clamp(f.fatigue + k * 0.12, 0, 1);
      f.lastHitBy = fire.owner;
      if (f.id === world.controlledId) {
        sense(world, "Жар обжигает!");
        world.hurtFlash = Math.max(world.hurtFlash, 0.35);
      }
    }
  }
  world.fires = world.fires.filter((f) => f.ttl > 0);

  for (const trap of world.traps) {
    trap.ttl -= dt;
    if (!trap.armed) continue;
    for (const f of world.fighters) {
      if (!f.alive || f.team === trap.team || flatDist(f.pos, trap.pos) > 0.6) continue;
      trap.armed = false;
      trap.ttl = 3;
      const leg = f.injuries[world.rand() < 0.5 ? "lLeg" : "rLeg"];
      const plated = f.armor.legs && ARMOR[f.armor.legs.id].material === "plate";
      leg.trauma += plated ? 0.2 : 0.55;
      leg.bleed += plated ? 0 : 0.008;
      leg.fracture = !plated && f.kind !== "bell";
      f.vel = v();
      f.leanVel = add(f.leanVel, mul(rotY(v(0, 0, 1), f.yaw), 2.2));
      f.lastHitBy = trap.owner;
      emit(world, "metalbreak", add(f.pos, v(0, 0.2, 0)));
      log(world, `Капкан срабатывает: ${f.name}`);
    }
  }
  world.traps = world.traps.filter((t) => t.ttl > 0);

  for (const d of world.drops) {
    d.age += dt;
    if (d.pos.y > 0.08) {
      d.vel.y -= 9.8 * dt;
      const next = add(d.pos, mul(d.vel, dt));
      if (collideWalls(world, next, 0.05, next.y)) d.vel = mul(d.vel, -0.3);
      else d.pos = next;
      if (d.pos.y <= 0.08) {
        d.pos.y = 0.06;
        d.dir = norm(v(d.dir.x || 1, 0, d.dir.z));
        emit(world, "clang", d.pos, v(0, 1, 0), 0.4);
      }
    }
  }
  world.drops = world.drops.filter((d) => d.age < 90);
  for (const n of world.nodes) n.charge = Math.min(1, n.charge + dt / 45);
}

/** Weapons swung into stone bounce off it: corridors punish long arms. */
function weaponWalls(world: World, f: Fighter) {
  if (!hasWeapon(f) || f.ragdoll > 0 || f.weapon.stuck || f.kind !== "hero") return;
  const tip = f.prevTip;
  if ((f.hitCooldown.get(-500) ?? 0) > world.time) return;
  if (!collideWalls(world, tip, 0.02, tip.y) && tip.y > 0.02) return;
  const speed = len(f.weapon.omega);
  if (speed < 2.5) return;
  f.hitCooldown.set(-500, world.time + 0.25);
  f.weapon.omega = mul(f.weapon.omega, -0.4);
  if (tip.y > 0.02) {
    emit(world, "spark", tip, v(0, 1, 0), 0.8);
    f.noise = 1;
    if (f.id === world.controlledId) sense(world, "Клинок бьётся о преграду.");
  } else emit(world, "dust", tip);
}

function objectives(world: World, dt: number) {
  for (const s of world.shrines) {
    let a = 0;
    let b = 0;
    for (const f of world.fighters) {
      if (!f.alive || f.kind !== "hero" || flatDist(f.pos, s.pos) > 4) continue;
      if (f.team === 0) a++;
      else b++;
    }
    if (a && !b) s.progress = Math.min(1, s.progress + dt * 0.09 * Math.min(a, 2));
    else if (b && !a) s.progress = Math.max(-1, s.progress - dt * 0.09 * Math.min(b, 2));
    const prev: number | null = s.owner;
    if (s.progress >= 1) s.owner = 0;
    else if (s.progress <= -1) s.owner = 1;
    else if ((s.owner === 0 && s.progress <= 0) || (s.owner === 1 && s.progress >= 0)) s.owner = null;
    if (prev !== s.owner && s.owner !== null) {
      log(world, `${s.owner === 0 ? "Орден Пепла" : "Орден Железа"} захватывает святилище: ${s.name}`);
      emit(world, "shrine", add(s.pos, v(0, 2, 0)));
      for (const f of world.fighters) if (f.team === s.owner && f.kind === "hero" && !f.isDouble) {
        gainXp(world, f, 60);
        f.ash += 20;
      }
      if (s.owner === 0) world.stats.shrines++;
    }
  }
  for (const team of [0, 1] as const) {
    const held = world.shrines.filter((s) => s.owner === 1 - team).length;
    const up = held < 2;
    if (world.barrier[team] !== up && world.relics.length) {
      log(world, up ? `Барьер крепости ${team === 0 ? "Пепла" : "Железа"} восстановлен` : `Барьер крепости ${team === 0 ? "Пепла" : "Железа"} пал!`);
    }
    world.barrier[team] = up;
  }
  for (const r of world.relics) if (r.integrity <= 0 && world.winner === null) world.winner = 1 - r.team;
  if (world.relics.length && world.time > 20 * 60 && world.winner === null) {
    const score = (t: number) => world.relics[t].integrity + world.shrines.filter((s) => s.owner === t).length * 100;
    world.winner = score(0) >= score(1) ? 0 : 1;
  }
}

function respawns(world: World, dt: number) {
  for (const f of [...world.fighters]) {
    if (f.alive) continue;
    f.deadTime += dt;
    if (f.isDouble) {
      if (f.deadTime > 5) {
        world.fighters = world.fighters.filter((o) => o !== f);
        world.brains.delete(f.id);
      }
      continue;
    }
    const wait = f.kind === "bell" ? 150 : f.kind === "hero" ? (world.config.mode === "duel" ? 5 : 8 + f.level) : 45;
    if (f.deadTime >= wait) {
      restoreBody(f);
      if (f.id === world.heroId) {
        world.controlledId = f.id;
        sense(world, "Вы возвращаетесь из пепла.");
      }
    }
  }
}

function bellPulse(world: World, f: Fighter, dt: number) {
  f.buffs.pulse = (f.buffs.pulse ?? 6) - dt;
  if (f.buffs.pulse > 0) return;
  const near = world.fighters.filter((o) => o.team !== 2 && o.alive && flatDist(o.pos, f.pos) < 8);
  if (!near.length) return;
  f.buffs.pulse = 7.5;
  emit(world, "bell", add(f.pos, v(0, 2, 0)), v(0, 1, 0), 2);
  for (const o of near) {
    const away = norm(v(o.pos.x - f.pos.x, 0, o.pos.z - f.pos.z));
    o.leanVel = add(o.leanVel, mul(away, 2.3 / (o.stats.balance * (o.buffs.root > 0 ? 3 : 1))));
    o.weapon.omega = add(o.weapon.omega, v((world.rand() - 0.5) * 14, (world.rand() - 0.5) * 14, (world.rand() - 0.5) * 14));
    if (o.id === world.controlledId) sense(world, "Резонанс колокола сбивает руки!");
  }
}

export const DT = 1 / 120;

/** Advance one fixed step. `playerInput` drives whichever body is controlled. */
export function step(world: World, playerInput: Input, autoPlay = false) {
  if (world.winner !== null) return;
  const dt = DT;
  world.time += dt;
  world.steps++;
  const controlled = getFighter(world, world.controlledId);
  const rec = world.record;

  for (const f of world.fighters) {
    if (!f.alive) continue;
    const isPlayer = f.id === world.controlledId && !autoPlay;
    if (isPlayer) {
      f.input = { ...playerInput };
      if (rec.active) {
        rec.frames.push({ ...playerInput, yaw: angleDiff(playerInput.yaw, rec.yaw) });
        if (rec.frames.length >= 720) {
          rec.active = false;
          sense(world, "Отпечаток записан (6 с). Нажмите 3.");
        }
      }
    } else if (f.isDouble && rec.playing >= 0) {
      if (rec.delay > 0) {
        rec.delay -= dt;
        f.input = emptyInput(f.yaw);
      } else if (rec.playing < rec.frames.length) {
        const frame = rec.frames[rec.playing++];
        f.input = { ...frame, yaw: f.buffs.replayYaw + frame.yaw };
      } else rec.playing = -1;
    } else if ((world.steps & 3) === 0) {
      // AI steering is refreshed at 30 Hz; movement, weapon inertia, contacts,
      // injuries and ragdoll constraints continue at the full 120 Hz fixed step.
      // All timers receive the elapsed AI interval so reaction probabilities remain stable.
      const aiDt = dt * 4;
      const brain = world.brains.get(f.id) ?? { role: "bot" as const, timer: 0, phase: 0, side: 1, seenAttack: 0 };
      if (!world.brains.has(f.id)) world.brains.set(f.id, brain);
      if (brain.role === "dummy") f.input = emptyInput(f.yaw);
      else if (brain.role === "monster") monsterThink(world, f, brain, aiDt);
      else botThink(world, f, brain, aiDt);
    }
  }

  for (const f of world.fighters) {
    // distant creatures are simulated at a lower rate
    const far = controlled && flatDist(controlled.pos, f.pos) > 42;
    if (far && world.steps % 3 !== f.id % 3) {
      if (f.alive) moveFighter(world, f, dt);
      continue;
    }
    const bodyDt = far ? dt * 3 : dt;
    if (f.alive) {
      physiology(world, f, bodyDt);
      if (!f.alive) continue;
      moveFighter(world, f, dt);
      if (f.input.thrust && !f.prevThrust && f.thrustT <= 0 && hasWeapon(f)) {
        // Per-weapon duration: a rondel punches out in ~0.34 s, a spear
        // thrust takes ~0.5 s of whole-body extension and recovery.
        f.buffs.thrustDur = thrustDuration(f);
        f.thrustT = f.buffs.thrustDur;
        f.fatigue = clamp(f.fatigue + 0.02 * weaponDef(f).mass * f.stats.fatigue, 0, 1);
      }
      f.prevThrust = f.input.thrust;
      if (f.thrustT > 0) {
        const before = f.thrustT;
        f.thrustT -= bodyDt;
        // the legs drive the body into the thrust as the arm extends
        const lungeAt = (f.buffs.thrustDur ?? 0.62) * 0.66;
        if (f.kind !== "hound" && before > lungeAt && f.thrustT <= lungeAt && f.ragdoll <= 0) {
          // A spear thrust is a step into the blow; a dagger thrust is mostly arm.
          const wd = weaponDef(f);
          const lunge = 2.2 * legHealth(f) * clamp(0.75 + wd.length * 0.25, 0.85, 1.25) * (wd.twoHanded ? 1.15 : 1);
          f.vel = add(f.vel, mul(rotY(v(0, 0, 1), f.yaw), lunge));
        }
      }
      if (f.ragdoll <= 0 && armHealth(f, "rArm") > 0) updateWeapon(f, bodyDt);
      if (f.weapon.stuck) updateStuck(world, f, bodyDt, f.id === world.controlledId ? world.aimWork : world.rand() * 0.7);
      if (f.kind === "bell") bellPulse(world, f, bodyDt);
    } else if (f.deadTime > 8) continue;
    updateBody(f, bodyDt);
  }
  separate(world);
  combatStep(world, dt);
  for (const f of world.fighters) if (f.alive) weaponWalls(world, f);
  stepProjectiles(world, dt);
  stepHazards(world, dt);
  objectives(world, dt);
  respawns(world, dt);
  world.hurtFlash = Math.max(0, world.hurtFlash - dt * 0.8);
}
