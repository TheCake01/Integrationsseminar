"use client";

import { useState } from "react";
import { useQuote } from "./QuoteContext";
import { useWizardNav } from "./WizardNavContext";
import { apiPost } from "../lib/api";

export default function TextGenerationStep() {
  const { quoteState, setGeneratedSections } = useQuote();
  const { goNext, goPrev } = useWizardNav();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generationMode, setGenerationMode] = useState<"auto" | "hybrid" | "rag">("hybrid");
  const [coverLetterText, setCoverLetterText] = useState(
    quoteState.coverLetterText || quoteState.generatedText
  );
  const [descriptionText, setDescriptionText] = useState(
    quoteState.descriptionText
  );
  const [outroText, setOutroText] = useState(quoteState.outroText);

  // Request the backend to generate structured offer text and mirror the result into editable fields.
  async function handleGenerate() {
    setLoading(true);
    setError(null);

    try {
      const res = await apiPost("/api/quote/generate-text", {
        mode: generationMode,
        customerData: quoteState.customerData,
        lineItems: quoteState.lineItems,
        calculationResult: quoteState.calculationResult,
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Fehler bei der Textgenerierung.");
        return;
      }

      const data = (await res.json()) as {
        generatedText?: string;
        coverLetter?: string;
        description?: string;
        outro?: string;
      };

      const nextCoverLetter = (data.coverLetter ?? "").trim();
      const nextDescription = (data.description ?? "").trim();
      const nextOutro = (data.outro ?? "").trim();

      setCoverLetterText(nextCoverLetter);
      setDescriptionText(nextDescription);
      setOutroText(nextOutro);
      setGeneratedSections(nextCoverLetter, nextDescription, nextOutro);
    } catch {
      setError("Verbindungsfehler. Bitte erneut versuchen.");
    } finally {
      setLoading(false);
    }
  }

  function handleCoverLetterChange(value: string) {
    setCoverLetterText(value);
    setGeneratedSections(value, descriptionText, outroText);
  }

  function handleDescriptionChange(value: string) {
    setDescriptionText(value);
    setGeneratedSections(coverLetterText, value, outroText);
  }

  function handleOutroChange(value: string) {
    setOutroText(value);
    setGeneratedSections(coverLetterText, descriptionText, value);
  }

  function handleWeiter() {
    goNext();
  }

  return (
    <div className="flex min-h-64 flex-col">
      <h2 className="text-lg font-semibold text-zinc-900 mb-6">KI-Angebotstext</h2>

      {error && (
        <div className="mb-4 rounded-lg border border-red-400 bg-red-50 px-4 py-3 flex items-start gap-3">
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
          <div className="flex-1">
            <p className="text-sm font-semibold text-red-700">Fehler bei der Textgenerierung</p>
            <p className="text-sm text-red-600">{error}</p>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            className="ml-2 shrink-0 rounded-lg border border-red-400 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 transition-colors"
          >
            Erneut versuchen
          </button>
        </div>
      )}

      <div className="mb-4">
        <label htmlFor="generation-mode" className="mb-2 block text-sm font-medium text-zinc-700">
          Inferenz-Modus
        </label>
        <select
          id="generation-mode"
          value={generationMode}
          onChange={(e) => setGenerationMode(e.target.value as "auto" | "hybrid" | "rag")}
          className="mb-3 w-full max-w-xs rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="hybrid">Hybrid: Fine-Tuned + RAG</option>
          <option value="auto">Auto (Fine-Tuned bevorzugt, Fallback falls nicht verfügbar)</option>
          <option value="rag">Nur RAG / Basismodell</option>
        </select>

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? (
            <>
              <svg
                className="h-4 w-4 animate-spin"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8v8H4z"
                />
              </svg>
              Text wird generiert…
            </>
          ) : (
            "Text generieren"
          )}
        </button>
      </div>

      {(coverLetterText || descriptionText || outroText) && (
        <div className="mb-6">
          <label
            htmlFor="cover-letter"
            className="block text-sm font-medium text-zinc-700 mb-2"
          >
            Anschreiben{" "}
            <span className="text-xs text-zinc-400 font-normal">(bearbeitbar)</span>
          </label>
          <textarea
            id="cover-letter"
            value={coverLetterText}
            onChange={(e) => handleCoverLetterChange(e.target.value)}
            rows={9}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-sm text-zinc-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />

          <label
            htmlFor="description-text"
            className="block text-sm font-medium text-zinc-700 mb-2 mt-4"
          >
            Beschreibung{" "}
            <span className="text-xs text-zinc-400 font-normal">(bearbeitbar)</span>
          </label>
          <textarea
            id="description-text"
            value={descriptionText}
            onChange={(e) => handleDescriptionChange(e.target.value)}
            rows={8}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-sm text-zinc-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />

          <label
            htmlFor="outro-text"
            className="block text-sm font-medium text-zinc-700 mb-2 mt-4"
          >
            Abschluss{" "}
            <span className="text-xs text-zinc-400 font-normal">(bearbeitbar)</span>
          </label>
          <textarea
            id="outro-text"
            value={outroText}
            onChange={(e) => handleOutroChange(e.target.value)}
            rows={5}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-sm text-zinc-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>
      )}

      <div className="mt-auto pt-6 flex justify-between gap-3">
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
          disabled={(!coverLetterText && !descriptionText && !outroText) || loading}
          className="px-5 py-2.5 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Weiter
        </button>
      </div>
    </div>
  );
}
