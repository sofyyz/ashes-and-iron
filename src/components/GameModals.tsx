"use client";

import { useEffect, useState } from "react";
import { ARMOR, BRANCHES, HEROES, RELICS, TREE, TREE_LINKS, WEAPONS, canAllocate } from "@/game/data";
import { RESPEC_COST, allocate, buy, getFighter, nearForge, price, refund, type World } from "@/game/world";

interface Props {
  world: World;
  onClose: () => void;
}

interface SavedBuild {
  id: number;
  name: string;
  nodes: string[];
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-3">
      <div className="flex max-h-full w-full max-w-5xl flex-col rounded-lg border border-amber-900/60 bg-[#12100e] shadow-2xl">
        <div className="flex items-center justify-between border-b border-amber-900/40 px-5 py-3">
          <h2 className="font-serif text-xl text-amber-100">{title}</h2>
          <button onClick={onClose} className="rounded border border-stone-600 px-3 py-1 text-sm text-stone-300 hover:bg-stone-800">
            Вернуться в бой
          </button>
        </div>
        <div className="overflow-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function TreeModal({ world, onClose }: Props) {
  const hero = getFighter(world, world.heroId)!;
  const def = HEROES[hero.heroId];
  const [, setTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [builds, setBuilds] = useState<SavedBuild[]>([]);
  const [note, setNote] = useState("");
  const rerender = () => setTick((t) => t + 1);

  useEffect(() => {
    fetch(`/api/builds?hero=${hero.heroId}`)
      .then((r) => r.json())
      .then((d) => setBuilds(d.builds ?? []))
      .catch(() => setNote("Не удалось загрузить сохранённые билды."));
  }, [hero.heroId]);

  const save = async () => {
    const nodes = [...hero.nodes];
    const name = `${def.name}: ${TREE.find((n) => n.id === nodes[nodes.length - 1])?.name ?? "билд"}`;
    try {
      const res = await fetch("/api/builds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, hero: hero.heroId, nodes }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setNote(d.error === "persistence_disabled" ? "Сохранение отключено. Укажите DATABASE_URL для PostgreSQL." : "Сохранить не удалось.");
      setBuilds((b) => [d.build, ...b].slice(0, 8));
      setNote("Билд сохранён.");
    } catch {
      setNote("Сервер сохранения недоступен.");
    }
  };
  const apply = (b: SavedBuild) => {
    let added = 0;
    for (let pass = 0; pass < b.nodes.length; pass++) for (const id of b.nodes) if (allocate(world, hero, id)) added++;
    setNote(added ? `Изучено узлов: ${added}.` : "Нечего изучить: не хватает очков или всё уже взято.");
    rerender();
  };

  const info = TREE.find((n) => n.id === hover);
  return (
    <Modal title="Древо изменения боевого стиля" onClose={onClose}>
      <div className="grid gap-4 md:grid-cols-[1fr_250px]">
        <svg viewBox="-390 -390 780 780" className="mx-auto max-h-[68vh] w-full">
          {TREE_LINKS.map(([a, b]) => {
            const A = TREE.find((n) => n.id === a)!;
            const B = TREE.find((n) => n.id === b)!;
            const on = hero.nodes.has(a) && hero.nodes.has(b);
            return <line key={a + b} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={on ? "#e8b64c" : "#3a342c"} strokeWidth={on ? 5 : 2} />;
          })}
          {TREE.map((n) => {
            const color = BRANCHES.find((b) => b.id === n.branch)!.color;
            const owned = hero.nodes.has(n.id);
            const open = hero.points > 0 && canAllocate(hero.nodes, def.treeStart, n.id);
            const r = n.keystone ? 24 : 15;
            return (
              <g
                key={n.id}
                className="cursor-pointer"
                onMouseEnter={() => setHover(n.id)}
                onClick={() => {
                  if (owned) {
                    if (!refund(world, hero, n.id)) setNote(`Отказ от узла: ${RESPEC_COST} праха, и ветка не должна разрываться.`);
                  } else if (!allocate(world, hero, n.id)) setNote(hero.points ? "Узел не связан с вашей веткой." : "Нет очков развития.");
                  rerender();
                }}
              >
                <circle cx={n.x} cy={n.y} r={r} fill={owned ? color : "#171411"} stroke={color} strokeWidth={open ? 5 : 2} opacity={owned || open ? 1 : 0.55} />
                {n.keystone && <circle cx={n.x} cy={n.y} r={r - 8} fill="none" stroke={owned ? "#111" : color} strokeWidth={2} />}
                {n.id === def.treeStart && <circle cx={n.x} cy={n.y} r={r + 7} fill="none" stroke="#fff" strokeDasharray="4 4" />}
              </g>
            );
          })}
          <text textAnchor="middle" y="6" fill="#a8977a" fontSize="22" fontFamily="serif">
            {def.name}
          </text>
        </svg>
        <div className="space-y-3 text-sm text-stone-300">
          <p>
            Очки: <b className="text-amber-300">{hero.points}</b> · Прах: <b>{hero.ash}</b>
          </p>
          <div className="min-h-28 rounded border border-stone-700 p-3">
            {info ? (
              <>
                <p className="font-serif text-base text-amber-100">{info.name}</p>
                <p className="text-xs" style={{ color: BRANCHES.find((b) => b.id === info.branch)!.color }}>
                  {BRANCHES.find((b) => b.id === info.branch)!.name}
                  {info.keystone ? " · ключевой узел" : ""}
                </p>
                <p className="mt-1">{info.desc}</p>
              </>
            ) : (
              <p className="text-stone-500">Наведите на узел. Клик — изучить, клик по изученному — забыть ({RESPEC_COST} праха).</p>
            )}
          </div>
          <ul className="grid grid-cols-1 gap-1 text-xs">
            {BRANCHES.map((b) => (
              <li key={b.id} style={{ color: b.color }}>● {b.name}</li>
            ))}
          </ul>
          <button onClick={save} disabled={!hero.nodes.size} className="w-full rounded bg-amber-800 px-3 py-2 text-amber-50 disabled:opacity-40">
            Сохранить билд
          </button>
          {builds.map((b) => (
            <button key={b.id} onClick={() => apply(b)} className="block w-full truncate rounded border border-stone-700 px-2 py-1 text-left text-xs hover:border-amber-600">
              ↳ {b.name} ({b.nodes.length})
            </button>
          ))}
          {note && <p className="text-xs text-amber-300">{note}</p>}
        </div>
      </div>
    </Modal>
  );
}

export function ForgeModal({ world, onClose }: Props) {
  const me = getFighter(world, world.heroId)!;
  const body = getFighter(world, world.controlledId)!;
  const [, setTick] = useState(0);
  const near = nearForge(world, me) && me.alive && body.id === me.id;
  const item = (kind: "weapon" | "armor" | "relic" | "repair", id: string, name: string, desc: string, cost: [number, number], owned: boolean) => {
    const [ash, iron] = price(me, cost);
    return (
      <button
        key={kind + id}
        disabled={!near || owned || me.ash < ash || me.iron < iron}
        onClick={() => {
          buy(world, me, kind, id);
          setTick((t) => t + 1);
        }}
        className="rounded border border-stone-700 bg-stone-900/70 p-2 text-left enabled:hover:border-amber-500 disabled:opacity-45"
      >
        <span className="block text-sm text-amber-100">{name} {owned && "✓"}</span>
        <span className="block text-xs text-stone-400">{desc}</span>
        <span className="block text-xs text-orange-300">
          {ash} праха{iron ? ` · ${iron} железа` : ""}
        </span>
      </button>
    );
  };
  const zones = { head: "Голова", torso: "Корпус", arms: "Предплечья", hands: "Кисти", legs: "Голени и бёдра" } as const;
  const materials = { none: "", cloth: "стёганка", leather: "кожа", mail: "кольчуга", plate: "латы" } as const;
  return (
    <Modal title="Кузница" onClose={onClose}>
      <p className="mb-3 text-sm text-stone-300">
        Прах: <b className="text-orange-300">{me.ash}</b> · Железо: <b className="text-slate-300">{me.iron}</b>
        {!near && <span className="ml-3 text-red-400">Подойдите к наковальне (убежище или поселение), чтобы покупать.</span>}
      </p>
      <h3 className="mb-2 font-serif text-amber-200">Оружие <span className="text-xs text-stone-500">(текущее уходит в запас)</span></h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {Object.values(WEAPONS).filter((w) => w.cost).map((w) => item("weapon", w.id, w.name, `${w.mass} кг · ${w.length} м. ${w.desc}`, w.cost!, me.weapon.id === w.id))}
      </div>
      <h3 className="mt-4 mb-2 font-serif text-amber-200">Доспехи <span className="text-xs text-stone-500">(защищают только то, что закрывают)</span></h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {Object.values(ARMOR).filter((a) => a.cost).map((a) => item("armor", a.id, a.name, `${zones[a.zone]} · ${materials[a.material]} · ${a.mass} кг`, a.cost!, me.armor[a.zone]?.id === a.id && me.armor[a.zone]!.cond > 0.99))}
      </div>
      <h3 className="mt-4 mb-2 font-serif text-amber-200">Реликвии и ремонт</h3>
      <div className="grid gap-2 sm:grid-cols-4">
        {Object.values(RELICS).map((r) => item("relic", r.id, r.name, r.desc, r.cost, me.relics.includes(r.id)))}
        {item("repair", "repair", "Перековка", "Чинит доспех, клинок и щит.", [30, 0], false)}
      </div>
    </Modal>
  );
}
