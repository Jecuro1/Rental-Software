import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus, X, Pencil, FolderOpen, RefreshCw, ScanLine, Minus, Plus, Search, AlertTriangle, ChevronDown, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { getDraft, putDraft, dropDraft, setActiveDraft, findDraft } from '../lib/drafts.js';
import { calculateDin, ageFrom } from '../lib/din.js';
import { fmtMoney, fmtDin, fmtTime, toInput, addDays, daysBetween, customerName, articleLabel, SKIER_TYPES, STATUS, DEPOSIT_TYPES } from '../lib/format.js';
import { Input, ScanInput, beep, useToast, PayMethodPicker, useConfirm, Kbd, Avatar, Popover } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import CounterHome from '../components/CounterHome.jsx';
import { newCustomerFrom } from '../components/UniSearch.jsx';
import CustomerModal from '../components/CustomerModal.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';
import CatIcon from '../components/CatIcon.jsx';
import { DateTimeField } from '../components/ListKit.jsx';
import { openPrint } from './RentalDetail.jsx';

let keySeq = 1;
/** jeder Verleih bekommt eine eigene Nummer – darunter liegt er „In Arbeit“ (lib/drafts.js), solange er nicht abgeschlossen ist */
let draftSeq = 1;
const newPerson = (data = {}) => ({ key: keySeq++, name: '', items: [], wanted: [], skier_type: '2', ...data });

function personFromCustomer(c) {
  return newPerson({
    is_customer: true,
    name: customerName(c),
    birth_year: c.birth_date ? Number(c.birth_date.slice(0, 4)) : '',
    height_cm: c.height_cm || '',
    weight_kg: c.weight_kg || '',
    shoe_size: c.shoe_size || '',
    sole_length_mm: c.sole_length_mm || '',
    skier_type: c.skier_type || '2'
  });
}

/** Z-Wert einer Person (von Hand oder automatisch nach ISO 11088) */
function dinOf(p) {
  if (p.din_manual) return { din: p.din === '' || p.din == null ? null : Number(p.din), code: null };
  if (!p.weight_kg || !p.sole_length_mm) return { din: null, code: null };
  const r = calculateDin({
    weightKg: Number(p.weight_kg),
    heightCm: Number(p.height_cm) || null,
    age: ageFrom(Number(p.birth_year) || null),
    skierType: p.skier_type || '1',
    soleLengthMm: Number(p.sole_length_mm)
  });
  return { din: r.din ?? null, code: r.code ?? null };
}

const DAY_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 10, 14];
/** Fahrkönnen kurz (I- … III) mit voller Bezeichnung als Hinweis */
const TYPES = SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1], l]);

