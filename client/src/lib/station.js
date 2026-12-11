/**
 * Arbeitsplatz, Ansicht und ladenweite Schalter (MENUE-SPEC §7.3, §7.4, §8.1–§8.3) – rein, ohne React (node --test).
 *
 * - Arbeitsplatz-Profil (je PC, localStorage 'alpinrent.station.profil'): Rolle, Startansicht, Kassieren, Bondrucker, Töne,
 *   Zeitgeber. Der Name des Platzes bleibt unter 'alpinrent.station' (wie bisher).
 * - Ansicht je Rolle (localStorage 'alpinrent.view.<rolle>'): Werkzeugleiste, Schnellknöpfe und Rasterspalten aus den festen Listen.
 * - Darstellung je Benutzer (localStorage 'alpinrent.look.<userId>'): Hell/Dunkel und einer von 5 Akzenten.
 * - Zuletzt bediente Kunden (localStorage 'alpinrent.recent', je PC, höchstens 8).
 * - Ladenweite Schalter (Server-Einstellungen, PUT /settings): Theke & Warnungen, Zahlungsarten, Texte auf Ausdrucken.
 *   Fehlt ein Schlüssel, gilt die Vorgabe des Ladens (Werte der Vorlage).
 */

const store = () => (typeof localStorage === 'undefined' ? null : localStorage);
const readJson = (key, fb) => {
  try {
    const v = store()?.getItem(key);
    return v ? { ...fb, ...JSON.parse(v) } : { ...fb };
  } catch {
    return { ...fb };
  }
};
const writeJson = (key, v) => {
  try {
    store()?.setItem(key, JSON.stringify(v));
  } catch {
    /* voll oder gesperrt – dann gilt die Vorgabe */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('alpinrent:local', { detail: key }));
};

/* ---------------- Arbeitsplatz-Profil (§8.2) ---------------- */

export const ROLES = [['kasse', 'Kasse / Verleih'], ['einstellplatz', 'Einstellplatz / Werkstatt']];
export const START_VIEWS = [['/', 'Verleihmaske'], ['/rueckgabe', 'Rückgabe'], ['/reservierungen', 'Reservierungen'], ['/inventar', 'Artikel']];
/** Töne: Fehler/Warnung an, sonst aus (Vorlage) */
export const SOUNDS = [
  ['error', 'Fehler und Warnungen', 'Artikel nicht frei, Kunde nicht gefunden …'],
  ['scan', 'Scan in Ordnung', 'kurzer heller Ton nach jedem gebuchten Scan'],
  ['done', 'Kunde fertig', 'alles zurück, nichts offen'],
  ['open', 'Offener Betrag', 'alles zurück, aber Geld offen']
];
export const PROFILE_DEFAULT = {
  role: 'kasse',
  start: '/',
  pay: true,
  bon: false,
  sounds: { error: true, scan: false, done: false, open: false },
  volume: 60,
  scanAfter: 10,
  closeAfter: 60,
  logoutAfter: 0
};
export const PROFILE_KEY = 'alpinrent.station.profil';
export function getProfile() {
  const p = readJson(PROFILE_KEY, PROFILE_DEFAULT);
  return { ...p, sounds: { ...PROFILE_DEFAULT.sounds, ...(p.sounds || {}) } };
}
export const setProfile = (p) => writeJson(PROFILE_KEY, { ...getProfile(), ...p });

/** Zeitgeber lesen: ganze Sekunden ≥ 0, sonst 0 (= aus) */
export const secs = (v) => {
  const n = Math.round(Number(String(v ?? '').replace(',', '.')));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 3600) : 0;
};

/* ---------------- Töne ---------------- */

/** bekannte Arten (Schalter unter System › Dieser Arbeitsplatz › Töne) */
export const SOUND_KINDS = ['error', 'scan', 'done', 'open'];
/** Art eines Tons aus der Frequenz der vorhandenen beep()-Aufrufe: tief = Fehler, sonst Scan in Ordnung */
export const soundKind = (freq) => (freq < 400 ? 'error' : 'scan');
/**
 * Art für beep(freq, ms, kind): eine ausdrücklich genannte Art geht vor (Warnungen mit höherem Ton wie 440/660 Hz sind
 * 'error' – sonst wären sie in der Vorgabe stumm, weil „Scan in Ordnung“ aus ist); ohne Angabe die Frequenzregel
 */
export const beepKind = (freq, kind) => (kind && SOUND_KINDS.includes(kind) ? kind : soundKind(freq));
/** Klingen für eine Art (Frequenzfolge, Dauer je Ton) */
export const SOUND_TONES = { error: [[220, 200]], scan: [[880, 70]], done: [[660, 90], [990, 140]], open: [[520, 120], [390, 200]] };

/* ---------------- Ansicht je Rolle (§7.2–§7.4) ---------------- */

