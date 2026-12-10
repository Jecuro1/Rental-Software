/**
 * Verleih-Entwurf als reine Funktionen (kein React, kein DOM-Zugriff außer dem übergebenen Element in isTypingField).
 * Herausgelöst aus pages/NewRental.jsx – Verhalten 1:1, damit Theke und neuer Hauptbildschirm dieselbe Logik benutzen
 * und sie mit `node --test` (client/test) geprüft werden kann. Darf nur lib/format.js und lib/din.js importieren.
 */
import { calculateDin, ageFrom, oddMeasures, DEFAULT_SKIER_TYPE } from '../din.js';
import { toInput, addDays, daysBetween, customerName, numOrEmpty, numText, parseNum, round2, SKIER_TYPES } from '../format.js';

/*
 * Zähler als Modulvariablen: müssen über das Neu-Einhängen der Seite hinweg eindeutig bleiben – Entwürfe „In Arbeit“
 * (lib/drafts.js) tragen die Nummern früherer Verleihe, Personen ihre React-Schlüssel.
 */
let keySeq = 1;
/** jeder Verleih bekommt eine eigene Nummer – darunter liegt er „In Arbeit“ (lib/drafts.js), solange er nicht abgeschlossen ist */
let draftSeq = 1;
/** nächste Entwurfsnummer (für einen neuen, leeren Verleih) */
export const nextDraftId = () => draftSeq++;

// Fahrkönnen leer = nicht erfragt: gerechnet wird dann mit DEFAULT_SKIER_TYPE (Typ I, wie Server und Kundendialog), angezeigt als „Typ I?“
export const newPerson = (data = {}) => ({ key: keySeq++, name: '', items: [], wanted: [], skier_type: '', ...data });

export function personFromCustomer(c) {
  return newPerson({
    is_customer: true,
    name: customerName(c),
    birth_year: c.birth_date ? Number(c.birth_date.slice(0, 4)) : '',
    height_cm: c.height_cm || '',
    weight_kg: c.weight_kg || '',
    shoe_size: c.shoe_size || '',
    sole_length_mm: c.sole_length_mm || '',
    skier_type: c.skier_type || ''
  });
}

/** Maße einer Person, die aus dem Kundenstamm kommen (Name und Körperdaten) */
export const CARD_FIELDS = ['name', 'birth_year', 'height_cm', 'weight_kg', 'shoe_size', 'sole_length_mm', 'skier_type'];
/** Kurztext je Feld für den Hinweis „Kundenakte geändert – übernommen: …“ */
const CARD_TEXT = {
  name: (v) => `Name ${v}`,
  birth_year: (v) => `Jg. ${v}`,
  height_cm: (v) => `${v} cm`,
  weight_kg: (v) => `${numText(v)} kg`,
  shoe_size: (v) => `Schuh ${numText(v)}`,
  sole_length_mm: (v) => `Sohle ${v} mm`,
  skier_type: (v) => `Typ ${SKIER_TYPES.find(([t]) => t === String(v))?.[1].split(' ')[1] || v}`
};
const CARD_LABEL = { name: 'Name', birth_year: 'Jahrgang', height_cm: 'Größe', weight_kg: 'Gewicht', shoe_size: 'Schuh', sole_length_mm: 'Sohle', skier_type: 'Fahrkönnen' };
/** „Gewicht 90 kg“ bzw. „Gewicht gelöscht“ */
export const cardText = (k, v) => (v === '' || v == null ? `${CARD_LABEL[k]} gelöscht` : CARD_TEXT[k](v));

/** Feld, in das getippt wird (Text, Zahl, Auswahl) – seine Tasten gehören ihm, nicht dem Scanfeld */
export const isTypingField = (el) =>
  !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(el.type)));
/** noch namenlose Person („Person 1“ nach Scan ohne Kunde) */
export const isPlaceholder = (p) => !p.is_customer && (!String(p.name || '').trim() || /^Person \d+$/.test(String(p.name).trim()));
/** Name gehört zum Kunden selbst: voller Name, Vor- oder Nachname (ganze Wörter, „Max“ ≠ „Maximilian“), leer = Kunde */
export const isSelfName = (c, n) => {
  const norm = (x) => String(x || '').trim().toLowerCase();
  const full = norm(customerName(c));
  const v = norm(n);
  return !v || v === full || v === norm(c.first_name) || full.split(/\s+/).includes(v);
};

