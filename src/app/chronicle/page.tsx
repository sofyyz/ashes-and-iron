import type { Metadata } from "next";
import Link from "next/link";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { matches } from "@/db/schema";
import { HEROES } from "@/game/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Летопись — Прах и Железо" };

const MODES: Record<string, string> = { duel: "Ристалище", siege3: "Осада 3×3", siege5: "Осада 5×5" };

export default async function ChroniclePage() {
  const rows = db ? await db.select().from(matches).orderBy(desc(matches.createdAt)).limit(30) : [];
  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <Link href="/" className="text-sm text-stone-400 hover:text-amber-200">← На главную</Link>
      <h1 className="mt-4 font-serif text-4xl text-amber-100">Летопись сражений</h1>
      {rows.length === 0 ? (
        <p className="mt-8 text-stone-400">
          {db ? "Летопись пуста: она пополняется после завершённой осады." : "Летопись отключена: задайте DATABASE_URL, чтобы сохранять результаты матчей."} <Link href="/play" className="text-amber-300 underline">Начать матч</Link>
        </p>
      ) : (
        <div className="mt-8 space-y-3">
          {rows.map((m) => (
            <details key={m.id} className="rounded-lg border border-stone-800 bg-stone-900/40 p-4">
              <summary className="cursor-pointer">
                <span className={m.victory ? "text-amber-300" : "text-red-400"}>{m.victory ? "Победа" : "Поражение"}</span>
                {" · "}
                {HEROES[m.hero]?.name ?? m.hero} · {MODES[m.mode] ?? m.mode} · {Math.floor(m.duration / 60)} мин {m.duration % 60} с
                <span className="ml-2 text-xs text-stone-500">{m.createdAt.toLocaleDateString("ru-RU")}</span>
              </summary>
              <p className="mt-3 text-sm text-stone-300">
                Героев повержено: {m.kills} · чудовищ: {m.monsters} · смертей: {m.deaths} · святилищ: {m.shrines} · отсечений: {m.severed} · щитов расколото: {m.shieldsBroken} · выпавшего оружия: {m.disarms}
              </p>
              <ul className="mt-3 space-y-0.5 text-xs text-stone-500">
                {m.chronicle.map((e, i) => (
                  <li key={i}>{Math.floor(e.t / 60)}:{String(e.t % 60).padStart(2, "0")} — {e.text}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </main>
  );
}
