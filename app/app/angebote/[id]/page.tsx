"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Header from "../../components/Header";
import { apiGet, apiPost } from "../../lib/api";

type QuoteDetail = {
  id: number;
  title: string;
  status: "draft" | "completed" | "sent";
  customerData: {
    companyName: string;
    contactName: string;
    industry: string;
    customerSituation: string;
  } | null;
  calculationResult: {
    lineItems: Array<{
      productName: string;
      quantity: number;
      sellingPrice: number;
      lineTotal: number;
      marginPercent: number;
    }>;
    totalPrice: number;
    totalMargin: number;
    marginWarning: boolean;
  } | null;
  generatedText: string | null;
  coverLetter?: string;
  description?: string;
  outro?: string;
};

function formatCurrency(value: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " €";
}

function formatPercent(value: number): string {
  return `${value.toFixed(1)} %`;
}

export default function OfferReadonlyPage() {
  const params = useParams<{ id: string }>();
  const [quote, setQuote] = useState<QuoteDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const textSections = useMemo(() => {
    return {
      coverLetter: quote?.coverLetter?.trim() ?? "",
      description: quote?.description?.trim() ?? "",
      outro: quote?.outro?.trim() ?? "",
    };
  }, [quote?.coverLetter, quote?.description, quote?.outro]);

  useEffect(() => {
    if (!params?.id) return;
    apiGet(`/api/quotes/${params.id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const data = (await res.json()) as QuoteDetail;
        setQuote(data);
      })
      .catch(() => setError("Angebot konnte nicht geladen werden."))
      .finally(() => setLoading(false));
  }, [params?.id]);

  async function handleDownloadPdf() {
    if (!quote?.customerData || !quote?.calculationResult) return;

    setExporting(true);
    setExportError(null);
    try {
      const res = await apiPost("/api/quote/export-pdf", {
        quoteId: quote.id,
        customerData: quote.customerData,
        lineItems: quote.calculationResult.lineItems,
        calculationResult: quote.calculationResult,
        generatedText: quote.generatedText ?? "",
        coverLetter: textSections.coverLetter,
        description: textSections.description,
        outro: textSections.outro,
      });

      if (!res.ok) {
        const data = await res.json();
        setExportError(data.error ?? "PDF konnte nicht erstellt werden.");
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const today = new Date().toISOString().slice(0, 10);
      const safeName = (quote.customerData.companyName || "angebot").replace(
        /[^a-zA-Z0-9]/g,
        "-"
      );
      a.href = url;
      a.download = `angebot-${safeName}-${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setExportError("Netzwerkfehler beim PDF-Download.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-50">
      <Header />
      <main className="max-w-4xl mx-auto py-8 px-4">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-semibold text-zinc-900">Angebot</h1>
          <Link
            href="/"
            className="px-3 py-1.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Zur Übersicht
          </Link>
        </div>

        {loading && <p className="text-sm text-zinc-500">Lade Angebot…</p>}
        {!loading && error && <p className="text-sm text-red-600">{error}</p>}

        {!loading && !error && quote && (
          <section className="bg-white rounded-xl border border-zinc-200 p-6">
            <h2 className="text-lg font-semibold text-zinc-900 mb-2">{quote.title}</h2>
            <p className="text-sm text-zinc-500 mb-6">
              Dieses Angebot ist ausgestellt und kann nicht mehr bearbeitet werden.
            </p>

            {quote.customerData && (
              <section className="mb-6 rounded-lg border border-zinc-200 p-4">
                <h3 className="text-sm font-semibold text-zinc-700 mb-3">Kundendaten</h3>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-zinc-500">Firmenname</dt>
                  <dd className="text-zinc-900">{quote.customerData.companyName || "–"}</dd>
                  <dt className="text-zinc-500">Ansprechpartner</dt>
                  <dd className="text-zinc-900">{quote.customerData.contactName || "–"}</dd>
                  <dt className="text-zinc-500">Branche</dt>
                  <dd className="text-zinc-900">{quote.customerData.industry || "–"}</dd>
                  <dt className="text-zinc-500">Kundensituation</dt>
                  <dd className="text-zinc-900 col-span-2 mt-1">{quote.customerData.customerSituation || "–"}</dd>
                </dl>
              </section>
            )}

            {quote.calculationResult && (
              <section className="mb-6">
                <h3 className="text-sm font-semibold text-zinc-700 mb-3">Positionen</h3>
                <div className="overflow-x-auto rounded-lg border border-zinc-200">
                  <table className="w-full text-sm">
                    <thead className="bg-zinc-50 text-zinc-600">
                      <tr>
                        <th className="px-4 py-2 text-left font-medium">Produkt</th>
                        <th className="px-4 py-2 text-right font-medium">Menge</th>
                        <th className="px-4 py-2 text-right font-medium">Preis</th>
                        <th className="px-4 py-2 text-right font-medium">Gesamt</th>
                        <th className="px-4 py-2 text-right font-medium">Marge</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {quote.calculationResult.lineItems.map((item, i) => (
                        <tr key={i} className="bg-white">
                          <td className="px-4 py-2 text-zinc-900">{item.productName}</td>
                          <td className="px-4 py-2 text-right text-zinc-700">{item.quantity}</td>
                          <td className="px-4 py-2 text-right text-zinc-700">{formatCurrency(item.sellingPrice)}</td>
                          <td className="px-4 py-2 text-right text-zinc-700">{formatCurrency(item.lineTotal)}</td>
                          <td
                            className={`px-4 py-2 text-right font-medium ${
                              item.marginPercent < 20 ? "text-red-600" : "text-green-700"
                            }`}
                          >
                            {formatPercent(item.marginPercent)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-zinc-50 font-semibold text-zinc-900">
                      <tr>
                        <td className="px-4 py-2" colSpan={3}>
                          Gesamtpreis
                        </td>
                        <td className="px-4 py-2 text-right">{formatCurrency(quote.calculationResult.totalPrice)}</td>
                        <td className="px-4 py-2 text-right">{formatPercent(quote.calculationResult.totalMargin)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {quote.calculationResult.marginWarning && (
                  <div className="mt-2 rounded-lg border border-red-400 bg-red-50 px-4 py-2 text-sm text-red-700 font-medium">
                    Hinweis: Gesamtmarge liegt unter dem Mindestschwellwert (20 %).
                  </div>
                )}


              </section>
            )}

            <section className="mb-6 space-y-4">
              <div className="rounded-lg border border-zinc-200 p-4">
                <h3 className="mb-2 text-sm font-semibold text-zinc-700">Anschreiben</h3>
                <p className="text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
                  {textSections.coverLetter || "–"}
                </p>
              </div>

              <div className="rounded-lg border border-zinc-200 p-4">
                <h3 className="mb-2 text-sm font-semibold text-zinc-700">Beschreibung</h3>
                <p className="text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
                  {textSections.description || "–"}
                </p>
              </div>

              <div className="rounded-lg border border-zinc-200 p-4">
                <h3 className="mb-2 text-sm font-semibold text-zinc-700">Abschluss</h3>
                <p className="text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
                  {textSections.outro || "–"}
                </p>
              </div>
            </section>

            {exportError && <p className="mb-4 text-sm text-red-600">{exportError}</p>}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exporting || !quote.customerData || !quote.calculationResult}
              className="px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-40"
            >
              {exporting ? "PDF wird erstellt…" : "PDF herunterladen"}
            </button>
          </section>
        )}
      </main>
    </div>
  );
}