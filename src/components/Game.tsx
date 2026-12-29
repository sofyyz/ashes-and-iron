"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Audio } from "@/game/audio";
import { ARMOR, HEROES, WEAPONS } from "@/game/data";
import { GRIP_NAMES, STANCES, STANCE_NAMES, emptyInput, hasWeapon, type Fighter, type Grip, type Stance } from "@/game/fighter";
type RendererInstance = InstanceType<(typeof import("@/game/render"))["Renderer"]>;
import {
  DT, createWorld, getFighter, interact, step, swapWeapon, switchBody, throwWeapon, castAbility,
  type MatchConfig, type Mode, type World,
} from "@/game/world";
import { CONTROLS } from "@/lib/controls";
import { ForgeModal, Modal, TreeModal } from "./GameModals";

type Panel = "none" | "pause" | "help" | "tree" | "forge";

interface Hud {
  time: number;
  sensations: string[];
  senses: string[];
  log: string[];
  foe: { name: string; lines: string[] } | null;
  stance: Stance;
  grip: Grip;
  weapon: string;
  secondary: string;
  abilities: { name: string; cd: number; active: boolean }[];
  ash: number;
  iron: number;
  level: number;
  points: number;
  aim: [number, number, boolean, boolean];
  shrines: { name: string; progress: number; owner: number | null }[];
  relics: { integrity: number; barrier: boolean }[];
  region: string;
  blood: number;
  consciousness: number;
  hurt: number;
  dead: number | null;
  locked: boolean;
  double: boolean;
  recording: boolean;
  winner: number | null;
  map: { x: number; z: number; c: string; me: boolean }[];
}

function sensationsOf(f: Fighter) {
  const out: string[] = [];
  const i = f.injuries;
  if (f.fatigue > 0.75) out.push("Вы задыхаетесь, оружие наливается свинцом.");
  else if (f.fatigue > 0.4) out.push("Дыхание тяжёлое.");
  for (const [key, name] of [["rArm", "Правая рука"], ["lArm", "Левая рука"], ["lLeg", "Левая нога"], ["rLeg", "Правая нога"]] as const) {
    const p = i[key];
    if (p.severed) out.push(`${name}: потеряна.`);
    else if (p.fracture) out.push(`${name}: перелом.`);
    else if (p.trauma > 0.55) out.push(`${name} почти не слушается.`);
    else if (p.trauma > 0.01) out.push(`${name} ранена.`);
  }
  if (i.torso.trauma > 0.8) out.push("Каждый вдох отзывается болью в груди.");
  else if (i.torso.trauma > 0.02) out.push("Бок саднит.");
  if (f.consciousness < 0.5) out.push("Мир плывёт перед глазами.");
  else if (i.head.trauma > 0.2) out.push("В ушах звенит.");
  const bleed = Object.values(i).reduce((a, p) => a + p.bleed, 0);
  if (f.blood < 0.7) out.push("Холод. Крови почти не осталось.");
  else if (bleed > 0.003) out.push("Тёплая кровь течёт под одеждой.");
  if (!out.length) out.push("Вы целы, руки тверды.");
  return out;
}

function readFoe(f: Fighter) {
  const lines = [hasWeapon(f) ? WEAPONS[f.weapon.id].name : f.kind === "hound" ? "Клыки" : "Безоружен"];
  if (f.kind === "graveknight") lines.push("тяжёлый страж · длинная алебарда");
  const armor = Object.values(f.armor).filter(Boolean).map((p) => ARMOR[p!.id].name.toLowerCase() + (p!.cond < 0.5 ? " (помят)" : ""));
  lines.push(armor.length ? armor.join(", ") : "без доспеха");
  const state: string[] = [];
  if (f.ragdoll > 0) state.push("лежит");
  else if (Math.hypot(f.lean.x, f.lean.z) > 0.18) state.push("шатается");
  if (f.fatigue > 0.55) state.push("тяжело дышит");
  if (f.blood < 0.8) state.push("бледен от потери крови");
  if (f.injuries.rArm.trauma > 0.3 || f.injuries.lArm.trauma > 0.3) state.push("бережёт руку");
  if (f.injuries.lLeg.trauma + f.injuries.rLeg.trauma > 0.3) state.push("хромает");
  if (f.injuries.head.trauma > 0.4) state.push("оглушён");
  if (f.shield && f.shield.hp < f.shield.max * 0.5) state.push("щит треснул");
  lines.push(state.length ? state.join(" · ") : "держится уверенно");
  return lines;
}

const REGION_LIST: [string, number, number, number][] = [
  ["Разрушенная крепость", 6, 28, 18], ["Затопленные катакомбы", 0, -30, 17], ["Проклятый лес", -28, 24, 17],
  ["Заброшенное поселение", -20, -18, 13], ["Центральное святилище", 0, 0, 11], ["Убежище Пепла", -52, 0, 13], ["Убежище Железа", 52, 0, 13],
];