/**
 * Kunde für einen angefangenen Verleih übernehmen – Ergebnis: neue Personenliste + Hinweis, wenn Maße ersetzt wurden.
 * - Person des vorigen Kunden (is_customer, z. B. nach „Wechseln“): bekommt Name und Maße des neuen Kunden, Artikel bleiben
 *   (bleibt derselbe Kunde, bleibt die Person, wie sie ist – auch von Hand geänderte Maße)
 * - Platzhalter („Person 1“, erst gescannt, dann Kunde gewählt): wird zum Kunden, schon eingetragene Maße gehen vor
 * - sonst (von Hand benannte Person, Reservierung ohne Kundenzeile): Personen bleiben, wie sie sind
 * Nur eine Person trägt is_customer – der Server schreibt ihre Maße in den Kundenstamm.
 */
export function mergeCustomer(persons, c, sameCustomer) {
  if (!persons.length) return { persons: [personFromCustomer(c)], swapped: null };
  const card = personFromCustomer(c);
  let i = persons.findIndex((p) => p.is_customer);
  let swapped = null;
  const next = persons.map((p) => (p.is_customer ? { ...p, is_customer: false } : p));
  if (i >= 0) {
    const p = persons[i];
    if (sameCustomer) next[i] = { ...p, is_customer: true };
    else {
      next[i] = { ...card, key: p.key, items: p.items, wanted: p.wanted };
      if (p.items.length) swapped = { key: p.key, from: p.name };
    }
  } else if (isPlaceholder(persons[0])) {
    i = 0;
    const p = persons[0];
    const filled = Object.fromEntries(CARD_FIELDS.filter((k) => k !== 'name').map((k) => [k, p[k] !== '' && p[k] != null ? p[k] : card[k]]));
    next[0] = { ...p, ...filled, name: card.name, is_customer: true };
  }
  return { persons: next, swapped };
}

/** an der Theke erfasste Maße einer Person – gehen bei „Reservierung übernehmen“ den Werten der Reservierung vor (neuer) */
export const DRAFT_FIELDS = ['birth_year', 'height_cm', 'weight_kg', 'shoe_size', 'sole_length_mm', 'skier_type', 'din', 'din_manual'];
export const hasMeasures = (p) => ['birth_year', 'height_cm', 'weight_kg', 'shoe_size', 'sole_length_mm'].some((k) => p[k] !== '' && p[k] != null);

/**
 * Angefangenen Verleih in die Personen einer Reservierung übernehmen (ps wird verändert).
 * Durchgang 1 – gleiche Person: Kunde ↔ Kundenzeile der Reservierung, sonst gleicher Name (ohne Groß-/Kleinschreibung).
 *   Artikel UND an der Theke erfasste Maße gehen mit; gestrichen wird nur ein offener Platz genau dieser Person.
 * Durchgang 2 – Personen ohne Gegenstück (z. B. der Kunde hat vorab alles für die Kinder gescannt, „Person 2“):
 *   jeder Artikel geht auf einen offenen Platz derselben Kategorie, zuerst bei Reservierungspersonen ohne Gegenstück.
 *   Was keinen Platz findet, bleibt bei seiner Person – sie wird (mit ihren Maßen) angehängt; ebenso eine benannte Person
 *   mit erfassten Maßen. Eine Person ohne Artikel und Maße entfällt. Kein Artikel wechselt zu einer namentlich anderen Person.
 */
