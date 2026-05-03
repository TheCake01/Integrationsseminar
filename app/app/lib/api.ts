const rawApiBase = (process.env.NEXT_PUBLIC_API_URL ?? "")
  .trim()
  .replace(/^['\"]|['\"]$/g, "");

function normalizeApiBase(value: string): string {
  if (!value) return "http://localhost:4000";

  try {
    const parsed = new URL(value);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // Ignore invalid URLs and use fallback below.
  }

  return "http://localhost:4000";
}

const API_BASE = normalizeApiBase(rawApiBase);

function getToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )auth_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function apiGet(path: string): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    headers: { ...authHeaders() },
  });
}

export async function apiPost(path: string, body: unknown): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  });
}

export async function apiPatch(
  path: string,
  body: unknown
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  });
}

export async function apiDelete(path: string): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "DELETE",
    headers: { ...authHeaders() },
  });
}

export function setAuthCookies(token: string, email: string): void {
  const maxAge = 7 * 24 * 60 * 60; // 7 days
  document.cookie = `auth_token=${encodeURIComponent(token)}; path=/; max-age=${maxAge}; SameSite=Strict`;
  document.cookie = `auth_email=${encodeURIComponent(email)}; path=/; max-age=${maxAge}; SameSite=Strict`;
}

export function clearAuthCookies(): void {
  document.cookie = "auth_token=; path=/; max-age=0";
  document.cookie = "auth_email=; path=/; max-age=0";
}

export function getAuthEmail(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )auth_email=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}
