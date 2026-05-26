// All requests go through the Vite proxy → http://localhost:5001
// Using /api/v1 prefix (legacy /api/* redirects with Sunset header)

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api/v1`
  : "/api/v1";

// Access token lives in memory only — never persisted to localStorage
let _token = null;

export function setToken(t)  { _token = t; }
export function getToken()   { return _token; }

export function clearUser() {
  _token = null;
  localStorage.removeItem("ga_user");
}

function getCsrfCookie() {
  const match = document.cookie.match(/(?:^|;\s*)ga_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

let refreshPromise = null; // deduplicate concurrent refresh calls

export async function tryRefresh() {
  const csrf = getCsrfCookie();
  if (!csrf) return false;

  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method:      "POST",
      credentials: "include",
      headers:     { "X-CSRF-Token": csrf, "Content-Type": "application/json" },
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.token) {
          setToken(data.token);
          return data.user || true; // return updated user profile if available
        }
        clearUser();
        return false;
      })
      .catch(() => { clearUser(); return false; })
      .finally(() => { refreshPromise = null; });
  }

  return refreshPromise;
}

async function request(method, path, body, retried = false) {
  const headers = { "Content-Type": "application/json" };
  if (_token) headers["Authorization"] = `Bearer ${_token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: "include", // forwards rt + ga_csrf cookies through Vite proxy
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // On 401 try to refresh once, then retry
  if (res.status === 401 && !retried) {
    const refreshed = await tryRefresh();
    if (refreshed) return request(method, path, body, true);
    clearUser();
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
    if (data.token) setToken(data.token);
    return data;
  },
  logout: async () => {
    const csrf  = getCsrfCookie();
    const token = getToken();
    await fetch(`${API_BASE}/auth/logout`, {
      method:      "POST",
      credentials: "include",
      headers: {
        "Authorization": token ? `Bearer ${token}` : "",
        "X-CSRF-Token":  csrf || "",
        "Content-Type":  "application/json",
      },
    }).catch(() => {});
    clearUser();
  },
  registerRequest: (payload)     => request("POST", "/auth/register/request", payload),
  registerVerify:  (email, code) => {
    return request("POST", "/auth/register/verify", { email, code }).then(data => {
      if (data?.token) setToken(data.token);
      return data;
    });
  },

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
    const url = `${API_BASE}/entries/export`;
    return fetch(url, {
      credentials: "include",
      headers: { "Authorization": _token ? `Bearer ${_token}` : "" },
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