export function mergeDraftPersons(ps, draft, customer) {
  const norm = (x) => String(x || '').trim().toLowerCase();
  const taken = new Set();
  const takeWanted = (to, cat) => {
    const wi = to.wanted.findIndex((w) => w.category_id === cat);
    if (wi >= 0) to.wanted.splice(wi, 1);
  };
  const rest = [];
  for (const dp of draft) {
    let to = null;
    if (dp.is_customer) to = ps.find((x) => x.is_customer && !taken.has(x)) || null;
    else if (!isPlaceholder(dp)) to = ps.find((x) => !taken.has(x) && (norm(x.name) === norm(dp.name) || (x.is_customer && isSelfName(customer, dp.name)))) || null;
    if (!to) {
      rest.push(dp);
      continue;
    }
    taken.add(to);
    for (const k of DRAFT_FIELDS) if (dp[k] !== '' && dp[k] != null && dp[k] !== false) to[k] = dp[k];
    for (const it of dp.items) {
      takeWanted(to, it.category_id);
      to.items.push(it);
    }
  }
  for (const dp of rest) {
    const left = [];
    for (const it of dp.items) {
      const open = (x) => x.wanted.some((w) => w.category_id === it.category_id);
      const to = ps.find((x) => !taken.has(x) && open(x)) || ps.find(open);
      if (to) {
        takeWanted(to, it.category_id);
        to.items.push(it);
      } else left.push(it);
    }
    if (!left.length && (dp.is_customer || isPlaceholder(dp) || !hasMeasures(dp))) continue;
    const own = { ...dp, items: left, wanted: [], is_customer: !!dp.is_customer && !ps.some((x) => x.is_customer) };
    if (own.is_customer) ps.unshift(own);
    else ps.push(own);
  }
}

/** Z-Wert einer Person (von Hand oder automatisch nach ISO 11088); Gewicht und Z-Wert dürfen ein Komma haben („72,5“) */
export function dinOf(p) {
  if (p.din_manual) return { din: numOrEmpty(p.din) === '' ? null : numOrEmpty(p.din), code: null };
  if (!numOrEmpty(p.weight_kg) || !p.sole_length_mm) return { din: null, code: null };
  const r = calculateDin({
    weightKg: numOrEmpty(p.weight_kg),
    heightCm: Number(p.height_cm) || null,
    age: ageFrom(Number(p.birth_year) || null),
    skierType: p.skier_type || DEFAULT_SKIER_TYPE,
    soleLengthMm: Number(p.sole_length_mm)
  });
  return { din: r.din ?? null, code: r.code ?? null };
}

/** unplausible Maße einer Person (Jahrgang, Größe, Gewicht, Sohle) – siehe oddMeasures in lib/din.js */
export const oddOf = (p) => oddMeasures({ birthYear: p.birth_year, heightCm: p.height_cm, weightKg: numOrEmpty(p.weight_kg), soleLengthMm: p.sole_length_mm });

/** Alter aus dem Jahrgang (nur Anzeige, Jahresgenauigkeit wie ageFrom in lib/din.js); ohne lesbaren Jahrgang null */
export function ageOf(birthYear, now = new Date()) {
  const y = Number(birthYear);
  if (!birthYear || !Number.isFinite(y) || y <= 0) return null;
  return now.getFullYear() - y;
}

/** Richtwert Alpin-Stocklänge (Größe × 0,68, auf 5 cm gerundet) – nur Anzeige, wird nirgends gespeichert; ohne Größe null */
export function poleLength(heightCm) {
  const h = Number(heightCm);
  if (!heightCm || !Number.isFinite(h) || h <= 0) return null;
  return Math.round((h * 0.68) / 5) * 5;
}

/** „heute“ / „morgen“ / „Di 08.12.“ – gleiche Wortwahl für Ausgabe und Rückgabe */
export function dayLabel(v, now = new Date()) {
  const d = new Date(v);
  if (d.toDateString() === now.toDateString()) return 'heute';
  if (d.toDateString() === addDays(now, 1).toDateString()) return 'morgen';
  return `${d.toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '')} ${d.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' })}`;
}

/**
 * Früheste sinnvolle Rückgabe: am Ausgabetag zur Rückgabestunde – ist die schon vorbei (Ausgabe abends), am Folgetag.
 * Der Server zählt angefangene Kalendertage; „n Tage“ heißt damit immer: Rückgabe am n-ten Kalendertag zur Rückgabestunde.
 */
export function firstReturn(start, hour) {
  const e = addDays(start, 0, hour);
  return e < new Date(start) ? addDays(start, 1, hour) : e;
}

/**
 * Zeitraum beim Übernehmen einer Reservierung. Pünktlich (Abholung noch nicht vorbei): wie reserviert. Verspätet: Beginn
 * jetzt; reicht das reservierte Ende nicht mehr für die reservierte Dauer (Kalendertage), wird es verschoben – Ende =
 * neuer Beginn + ursprüngliche Tage − 1 zur Rückgabestunde, nie vor der frühesten Rückgabe (abends: Folgetag). So liegt das
 * Ende nie vor dem Beginn (sonst zeigte die Theke „Do 10.12. – Mo 07.12.“ und rechnete 1 Tag).
 * Ergebnis { start, end } als Eingabewerte, days (Kalendertage), moved (Ende angepasst).
 */
