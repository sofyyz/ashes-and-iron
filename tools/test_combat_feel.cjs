/*
 * Combat-feel regression test. Asserts the *measured* handling targets of the
 * Half Sword-style rework (not just that physics stays finite):
 *  - armour/material outcomes for representative committed-blow energies
 *  - severing only from honest heavy cuts through weak protection
 *  - weapon step-response spread (dagger snaps, halberd lumbers)
 *  - full-cut peak tip speed arrives late, not as an instant flick
 *  - armour load costs pace and turning time
 * Run via `npm run test:combat` (also part of `npm run check`).
 */
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

require.extensions[".ts"] = function loadTypeScript(module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(
    ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText,
    filename
  );
};

const root = path.resolve(__dirname, "..");
const { createWorld, step, giveShield, DT } = require(path.join(root, "src/game/world.ts"));
const F = require(path.join(root, "src/game/fighter.ts"));
const { applyHit } = require(path.join(root, "src/game/combat.ts"));
const { WEAPONS } = require(path.join(root, "src/game/data.ts"));

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
}

/* ── armour outcomes at committed-blow energies ─────────────────────────── */

function freshTarget(armorByZone) {
  const world = createWorld({ mode: "duel", hero: "knight", difficulty: 0.35, seed: 5 });
  const target = world.fighters[1];
  target.armor = { head: null, torso: null, arms: null, hands: null, legs: null };
  for (const [zone, id] of Object.entries(armorByZone)) target.armor[zone] = { id, cond: 1 };
  return { world, target };
}
const hit = (over) => ({
  energy: 45, type: "cut", capsule: 1, t: 0.5,
  point: { x: 0, y: 1.3, z: 0 }, dir: { x: 0, y: 0, z: 1 }, incidence: 1,
  attacker: null, weapon: WEAPONS.longsword, ...over,
});

{
  const { world, target } = freshTarget({ torso: "breastplate" });
  const r = applyHit(world, target, hit({}));
  check("longsword cut (45J) does not penetrate plate", r.penetrated === 0 && target.injuries.torso.trauma < 0.05, `pen=${r.penetrated.toFixed(1)} trauma=${target.injuries.torso.trauma.toFixed(3)}`);
}
{
  const { world, target } = freshTarget({ torso: "gambeson" });
  const r = applyHit(world, target, hit({}));
  check("longsword cut (45J) wounds gambeson seriously", r.penetrated > 15 && target.injuries.torso.trauma > 0.15, `pen=${r.penetrated.toFixed(1)} trauma=${target.injuries.torso.trauma.toFixed(2)}`);
}
{
  const { world, target } = freshTarget({ torso: "breastplate" });
  const r = applyHit(world, target, hit({ energy: 50, type: "blunt", weapon: WEAPONS.mace }));
  check("mace blunt (50J) thumps through plate (transfer, not penetration)", target.injuries.torso.trauma > 0.08, `pen=${r.penetrated.toFixed(1)} trauma=${target.injuries.torso.trauma.toFixed(2)}`);
}
{
  const { world, target } = freshTarget({ torso: "mail" });
  const r = applyHit(world, target, hit({ energy: 70, type: "pierce", weapon: WEAPONS.spear }));
  check("spear thrust (70J) bites mail", r.penetrated > 20 && target.injuries.torso.trauma > 0.25, `pen=${r.penetrated.toFixed(1)} trauma=${target.injuries.torso.trauma.toFixed(2)}`);
}
{
  const { world, target } = freshTarget({ torso: "breastplate" });
  const r = applyHit(world, target, hit({ energy: 70, type: "pierce", weapon: WEAPONS.spear }));
  check("spear thrust (70J) does not penetrate plate proper", r.penetrated === 0, `pen=${r.penetrated.toFixed(1)}`);
}
{
  const { world, target } = freshTarget({ torso: "gambeson" });
  applyHit(world, target, hit({ energy: 90, type: "cut", capsule: 3, weapon: WEAPONS.halberd }));
  check("halberd cut (90J) through cloth severs arm", target.injuries.lArm.severed === true);
}
{
  const { world, target } = freshTarget({ arms: "vambraces" });
  applyHit(world, target, hit({ energy: 90, type: "cut", capsule: 3, weapon: WEAPONS.halberd }));
  check("halberd cut (90J) does not sever plate-protected arm", target.injuries.lArm.severed === false);
}

/* ── measured weapon handling ───────────────────────────────────────────── */

const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };
const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));

function equipped(weaponId) {
  const world = createWorld({ mode: "duel", hero: "knight", difficulty: 0.35, seed: 42 });
  const me = world.fighters[0];
  const foe = world.fighters[1];
  me.weapon = { id: weaponId, hand: { x: 0.12, y: 1.2, z: 0.34 }, handVel: { x: 0, y: 0, z: 0 }, dir: norm3(0.02, 0.08, 0.99), omega: { x: 0, y: 0, z: 0 }, integrity: 1, broken: false, fire: 0, stuck: null };
  me.shield = null;
  if (WEAPONS[weaponId].shield) giveShield(me);
  me.fatigue = 0;
  const run = (inp, steps) => {
    for (let i = 0; i < steps; i++) {
      foe.pos = { x: 12, y: 0, z: 12 };
      foe.vel = { x: 0, y: 0, z: 0 };
      step(world, inp);
    }
  };
  return { world, me, run };
}

