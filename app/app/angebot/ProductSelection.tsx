"use client";

import { useState, useEffect } from "react";
import { useQuote, type LineItem } from "./QuoteContext";
import { useWizardNav } from "./WizardNavContext";
import { apiGet } from "../lib/api";

interface Product {
  id: string;
  name: string;
  description: string;
  purchasePrice: number;
  listPrice: number;
  category: string;
}

interface LocalLineItem {
  productId: string;
  quantity: string; // string for controlled input
}

function emptyItem(): LocalLineItem {
  return { productId: "", quantity: "1" };
}

export default function ProductSelection() {
  const { quoteState, setLineItems } = useQuote();
  const { goNext, goPrev } = useWizardNav();

  const [products, setProducts] = useState<Product[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<LocalLineItem[]>(() => {
    if (quoteState.lineItems.length > 0) {
      return quoteState.lineItems.map((li) => ({
        productId: li.productId,
        quantity: String(li.quantity),
      }));
    }
    return [emptyItem()];
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    apiGet("/api/products")
      .then((res) => res.json())
      .then((data: { products: Product[] }) => setProducts(data.products))
      .catch(() => setLoadError("Produkte konnten nicht geladen werden."));
  }, []);

  function handleProductChange(index: number, productId: string) {
    setItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], productId };
      return next;
    });
    clearItemError(index);
  }

  function handleQuantityChange(index: number, value: string) {
    setItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], quantity: value };
      return next;
    });
    clearItemError(index);
  }

  function clearItemError(index: number) {
    setErrors((prev) => {
      const next = [...prev];
      next[index] = "";
      return next;
    });
  }

  function addItem() {
    setItems((prev) => [...prev, emptyItem()]);
    setErrors((prev) => [...prev, ""]);
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
    setErrors((prev) => prev.filter((_, i) => i !== index));
  }

  // Validate the selected products locally before converting them into shared quote line items.
  function validate(): boolean {
    const newErrors = items.map((item) => {
      if (!item.productId) return "Bitte ein Produkt wählen";
      const qty = parseInt(item.quantity, 10);
      if (!item.quantity || isNaN(qty) || qty < 1) return "Menge muss ≥ 1 sein";
      return "";
    });
    setErrors(newErrors);
    if (items.length === 0) {
      setFormError("Mindestens eine Position erforderlich.");
      return false;
    }
    setFormError(null);
    return newErrors.every((e) => e === "");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    const lineItems: LineItem[] = items.map((item) => {
      const product = products.find((p) => p.id === item.productId);
      return {
        productId: item.productId,
        quantity: parseInt(item.quantity, 10),
        sellingPrice: product?.listPrice ?? 0,
      };
    });

    setLineItems(lineItems);
    goNext();
  }

  if (loadError) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
        {loadError}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h2 className="text-lg font-semibold text-zinc-900 mb-6">Produktauswahl</h2>

      <div className="space-y-4">
        {items.map((item, index) => (
          <div key={index}>
            <div className="flex gap-3 items-start p-4 rounded-lg border border-zinc-200 bg-zinc-50">
              <div className="flex-1 min-w-0">
                <label
                  htmlFor={`product-${index}`}
                  className="block text-xs font-medium text-zinc-600 mb-1"
                >
                  Produkt <span className="text-red-500">*</span>
                </label>
                <select
                  id={`product-${index}`}
                  value={item.productId}
                  onChange={(e) => handleProductChange(index, e.target.value)}
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500",
                    errors[index] && !item.productId
                      ? "border-red-400"
                      : "border-zinc-300",
                  ].join(" ")}
                >
                  <option value="">Bitte wählen...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.category}) — {p.listPrice.toLocaleString("de-DE")} €
                    </option>
                  ))}
                </select>
              </div>

              <div className="w-28 shrink-0">
                <label
                  htmlFor={`quantity-${index}`}
                  className="block text-xs font-medium text-zinc-600 mb-1"
                >
                  Menge <span className="text-red-500">*</span>
                </label>
                <input
                  id={`quantity-${index}`}
                  type="number"
                  min={1}
                  step={1}
                  value={item.quantity}
                  onChange={(e) => handleQuantityChange(index, e.target.value)}
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500",
                    errors[index] && item.productId
                      ? "border-red-400"
                      : "border-zinc-300",
                  ].join(" ")}
                />
              </div>

              {items.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeItem(index)}
                  className="mt-5 p-1.5 rounded text-zinc-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                  aria-label="Position entfernen"
                >
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>

            {errors[index] && (
              <p className="mt-2 px-1 text-xs text-red-500 wrap-break-word">
                Position {index + 1}: {errors[index]}
              </p>
            )}
          </div>
        ))}
      </div>

      {formError && (
        <div className="mt-3 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {formError}
        </div>
      )}

      <button
        type="button"
        onClick={addItem}
        className="mt-4 flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 transition-colors"
      >
        <svg
          className="h-4 w-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
        </svg>
        Position hinzufügen
      </button>

      <div className="mt-6 flex justify-between gap-3">
        <button
          type="button"
          onClick={goPrev}
          className="px-5 py-2.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 transition-colors"
        >
          Zurück
        </button>
        <button
          type="submit"
          className="px-5 py-2.5 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Weiter
        </button>
      </div>
    </form>
  );
}
