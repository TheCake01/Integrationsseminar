"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Header from "./components/Header";
import { apiGet } from "./lib/api";

type QuoteSummary = {
  id: number;
  title: string;
  status: "draft" | "completed" | "sent";
  createdAt: string;
  updatedAt: string;
};

const DRAFTS_PER_PAGE = 10;
const ISSUED_PER_PAGE = 25;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export default function HomePage() {
  const [quotes, setQuotes] = useState<QuoteSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draftPage, setDraftPage] = useState(1);
  const [issuedPage, setIssuedPage] = useState(1);

  useEffect(() => {
    apiGet("/api/quotes")
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const data = (await res.json()) as QuoteSummary[];
        setQuotes(data);
      })
      .catch(() => setError("Übersicht konnte nicht geladen werden."))
      .finally(() => setLoading(false));
  }, []);

  const drafts = useMemo(
    () => quotes.filter((q) => q.status === "draft"),
    [quotes]
  );
  const issued = useMemo(
    () => quotes.filter((q) => q.status !== "draft"),
    [quotes]
  );

  const draftTotalPages = Math.max(1, Math.ceil(drafts.length / DRAFTS_PER_PAGE));
  const issuedTotalPages = Math.max(1, Math.ceil(issued.length / ISSUED_PER_PAGE));

  const safeDraftPage = Math.min(draftPage, draftTotalPages);
  const safeIssuedPage = Math.min(issuedPage, issuedTotalPages);

  const pagedDrafts = useMemo(() => {
    const start = (safeDraftPage - 1) * DRAFTS_PER_PAGE;
    return drafts.slice(start, start + DRAFTS_PER_PAGE);
  }, [drafts, safeDraftPage]);

  const pagedIssued = useMemo(() => {
    const start = (safeIssuedPage - 1) * ISSUED_PER_PAGE;
    return issued.slice(start, start + ISSUED_PER_PAGE);
  }, [issued, safeIssuedPage]);

  return (
    <div className="min-h-screen bg-zinc-50">
      <Header />
      <main className="max-w-5xl mx-auto py-8 px-4">
        {loading && <p className="text-sm text-zinc-500">Lade Angebote…</p>}
        {!loading && error && <p className="text-sm text-red-600">{error}</p>}

        {!loading && !error && (
          <div className="space-y-12">
            <section>
              <h2 className="text-lg font-semibold text-zinc-900 mb-4">Gespeicherte Entwürfe</h2>
              {drafts.length === 0 ? (
                <p className="text-sm text-zinc-500">Keine Entwürfe vorhanden.</p>
              ) : (
                <>
                  <ul className="space-y-3">
                    {pagedDrafts.map((quote) => (
                      <li
                        key={quote.id}
                        className="rounded-lg border border-zinc-200 p-3 flex items-center justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium text-zinc-900">{quote.title}</p>
                          <p className="text-xs text-zinc-500">
                            Aktualisiert: {formatDate(quote.updatedAt)}
                          </p>
                        </div>
                        <Link
                          href={`/angebot?quoteId=${quote.id}`}
                          className="px-3 py-1.5 rounded-lg border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          Bearbeiten
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-center justify-end gap-3 text-sm">
                    <button
                      type="button"
                      onClick={() => setDraftPage(Math.max(1, safeDraftPage - 1))}
                      disabled={safeDraftPage === 1}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Zurück
                    </button>
                    <span className="text-zinc-600">
                      Seite {safeDraftPage} von {draftTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftPage(Math.min(draftTotalPages, safeDraftPage + 1))
                      }
                      disabled={safeDraftPage === draftTotalPages}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Weiter
                    </button>
                  </div>
                </>
              )}
            </section>

            <section>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-zinc-900">Ausgestellte Angebote</h2>
                <Link
                  href="/angebot"
                  className="px-4 py-2 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-700 transition-colors"
                >
                  + Neues Angebot
                </Link>
              </div>
              {issued.length === 0 ? (
                <p className="text-sm text-zinc-500">Noch keine ausgestellten Angebote.</p>
              ) : (
                <>
                  <ul className="space-y-3">
                    {pagedIssued.map((quote) => (
                      <li
                        key={quote.id}
                        className="rounded-lg border border-zinc-200 p-3 flex items-center justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium text-zinc-900">{quote.title}</p>
                          <p className="text-xs text-zinc-500">
                            Ausgestellt: {formatDate(quote.updatedAt)}
                          </p>
                        </div>
                        <Link
                          href={`/angebote/${quote.id}`}
                          className="px-3 py-1.5 rounded-lg border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          Öffnen
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-center justify-end gap-3 text-sm">
                    <button
                      type="button"
                      onClick={() => setIssuedPage(Math.max(1, safeIssuedPage - 1))}
                      disabled={safeIssuedPage === 1}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Zurück
                    </button>
                    <span className="text-zinc-600">
                      Seite {safeIssuedPage} von {issuedTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setIssuedPage(Math.min(issuedTotalPages, safeIssuedPage + 1))
                      }
                      disabled={safeIssuedPage === issuedTotalPages}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Weiter
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
