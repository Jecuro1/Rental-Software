/**
 * Zustand und Abläufe eines Verleih-Entwurfs (Theke) – herausgelöst aus pages/NewRental.jsx, Verhalten unverändert bis auf
 * zwei bewusste Korrekturen:
 *  - R1 Doppelscan: „schon erfasst“ wird gegen den neuesten Stand geprüft (nicht gegen den Korb des Renders, in dem der Scan
 *    begann) – zwei schnelle Scans desselben Barcodes ergeben einen Artikel, einen Hinweis „schon erfasst“ und den tiefen Ton.
 *  - R2 Preise: Quote-Antworten tragen eine Folgenummer, veraltete werden verworfen; solange eine Quote aussteht (auch während
 *    der Entprellung) oder eine Kategorie ohne Preis ist, sperrt der Grund „Preise werden geladen …“ Knopf und F9.
 * Die Effekte stehen in derselben Reihenfolge wie bisher in NewRental (Quote → Betrag folgt → Entwürfe → Reservierungshinweis
 * → Kundenabgleich → letzter Besuch). Hinweistexte sind JSX (daher .jsx).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi, useDebounced } from '../hooks.js';
import { useLive } from '../live.jsx';
import { getDraft, putDraft, dropDraft, setActiveDraft, findDraft } from '../drafts.js';
import { fmtMoney, fmtTime, toInput, toDateInput, addDays, daysBetween, customerName, articleLabel, parseNum, round2, STATUS } from '../format.js';
import {
  newPerson, personFromCustomer, CARD_FIELDS, cardText, mergeCustomer, mergeDraftPersons, dinOf, oddOf, dayLabel, firstReturn,
  blankRental, personsFromReservation, reservationPeriod, lastVisitPersons, takeLastVisitPersons, applyArticle, hasArticle, withoutWanted, withoutReservation, depositAmountPatch
} from './model.js';
import { rentalTotals, blockReason as blockReasonOf, blockWarn as blockWarnOf } from './money.js';
import { beep, useToast, useConfirm } from '../../components/ui.jsx';

const AUTO_NAME = /^Person \d+$/;

/** Kunde frisch aus dem Stamm – ohne Verlauf (Verträge, Reservierungen …), der gehört nicht in den Entwurf */
export async function freshCustomer(id) {
  const c = await api.get(`/customers/${id}`);
  for (const k of ['rentals', 'reservations', 'service_orders', 'depot', 'stats']) delete c[k];
  return c;
}

/**
 * Offene Reservierungen des Kunden bis morgen – verspätete zuerst (der Server sortiert nach Abholung).
 * Die Liste lässt sich nicht nach Kunde filtern: Suche über den Namen, dann genau dieser Kunde.
 */
async function checkReservation(c) {
  const list = await api.get('/reservations', { q: c.last_name || c.first_name, to: toDateInput(addDays(new Date(), 1)) });
  const hits = list.filter((r) => r.customer_id === c.id);
  if (!hits.length) return null;
  // reservierte Kategorien – F9 fragt nach, wenn genau solche Artikel ohne die Reservierung abgeschlossen würden
  const full = await api.get(`/reservations/${hits[0].id}`).catch(() => null);
  return { r: hits[0], more: hits.length - 1, cats: (full?.lines || []).map((l) => l.category_id) };
}

/** Fokus nach der Rückfrage „Kaution prüfen“ – Feldname ist Teil des Markup-Vertrags */
const DEPOSIT_FIELD = '[aria-label="Kaution Betrag"]';

/**
 * resumeId: Entwurf, mit dem die Maske startet (sonst leer).
 * focusScan: Fokus ins Scanfeld (vom Layout, es kennt das Feld).
 * onClearUi: Oberflächenzustand des Layouts zurücksetzen (schwebende Felder, Notiz offen …) – bei Parken/Fortsetzen/Verwerfen.
 * focusNewPerson: nach „Person hinzufügen“ das Namensfeld der neuen Person fokussieren.
 */
