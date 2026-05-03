"use client";

import { useQuote } from "./QuoteContext";
import { useWizardNav } from "./WizardNavContext";

export default function PdfExportStep() {
  const { quoteState } = useQuote();
  const { goPrev } = useWizardNav();
  const {
    customerData,
    calculationResult,
    generatedText,
    coverLetterText,
    descriptionText,
    outroText,
  } = quoteState;

  return (
    <div>
      <h2 className="text-lg font-semibold text-zinc-900 mb-6">Angebots-Vorschau</h2>

      <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
        PDF-Download ist erst nach dem Ausstellen des Angebots möglich.
      </div>

      {/* Customer data */}
      <section className="mb-6 rounded-lg border border-zinc-200 p-4">
        <h3 className="text-sm font-semibold text-zinc-700 mb-3">Kundendaten</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-500">Firmenname</dt>
          <dd className="text-zinc-900">{customerData.companyName || "–"}</dd>
          <dt className="text-zinc-500">Ansprechpartner</dt>
          <dd className="text-zinc-900">{customerData.contactName || "–"}</dd>
          <dt className="text-zinc-500">Branche</dt>
          <dd className="text-zinc-900">{customerData.industry || "–"}</dd>
          <dt className="text-zinc-500">Kundensituation</dt>
          <dd className="text-zinc-900 col-span-2 mt-1">{customerData.customerSituation || "–"}</dd>
        </dl>
      </section>

      {/* Line items */}
      {calculationResult && (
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
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {calculationResult.lineItems.map((item, i) => (
                  <tr key={i} className="bg-white">
                    <td className="px-4 py-2 text-zinc-900">{item.productName}</td>
                    <td className="px-4 py-2 text-right text-zinc-700">{item.quantity}</td>
                    <td className="px-4 py-2 text-right text-zinc-700">
                      {item.sellingPrice.toFixed(2)} €
                    </td>
                    <td className="px-4 py-2 text-right text-zinc-700">
                      {item.lineTotal.toFixed(2)} €
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-zinc-50 font-semibold text-zinc-900">
                <tr>
                  <td className="px-4 py-2" colSpan={3}>
                    Gesamtpreis
                  </td>
                  <td className="px-4 py-2 text-right">
                    {calculationResult.totalPrice.toFixed(2)} €
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>


        </section>
      )}

      {/* Offer text */}
      {(coverLetterText || descriptionText || outroText || generatedText) && (
        <section className="mb-6 rounded-lg border border-zinc-200 p-4">
          <p className="text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
            {coverLetterText || generatedText}
          </p>

          {descriptionText && (
            <p className="mt-5 text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
              {descriptionText}
            </p>
          )}

          {outroText && (
            <p className="mt-5 text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
              {outroText}
            </p>
          )}
        </section>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={goPrev}
          className="px-5 py-2.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 transition-colors"
        >
          Zurück
        </button>
      </div>
    </div>
  );
}