/** Werkzeugleiste je Rolle (Kennungen aus WERKZEUGE in lib/menu.js; Trenner entstehen zwischen den Gruppen `grp`) */
export const TOOLS_DEFAULT = {
  kasse: ['wz.drucken', 'wz.zeitraum', 'wz.rueckgabezeit', 'wz.kundeSuchen', 'wz.neuerKunde', 'wz.kundeSpeichern', 'wz.akte', 'wz.zurueck', 'wz.vor', 'wz.abschliessen', 'wz.ohneBarcode', 'wz.tauschen', 'wz.schaden', 'wz.storno', 'wz.parken', 'wz.verwerfen', 'wz.etikett', 'wz.hilfe'],
  einstellplatz: ['wz.drucken', 'wz.zeitraum', 'wz.kundeSuchen', 'wz.neuerKunde', 'wz.kundeSpeichern', 'wz.zurueck', 'wz.vor', 'wz.abschliessen', 'wz.ohneBarcode', 'wz.person', 'wz.tauschen', 'wz.schaden', 'wz.zwert', 'wz.etikett', 'wz.hilfe']
};
/** Schnellknöpfe je Rolle (Kennungen aus KACHELN), höchstens 12 im Raster 3 × 4 */
export const TILES_DEFAULT = {
  kasse: ['k.reservierungen', 'k.rueckgaben', 'k.alleZurueck', 'k.service', 'k.stoecke', 'k.person', 'k.tauschen', 'k.verlaengern', 'k.schaden', 'k.rabatt', 'k.preis', 'k.analyse'],
  einstellplatz: ['k.reservierungen', 'k.rueckgaben', 'k.service', 'k.stoecke', 'k.ohneBarcode', 'k.person', 'k.tauschen', 'k.schaden', 'k.bindung', 'k.zwert', 'k.verlaengern', 'k.analyse']
};
export const MAX_TILES = 12;
/** Spalten des Positionsrasters je Rolle (Kennungen aus SPALTEN in lib/menu.js) – passt bei 1366 px ohne waagrechtes Rollen */
const COLS_STD = ['per', 'nr', 'art', 'z', 'zeit', 'tage', 'pl', 'rp', 'betrag', 'schutz', 'offen', 'anm'];
export const COLS_DEFAULT = { kasse: COLS_STD, einstellplatz: COLS_STD };
/** Pflichtspalten (immer gezeigt, in der Häkchenliste gesperrt) */
export const COLS_NEED = ['art', 'betrag'];
/** Spaltenauswahl bereinigen: unbekannte und doppelte Kennungen fallen weg, fehlende Pflichtspalten kommen an ihren Platz der Vorgabe */
export function cleanCols(list, known) {
  const out = [...new Set(list)].filter((id) => !known || known.includes(id));
  for (const id of COLS_NEED) {
    if (out.includes(id) || (known && !known.includes(id))) continue;
    const before = COLS_STD.slice(0, COLS_STD.indexOf(id)).filter((x) => out.includes(x)).at(-1);
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  }
  return out;
}
export const viewKey = (role) => `alpinrent.view.${role === 'einstellplatz' ? 'einstellplatz' : 'kasse'}`;
/** Ansicht einer Rolle; unbekannte Kennungen (alte Stände) fallen weg */
export function getView(role, known = {}) {
  const r = role === 'einstellplatz' ? 'einstellplatz' : 'kasse';
  const v = readJson(viewKey(r), { tools: null, tiles: null, cols: null });
  const okTool = (id) => !known.tools || known.tools.includes(id);
  const okTile = (id) => !known.tiles || known.tiles.includes(id);
  const tools = Array.isArray(v.tools) ? v.tools.filter(okTool) : TOOLS_DEFAULT[r];
  const tiles = Array.isArray(v.tiles) ? v.tiles.filter(okTile).slice(0, MAX_TILES) : TILES_DEFAULT[r];
  const cols = cleanCols(Array.isArray(v.cols) ? v.cols : COLS_DEFAULT[r], known.cols);
  return { tools, tiles, cols, custom: Array.isArray(v.tools) || Array.isArray(v.tiles) || Array.isArray(v.cols) };
}
export const setView = (role, v) => writeJson(viewKey(role), v);
export const resetView = (role, part) => {
  const cur = readJson(viewKey(role), {});
  delete cur[part];
  writeJson(viewKey(role), cur);
};
/** Liste mit Trennern zwischen den Gruppen (items: [{ grp }]) → [item | '|'] */
export function withSeps(items) {
  const out = [];
  for (const it of items) {
    if (out.length && out.at(-1).grp !== it.grp) out.push('|');
    out.push(it);
  }
  return out;
}

/* ---------------- Darstellung je Benutzer (§8.1, DESIGN-B §1.4) ---------------- */