function stepResponseT80(weaponId) {
  // Pass 1: settle at full aim to learn the true swept angle of this weapon.
  const a = equipped(weaponId);
  const inpA = F.emptyInput(a.me.yaw);
  inpA.stance = "mid";
  a.run(inpA, 120);
  const startA = { ...a.me.weapon.dir };
  inpA.attack = true; inpA.aimX = 1.1;
  a.run(inpA, 240);
  const full = ang(startA, a.me.weapon.dir);
  // Pass 2: fresh fighter, time to cover 80% of that swept angle.
  const b = equipped(weaponId);
  const inp = F.emptyInput(b.me.yaw);
  inp.stance = "mid";
  b.run(inp, 120);
  const startB = { ...b.me.weapon.dir };
  inp.attack = true; inp.aimX = 1.1;
  for (let i = 0; i < 360; i++) {
    b.run(inp, 1);
    if (ang(startB, b.me.weapon.dir) >= full * 0.8) return (i + 1) * DT;
  }
  return Infinity;
}

function fullCut(weaponId) {
  const { me, run } = equipped(weaponId);
  const inp = F.emptyInput(me.yaw);
  inp.stance = "mid";
  inp.attack = true; inp.aimX = -1.1;
  run(inp, 240);
  let prevTip = F.tipWorld(me);
  inp.aimX = 1.1;
  let peak = 0, tPeak = Infinity;
  for (let i = 0; i < 360; i++) {
    run(inp, 1);
    const tip = F.tipWorld(me);
    const s = Math.hypot(tip.x - prevTip.x, tip.y - prevTip.y, tip.z - prevTip.z) / DT;
    prevTip = tip;
    if (s > peak) { peak = s; tPeak = (i + 1) * DT; }
  }
  return { peak, tPeak };
}

const tDagger = stepResponseT80("dagger");
const tHalberd = stepResponseT80("halberd");
check("dagger comes around fast (t80 < 0.22s)", tDagger < 0.22, `t80=${tDagger.toFixed(2)}s`);
check("halberd lumbers (t80 > 0.38s and > 2.2× dagger)", tHalberd > 0.38 && tHalberd > tDagger * 2.2, `t80=${tHalberd.toFixed(2)}s vs dagger ${tDagger.toFixed(2)}s`);

const swordCut = fullCut("longsword");
const halberdCut = fullCut("halberd");
check("longsword full cut peaks late and hard (≥0.14s, ≥6.5m/s)", swordCut.tPeak >= 0.14 && swordCut.peak >= 6.5, `peak=${swordCut.peak.toFixed(1)}m/s @${swordCut.tPeak.toFixed(2)}s`);
check("halberd peaks later than longsword", halberdCut.tPeak > swordCut.tPeak, `halberd @${halberdCut.tPeak.toFixed(2)}s vs longsword @${swordCut.tPeak.toFixed(2)}s`);

/* ── armour load: pace and turning ──────────────────────────────────────── */

function movementProfile(stripArmor) {
  const world = createWorld({ mode: "duel", hero: "knight", difficulty: 0.35, seed: 7 });
  const me = world.fighters[0];
  const foe = world.fighters[1];
  if (stripArmor) for (const z of Object.keys(me.armor)) me.armor[z] = null;
  const inp = F.emptyInput(me.yaw);
  inp.yaw = me.yaw; inp.mz = 1;
  let top = 0;
  for (let i = 0; i < 300; i++) {
    foe.pos = { x: 12, y: 0, z: 12 };
    step(world, inp);
    top = Math.max(top, Math.hypot(me.vel.x, me.vel.z));
  }
  const inp2 = F.emptyInput(me.yaw);
  me.vel = { x: 0, y: 0, z: 0 };
  const targetYaw = me.yaw + Math.PI / 2;
  let turnT = Infinity;
  for (let i = 0; i < 420; i++) {
    foe.pos = { x: 12, y: 0, z: 12 };
    inp2.yaw = targetYaw;
    step(world, inp2);
    const d = Math.abs(Math.atan2(Math.sin(targetYaw - me.yaw), Math.cos(targetYaw - me.yaw)));
    if (d < 0.18) { turnT = (i + 1) * DT; break; }
  }
  return { top, turnT, armorKg: F.armorMass(me) };
}

const plated = movementProfile(false);
const bare = movementProfile(true);
check("full plate costs >10% pace vs unarmoured", plated.top < bare.top * 0.9, `plate ${plated.top.toFixed(2)}m/s (${plated.armorKg.toFixed(0)}kg) vs bare ${bare.top.toFixed(2)}m/s`);
check("full plate turns 90° deliberately (>0.85s)", plated.turnT > 0.85, `turn90=${plated.turnT.toFixed(2)}s`);

if (failures) {
  console.error(`\n${failures} combat-feel check(s) failed`);
  process.exit(1);
}
console.log("\ncombat feel checks passed");
