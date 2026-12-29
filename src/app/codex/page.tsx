import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { ARMOR, WEAPONS } from "@/game/data";
import { CONTROLS } from "@/lib/controls";

export const metadata: Metadata = { title: "Кодекс — Прах и Железо" };

const DONE = [
  ["Активный рэгдолл", "Тело из 16 точек удерживается «мышцами»; сильный импульс опрокидывает его в настоящий рэгдолл, после чего боец поднимается."],
  ["Оружие с инерцией", "Момент инерции считается из массы, длины и центра тяжести. Усилие рук ограничено ранами, усталостью и хватом."],
  ["Контакт, угол, импульс", "Рубящий, колющий или дробящий характер удара определяется движением клинка; скользящие удары слабеют."],
  ["Зоны брони", "Стёганка, кожа, кольчуга и латы по-разному держат три типа урона, изнашиваются и отваливаются. Суставы открыты."],
  ["Застревание", "Топор, копьё и алебарда вязнут в щите или теле. Пятьтесь и дёргайте мышью, чтобы освободить."],
  ["Щиты, поломки, разоружение", "Щит трескается и разлетается; клинок может сломаться или вылететь из руки — его можно подобрать или метнуть."],
  ["Окружение", "Клинок отскакивает от стен и колонн, вода замедляет, огонь жжёт всех без разбора, капканы ловят чужаков."],
  ["Раскол", "Двойник с отдельным телом, приказами и повторением записанного боевого отпечатка."],
  ["Осада", "Три святилища, барьеры крепостей, реликвии, кузницы, железо в катакомбах, прах за охоту."],
];

const NEXT = [
  "Сетевая игра с авторитетным сервером, клиентским предсказанием и синхронизацией физики. Сейчас все остальные бойцы — боты.",
  "Художественные модели, скелетная анимация и деформация тела вместо процедурной геометрии.",
  "Захваты и борьба в клинче, отдельный бой на земле, перехват клинка рукой.",
  "Торговцы, алхимик, некромант и герой-оборотень; новые мировые боссы и события матча.",
  "Баланс на живых игроках: пороги брони, смертельность, цены и скорость захвата.",
];

export default function CodexPage() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <Link href="/" className="text-sm text-stone-400 hover:text-amber-200">← На главную</Link>
      <h1 className="mt-4 font-serif text-4xl text-amber-100">Кодекс</h1>
      <p className="mt-2 text-stone-400">Концепция 0.1: что уже работает в прототипе и что предстоит.</p>

      <h2 className="mt-10 font-serif text-2xl text-amber-200">Первый бой</h2>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-stone-300">
        <li>Выберите «Ристалище», нажмите C, чтобы захватить цель.</li>
        <li>Зажмите ЛКМ, уведите мышь вправо — это замах. Резко проведите влево — это удар. Сверху вниз — рубящий.</li>
        <li>Против лат берите булаву или полухват (колесо вниз) и колите в щели (F).</li>
        <li>Зажмите ПКМ и ведите мышь навстречу вражескому клинку.</li>
      </ol>
      <dl className="mt-5 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {CONTROLS.map(([k, d]) => (
          <div key={k} className="flex gap-3">
            <dt className="w-28 shrink-0 text-amber-300">{k}</dt>
            <dd className="text-stone-400">{d}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-10 font-serif text-2xl text-amber-200">Уже в игре</h2>
      <div className="mt-3 divide-y divide-stone-800">
        {DONE.map(([t, d]) => (
          <div key={t} className="py-3">
            <h3 className="text-amber-50">{t}</h3>
            <p className="text-sm text-stone-400">{d}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 font-serif text-2xl text-amber-200">Атлас материалов</h2>
      <p className="mt-2 text-sm leading-6 text-stone-400">В арене используются отдельные base color, tangent-space normal и packed ORM-карты; ORM хранит ambient occlusion в красном канале, roughness в зелёном и metallic в синем.</p>
      <div className="relative mt-4 overflow-hidden rounded border border-stone-800 bg-black">
        <Image src="/assets/materials/material-library-preview.jpg" alt="Набор PBR-карт мостовой, грязи, каменной кладки и стали" width={1560} height={900} sizes="(max-width: 768px) 100vw, 1000px" className="h-auto w-full" />
      </div>
      <p className="mt-2 text-xs text-stone-500">1024 × 1024 на материал: разрешение выбрано с учётом размера загрузки и видеопамяти браузера; карта высот также включена для дальнейшей доработки рельефа.</p>

      <h2 className="mt-10 font-serif text-2xl text-amber-200">Арсенал</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-stone-500">
            <tr><th className="py-1">Оружие</th><th>Масса</th><th>Длина</th><th>Особенность</th></tr>
          </thead>
          <tbody>
            {Object.values(WEAPONS).filter((w) => w.cost).map((w) => (
              <tr key={w.id} className="border-t border-stone-800">
                <td className="py-2 pr-3 text-amber-50">{w.name}</td>
                <td className="pr-3 whitespace-nowrap">{w.mass} кг</td>
                <td className="pr-3 whitespace-nowrap">{w.length} м</td>
                <td className="text-stone-400">{w.desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-stone-500">Доспехи: {Object.values(ARMOR).map((a) => `${a.name} (${a.mass} кг)`).join(", ")}.</p>

      <h2 className="mt-10 font-serif text-2xl text-amber-200">Следующие этапы</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-stone-300">
        {NEXT.map((n) => <li key={n}>{n}</li>)}
      </ul>
      <Link href="/play" className="mt-10 inline-block rounded bg-amber-700 px-8 py-3 font-serif text-lg text-amber-50">Играть</Link>
    </main>
  );
}
