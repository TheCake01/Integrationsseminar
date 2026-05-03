"use client";

import { useState, useEffect, useCallback } from "react";
import { useQuote, type CalculationResult } from "./QuoteContext";
import { useWizardNav } from "./WizardNavContext";
import { apiPost } from "../lib/api";

interface LocalItem {
  productId: string;
  productName: string;
  quantity: number;
  sellingPrice: string; // string for controlled input
}

export default function CalculationStep() {
  const { quoteState, setCalculationResult } = useQuote();
  const { goNext, goPrev } = useWizardNav();

  const [localItems, setLocalItems] = useState<LocalItem[]>([]);
  const [calcResult, setCalcResult] = useState<CalculationResult | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);

  // Recalculate the quote whenever the user changes a selling price.
  const runCalculation = useCallback(async (items: LocalItem[]) => {
    const payload = items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      sellingPrice: parseFloat(item.sellingPrice) || 0,
    }));

    if (payload.some((p) => p.sellingPrice <= 0)) return;

    setCalculating(true);
    setCalcError(null);
    try {
      const res = await apiPost("/api/quote/calculate", payload);
      if (!res.ok) {
        const err = await res.json();
        setCalcError(err.error ?? "Berechnungsfehler");
        return;
      }
      const data = (await res.json()) as CalculationResult;
      setCalcResult(data);
      // Sync productNames from API response back into localItems
      setLocalItems((prev) =>
        prev.map((item, i) => ({
          ...item,
          productName: data.lineItems[i]?.productName ?? item.productName,
        }))
      );
    } catch {
      setCalcError("Verbindungsfehler bei der Berechnung.");
    } finally {
      setCalculating(false);
    }
  }, []);

  // Initialize local items and trigger first calculation
  useEffect(() => {
    if (quoteState.lineItems.length === 0) return;

    const items: LocalItem[] = quoteState.lineItems.map((li) => ({
      productId: li.productId,
      productName: "", // will be filled by first API response
      quantity: li.quantity,
      sellingPrice: String(li.sellingPrice),
    }));
    setLocalItems(items);
    runCalculation(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handlePriceChange(index: number, value: string) {
    const updated = localItems.map((item, i) =>
      i === index ? { ...item, sellingPrice: value } : item
    );
    setLocalItems(updated);

    const price = parseFloat(value);
    if (!isNaN(price) && price > 0) {
      runCalculation(updated);
    }
  }

  // Persist the latest calculation result in shared state before advancing.
  function handleWeiter() {
    if (!calcResult) return;
    setCalculationResult(calcResult);
    goNext();
  }

  if (quoteState.lineItems.length === 0) {
    return (
      <div className="rounded-lg bg-yellow-50 border border-yellow-200 px-4 py-3 text-sm text-yellow-800">
        Keine Positionen vorhanden. Bitte zuerst Produkte wählen.
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-zinc-900 mb-6">Kalkulation</h2>

      {/* Margin warning */}
      {calcResult?.marginWarning && (
        <div className="mb-4 rounded-lg border border-red-400 bg-red-50 px-4 py-3 flex items-start gap-2">
          <svg
            className="mt-0.5 h-5 w-5 shrink-0 text-red-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
            />
          </svg>
          <div>
            <p className="text-sm font-semibold text-red-700">Margenwarnung</p>
            <p className="text-sm text-red-600">
              Die Gesamtmarge liegt unter dem Mindestwert von 20 %. Bitte Verkaufspreise prüfen.
            </p>
          </div>
        </div>
      )}

      {calcError && (
        <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {calcError}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-zinc-200">
        <table className="min-w-full text-sm">
          <thead className="bg-zinc-50 border-b border-zinc-200">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-600 uppercase tracking-wide">
                Produkt
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-zinc-600 uppercase tracking-wide w-20">
                Menge
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-zinc-600 uppercase tracking-wide w-36">
                Verkaufspreis (€)
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-zinc-600 uppercase tracking-wide w-32">
                Positionspreis
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-zinc-600 uppercase tracking-wide w-24">
                Marge
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {localItems.map((item, index) => {
              const calcLine = calcResult?.lineItems[index];
              return (
                <tr key={item.productId + index} className="bg-white">
                  <td className="px-4 py-3 text-zinc-900">
                    {item.productName || calcLine?.productName || item.productId}
                  </td>
                  <td className="px-4 py-3 text-right text-zinc-700">{item.quantity}</td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="number"
                      min={0.01}
                      step={0.01}
                      value={item.sellingPrice}
                      onChange={(e) => handlePriceChange(index, e.target.value)}
                      className="w-full rounded border border-zinc-300 px-2 py-1 text-right text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </td>
                  <td className="px-4 py-3 text-right text-zinc-700">
                    {calcLine
                      ? calcLine.lineTotal.toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        }) + " €"
                      : "—"}
                  </td>
                  <td
                    className={[
                      "px-4 py-3 text-right font-medium",
                      calcLine && calcLine.marginPercent < 20
                        ? "text-red-600"
                        : "text-green-700",
                    ].join(" ")}
                  >
                    {calcLine
                      ? calcLine.marginPercent.toFixed(1) + " %"
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {calcResult && (
            <tfoot className="bg-zinc-50 border-t-2 border-zinc-300">
              <tr>
                <td
                  colSpan={3}
                  className="px-4 py-3 text-right text-sm font-semibold text-zinc-700"
                >
                  Gesamt
                </td>
                <td className="px-4 py-3 text-right text-sm font-bold text-zinc-900">
                  {calcResult.totalPrice.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  €
                </td>
                <td
                  className={[
                    "px-4 py-3 text-right text-sm font-bold",
                    calcResult.marginWarning ? "text-red-600" : "text-green-700",
                  ].join(" ")}
                >
                  {calcResult.totalMargin.toFixed(1)} %
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {calculating && (
        <p className="mt-2 text-xs text-zinc-400">Berechnung läuft…</p>
      )}

      <div className="mt-6 flex justify-between gap-3">
        <button
          type="button"
          onClick={goPrev}
          className="px-5 py-2.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 transition-colors"
        >
          Zurück
        </button>
        <button
          type="button"
          onClick={handleWeiter}
          disabled={!calcResult || calculating}
          className="px-5 py-2.5 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Weiter
        </button>
      </div>
    </div>
  );
}
