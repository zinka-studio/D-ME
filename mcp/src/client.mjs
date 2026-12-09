/**
 * Thin HTTP client for the D-ME Worker API (/api/*).
 * The admin token is only ever placed in the Authorization header. It is never logged or returned.
 */

export class DmeError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "DmeError";
    this.status = status;
  }
}

export function readConfig(env = process.env) {
  const rawUrl = (env.DME_URL ?? "").trim();
  const token = (env.DME_ADMIN_TOKEN ?? "").trim();
  if (!rawUrl) throw new Error("DME_URL is not set (the address of your D-ME dashboard, for example https://d-me.<name>.workers.dev)");
  if (!token) throw new Error("DME_ADMIN_TOKEN is not set (the dashboard password, ADMIN_TOKEN)");
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("DME_URL is not a valid URL"); }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("DME_URL must start with https:// (http:// is allowed only for localhost)");
  }
  return { baseUrl: url.origin, token };
}

export function createClient({ baseUrl, token, fetchImpl = fetch }) {
  async function request(method, path, { query, body } = {}) {
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      throw new DmeError(`Could not reach the D-ME dashboard: ${error instanceof Error ? error.message : "network error"}`, 0);
    }
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
    if (!response.ok) {
      if (response.status === 401) throw new DmeError("The dashboard rejected the password (401). Check DME_ADMIN_TOKEN.", 401);
      const detail = payload && typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`;
      throw new DmeError(detail, response.status);
    }
    return payload;
  }

  return {
    get: (path, query) => request("GET", path, { query }),
    post: (path, body) => request("POST", path, { body }),
    patch: (path, body) => request("PATCH", path, { body }),
    del: (path) => request("DELETE", path),
  };
}
