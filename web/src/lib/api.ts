export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

// Registered by AuthProvider: fired when a request 401s and the silent refresh
// also fails, so the app can drop the stale user and return to the login screen
// instead of leaving pages stuck on an infinite spinner.
let sessionExpiredHandler: (() => void) | null = null;
export function setSessionExpiredHandler(fn: () => void) { sessionExpiredHandler = fn; }

// Bearer-token fallback for embedded iframe previews that block third-party
// cookies AND localStorage. The primary store is IN-MEMORY (module scope) so the
// tokens survive the whole page session even when both cookies and localStorage
// are unavailable; localStorage is only a best-effort backup for normal tabs.
const AT_KEY = 'obcrm-at';
const RT_KEY = 'obcrm-rt';
let memAccess: string | null = null;
let memRefresh: string | null = null;
// Hydrate from localStorage once at startup (works in normal tabs; no-op if blocked).
try { memAccess = localStorage.getItem(AT_KEY); memRefresh = localStorage.getItem(RT_KEY); } catch { /* storage blocked */ }
export function storeTokens(accessToken: string, refreshToken: string): void {
  memAccess = accessToken; memRefresh = refreshToken;
  try { localStorage.setItem(AT_KEY, accessToken); localStorage.setItem(RT_KEY, refreshToken); } catch { /* storage unavailable */ }
}
export function clearTokens(): void {
  memAccess = null; memRefresh = null;
  try { localStorage.removeItem(AT_KEY); localStorage.removeItem(RT_KEY); } catch { /* ignore */ }
}
export function getRefreshToken(): string | null {
  if (memRefresh) return memRefresh;
  try { return localStorage.getItem(RT_KEY); } catch { return null; }
}
function getAccessToken(): string | null {
  if (memAccess) return memAccess;
  try { return localStorage.getItem(AT_KEY); } catch { return null; }
}
function maybeStoreTokens(data: unknown): void {
  if (data && typeof data === 'object') {
    const d = data as { accessToken?: unknown; refreshToken?: unknown };
    if (typeof d.accessToken === 'string' && typeof d.refreshToken === 'string') storeTokens(d.accessToken, d.refreshToken);
  }
}

async function doRefresh(): Promise<boolean> {
  try {
    const rt = getRefreshToken();
    const r = await fetch('/api/v1/auth/refresh', {
      method: 'POST', credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json' },
      body: JSON.stringify(rt ? { refreshToken: rt } : {}),
    });
    if (!r.ok) return false;
    maybeStoreTokens(await r.json().catch(() => null));
    return true;
  } catch { return false; }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; retry?: boolean } = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
  const at = getAccessToken();
  if (at) headers['Authorization'] = `Bearer ${at}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const resp = await fetch(`/api/v1${path}`, {
    method, credentials: 'include', headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (resp.status === 401 && opts.retry !== false && !path.startsWith('/auth/')) {
    // silent refresh → retry once. Share one in-flight refresh across concurrent
    // 401s, and only clear the singleton if it is still OUR promise (so a newer
    // refresh started meanwhile is not clobbered → avoids refresh-token reuse).
    const p = (refreshing = refreshing ?? doRefresh());
    const ok = await p;
    if (refreshing === p) refreshing = null;
    if (ok) return api<T>(path, { ...opts, retry: false });
    sessionExpiredHandler?.(); // refresh failed → session is gone
  }
  if (resp.status === 204) return undefined as T;
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const e = (data as { error?: { code?: string; message?: string; fields?: Record<string, string> } }).error;
    throw new ApiError(resp.status, e?.code ?? 'UNKNOWN', e?.message ?? `Request failed (${resp.status})`, e?.fields);
  }
  maybeStoreTokens(data);
  return data as T;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
