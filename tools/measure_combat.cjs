/* Measurement harness for combat feel: step-response of each weapon,
 * reversal time, tip speed, movement accel/turn, and bot-vs-bot duel pace.
 * Diagnostic tool (not a pass/fail test): prints numbers used for tuning. */
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
require.extensions[".ts"] = function (m, f) {
  const src = fs.readFileSync(f, "utf8");
  m._compile(ts.transpileModule(src, { fileName: f, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, f);
};
const root = path.resolve(__dirname, "..");
const { createWorld, step, giveShield, DT } = require(path.join(root, "src/game/world.ts"));
const F = require(path.join(root, "src/game/fighter.ts"));
const { WEAPONS } = require(path.join(root, "src/game/data.ts"));

const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };
const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));

function freshFighter(weaponId) {
  const world = createWorld({ mode: "duel", hero: "knight", difficulty: 0.35, seed: 42 });
  const me = world.fighters[0];
  const foe = world.fighters[1];
  me.weapon.id = weaponId;
  me.weapon.broken = false; me.weapon.integrity = 1; me.weapon.stuck = null; me.weapon.fire = 0;
  me.weapon.dir = norm3(0.02, 0.08, 0.99); // Langort rest
  me.weapon.hand = { x: 0.12, y: 1.2, z: 0.34 };
  me.weapon.omega = { x: 0, y: 0, z: 0 }; me.weapon.handVel = { x: 0, y: 0, z: 0 };
  me.shield = null;
  if (WEAPONS[weaponId].shield) giveShield(me);
  me.fatigue = 0;
  foe.pos = { x: 12, y: 0, z: 12 };
  return { world, me, foe };
}
function stepIsolated(world, foe, input) {
  foe.pos = { x: 12, y: 0, z: 12 }; foe.vel = { x: 0, y: 0, z: 0 };
  step(world, input);
}

console.log("== weapon step response (Langort, aimX 0 -> +1.1, fresh) ==");
for (const id of ["dagger", "arming", "longsword", "mace", "axe", "spear", "halberd", "bell"]) {
  const { world, me, foe } = freshFighter(id);
  const inp = F.emptyInput(me.yaw);
  inp.stance = "mid"; inp.grip = "normal";
  for (let i = 0; i < 120; i++) stepIsolated(world, foe, inp); // settle 1s in guard
  const startDir = { ...me.weapon.dir };
  let prevTip = F.tipWorld(me);
  let peakTip = 0, peakOmega = 0, tPeak = 0;
  const travelledSeries = [];
  inp.attack = true; inp.aimX = 1.1; inp.aimY = 0;
  const steps = 240;
  for (let i = 0; i < steps; i++) {
    stepIsolated(world, foe, inp);
    const tip = F.tipWorld(me);
    const ts = Math.hypot(tip.x - prevTip.x, tip.y - prevTip.y, tip.z - prevTip.z) / DT;
    prevTip = tip;
    const om = Math.hypot(me.weapon.omega.x, me.weapon.omega.y, me.weapon.omega.z);
    if (ts > peakTip) { peakTip = ts; tPeak = (i + 1) * DT; }
    peakOmega = Math.max(peakOmega, om);
    travelledSeries.push(ang(startDir, me.weapon.dir));
  }
  const fullAngle = Math.max(...travelledSeries);
  let t80 = -1, overshoot = 0;
  for (let i = 0; i < steps; i++) {
    if (t80 < 0 && travelledSeries[i] >= fullAngle * 0.8) t80 = (i + 1) * DT;
    overshoot = Math.max(overshoot, travelledSeries[i] - fullAngle);
  }
  console.log(`${id.padEnd(10)} I=${F.weaponInertia(WEAPONS[id]).toFixed(2)}kg·m²  t80=${t80 < 0 ? "n/a" : t80.toFixed(2) + "s"}  peakTip=${peakTip.toFixed(1)}m/s @${tPeak.toFixed(2)}s  peakΩ=${peakOmega.toFixed(1)}rad/s  overshoot=${(overshoot * 57.3).toFixed(0)}°`);
}

console.log("\n== reversal (settle at +1.1, jump to -1.1): time for omega to flip sign ==");
for (const id of ["dagger", "longsword", "halberd"]) {
  const { world, me, foe } = freshFighter(id);
  const inp = F.emptyInput(me.yaw); inp.stance = "mid";
  inp.attack = true; inp.aimX = 1.1;
  for (let i = 0; i < 300; i++) stepIsolated(world, foe, inp);
  const axis = norm3(0, 1, 0);
  inp.aimX = -1.1;
  let flipT = -1;
  for (let i = 0; i < 240; i++) {
    stepIsolated(world, foe, inp);
    const along = me.weapon.omega.y; // yaw-ish component dominates horizontal reversal
    if (flipT < 0 && i > 2 && Math.abs(along) < 0.05) flipT = (i + 1) * DT;
  }
  console.log(`${id.padEnd(10)} omega zero-cross ≈ ${flipT < 0 ? "n/a" : flipT.toFixed(2) + "s"}`);
}