export function useRentalDraft({ resumeId, focusScan, onClearUi, focusNewPerson }) {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = useAuth();
  const { data: categories } = useApi('/categories', null, ['categories', 'articles', 'rentals']);
  const returnHour = Number(settings.return_hour ?? 17);

  const blank = () => blankRental({ returnHour });
  const [s, setS] = useState(() => getDraft(resumeId)?.s || blank());
  const set = (patch) => setS((x) => ({ ...x, ...(typeof patch === 'function' ? patch(x) : patch) }));
  // aktueller Stand für asynchrone Abläufe (Rückfrage, Antworten des Servers) – der Zustand im Abschluss wäre veraltet
  const sRef = useRef(s);
  sRef.current = s;
  // R1: Artikel, die seit dem letzten Zeichnen in den Entwurf gelegt wurden (zwei Scan-Antworten im selben Takt)
  const pendingIds = useRef(new Set());
  pendingIds.current = new Set();
  const { customer, start, end, persons, active, discount, insurance, deposit, pay, reservation } = s;
  const [prices, setPrices] = useState(() => getDraft(resumeId)?.prices || {});
  const [flash, setFlash] = useState(null); // { id, n } – zuletzt gescannte/getroffene Zeile kurz hervorheben
  const [note, setNote] = useState(null); // Hinweis unter dem Scanfeld: { tone, text, action: [Beschriftung, fn], key? }
  const [resHint, setResHint] = useState(null); // offene Reservierung des gewählten Kunden, noch nicht übernommen: { r, more, cats }
  const [editKey, setEditKey] = useState(null); // Person, deren Maße gerade aufgeklappt sind
  // Mitfahrer aus dem letzten Vertrag des Kunden – Angebot „Letztes Mal dabei: Lena, Tom“ (nur Oberfläche, nicht im Entwurf)
  const [lastVisit, setLastVisit] = useState(null); // { cid, date, persons, old }
  const days = daysBetween(start, end);
  const minDays = daysBetween(start, firstReturn(start, returnHour));

  /* ---------- Reservierung / Kunde übernehmen ---------- */
  /**
   * keep: angefangener Verleih desselben Kunden, in den die Reservierung übernommen wird – er behält seine Nummer
   * („In Arbeit“), Bruchschutz, Kaution und Zahlart; schon gescannte Artikel wandern auf ihre reservierten Plätze.
   */
  const loadReservation = async (rid, keep) => {
    const r = await api.get(`/reservations/${rid}`);
    // Personen der Reservierung (Kunde vorne, genau EINE Person trägt is_customer) – siehe personsFromReservation
    const ps = personsFromReservation(r);
    if (keep) mergeDraftPersons(ps, keep.persons, r.customer);
    const period = reservationPeriod(r, new Date(), returnHour);
    setNote(period.moved ? {
      tone: 'warn',
      text: <>Reservierung <b>{r.reservation_no}</b> war bis {dayLabel(r.end_at.replace(' ', 'T'))} {fmtTime(r.end_at.replace(' ', 'T'))} – Zeitraum angepasst: {period.days} {period.days === 1 ? 'Tag' : 'Tage'} ab jetzt, bis {dayLabel(period.end)} {fmtTime(period.end)}.</>
    } : null);
    setS({
      ...blank(),
      ...(keep && { id: keep.id, insurance: keep.insurance, deposit: keep.deposit, pay: { method: keep.pay.method, amount: null, given: '' } }),
      // derselbe Kunde: Bandeingaben und berührte/angeheftete Verleihe des fortgesetzten Vorgangs bleiben (§7.2)
      ...(keep?.customer && keep.customer.id === r.customer?.id && { cust: keep.cust, desk: keep.desk }),
      reservation: r,
      customer: r.customer,
      // von Hand geänderter Rabatt des angefangenen Verleihs bleibt (gleicher Kunde)
      discount: keep ? keep.discount : r.customer.discount_percent || 0,
      start: period.start,
      end: period.end,
      notes: r.notes || keep?.notes || '',
      persons: ps
    });
    focusScan();
  };

  /**
   * Kunde wählen – auch nach „Wechseln“ oder wenn schon gescannt wurde (dann wird die Kundenperson übernommen, siehe mergeCustomer).
   * Gehört eine geladene Reservierung einem anderen Kunden: fragen, ob sie mitgeht (z. B. Familie zahlt) oder gelöst wird.
   * keepDiscount (Hauptbildschirm: Kunde aus dem Band angelegt/übernommen): ein selbst geänderter Rabatt (s.discountSet)
   * bleibt, sonst gilt wie immer der Stammrabatt des Kunden.
   */
  const pickCustomer = async (c, { keepDiscount = false, walkin = false } = {}) => {
    if (!c) return set({ customer: null });
    const cur = sRef.current;
    const res = cur.reservation;
    const resOwner = res ? res.customer?.id ?? res.customer_id : null;
    let dropRes = false;
    if (res && resOwner !== c.id) {
      dropRes = !(await confirm({
        title: `Reservierung ${res.reservation_no}`,
        message: `Die Reservierung ist auf ${customerName(res.customer) || 'einen anderen Kunden'} gebucht${res.prepaid > 0 ? ` (Anzahlung ${fmtMoney(res.prepaid)})` : ''}. Für ${customerName(c)} übernehmen?`,
        ok: 'Übernehmen',
        cancel: 'Nein, lösen'
      }));
    }
    if (c.blocked) toast.warn('Achtung: Kunde ist gesperrt!');
    // Reservierung bleibt (anderer Kunde zahlt): die Personen der Reservierung sind die Fahrer und bleiben, wie sie sind –
    // nur trägt keine mehr is_customer (sonst landeten ihre Maße im Stamm des Zahlenden)
    const keepRes = !!res && resOwner !== c.id && !dropRes;
    const next = (x) => {
      // Laufkunde (SPEC §1.7): das Konto ist nie eine Person – die erste Person bleibt eine normale (Name frei, Vorgabe leer)
      // Laufkunde: Platzhalternamen („Person 1“ beim Scan ohne Kunde) gelten als leer – F9 verlangt den Namen (§1.7)
      if (walkin) return { persons: x.persons.length ? x.persons.map((p) => ({ ...p, is_customer: false, name: AUTO_NAME.test(p.name || '') ? '' : p.name })) : [newPerson({ name: '' })], swapped: null };
      if (keepRes) return { persons: x.persons.map((p) => ({ ...p, is_customer: false })), swapped: null };
      const same = c.id === (x.customer?.id ?? x.prevCustomerId);
      // Reservierung lösen: ihre offenen Plätze fallen weg, ebenso Personen ohne Artikel (kamen mit der Reservierung)
      const persons = dropRes ? withoutWanted(x.persons) : x.persons;
      return mergeCustomer(persons, c, same);
    };
    const { swapped } = next(sRef.current); // nur für den Hinweis – der Zustand selbst wird unten aus dem neuesten Stand gebaut
    set((x) => {
      const ps = next(x).persons;
      // Scan-Ziel bleibt bei derselben Person – fällt sie weg (Reservierung gelöst), zielt es auf die erste
      const k = x.persons[Math.min(x.active, x.persons.length - 1)]?.key;
      const a = ps.findIndex((p) => p.key === k);
      const discount = keepDiscount && x.discountSet ? x.discount : c.discount_percent || 0;
      return { customer: c, walkin: !!walkin, prevCustomerId: null, discount, persons: ps, active: a >= 0 ? a : 0, ...(dropRes && { reservation: null }) };
    });
    if (swapped) {
      setNote({
        tone: 'warn',
        text: <><b>{swapped.from || 'Person 1'}</b> heißt jetzt <b>{customerName(c)}</b> – Maße aus der Kundenakte übernommen.</>,
        action: ['Maße prüfen', () => { setEditKey(swapped.key); setNote(null); }]
      });
    }
    focusScan();
  };

  /* ---------- Preise ---------- */
  const catIds = useMemo(() => [...new Set(persons.flatMap((p) => p.items.map((i) => i.category_id)))], [persons]);
  const quoteKey = `${start}|${end}|${catIds.join(',')}`;
  const qKey = useDebounced(quoteKey, 150);
  // R2: jede Anfrage bekommt eine Folgenummer – nur die Antwort der jüngsten gilt (zwei Quotes überholen sich sonst, und ein
  // alter Preis gewinnt). quoted = Schlüssel (Zeitraum + Kategorien) der zuletzt übernommenen Antwort.
  const quoteSeq = useRef(0);
  const [quoted, setQuoted] = useState(null);
  useEffect(() => {
    const seq = ++quoteSeq.current;
    if (!catIds.length) return;
    let retry;
    const ask = () =>
      api.post('/quote', { category_ids: catIds, start_at: start, end_at: end }).then(
        (r) => {
          if (seq !== quoteSeq.current) return; // veraltet: eine neuere Anfrage läuft oder ist schon da
          setPrices(r.prices);
          setQuoted(qKey);
        },
        // Server nicht erreichbar: nach kurzer Pause erneut – bis dahin bleibt „Preise werden geladen …“ (nie mit 0 € kassieren)
        () => { if (seq === quoteSeq.current) retry = setTimeout(ask, 3000); }
      );
    ask();
    return () => clearTimeout(retry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qKey]);
  // Quote aussteht (Entprellung oder Anfrage) oder eine Kategorie hat noch keinen Preis → Knopf und F9 gesperrt
  const pricesLoading = catIds.length > 0 && (quoted !== quoteKey || catIds.some((id) => prices[id] == null));

  /* ---------- Personen & Artikel ---------- */
  const updatePerson = (idx, patch) => set((x) => ({ persons: x.persons.map((p, i) => (i === idx ? { ...p, ...patch } : p)) }));
  const allIds = persons.flatMap((p) => p.items.map((i) => i.id));
  const bump = (id) => setFlash((f) => ({ id, n: (f?.n || 0) + 1 }));

  const addArticle = (a, idx = active) => {
    // R1: gegen den neuesten Stand prüfen – zwei Antworten desselben Barcodes im selben Takt sähen sonst beide den alten Korb
    const cur = sRef.current;
    if (hasArticle(cur, a.id) || pendingIds.current.has(a.id)) {
      beep(300);
      bump(a.id);
      const owner = cur.persons.find((p) => p.items.some((i) => i.id === a.id));
      setNote({ tone: 'warn', text: <><b>{a.barcode}</b> ist schon erfasst{owner?.name ? ` – bei ${owner.name}` : ''}.</> });
      return false;
    }
    // Service-Sperre bzw. Artikelstatus Defekt/Gestohlen/Abgängig (Artikel-Fenster) – nicht verleihbar
    const lockText = a.service_lock ? 'Service-Sperre' : ['Defekt', 'Gestohlen', 'Abgängig'].includes(a.item_state) ? a.item_state : '';
    if (lockText && !(a.status === 'rented' && a.current)) {
      beep(220, 200);
      setNote({ tone: 'warn', text: <><b>{a.barcode}</b> · {articleLabel(a) || a.category_name} ist nicht verleihbar: {lockText}</> });
      return false;
    }
    if (a.status !== 'available' && !(a.multi_rent && a.status === 'rented')) {
      beep(220, 200);
      const c = a.current;
      if (c?.rental_id) {
        const who = [c.first_name, c.last_name].filter(Boolean).join(' ');
        setNote({
          tone: 'danger',
          text: <>Artikel <b>{a.barcode}</b> ist bei Verleih <b>{c.contract_no}</b>{who ? ` (${who})` : ''} verliehen – Rückgabe öffnen?</>,
          action: ['Rückgabe öffnen', () => nav(`/rueckgabe?vertrag=${c.rental_id}`)]
        });
        return false;
      }
      setNote({ tone: 'warn', text: <><b>{a.barcode}</b> · {articleLabel(a) || a.category_name} ist nicht verfügbar: {STATUS[a.status]?.[0] || a.status}</> });
      return false;
    }
    // Hinweis auf die offene Reservierung bleibt stehen, wenn genau eine reservierte Kategorie gescannt wird (dann wird wohl
    // gerade die Reservierung bedient) – sonst und bei anderen Hinweisen räumt der Scan die Zeile wie bisher ab
    setNote((n) => (n?.key === 'res' && resHint?.cats?.includes(a.category_id) ? n : null));
    // Ziel-Person klemmen, reservierter Platz zieht den Artikel zu seiner Person; schon erfasst (Doppelscan) → unverändert
    set((x) => applyArticle(x, a, idx));
    pendingIds.current.add(a.id);
    bump(a.id);
    beep(1046);
    // Hinweis-Popups: Anmerkung des Artikels („als Popup“) und Hinweis der Verleihgruppe
    const pop = [a.notes_popup && a.notes, a.category_popup].filter(Boolean);
    if (pop.length) toast.info(`${a.barcode}: ${pop.join(' · ')}`);
    return true;
  };

  /** idx: Ziel-Person (Scan in ihrem Namens- oder Maßfeld), sonst das gewählte Scan-Ziel */
  const onScan = async (code, idx) => {
    try {
      addArticle(await api.get(`/articles/barcode/${encodeURIComponent(code)}`), idx);
    } catch (e) {
      beep(220, 200);
      setNote({ tone: 'danger', text: e?.message || String(e) });
    }
  };

  /** Scan in ein Feld der Kasse (Kaution, Gegeben, Bezahlt, Rabatt): das Feld behält seinen Wert, der Artikel geht ans Scan-Ziel */
  const scanFromField = (code) => {
    onScan(code);
    focusScan();
  };

  const removeItem = (pi, id) => updatePerson(pi, { items: persons[pi].items.filter((x) => x.id !== id) });
  const addPerson = () => {
    if (!customer) return toast.error('Zuerst einen Kunden wählen');
    setLastVisit(null);
    set((x) => ({ persons: [...x.persons, newPerson({ name: '' })], active: x.persons.length }));
    focusNewPerson?.();
  };
  /** Person entfernen – sofort, ohne Rückfrage; hatte sie Artikel oder Maße, steht unter dem Scanfeld „Rückgängig“ bereit */
  const removePerson = (idx) => {
    const p = persons[idx];
    if (!p) return;
    const activeKey = persons[Math.min(active, persons.length - 1)]?.key;
    set((x) => {
      const ps = x.persons.filter((y) => y.key !== p.key);
      const a = ps.findIndex((y) => y.key === activeKey);
      return { persons: ps, active: a >= 0 ? a : 0 };
    });
    if (p.items.length || p.wanted.length || p.height_cm || p.weight_kg || p.sole_length_mm) {
      const n = p.items.length;
      setNote({
        tone: 'warn',
        text: <><b>{p.name || `Person ${idx + 1}`}</b> entfernt{n ? ` – mit ${n} ${n === 1 ? 'Artikel' : 'Artikeln'}` : ''}.</>,
        action: ['Rückgängig', () => {
          set((x) => {
            const ids = new Set(x.persons.flatMap((y) => y.items.map((i) => i.id)));
            const back = { ...p, items: p.items.filter((i) => !ids.has(i.id)) };
            const ps = [...x.persons];
            ps.splice(Math.min(idx, ps.length), 0, back);
            return { persons: ps, active: Math.min(idx, ps.length - 1) };
          });
          setNote(null);
          focusScan();
        }]
      });
    }
    focusScan();
  };

  /* ---------- Summen ---------- */
  // genau wie der Server rechnen (Cent je Preis, Bruchschutz vom ungerundeten Rabatt) – siehe rentalTotals in lib/rental/money.js
  const totals = rentalTotals({ persons, prices, discount, insurance, insurancePercent: settings.insurance_percent, reservation, pay, deposit, categories, catDiscount: s.catDiscount });
  const { items, toPay, payAmount, over } = totals;
  const dinMissing = persons.filter((p) => p.items.some((i) => i.needs_din) && dinOf(p).din == null);
  // Z-Wert aus unplausiblen Maßen gerechnet (8,4 kg, Jahrgang 1033 …) – von Hand eingetragener Z-Wert hebt die Prüfung auf
  const dinOdd = persons.filter((p) => p.items.some((i) => i.needs_din) && !p.din_manual && dinOf(p).din != null && oddOf(p).length);
  const nameOf = (p) => p.name || `Person ${persons.indexOf(p) + 1}`;
  // offene Reservierung des Kunden, Abholzeit erreicht, und reservierte Kategorien liegen im Warenkorb → F9 fragt nach
  const resDue = !!resHint && !reservation && new Date(resHint.r.start_at.replace(' ', 'T')) <= new Date() && items.some((it) => resHint.cats?.includes(it.category_id));
  const openWanted = persons.reduce((n, p) => n + p.wanted.length, 0);
  // Hauptbildschirm: Neukunde im Band (s.cust, SPEC §1.2) – auch ohne Artikel ein Vorgang, der „In Arbeit“ liegen kann
  // (newMode: ein reiner Suchbegriff im Nachnamen ist noch kein Neukunde, §1.3 – ältere Entwürfe ohne newMode: isNew)
  const custDirty = !!s.cust && ((!!(s.cust.newMode ?? s.cust.isNew) && String(s.cust.form?.last_name ?? '').trim() !== '') || (s.cust.changed?.length || 0) > 0);
  const dirty = !!customer || items.length > 0 || custDirty;
  const renting = !!customer || persons.length > 0 || !!reservation;
  // gleiche Prüfung wie der Server (Rückgabe nicht vor Ausgabe) – hier nur sichtbar gemacht, statt erst beim Abschließen zu scheitern
  const badPeriod = !!(start && end && end < start);
  // Datum im Zeitraum-Feld unlesbar (z. B. 31.02.): sperrt, bis es korrigiert oder das Feld geschlossen ist (dann gilt sichtbar der alte Wert)
  const [badDate, setBadDate] = useState({});
  const dateBad = !!(badDate.start || badDate.end);
  // EIN Grund für Knopf UND F9 – beide sperren gleich
  const block = { customer, itemCount: items.length, dateBad, badPeriod, badDiscount: totals.badDiscount, depositNoType: totals.depositNoType, pricesLoading };
  const blockReason = blockReasonOf(block);
  // gelb statt grau: Sperre wegen einer Eingabe (nicht wegen eines fehlenden Schritts)
  const blockWarn = blockWarnOf(block);

  /** Kautionsbetrag setzen – mit Betrag ist die Art „Bar“ vorbelegt (sonst fehlte die Bar-Kaution in der Kasse); eine gewählte Art bleibt */
  const setDepositAmount = (v) => set((x) => depositAmountPatch(x.deposit, v));

  // „Jetzt bezahlt“ von Hand eingetragen, dann sinkt der Betrag (Rabatt, Artikel weg, Bruchschutz aus): Betrag folgt wieder
  // dem zu zahlenden, statt still ein Guthaben zu buchen; Teilzahlungen darunter bleiben
  const prevToPay = useRef(toPay);
  useEffect(() => {
    const was = prevToPay.current;
    prevToPay.current = toPay;
    if (toPay < was && pay.amount != null && parseNum(pay.amount) > toPay + 0.009) set((x) => ({ pay: { ...x.pay, amount: null } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toPay]);

  /* ---------- In Arbeit: angefangener Verleih bleibt beim Maskenwechsel erhalten ---------- */
  useEffect(() => {
    if (dirty) putDraft(s.id, { s, prices });
    else dropDraft(s.id);
  }, [dirty, s, prices]);
  useEffect(() => {
    setActiveDraft(renting || dirty ? s.id : null);
  }, [renting, dirty, s.id]);
  useEffect(() => () => setActiveDraft(null), []);

  /** Oberflächenzustand eines Verleihs zurücksetzen (nicht Teil des Entwurfs) – dazu den des Layouts (onClearUi) */
  const clearUi = () => {
    onClearUi?.();
    setNote(null);
    setEditKey(null);
    setFlash(null);
    setLastVisit(null);
  };
  /** zur Seite legen: bleibt unter „In Arbeit“, die Theke ist frei für den nächsten Kunden */
  const park = () => {
    if (dirty) toast.info(`Verleih${customer ? ` für ${customerName(customer)}` : ''} liegt unter „In Arbeit“`);
    clearUi();
    setS(blank());
    setPrices({});
  };
  const resume = (id) => {
    const d = getDraft(id);
    if (!d) return;
    clearUi();
    setS(d.s);
    setPrices(d.prices);
    focusScan();
  };
  /** Kunde/Reservierung hat schon einen Verleih in Arbeit → diesen fortsetzen statt einen zweiten zu beginnen */
  const resumeFor = (match) => {
    const d = findDraft(match);
    if (!d) return false;
    resume(d.id);
    toast.info(`Verleih in Arbeit für ${customerName(d.s.customer) || 'Kunde'} fortgesetzt`);
    return true;
  };

  /* ---------- Kunde mit offener Reservierung: anbieten, sie zu übernehmen, statt daneben einen zweiten Verleih zu beginnen ---------- */
  /** Reservierung in diesen Verleih übernehmen – liegt sie schon „In Arbeit“, dort weitermachen */
  const takeOver = (rid) => {
    if (findDraft((x) => x.reservation?.id === rid)) {
      // leerer Verleih (nur Kunde gewählt) braucht nicht unter „In Arbeit“ liegen zu bleiben – mit Artikeln bleibt er dort
      if (!items.length) dropDraft(s.id);
      resumeFor((x) => x.reservation?.id === rid);
      if (items.length) toast.info(`Bisheriger Verleih${customer ? ` für ${customerName(customer)}` : ''} liegt unter „In Arbeit“`);
      return;
    }
    return loadReservation(rid, s).catch(toast.error);
  };
  // der Hinweis unter dem Scanfeld ruft immer die aktuelle Fassung auf (sonst gälten die Artikel zum Zeitpunkt der Anzeige)
  const takeOverRef = useRef(takeOver);
  takeOverRef.current = takeOver;
  const custId = customer?.id;
  const resId = reservation?.id;
  // Laufkunde (§1.7): keine Reservierungshinweise, keine Mitfahrer vom letzten Mal
  const walkinOn = !!s.walkin;
  useEffect(() => {
    setResHint(null);
    setNote((n) => (n?.key === 'res' ? null : n));
    if (!custId || resId || walkinOn) return;
    let live = true;
    checkReservation(customer).then((hit) => {
      if (!live || !hit) return;
      const { r, more } = hit;
      const at = r.start_at.replace(' ', 'T');
      setResHint(hit);
      // ein Scan-Hinweis, der schon dasteht, hat Vorrang
      setNote((n) => n || {
        key: 'res',
        tone: 'warn',
        text: <>{customerName(r)} hat Reservierung <b>{r.reservation_no}</b> · Abholung {dayLabel(at)} {fmtTime(at)}{new Date(at) < new Date() ? ' (verspätet)' : ''} · {r.summary || `${r.qty} Artikel`}{more ? ` · +${more} weitere` : ''}</>,
        action: ['Reservierung übernehmen', () => takeOverRef.current(r.id)]
      });
    }, () => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custId, resId, walkinOn]);

  /* ---------- Kundenstamm geändert (Kundenakte, andere Kasse): Körperdaten in die Person des Kunden übernehmen ---------- */
  /**
   * Kunde im Verleih bearbeitet: was sich im Dialog geändert hat (Name, Jahrgang, Maße, Fahrkönnen), übernimmt die Person des
   * Kunden – sonst stünden Personenzeile und Z-Wert auf den alten Werten, und F9 schriebe sie wieder in den Stamm zurück.
   * Nur geänderte Felder: in der Personenzeile von Hand geänderte Maße und ein Z-Wert von Hand bleiben.
   */
  const customerEdited = (c) =>
    set((x) => {
      const before = personFromCustomer(x.customer || {});
      const after = personFromCustomer(c);
      const patch = Object.fromEntries(CARD_FIELDS.filter((k) => String(after[k] ?? '') !== String(before[k] ?? '')).map((k) => [k, after[k]]));
      return { customer: c, persons: x.persons.map((p) => (p.is_customer ? { ...p, ...patch } : p)) };
    });
  /**
   * Gleicht den Kunden des Verleihs mit dem frischen Stamm ab (wie nach „Bearbeiten“, siehe customerEdited): nur Felder, die
   * sich im Stamm geändert haben, gehen in die Person des Kunden – im Verleih von Hand geänderte Maße und ein Z-Wert von Hand
   * bleiben. Ergebnis für den Hinweis: { key, name, texts } oder null (nichts an der Person geändert).
   */
  const syncCustomer = (c) => {
    const cur = sRef.current;
    const old = cur.customer;
    if (!c || !old || old.id !== c.id) return null;
    if (Object.keys(c).every((k) => String(c[k] ?? '') === String(old[k] ?? ''))) return null; // unverändert
    const before = personFromCustomer(old);
    const after = personFromCustomer(c);
    const p = cur.persons.find((x) => x.is_customer);
    const changed = CARD_FIELDS.filter((k) => String(after[k] ?? '') !== String(before[k] ?? '') && p && String(p[k] ?? '') !== String(after[k] ?? ''));
    customerEdited({ ...old, ...c });
    return changed.length ? { key: p.key, name: after.name || p.name, texts: changed.map((k) => cardText(k, after[k])) } : null;
  };
  /** Hinweis unter dem Scanfeld: was aus der Akte übernommen wurde – „Maße prüfen“ klappt die Maße der Person auf */
  const showSynced = (r) =>
    r &&
    setNote({
      tone: 'warn',
      text: <><b>{r.name}</b>: Kundenakte geändert – übernommen: <b>{r.texts.join(' · ')}</b>.</>,
      action: ['Maße prüfen', () => { setEditKey(r.key); setNote(null); }]
    });
  /** Stamm frisch lesen und abgleichen – nur, solange noch derselbe Verleih mit demselben Kunden offen ist */
  const refreshCustomer = () => {
    const { id: sid, customer: c } = sRef.current;
    if (!c?.id) return;
    freshCustomer(c.id).then((fresh) => {
      const cur = sRef.current;
      if (cur.id === sid && cur.customer?.id === fresh.id) showSynced(syncCustomer(fresh));
    }, () => {});
  };
  // Verleih fortgesetzt (Chip „In Arbeit“, Fortsetzen, z. B. nach Änderung in der Kundenakte) oder Kunde gewählt
  useEffect(() => {
    if (custId) refreshCustomer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, custId]);
  // Änderung an einer anderen Kasse (oder in einem anderen Fenster)
  useLive(['customers'], refreshCustomer);

  /* ---------- Familie: Mitfahrer aus dem letzten Vertrag anbieten (ein Klick statt Name + Maße neu eintippen) ---------- */
  useEffect(() => {
    setLastVisit(null);
    if (!custId || resId || walkinOn) return;
    let live = true;
    (async () => {
      const full = await api.get(`/customers/${custId}`);
      const last = (full.rentals || []).find((r) => r.status !== 'cancelled' && r.id);
      if (!last) return;
      const r = await api.get(`/rentals/${last.id}`);
      // ohne den Kunden selbst (auch nicht als „Person 1“ an erster Stelle) und nur Personen, die damals etwas hatten
      const others = lastVisitPersons(r, full);
      if (!live || !others.length) return;
      // ältere Verträge (über 30 Tage): Kinder wachsen – nur Name, Jahrgang und Fahrkönnen, Maße neu fragen („Z-Wert fehlt“ bleibt)
      const at = new Date(String(r.start_at).replace(' ', 'T'));
      setLastVisit({ cid: custId, date: at, persons: others, old: Date.now() - at.getTime() > 30 * 86400000 });
    })().catch(() => {});
    return () => { live = false; };
  }, [custId, resId, walkinOn]);
  const takeLastVisit = () => {
    const lv = lastVisit;
    if (!lv) return;
    setLastVisit(null);
    set((x) => takeLastVisitPersons(x.persons, lv));
    focusScan();
  };

  const reset = async (ask = true) => {
    // Rückfrage mit Fokus auf „Abbrechen“ (danger): ein Enter oder Scanner-Enter verwirft nichts, danach scannt man weiter
    if (ask && dirty && !(await confirm({ title: 'Verleih verwerfen?', message: 'Alle erfassten Personen und Artikel dieses Verleihs gehen verloren.', ok: 'Verwerfen', danger: true }))) return focusScan();
    dropDraft(s.id);
    clearUi();
    setS(blank());
    setPrices({});
  };

  /** Reservierung vom Verleih lösen: offene Plätze und Personen ohne Artikel fallen weg, der Betrag folgt wieder dem zu Zahlenden */
  const dropReservation = () => set(withoutReservation);

  /**
   * Reservierung vor dem Speichern beim Server nachprüfen – der Entwurf hält sie seit dem Laden (geparkt, zweite Kasse, inzwischen
   * storniert). true = so abschließen. Schon abgeholt (oder gelöscht): Reservierung lösen, die Anzahlung wird hier nicht noch
   * einmal angerechnet; storniert / nicht erschienen: nachfragen. Nach einer Änderung rechnet die Kasse neu – abgeschlossen wird
   * erst mit einem neuen F9, nie still mit einem anderen Betrag.
   */
  const reservationOk = async () => {
    const res = reservation;
    const no = res.reservation_no;
    let fresh;
    try {
      fresh = await api.get(`/reservations/${res.id}`);
    } catch (e) {
      if (e?.status !== 404) return true; // Server nicht erreichbar: das Speichern meldet den Fehler selbst
      fresh = null;
    }
    if (!fresh || fresh.status === 'picked_up') {
      const other = fresh?.rental_id ? await api.get(`/rentals/${fresh.rental_id}`).catch(() => null) : null;
      dropReservation();
      setNote({
        tone: 'warn',
        text: <>Reservierung <b>{no}</b> wurde inzwischen {fresh ? <>abgeholt{other?.contract_no ? <> (Verleih <b>{other.contract_no}</b>)</> : null}</> : 'gelöscht'} – eine Anzahlung wird hier nicht mehr abgezogen. Betrag prüfen, dann <b>F9</b>.</>
      });
      return false;
    }
    if (fresh.status !== 'open' && fresh.status !== 'confirmed') {
      const v = await confirm({
        title: `Reservierung ${no}`,
        message: `Die Reservierung wurde ${fresh.status === 'no_show' ? 'als „nicht erschienen“ abgelegt' : 'storniert'}${fresh.prepaid > 0 ? ` (Anzahlung ${fmtMoney(fresh.prepaid)})` : ''}. Trotzdem damit abholen?`,
        ok: 'Damit abholen',
        alt: 'Ohne Reservierung',
        cancel: 'Zurück',
        focusCancel: true
      });
      if (v === true) return true;
      if (v === 'alt') {
        dropReservation();
        setNote({ tone: 'warn', text: <>Reservierung <b>{no}</b> gelöst{fresh.prepaid > 0 ? ' – die Anzahlung wird nicht abgezogen' : ''}. Betrag prüfen, dann <b>F9</b>.</> });
      }
      return false;
    }
    if (round2(Number(fresh.prepaid) || 0) !== round2(Number(res.prepaid) || 0)) {
      set((x) => ({ reservation: x.reservation && { ...x.reservation, prepaid: fresh.prepaid }, pay: { ...x.pay, amount: null } }));
      setNote({ tone: 'warn', text: <>Anzahlung der Reservierung <b>{no}</b> ist jetzt {fmtMoney(fresh.prepaid)} – Betrag prüfen, dann <b>F9</b>.</> });
      return false;
    }
    return true;
  };

  /**
   * Alles vor dem Speichern (F9) – ohne zu buchen: Kunde, Artikel, Sperrgrund, fällige Reservierung, Z-Wert, Maße, Kaution,
   * Guthaben, Kundenstamm, Reservierung beim Server. true = jetzt mit POST /rentals speichern (Body aus dem Stand dieses Renders).
   * Jede Korrektur bricht ab – gespeichert wird erst mit einem neuen F9, nie still mit anderem Betrag.
   * Optionen für den Hauptbildschirm (Kassieren, desk/useCheckout.js) – ohne Angabe genau wie bisher:
   *   newCustomer  Neukunde mit Nachname im Band (wird erst danach angelegt) – zählt als Kunde
   *   server       false: Kundenstamm-Abgleich und Reservierungsprüfung NICHT hier (macht das Kassieren nach dem Speichern
   *                des Kunden, §6.3 Schritte 2/3); auch die Guthaben-Rückfrage entfällt (Betrag steht im Kassieren-Dialog)
   */
  const preflight = async ({ newCustomer = false, server = true } = {}) => {
    if (!customer && !newCustomer) {
      toast.error('Bitte zuerst einen Kunden wählen');
      return false;
    }
    if (!items.length) {
      toast.error('Noch keine Artikel erfasst');
      return false;
    }
    const reason = customer ? blockReason : blockReasonOf({ ...block, customer: true });
    if (reason) {
      toast.error(reason);
      return false;
    }
    // Kunde holt seine fällige Reservierung ab (Abholzeit erreicht, reservierte Kategorien im Warenkorb), sie ist aber nicht
    // übernommen: sonst entstünde ein zweiter Vertrag daneben und die Reservierung bliebe offen. „Übernehmen“ führt nur
    // zurück in den Warenkorb (Zeitraum und Personen prüfen, dann F9) – nie still abschließen; Esc = Zurück.
    if (resDue) {
      const at = resHint.r.start_at.replace(' ', 'T');
      const v = await confirm({
        title: `Reservierung ${resHint.r.reservation_no}`,
        message: `${customerName(customer)} hat ${resHint.r.summary || 'Artikel'} reserviert (Abholung ${dayLabel(at)} ${fmtTime(at)}). Mit diesem Verleih abholen? Ohne Übernahme bleibt die Reservierung offen und belegt weiter Artikel.`,
        ok: 'Reservierung übernehmen',
        alt: 'Ohne Reservierung abschließen',
        cancel: 'Zurück'
      });
      if (v === true) {
        const no = resHint.r.reservation_no;
        await takeOverRef.current(resHint.r.id);
        setNote({ tone: 'warn', text: <>Reservierung <b>{no}</b> übernommen – Zeitraum und Personen prüfen, dann <b>F9</b>.</> });
        return false;
      }
      if (v !== 'alt') {
        focusScan();
        return false;
      }
    }
    if (dinMissing.length && !(await confirm({ title: 'Z-Wert fehlt', message: `Für ${dinMissing.map(nameOf).join(', ')} ist kein Z-Wert eingetragen. Trotzdem abschließen und drucken?`, ok: 'Trotzdem' }))) return false;
    // Z-Wert aus unplausiblen Maßen: Standard (Enter/Esc) ist Korrigieren – der Z-Wert wird gedruckt und an der Bindung eingestellt
    if (dinOdd.length) {
      const go = await confirm({
        title: 'Maße prüfen',
        message: `${dinOdd.map((p) => `${nameOf(p)}: ${oddOf(p).map((o) => o.text).join(', ')}`).join(' · ')} – ungewöhnlich, der Z-Wert wäre damit falsch. Trotzdem abschließen und drucken?`,
        ok: 'Trotzdem',
        cancel: 'Korrigieren',
        focusCancel: true
      });
      if (!go) {
        setEditKey(dinOdd[0].key);
        return false;
      }
    }
    // unplausibel hohe Kaution (z. B. Scan oder Tippfehler im Betrag): nur nachfragen, nicht sperren – Enter/Esc = Korrigieren
    const depNum = parseNum(deposit.amount);
    if (depNum > 5000) {
      const ok = await confirm({ title: 'Kaution prüfen', message: `Kaution ${fmtMoney(depNum)} – stimmt das?`, ok: 'Stimmt', cancel: 'Korrigieren', focusCancel: true });
      if (!ok) {
        setTimeout(() => document.querySelector(DEPOSIT_FIELD)?.focus(), 80);
        return false;
      }
    }
    // mehr bezahlt als zu zahlen: Standard (Enter/Esc) ist Korrigieren – Guthaben nur bewusst
    if (server && over > 0.009) {
      const asCredit = await confirm({
        title: 'Mehr als zu zahlen',
        message: `Eingetragen sind ${fmtMoney(payAmount)}, zu zahlen ${fmtMoney(toPay)}. Die ${fmtMoney(over)} mehr als Guthaben des Kunden buchen?`,
        ok: 'Als Guthaben buchen',
        cancel: `Auf ${fmtMoney(toPay)} korrigieren`,
        danger: true
      });
      if (!asCredit) {
        set((x) => ({ pay: { ...x.pay, amount: null } }));
        focusScan();
        return false;
      }
    }
    if (!server) return true;
    // Stand beim Server unmittelbar vor dem Speichern: hat sich etwas geändert, zeigt die Theke es – abgeschlossen wird erst mit
    // einem neuen F9. Kundenstamm geändert (Kundenakte, andere Kasse): sonst schriebe F9 die alten Maße in den Stamm zurück.
    const synced = await freshCustomer(customer.id).then(syncCustomer, () => null);
    if (synced) {
      showSynced(synced);
      focusScan();
      return false;
    }
    if (reservation && !(await reservationOk())) {
      focusScan();
      return false;
    }
    return true;
  };

  /** n Miettage – nie kürzer als bis zur frühesten Rückgabe (abends ausgegeben: frühestens morgen) */
  const setDays = (n) =>
    set((x) => ({ end: toInput(addDays(x.start, Math.max(n, daysBetween(x.start, firstReturn(x.start, returnHour))) - 1, returnHour)) }));

  return {
    s, set, sRef, prices, categories, returnHour, days, minDays,
    totals, dinMissing, dinOdd, nameOf, resDue, openWanted, dirty, renting, badPeriod, dateBad, setBadDate, blockReason, blockWarn, pricesLoading,
    note, setNote, flash, editKey, setEditKey, resHint, lastVisit, setLastVisit, takeLastVisit, allIds,
    loadReservation, pickCustomer, takeOver, dropReservation, reservationOk, customerEdited, syncCustomer, showSynced, refreshCustomer, bump,
    updatePerson, addArticle, onScan, scanFromField, removeItem, addPerson, removePerson, setDepositAmount, setDays,
    park, resume, resumeFor, reset, clearUi, preflight
  };
}