export function reservationPeriod(r, now = new Date(), hour = 17) {
  const s0 = new Date(String(r.start_at).replace(' ', 'T'));
  const e0 = new Date(String(r.end_at).replace(' ', 'T'));
  if (!(now > s0)) return { start: toInput(s0), end: toInput(e0), days: daysBetween(s0, e0), moved: false };
  const start = toInput(now);
  const want = Math.max(daysBetween(s0, e0), daysBetween(start, firstReturn(start, hour)));
  if (e0 >= firstReturn(start, hour) && daysBetween(start, e0) >= want) return { start, end: toInput(e0), days: daysBetween(start, e0), moved: false };
  const end = toInput(addDays(start, want - 1, hour));
  return { start, end, days: want, moved: true };
}

/**
 * Preis aus dem Feld lesen – streng: „20“, „20,5“, „20.50“, „20,-“, „€ 20,-“, „0“ (bewusst gratis).
 * Unlesbares („abc“, „2O“, „-5“, „20 Stk“) → undefined: nie still € 0,00 (parseNum lieferte dafür 0).
 */
export function readPrice(raw) {
  const t = String(raw).trim().replace(/€|eur(o)?/gi, '').replace(/\s/g, '').replace(/[.,][-–]$/, '');
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(t)) return undefined;
  return round2(Number(t.replace(',', '.')));
}

/** neuer, leerer Verleih (eigene Entwurfsnummer): Ausgabe jetzt, Rückgabe frühestens zur Rückgabestunde (firstReturn) */
export function blankRental({ now = new Date(), returnHour = 17 } = {}) {
  return {
    id: nextDraftId(),
    customer: null,
    start: toInput(now),
    end: toInput(firstReturn(now, returnHour)),
    persons: [],
    active: 0,
    discount: 0,
    insurance: false,
    deposit: { amount: '', type: '' },
    pay: { method: 'karte', amount: null, given: '' },
    notes: '',
    reservation: null
  };
}

/**
 * Personen einer Reservierung (GET /reservations/:id): je Personenname eine Person mit den Maßen der Reservierung und je
 * reserviertem Stück einem offenen Platz (wanted). Zeile des Kunden selbst (voller Name, Vor- oder Nachname, z. B. „Sophie“):
 * Jahrgang und Sohle aus der Kartei, Maße der Reservierung gehen vor (neuer), sonst die der Kartei; is_customer → beim
 * Abschließen landen nachgetragene Maße im Stamm. Genau EINE Person – eine Reservierung nur für „Kind“ bekommt keine Maße
 * der Eltern. Kunde steht vorne. Ohne Zeilen: nur der Kunde.
 */
export function personsFromReservation(r) {
  const groups = {};
  for (const l of r.lines) {
    const k = l.person_name || customerName(r.customer);
    groups[k] ||= newPerson({ name: k, height_cm: l.height_cm || '', weight_kg: l.weight_kg || '', shoe_size: l.shoe_size || '', skier_type: l.skier_type || '' });
    for (let i = 0; i < l.quantity; i++) groups[k].wanted.push({ category_id: l.category_id, category_name: l.category_name, color: l.category_color });
  }
  const ps = Object.values(groups);
  const ci = ps.findIndex((x) => isSelfName(r.customer, x.name));
  if (ci >= 0) {
    const [me] = ps.splice(ci, 1);
    const card = personFromCustomer(r.customer);
    ps.unshift({ ...card, key: me.key, wanted: me.wanted, height_cm: me.height_cm || card.height_cm, weight_kg: me.weight_kg || card.weight_kg, shoe_size: me.shoe_size || card.shoe_size, skier_type: me.skier_type || card.skier_type });
  }
  if (!ps.length) ps.push(personFromCustomer(r.customer));
  return ps;
}

/**
 * Mitfahrer aus dem letzten Vertrag (GET /rentals/:id) des Kunden – ohne den Kunden selbst (auch nicht als „Person 1“ an
 * erster Stelle) und nur Personen, die damals etwas hatten.
 */