console.log("\n== movement (mz=1 from standstill; then release) ==");
for (const [label, armor] of [["plated knight", ["kettle", "breastplate", "bracers", "gauntlets", "chausses"]], ["light hunter"], ["unarmoured"]]) {
  const world = createWorld({ mode: "duel", hero: label.includes("hunter") ? "hunter" : "knight", difficulty: 0.35, seed: 7 });
  const me = world.fighters[0]; const foe = world.fighters[1];
  if (label === "unarmoured") for (const z of Object.keys(me.armor)) me.armor[z] = null;
  if (label === "light hunter") { for (const z of Object.keys(me.armor)) me.armor[z] = null; me.armor.head = { id: "hood", cond: 1 }; me.armor.torso = { id: "gambeson", cond: 1 }; me.armor.hands = { id: "gloves", cond: 1 }; }
  const inp = F.emptyInput(me.yaw);
  inp.yaw = me.yaw; inp.mz = 1;
  let top = 0, t90 = -1, stopDist = 0, stopT = -1;
  const start = { ...me.pos };
  for (let i = 0; i < 360; i++) {
    foe.pos = { x: 12, y: 0, z: 12 };
    if (i === 240) { inp.mz = 0; stopDist = Math.hypot(me.pos.x - start.x, me.pos.z - start.z); }
    step(world, inp);
    const sp = Math.hypot(me.vel.x, me.vel.z);
    top = Math.max(top, sp);
  }
  const travelled = Math.hypot(me.pos.x - start.x, me.pos.z - start.z);
  // turn 90 degrees
  const inp2 = F.emptyInput(me.yaw); inp2.yaw = me.yaw; me.vel = { x: 0, y: 0, z: 0 };
  const targetYaw = me.yaw + Math.PI / 2;
  let turnT = -1;
  for (let i = 0; i < 360; i++) {
    foe.pos = { x: 12, y: 0, z: 12 };
    inp2.yaw = targetYaw;
    step(world, inp2);
    const d = Math.abs(Math.atan2(Math.sin(targetYaw - me.yaw), Math.cos(targetYaw - me.yaw)));
    if (turnT < 0 && d < 0.18) turnT = (i + 1) * DT;
  }
  console.log(`${label.padEnd(16)} armor=${F.armorMass(me).toFixed(1)}kg topSpeed≈${top.toFixed(2)}m/s 3sDist=${travelled.toFixed(1)}m coastAfterRelease≈${(travelled - stopDist).toFixed(2)}m turn90≈${turnT.toFixed(2)}s`);
}

console.log("\n== bot vs bot duel pace (autoPlay, seeds 1..6, diff 0.5) ==");
{
  let firstDeaths = [], deathsTotal = 0, traumaSum = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const world = createWorld({ mode: "duel", hero: "knight", difficulty: 0.5, seed });
    const inp = F.emptyInput(0);
    let firstDeath = -1, deaths = 0;
    const prevAlive = new Map(world.fighters.map((f) => [f.id, f.alive]));
    for (let i = 0; i < 120 * 180; i++) {
      step(world, inp, true);
      for (const f of world.fighters) if (prevAlive.get(f.id) && !f.alive) { deaths++; if (firstDeath < 0) firstDeath = world.time; prevAlive.set(f.id, false); }
      for (const f of world.fighters) if (!prevAlive.get(f.id) && f.alive) prevAlive.set(f.id, true);
    }
    const trauma = world.fighters.reduce((a, f) => a + Object.values(f.injuries).reduce((x, q) => x + q.trauma, 0), 0);
    traumaSum += trauma; deathsTotal += deaths;
    if (firstDeath > 0) firstDeaths.push(firstDeath);
    console.log(`seed=${seed} firstDeath=${firstDeath < 0 ? "none" : firstDeath.toFixed(0) + "s"} deaths=${deaths} endTraumaSum=${trauma.toFixed(2)}`);
  }
  if (firstDeaths.length) console.log(`mean firstDeath=${(firstDeaths.reduce((a, b) => a + b, 0) / firstDeaths.length).toFixed(0)}s over ${firstDeaths.length}/6 seeds · totalDeaths=${deathsTotal}`);
}

console.log("\n== full cut: windup aimX=-1.1 settle, then +1.1 (mouse flick through) ==");
for (const id of ["dagger", "arming", "longsword", "mace", "axe", "spear", "halberd"]) {
  const { world, me, foe } = freshFighter(id);
  const inp = F.emptyInput(me.yaw); inp.stance = "mid"; inp.grip = "normal";
  inp.attack = true; inp.aimX = -1.1;
  for (let i = 0; i < 240; i++) stepIsolated(world, foe, inp);
  let prevTip = F.tipWorld(me);
  inp.aimX = 1.1;
  let peakTip = 0, tPeak = 0, peakTipU = 0;
  for (let i = 0; i < 360; i++) {
    stepIsolated(world, foe, inp);
    const tip = F.tipWorld(me);
    const ts = Math.hypot(tip.x - prevTip.x, tip.y - prevTip.y, tip.z - prevTip.z) / DT;
    prevTip = tip;
    if (ts > peakTip) { peakTip = ts; tPeak = (i + 1) * DT; }
  }
  console.log(`${id.padEnd(10)} peakTip=${peakTip.toFixed(1)}m/s @${tPeak.toFixed(2)}s fatigueAfter=${me.fatigue.toFixed(3)}`);
}
console.log("\n== thrust (F): peak tip axial speed ==");
for (const id of ["dagger", "arming", "longsword", "spear", "halberd"]) {
  const { world, me, foe } = freshFighter(id);
  const inp = F.emptyInput(me.yaw); inp.stance = "mid";
  for (let i = 0; i < 120; i++) stepIsolated(world, foe, inp);
  let prevTip = F.tipWorld(me);
  let peak = 0, tPeak = 0;
  for (let i = 0; i < 180; i++) {
    inp.thrust = i === 0;
    stepIsolated(world, foe, inp);
    const tip = F.tipWorld(me);
    const d = Math.hypot(tip.x - prevTip.x, tip.y - prevTip.y, tip.z - prevTip.z) / DT;
    prevTip = tip;
    if (d > peak) { peak = d; tPeak = (i + 1) * DT; }
  }
  console.log(`${id.padEnd(10)} peakTip=${peak.toFixed(1)}m/s @${tPeak.toFixed(2)}s`);
}
