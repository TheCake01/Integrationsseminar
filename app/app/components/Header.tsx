"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function Header() {
  const pathname = usePathname();

  const isAngeboteActive =
    pathname === "/" ||
    pathname.startsWith("/angebot") ||
    pathname.startsWith("/angebote");
  const isKundenActive = pathname.startsWith("/kunden");

  return (
    <header className="bg-white border-b border-zinc-200 px-4 py-3 flex items-center justify-between">
      <div className="flex items-center gap-6">
        <Link href="/" className="text-lg font-bold text-zinc-700">
          SalesMind
        </Link>
        <nav className="flex items-center gap-2" aria-label="Hauptnavigation">
          <Link
            href="/"
            className={[
              "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
              isAngeboteActive
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:bg-zinc-100",
            ].join(" ")}
          >
            Angebote
          </Link>
          <Link
            href="/kunden"
            className={[
              "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
              isKundenActive
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:bg-zinc-100",
            ].join(" ")}
          >
            Kunden
          </Link>
        </nav>
      </div>
      <div className="flex items-center gap-4">
        <Link
          href="/profil"
          aria-label="Profil"
          className="h-9 w-9 rounded-full border border-zinc-300 text-zinc-700 bg-white hover:bg-zinc-50 transition-colors inline-flex items-center justify-center"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <circle cx="12" cy="8" r="3.2" />
            <path d="M5 19.2c1.5-3 4-4.7 7-4.7s5.5 1.7 7 4.7" />
          </svg>
        </Link>
      </div>
    </header>
  );
}