export const ACCENTS = [
  ['', 'Gletscherblau', '#0a6cf0'],
  ['petrol', 'Petrol', '#0b7f8c'],
  ['indigo', 'Indigo', '#4f46e5'],
  ['violett', 'Violett', '#7c3aed'],
  ['graphit', 'Graphit', '#3d4b5f']
];
export const lookKey = (userId) => `alpinrent.look.${userId ?? 'x'}`;
export const getLook = (userId) => readJson(lookKey(userId), { theme: '', accent: '' });
export const setLook = (userId, v) => writeJson(lookKey(userId), { ...getLook(userId), ...v });

/* ---------------- Zuletzt bediente Kunden (§10 B11) ---------------- */

export const RECENT_KEY = 'alpinrent.recent';
export const RECENT_MAX = 8;
export function getRecent() {
  try {
    const v = JSON.parse(store()?.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && x.id != null).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
/** Kunde vorne eintragen (ohne Doppelte); Ergebnis = neue Liste */
export function pushRecent(list, c, at = Date.now()) {
  const e = { id: c.id, name: c.name, no: c.no || '', at };
  return [e, ...list.filter((x) => x.id !== c.id)].slice(0, RECENT_MAX);
}
export const saveRecent = (list) => {
  try {
    store()?.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* egal */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('alpinrent:local', { detail: RECENT_KEY }));
};
/** „vor 5 Min.“, „vor 2 Std.“, „gestern“ */
export function agoText(at, now = Date.now()) {
  const m = Math.max(0, Math.round((now - at) / 60000));
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.round(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  return h < 48 ? 'gestern' : `vor ${Math.round(h / 24)} Tagen`;
}

/* ---------------- Ladenweite Schalter (Server-Einstellungen) ---------------- */

/** Theke & Warnungen (§8.3) – Vorgaben = Werte der Vorlage */
export const DESK_DEFAULTS = {
  desk_name_case: true,
  desk_caps_warn: true,
  desk_required: ['last_name', 'first_name', 'birth_date'],
  desk_required_enforce: true,
  desk_warn_double: true,
  desk_warn_no_deposit: false,
  desk_insurance_default: true,
  desk_birthday_hint: false
};
export const REQUIRED_FIELDS = [
  ['last_name', 'Nachname'],
  ['first_name', 'Vorname'],
  ['birth_date', 'Geburtsdatum'],
  ['phone', 'Mobil'],
  ['email', 'E-Mail'],
  ['street', 'Adresse']
];
/** Wert eines ladenweiten Schalters (gespeichert oder Vorgabe) */
export const opt = (settings, key) => {
  const v = settings?.[key];
  if (v === undefined || v === null || v === '') return DESK_DEFAULTS[key] ?? PRINT_DEFAULTS[key];
  return v;
};

/** Pflichtfelder, die beim Kunden fehlen (Laufkunde nie) → [[Schlüssel, Name]] */
export function missingRequired(settings, form) {
  const want = opt(settings, 'desk_required') || [];
  return REQUIRED_FIELDS.filter(([k]) => want.includes(k) && !String(form?.[k] ?? '').trim());
}

/** Namen groß schreiben – nur, wenn alles klein oder alles groß getippt ist („müller“, „MÜLLER“ → „Müller“, „van der Berg“ bleibt) */
export function nameCase(v) {
  const s = String(v ?? '');
  if (!/\p{L}/u.test(s)) return s;
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
}

/** hat die Person heute Geburtstag? (birth_date TT.MM.JJJJ oder JJJJ-MM-TT) */
export function birthdayToday(birth, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(birth || '')) || null;
  if (!m) return false;
  return Number(m[2]) === now.getMonth() + 1 && Number(m[3]) === now.getDate();
}

/* ---------------- Zahlungsarten (§8.1 B7) ---------------- */

export const PAY_ALL = [['bar', 'Bar'], ['karte', 'Karte'], ['rechnung', 'Rechnung'], ['gutschein', 'Gutschein'], ['online', 'Online']];
/** Vorgabe laut Vorlage: Kreditverkauf (Rechnung) aus */
export const PAY_DEFAULT = ['bar', 'karte', 'gutschein', 'online'];
/** aktive Zahlungsarten in gespeicherter Reihenfolge; Bar ist immer dabei */
export function activePay(settings) {
  const v = settings?.pay_methods;
  const list = Array.isArray(v) ? v.filter((k) => PAY_ALL.some(([x]) => x === k)) : PAY_DEFAULT;
  return list.includes('bar') ? list : ['bar', ...list];
}
export const payOff = (settings, method) => method !== 'later' && !activePay(settings).includes(method);

/* ---------------- Texte auf Ausdrucken (§8.1 B8) ---------------- */

export const PRINT_DEFAULTS = { print_footer: '', print_binding_text: '', print_open_only: true, print_prices: true };
