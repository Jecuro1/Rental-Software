const TOKEN_KEY = 'alpinrent.token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request(method, url, body) {
  // Server-PC aus oder Netz weg: der Browser meldet nur englisch „Failed to fetch“ – hier eine deutsche Meldung.
  // Beim Speichern (POST/PUT/DELETE) kann die Anfrage den Server schon erreicht haben: kein blindes „nochmal“, erst prüfen.
  let res;
  let text;
  try {
    res = await fetch('/api' + url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    text = await res.text();
  } catch {
    // Anmelden speichert nichts – dort genügt der Hinweis auf den Server-PC
    throw new ApiError(
      method === 'GET' || url.startsWith('/auth/')
        ? 'Keine Verbindung zum Server – läuft der Server-PC?'
        : 'Keine Verbindung zum Server – bitte nach Wiederverbindung prüfen, ob gespeichert wurde',
      0
    );
  }
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (res.status === 401 && !url.startsWith('/auth/')) {
    setToken(null);
    window.dispatchEvent(new Event('alpinrent:logout'));
  }
  if (!res.ok) throw new ApiError(data?.error || `Fehler ${res.status}`, res.status, data);
  return data;
}

export const api = {
  get: (url, params) => {
    const qs = params
      ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()
      : '';
    return request('GET', url + qs);
  },
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
  /** Datei-Download mit Token (CSV, Backups) */
  download: (url) => {
    const sep = url.includes('?') ? '&' : '?';
    window.open(`/api${url}${sep}token=${encodeURIComponent(getToken())}`, '_blank');
  }
};