/** Geldbetrag für Eingabefelder: 361 → „361,00“ */
const fmtNum = (n) => (Number(n) || 0).toFixed(2).replace('.', ',');
/** Eingabe mit Komma oder Punkt → Zahl („361,00“, „1.234,50“, „361.5“) */
function parseNum(v) {
  let s = String(v ?? '').trim().replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** „heute“ / „morgen“ / „Di 08.12.“ – gleiche Wortwahl für Ausgabe und Rückgabe */
function dayLabel(v) {
  const d = new Date(v);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'heute';
  if (d.toDateString() === addDays(now, 1).toDateString()) return 'morgen';
  return `${d.toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '')} ${d.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' })}`;
}

/**
 * Früheste sinnvolle Rückgabe: am Ausgabetag zur Rückgabestunde – ist die schon vorbei (Ausgabe abends), am Folgetag.
 * Der Server zählt angefangene Kalendertage; „n Tage“ heißt damit immer: Rückgabe am n-ten Kalendertag zur Rückgabestunde.
 */
function firstReturn(start, hour) {
  const e = addDays(start, 0, hour);
  return e < new Date(start) ? addDays(start, 1, hour) : e;
}

export default function NewRental() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = useAuth();
  const [params, setParams] = useSearchParams();
  const scanRef = useRef(null);
  const { data: categories } = useApi('/categories', null, ['categories', 'articles', 'rentals']);
  const returnHour = Number(settings.return_hour ?? 17);

  const blank = () => {
    const now = new Date();
    return {
      id: draftSeq++,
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
  };
  const fromLink = params.get('reservation') || params.get('customer');
  // Start immer mit leerer Theke – außer „Fortsetzen“ (Menüzeile/Startseite) übergibt einen Verleih in Arbeit
  const loc = useLocation();
  const resumeId = fromLink ? null : loc.state?.resume;
  const [s, setS] = useState(() => getDraft(resumeId)?.s || blank());
  const set = (patch) => setS((x) => ({ ...x, ...(typeof patch === 'function' ? patch(x) : patch) }));
  const { customer, start, end, persons, active, discount, insurance, deposit, pay, notes, reservation } = s;
  const [prices, setPrices] = useState(() => getDraft(resumeId)?.prices || {});
  const [picker, setPicker] = useState(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null); // { id, n } – zuletzt gescannte/getroffene Zeile kurz hervorheben
  const [note, setNote] = useState(null); // Hinweis unter dem Scanfeld: { tone, text, action: [Beschriftung, fn] }
  const [editKey, setEditKey] = useState(null); // Person, deren Maße gerade aufgeklappt sind
  const [notesOpen, setNotesOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState(null);
  const [menu, setMenu] = useState(null); // offenes schwebendes Feld: 'period' | 'cats'
  const homeRef = useRef(null);
  const days = daysBetween(start, end);
  const minDays = daysBetween(start, firstReturn(start, returnHour));

  // Scanfeld fokussieren – aber nie einem offenen Dialog oder der Suche (Strg+K) den Fokus wegnehmen
  const focusScan = () => setTimeout(() => !document.querySelector('.modal-backdrop, .palette') && scanRef.current?.focus(), 60);
  const closeMenu = () => setMenu(null);

  /* ---------- Reservierung / Kunde übernehmen ---------- */
  const loadReservation = async (rid) => {
    const r = await api.get(`/reservations/${rid}`);
    const groups = {};
    for (const l of r.lines) {
      const k = l.person_name || customerName(r.customer);
      groups[k] ||= newPerson({ name: k, height_cm: l.height_cm || '', weight_kg: l.weight_kg || '', shoe_size: l.shoe_size || '', skier_type: l.skier_type || '2' });
      for (let i = 0; i < l.quantity; i++) groups[k].wanted.push({ category_id: l.category_id, category_name: l.category_name, color: l.category_color });
    }
    const ps = Object.values(groups);
    if (ps[0] && ps[0].name === customerName(r.customer)) Object.assign(ps[0], { ...personFromCustomer(r.customer), key: ps[0].key, wanted: ps[0].wanted });
    setNote(null);
    setS({
      ...blank(),
      reservation: r,
      customer: r.customer,
      discount: r.customer.discount_percent || 0,
      start: toInput(new Date() > new Date(r.start_at.replace(' ', 'T')) ? new Date() : r.start_at),
      end: toInput(r.end_at),
      notes: r.notes || '',
      persons: ps.length ? ps : [personFromCustomer(r.customer)]
    });
    focusScan();
  };

  const pickCustomer = (c) => {
    if (!c) return set({ customer: null });
    if (c.blocked) toast.warn('Achtung: Kunde ist gesperrt!');
    set((x) => ({
      customer: c,
      discount: c.discount_percent || 0,
      persons: x.persons.length
        ? x.persons.map((p, i) => (i === 0 && !p.items.length ? { ...personFromCustomer(c), key: p.key, wanted: p.wanted } : p))
        : [personFromCustomer(c)]
    }));
    focusScan();
  };

  useEffect(() => {
    const rid = params.get('reservation');
    const cid = params.get('customer');
    const art = params.get('artikel');
    // Link (z. B. aus der Suche Strg+K) während eines offenen Verleihs: diesen zur Seite legen statt ihn zu überschreiben
    if ((rid || cid) && renting) park();
    if (rid && !resumeFor((x) => x.reservation?.id === Number(rid))) loadReservation(rid).catch(toast.error);
    if (cid && !resumeFor((x) => x.customer?.id === Number(cid))) api.get(`/customers/${cid}`).then(pickCustomer);
    // „Zum Verleih“ aus der Suche: in den offenen Verleih übernehmen, sonst damit einen beginnen
    if (art) {
      api.get(`/articles/barcode/${encodeURIComponent(art)}`).then((a) => {
        if (!renting) return idleArticle(a, false);
        addArticle(a);
        focusScan();
      }, toast.error);
    }
    if (rid || cid || art) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  /* ---------- Preise ---------- */
  const catIds = useMemo(() => [...new Set(persons.flatMap((p) => p.items.map((i) => i.category_id)))], [persons]);
  const qKey = useDebounced(`${start}|${end}|${catIds.join(',')}`, 150);
  useEffect(() => {
    if (!catIds.length) return;
    api.post('/quote', { category_ids: catIds, start_at: start, end_at: end }).then((r) => setPrices(r.prices));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qKey]);

  /* ---------- Personen & Artikel ---------- */
  const updatePerson = (idx, patch) => set((x) => ({ persons: x.persons.map((p, i) => (i === idx ? { ...p, ...patch } : p)) }));
  const allIds = persons.flatMap((p) => p.items.map((i) => i.id));
  const bump = (id) => setFlash((f) => ({ id, n: (f?.n || 0) + 1 }));

  const addArticle = (a, idx = active) => {
    if (allIds.includes(a.id)) {
      beep(300);
      bump(a.id);
      const owner = persons.find((p) => p.items.some((i) => i.id === a.id));
      return setNote({ tone: 'warn', text: <><b>{a.barcode}</b> ist schon erfasst{owner?.name ? ` – bei ${owner.name}` : ''}.</> });
    }
    if (a.status !== 'available') {
      beep(220, 200);
      const cur = a.current;
      if (cur?.rental_id) {
        const who = [cur.first_name, cur.last_name].filter(Boolean).join(' ');
        return setNote({
          tone: 'danger',
          text: <>Artikel <b>{a.barcode}</b> ist an Vertrag <b>{cur.contract_no}</b>{who ? ` (${who})` : ''} verliehen – Rückgabe öffnen?</>,
          action: ['Rückgabe öffnen', () => nav(`/rueckgabe?vertrag=${cur.rental_id}`)]
        });
      }
      return setNote({ tone: 'warn', text: <><b>{a.barcode}</b> · {articleLabel(a) || a.category_name} ist nicht verfügbar: {STATUS[a.status]?.[0] || a.status}</> });
    }
    setNote(null);
    set((x) => {
      let ps = x.persons;
      let target = idx;
      if (!ps.length) {
        ps = [x.customer ? personFromCustomer(x.customer) : newPerson({ name: 'Person 1' })];
        target = 0;
      }
      // reservierter Platzhalter: zuerst bei der Ziel-Person, sonst bei der ersten Person mit offenem Platz dieser Kategorie
      const open = (p) => p?.wanted.some((w) => w.category_id === a.category_id);
      if (!open(ps[target])) {
        const j = ps.findIndex(open);
        if (j >= 0) target = j;
      }
      return {
        persons: ps.map((p, i) => {
          if (i !== target) return p;
          const w = [...p.wanted];
          const wi = w.findIndex((y) => y.category_id === a.category_id);
          if (wi >= 0) w.splice(wi, 1);
          return { ...p, items: [...p.items, a], wanted: w };
        })
      };
    });
    bump(a.id);
    beep(1046);
  };

  const onScan = async (code) => {
    try {
      addArticle(await api.get(`/articles/barcode/${encodeURIComponent(code)}`));
    } catch (e) {
      beep(220, 200);
      setNote({ tone: 'danger', text: e?.message || String(e) });
    }
  };

  const removeItem = (pi, id) => updatePerson(pi, { items: persons[pi].items.filter((x) => x.id !== id) });
  const addPerson = () => {
    if (!customer) return toast.error('Zuerst einen Kunden wählen');
    set((x) => ({ persons: [...x.persons, newPerson({ name: '' })], active: x.persons.length }));
    setTimeout(() => [...document.querySelectorAll('.cart .per-name')].at(-1)?.focus(), 60);
  };
  const removePerson = (idx) => set((x) => ({ persons: x.persons.filter((_, i) => i !== idx), active: 0 }));

  /* ---------- Summen ---------- */
  const items = persons.flatMap((p) => p.items);
  const priceOf = (it) => (it.price_override != null && it.price_override !== '' ? Number(it.price_override) : prices[it.category_id] ?? 0);
  const subtotal = items.reduce((t, it) => t + priceOf(it), 0);
  const discountAmt = (subtotal * (Number(discount) || 0)) / 100;
  const insuranceFee = insurance ? ((subtotal - discountAmt) * Number(settings.insurance_percent || 0)) / 100 : 0;
  const total = Math.round((subtotal - discountAmt + insuranceFee) * 100) / 100;
  const prepaid = reservation?.prepaid || 0;
  const toPay = Math.max(0, Math.round((total - prepaid) * 100) / 100);
  const payAmount = pay.method === 'later' ? 0 : pay.amount == null ? toPay : parseNum(pay.amount);
  const change = pay.method === 'bar' && pay.given !== '' ? parseNum(pay.given) - payAmount : null;
  const depositSuggestion = items.reduce((t, it) => t + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  const dinMissing = persons.filter((p) => p.items.some((i) => i.needs_din) && dinOf(p).din == null);
  const openWanted = persons.reduce((n, p) => n + p.wanted.length, 0);
  const dirty = !!customer || items.length > 0;
  const renting = !!customer || persons.length > 0 || !!reservation;

  /* ---------- In Arbeit: angefangener Verleih bleibt beim Maskenwechsel erhalten ---------- */
  useEffect(() => {
    if (dirty) putDraft(s.id, { s, prices });
    else dropDraft(s.id);
  }, [dirty, s, prices]);
  useEffect(() => {
    setActiveDraft(renting ? s.id : null);
  }, [renting, s.id]);
  useEffect(() => () => setActiveDraft(null), []);

  /** Oberflächenzustand eines Verleihs zurücksetzen (nicht Teil des Entwurfs) */
  const clearUi = () => {
    setMenu(null);
    setNote(null);
    setEditKey(null);
    setNotesOpen(false);
    setFlash(null);
  };
  /** zur Seite legen: bleibt unter „In Arbeit“, die Theke ist frei für den nächsten Kunden */
  const park = () => {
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
  // Menüzeile: „Theke“/F2 legt einen offenen Verleih zur Seite, der „In Arbeit“-Chip setzt einen fort
  useEffect(() => {
    const st = loc.state;
    if (st?.resume && st.resume !== s.id) resume(st.resume);
    else if (st?.home && renting) park();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.key]);

  const reset = async (ask = true) => {
    if (ask && dirty && !(await confirm({ title: 'Verleih verwerfen?', message: 'Alle erfassten Personen und Artikel dieses Verleihs gehen verloren.', ok: 'Verwerfen', danger: true }))) return;
    dropDraft(s.id);
    clearUi();
    setS(blank());
    setPrices({});
  };

  const submit = async () => {
    if (busy) return;
    if (!customer) return toast.error('Bitte zuerst einen Kunden wählen');
    if (!items.length) return toast.error('Noch keine Artikel erfasst');
    if (dinMissing.length && !(await confirm({ title: 'Z-Wert fehlt', message: `Für ${dinMissing.map((p) => p.name || 'Person').join(', ')} ist kein Z-Wert eingetragen. Trotzdem abschließen und drucken?`, ok: 'Trotzdem' }))) return;
    setBusy(true);
    try {
      const r = await api.post('/rentals', {
        customer_id: customer.id,
        start_at: start,
        end_at: end,
        discount_percent: Number(discount) || 0,
        insurance,
        deposit: parseNum(deposit.amount),
        deposit_type: deposit.type || null,
        notes,
        reservation_id: reservation?.id,
        payment: payAmount > 0 ? { amount: payAmount, method: pay.method } : null,
        persons: persons.map((p, i) => {
          const d = dinOf(p);
          return { ...p, name: p.name || `Person ${i + 1}`, din: d.din, skier_code: d.code, items: p.items.map((it) => ({ article_id: it.id, price: it.price_override ?? undefined })) };
        })
      });
      openPrint(`/print/contract/${r.id}`);
      toast(`Vertrag ${r.contract_no} gespeichert und gedruckt`);
      reset(false);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  useFKeys({
    F9: { label: 'Abschließen & Drucken', fn: submit, disabled: !customer || !items.length || busy, go: true },
    F10: { label: 'Person hinzufügen', fn: addPerson, disabled: !customer },
    F11: { label: 'Artikel suchen', fn: () => setPicker({ idx: active, cat: '' }) },
    F12: { label: 'Verwerfen', fn: () => reset(), disabled: !dirty }
  });

  /** n Miettage – nie kürzer als bis zur frühesten Rückgabe (abends ausgegeben: frühestens morgen) */
  const setDays = (n) =>
    set((x) => ({ end: toInput(addDays(x.start, Math.max(n, daysBetween(x.start, firstReturn(x.start, returnHour))) - 1, returnHour)) }));

  // gescannte/getroffene Position sichtbar machen (rein optisch: nur scrollen, keine Daten)
  useEffect(() => {
    if (flash) document.querySelector(`.cart [data-ln="${flash.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [flash]);

  /* ---------- Tastatur in der Artikelliste: ↑/↓ wandern, Entf entfernt, Enter ändert den Preis, Esc zurück ins Scanfeld ---------- */
  const lines = () => [...document.querySelectorAll('.cart .ln')];
  const onScanKey = (e) => {
    if (e.target.value || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const rows = lines();
    if (!rows.length) return;
    e.preventDefault();
    const last = flash && document.querySelector(`.cart [data-ln="${flash.id}"]`);
    (last || (e.key === 'ArrowDown' ? rows[0] : rows.at(-1))).focus();
  };
  const lineKey = (e, remove) => {
    if (e.target !== e.currentTarget) return;
    const rows = lines();
    const i = rows.indexOf(e.currentTarget);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = rows[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (n) n.focus();
      else if (e.key === 'ArrowUp') scanRef.current?.focus();
    } else if (e.key === 'Escape') {
      scanRef.current?.focus();
    } else if (remove && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      const n = rows[i + 1] || rows[i - 1];
      remove();
      setTimeout(() => (n?.isConnected ? n.focus() : scanRef.current?.focus()), 0);
    } else if (remove && e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.querySelector('.price-btn')?.click();
    }
  };

  /* ---------- Theke: Startzustand (Suche + heutiger Tag) ---------- */

  /** Barcode im Startfeld: verliehen → Rückgabe dieses Vertrags (Artikel wird zurückgebucht), frei → neuer Verleih */
  const idleArticle = (a, scanned) => {
    if (a.current?.rental_id) {
      nav(`/rueckgabe?vertrag=${a.current.rental_id}${scanned ? `&scan=${encodeURIComponent(a.barcode)}` : ''}`);
      return;
    }
    if (a.status === 'available') {
      addArticle(a);
      focusScan();
      return;
    }
    beep(220, 200);
    toast.warn(`${a.barcode} · ${articleLabel(a) || a.category_name}: ${STATUS[a.status]?.[0] || a.status}`);
  };
  const openNewCustomer = (term) => setNewCustomer(newCustomerFrom(term));

  const modals = (
    <>
      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={allIds}
        onClose={() => { setPicker(null); if (renting) focusScan(); else homeRef.current?.focus(); }}
        onPick={(a) => { addArticle(a, picker.idx); setPicker(null); focusScan(); }}
      />
      <CustomerModal open={!!editCustomer} customer={editCustomer} onClose={() => setEditCustomer(null)} onSaved={(c) => set({ customer: c })} />
      <CustomerModal open={!!newCustomer} customer={newCustomer} onClose={() => setNewCustomer(null)} onSaved={(c) => pickCustomer(c)} />
    </>
  );

  if (!renting) {
    return (
      <div className="theke idle">
        <CounterHome
          inputRef={homeRef}
          onCustomer={(c) => resumeFor((x) => x.customer?.id === c.id) || pickCustomer(c)}
          onReservation={(id) => resumeFor((x) => x.reservation?.id === id) || loadReservation(id).catch(toast.error)}
          onResume={resume}
          onArticle={idleArticle}
          onNewCustomer={openNewCustomer}
          onWithoutBarcode={() => setPicker({ idx: active, cat: '' })}
        />
        {modals}
      </div>
    );
  }

  /* ---------- Theke: Verleih (Kunde gewählt) ---------- */
  const tIdx = Math.min(active, Math.max(0, persons.length - 1));
  const target = persons[tIdx];
  const targetName = target ? target.name || `Person ${tIdx + 1}` : customer ? customerName(customer) : '';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  // gleiche Prüfung wie der Server (Rückgabe nicht vor Ausgabe) – hier nur sichtbar gemacht, statt erst beim Abschließen zu scheitern
  const badPeriod = !!(start && end && end < start);
  const blockReason = !customer ? 'Zuerst einen Kunden wählen' : !items.length ? 'Noch keine Artikel' : badPeriod ? 'Rückgabe liegt vor der Ausgabe – Tage erhöhen' : '';
  const lateStart = new Date(start) > addDays(start, 0, returnHour);
  const catGroups = (() => {
    const g = new Map();
    for (const c of (categories || []).filter((x) => x.active)) {
      const k = c.group_name || 'Weitere';
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(c);
    }
    return [...g];
  })();
  const meta = customer ? [customer.hotel, [customer.zip, customer.city].filter(Boolean).join(' '), customer.phone, customer.customer_no].filter(Boolean) : [];

  return (
    <div className="theke rental">
      <div className="r-main">
        {/* ---------- Kunde + Zeitraum: eine schlanke Leiste ---------- */}
        <header className="cbar surface">
          {customer ? (
            <div className="cbar-who">
              <Avatar name={customerName(customer)} size={44} />
              <div className="cbar-name">
                <b title={customerName(customer)}>{customerName(customer)}</b>
                {customer.blocked ? <span className="pill danger">gesperrt</span> : null}
                {customer.discount_percent > 0 && <span className="pill ok">Stammrabatt {customer.discount_percent} %</span>}
              </div>
              <div className="cbar-acts">
                <button type="button" className="cb-act" onClick={() => setEditCustomer(customer)} title="Kunde bearbeiten"><Pencil size={15} /><span>Bearbeiten</span></button>
                <button type="button" className="cb-act" onClick={() => nav(`/kunden/${customer.id}`)} title="Kundenakte öffnen"><FolderOpen size={15} /><span>Akte</span></button>
                <button type="button" className="cb-act keep" onClick={() => set({ customer: null })} title="Anderen Kunden wählen"><RefreshCw size={15} /><span>Wechseln</span></button>
              </div>
              {/* Meta läuft unter Name und Aktionen über die volle Breite: Unterkunft und Ort zuerst, Kundennummer zuletzt */}
              <div className="cbar-meta" title={meta.join(' · ')}>
                {reservation && <span className="cbar-res">Reservierung {reservation.reservation_no}{meta.length ? <i>·</i> : null}</span>}
                {meta.join('  ·  ')}
              </div>
              {customer.notes && <div className="cbar-note" title={customer.notes}><AlertTriangle size={14} /> <span>{customer.notes}</span></div>}
            </div>
          ) : (
            <div className="cbar-pick">
              <span className="cbar-label">Kunde</span>
              <div className="grow"><CustomerPicker value={null} onChange={pickCustomer} autoFocus={!items.length} /></div>
            </div>
          )}

          <div className="period">
            <div className="stepper" title="Miettage">
              <button type="button" onClick={() => setDays(days - 1)} disabled={days <= minDays} aria-label="Einen Tag weniger"><Minus size={16} /></button>
              <span><b>{days}</b> {days === 1 ? 'Tag' : 'Tage'}</span>
              <button type="button" onClick={() => setDays(days + 1)} aria-label="Einen Tag mehr"><Plus size={16} /></button>
            </div>
            <div className="pop-anchor">
              <button type="button" className={`period-btn ${menu === 'period' ? 'on' : ''} ${badPeriod ? 'warn' : ''}`} onClick={() => setMenu(menu === 'period' ? null : 'period')} title="Ausgabe und Rückgabe ändern">
                <span className="pb-c"><small>Ausgabe</small><b>{dayLabel(start)} {fmtTime(start)}</b></span>
                <ArrowRight size={15} className="pb-arrow" />
                <span className="pb-c"><small>Rückgabe</small><b>{dayLabel(end)} {fmtTime(end)}</b></span>
                <ChevronDown size={15} className="pb-chev" />
              </button>
              <Popover open={menu === 'period'} onClose={closeMenu} align="right" width={400} className="pop-period">
                <div className="pop-title">Mietzeitraum</div>
                <div className="pf"><span>Ausgabe</span><DateTimeField label="Ausgabe" value={start} onChange={(v) => set({ start: v })} /></div>
                <div className="pf"><span>Rückgabe</span><DateTimeField label="Rückgabe" value={end} onChange={(v) => set({ end: v })} /></div>
                <div className="pop-sub">Miettage</div>
                <div className="day-chips">
                  {DAY_BUTTONS.map((n) => (
                    <button key={n} type="button" className={days === n && !badPeriod ? 'active' : ''} disabled={n < minDays} title={n < minDays ? `Ausgabe nach ${returnHour}:00 Uhr – Rückgabe frühestens am Folgetag` : undefined} onClick={() => setDays(n)}>{n}</button>
                  ))}
                </div>
                <div className="pop-info">
                  Rückgabe jeweils bis {returnHour}:00 Uhr – Preise nach Staffel.
                  {lateStart && <> Ausgabe nach {returnHour}:00 Uhr: Rückgabe frühestens am Folgetag, der Ausgabetag zählt mit.</>}
                </div>
                <div className="pop-foot"><span className={badPeriod ? 'warn' : 'muted'}>{badPeriod ? 'Rückgabe liegt vor der Ausgabe' : `${cap(dayLabel(start))} ${fmtTime(start)} bis ${dayLabel(end)} ${fmtTime(end)} · ${days} ${days === 1 ? 'Tag' : 'Tage'}`}</span><button type="button" className="btn btn-soft" onClick={closeMenu}>Fertig</button></div>
              </Popover>
            </div>
          </div>
        </header>

        {/* ---------- Warenkorb, nach Personen ---------- */}
        <section className="cart rent surface">
          <div className="cart-scan">
            <ScanInput ref={scanRef} big onScan={onScan} autoFocus={false} kbd={false} onKeyDown={onScanKey} placeholder={targetName ? `Artikel scannen für ${targetName}` : 'Artikel scannen'}>
              {persons.length > 0 && (
                <span className="scan-for" title="Gescannte Artikel gehen an diese Person">
                  <span>für</span>
                  <select value={tIdx} onChange={(e) => { set({ active: Number(e.target.value) }); focusScan(); }} aria-label="Scan-Ziel: Person">
                    {persons.map((p, i) => <option key={p.key} value={i}>{p.name || `Person ${i + 1}`}</option>)}
                  </select>
                  <ChevronDown size={14} />
                </span>
              )}
            </ScanInput>
            <div className="pop-anchor">
              <button type="button" className={`btn btn-soft btn-lg ${menu === 'cats' ? 'on' : ''}`} onClick={() => setMenu(menu === 'cats' ? null : 'cats')} title="Artikel ohne Barcode nach Kategorie wählen">
                Ohne Barcode <ChevronDown size={16} />
              </button>
              <Popover open={menu === 'cats'} onClose={closeMenu} align="right" className="pop-cats">
                <button type="button" className="menu-row strong" onClick={() => { closeMenu(); setPicker({ idx: tIdx, cat: '' }); }}><Search size={16} /> Alle Artikel durchsuchen <Kbd>F11</Kbd></button>
                <div className="pop-sub">Kategorie wählen – für {targetName || 'die gewählte Person'}</div>
                <div className="cat-cols">
                  {catGroups.map(([g, list]) => (
                    <div key={g} className="cat-grp">
                      <small>{g}</small>
                      {list.map((c) => (
                        <button key={c.id} type="button" className="cat-opt" disabled={!c.available} onClick={() => { closeMenu(); setPicker({ idx: tIdx, cat: c.id }); }}>
                          <CatIcon name={c.name} size={17} />
                          <span>{c.name}</span>
                          <em>{c.available ? `${c.available} frei` : 'keine frei'}</em>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </Popover>
            </div>
          </div>

          {note && (
            <div className={`scan-note ${note.tone}`} role="alert">
              <AlertTriangle size={16} />
              <span className="grow">{note.text}</span>
              {note.action && <button type="button" className="btn btn-sm scan-note-go" onClick={note.action[1]}>{note.action[0]}</button>}
              <button type="button" className="icon-btn" onClick={() => { setNote(null); focusScan(); }} title="Hinweis schließen"><X size={15} /></button>
            </div>
          )}

          <div className="cart-body scroll-fade fade-b">
            {persons.map((p, idx) => (
              <PersonSection
                key={p.key}
                p={p}
                idx={idx}
                on={idx === tIdx}
                canRemove={persons.length > 1}
                flash={flash}
                editing={editKey === p.key}
                setEditing={(v) => { setEditKey(v ? p.key : null); if (!v) focusScan(); }}
                activate={() => active !== idx && set({ active: idx })}
                update={(patch) => updatePerson(idx, patch)}
                remove={() => removePerson(idx)}
                removeItem={(id) => removeItem(idx, id)}
                priceOf={priceOf}
                pickWanted={(cat) => setPicker({ idx, cat })}
                lineKey={lineKey}
              />
            ))}
            {customer && (
              <button type="button" className="add-person" onClick={addPerson} title="Person hinzufügen (F10)">
                <UserPlus size={17} /> Person hinzufügen <Kbd>F10</Kbd>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* ---------- Kasse ---------- */}
      <aside className="checkout surface">
        <div className="co-top">
          <span className="co-label">Zu zahlen</span>
          <div className={`co-amount ${toPay > 0 ? '' : 'zero'}`}>{fmtMoney(toPay)}</div>
          <span className="co-meta">{items.length} Artikel · {days} {days === 1 ? 'Tag' : 'Tage'}{persons.length > 1 ? ` · ${persons.length} Personen` : ''}</span>
        </div>

        <div className="co-body scroll-fade">
          <div className="co-rows">
            <div className="co-row"><span>Miete</span><b>{fmtMoney(subtotal)}</b></div>
            <div className="co-row">
              <span>Rabatt</span>
              <span className="co-pct"><Input type="number" min="0" max="100" value={discount} onChange={(e) => set({ discount: e.target.value })} aria-label="Rabatt in Prozent" /> %</span>
              <b className={discountAmt > 0 ? '' : 'dim'}>{discountAmt > 0 ? `− ${fmtMoney(discountAmt)}` : '–'}</b>
            </div>
            <label className="co-row clickable-row">
              <span>Bruchschutz <small>{settings.insurance_percent || 0} %</small></span>
              <span className="switch"><input type="checkbox" checked={insurance} onChange={(e) => set({ insurance: e.target.checked })} /><i /></span>
              <b className={insurance ? '' : 'dim'}>{insurance ? fmtMoney(insuranceFee) : '–'}</b>
            </label>
            {prepaid > 0 && <div className="co-row"><span>Anzahlung</span><b className="ok">− {fmtMoney(prepaid)}</b></div>}
            {(prepaid > 0 || discountAmt > 0 || insurance) && <div className="co-row total"><span>Gesamt</span><b>{fmtMoney(total)}</b></div>}
          </div>

          <div className="co-sec">
            <div className="co-sec-l">Zahlart</div>
            <PayMethodPicker value={pay.method} onChange={(m) => set({ pay: { method: m, amount: null, given: '' } })} withLater />
            {pay.method !== 'later' && (
              <label className="co-field">
                <span>Jetzt bezahlt</span>
                <MoneyInput value={pay.amount ?? fmtNum(toPay)} onChange={(v) => set({ pay: { ...pay, amount: v } })} />
              </label>
            )}
            {pay.method === 'bar' && (
              <>
                <label className="co-field"><span>Gegeben</span><MoneyInput value={pay.given} placeholder="Betrag" onChange={(v) => set({ pay: { ...pay, given: v } })} /></label>
                <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
              </>
            )}
          </div>

          <div className="co-sec">
            {/* Kaution: Überschrift wie „Zahlart“, Betrag und Art nebeneinander in voller Breite */}
            <label className="co-depl">
              <span className="co-sec-l">Kaution</span>
              <span className="co-dep">
                <MoneyInput value={deposit.amount} placeholder="Betrag" ariaLabel="Kaution Betrag" onChange={(v) => set({ deposit: { ...deposit, amount: v } })} />
                <span className="sel-l">
                  <span aria-hidden="true">Art</span>
                  <select className="input" value={deposit.type} onChange={(e) => set({ deposit: { ...deposit, type: e.target.value } })} aria-label="Art der Kaution">
                    <option value="">wählen</option>
                    {DEPOSIT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </span>
              </span>
              {!deposit.amount && depositSuggestion > 0 && (
                <button type="button" className="co-sugg" onClick={(e) => { e.preventDefault(); set({ deposit: { ...deposit, amount: fmtNum(depositSuggestion) } }); }} title="Summe der Kautionen der gewählten Kategorien">
                  Vorschlag {fmtMoney(depositSuggestion)} übernehmen
                </button>
              )}
            </label>
            {notes || notesOpen ? (
              <label className="co-field"><span>Notiz</span><Input value={notes} autoFocus={notesOpen && !notes} placeholder="zum Vertrag" onChange={(e) => set({ notes: e.target.value })} /></label>
            ) : (
              <button type="button" className="co-add" onClick={() => setNotesOpen(true)}><Plus size={14} /> Notiz zum Vertrag</button>
            )}
          </div>

          {pay.method !== 'later' && payAmount < toPay - 0.009 && (
            <div className="co-notes"><div className="note">Offen bei Rückgabe: {fmtMoney(toPay - payAmount)}</div></div>
          )}
        </div>

        <div className="co-foot">
          <button type="button" className="btn-cta" disabled={!!blockReason || busy} onClick={submit} aria-busy={busy || undefined}>
            <span>{busy ? 'Speichere …' : 'Abschließen & Drucken'}</span><kbd>F9</kbd>
          </button>
          {/* Grund bzw. Hinweis direkt unter dem Knopf: sperrend (Grund) oder nur zur Beachtung (Reservierung, Z-Wert) */}
          {blockReason ? (
            <div className={`cta-reason ${badPeriod && customer && items.length ? 'warn' : ''}`}>{blockReason}</div>
          ) : (
            <>
              {openWanted > 0 && <div className="cta-reason warn">{openWanted} {openWanted === 1 ? 'reservierter Artikel' : 'reservierte Artikel'} noch nicht gescannt</div>}
              {dinMissing.length > 0 && <div className="cta-reason warn" title="Abschließen fragt nach – Z-Wert in der Personenzeile ergänzen"><AlertTriangle size={14} /> Z-Wert fehlt: {dinMissing.map((p) => p.name || 'Person').join(', ')}</div>}
            </>
          )}
          <div className="co-links">
            <button type="button" className="link-quiet" onClick={park} title="Zur Seite legen – auf der Theke unter „In Arbeit“ fortsetzen">Parken</button>
            <button type="button" className="link-quiet" onClick={() => reset()}>Verwerfen <kbd>F12</kbd></button>
          </div>
        </div>
      </aside>

      {modals}
    </div>
  );
}

/** Betragsfeld mit Komma („361,00“) – beim Verlassen sauber formatiert */
function MoneyInput({ value, onChange, placeholder, ariaLabel }) {
  return (
    <span className="money-in">
      <i>€</i>
      <Input
        type="text"
        inputMode="decimal"
        value={value ?? ''}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => {
          // nur echte Eingaben umformatieren – ein unverändert verlassenes Vorgabefeld folgt weiter dem Betrag
          const t = e.target.value.trim();
          if (t && fmtNum(parseNum(t)) !== t) onChange(fmtNum(parseNum(t)));
        }}
      />
    </span>
  );
}

/** Eine Person mit ihren Artikeln – Maße als eine Zeile, Bearbeiten aufgeklappt darunter */
function PersonSection({ p, idx, on, canRemove, flash, editing, setEditing, activate, update, remove, removeItem, priceOf, pickWanted, lineKey }) {
  const d = dinOf(p);
  const needs = p.items.some((i) => i.needs_din);
  const type = TYPES.find(([v]) => v === String(p.skier_type));
  const parts = [
    p.birth_year && `Jg. ${p.birth_year}`,
    p.height_cm && `${p.height_cm} cm`,
    p.weight_kg && `${p.weight_kg} kg`,
    p.shoe_size && `Schuh ${String(p.shoe_size).replace('.', ',')}`,
    p.sole_length_mm && `Sohle ${p.sole_length_mm}`,
    (p.height_cm || p.weight_kg || p.sole_length_mm) && type && `Typ ${type[1]}`
  ].filter(Boolean);
  const sum = p.items.reduce((t, it) => t + priceOf(it), 0);

  return (
    <section className={`per ${on ? 'on' : ''}`} onMouseDown={activate}>
      <header className="per-head">
        <input
          className="per-name"
          value={p.name}
          placeholder={`Person ${idx + 1}`}
          onChange={(e) => update({ name: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setEditing(true); } }}
          aria-label="Name der Person"
        />
        <div className="per-meta">
          <button type="button" className={`measures ${parts.length ? '' : 'is-empty'} ${editing ? 'on' : ''}`} onClick={() => setEditing(!editing)} aria-expanded={editing} title="Maße und Bindung bearbeiten">
            <span>{parts.length ? parts.join(' · ') : 'Maße eingeben'}</span> <Pencil size={13} />
          </button>
          {d.din != null ? (
            <button type="button" className="zchip" onClick={() => setEditing(true)} title={`Z-Wert (Bindungseinstellung)${d.code ? ` · Code ${d.code}` : ''}`}>Z {fmtDin(d.din)}</button>
          ) : needs ? (
            <button type="button" className="zchip missing" onClick={() => setEditing(true)} title="Für den Z-Wert Gewicht und Sohlenlänge eingeben">Z-Wert fehlt</button>
          ) : null}
        </div>
        <span className="per-sum">{p.items.length ? fmtMoney(sum) : ''}</span>
        {canRemove ? <button type="button" className="icon-btn per-x" title="Person entfernen" onClick={(e) => { e.stopPropagation(); remove(); }}><X size={16} /></button> : <span />}
      </header>

      {editing && <MeasureRow p={p} d={d} update={update} close={() => setEditing(false)} />}

      <div className="per-items">
        {p.items.map((it) => {
          const size = [it.length_cm && `${it.length_cm} cm`, it.size].filter(Boolean).join(' · ');
          const model = [it.brand, it.model].filter(Boolean).join(' ');
          const overridden = it.price_override != null && it.price_override !== '';
          const del = () => removeItem(it.id);
          return (
            <div key={it.id} className="ln" data-ln={it.id} tabIndex={0} onKeyDown={(e) => lineKey(e, del)}>
              {flash?.id === it.id && <i className="ln-flash" key={flash.n} />}
              <CatIcon name={it.category_name} />
              <span className="ln-cat">{it.category_name}</span>
              <span className="ln-art"><b>{model || it.category_name}</b>{size && <span className="ln-size"> · {size}</span>}</span>
              <span className="ln-code">{it.barcode}</span>
              <PriceEdit
                value={priceOf(it)}
                overridden={overridden}
                onChange={(v) => update({ items: p.items.map((y) => (y.id === it.id ? { ...y, price_override: v } : y)) })}
              />
              <button type="button" className="icon-btn ln-x" tabIndex={-1} title="Position entfernen (Entf)" onClick={del}><X size={15} /></button>
            </div>
          );
        })}
        {p.wanted.map((w, i) => (
          <button key={`w${i}`} type="button" className="ln wanted" onClick={() => pickWanted(w.category_id)} onKeyDown={(e) => lineKey(e)} title="Reserviert – passenden Artikel scannen oder hier aus der Liste wählen">
            <CatIcon name={w.category_name} />
            <span className="ln-cat">{w.category_name}</span>
            <span className="ln-art">noch scannen</span>
            <span className="ln-pick">wählen</span>
          </button>
        ))}
        {!p.items.length && !p.wanted.length && (
          <div className="per-empty"><ScanLine size={16} /> {on ? 'Artikel scannen – sie erscheinen hier' : 'Hier klicken, dann Artikel scannen'}</div>
        )}
      </div>
    </section>
  );
}

/**
 * Maße & Bindung als aufgeklappte Zeile unter der Person: alle Felder in einer Reihe, Einheit im Feld.
 * Enter springt ins nächste Feld, im letzten schließt es; Esc schließt.
 */
function MeasureRow({ p, d, update, close }) {
  const f = (k) => ({ value: p[k] ?? '', onChange: (e) => update({ [k]: e.target.value }) });
  const cur = TYPES.some(([v]) => v === String(p.skier_type)) ? String(p.skier_type) : TYPES[0][0];
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    // Enter auf „von Hand“/„Fertig“ löst den Knopf selbst aus
    if (e.key !== 'Enter' || (e.target.tagName === 'BUTTON' && e.target.getAttribute('role') !== 'radio')) return;
    e.preventDefault();
    const els = [...e.currentTarget.querySelectorAll('input, [role=radio][tabindex="0"]')];
    const i = els.indexOf(e.target);
    if (i < 0 || i === els.length - 1) close();
    else els[i + 1].focus();
  };
  const onTypeKey = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = TYPES.findIndex(([v]) => v === cur);
    const n = TYPES[Math.max(0, Math.min(TYPES.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))];
    const group = e.currentTarget;
    update({ skier_type: n[0] });
    setTimeout(() => group.querySelector('[tabindex="0"]')?.focus(), 0);
  };
  const unit = (k, label, u, extra = {}) => (
    <label className="me-f">
      <span>{label}</span>
      <span className="unit-in"><Input type="number" aria-label={`${label} in ${u}`} {...extra} {...f(k)} /><i>{u}</i></span>
    </label>
  );
  return (
    <div className="me-row" onKeyDown={onKey}>
      <label className="me-f"><span>Jahrgang</span><Input type="number" autoFocus aria-label="Jahrgang" placeholder="z.B. 1985" {...f('birth_year')} /></label>
      {unit('height_cm', 'Größe', 'cm')}
      {unit('weight_kg', 'Gewicht', 'kg')}
      {unit('shoe_size', 'Schuh', 'EU', { step: '0.5' })}
      {unit('sole_length_mm', 'Sohle', 'mm')}
      <div className="me-f">
        <span>Fahrkönnen</span>
        <div className="seg-type" role="radiogroup" aria-label="Fahrkönnen" onKeyDown={onTypeKey}>
          {TYPES.map(([v, l, t]) => (
            <button key={v} type="button" role="radio" aria-checked={cur === v} tabIndex={cur === v ? 0 : -1} className={cur === v ? 'active' : ''} title={t} onClick={() => update({ skier_type: v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="me-f me-z">
        <span>Z-Wert{!p.din_manual && d.code ? <em> · Code {d.code}</em> : null}</span>
        <div className="me-zv">
          {p.din_manual ? (
            <Input type="number" step="0.25" aria-label="Z-Wert von Hand" value={p.din ?? ''} onChange={(e) => update({ din: e.target.value })} className="me-din" />
          ) : (
            <b className={d.din == null ? 'none' : ''} title={d.din == null ? 'Gewicht und Sohlenlänge eingeben' : 'nach ISO 11088 – vom Techniker prüfen'}>{d.din == null ? '–' : fmtDin(d.din)}</b>
          )}
          <button type="button" className="me-hand" onClick={() => update({ din_manual: !p.din_manual, din: d.din })}>{p.din_manual ? 'automatisch' : 'von Hand'}</button>
        </div>
      </div>
      <button type="button" className="btn btn-soft me-done" onClick={close}>Fertig</button>
    </div>
  );
}

/** Preis anzeigen, per Klick (oder Enter auf der Zeile) änderbar */
function PriceEdit({ value, overridden, onChange }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  const ref = useRef(null);
  const closed = useRef(false); // Enter/Esc schließen genau einmal – das folgende Blur ändert nichts mehr
  /** Bearbeiten beenden: apply = Preis übernehmen, back = Fokus zurück auf die Zeile (Tastatur) */
  const finish = (apply, back) => {
    if (closed.current) return;
    closed.current = true;
    const row = ref.current?.closest('.ln');
    if (apply) onChange(v.trim() === '' ? null : String(parseNum(v)));
    setEdit(false);
    if (back) setTimeout(() => row?.focus(), 0);
  };
  if (edit) {
    return (
      <form ref={ref} onSubmit={(e) => { e.preventDefault(); finish(true, true); }} className="ln-price">
        <Input
          autoFocus
          inputMode="decimal"
          aria-label="Preis"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={() => finish(true, false)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); finish(false, true); } }}
          className="price-input"
        />
      </form>
    );
  }
  return (
    <button type="button" tabIndex={-1} className={`ln-price price-btn ${overridden ? 'manual' : ''}`} title={overridden ? 'Preis von Hand geändert – klicken zum Ändern (Enter)' : 'Preis ändern (Enter)'} onClick={(e) => { e.stopPropagation(); closed.current = false; setV(overridden ? String(value).replace('.', ',') : ''); setEdit(true); }}>
      {fmtMoney(value)}
    </button>
  );
}
