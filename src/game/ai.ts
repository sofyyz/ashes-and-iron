import { add, angleDiff, clamp, flatDist, len, mul, rotY, v, type V3 } from "./math";
import { emptyInput, hasWeapon, weaponDef, weaponHeft, weaponLength, type Fighter } from "./fighter";
import { HEROES, TREE, WEAPONS, canAllocate } from "./data";
import { applyHit } from "./combat";
import { RESPEC_COST, abilityReady, allocate, buy, collideWalls, interact, nearForge, swapWeapon, castAbility, type World } from "./world";

export interface Brain {
  role: "bot" | "monster" | "double" | "dummy";
  timer: number;
  phase: number; // 0 approach, 1 wind-up, 2 strike, 3 recover
  side: number;
  seenAttack: number;
  stuckT?: number;
  last?: V3;
}

const yawTo = (a: V3, b: V3) => Math.atan2(b.x - a.x, b.z - a.z);

function nearestEnemy(world: World, f: Fighter, range: number) {
  let best: Fighter | null = null;
  let bd = range;
  for (const o of world.fighters) {
    if (o.team === f.team || !o.alive) continue;
    // bots avoid waking the bell unless it is close
    let d = flatDist(f.pos, o.pos);
    if (o.kind === "bell") d *= 2.2;
    else if (o.team === 2) d *= 1.35;
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

/** Walk towards a point, steering around walls. */
function travel(world: World, f: Fighter, brain: Brain, target: V3, stop = 1) {
  const d = flatDist(f.pos, target);
  if (d <= stop) return;
  let yaw = yawTo(f.pos, target);
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
    const a = yaw + off * brain.side;
    const probe = v(f.pos.x + Math.sin(a) * 1.5, 0, f.pos.z + Math.cos(a) * 1.5);
    if (!collideWalls(world, probe, 0.35)) {
      yaw = a;
      break;
    }
  }
  f.input.yaw = yaw;
  f.input.mz = 1;
}

function fight(world: World, f: Fighter, brain: Brain, foe: Fighter, skill: number, dt: number) {
  const inp = f.input;
  const d = flatDist(f.pos, foe.pos);
  const def = hasWeapon(f) ? weaponDef(f) : null;
  const reach = weaponLength(f) + 0.55 + (foe.scale - 1) * 0.5;
  const ideal = def && def.head > 0.5 ? reach - 0.15 : reach * 0.85;
  inp.yaw = yawTo(f.pos, foe.pos);
  const facing = Math.abs(angleDiff(inp.yaw, f.yaw)) < 0.7;
  brain.timer -= dt;

  if (f.weapon.stuck) {
    inp.mz = -1;
    inp.attack = false;
    return;
  }
  if (d > ideal + 0.35) inp.mz = 1;
  else if (d < ideal - 0.4) inp.mz = -0.8;
  if (d < reach + 2) inp.mx = brain.side * (brain.phase === 0 ? 0.45 : 0.15);
  if (foe.ragdoll > 0 && d > 1.1) inp.mz = 1;
  // Footwork is deliberate at fighting distance: a bot that is already inside
  // the opponent's reach creeps rather than sprinting through the swing arc,
  // and does not charge during its own wind-up (mass is committed backwards).
  if (d < reach + 1.2 && brain.phase !== 2 && inp.mz > 0.45) inp.mz = 0.45;

  // defend against an incoming swing, with a human-like reaction delay
  // React to the strike itself (blade already moving fast), not to the
  // wind-up pose — otherwise every telegraphed swing is parried forever.
  // Heavy weapons turn over slowly, so their blades cross the speed
  // threshold earlier in the swing; the reaction roll also fails sometimes,
  // scaled by skill and fatigue.
  const threatened = foe.input.attack && d < weaponLength(foe) + 1.4 && len(foe.weapon.omega) > 2.9;
  brain.seenAttack = threatened ? brain.seenAttack + dt : 0;
  if (brain.seenAttack > 0.34 - skill * 0.17 && brain.phase !== 2 && skill > 0.2 && f.fatigue < 0.85) {
    if (world.rand() < 0.25 + skill * 0.35) {
      inp.stance = "hang";
      inp.guard = true;
      inp.attack = false;
      inp.aimX = clamp(-foe.weapon.dir.x * 1.2, -1, 1);
      inp.aimY = clamp(foe.weapon.hand.y - 1.2 + foe.weapon.dir.y * 0.5, -0.8, 0.9);
      return;
    }
    brain.seenAttack = -0.35; // misread the swing; a retry comes too late to matter
  }

  if (brain.timer <= 0) {
    if (brain.phase === 0 || brain.phase === 3) {
      if (d < reach + 0.7 && facing) {
        brain.phase = 1;
        // Wind-up lasts as long as the weapon needs to come around: a
        // dagger bot commits fast, a halberd bot visibly hauls its haft
        // back and holds the tension before it lets go.
        const heft = def ? weaponHeft(def) : 0.3;
        brain.timer = 0.38 - skill * 0.1 + heft * 0.65 + world.rand() * 0.22;
        brain.side = world.rand() < 0.5 ? -1 : 1;
        brain.stuckT = world.rand(); // attack variant
      } else {
        brain.phase = 0;
        brain.timer = 0.25;
      }
    } else if (brain.phase === 1) {
      brain.phase = 2;
      // Strike phase must last until the now-slower blade actually crosses
      // the opponent; a halberd sweep is a long travel.
      brain.timer = 0.55 + (def ? weaponHeft(def) : 0.3) * 0.45 + world.rand() * 0.15;
    } else {
      brain.phase = 3;
      const heft = def ? weaponHeft(def) : 0.3;
      brain.timer = 0.35 + (1 - skill) * 0.7 + f.fatigue * 1.9 + heft * 0.5 + world.rand() * 0.3;
    }
  }

  const variant = brain.stuckT ?? 0;
  const thrusts = !!def && def.point > def.edge && def.point > 0.8;
  const thrust = variant < (thrusts ? 0.75 : 0.18);
  const overhead = !thrust && variant > 0.65;
  if (brain.phase === 1) {
    inp.stance = thrust ? "mid" : overhead ? "high" : "hang";
    inp.attack = !thrust;
    inp.aimX = overhead ? brain.side * 0.25 : brain.side * 0.95;
    inp.aimY = overhead ? 0.95 : 0.25;
    if (thrust) {
      inp.aimX = brain.side * 0.15;
      inp.aimY = 0;
    }
  } else if (brain.phase === 2) {
    inp.stance = thrust ? "mid" : overhead ? "high" : "hang";
    if (thrust) {
      inp.thrust = brain.timer > 0.25;
      inp.aimX = 0;
      inp.aimY = variant < 0.3 ? 0.35 : -0.1;
      inp.mz = d > reach * 0.75 ? 1 : 0;
    } else {
      inp.attack = true;
      inp.aimX = overhead ? -brain.side * 0.2 : -brain.side * 0.95;
      inp.aimY = overhead ? -0.7 : -0.3;
      if (d > ideal) inp.mz = 1;
    }
  } else {
    inp.stance = "low";
    inp.aimX = 0.4 * brain.side;
    inp.aimY = 0.25;
    inp.guard = brain.phase === 3 && skill > 0.5 && d < reach + 0.5;
  }
  if (skill > 0.45 && d < 1.25 && foe.input.guard && world.rand() < dt * 1.5) inp.kick = true;
}

const PREFERRED: Record<string, string[]> = {
  knight: ["b0", "b1", "b2", "b4", "w0", "w1", "w2"],
  pyro: ["a0", "a1", "a2", "a3", "o0", "o1"],
  witness: ["s0", "s1", "s2", "w0", "w1", "w2"],
  hunter: ["m0", "m1", "m2", "m4", "w0", "w1"],
};

function develop(world: World, f: Fighter) {
  if (f.points > 0) {
    const start = HEROES[f.heroId].treeStart;
    const next = (PREFERRED[f.heroId] ?? []).find((n) => canAllocate(f.nodes, start, n)) ?? TREE.find((n) => canAllocate(f.nodes, start, n.id))?.id;
    if (next) allocate(world, f, next);
  }
  if (f.ash > RESPEC_COST && nearForge(world, f)) {
    if (!f.armor.torso) buy(world, f, "armor", "gambeson");
    else if (f.armor.torso.id === "gambeson") buy(world, f, "armor", "mail");
    else if (!f.armor.legs) buy(world, f, "armor", "chausses");
    else if (!f.armor.head) buy(world, f, "armor", "kettle");
  }
}

export function botThink(world: World, f: Fighter, brain: Brain, dt: number) {
  const prevStance = f.input.stance;
  f.input = emptyInput(f.yaw);
  f.input.stance = prevStance;
  const skill = world.config.difficulty;

  if (brain.role === "double") {
    const owner = world.fighters.find((o) => o.id === f.ownerId);
    const cmd = f.buffs.command ?? 0;
    const foe = nearestEnemy(world, f, cmd === 1 ? 14 : 3);
    if (foe) {
      fight(world, f, brain, foe, 0.45, dt);
      if (cmd === 0 && flatDist(f.pos, f.home) > 2) f.input.mz = Math.min(0, f.input.mz);
    } else if (cmd === 2 && owner) travel(world, f, brain, owner.pos, 2);
    else if (cmd === 0) travel(world, f, brain, f.home, 0.5);
    return;
  }

  develop(world, f);

  if (!hasWeapon(f) && !f.injuries.rArm.severed) {
    const drop = world.drops.find((d) => flatDist(d.pos, f.pos) < 4);
    if (drop) {
      travel(world, f, brain, drop.pos, 1.2);
      if (flatDist(drop.pos, f.pos) < 1.6) interact(world, f);
      return;
    }
    if (f.secondary) swapWeapon(world, f);
  }
  if (f.weapon.broken && f.secondary) swapWeapon(world, f);

  const foe = nearestEnemy(world, f, world.config.mode === "duel" ? 60 : 11);
  if (foe) {
    const d = flatDist(f.pos, foe.pos);
    fight(world, f, brain, foe, skill, dt);
    if (d > 5 && collideWalls(world, v((f.pos.x + foe.pos.x) / 2, 0, (f.pos.z + foe.pos.z) / 2), 0.2)) travel(world, f, brain, foe.pos, 2);
    if (world.rand() < dt * (0.25 + skill * 0.4) && skill > 0.2) {
      if (f.heroId === "knight" && d < 4) castAbility(world, f, d > 2.2 ? 1 : 0);
      if (f.heroId === "pyro") castAbility(world, f, d > 3.5 && d < 9 ? 1 : 0);
      if (f.heroId === "hunter" && d > 3) castAbility(world, f, d < 5 ? 0 : 1);
      if (f.heroId === "witness" && d < 6 && !world.fighters.some((o) => o.isDouble && o.ownerId === f.id) && abilityReady(f, 0)) {
        castAbility(world, f, 0);
        const double = world.fighters.find((o) => o.isDouble && o.ownerId === f.id);
        if (double) double.buffs.command = 1;
      }
    }
    return;
  }

  // strategy: open relic > shrine we do not hold > regroup
  const enemyTeam = 1 - f.team;
  const relic = world.relics.find((r) => r.team === enemyTeam);
  if (relic && !world.barrier[enemyTeam]) {
    if (flatDist(f.pos, relic.pos) > 1.7) travel(world, f, brain, relic.pos, 1.5);
    else {
      f.input.yaw = yawTo(f.pos, relic.pos);
      brain.timer -= dt;
      if (brain.timer <= 0) {
        brain.phase = brain.phase === 1 ? 2 : 1;
        brain.timer = 0.55;
      }
      f.input.attack = true;
      f.input.aimX = brain.phase === 1 ? 0.9 : -0.9;
      f.input.aimY = 0;
    }
    return;
  }
  const want = world.shrines.filter((s) => s.owner !== f.team || Math.abs(s.progress) < 1);
  if (want.length) {
    const shrine = want[(f.id + Math.floor(world.time / 90)) % want.length];
    travel(world, f, brain, shrine.pos, 2);
  } else if (world.shrines.length) {
    travel(world, f, brain, world.shrines[0].pos, 3);
  }
}

export function monsterThink(world: World, f: Fighter, brain: Brain, dt: number) {
  f.input = emptyInput(f.yaw);
  let foe: Fighter | null = null;
  let best = Infinity;
  for (const o of world.fighters) {
    if (o.team === 2 || !o.alive) continue;
    const d = flatDist(f.pos, o.pos);
    let sense = f.kind === "bell" ? 8 : f.kind === "graveknight" ? 13 : 9;
    let score = d;
    if (f.kind === "hound") {
      // Hounds read the battlefield by scent and sound, not by perfect vision.
      const bleeding = Object.values(o.injuries).reduce((a, i) => a + i.bleed, 0);
      const scent = Math.min(2.2, bleeding * 800) + Math.max(0, o.noise) * (o.flags.has("quiet") ? 0.22 : 0.55);
      sense = 7 + scent * 5;
      score = d / (1 + scent * 0.45);
    } else if (f.kind === "graveknight") {
      // The sentinel hunts the most compromised foe, but never ignores a nearby threat.
      const wound = Object.values(o.injuries).reduce((a, i) => a + i.trauma * 0.12 + i.bleed * 18 + (i.fracture ? 0.08 : 0), 0);
      const weakened = clamp(wound + (1 - o.consciousness) * 0.45 + (1 - o.blood) * 0.3, 0, 1.8);
      score = d * (1 - Math.min(0.28, weakened * 0.16));
      if (d < 3.2) score *= 0.78;
    } else if (f.kind === "bell") {
      // The bell is slow and easily provoked: it prefers a noisy group over a distant loner.
      score = d - Math.min(1.6, o.noise * 1.6);
    }
    if (d < sense && score < best) {
      best = score;
      foe = o;
    }
  }
  const leash = f.kind === "hound" ? 34 : f.kind === "graveknight" ? 25 : 16;
  if (!foe || flatDist(f.pos, f.home) > leash) {
    if (flatDist(f.pos, f.home) > 1.5) {
      travel(world, f, brain, f.home, 1);
      f.input.mz = 0.6;
    }
    return;
  }
  if (f.kind === "hound") {
    f.input.yaw = yawTo(f.pos, foe.pos);
    const d = flatDist(f.pos, foe.pos);
    brain.timer -= dt;
    if (d > 1.5) f.input.mz = 1;
    else if (brain.timer > 0.6) f.input.mz = -0.5;
    if (brain.timer <= 0 && d < 2.1 && f.ragdoll <= 0) {
      brain.timer = 1.7;
      f.thrustT = 0.62;
      brain.phase = 1;
    }
    if (brain.phase === 1 && f.thrustT < 0.3) {
      brain.phase = 0;
      if (flatDist(f.pos, foe.pos) < 1.9) bite(world, f, foe);
    }
    return;
  }
  if (f.kind === "hollow" && !hasWeapon(f)) {
    const drop = world.drops.find((d) => flatDist(d.pos, f.pos) < 4);
    if (drop) {
      travel(world, f, brain, drop.pos, 1.2);
      if (flatDist(drop.pos, f.pos) < 1.6) interact(world, f);
      return;
    }
  }
  if (f.kind === "graveknight") {
    // A heavy sentinel advances deliberately, guards the long haft, then commits to a visible sweep.
    const d = flatDist(f.pos, foe.pos);
    fight(world, f, brain, foe, 0.42, dt);
    if (brain.phase === 1) {
      f.input.stance = "high";
      f.input.aimY = 0.9;
    } else if (brain.phase === 3) {
      f.input.stance = "hang";
      f.input.guard = d < weaponLength(f) + 1.1;
    }
    return;
  }
  fight(world, f, brain, foe, f.kind === "bell" ? 0.25 : 0.2, dt);
}

function bite(world: World, hound: Fighter, foe: Fighter) {
  const prone = foe.ragdoll > 0;
  const capsule = prone ? 1 : world.rand() < 0.5 ? 7 : world.rand() < 0.5 ? 9 : 4;
  const point = foe.parts[capsule === 1 ? 1 : capsule === 7 ? 11 : capsule === 9 ? 14 : 5].p;
  foe.lastHitBy = hound.id;
  applyHit(world, foe, {
    energy: 85, type: "pierce", capsule, t: 0.5, point, dir: rotY(v(0, -0.2, 1), hound.yaw),
    incidence: 0.8, attacker: hound, weapon: WEAPONS.fangs,
  });
  foe.leanVel = add(foe.leanVel, mul(rotY(v(0, 0, 1), hound.yaw), 1.1 / foe.stats.balance));
}
