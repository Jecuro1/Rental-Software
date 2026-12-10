/**
 * Kunde im Formularband des Hauptbildschirms als reine Funktionen – SPEC §1.2 (bearbeiten, speichern, Konflikte,
 * Live-Abgleich, Neukunde, Dubletten). Kein React, kein DOM – prüfbar mit `node --test` (client/test/customer.test.js).
 * Benutzt von desk/useDeskCustomer.js.
 */
import { numOrEmpty, customerName, DATE_HINT } from '../lib/format.js';
import { nameKey, isSelfName } from '../lib/rental/model.js';

/** Felder des Kundenstamms, die im Band stehen (Reihenfolge = Feldliste in Rückfragen) */
export const BAND_FIELDS = ['last_name', 'first_name', 'street', 'zip', 'city', 'country', 'phone', 'email', 'hotel', 'notes', 'birth_date', 'id_document'];
/** Körpermaße des Kunden – im Band bei der Kundenperson, gespeichert im Kundenstamm */
export const MEASURE_FIELDS = ['height_cm', 'weight_kg', 'shoe_size', 'sole_length_mm', 'skier_type'];
/** Beschriftung je Feld (aria-Namen des Bands, §1.1/§2.3) */
export const FIELD_LABEL = {
  last_name: 'Nachname',
  first_name: 'Vorname',
  street: 'Adresse',
  zip: 'PLZ',
  city: 'Ort',
  country: 'Staat',
  phone: 'Mobil',
  email: 'E-Mail',
  hotel: 'Hotel',
  notes: 'Hinweis',
  birth_date: 'Geb.Dat.',
  id_document: 'Ausweis-Nr.',
  height_cm: 'Größe (cm)',
  weight_kg: 'Gewicht (kg)',
  shoe_size: 'Schuh (EU)',
  sole_length_mm: 'Sohle (mm)',
  skier_type: 'Können'
};

/** Vergleichswert eines Feldes: leer = '' (null/undefined/Leerraum gleich) */
export const norm = (v) => String(v ?? '').trim();
/** Maß als Vergleichs-/Sendewert (Gewicht und Schuh mit Komma) */
const measureVal = (k, v) => (k === 'weight_kg' || k === 'shoe_size' ? numOrEmpty(v) : norm(v));

/** Bandstand aus einem Kunden (nur BAND_FIELDS, leere Werte als '') */
export const formFrom = (c) => Object.fromEntries(BAND_FIELDS.map((k) => [k, c?.[k] ?? '']));
/** Serverstand für Vergleiche (BAND_FIELDS + MEASURE_FIELDS) */
export const baseFrom = (c) => Object.fromEntries([...BAND_FIELDS, ...MEASURE_FIELDS].map((k) => [k, c?.[k] ?? '']));

/**
 * Geänderte Felder (§1.2): Bandfelder mit anderem Wert als base, dazu Maße der Kundenperson (person: Entwurfsperson mit
 * is_customer), die nicht leer sind und vom Stamm abweichen – Leeren löscht nichts (wie der Server-COALESCE).
 */
export function changedFields(form, base, person) {
  const out = BAND_FIELDS.filter((k) => norm(form?.[k]) !== norm(base?.[k]));
  if (person) {
    for (const k of MEASURE_FIELDS) {
      const v = measureVal(k, person[k]);
      if (v !== '' && String(v) !== String(measureVal(k, base?.[k]))) out.push(k);
    }
  }
  return out;
}

/** Neukunde-Modus: kein Kunde geladen, aber mindestens ein Bandfeld befüllt */
export const isNewOf = (form, loaded) => !loaded && BAND_FIELDS.some((k) => k !== 'country' && norm(form?.[k]) !== '');

/**
 * Neukunde „erfasst“ (§1.3): nicht schon beim Suchbegriff im Nachnamen, sondern erst, wenn ein weiteres Bandfeld befüllt ist
 * oder der Neukunde gewählt wurde (chosen: „… als neuen Kunden erfassen“, Enter ohne Treffer, Werkzeug „Neuer Kunde“,
 * Nachname-Suche ohne Wahl in ein anderes Bandfeld verlassen). Nur dann zählt er für „Vorgang offen“ (Rückfragen, Parken)
 * und zeigt „neu“. Anlegen (Strg+S, F9) geht schon ab dem Nachnamen (isNewOf).
 */
export const newModeOf = (form, loaded, chosen) =>
  isNewOf(form, loaded) && (!!chosen || BAND_FIELDS.some((k) => k !== 'country' && k !== 'last_name' && norm(form?.[k]) !== ''));

/** Wert, der für Feld k gesendet wird (Bandfeld aus form, Maß aus der Kundenperson) */
const sendVal = (k, form, person) => (MEASURE_FIELDS.includes(k) ? measureVal(k, person?.[k]) : norm(form?.[k]));