export const lastVisitPersons = (r, customer) =>
  (r.persons || []).filter((p, i) => p.name && !isSelfName(customer, p.name) && !(i === 0 && /^Person \d+$/.test(p.name.trim())) && (r.items || []).some((it) => it.person_id === p.id));

/**
 * Mitfahrer vom letzten Mal in die Gruppe übernehmen (Patch für den Entwurf): nur Namen, die es noch nicht gibt; ältere
 * Verträge (lv.old, über 30 Tage): Kinder wachsen – nur Name, Jahrgang und Fahrkönnen, Maße neu fragen.
 */
export function takeLastVisitPersons(persons, lv) {
  const have = new Set(persons.map((p) => String(p.name || '').trim().toLowerCase()));
  const add = lv.persons
    .filter((p) => !have.has(String(p.name).trim().toLowerCase()))
    .map((p) =>
      newPerson({
        name: /^Person \d+$/.test(p.name.trim()) ? '' : p.name,
        birth_year: p.birth_year || '',
        skier_type: p.skier_type || '',
        ...(!lv.old && { height_cm: p.height_cm || '', weight_kg: p.weight_kg || '', shoe_size: p.shoe_size || '', sole_length_mm: p.sole_length_mm || '' })
      })
    );
  return add.length ? { persons: [...persons, ...add], active: persons.length } : {};
}

/**
 * Knopf „Mitfahrer übernehmen (Lena, Tom)“ (SPEC §2.4, wie früher NR „Letztes Mal … dabei“): nur mit Kunde (kein
 * Laufkunde), ohne Reservierung, bei höchstens einer Person und solange noch Namen fehlen. s: Entwurf, lv: lastVisit
 * ({ cid, date, persons, old }). Ergebnis { names, title } oder null. Platzhalter „Person n“ heißen „1 weitere Person“.
 */
export function lastVisitOffer(s, lv) {
  const { customer, walkin, reservation, persons = [] } = s || {};
  if (!customer || walkin || reservation || persons.length > 1 || !lv || lv.cid !== customer.id) return null;
  if (!takeLastVisitPersons(persons, lv).persons) return null;
  const have = new Set(persons.map((p) => String(p.name || '').trim().toLowerCase()));
  const missing = lv.persons.filter((p) => !have.has(String(p.name).trim().toLowerCase()));
  const named = missing.filter((p) => !/^Person \d+$/.test(p.name.trim())).map((p) => p.name.trim());
  const rest = missing.length - named.length;
  const names = [...named, ...(rest ? [rest === 1 ? '1 weitere Person' : `${rest} weitere Personen`] : [])].join(', ');
  const when = lv.date instanceof Date && !Number.isNaN(lv.date.getTime()) ? ` (${lv.date.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' })})` : '';
  const what = lv.old ? 'Name, Jahrgang und Fahrkönnen – Maße bitte neu fragen (älter als 30 Tage)' : 'Name, Jahrgang, Maße und Fahrkönnen';
  return { names, title: `Mitfahrer vom letzten Verleih${when} übernehmen: ${names} · ${what}` };
}

/** ist der Artikel (gleiche Id) schon im Entwurf? – Doppelscan */
export const hasArticle = (state, id) => state.persons.some((p) => p.items.some((i) => i.id === id));

/**
 * Artikel in den Entwurf legen (Patch für set): an die Ziel-Person idx – ohne Personen entsteht die Kundenperson bzw.
 * „Person 1“; ein veraltetes Ziel wird geklemmt (nie ins Leere buchen – sonst piept es, aber der Artikel fehlt im Vertrag);
 * ein reservierter Platz dieser Kategorie zieht den Artikel zu seiner Person. Ist der Artikel schon erfasst (zwei schnelle
 * Scans desselben Barcodes), bleibt der Entwurf unverändert ({}). Meldungen und Töne macht der Aufrufer.
 */
function placeArticle(state, a, idx) {
  let ps = state.persons;
  let target = idx;
  if (!ps.length) {
    ps = [state.customer ? personFromCustomer(state.customer) : newPerson({ name: 'Person 1' })];
    target = 0;
  }
  target = Math.min(Math.max(0, Number(target) || 0), ps.length - 1);
  // reservierter Platzhalter: zuerst bei der Ziel-Person, sonst bei der ersten Person mit offenem Platz dieser Kategorie
  const open = (p) => p?.wanted.some((w) => w.category_id === a.category_id);
  if (!open(ps[target])) {
    const j = ps.findIndex(open);
    if (j >= 0) target = j;
  }
  return { ps, target };
}