function Arena({ config, onExit }: { config: MatchConfig; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const panelRef = useRef<Panel>("help");
  const [panel, setPanelState] = useState<Panel>("help");
  const [hud, setHud] = useState<Hud | null>(null);
  const [world] = useState<World>(() => createWorld(config));
  const [saved, setSaved] = useState("");
  const [booted, setBooted] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const audioRef = useRef<Audio | null>(null);

  const setPanel = useCallback((p: Panel) => {
    panelRef.current = p;
    setPanelState(p);
    if (p !== "none" && document.pointerLockElement) document.exitPointerLock();
  }, []);

  const resume = () => {
    audioRef.current?.start();
    setPanel("none");
    try {
      const r = canvasRef.current?.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => {});
    } catch {
      /* pointer lock unavailable (embedded preview): mouse movement still works */
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const w = world;
    worldRef.current = w;
    // The renderer (Babylon) is imported lazily below: the match screen and
    // its help modal are fully interactive while the 3D scene loads, and a
    // WebGL/import failure surfaces as a recoverable error overlay instead
    // of an endless loading text.
    let renderer: RendererInstance | null = null;
    let cancelled = false;
    const audio = new Audio();
    audioRef.current = audio;

    const keys = new Set<string>();
    const hero = getFighter(w, w.heroId)!;
    let yaw = hero.yaw;
    let pitch = 0.18;
    // The weapon cursor is a temporary relative gesture, never a second camera axis.
    // It returns to the selected guard after releasing LMB/RMB so every new action starts centred.
    let aimX = 0;
    let aimY = 0;
    let weaponSensitivity = 0.0050;
    let mouseCaptured = false;
    let lastClientX = 0;
    let lastClientY = 0;
    let attack = false;
    let guard = false;
    let thrust = false;
    let kick = false;
    let dash = false;
    let stance: Stance = "mid";
    let grip: Grip = "normal";
    let lockId = 0;
    let hadLock = false;
    let posted = false;

    const body = () => getFighter(w, w.controlledId)!;
    const toggleLock = () => {
      if (lockId) {
        lockId = 0;
        return;
      }
      const me = body();
      let best = 16;
      for (const f of w.fighters) {
        if (!f.alive || f.team === me.team) continue;
        const dx = f.pos.x - me.pos.x;
        const dz = f.pos.z - me.pos.z;
        const d = Math.hypot(dx, dz);
        const facing = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / (d || 1);
        const score = d * (1.6 - facing);
        if (d < 14 && score < best) {
          best = score;
          lockId = f.id;
        }
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (["Tab", "Space", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) e.preventDefault();
      const open = panelRef.current;
      if (e.code === "KeyP" || e.code === "Escape") return setPanel(open === "none" ? "pause" : "none");
      if (e.code === "KeyK") return setPanel(open === "tree" ? "none" : "tree");
      if (e.code === "KeyB") return setPanel(open === "forge" ? "none" : "forge");
      if (e.code === "KeyH") return setPanel(open === "help" ? "none" : "help");
      if (open !== "none") return;
      keys.add(e.code);
      if (e.repeat) return;
      const me = body();
      if (e.code === "KeyF") thrust = true;
      if (e.code === "KeyR") kick = true;
      if (e.code === "Space") dash = true;
      if (e.code === "KeyC") toggleLock();
      if (e.code === "BracketLeft") weaponSensitivity = clamp(weaponSensitivity - 0.0005, 0.0035, 0.010);
      if (e.code === "BracketRight") weaponSensitivity = clamp(weaponSensitivity + 0.0005, 0.0035, 0.010);
      if (e.code === "KeyQ") stance = STANCES[(STANCES.indexOf(stance) + 3) % 4];
      if (e.code === "KeyE") stance = STANCES[(STANCES.indexOf(stance) + 1) % 4];
      if (e.code === "Tab") {
        switchBody(w);
        yaw = body().yaw;
      }
      if (!me.alive || me.ragdoll > 0) return;
      if (e.code === "KeyG") interact(w, me);
      if (e.code === "KeyX") swapWeapon(w, me);
      if (e.code === "KeyT") throwWeapon(w, me);
      const ability = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
      if (ability >= 0) castAbility(w, me, ability);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onDown = (e: MouseEvent) => {
      if (panelRef.current !== "none") return;
      audio.start();
      if (e.button === 1) {
        e.preventDefault();
        toggleLock();
        return;
      }
      if (e.button !== 0 && e.button !== 2) return;
      // A fresh gesture always starts from the selected guard, never from the cursor's
      // previous screen position or a residual side-offset from the previous swing.
      if (!attack && !guard) aimX = aimY = 0;
      // Attack and guard are exclusive control modes. Pressing RMB during a swing cleanly
      // transitions into a guard instead of feeding both targets to the weapon solver.
      if (e.button === 0) { attack = true; guard = false; }
      if (e.button === 2) { guard = true; attack = false; }
      mouseCaptured = true;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      if (!document.pointerLockElement) {
        try {
          const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
          r?.catch?.(() => {});
        } catch {
          /* Pointer lock may be unavailable in embedded previews; drag fallback remains active. */
        }
      }
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) attack = false;
      if (e.button === 2) guard = false;
      mouseCaptured = attack || guard;
      // Release returns the weapon target immediately to the selected guard. The simulated
      // weapon itself still needs time to recover under inertia; it is never teleported.
      if (!mouseCaptured) aimX = aimY = 0;
    };
    const onMove = (e: MouseEvent) => {
      if (panelRef.current !== "none") return;
      const locked = document.pointerLockElement === canvas;
      if (!locked && !mouseCaptured && e.target !== canvas) return;
      // Pointer-lock deltas are reliable at screen edges. In fallback mode use client
      // coordinates while a button is held, so a swing does not stop at the canvas border.
      let dx = e.movementX;
      let dy = e.movementY;
      if (!locked && mouseCaptured) {
        dx = e.clientX - lastClientX;
        dy = e.clientY - lastClientY;
      }
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      // Preserve fast fencing gestures while preventing a single lost-frame spike from
      // snapping the target through the entire control plane.
      dx = clamp(dx, -150, 150);
      dy = clamp(dy, -150, 150);
      if (attack || guard) {
        // LMB/RMB own the mouse exclusively while pressed. Mouse travel maps to a broad,
        // symmetrical weapon plane: left/right for lateral cuts, up/down for high/low lines.
        w.aimWork = Math.min(2.5, w.aimWork + Math.hypot(dx, dy) / 150);
        aimX = clamp(aimX + dx * weaponSensitivity, -1.25, 1.25);
        aimY = clamp(aimY - dy * weaponSensitivity, -1.2, 1.2);
        // A tiny dead zone prevents sensor noise from biasing the next cut to one side.
        if (Math.abs(aimX) < 0.018) aimX = 0;
        if (Math.abs(aimY) < 0.018) aimY = 0;
      } else {
        // Free look always controls the camera when no weapon action is held.
        yaw += dx * 0.00135;
        pitch = clamp(pitch + dy * 0.00085, -0.42, 0.58);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (panelRef.current !== "none") return;
      const order: Grip[] = ["half", "normal", "long"];
      grip = order[clamp(order.indexOf(grip) + (e.deltaY > 0 ? -1 : 1), 0, 2)];
    };
    const onContext = (e: Event) => e.preventDefault();
    const onLockChange = () => {
      if (document.pointerLockElement === canvas) hadLock = true;
      else if (hadLock && panelRef.current === "none" && w.winner === null) {
        hadLock = false;
        setPanel("pause");
      }
    };
    const onBlur = () => {
      keys.clear();
      attack = guard = thrust = kick = dash = false;
      mouseCaptured = false;
      aimX = aimY = 0;
    };
    const onResize = () => renderer?.resize();

    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("mousemove", onMove);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onContext);
    document.addEventListener("pointerlockchange", onLockChange);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);

    let last = performance.now();
    let acc = 0;
    let hudT = 0;

    const boot = async () => {
      try {
        const mod = await import("@/game/render");
        if (cancelled) return;
        renderer = new mod.Renderer(canvas, w);
        last = performance.now();
        setBooted(true);
        renderer.engine.runRenderLoop(() => {
      const r = renderer;
      if (!r) return;
      const now = performance.now();
      const frame = Math.min(0.08, (now - last) / 1000);
      last = now;
      const paused = panelRef.current !== "none";

      let lock = lockId ? getFighter(w, lockId) ?? null : null;
      if (lock && (!lock.alive || Math.hypot(lock.pos.x - body().pos.x, lock.pos.z - body().pos.z) > 20)) {
        lock = null;
        lockId = 0;
      }
      // Target lock is informational/target selection only. It must never rotate the camera
      // behind the player's back or hijack mouse input during a committed sword action.
      if (keys.has("KeyZ")) r.camDistance = clamp(r.camDistance - frame * 2.2, 2.15, 5.8);
      if (keys.has("KeyV")) r.camDistance = clamp(r.camDistance + frame * 2.2, 2.15, 5.8);

      if (!paused) {
        // Re-centre the weapon hand towards its selected guard after every action.
        // This removes the old persistent side-bias that made the next swing start crooked.
        if (!attack && !guard) {
          const recenter = 1 - Math.exp(-frame * 2.8);
          aimX += (0 - aimX) * recenter;
          aimY += (0 - aimY) * recenter;
          if (Math.abs(aimX) < 0.004) aimX = 0;
          if (Math.abs(aimY) < 0.004) aimY = 0;
        }
        acc += frame;
        const controlled = w.controlledId;
        while (acc >= DT) {
          const input = emptyInput(yaw);
          input.mx = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
          input.mz = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
          Object.assign(input, { aimX, aimY, attack, guard, thrust, kick, dash, stance, grip });
          step(w, input);
          thrust = kick = dash = false;
          w.aimWork *= 0.97;
          acc -= DT;
        }
        if (controlled !== w.controlledId) {
          yaw = body().yaw;
          lockId = 0;
        }
        const me = body();
        const listener = me.pos;
        for (const fx of w.fx) audio.play(fx.type, 1 / (1 + Math.hypot(fx.pos.x - listener.x, fx.pos.z - listener.z) / (fx.type === "bell" ? 30 : 5)));
        audio.body(frame, me.fatigue, me.blood);
      }
      r.render(paused ? 0 : frame, yaw, pitch, lock);

      hudT -= frame;
      if (hudT <= 0) {
        hudT = 0.1;
        const me = body();
        const owner = getFighter(w, w.heroId)!;
        let foe = lock;
        if (!foe) {
          let best = 7;
          for (const f of w.fighters) {
            if (!f.alive || f.team === me.team) continue;
            const dx = f.pos.x - me.pos.x;
            const dz = f.pos.z - me.pos.z;
            const d = Math.hypot(dx, dz);
            if (d < best && (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / (d || 1) > 0.7) {
              best = d;
              foe = f;
            }
          }
        }
        setHud({
          time: w.time,
          sensations: sensationsOf(me),
          senses: w.senses.filter((s) => w.time - s.t < 4).map((s) => s.text).slice(-3),
          log: w.log.filter((l) => w.time - l.t < 9).map((l) => l.text).slice(-5),
          foe: foe ? { name: foe.name, lines: readFoe(foe) } : null,
          stance,
          grip,
          weapon: hasWeapon(me) ? WEAPONS[me.weapon.id].name + (me.weapon.broken ? " (сломан)" : me.weapon.stuck ? " (застрял!)" : "") : "Безоружен",
          secondary: me.secondary ? WEAPONS[me.secondary].name : "—",
          abilities: HEROES[owner.heroId].abilities.map((a) => ({
            name: a.name,
            cd: Math.max(0, owner.cooldowns[a.id] ?? 0),
            active: (a.id === "record" && w.record.active) || (a.id === "replay" && w.record.playing >= 0) || (a.id === "root" && owner.buffs.root > 0),
          })),
          ash: owner.ash,
          iron: owner.iron,
          level: owner.level,
          points: owner.points,
          aim: [aimX, aimY, attack, guard],
          shrines: w.shrines.map((s) => ({ name: s.name, progress: s.progress, owner: s.owner })),
          relics: w.relics.map((r) => ({ integrity: r.integrity, barrier: w.barrier[r.team] })),
          region: config.mode === "duel" ? "Ристалище" : REGION_LIST.find(([, x, z, r]) => Math.hypot(me.pos.x - x, me.pos.z - z) < r)?.[0] ?? "Пустоши",
          blood: me.blood,
          consciousness: me.consciousness,
          hurt: w.hurtFlash,
          dead: owner.alive || me.alive ? null : Math.max(0, (config.mode === "duel" ? 5 : 8 + owner.level) - owner.deadTime),
          locked: !!lock,
          double: w.fighters.some((f) => f.isDouble && f.ownerId === w.heroId && f.alive),
          recording: w.record.active,
          winner: w.winner,
          map: w.fighters
            .filter((f) => f.alive && (f.team === me.team || Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) < 14))
            .map((f) => ({ x: f.pos.x, z: f.pos.z, c: f.team === 0 ? "#f97316" : f.team === 1 ? "#60a5fa" : "#a3a380", me: f.id === me.id })),
        });
        if (w.winner !== null && !posted) {
          posted = true;
          if (document.pointerLockElement) document.exitPointerLock();
          fetch("/api/matches", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              hero: config.hero, mode: config.mode, difficulty: config.difficulty, victory: w.winner === 0,
              duration: Math.round(w.time), ...w.stats, chronicle: w.log.slice(-40),
            }),
          })
            .then(async (r) => {
              const data = await r.json().catch(() => ({}));
              if (r.ok) setSaved("Матч занесён в летопись.");
              else if (data.error === "persistence_disabled") setSaved("Матч завершён. Летопись не сохраняется: задайте DATABASE_URL.");
              else setSaved("Матч завершён, но сохранить летопись не удалось.");
            })
            .catch(() => setSaved("Матч завершён, но соединение с летописью недоступно."));
        }
      }
        });
      } catch (e) {
        if (!cancelled) setBootError(e instanceof Error ? e.message : String(e));
      }
    };
    void boot();

    return () => {
      cancelled = true;
      renderer?.engine.stopRenderLoop();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContext);
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
      if (document.pointerLockElement) document.exitPointerLock();
      renderer?.dispose();
      audio.dispose();
    };
  }, [config, setPanel, world]);

  const h = hud;
  const bloodLoss = h ? Math.min(0.9, Math.max(h.hurt * 0.8, (1 - h.blood) * 1.9)) : 0;
  const haze = h ? 1 - h.consciousness : 0;
  const clock = h ? `${Math.floor(h.time / 60)}:${String(Math.floor(h.time % 60)).padStart(2, "0")}` : "0:00";

  return (
    <div className="fixed inset-0 overflow-hidden bg-black text-stone-200 select-none">
      <canvas ref={canvasRef} className="h-full w-full outline-none" style={{ filter: haze > 0.05 ? `blur(${haze * 4}px) saturate(${1 - haze * 0.8})` : undefined }} />
      {!booted && !bootError && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/60 px-4 text-center">
          <p className="font-serif text-2xl text-amber-100">Разжигаем горн…</p>
          <p className="max-w-md text-xs leading-5 text-stone-400">Загружаем 3D-сцену. На слабом соединении первый запуск может занять до минуты — экран выбора боя уже готов, дело только за кузницей.</p>
        </div>
      )}
      {bootError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-4">
          <div className="max-w-md text-center">
            <p className="font-serif text-3xl text-red-300">Горн не разгорелся</p>
            <p className="mt-2 text-sm text-stone-300">Не удалось запустить 3D-сцену: {bootError}</p>
            <p className="mt-1 text-xs leading-5 text-stone-500">Чаще всего браузеру недоступен WebGL. Включите аппаратное ускорение в настройках браузера и попробуйте снова.</p>
            <div className="mt-4 flex justify-center gap-3">
              <button onClick={() => window.location.reload()} className="rounded bg-amber-700 px-5 py-2 text-amber-50 hover:bg-amber-600">Попробовать снова</button>
              <button onClick={onExit} className="rounded border border-stone-600 px-5 py-2 text-stone-200 hover:border-amber-400">В лагерь</button>
            </div>
          </div>
        </div>
      )}
      <div className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset 0 0 ${120 + bloodLoss * 220}px ${20 + bloodLoss * 90}px rgba(${bloodLoss > 0.05 ? "110,0,0" : "0,0,0"},${0.55 + bloodLoss * 0.4})` }} />

      {h && (
        <div className="pointer-events-none absolute inset-0 text-shadow-sm">
          {/* objectives */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 text-center">
            <div className="flex items-center gap-3 rounded bg-black/45 px-4 py-2 text-xs">
              {h.relics[0] && <span className="text-orange-400">{h.relics[0].barrier ? "⛨" : "⚠"} Реликвия Пепла {Math.ceil(h.relics[0].integrity / 10)}%</span>}
              {h.shrines.map((s) => (
                <span key={s.name} title={s.name} className="flex flex-col items-center">
                  <span className={`block h-3 w-3 rotate-45 border ${s.owner === 0 ? "border-orange-300 bg-orange-600" : s.owner === 1 ? "border-blue-300 bg-blue-600" : "border-stone-400 bg-stone-800"}`} />
                  <span className="mt-1 block h-0.5 w-8 bg-stone-700">
                    <span className={`block h-full ${s.progress >= 0 ? "bg-orange-500" : "bg-blue-500"}`} style={{ width: `${Math.abs(s.progress) * 100}%` }} />
                  </span>
                </span>
              ))}
              {h.relics[1] && <span className="text-blue-400">Реликвия Железа {Math.ceil(h.relics[1].integrity / 10)}% {h.relics[1].barrier ? "⛨" : "⚠"}</span>}
              <span className="text-stone-400">{clock}</span>
            </div>
            <p className="mt-1 font-serif text-sm text-amber-100/80">{h.region}</p>
          </div>

          {/* minimap */}
          {config.mode !== "duel" && (
            <svg viewBox="-64 -48 128 96" className="absolute top-3 left-3 w-40 rounded border border-stone-700/70 bg-black/55">
              {h.shrines.map((s, i) => {
                const [x, z] = [[0, 0], [2, 29], [0, -31]][i];
                return <rect key={s.name} x={x - 3} y={-z - 3} width="6" height="6" fill={s.owner === 0 ? "#c2410c" : s.owner === 1 ? "#1d4ed8" : "#57534e"} />;
              })}
              {[[-18, -14], [18, 10], [-50, 12], [50, 12]].map(([x, z]) => <text key={`${x}${z}`} x={x} y={-z + 2} fontSize="7" textAnchor="middle" fill="#d6b36a">⚒</text>)}
              {h.map.map((m, i) => <circle key={i} cx={m.x} cy={-m.z} r={m.me ? 2.6 : 1.6} fill={m.c} stroke={m.me ? "#fff" : "none"} />)}
            </svg>
          )}

          <div className="absolute top-20 right-3 max-w-80 space-y-1 text-right text-xs text-stone-300">
            {h.log.map((l, i) => <p key={i} className="rounded bg-black/40 px-2 py-0.5">{l}</p>)}
          </div>

          {h.foe && (
            <div className="absolute top-20 left-1/2 w-80 -translate-x-1/2 text-center text-xs">
              <p className="font-serif text-sm text-amber-100">{h.locked ? "◈ " : ""}{h.foe.name}</p>
              {h.foe.lines.map((l, i) => <p key={i} className={i === 2 ? "text-red-300" : "text-stone-300"}>{l}</p>)}
            </div>
          )}

          <div className="absolute bottom-40 left-1/2 -translate-x-1/2 text-center">
            {h.senses.map((s, i) => <p key={i + s} className="font-serif text-base text-amber-50 drop-shadow-[0_1px_3px_black]">{s}</p>)}
          </div>

          {/* body */}
          <div className="absolute bottom-3 left-3 max-w-72 rounded bg-black/45 p-3 text-xs">
            <p className="mb-1 font-serif text-sm text-amber-200">Ощущения тела</p>
            {h.sensations.map((s) => <p key={s} className="italic text-stone-300">{s}</p>)}
          </div>

          {/* weapon trajectory */}
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2">
            <p className="mb-1 text-[9px] uppercase tracking-[0.2em] text-stone-400">Линия оружия</p>
            <svg width="96" height="96" viewBox="-48 -48 96 96">
              <circle r="42" fill="rgba(0,0,0,0.42)" stroke={h.aim[2] ? "#ef4444" : h.aim[3] ? "#60a5fa" : "#78716c"} strokeWidth="1.5" />
              <circle r="25" fill="none" stroke="#57534e" strokeDasharray="2 4" />
              <line x1="-42" x2="42" y1="0" y2="0" stroke="#57534e" />
              <line y1="-42" y2="42" x1="0" x2="0" stroke="#57534e" />
              <line x1="0" y1="0" x2={clamp(h.aim[0] * 27, -36, 36)} y2={clamp(-h.aim[1] * 27, -36, 36)} stroke="#e7e5e4" strokeWidth="2.5" />
              <circle cx={clamp(h.aim[0] * 27, -36, 36)} cy={clamp(-h.aim[1] * 27, -36, 36)} r="5" fill={h.aim[2] ? "#ef4444" : h.aim[3] ? "#60a5fa" : "#e7e5e4"} />
            </svg>
          </div>

          {/* gear */}
          <div className="absolute right-3 bottom-3 w-64 rounded bg-black/50 p-3 text-xs">
            <p className="font-serif text-sm text-amber-100">{h.weapon}</p>
            <p className="text-stone-400">Запас (X): {h.secondary}</p>
            <p>{STANCE_NAMES[h.stance]} стойка · {GRIP_NAMES[h.grip]}</p>
            <div className="mt-2 space-y-1">
              {h.abilities.map((a, i) => (
                <p key={a.name} className={`flex justify-between rounded border px-2 py-0.5 ${a.active ? "border-cyan-400 text-cyan-200" : a.cd > 0 ? "border-stone-800 text-stone-500" : "border-stone-600"}`}>
                  <span>{i + 1}. {a.name}</span>
                  <span>{a.active ? "●" : a.cd > 0 ? a.cd.toFixed(0) : ""}</span>
                </p>
              ))}
            </div>
            <p className="mt-2 text-orange-300">Прах {h.ash} <span className="ml-2 text-slate-300">Железо {h.iron}</span> <span className="ml-2 text-amber-200">Ур. {h.level}</span></p>
            {h.points > 0 && <p className="animate-pulse text-amber-300">Очки развития: {h.points} — нажмите K</p>}
            {h.double && <p className="text-cyan-300">Двойник рядом — Tab сменить тело</p>}
          </div>

          {h.recording && <p className="absolute top-36 left-1/2 -translate-x-1/2 animate-pulse text-sm text-cyan-300">● Запись боевого отпечатка</p>}
          {h.dead !== null && h.winner === null && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40">
              <p className="font-serif text-4xl text-red-300">Вы пали</p>
              <p className="mt-2 text-sm">Возвращение через {h.dead.toFixed(0)} с</p>
            </div>
          )}
        </div>
      )}

      <div className="absolute top-3 right-3 z-10 flex gap-2 text-xs">
        <button onClick={() => setPanel("help")} className="rounded border border-stone-600 bg-black/60 px-2 py-1">Справка (H)</button>
        <button onClick={() => setPanel("tree")} className="rounded border border-stone-600 bg-black/60 px-2 py-1">Древо (K)</button>
        <button onClick={() => setPanel("forge")} className="rounded border border-stone-600 bg-black/60 px-2 py-1">Кузница (B)</button>
        <button onClick={() => setPanel("pause")} className="rounded border border-stone-600 bg-black/60 px-2 py-1">❚❚</button>
      </div>

      {panel === "tree" && world && <TreeModal world={world} onClose={resume} />}
      {panel === "forge" && world && <ForgeModal world={world} onClose={resume} />}
      {panel === "help" && (
        <Modal title="Как сражаться" onClose={resume}>
          <p className="mb-3 text-sm text-amber-100">
            Здесь нет готовых ударов. <b>Зажмите ЛКМ и проведите мышью по дуге — клинок следует за рукой с инерцией.</b> Тяжёлому оружию нужно время: сначала отведите клинок в сторону замаха и только потом ведите через цель — прямой взмах из стойки слабее и короче. Алебарда и секира разгоняются почти секунду и не останавливаются по команде; кинжал и короткий меч слушаются мгновенно, но бьют слабее. Горизонтальный жест ведёт рукоять через корпус и создаёт боковой рез; вертикальный жест меняет высоту линии для верхних и нижних ударов. Начинайте жест из центра, не кликайте повторно во время одного замаха. Отпустите ЛКМ: клинок дорисовывает дугу замаха до конца и возвращается в стойку, не телепортируясь, — встречный рывок в этот момент только мешает. Удерживайте ПКМ и ведите оружие в линию атаки для блока и парирования. Без нажатых кнопок мышь управляет камерой. Захват цели (C) не вращает камеру. Чувствительность оружия: [ / ].
          </p>
          <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {CONTROLS.map(([k, d]) => (
              <p key={k}><b className="inline-block min-w-28 text-amber-300">{k}</b> <span className="text-stone-300">{d}</span></p>
            ))}
          </div>
          {config.mode !== "duel" && (
            <p className="mt-3 text-sm text-stone-400">Цель: удерживайте 2 из 3 святилищ, чтобы сорвать барьер, затем разбейте оружием вражескую реликвию. Охота даёт прах, катакомбы — железо.</p>
          )}
          <button onClick={resume} className="mt-4 rounded bg-amber-700 px-6 py-2 font-serif text-lg text-amber-50 hover:bg-amber-600">В бой</button>
        </Modal>
      )}
      {panel === "pause" && (
        <Modal title="Пауза" onClose={resume}>
          <div className="flex flex-wrap gap-3">
            <button onClick={resume} className="rounded bg-amber-700 px-5 py-2 text-amber-50">Продолжить</button>
            <button
              onClick={() => {
                if (audioRef.current) audioRef.current.muted = !muted;
                setMuted(!muted);
              }}
              className="rounded border border-stone-600 px-5 py-2"
            >
              Звук: {muted ? "выкл" : "вкл"}
            </button>
            <button onClick={onExit} className="rounded border border-red-800 px-5 py-2 text-red-300">Покинуть матч</button>
          </div>
        </Modal>
      )}
      {h && h.winner !== null && world && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-4">
          <div className="max-w-md text-center">
            <p className={`font-serif text-5xl ${h.winner === 0 ? "text-amber-300" : "text-red-400"}`}>{h.winner === 0 ? "Победа" : "Поражение"}</p>
            <p className="mt-4 text-stone-300">
              Время {clock} · повержено героев {world.stats.kills} · чудовищ {world.stats.monsters} · смертей {world.stats.deaths} · отсечений {world.stats.severed} · расколото щитов {world.stats.shieldsBroken}
            </p>
            <p className="mt-2 text-sm text-stone-500">{saved}</p>
            <div className="mt-6 flex justify-center gap-3">
              <button onClick={onExit} className="rounded bg-amber-700 px-5 py-2 text-amber-50">В лагерь</button>
              <Link href="/chronicle" className="rounded border border-stone-600 px-5 py-2">Летопись</Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

const MODES: { id: Mode; name: string; desc: string; size: string; objective: string }[] = [
  { id: "duel", name: "Ристалище", desc: "Поединок для освоения физического боя.", size: "1 × 1", objective: "Победите соперника. Быстрый бой без экономики." },
  { id: "siege3", name: "Осада", desc: "Основной режим: святилища, охота и штурм крепости.", size: "3 × 3", objective: "Захватывайте святилища, откройте путь к реликвии врага." },
  { id: "siege5", name: "Великая осада", desc: "Больше бойцов, больше угроз и борьба за пространство.", size: "5 × 5", objective: "Командный штурм с теми же правилами мира и экипировки." },
];

const HERO_ART: Record<string, string> = {
  knight: "/images/portraits-ai/knight.webp",
  pyro: "/images/portraits-ai/pyro.webp",
  witness: "/images/portraits-ai/witness.webp",
  hunter: "/images/portraits-ai/hunter.webp",
};

const HERO_ARCHETYPE: Record<string, string> = {
  knight: "Передовая / Контроль пространства",
  pyro: "Магия / Зональный контроль",
  witness: "Тактика / Два управляемых тела",
  hunter: "Мобильность / Засады и дистанция",
};

function StatLine({ label, value }: { label: string; value: number }) {
  const percent = clamp(Math.round(value * 62), 8, 100);
  return (
    <div className="grid grid-cols-[76px_1fr_34px] items-center gap-2 text-[11px]">
      <span className="text-stone-400">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-stone-800">
        <span className="block h-full rounded-full bg-gradient-to-r from-amber-800 to-amber-300" style={{ width: `${percent}%` }} />
      </span>
      <span className="text-right tabular-nums text-stone-300">{Math.round(value * 100)}</span>
    </div>
  );
}

export default function Game() {
  const [mode, setMode] = useState<Mode>("duel");
  const [hero, setHero] = useState("knight");
  const [difficulty, setDifficulty] = useState(0.35);
  const [config, setConfig] = useState<MatchConfig | null>(null);

  if (config) return <Arena config={config} onExit={() => setConfig(null)} />;

  const h = HEROES[hero];
  const selectedMode = MODES.find((m) => m.id === mode)!;
  return (
    <main className="selection-screen min-h-screen overflow-hidden text-stone-200">
      <div className="selection-vignette pointer-events-none fixed inset-0" />
      <header className="relative z-10 mx-auto flex w-full max-w-[1440px] items-center justify-between px-5 py-5 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="selection-sigil flex h-10 w-10 items-center justify-center rounded-full border border-amber-700/60 text-lg text-amber-200">✦</span>
          <div>
            <p className="font-serif text-lg tracking-wide text-amber-100">Прах и Железо</p>
            <p className="text-[9px] uppercase tracking-[0.28em] text-stone-500">The Ashen Marches</p>
          </div>
        </div>
        <Link href="/" className="text-xs uppercase tracking-[0.2em] text-stone-400 transition hover:text-amber-200">← Вернуться в меню</Link>
      </header>

      <div className="relative z-10 mx-auto grid w-full max-w-[1440px] gap-8 px-5 pb-14 sm:px-8 lg:grid-cols-[minmax(0,1fr)_370px]">
        <section>
          <div className="mb-7 border-b border-stone-800/90 pb-5">
            <p className="text-[10px] uppercase tracking-[0.34em] text-amber-500">Подготовка к сражению · 01</p>
            <h1 className="mt-2 font-serif text-4xl text-amber-50 sm:text-5xl">Соберите свою судьбу</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-stone-400">Выберите поле боя и героя. Его оружие, броня и способности задают стартовый стиль — дальнейший билд вы построите прямо во время матча.</p>
          </div>

          <div className="mb-3 flex items-end justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.28em] text-stone-500">Шаг I</p>
              <h2 className="mt-1 font-serif text-2xl text-amber-100">Поле брани</h2>
            </div>
            <span className="text-xs text-stone-500">Выбран режим: <b className="text-amber-200">{selectedMode.size}</b></span>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {MODES.map((m, i) => (
              <button key={m.id} onClick={() => setMode(m.id)} aria-pressed={mode === m.id} className={`mode-card group relative overflow-hidden rounded-sm border p-4 text-left transition ${mode === m.id ? "mode-card-active border-amber-600/80 bg-amber-950/30" : "border-stone-800 bg-[#141312]/80 hover:border-stone-600"}`}>
                <span className="absolute right-3 top-2 font-serif text-4xl text-white/[0.035]">0{i + 1}</span>
                <span className="block text-[9px] uppercase tracking-[0.25em] text-stone-500">{m.size}</span>
                <span className={`mt-2 block font-serif text-xl ${mode === m.id ? "text-amber-100" : "text-stone-200"}`}>{m.name}</span>
                <span className="mt-2 block min-h-10 text-xs leading-5 text-stone-400">{m.desc}</span>
                <span className={`mt-4 block h-px w-full ${mode === m.id ? "bg-amber-700/80" : "bg-stone-800"}`} />
                <span className="mt-2 block text-[10px] leading-4 text-stone-500">{m.objective}</span>
                {mode === m.id && <span className="absolute bottom-3 right-3 text-amber-300">✦</span>}
              </button>
            ))}
          </div>

          <div className="mb-3 mt-9 flex items-end justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.28em] text-stone-500">Шаг II</p>
              <h2 className="mt-1 font-serif text-2xl text-amber-100">Избранник пепла</h2>
            </div>
            <span className="text-xs text-stone-500">4 героя · 4 стиля боя</span>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {Object.values(HEROES).map((x) => (
              <button key={x.id} onClick={() => setHero(x.id)} aria-pressed={hero === x.id} className={`hero-pick group relative overflow-hidden rounded-sm border text-left transition ${hero === x.id ? "hero-pick-active border-amber-500/90" : "border-stone-800 hover:border-stone-600"}`}>
                <div className="hero-pick-art relative aspect-[4/4.7] overflow-hidden bg-[#181716]">
                  <Image src={HERO_ART[x.id]} alt={`Портрет героя ${x.name}`} fill sizes="(max-width: 768px) 50vw, 230px" unoptimized className="object-cover object-top transition duration-500 group-hover:scale-[1.04]" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0b0a09] via-transparent to-black/10" />
                  <span className="absolute left-3 top-3 text-[9px] uppercase tracking-[0.2em] text-amber-200/80">{x.difficulty}</span>
                  {hero === x.id && <span className="absolute right-3 top-3 rounded-full border border-amber-300/60 bg-black/50 px-2 py-1 text-[9px] text-amber-200">Выбран</span>}
                  <div className="absolute bottom-3 left-3 right-3">
                    <p className="font-serif text-2xl text-amber-50">{x.name}</p>
                    <p className="text-[10px] uppercase tracking-[0.13em] text-amber-200/80">{x.title}</p>
                  </div>
                </div>
                <div className="bg-[#11100f] p-3">
                  <p className="min-h-8 text-[10px] leading-4 text-stone-500">{HERO_ARCHETYPE[x.id]}</p>
                  <p className="mt-2 text-[10px] leading-4 text-stone-400">{WEAPONS[x.weapon].name} · {x.armor.length} элемента брони</p>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-8 grid gap-4 border-y border-stone-800/90 py-5 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <p className="text-[10px] uppercase tracking-[0.25em] text-stone-500">Шаг III</p>
              <h2 className="mt-1 font-serif text-2xl text-amber-100">Опыт противника</h2>
              <p className="mt-1 text-xs text-stone-500">Сложность влияет на реакции, выбор момента для атаки и тактическую дисциплину ботов.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {([[0.1, "Новобранцы"], [0.35, "Наёмники"], [0.65, "Ветераны"], [0.95, "Мастера клинка"]] as const).map(([v, label]) => (
                <button key={v} onClick={() => setDifficulty(v)} aria-pressed={difficulty === v} className={`rounded-sm border px-3 py-2 text-[10px] uppercase tracking-[0.1em] transition ${difficulty === v ? "border-amber-600 bg-amber-950/40 text-amber-100" : "border-stone-800 text-stone-500 hover:border-stone-600 hover:text-stone-300"}`}>{label}</button>
              ))}
            </div>
          </div>
        </section>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="selection-summary overflow-hidden rounded-sm border border-stone-800 bg-[#11100f]/95">
            <div className="relative h-56 overflow-hidden sm:h-64">
              <Image src={HERO_ART[h.id]} alt={`Избранный герой ${h.name}`} fill sizes="(max-width: 1024px) 100vw, 370px" unoptimized className="object-cover object-top" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#11100f] via-black/5 to-black/15" />
              <div className="absolute bottom-4 left-5">
                <p className="text-[9px] uppercase tracking-[0.3em] text-amber-400">Ваш избранник</p>
                <h2 className="mt-1 font-serif text-3xl text-amber-50">{h.name}</h2>
                <p className="text-xs text-amber-200/80">{h.title}</p>
              </div>
            </div>
            <div className="space-y-5 p-5">
              <p className="text-xs leading-5 text-stone-400">{h.lore}</p>
              <div>
                <p className="mb-2 text-[9px] uppercase tracking-[0.25em] text-stone-500">Боевые параметры · относительная шкала</p>
                <div className="space-y-2">
                  <StatLine label="Сила" value={h.strength} />
                  <StatLine label="Баланс" value={h.balance} />
                  <StatLine label="Подвижность" value={h.speed} />
                </div>
              </div>
              <div className="border-t border-stone-800 pt-4">
                <p className="text-[9px] uppercase tracking-[0.25em] text-stone-500">Стартовое снаряжение</p>
                <p className="mt-2 text-sm text-amber-100">{WEAPONS[h.weapon].name}</p>
                <p className="text-xs text-stone-500">Запас: {WEAPONS[h.secondary].name}</p>
                <p className="mt-2 text-xs leading-5 text-stone-400">{h.armor.map((id) => ARMOR[id].name).join(" · ")}</p>
              </div>
              <div className="border-t border-stone-800 pt-4">
                <p className="text-[9px] uppercase tracking-[0.25em] text-stone-500">Знания героя</p>
                <div className="mt-2 space-y-2">
                  {h.abilities.map((a, i) => (
                    <div key={a.id} className="flex gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-800/70 text-[10px] text-amber-300">{i + 1}</span>
                      <div>
                        <p className="text-xs text-stone-200">{a.name}</p>
                        <p className="text-[10px] leading-4 text-stone-500">{a.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <button onClick={() => setConfig({ mode, hero, difficulty, seed: Date.now() % 100000 })} className="start-match group relative w-full overflow-hidden rounded-sm border border-amber-600/70 bg-gradient-to-b from-amber-800 to-amber-950 px-5 py-4 font-serif text-xl text-amber-50 shadow-lg shadow-black/40 transition hover:from-amber-700 hover:to-amber-900">
                <span className="relative z-10">Вступить в бой</span>
                <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 skew-x-[-20deg] bg-white/10 transition-all duration-700 group-hover:left-full" />
              </button>
              <p className="text-center text-[9px] leading-4 text-stone-600">Локальный матч с ботами · WASD + мышь · PostgreSQL для летописи необязателен</p>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
