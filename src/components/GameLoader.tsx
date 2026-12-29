"use client";

import dynamic from "next/dynamic";

const Game = dynamic(() => import("./Game"), {
  ssr: false,
  loading: () => <p className="p-10 text-center font-serif text-stone-400">Разжигаем горн…</p>,
});

export default function GameLoader() {
  return <Game />;
}
