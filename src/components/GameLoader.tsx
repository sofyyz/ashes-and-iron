"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#0b0a09] px-4 text-center">
      <p className="font-serif text-xl text-stone-300">Разжигаем горн…</p>
      {slow ? (
        <>
          <p className="max-w-md text-sm leading-6 text-stone-500">
            Загрузка затянулась. Если экран не сменится ещё полминуты, обновите страницу (F5) —
            первый запуск после очистки кэша компилирует игру на сервере разработки.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="rounded border border-amber-800 bg-amber-950/40 px-5 py-2 text-sm text-amber-100 hover:bg-amber-900/50"
          >
            Обновить страницу
          </button>
        </>
      ) : (
        <p className="text-xs text-stone-600">Загружаем интерфейс кузницы…</p>
      )}
    </div>
  );
}

const Game = dynamic(() => import("./Game"), {
  ssr: false,
  loading: () => <Loading />,
});

export default function GameLoader() {
  return <Game />;
}
