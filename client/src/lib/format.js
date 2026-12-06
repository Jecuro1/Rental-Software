const money = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
export const fmtMoney = (n) => money.format(Number(n) || 0);

const toDate = (s) => (s instanceof Date ? s : new Date(String(s).replace(' ', 'T')));

export const fmtDate = (s) => (s ? toDate(s).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
export const fmtDateTime = (s) =>
  s ? toDate(s).toLocaleString('de-AT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
export const fmtTime = (s) => (s ? toDate(s).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '–');
export const fmtWeekday = (s) => (s ? toDate(s).toLocaleDateString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit' }) : '–');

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

export const customerName = (c) => (c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : '');

export const articleLabel = (a) =>
  [a.brand, a.model, a.length_cm ? `${a.length_cm} cm` : null, a.size].filter(Boolean).join(' · ');

export const STATUS = {
  available: ['Verfügbar', 'green'],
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
  confirmed: ['Bestätigt', 'blue'],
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
