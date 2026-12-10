const money = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
/**
 * Geldbetrag „€ 50,00“; negativ überall gleich als „− € 50,00“ (echtes Minus, geschütztes Leerzeichen – bricht nicht um).
 * Vorher auf Cent runden: Rechenreste wie -0,001 erscheinen als „€ 0,00“ statt „− € 0,00“.
 */
export const fmtMoney = (n) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v < 0 ? `\u2212\u00a0${money.format(-v)}` : money.format(v || 0);
};

/**
 * Betrag ohne Währungszeichen für große Anzeigen („1.428,00“ – „Zu zahlen“, „Betrag offen“): Gruppierung und Zeichen genau
 * wie fmtMoney (Zahlteil desselben Währungsformats; de-AT ohne Währung setzte ein Leerzeichen als Tausendertrenner).
 * Immer ohne Vorzeichen (die Anzeigen nennen „Erstatten“/„Guthaben“). Eingabefelder nutzen weiter fmtNum („1428,00“).
 */
export const fmtAmount = (n) =>
  money
    .formatToParts(Math.abs(Math.round((Number(n) || 0) * 100) / 100))
    .filter((p) => p.type !== 'currency' && p.type !== 'literal' && p.type !== 'minusSign')
    .map((p) => p.value)
    .join('');

const toDate = (s) => (s instanceof Date ? s : new Date(String(s).replace(' ', 'T')));

export const fmtDate = (s) => (s ? toDate(s).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
export const fmtDateTime = (s) =>
  s ? toDate(s).toLocaleString('de-AT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
export const fmtTime = (s) => (s ? toDate(s).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '–');
/** „So 06.12.“ – Wochentag ohne Punkt und Komma, wie im Raster und in der Heute-Liste */
export const fmtWeekday = (s) => {
  if (!s) return '–';
  const d = toDate(s);
  return `${d.toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '')} ${d.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' })}`;
};

const pad = (n) => String(n).padStart(2, '0');
/** Wert für <input type="datetime-local"> */
export function toInput(d) {
  const x = toDate(d || new Date());
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}
export const toDateInput = (d) => toInput(d).slice(0, 10);

/** Liefert ein NEUES Datum (das übergebene bleibt unverändert) */
export function addDays(d, n, hour) {
  const x = new Date(toDate(d || new Date()).getTime());
  x.setDate(x.getDate() + n);
  if (hour != null) x.setHours(hour, 0, 0, 0);
  return x;
}

export function daysBetween(a, b) {
  const s = toDate(a);
  const e = toDate(b);
  const sd = Date.UTC(s.getFullYear(), s.getMonth(), s.getDate());
  const ed = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate());
  return Math.max(1, Math.round((ed - sd) / 86400000) + 1);
}

/*
 * Zahlen mit Komma: Geld-, Maß- und Prozentfelder sind Textfelder (inputMode="decimal"), weil <input type="number"> das
 * Komma je nach Browsersprache still verschluckt („45,50“ → 4550, „7,5“ % → 75 %). Gelesen wird über parseNum bzw. parsePct.
 */
/** auf Cent runden – genau wie der Server (server/src/pricing.js), damit Theke und Vertrag denselben Betrag zeigen */
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** Geldbetrag für Eingabefelder: 361 → „361,00“ */
export const fmtNum = (n) => (Number(n) || 0).toFixed(2).replace('.', ',');
/**
 * Eingabe mit Komma oder Punkt → Zahl („361,00“, „1.234,50“, „361.5“, „-12,50“); unlesbar → 0.
 * Punkt ohne Komma in Dreiergruppen ist der österreichische Tausenderpunkt: „1.000“ → 1000, „12.500“ → 12500
 * (nicht € 1,00). „361.5“, „12.50“ und „0.500“ bleiben Dezimalzahlen. Zahlen (z. B. vom Server) bleiben, wie sie sind.
 */
export function parseNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').trim().replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
/**
 * Text eines Betragsfelds beim Verlassen: sauber formatiert („45“ → „45,00“) oder null (nichts ändern: leer, schon sauber).
 * read: strenger Leser (z. B. readPrice) – liefert er undefined, bleibt das Getippte stehen („abc“ wird nie still „0,00“).
 * Ohne read wie bisher mit parseNum (unlesbar → „0,00“).
 */
export function moneyBlurText(text, read) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const n = read ? read(t) : parseNum(t);
  if (n === undefined || n === null) return null;
  const f = fmtNum(n);
  return f !== t ? f : null;
}
/** Maß aus einem Textfeld („72,5“) → Zahl; leer → '' (Server speichert dann nichts), unlesbar → '' */
export const numOrEmpty = (v) => (String(v ?? '').trim() === '' ? '' : parseNum(v) || '');
/** gespeicherte Zahl im Textfeld deutsch zeigen (72.5 → „72,5“); Getipptes bleibt, wie es ist */
export const numText = (v) => (typeof v === 'number' ? String(v).replace('.', ',') : v ?? '');
/**
 * Prozentfeld (Rabatt, Stammrabatt, USt., Bruchschutz) → Zahl: „7,5“ und „7.5“ → 7,5; leer → 0.
 * Unlesbares („abc“, „7,5,1“) → NaN statt still 0 – die Prüfung 0–100 sperrt dann Speichern bzw. Abschließen.
 */