/** Body für PUT /customers/:id – nur die geänderten Felder (Gewicht/Schuh mit Komma als Zahl, wie customerBody) */
export function putBody(changed, form, person) {
  return Object.fromEntries(changed.map((k) => [k, sendVal(k, form, person)]));
}

/**
 * Konflikte vor dem Speichern (§1.2 Schritt 3): je geändertem Feld, das am Server inzwischen anders ist als beim Laden
 * (fresh ≠ base) UND anders als hier eingetragen (fresh ≠ neu). Ergebnis [{ field, label, there, here }].
 */
export function conflicts(changed, base, fresh, form, person) {
  return changed
    .filter((k) => norm(fresh?.[k]) !== norm(base?.[k]) && String(measureVal(k, fresh?.[k])) !== String(sendVal(k, form, person)))
    .map((k) => ({ field: k, label: FIELD_LABEL[k] || k, there: norm(fresh?.[k]), here: String(sendVal(k, form, person)) }));
}

/** Zeile der Rückfrage „An anderem Platz geändert“: „Hotel: dort jetzt „X“, hier „Y“.“ */
export const conflictLine = (c) => `${c.label}: dort jetzt „${c.there}“, hier „${c.here}“.`;

/**
 * Nach dem PUT (§1.2 Schritt 4): Antwort = neue base; im Band bleibt, was während des PUT weiter getippt wurde
 * (Feld weicht vom gesendeten Wert ab), alles andere übernimmt den Serverwert.
 */
export function afterSave(form, sent, saved) {
  const next = { ...form };
  for (const k of BAND_FIELDS) {
    if (k in sent && norm(form[k]) !== norm(sent[k])) continue; // inzwischen weiter getippt
    next[k] = saved?.[k] ?? '';
  }
  return { form: next, base: baseFrom(saved) };
}

/**
 * Live-Abgleich (§1.2 „Live“): fresh = Kunde frisch vom Server. Nicht geänderte Felder übernehmen den Serverwert in base
 * und form; geänderte bleiben (form und base!) – weicht der Server dort von base ab, wird remote[k] gesetzt (gelbe
 * Markierung „An anderem Platz geändert: X“). Maße (MEASURE_FIELDS) gleicht syncCustomer an der Kundenperson ab; base
 * übernimmt sie nur, wenn sie hier nicht geändert sind.
 */
export function liveMerge({ form, base, remote = {} }, fresh, changed) {
  const ch = new Set(changed || []);
  const nextForm = { ...form };
  const nextBase = { ...base };
  const nextRemote = { ...remote };
  for (const k of [...BAND_FIELDS, ...MEASURE_FIELDS]) {
    const fv = fresh?.[k] ?? '';
    if (!ch.has(k)) {
      nextBase[k] = fv;
      if (BAND_FIELDS.includes(k)) nextForm[k] = fv;
      delete nextRemote[k];
    } else if (norm(fv) !== norm(base?.[k])) nextRemote[k] = fv;
    else delete nextRemote[k];
  }
  return { form: nextForm, base: nextBase, remote: nextRemote };
}

/** „Andere behalten“: für diese Felder den Serverwert in Band und base übernehmen (der Rest wird gespeichert) */
export function takeTheirs({ form, base, remote = {} }, fresh, fields) {
  const nextForm = { ...form };
  const nextBase = { ...base };
  const nextRemote = { ...remote };
  for (const k of fields) {
    nextBase[k] = fresh?.[k] ?? '';
    if (BAND_FIELDS.includes(k)) nextForm[k] = fresh?.[k] ?? '';
    delete nextRemote[k];
  }
  return { form: nextForm, base: nextBase, remote: nextRemote };
}

/** Body für POST /customers (Neukunde, §1.2): alle befüllten Bandfelder + Maße der Kundenperson, Land AT, Sprache de, Rabatt 0 */
export function createBody(form, person) {
  const body = {};
  for (const k of BAND_FIELDS) if (norm(form?.[k]) !== '') body[k] = norm(form[k]);
  for (const k of MEASURE_FIELDS) {
    const v = measureVal(k, person?.[k]);
    if (v !== '') body[k] = v;
  }
  body.country ||= 'AT';
  body.language = 'de';
  body.discount_percent = 0;
  return body;
}

/** nur Ziffern einer Telefonnummer */
export const digits = (s) => String(s ?? '').replace(/\D/g, '');

/**
 * Suchanfragen der Dublettenprüfung (§1.2 Neukunde Schritt 1), höchstens drei: Name (Vor- + Nachname bzw. nur Nachname),
 * Nachname in nameKey-Schreibweise (wenn anders als getippt), letzte 6 Ziffern der Mobilnummer (wenn ≥ 6 Ziffern).
 * Ergebnis: Parameter für GET /customers.
 */