/**
 * Bei welcher Person landet Artikel a, wenn er für Person idx gescannt wird (genau die Regel von applyArticle:
 * Platzhalter-/Kundenperson ohne Personen, Klemmen, Umleitung auf einen reservierten Platz)?
 * → { index, person } – person ist bei leerer Personenliste die Person, die applyArticle neu anlegen würde.
 */
export function articleTarget(state, a, idx) {
  const { ps, target } = placeArticle(state, a, idx);
  return { index: target, person: ps[target] };
}

export function applyArticle(state, a, idx) {
  if (hasArticle(state, a.id)) return {};
  const { ps, target } = placeArticle(state, a, idx);
  return {
    persons: ps.map((p, i) => {
      if (i !== target) return p;
      const w = [...p.wanted];
      const wi = w.findIndex((y) => y.category_id === a.category_id);
      if (wi >= 0) w.splice(wi, 1);
      return { ...p, items: [...p.items, a], wanted: w };
    })
  };
}

/**
 * Position einer anderen Person zuordnen (Patch für set): der Artikel wandert ans Ende der Ziel-Person; offene
 * Reservierungsplätze (wanted) bleiben, wo sie sind. Unbekannter Artikel, ungültiges oder gleiches Ziel → {}.
 */
export function moveItem(state, articleId, toIdx) {
  const ps = state.persons;
  const from = ps.findIndex((p) => p.items.some((i) => i.id === articleId));
  if (from < 0 || !Number.isInteger(toIdx) || toIdx < 0 || toIdx >= ps.length || toIdx === from) return {};
  const it = ps[from].items.find((i) => i.id === articleId);
  return {
    persons: ps.map((p, i) =>
      i === from ? { ...p, items: p.items.filter((x) => x.id !== articleId) } : i === toIdx ? { ...p, items: [...p.items, it] } : p
    )
  };
}

/** offene Reservierungsplätze streichen – Personen ohne Artikel fallen weg (kamen mit der Reservierung), der Kunde bleibt */
export const withoutWanted = (persons) => persons.map((p) => ({ ...p, wanted: [] })).filter((p) => p.items.length || p.is_customer);

/** Reservierung vom Verleih lösen (Patch): offene Plätze und Personen ohne Artikel fallen weg, der Betrag folgt wieder dem zu Zahlenden */
export function withoutReservation(x) {
  const k = x.persons[Math.min(x.active, x.persons.length - 1)]?.key;
  const ps = withoutWanted(x.persons);
  const a = ps.findIndex((p) => p.key === k);
  return { reservation: null, persons: ps, active: a >= 0 ? a : 0, pay: { ...x.pay, amount: null } };
}

/** Kautionsbetrag setzen (Patch) – mit Betrag ist die Art „Bar“ vorbelegt (sonst fehlte die Bar-Kaution in der Kasse); eine gewählte Art bleibt */
export function depositAmountPatch(d, v) {
  const has = parseNum(v) > 0;
  if (has && !d.type) return { deposit: { amount: v, type: 'bar', auto: true } };
  if (!has && d.auto) return { deposit: { amount: v, type: '', auto: false } };
  return { deposit: { ...d, amount: v } };
}

/* ---------- Hauptbildschirm (Theke im EasyRent-Aufbau): Vorgang, Gruppe, Raster ---------- */

/**
 * Vergleichsschlüssel für Namen (Dublettenprüfung, „Person übernehmen“): klein, Umlaute ausgeschrieben, Akzente weg,
 * Leerraum zusammengefasst – „Müller“ = „Mueller“, „Hélène“ = „Helene“.
 */
export const nameKey = (s) =>
  String(s ?? '')
    .trim()
    .toLocaleLowerCase('de')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');

/** Maße einer Person, die sie „mit Maßen“ machen (Vorgang offen, auch ohne Artikel) */
const PERSON_MEASURES = ['birth_year', 'height_cm', 'weight_kg', 'shoe_size', 'sole_length_mm', 'skier_type'];
const filled = (v) => v !== '' && v != null && v !== false;

