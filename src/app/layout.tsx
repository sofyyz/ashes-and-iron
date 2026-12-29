import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Прах и Железо — физический Dark Fantasy PvPvE",
  description: "Dark fantasy melee combat prototype with Babylon.js PBR materials, physics-driven weapons, localized armor and injuries.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="bg-[#0b0a09] text-stone-200 antialiased">{children}</body>
    </html>
  );
}