export function dupQueries(form) {
  const last = norm(form?.last_name);
  const first = norm(form?.first_name);
  const out = [first ? { q: `${first} ${last}`, limit: 50 } : { q: last, limit: 100 }];
  const k = nameKey(last);
  if (k && k !== last.toLowerCase()) out.push({ q: k, limit: 100 });
  const d = digits(form?.phone);
  if (d.length >= 6) out.push({ q: d.slice(-6), limit: 50 });
  return out;
}

/**
 * Treffer der Dublettenprüfung: gleicher Nach- UND Vorname (nameKey) oder gleiche Telefonnummer (letzte 6 Ziffern gleich und
 * eine Nummer endet auf die andere – „0660 …“ und „+43 660 …“ gelten als gleich). lists: Antworten der Suchanfragen; Ergebnis ohne Doppel.
 */
export function dupMatches(lists, form) {
  const last = nameKey(form?.last_name);
  const first = nameKey(form?.first_name);
  // führende Null (0660 …) wie Ländervorwahl (+43 660 …) behandeln: verglichen wird ohne führende Nullen
  const core = (s) => digits(s).replace(/^0+/, '');
  const d = core(form?.phone);
  const seen = new Set();
  const out = [];
  for (const c of (lists || []).flat()) {
    if (!c || seen.has(c.id)) continue;
    const byName = !!last && nameKey(c.last_name) === last && nameKey(c.first_name) === first;
    const cd = core(c.phone);
    const byPhone = d.length >= 6 && cd.length >= 6 && cd.slice(-6) === d.slice(-6) && (cd.endsWith(d) || d.endsWith(cd));
    if (byName || byPhone) {
      seen.add(c.id);
      out.push(c);
    }
  }
  return out;
}

/**
 * Nach „<Name> übernehmen“ (Dublette): Bandeingaben, die beim gefundenen Kunden leer sind, werden als Änderung eingetragen
 * (nicht gespeichert). Ergebnis: neuer Bandstand.
 */
export function mergeIntoExisting(form, existing) {
  const next = formFrom(existing);
  for (const k of BAND_FIELDS) if (norm(existing?.[k]) === '' && norm(form?.[k]) !== '') next[k] = form[k];
  return next;
}

/**
 * Prüfung vor dem Speichern (§1.2 Schritt 1): Nachname fehlt / Geb.Dat. unlesbar → { field, text }, sonst null.
 * dateOk: Ergebnis der DateField-Prüfung (Band weiß, ob das Feld lesbar ist).
 */
export function saveProblem(form, { dateOk = true } = {}) {
  if (!norm(form?.last_name)) return { field: 'last_name', text: 'Nachname fehlt' };
  if (!dateOk) return { field: 'birth_date', text: DATE_HINT };
  return null;
}

/** grobe E-Mail-Prüfung (nur gelbe Warnung, sperrt nicht) */
export const emailOdd = (v) => norm(v) !== '' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(norm(v));

/** Jahr eines ISO-Datums („1990-05-01“ → 1990), sonst '' */
const yearOf = (iso) => (/^\d{4}-/.test(String(iso ?? '')) ? Number(String(iso).slice(0, 4)) : '');

/**
 * Bandänderung an Name bzw. Geb.Dat. auf die Kundenperson übertragen (§1.1/§2.3) – prev/next: Bandstand vor/nach der Eingabe,
 * person: Kundenperson des Entwurfs. Name: wird mitgezogen, wenn er leer war oder zum alten Kundennamen gehörte (isSelfName);
 * Jahrgang: wenn das Jahr des Geb.Dat. sich ändert und der Jahrgang leer war oder dem alten Jahr entsprach. Ergebnis: Patch
 * für die Person oder null.
 */
export function personPull(prev, next, person) {
  if (!person) return null;
  const patch = {};
  const oldName = norm(customerName(prev));
  const newName = norm(customerName(next));
  if (oldName !== newName && isSelfName(prev || {}, person.name)) patch.name = newName;
  const oy = yearOf(prev?.birth_date);
  const ny = yearOf(next?.birth_date);
  if (ny && ny !== oy && (norm(person.birth_year) === '' || String(person.birth_year) === String(oy))) patch.birth_year = ny;
  return Object.keys(patch).length ? patch : null;
}

/**
 * Stand des Bands für den geparkten Entwurf (§1.2 s.cust) – gleiche Form wie useDeskCustomer.snapshot, dazu changed;
 * chosen/newMode: Neukunde gewählt bzw. erfasst (newModeOf) – ein reiner Suchbegriff macht den Entwurf nicht „offen“.
 */
export const bandSnapshot = ({ form, base, isNew, loaded, walkin, changed, chosen, newMode }) => ({
  form,
  base,
  isNew: !!isNew,
  loadedId: loaded?.id ?? null,
  walkin: !!walkin,
  changed: changed || [],
  chosen: !!chosen,
  newMode: !!newMode
});