export function parsePct(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().replace(/\s|%/g, '');
  if (s === '') return 0;
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}
/** Prozent außerhalb 0–100 oder unlesbar */
export const badPct = (v) => {
  const n = parsePct(v);
  return !Number.isFinite(n) || n < 0 || n > 100;
};
/** einheitlicher Hinweis bei unlesbarem oder unmöglichem Datum (z. B. 31.02.) */
export const DATE_HINT = 'Datum prüfen (TT.MM.JJJJ)';
/** Prozentwert deutsch für Texte („Rabatt 7,5 %“: 7.5 → „7,5“); liest wie parsePct auch Getipptes mit Komma („12,5“), Unlesbares → „0“ */
export const fmtPct = (v) => {
  const n = parsePct(v);
  return String(Number.isFinite(n) ? n : 0).replace('.', ',');
};

export const customerName = (c) => (c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : '');

/** Zustand nur als Ausnahme zeigen (bernstein) – „neu“, „sehr gut“, „gut“ sind der Normalfall (Artikelliste, Artikel-Auswahl) */
export const condWarn = (a) => !!a.condition && !['neu', 'sehr gut', 'gut'].includes(String(a.condition).toLowerCase());
/** Artikelname überall gleich: Marke und Modell mit Leerzeichen („Head Supershape e-Rally“) – Raster, Dialoge, Scan-Meldungen */
export const articleName = (a) => [a?.brand, a?.model].filter(Boolean).join(' ');
/** Name mit Maßen abgesetzt: „Head Supershape e-Rally · 157 cm“ (Artikelauswahl, Drucke, Scan-Hinweise) */
export const articleLabel = (a) =>
  [articleName(a), a?.length_cm ? `${a.length_cm} cm` : null, a?.size].filter(Boolean).join(' · ');

/**
 * Ein Etikett für die Verleihe eines Kunden (Kundenauswahl im Band, Kundensuche, Strg+K): gibt es überfällige,
 * rot „n überfällig“, sonst neutral „n offen“; ohne offene Verleihe null.
 */
export function openRentalsTag(open, overdue) {
  const over = Number(overdue) || 0;
  const n = Number(open) || 0;
  if (over > 0) return { text: `${over} überfällig`, over: true, title: `${n > over ? `${n} offene Verleihe, davon ` : ''}${over} überfällig` };
  if (n > 0) return { text: `${n} offen`, over: false, title: n === 1 ? '1 offener Verleih' : `${n} offene Verleihe` };
  return null;
}

/**
 * Zustand → [Text, Farbe]. Normalzustand (Artikel verfügbar, Reservierung bestätigt) grau – Farbe nur für Abweichungen:
 * verliehen Akzent, Service/Teilrückgabe bernstein, Defekt/Nicht erschienen rot (sonst wäre jede Listenzeile bunt)
 */
export const STATUS = {
  available: ['Verfügbar', 'gray'],
  rented: ['Verliehen', 'blue'],
  reserved: ['Reserviert', 'violet'],
  service: ['Service', 'amber'],
  defect: ['Defekt', 'red'],
  retired: ['Ausgeschieden', 'gray'],
  sold: ['Verkauft', 'gray'],
  active: ['Offen', 'blue'],
  partial: ['Teilrückgabe', 'amber'],
  closed: ['Abgeschlossen', 'green'],
  cancelled: ['Storniert', 'gray'],
  open: ['Offen', 'amber'],
  confirmed: ['Bestätigt', 'gray'],
  picked_up: ['Abgeholt', 'green'],
  no_show: ['Nicht erschienen', 'red'],
  received: ['Angenommen', 'gray'],
  in_progress: ['In Arbeit', 'blue'],
  ready: ['Fertig', 'green']
};

export const SKIER_TYPES = [
  ['-1', 'Typ I- (sehr vorsichtig)'],
  ['1', 'Typ I (vorsichtig)'],
  ['2', 'Typ II (durchschnittlich)'],
  ['3', 'Typ III (sportlich)']
];

export const PAY_METHODS = [
  ['bar', 'Bar'],
  ['karte', 'Karte'],
  ['rechnung', 'Rechnung'],
  ['gutschein', 'Gutschein'],
  ['online', 'Online']
];

/** Art der Kaution (Verleih anlegen, Rückgabe, Vertrag) */
export const DEPOSIT_TYPES = [
  ['bar', 'Bar'],
  ['ausweis', 'Ausweis'],
  ['kreditkarte', 'Kreditkarte']
];

export const ROLE_LABEL = { admin: 'Administrator', manager: 'Leitung', staff: 'Mitarbeiter' };

/** Z-Wert deutsch formatiert (9,5) */
export const fmtDin = (d) => (d == null || d === '' ? '–' : String(d).replace('.', ','));
