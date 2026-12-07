import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import { setDraftOwner } from './drafts.js';

const AuthCtx = createContext(null);
export const LOGIN_SEEN = 'alpinrent.loginSeen';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState({});
  // Entwürfe „In Arbeit“ gehören dem angemeldeten Benutzer – vor dem Neuzeichnen umschalten
  const applyUser = (u) => {
    setDraftOwner(u?.id ?? null);
    // an diesem Gerät wurde schon angemeldet → die Anmeldung zeigt die Erstanmeldung nicht mehr (siehe Login.jsx)
    if (u) localStorage.setItem(LOGIN_SEEN, '1');
    setUser(u);
  };

  const loadSettings = () => api.get('/settings').then(setSettings).catch(() => {});

  useEffect(() => {
    const onLogout = () => applyUser(null);
    window.addEventListener('alpinrent:logout', onLogout);
    if (getToken()) {
      api
        .get('/auth/me')
        .then((u) => {
          applyUser(u);
          loadSettings();
        })
        .catch(() => setToken(null))
        .finally(() => setReady(true));
    } else setReady(true);
    return () => window.removeEventListener('alpinrent:logout', onLogout);
  }, []);

  const login = ({ token, user }) => {
    setToken(token);
    applyUser(user);
    loadSettings();
  };
  const logout = () => {
    setToken(null);
    applyUser(null);
  };
  const can = (role) => ({ staff: 1, manager: 2, admin: 3 })[user?.role] >= ({ staff: 1, manager: 2, admin: 3 })[role];

  return <AuthCtx.Provider value={{ user, ready, login, logout, can, settings, reloadSettings: loadSettings }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
