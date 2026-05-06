// All requests go through the CRA proxy → http://localhost:5000
// Using /api/v1 prefix (legacy /api/* redirects with Sunset header)

const API_BASE = process.env.REACT_APP_API_URL
  ? `${process.env.REACT_APP_API_URL}/api/v1`
  : "/api/v1";

const TOKEN_KEY   = "ga_token";
const REFRESH_KEY = "ga_refresh";

function getToken()   { return localStorage.getItem(TOKEN_KEY); }
function getRefresh() { return localStorage.getItem(REFRESH_KEY); }

export function storeTokens(token, refreshToken) {
  localStorage.setItem(TOKEN_KEY, token);
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearTokens() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

let refreshPromise = null; // deduplicate concurrent refresh calls

async function tryRefresh() {
  const rt = getRefresh();
  if (!rt) return false;

  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ refreshToken: rt }),
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.token) {
          storeTokens(data.token, data.refreshToken);
          return true;
        }
        clearTokens();
        return false;
      })
      .catch(() => { clearTokens(); return false; })
      .finally(() => { refreshPromise = null; });
  }

  return refreshPromise;
}

async function request(method, path, body, retried = false) {
  const headers = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // On 401 try to refresh once, then retry
  if (res.status === 401 && !retried) {
    const refreshed = await tryRefresh();
    if (refreshed) return request(method, path, body, true);
    clearTokens();
    throw new Error("Session expired. Please sign in again.");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  // Auth
  login: async (username, password) => {
    const data = await request("POST", "/auth/login", { username, password });
    if (data.token) storeTokens(data.token, data.refreshToken);
    return data;
  },
  logout: async () => {
    await request("POST", "/auth/logout").catch(() => {});
    clearTokens();
  },
  registerRequest: (payload)     => request("POST", "/auth/register/request", payload),
  registerVerify:  (email, code) => request("POST", "/auth/register/verify", { email, code }),

  // Time entries — returns { rows, total }
  getEntries: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request("GET", `/entries${qs ? "?" + qs : ""}`);
  },
  addEntry:    (entry)     => request("POST",   "/entries", entry),
  updateEntry: (id, entry) => request("PUT",    `/entries/${id}`, entry),
  deleteEntry: (id)        => request("DELETE", `/entries/${id}`),

  // Export
  exportCsv: () => {
    const token = getToken();
    const url   = `${API_BASE}/entries/export`;
    return fetch(url, {
      headers: { "Authorization": token ? `Bearer ${token}` : "" },
    }).then(res => {
      if (!res.ok) throw new Error("Export failed");
      return res.blob();
    }).then(blob => {
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href     = objUrl;
      a.download = "time-entries.csv";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objUrl);
    });
  },
};