/**
 * Warum der Vorgang nicht einfach geleert werden darf – die sechs Bedingungen der Spezifikation (§1.2), je Grund ein
 * Eintrag { key, text }. Leer = nicht „dirty“. key: items | customer | newCustomer | persons | reservation | rental.
 * s: Entwurf (useRentalDraft), cust (optional): { changed: [Feld…], isNew, form } aus useDeskCustomer.
 */
export function dirtyReasons(s, cust = {}) {
  const out = [];
  const persons = s?.persons || [];
  const n = persons.reduce((t, p) => t + p.items.length, 0);
  if (n) out.push({ key: 'items', text: n === 1 ? '1 neue Position' : `${n} neue Positionen` });
  if (cust.changed?.length) out.push({ key: 'customer', text: 'Kundendaten geändert' });
  if (cust.isNew && String(cust.form?.last_name ?? '').trim()) out.push({ key: 'newCustomer', text: 'neuer Kunde erfasst' });
  const others = persons.filter((p) => !p.is_customer && ((!isPlaceholder(p) && String(p.name || '').trim()) || PERSON_MEASURES.some((k) => filled(p[k]))));
  if (others.length) out.push({ key: 'persons', text: others.length === 1 ? '1 Person mit Namen/Maßen' : `${others.length} Personen mit Namen/Maßen` });
  if (s?.reservation) out.push({ key: 'reservation', text: s.reservation.reservation_no ? `Reservierung ${s.reservation.reservation_no} übernommen` : 'Reservierung übernommen' });
  else if (persons.some((p) => p.wanted?.length)) out.push({ key: 'reservation', text: 'reservierte Plätze offen' });
  const catSet = Object.values(s?.catDiscount || {}).some((v) => String(v ?? '').trim() !== '' && Number(String(v).replace(',', '.')) !== 0);
  if (s?.daysSet || s?.discountSet || !!s?.insurance || filled(s?.deposit?.amount) || !!s?.deposit?.type || String(s?.notes || '').trim() || catSet)
    out.push({ key: 'rental', text: 'Verleih-Angaben geändert' });
  return out;
}

/**
 * Person eines Altvertrags in die Gruppe übernehmen (Patch für set, §2.2): Name und Maße werden kopiert (Z-Wert wird neu
 * gerechnet, nie „von Hand“). Gibt es schon eine Entwurfsperson mit gleichem Namen → nur auswählen. Die Person des Kunden
 * selbst (Name wie der Kunde) wird nie kopiert, sondern die Kundenperson ausgewählt. rp: Eintrag aus rental.persons.
 */
export function personFromRental(state, rp, customer) {
  const ps = state.persons;
  const k = nameKey(rp?.name);
  const same = k ? ps.findIndex((p) => nameKey(p.name) === k) : -1;
  if (same >= 0) return { active: same };
  if (customer && isSelfName(customer, rp?.name)) {
    const ci = ps.findIndex((p) => p.is_customer);
    if (ci >= 0) return { active: ci };
  }
  const p = newPerson({
    name: rp?.name || '',
    birth_year: rp?.birth_year || '',
    height_cm: rp?.height_cm || '',
    weight_kg: rp?.weight_kg || '',
    shoe_size: rp?.shoe_size || '',
    sole_length_mm: rp?.sole_length_mm || '',
    skier_type: rp?.skier_type || '',
    din_manual: false
  });
  return { persons: [...ps, p], active: ps.length };
}

/**
 * Etiketten einer Altvertrags-Position im Raster (§3.2): getauscht = eine andere Position nennt sie als swapped_from (nicht
 * über damage_note – der Server schreibt beim Tausch „getauscht“ hinein); Schaden nur ohne Tausch; wieder ausgegeben =
 * in diesem Vorgang irrtümlich zurückgebucht und neu ausgegeben (reissued: Menge der Positions-Ids, nur Client).
 */
export function rowFlags(item, rental, reissued) {
  const swapped = !!item && (rental?.items || []).some((x) => x.swapped_from === item.id);
  const damage = !swapped && (Number(item?.damage_fee) > 0 || !!item?.damage_note);
  const again = !!reissued && (reissued instanceof Set ? reissued.has(item?.id) : [].concat(reissued).includes(item?.id));
  return { swapped, damage, reissued: again };
}

