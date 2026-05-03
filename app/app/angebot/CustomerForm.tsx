"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuote, type CustomerData } from "./QuoteContext";
import { useWizardNav } from "./WizardNavContext";
import { apiGet } from "../lib/api";

type CustomerMode = "saved" | "new";

interface SavedCustomer extends CustomerData {
  id: number;
  updatedAt: string;
}

interface FieldErrors {
  companyName?: string;
  contactName?: string;
  industry?: string;
  customerSituation?: string;
}

function validate(data: CustomerData): FieldErrors {
  const errors: FieldErrors = {};
  if (!data.companyName.trim()) errors.companyName = "Pflichtfeld";
  if (!data.contactName.trim()) errors.contactName = "Pflichtfeld";
  if (!data.industry.trim()) errors.industry = "Pflichtfeld";
  if (!data.customerSituation.trim()) errors.customerSituation = "Pflichtfeld";
  return errors;
}

export default function CustomerForm() {
  const { quoteState, setCustomerData } = useQuote();
  const { goNext, goPrev, currentStep } = useWizardNav();

  const [mode, setMode] = useState<CustomerMode>("saved");
  const [savedCustomers, setSavedCustomers] = useState<SavedCustomer[]>([]);
  const [savedCustomersLoading, setSavedCustomersLoading] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [form, setForm] = useState<CustomerData>(quoteState.customerData);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const sortedSavedCustomers = useMemo(
    () => savedCustomers.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [savedCustomers]
  );

  useEffect(() => {
    apiGet("/api/customers")
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const data = (await res.json()) as SavedCustomer[];
        setSavedCustomers(data);

        const hasCustomerData =
          quoteState.customerData.companyName.trim() &&
          quoteState.customerData.contactName.trim() &&
          quoteState.customerData.industry.trim() &&
          quoteState.customerData.customerSituation.trim();

        const matching = data.find(
          (item) =>
            item.companyName === quoteState.customerData.companyName &&
            item.contactName === quoteState.customerData.contactName &&
            item.industry === quoteState.customerData.industry &&
            item.customerSituation === quoteState.customerData.customerSituation
        );

        if (matching) {
          setMode("saved");
          setSelectedCustomerId(matching.id);
          setForm({
            companyName: matching.companyName,
            contactName: matching.contactName,
            industry: matching.industry,
            customerSituation: matching.customerSituation,
          });
        } else if (hasCustomerData) {
          setMode("new");
        } else if (data.length > 0) {
          setMode("saved");
          setSelectedCustomerId(data[0].id);
          setForm({
            companyName: data[0].companyName,
            contactName: data[0].contactName,
            industry: data[0].industry,
            customerSituation: data[0].customerSituation,
          });
        } else {
          setMode("new");
        }
      })
      .catch(() => {
        setLoadError("Gespeicherte Kunden konnten nicht geladen werden.");
        setMode("new");
      })
      .finally(() => setSavedCustomersLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchMode(nextMode: CustomerMode) {
    setMode(nextMode);
    setErrors({});
    setSubmitError(null);

    if (nextMode === "saved") {
      if (sortedSavedCustomers.length === 0) return;
      const selected = sortedSavedCustomers.find((item) => item.id === selectedCustomerId) ?? sortedSavedCustomers[0];
      setSelectedCustomerId(selected.id);
      setForm({
        companyName: selected.companyName,
        contactName: selected.contactName,
        industry: selected.industry,
        customerSituation: selected.customerSituation,
      });
      return;
    }

    if (
      !form.companyName.trim() &&
      !form.contactName.trim() &&
      !form.industry.trim() &&
      !form.customerSituation.trim()
    ) {
      setForm(quoteState.customerData);
    }
  }

  function handleSavedCustomerChange(id: number) {
    setSelectedCustomerId(id);
    const selected = sortedSavedCustomers.find((customer) => customer.id === id);
    if (!selected) return;

    setForm({
      companyName: selected.companyName,
      contactName: selected.contactName,
      industry: selected.industry,
      customerSituation: selected.customerSituation,
    });
  }

  function handleChange(field: keyof CustomerData, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (mode === "saved") {
      if (!selectedCustomerId) {
        setSubmitError("Bitte einen gespeicherten Kunden auswählen.");
        return;
      }

      setCustomerData(form);
      goNext();
      return;
    }

    const fieldErrors = validate(form);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setLoading(true);
    setSubmitError(null);

    setCustomerData(form);
    goNext();
    setLoading(false);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h2 className="text-lg font-semibold text-zinc-900 mb-6">Kundendaten</h2>

      <div className="mb-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => switchMode("saved")}
          disabled={savedCustomersLoading || sortedSavedCustomers.length === 0}
          className={[
            "rounded-lg border px-4 py-3 text-sm font-medium text-left transition-colors",
            mode === "saved"
              ? "border-blue-600 bg-blue-50 text-blue-700"
              : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50",
            (savedCustomersLoading || sortedSavedCustomers.length === 0) ? "opacity-40 cursor-not-allowed" : "",
          ].join(" ")}
        >
          Gespeicherten Kunden wählen
        </button>

        <button
          type="button"
          onClick={() => switchMode("new")}
          className={[
            "rounded-lg border px-4 py-3 text-sm font-medium text-left transition-colors",
            mode === "new"
              ? "border-blue-600 bg-blue-50 text-blue-700"
              : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50",
          ].join(" ")}
        >
          Neuen Kunden anlegen
        </button>
      </div>

      {loadError && (
        <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {loadError}
        </div>
      )}

      {mode === "saved" && (
        <div className="mb-6">
          {savedCustomersLoading ? (
            <p className="text-sm text-zinc-500">Lade gespeicherte Kunden...</p>
          ) : sortedSavedCustomers.length === 0 ? (
            <p className="text-sm text-zinc-500">Keine gespeicherten Kunden gefunden. Bitte lege einen neuen Kunden an.</p>
          ) : (
            <div>
              <label htmlFor="savedCustomer" className="block text-sm font-medium text-zinc-700 mb-1">
                Kunde
              </label>
              <select
                id="savedCustomer"
                value={selectedCustomerId ?? ""}
                onChange={(e) => handleSavedCustomerChange(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {sortedSavedCustomers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.companyName} - {customer.contactName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      <div className={mode === "saved" ? "space-y-4 opacity-60" : "space-y-4"}>
        <div>
          <label htmlFor="companyName" className="block text-sm font-medium text-zinc-700 mb-1">
            Firmenname <span className="text-red-500">*</span>
          </label>
          <input
            id="companyName"
            type="text"
            value={form.companyName}
            onChange={(e) => handleChange("companyName", e.target.value)}
            disabled={mode === "saved"}
            className={[
              "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500",
              errors.companyName ? "border-red-400" : "border-zinc-300",
            ].join(" ")}
            placeholder="Muster GmbH"
          />
          {errors.companyName && (
            <p className="mt-1 text-xs text-red-500">{errors.companyName}</p>
          )}
        </div>

        <div>
          <label htmlFor="contactName" className="block text-sm font-medium text-zinc-700 mb-1">
            Ansprechpartner <span className="text-red-500">*</span>
          </label>
          <input
            id="contactName"
            type="text"
            value={form.contactName}
            onChange={(e) => handleChange("contactName", e.target.value)}
            disabled={mode === "saved"}
            className={[
              "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500",
              errors.contactName ? "border-red-400" : "border-zinc-300",
            ].join(" ")}
            placeholder="Max Mustermann"
          />
          {errors.contactName && (
            <p className="mt-1 text-xs text-red-500">{errors.contactName}</p>
          )}
        </div>

        <div>
          <label htmlFor="industry" className="block text-sm font-medium text-zinc-700 mb-1">
            Branche <span className="text-red-500">*</span>
          </label>
          <input
            id="industry"
            type="text"
            value={form.industry}
            onChange={(e) => handleChange("industry", e.target.value)}
            disabled={mode === "saved"}
            className={[
              "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500",
              errors.industry ? "border-red-400" : "border-zinc-300",
            ].join(" ")}
            placeholder="z.B. Maschinenbau, IT, Handel"
          />
          {errors.industry && (
            <p className="mt-1 text-xs text-red-500">{errors.industry}</p>
          )}
        </div>

        <div>
          <label htmlFor="customerSituation" className="block text-sm font-medium text-zinc-700 mb-1">
            Kundensituation <span className="text-red-500">*</span>
          </label>
          <textarea
            id="customerSituation"
            rows={4}
            value={form.customerSituation}
            onChange={(e) => handleChange("customerSituation", e.target.value)}
            disabled={mode === "saved"}
            className={[
              "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none",
              errors.customerSituation ? "border-red-400" : "border-zinc-300",
            ].join(" ")}
            placeholder="Beschreibe die aktuelle Situation und den Bedarf des Kunden..."
          />
          {errors.customerSituation && (
            <p className="mt-1 text-xs text-red-500">{errors.customerSituation}</p>
          )}
        </div>
      </div>

      {submitError && (
        <div className="mt-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {submitError}
        </div>
      )}

      <div className="mt-6 flex justify-between gap-3">
        <button
          type="button"
          onClick={goPrev}
          disabled={currentStep === 0 || loading}
          className="px-5 py-2.5 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Zurück
        </button>
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? "Speichern..." : "Weiter"}
        </button>
      </div>
    </form>
  );
}
