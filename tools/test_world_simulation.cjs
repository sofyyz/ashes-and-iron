/*
 * Deterministic smoke test for the pure TypeScript combat simulation.
 * It runs without Babylon.js or a browser and is used by local checks / CI.
 */
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

require.extensions[".ts"] = function loadTypeScript(module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  module._compile(output, filename);
};

const { createWorld, step } = require(path.resolve(__dirname, "../src/game/world.ts"));
const { emptyInput } = require(path.resolve(__dirname, "../src/game/fighter.ts"));

const modes = ["duel", "siege3", "siege5"];
const durationSeconds = 60;
const stepsPerSecond = 120;

for (const mode of modes) {
  const world = createWorld({ mode, hero: "knight", difficulty: 0.6, seed: 1337 });
  const input = emptyInput(world.fighters[0].yaw);
  const targetSteps = durationSeconds * stepsPerSecond;

  for (let i = 0; i < targetSteps && world.winner === null; i += 1) {
    step(world, input);
    for (const fighter of world.fighters) {
      const values = [
        fighter.pos.x, fighter.pos.y, fighter.pos.z,
        fighter.vel.x, fighter.vel.y, fighter.vel.z,
        fighter.lean.x, fighter.lean.y, fighter.lean.z,
        fighter.leanVel.x, fighter.leanVel.y, fighter.leanVel.z,
      ];
      for (const part of fighter.parts) {
        values.push(part.p.x, part.p.y, part.p.z, part.vel.x, part.vel.y, part.vel.z);
      }
      if (!values.every(Number.isFinite)) {
        throw new Error(`${mode}: non-finite physics state for fighter ${fighter.id} at step ${world.steps}`);
      }
    }
  }

  if (world.steps < targetSteps && world.winner === null) {
    throw new Error(`${mode}: simulation stopped early at ${world.steps}/${targetSteps} steps`);
  }
  console.log(`${mode.padEnd(7)} ${String(world.steps).padStart(5)} steps · ${String(world.fighters.length).padStart(2)} fighters · ${world.time.toFixed(1)}s · finite physics`);
}
