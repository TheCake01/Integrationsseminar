"use client";

import { useState, useRef, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { QuoteProvider, useQuote } from "./QuoteContext";
import { WizardNavContext } from "./WizardNavContext";
import Header from "../components/Header";
import { apiGet, apiPost, apiPatch } from "../lib/api";

const STEPS = [
  { id: 1, label: "Kundendaten" },
  { id: 2, label: "Produkte" },
  { id: 3, label: "Kalkulation" },
  { id: 4, label: "KI-Text" },
  { id: 5, label: "PDF" },
] as const;

interface StepConfig {
  component: ReactNode;
  /** When true, the global "Next" button is hidden for this step because the step manages its own navigation. */
  hideGlobalNext?: boolean;
}

interface WizardShellProps {
  steps: StepConfig[];
  initialQuoteId?: number;
}

function WizardContent({ steps, initialQuoteId }: WizardShellProps) {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(0);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(!!initialQuoteId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const {
    quoteState,
    quoteId,
    setQuoteId,
    setCustomerData,
    setLineItems,
    setCalculationResult,
    setGeneratedText,
    setGeneratedSections,
  } = useQuote();

  // Load an existing draft into the shared wizard state before rendering the step flow.
  useEffect(() => {
    if (!initialQuoteId) return;
    let cancelled = false;
    async function loadQuote() {
      try {
        const res = await apiGet(`/api/quotes/${initialQuoteId}`);
        if (!res.ok) {
          if (!cancelled) setLoadError("Angebot konnte nicht geladen werden.");
          return;
        }
        const data = await res.json();
        if (!cancelled) {
          if (data.status && data.status !== "draft") {
            router.replace(`/angebote/${data.id}`);
            return;
          }

          if (data.customerData) setCustomerData(data.customerData);
          if (data.lineItems) setLineItems(data.lineItems);
          if (data.calculationResult) setCalculationResult(data.calculationResult);
          if (
            typeof data.coverLetter === "string" ||
            typeof data.description === "string" ||
            typeof data.outro === "string"
          ) {
            setGeneratedSections(
              typeof data.coverLetter === "string" ? data.coverLetter : "",
              typeof data.description === "string" ? data.description : "",
              typeof data.outro === "string" ? data.outro : ""
            );
          } else if (data.generatedText) {
            setGeneratedText(data.generatedText);
          }
          setQuoteId(data.id);
        }
      } catch {
        if (!cancelled) setLoadError("Netzwerkfehler beim Laden des Angebots.");
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    }
    loadQuote();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuoteId, router]);

  const goNext = () => setCurrentStep((s) => Math.min(s + 1, STEPS.length - 1));
  const goPrev = () => setCurrentStep((s) => Math.max(s - 1, 0));

  // Persist the current wizard state as a draft, creating a new quote when needed.
  const saveDraft = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const title = quoteState.customerData.companyName.trim() || "Entwurf";
      const payload = {
        title,
        status: "draft",
        customerData: quoteState.customerData,
        lineItems: quoteState.lineItems,
        calculationResult: quoteState.calculationResult,
        coverLetter: quoteState.coverLetterText,
        description: quoteState.descriptionText,
        outro: quoteState.outroText,
        generatedText: quoteState.generatedText,
      };

      let res: Response;
      if (quoteId) {
        res = await apiPatch(`/api/quotes/${quoteId}`, payload);
      } else {
        res = await apiPost("/api/quotes", payload);
      }

      if (res.ok) {
        const data = await res.json();
        if (!quoteId && data.id) {
          setQuoteId(data.id);
        }
        setSaveSuccess(true);
        if (dismissTimer.current) clearTimeout(dismissTimer.current);
        dismissTimer.current = setTimeout(() => setSaveSuccess(false), 3000);
      } else if (res.status === 401) {
        setSaveError("Bitte erneut anmelden und danach erneut speichern.");
      } else {
        setSaveError("Entwurf konnte nicht gespeichert werden.");
      }
    } catch {
      setSaveError("Netzwerkfehler beim Speichern.");
    } finally {
      setSaving(false);
    }
  };

  // Finalize the quote by storing the customer record first and then marking the quote as sent.
  const issueQuote = async () => {
    setIssueError(null);
    if (!quoteState.calculationResult || !quoteState.generatedText?.trim()) {
      setIssueError("Bitte alle Schritte abschließen, bevor Sie das Angebot ausstellen. Generieren Sie einen Text in Schritt 4.");
      return;
    }

    setIssuing(true);
    try {
      const hasCustomerData =
        quoteState.customerData.companyName.trim() &&
        quoteState.customerData.contactName.trim() &&
        quoteState.customerData.industry.trim() &&
        quoteState.customerData.customerSituation.trim();

      if (!hasCustomerData) {
        setIssueError("Bitte Kundendaten im ersten Schritt ausfüllen.");
        return;
      }

      const customerRes = await apiPost("/api/customers", quoteState.customerData);
      if (!customerRes.ok && customerRes.status !== 409) {
        if (customerRes.status === 401) {
          setIssueError("Bitte erneut anmelden und erneut versuchen.");
          return;
        }
        setIssueError("Kunde konnte beim Ausstellen nicht gespeichert werden.");
        return;
      }

      const title = quoteState.customerData.companyName.trim() || "Angebot";
      const payload = {
        title,
        status: "sent",
        customerData: quoteState.customerData,
        lineItems: quoteState.lineItems,
        calculationResult: quoteState.calculationResult,
        coverLetter: quoteState.coverLetterText,
        description: quoteState.descriptionText,
        outro: quoteState.outroText,
        generatedText: quoteState.generatedText,
      };

      let res: Response;
      if (quoteId) {
        res = await apiPatch(`/api/quotes/${quoteId}`, payload);
      } else {
        res = await apiPost("/api/quotes", payload);
      }

      if (!res.ok) {
        if (res.status === 401) {
          setIssueError("Bitte erneut anmelden und erneut versuchen.");
          return;
        }
        setIssueError("Angebot konnte nicht ausgestellt werden.");
        return;
      }

      const data = await res.json();
      const nextId = quoteId ?? data.id;
      if (nextId) {
        router.push(`/angebote/${nextId}`);
      } else {
        setIssueError("Angebot wurde erstellt, konnte aber nicht geöffnet werden.");
      }
    } catch {
      setIssueError("Netzwerkfehler beim Ausstellen.");
    } finally {
      setIssuing(false);
    }
  };

  const currentStepConfig = steps[currentStep];
  const hideGlobalNext = currentStepConfig?.hideGlobalNext ?? false;

  return (
    <WizardNavContext.Provider value={{ goNext, goPrev, currentStep }}>
      <Header />
      <div className="min-h-screen bg-zinc-50 py-8 px-4">
        <div className="max-w-3xl mx-auto">
          <div className="mb-8 flex items-start justify-between gap-4">
            <h1 className="text-2xl font-semibold text-zinc-900">
              Angebotserstellung
            </h1>
            <div className="flex flex-col items-end gap-2">
              <button
                onClick={saveDraft}
                disabled={saving}
                className="px-5 py-2.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {saving ? "Speichern…" : "Entwurf speichern"}
              </button>
              {saveSuccess && (
                <span className="text-sm text-green-600 font-medium">
                  Entwurf gespeichert
                </span>
              )}
              {saveError && (
                <span className="text-sm text-red-600 font-medium">
                  {saveError}
                </span>
              )}
            </div>
          </div>

          {/* Progress indicator */}
          <nav aria-label="Fortschritt" className="mb-8">
            <ol className="flex items-center gap-0">
              {STEPS.map((step, index) => {
                const isActive = index === currentStep;
                const isDone = index < currentStep;

                return (
                  <li key={step.id} className="flex items-center flex-1 last:flex-none">
                    <div className="flex flex-col items-center">
                      <div
                        className={[
                          "flex h-9 w-9 items-center justify-center rounded-full text-sm font-medium border-2 transition-colors",
                          isActive
                            ? "border-blue-600 bg-blue-600 text-white"
                            : isDone
                            ? "border-blue-600 bg-blue-600 text-white"
                            : "border-zinc-300 bg-white text-zinc-500",
                        ].join(" ")}
                        aria-current={isActive ? "step" : undefined}
                      >
                        {isDone ? (
                          <svg
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2.5}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                        ) : (
                          step.id
                        )}
                      </div>
                      <span
                        className={[
                          "mt-1 text-xs font-medium whitespace-nowrap",
                          isActive ? "text-blue-600" : isDone ? "text-blue-600" : "text-zinc-400",
                        ].join(" ")}
                      >
                        {step.label}
                      </span>
                    </div>
                    {index < STEPS.length - 1 && (
                      <div
                        className={[
                          "flex-1 h-0.5 mx-2 -mt-4.5",
                          isDone ? "bg-blue-600" : "bg-zinc-200",
                        ].join(" ")}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

          {/* Step content */}
          <div className="bg-white rounded-xl border border-zinc-200 p-6 min-h-64">
            {initialLoading ? (
              <div className="flex items-center justify-center h-48 text-zinc-400">
                <svg className="animate-spin h-6 w-6 mr-3 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                </svg>
                Angebot wird geladen…
              </div>
            ) : loadError ? (
              <div className="flex items-center justify-center h-48">
                <p className="text-red-600 text-sm">{loadError}</p>
              </div>
            ) : (
              currentStepConfig?.component ?? (
                <div className="flex items-center justify-center h-48 text-zinc-400">
                  Schritt {currentStep + 1}: {STEPS[currentStep].label}
                </div>
              )
            )}
          </div>

          {/* Navigation buttons */}
          <div className="mt-6 space-y-2">
            {issueError && (
              <p className="text-sm text-red-600 font-medium text-right">
                {issueError}
              </p>
            )}
            <div className="flex justify-end">
              <div className="flex items-center gap-3 flex-nowrap">
                {currentStep === STEPS.length - 1 && (
                  <button
                    onClick={issueQuote}
                    disabled={issuing}
                    className="px-5 py-2.5 rounded-lg bg-emerald-600 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {issuing ? "Wird ausgestellt…" : "Angebot ausstellen"}
                  </button>
                )}
                {!hideGlobalNext && (
                  <button
                    onClick={goPrev}
                    disabled={currentStep === 0}
                    className="px-5 py-2.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    Zurück
                  </button>
                )}
                {!hideGlobalNext && (
                  <button
                    onClick={goNext}
                    disabled={currentStep === STEPS.length - 1}
                    className="px-5 py-2.5 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    Weiter
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </WizardNavContext.Provider>
  );
}

export default function WizardShell({ steps, initialQuoteId }: WizardShellProps) {
  return (
    <QuoteProvider>
      <WizardContent steps={steps} initialQuoteId={initialQuoteId} />
    </QuoteProvider>
  );
}