/** Vorname für Chips, Raster und Unterleiste („Max Müller“ → „Max“; „Person 2“ bleibt) */
export const firstName = (n) => {
  const t = String(n || '').trim();
  return /^Person \d+$/.test(t) ? t : t.split(/\s+/)[0];
};

/**
 * Kürzel der Personen-Chips (DESIGN §2.15): ein Buchstabe; teilen sich zwei Personen den Anfangsbuchstaben, bekommen sie
 * zwei („Ma“/„Mi“). Namenlose Personen und Platzhalter heißen „P“ bzw. bei mehreren „P2“, „P3“ (Platz in der Gruppe).
 */
export function personInitials(persons) {
  const base = persons.map((p, k) => {
    const n = firstName(p?.name);
    const anon = !n || /^Person \d+$/.test(n);
    return { one: anon ? 'P' : n.charAt(0).toLocaleUpperCase('de'), two: anon ? `P${k + 1}` : n.charAt(0).toLocaleUpperCase('de') + n.slice(1, 2).toLocaleLowerCase('de') };
  });
  return base.map((b, k) => (base.some((o, j) => j !== k && o.one === b.one) ? b.two : b.one));
}

/**
 * Welche Personen die Chip-Reihe zeigt (DESIGN §2.15, J8) – ohne Breiten zu messen, nur aus Zahlen der Dichte:
 *   max     höchstens so viele Chips (L 4, S 3); bei mehr Personen bleiben max−1 Plätze und ein Knopf „+n ▾“.
 *           Die gewählte Person ist immer sichtbar (sie rückt in den letzten Platz).
 *   budget  Breite der Reihe in px; base(k) = Breite des Chips nur mit Kürzel, extra(k) = Mehrbreite mit Vornamen
 *           (Schätzung), more = „+n“-Knopf, gap = Abstand.
 * Den Vornamen zeigt immer die gewählte Person, die übrigen der Reihe nach, solange die Schätzung ins Budget passt.
 * Ergebnis: { chips: [{ idx, named }], hidden: Zahl der Personen im „+n“ }.
 */
export function chipLayout(n, active, { max, budget, more, gap, base, extra, allNamed = false }) {
  if (!n) return { chips: [], hidden: 0 };
  const a = Math.min(Math.max(0, active), n - 1);
  let idx = [...Array(n).keys()];
  if (n > max) {
    const slots = Math.max(1, max - 1);
    idx = idx.slice(0, slots);
    if (a >= slots) idx[slots - 1] = a;
  }
  // allNamed: jede sichtbare Person mit Vornamen (nie ein Kürzel allein) – was nicht passt, wandert ins „+n“ (gewählte Person bleibt)
  if (allNamed) {
    const cost = (ids) => ids.reduce((t, k) => t + base(k) + extra(k), 0) + (ids.length - 1) * gap + (n > ids.length ? more + gap : 0);
    while (idx.length > 1 && cost(idx) > budget) {
      const drop = idx.findLastIndex((k) => k !== a);
      idx = idx.filter((_, j) => j !== drop);
    }
    return { chips: idx.map((k) => ({ idx: k, named: true })), hidden: n - idx.length };
  }
  const hidden = n - idx.length;
  let used = idx.reduce((t, k) => t + base(k), 0) + (idx.length - 1) * gap + (hidden ? more + gap : 0) + extra(a);
  const named = new Set([a]);
  for (const k of idx) {
    if (named.has(k) || used + extra(k) > budget) continue;
    used += extra(k);
    named.add(k);
  }
  return { chips: idx.map((k) => ({ idx: k, named: named.has(k) })), hidden };
}

/**
 * Vorschlag nach einer Rückgabe (SPEC §2.2): Person rp des zurückgebuchten Altvertrags, wenn sie noch nicht in der Gruppe
 * ist – nicht die Person des Kunden selbst (isSelfName) und keine Entwurfsperson mit gleichem Namen (nameKey). Sonst null.
 */
export function suggestPersonAfterReturn(state, rp, customer) {
  const k = nameKey(rp?.name);
  if (!k || /^person \d+$/.test(k)) return null;
  if (customer && isSelfName(customer, rp.name)) return null;
  if ((state?.persons || []).some((p) => nameKey(p.name) === k)) return null;
  return rp;
}
