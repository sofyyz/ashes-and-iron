import Image from "next/image";
import Link from "next/link";
import { HEROES, WEAPONS } from "@/game/data";

const HERO_ART: Record<string, string> = {
  knight: "/images/portraits-ai/knight.webp",
  pyro: "/images/portraits-ai/pyro.webp",
  witness: "/images/portraits-ai/witness.webp",
  hunter: "/images/portraits-ai/hunter.webp",
};

const PILLARS = [
  ["Физика важнее чисел", "Масса, длина, инерция и траектория. Результат удара решают скорость, угол, точка попадания и защита."],
  ["Без полосок здоровья", "Раны рук и ног, переломы, кровопотеря, потеря сознания и конечностей. Состояние читается по телу."],
  ["Броня закрывает, а не умножает", "Шлем защищает голову, наручи — предплечья. Щели у суставов находят кинжал и острие."],
  ["Оружие живёт", "Топор застревает в щите, щиты раскалываются, клинки ломаются, оружие выбивается из рук и летит."],
  ["Мир сражается тоже", "Гончие идут на шум и кровь, колокольный мучитель сбивает руки резонансом, катакомбы гасят замах."],
  ["Билд внутри матча", "Семь ветвей и ключевые узлы, меняющие правила. Никакой постоянной силы аккаунта."],
];

export default function HomePage() {
  return (
    <main>
      <section className="relative flex min-h-[86vh] items-end overflow-hidden">
        <Image src="/images/backgrounds/main-menu.webp" alt="Проклятая земля и руины собора Пепельных маршей" fill priority sizes="100vw" className="object-cover object-center" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0a09] via-[#0b0a09]/45 to-transparent" />
        <nav className="absolute top-0 right-0 left-0 flex justify-end gap-6 p-5 text-sm">
          <Link href="/codex" className="hover:text-amber-200">Кодекс</Link>
          <Link href="/chronicle" className="hover:text-amber-200">Летопись</Link>
        </nav>
        <div className="relative mx-auto w-full max-w-6xl px-5 pb-14">
          <p className="text-sm tracking-[0.3em] text-amber-300/90 uppercase">Dark Fantasy · PvPvE · Physics Combat</p>
          <h1 className="mt-2 font-serif text-6xl text-amber-50 md:text-8xl">Прах и Железо</h1>
          <p className="mt-4 max-w-2xl text-lg text-stone-300">
            Здесь нет кнопки «удар». Ваша мышь ведёт настоящий клинок, а противник держится на ногах лишь пока выдерживает его тело.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href="/play" className="rounded bg-amber-700 px-10 py-4 font-serif text-xl text-amber-50 hover:bg-amber-600">Играть</Link>
            <Link href="/codex" className="rounded border border-stone-500 bg-black/40 px-8 py-4 hover:border-amber-400">Как это устроено</Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="grid gap-px overflow-hidden rounded-lg border border-stone-800 bg-stone-800 md:grid-cols-3">
          {PILLARS.map(([title, text]) => (
            <article key={title} className="bg-[#100e0c] p-6">
              <h2 className="font-serif text-xl text-amber-200">{title}</h2>
              <p className="mt-2 text-sm text-stone-400">{text}</p>
            </article>
          ))}
        </div>

        <div className="mt-16 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-amber-500">Лица войны</p>
            <h2 className="mt-2 font-serif text-3xl text-amber-100">Те, кто ещё держит клинок</h2>
          </div>
          <Link href="/play" className="text-xs uppercase tracking-[0.18em] text-amber-300 hover:text-amber-100">Выбрать героя →</Link>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Object.values(HEROES).map((h) => (
            <article key={h.id} className="group overflow-hidden rounded-sm border border-stone-800 bg-[#11100f]">
              <div className="relative aspect-[4/4.3] overflow-hidden bg-[#171615]">
                <Image src={HERO_ART[h.id]} alt={`Портрет ${h.name}`} fill sizes="(max-width: 768px) 50vw, 260px" unoptimized className="object-cover object-top transition duration-500 group-hover:scale-[1.04]" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#11100f] via-transparent to-black/10" />
                <div className="absolute bottom-4 left-4">
                  <p className="font-serif text-2xl text-amber-50">{h.name}</p>
                  <p className="text-[10px] uppercase tracking-[0.16em] text-amber-300">{h.title}</p>
                </div>
              </div>
              <div className="p-4">
                <p className="min-h-12 text-xs leading-5 text-stone-400">{h.lore}</p>
                <p className="mt-3 border-t border-stone-800 pt-3 text-[10px] leading-4 text-stone-500">{WEAPONS[h.weapon].name} · {h.abilities.map((a) => a.name).join(" / ")}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
