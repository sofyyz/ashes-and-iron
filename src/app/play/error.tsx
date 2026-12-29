"use client";

import Link from "next/link";

/** Route error boundary for /play: a failed scene/component boot must never
 *  leave the player staring at an endless loading screen. */
export default function PlayError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#0b0a09] px-4 text-center">
      <p className="font-serif text-3xl text-red-300">Горн погас</p>
      <p className="max-w-md text-sm leading-6 text-stone-400">
        При запуске игры произошла ошибка{error.message ? `: ${error.message}` : ""}. Попробуйте восстановить сцену или вернуться в меню.
      </p>
      <div className="mt-2 flex gap-3">
        <button onClick={reset} className="rounded bg-amber-700 px-5 py-2 font-serif text-amber-50 hover:bg-amber-600">
          Попробовать снова
        </button>
        <button onClick={() => window.location.reload()} className="rounded border border-stone-600 px-5 py-2 text-stone-200 hover:border-amber-400">
          С нуля
        </button>
        <Link href="/" className="rounded border border-stone-600 px-5 py-2 text-stone-200 hover:border-amber-400">
          В меню
        </Link>
      </div>
    </main>
  );
}
