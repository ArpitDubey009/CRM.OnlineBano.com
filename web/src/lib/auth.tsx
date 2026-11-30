import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@obcrm/shared';
import { api, setSessionExpiredHandler, clearTokens, getRefreshToken } from './api';

interface AuthState {
  user: MeResponse | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
  setTheme: (t: 'light' | 'dark') => void;
}

const AuthCtx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(AuthCtx);

export function applyTheme(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('obcrm-theme', theme);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  // When any request finds the session expired (401 + failed refresh), drop the
  // stale user and clear cached data so the route guard sends us back to login.
  useEffect(() => {
    setSessionExpiredHandler(() => { clearTokens(); setUser(null); qc.clear(); });
  }, [qc]);

  const reload = useCallback(async () => {
    try {
      const { user } = await api<{ user: MeResponse }>('/auth/me', { retry: false });
      setUser(user);
      applyTheme(user.theme);
    } catch {
      // try one silent refresh (returning session)
      try {
        const { user } = await api<{ user: MeResponse }>('/auth/refresh', { method: 'POST', body: { refreshToken: getRefreshToken() ?? undefined }, retry: false });
        setUser(user);
        applyTheme(user.theme);
      } catch { setUser(null); }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem('obcrm-theme');
    applyTheme(saved === 'light' ? 'light' : 'dark');
    void reload();
  }, [reload]);

  // heartbeat every 30s while logged in (presence: offline after 90s)
  useEffect(() => {
    if (!user) return;
    const beat = () => { void api('/presence/heartbeat', { method: 'POST', body: {} }).catch(() => undefined); };
    beat();
    const t = setInterval(beat, 30_000);
    return () => clearInterval(t);
  }, [user?.id]);

  const login = useCallback(async (username: string, password: string) => {
    const { user } = await api<{ user: MeResponse }>('/auth/login', { method: 'POST', body: { username, password }, retry: false });
    setUser(user);
    applyTheme(user.theme);
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: { refreshToken: getRefreshToken() ?? undefined } }).catch(() => undefined);
    clearTokens();
    setUser(null);
  }, []);

  const setTheme = useCallback((t: 'light' | 'dark') => {
    applyTheme(t);
    setUser((u) => (u ? { ...u, theme: t } : u));
    void api('/auth/theme', { method: 'POST', body: { theme: t } }).catch(() => undefined);
  }, []);

  return <AuthCtx.Provider value={{ user, loading, login, logout, reload, setTheme }}>{children}</AuthCtx.Provider>;
}
