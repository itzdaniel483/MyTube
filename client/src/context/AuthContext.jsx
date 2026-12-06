import React, { createContext, useState, useContext, useEffect } from 'react';

const AuthContext = createContext();

// eslint-disable-next-line react-refresh/only-export-components -- the hook lives next to its provider
export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Public read-only demo (server DEMO_READONLY=1): hide every upload/edit/admin control (codex review 6243).
  const [readOnly, setReadOnly] = useState(false);

  const [config, setConfig] = useState(null);

  const checkAuth = async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      setUser(res.ok ? await res.json() : null);
    } catch (err) {
      console.error('Auth check failed', err);
      setUser(null);
    }
  };
  const loadConfig = async () => {
    try { const c = await (await fetch('/api/auth/config')).json(); setConfig(c); setReadOnly(!!c.readOnly); return c; } catch { return null; }
  };
  const refresh = async () => { await Promise.all([checkAuth(), loadConfig()]); };

  useEffect(() => {
    // one-off load of who is signed in and which sign-in methods exist
    refresh().finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logout = async () => {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch (err) { console.error('Logout failed', err); }
    setUser(null);
    await loadConfig();
  };

  return (
    <AuthContext.Provider value={{ user, loading, config, refresh, logout, readOnly }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
