"use client";

import { useEffect, useMemo, useState } from "react";
import Header from "../components/Header";
import { apiGet, apiPatch, apiPost } from "../lib/api";

interface CustomerData {
  companyName: string;
  contactName: string;
  industry: string;
  customerSituation: string;
}

interface CustomerRecord extends CustomerData {
  id: number;
  createdAt: string;
  updatedAt: string;
}

const EMPTY_CUSTOMER: CustomerData = {
  companyName: "",
  contactName: "",
  industry: "",
  customerSituation: "",
};

const CUSTOMERS_PER_PAGE = 20;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function validate(data: CustomerData): Partial<Record<keyof CustomerData, string>> {
  const errors: Partial<Record<keyof CustomerData, string>> = {};
  if (!data.companyName.trim()) errors.companyName = "Pflichtfeld";
  if (!data.contactName.trim()) errors.contactName = "Pflichtfeld";
  if (!data.industry.trim()) errors.industry = "Pflichtfeld";
  if (!data.customerSituation.trim()) errors.customerSituation = "Pflichtfeld";
  return errors;
}

async function readApiError(res: Response, fallback: string) {
  const text = await res.text().catch(() => "");
  if (!text) return fallback;

  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // Non-JSON response body.
  }

  return fallback;
}

export default function KundenPage() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<number | null>(null);
  const [form, setForm] = useState<CustomerData>(EMPTY_CUSTOMER);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof CustomerData, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const sortedCustomers = useMemo(
    () =>
      customers.slice().sort((a, b) =>
        a.companyName.localeCompare(b.companyName, "de", {
          sensitivity: "base",
          numeric: true,
        })
      ),
    [customers]
  );

  const filteredCustomers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return sortedCustomers;

    return sortedCustomers.filter((customer) => {
      const searchableText = [customer.companyName, customer.contactName, customer.industry]
        .join(" ")
        .toLowerCase();
      return searchableText.includes(query);
    });
  }, [searchQuery, sortedCustomers]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / CUSTOMERS_PER_PAGE));
  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * CUSTOMERS_PER_PAGE;
    return filteredCustomers.slice(start, start + CUSTOMERS_PER_PAGE);
  }, [currentPage, filteredCustomers]);

  useEffect(() => {
    apiGet("/api/customers")
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const data = (await res.json()) as CustomerRecord[];
        setCustomers(data);
      })
      .catch(() => setLoadError("Kunden konnten nicht geladen werden."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  function handleChange(field: keyof CustomerData, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function openCreateModal() {
    setSubmitError(null);
    setSuccess(null);
    setFieldErrors({});
    setEditingCustomerId(null);
    setForm(EMPTY_CUSTOMER);
    setIsCreateModalOpen(true);
  }

  function openEditModal(customer: CustomerRecord) {
    setSubmitError(null);
    setSuccess(null);
    setFieldErrors({});
    setEditingCustomerId(customer.id);
    setForm({
      companyName: customer.companyName,
      contactName: customer.contactName,
      industry: customer.industry,
      customerSituation: customer.customerSituation,
    });
    setIsCreateModalOpen(true);
  }

  function closeCreateModal() {
    if (saving) return;
    setIsCreateModalOpen(false);
    setEditingCustomerId(null);
    setSubmitError(null);
    setSuccess(null);
    setFieldErrors({});
    setForm(EMPTY_CUSTOMER);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errors = validate(form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    setSubmitError(null);
    setSuccess(null);

    try {
      const res = editingCustomerId
        ? await apiPatch(`/api/customers/${editingCustomerId}`, form)
        : await apiPost("/api/customers", form);

      if (!res.ok) {
        if (editingCustomerId && res.status === 404) {
          setSubmitError("Fehler: Kunde nicht gefunden. Möglicherweise wurde er bereits gelöscht.");
          return;
        }

        const errorMessage = await readApiError(res, "Kunde konnte nicht gespeichert werden.");
        setSubmitError(errorMessage);
        return;
      }

      const savedCustomer = (await res.json()) as CustomerRecord;
      setCustomers((prev) => {
        const withoutDuplicate = prev.filter((customer) => customer.id !== savedCustomer.id);
        return [...withoutDuplicate, savedCustomer];
      });
      setForm(EMPTY_CUSTOMER);
      setFieldErrors({});
      setSuccess(editingCustomerId ? "Kunde aktualisiert." : "Kunde gespeichert.");
      setTimeout(() => setIsCreateModalOpen(false), 600);
    } catch {
      setSubmitError("Netzwerkfehler beim Speichern.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-50">
      <Header />
      <main className="max-w-5xl mx-auto py-8 px-4 space-y-8">
        <section className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-900 mb-3">Kunden</h1>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="shrink-0 px-4 py-2 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-700"
          >
            Neuen Kunden anlegen
          </button>
        </section>

        <section>
          {loading && <p className="text-sm text-zinc-500">Lade Kunden…</p>}
          {!loading && loadError && <p className="text-sm text-red-600">{loadError}</p>}
          {!loading && !loadError && sortedCustomers.length > 0 && (
            <div className="mb-4">
              <label htmlFor="customer-search" className="block text-sm font-medium text-zinc-700 mb-1">
                Suche
              </label>
              <input
                id="customer-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Firmenname, Ansprechpartner oder Branche durchsuchen"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}
          {!loading && !loadError && sortedCustomers.length === 0 && (
            <p className="text-sm text-zinc-500">Noch keine Kunden vorhanden.</p>
          )}
          {!loading && !loadError && sortedCustomers.length > 0 && filteredCustomers.length === 0 && (
            <p className="text-sm text-zinc-500">Keine Kunden für diese Suche gefunden.</p>
          )}
          {!loading && !loadError && filteredCustomers.length > 0 && (
            <div className="space-y-4">
              <div className="space-y-3">
                {paginatedCustomers.map((customer) => (
                  <button
                    key={customer.id}
                    type="button"
                    onClick={() => openEditModal(customer)}
                    className="w-full rounded-lg border border-zinc-200 bg-white p-4 text-left cursor-pointer hover:border-zinc-400 hover:shadow-sm transition"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-base font-semibold text-zinc-900">{customer.companyName}</h3>
                        <p className="text-sm text-zinc-600">{customer.contactName} · {customer.industry}</p>
                        <p className="mt-2 text-sm text-zinc-700 whitespace-pre-wrap">{customer.customerSituation}</p>
                      </div>
                      <span className="text-xs text-zinc-500 whitespace-nowrap">
                        Aktualisiert: {formatDate(customer.updatedAt)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between">
                  <p className="text-sm text-zinc-600">
                    Seite {currentPage} von {totalPages}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                      disabled={currentPage === 1}
                      className="px-3 py-2 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Zurück
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                      disabled={currentPage === totalPages}
                      className="px-3 py-2 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Weiter
                    </button>
                  </div>
                </div>
              )}
              <p className="text-xs text-zinc-500">{filteredCustomers.length} Kunden gefunden</p>
            </div>
          )}
        </section>
      </main>

      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 px-4"
          onClick={closeCreateModal}
          role="presentation"
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-zinc-200"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-customer-title"
          >
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-6 py-5">
              <div>
                <h2 id="create-customer-title" className="text-lg font-semibold text-zinc-900">
                  {editingCustomerId ? "Kunden bearbeiten" : "Neuen Kunden anlegen"}
                </h2>
                <p className="mt-1 text-sm text-zinc-600">
                  {editingCustomerId
                    ? "Passe die Kundendaten an und speichere die Änderungen."
                    : "Erfasse die Kundendaten, damit du sie im Wizard wiederverwenden kannst."}
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4 px-6 py-5">
              <div>
                <label htmlFor="companyName" className="block text-sm font-medium text-zinc-700 mb-1">
                  Firmenname <span className="text-red-500">*</span>
                </label>
                <input
                  id="companyName"
                  type="text"
                  value={form.companyName}
                  onChange={(e) => handleChange("companyName", e.target.value)}
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500",
                    fieldErrors.companyName ? "border-red-400" : "border-zinc-300",
                  ].join(" ")}
                  placeholder="Muster GmbH"
                />
                {fieldErrors.companyName && <p className="mt-1 text-xs text-red-500">{fieldErrors.companyName}</p>}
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
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500",
                    fieldErrors.contactName ? "border-red-400" : "border-zinc-300",
                  ].join(" ")}
                  placeholder="Max Mustermann"
                />
                {fieldErrors.contactName && <p className="mt-1 text-xs text-red-500">{fieldErrors.contactName}</p>}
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
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500",
                    fieldErrors.industry ? "border-red-400" : "border-zinc-300",
                  ].join(" ")}
                  placeholder="Maschinenbau"
                />
                {fieldErrors.industry && <p className="mt-1 text-xs text-red-500">{fieldErrors.industry}</p>}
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
                  className={[
                    "w-full rounded-lg border px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none",
                    fieldErrors.customerSituation ? "border-red-400" : "border-zinc-300",
                  ].join(" ")}
                  placeholder="Beschreibe die aktuelle Situation und den Bedarf des Kunden..."
                />
                {fieldErrors.customerSituation && <p className="mt-1 text-xs text-red-500">{fieldErrors.customerSituation}</p>}
              </div>

              {submitError && <p className="text-sm text-red-600">{submitError}</p>}
              {success && <p className="text-sm text-green-600">{success}</p>}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  className="px-4 py-2 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-700 disabled:opacity-40"
                >
                  {saving ? "Speichern…" : editingCustomerId ? "Änderungen speichern" : "Kunde speichern"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
