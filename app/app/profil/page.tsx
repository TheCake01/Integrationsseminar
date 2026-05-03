"use client";

import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Header from "../components/Header";
import { apiGet, apiPatch, clearAuthCookies, getAuthEmail } from "../lib/api";

interface SignatureForm {
  signatureName: string;
  signatureRole: string;
  signatureEmail: string;
  signaturePhone: string;
}

const EMPTY_FORM: SignatureForm = {
  signatureName: "",
  signatureRole: "",
  signatureEmail: "",
  signaturePhone: "",
};

function subscribeNoop(): () => void {
  return () => {};
}

function getServerSnapshot(): string | null {
  return null;
}

export default function ProfilePage() {
  const router = useRouter();
  const accountEmail = useSyncExternalStore(
    subscribeNoop,
    getAuthEmail,
    getServerSnapshot
  );
  const [form, setForm] = useState<SignatureForm>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [passwordCurrent, setPasswordCurrent] = useState("");
  const [passwordNew, setPasswordNew] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [passwordChanging, setPasswordChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  useEffect(() => {
    apiGet("/api/profile/signature")
      .then(async (res) => {
        if (!res.ok) throw new Error("load_failed");
        const data = (await res.json()) as SignatureForm;
        setForm({
          signatureName: data.signatureName ?? "",
          signatureRole: data.signatureRole ?? "",
          signatureEmail: data.signatureEmail ?? "",
          signaturePhone: data.signaturePhone ?? "",
        });
      })
      .catch(() => {
        setError("Profil konnte nicht geladen werden.");
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await apiPatch("/api/profile/signature", form);
      if (!res.ok) {
        setError("Signatur konnte nicht gespeichert werden.");
        return;
      }
      setSuccess("Signatur gespeichert.");
    } catch {
      setError("Netzwerkfehler beim Speichern.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordChange(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (passwordNew.length < 8) {
      setPasswordError("Passwort muss mindestens 8 Zeichen lang sein.");
      return;
    }

    if (passwordNew !== passwordConfirm) {
      setPasswordError("Passwörter stimmen nicht überein.");
      return;
    }

    setPasswordChanging(true);

    try {
      const res = await apiPatch("/api/profile/password", {
        currentPassword: passwordCurrent,
        newPassword: passwordNew,
      });

      const data = (await res.json()) as { error?: string; message?: string };

      if (!res.ok) {
        setPasswordError(data.error ?? "Passwort konnte nicht geändert werden.");
        return;
      }

      setPasswordSuccess(data.message ?? "Passwort erfolgreich aktualisiert.");
      setPasswordCurrent("");
      setPasswordNew("");
      setPasswordConfirm("");
      clearAuthCookies();
      router.push("/login?passwordChanged=1");
    } catch {
      setPasswordError("Netzwerkfehler beim Passwortwechsel.");
    } finally {
      setPasswordChanging(false);
    }
  }

  function handleSignOut() {
    clearAuthCookies();
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-zinc-50">
      <Header />
      <main className="max-w-3xl mx-auto py-8 px-4">
        <h1 className="text-2xl font-semibold text-zinc-900 mb-6">Profil</h1>

        <section className="bg-white rounded-xl border border-zinc-200 p-6 mb-6">
          <h2 className="text-lg font-semibold text-zinc-900 mb-3">Konto</h2>
          <p className="text-sm text-zinc-600">
            E-Mail: <span className="font-medium text-zinc-900">{accountEmail ?? "-"}</span>
          </p>
          <div className="mt-4">
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 bg-white hover:bg-zinc-50 transition-colors"
            >
              Abmelden
            </button>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-zinc-200 p-6">
          <h2 className="text-lg font-semibold text-zinc-900 mb-1">Signatur</h2>
          <p className="text-sm text-zinc-500 mb-5">
            Diese Angaben werden automatisch im Abschluss des Angebots verwendet.
            Wenn Felder leer sind, erscheinen Platzhalter.
          </p>

          {loading ? (
            <p className="text-sm">Lade Profil…</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 text-zinc-900">
              <label className="text-sm">
                <span className="block mb-1 text-zinc-700 font-medium">Name</span>
                <input
                  value={form.signatureName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, signatureName: e.target.value }))
                  }
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
                  placeholder="Max Mustermann"
                />
              </label>

              <label className="text-sm">
                <span className="block mb-1 text-zinc-700 font-medium">Position</span>
                <input
                  value={form.signatureRole}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, signatureRole: e.target.value }))
                  }
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
                  placeholder="Vertrieb"
                />
              </label>

              <label className="text-sm">
                <span className="block mb-1 text-zinc-700 font-medium">E-Mail</span>
                <input
                  value={form.signatureEmail}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, signatureEmail: e.target.value }))
                  }
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
                  placeholder="max.mustermann@example.com"
                />
              </label>

              <label className="text-sm">
                <span className="block mb-1 text-zinc-700 font-medium">Telefon</span>
                <input
                  value={form.signaturePhone}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, signaturePhone: e.target.value }))
                  }
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
                  placeholder="+49 170 1234567"
                />
              </label>
            </div>
          )}

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
          {success && <p className="mt-4 text-sm text-green-600">{success}</p>}

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || saving}
              className="px-5 py-2.5 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-700 disabled:opacity-40"
            >
              {saving ? "Speichern…" : "Signatur speichern"}
            </button>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-zinc-200 p-6 mt-6">
          <h2 className="text-lg font-semibold text-zinc-900 mb-1">Passwort</h2>
          <p className="text-sm text-zinc-500 mb-5">
            Hier kannst du dein Passwort direkt ändern. Danach wirst du aus Sicherheitsgründen abgemeldet.
          </p>

          <form onSubmit={handlePasswordChange} className="grid grid-cols-1 gap-4 text-zinc-900">
            <label className="text-sm">
              <span className="block mb-1 text-zinc-700 font-medium">Aktuelles Passwort</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={passwordCurrent}
                onChange={(e) => setPasswordCurrent(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
              />
            </label>

            <label className="text-sm">
              <span className="block mb-1 text-zinc-700 font-medium">Neues Passwort</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={passwordNew}
                onChange={(e) => setPasswordNew(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
              />
            </label>

            <label className="text-sm">
              <span className="block mb-1 text-zinc-700 font-medium">Neues Passwort wiederholen</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 placeholder:text-zinc-400"
              />
            </label>

            {passwordError && <p className="text-sm text-red-600">{passwordError}</p>}
            {passwordSuccess && <p className="text-sm text-green-600">{passwordSuccess}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={passwordChanging || loading}
                className="px-5 py-2.5 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-700 disabled:opacity-40"
              >
                {passwordChanging ? "Speichern…" : "Passwort ändern"}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}