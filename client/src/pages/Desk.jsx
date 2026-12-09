/**
 * Hauptbildschirm „Theke“ im EasyRent-Aufbau (SPEC §13.2 Schritt 4) – vorerst unter der Testroute /theke-neu, nicht in der
 * Navigation. Nur Komposition: Entwurf und Abläufe liegen in useRentalDraft, Kassieren in desk/useCheckout, Entscheidungen
 * des Scanfelds in desk/scanRouter (rein). Aufbau von oben nach unten (DESIGN §1.1): Werkzeugleiste → Formularband +
 * Schnellknöpfe → Positionsraster (bzw. „Heute an der Theke“) → Unterleiste mit Scanfeld → Statuszeile.
 *
 * Stand Schritt 4: Kunde nur lesend, nur Entwurfszeilen (keine Altverträge), Kassieren nur für den neuen Verleih.
 * Scanfeld: R1 Kunden-Code, R2 Vertragsnummer, R3 Reservierungsnummer, R4 Artikel (Fall f frei / g nicht verleihbar;
 * verliehene Artikel zeigen vorerst den Hinweis „Rückgabe öffnen“), R5 Textsuche (UniSearch, Liste über dem Feld).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLiveStatus } from '../lib/live.jsx';
import { useApi } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtTime, fmtDin, customerName, articleLabel, DATE_HINT } from '../lib/format.js';
import { isoDay, toDate } from '../lib/when.js';
import { dinOf, oddOf, poleLength, dayLabel, dirtyReasons, hasArticle } from '../lib/rental/model.js';
import { useRentalDraft, freshCustomer } from '../lib/rental/useRentalDraft.jsx';
import { useScanRouting, useScanCapture, OVERLAY } from '../lib/rental/useScanRouting.js';
import { beep, useToast, useConfirm, Popover } from '../components/ui.jsx';
import { useUniSearch, newCustomerFrom, lookupBarcode, LIMITS_LOW } from '../components/UniSearch.jsx';
import CustomerModal from '../components/CustomerModal.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';
import { DateTimeField } from '../components/ListKit.jsx';
import { openPrint } from './RentalDetail.jsx';
import { classify, exactCustomer, exactContract, exactReservation, decideArticle } from '../desk/scanRouter.js';
import { useCheckout } from '../desk/useCheckout.js';
import { NOTHING } from '../desk/checkout.js';
import DeskToolbar from '../desk/components/DeskToolbar.jsx';
import FormBand from '../desk/components/FormBand.jsx';
import QuickTiles from '../desk/components/QuickTiles.jsx';
import PositionsGrid, { draftRows } from '../desk/components/PositionsGrid.jsx';
import TodayPanel from '../desk/components/TodayPanel.jsx';
import BottomStrip, { ScanBox, StatusLine } from '../desk/components/BottomStrip.jsx';
import CheckoutPanel from '../desk/components/CheckoutPanel.jsx';

const DAY_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 10, 14];
const RES_OPEN = ['open', 'confirmed'];
const RES_STATE = { cancelled: 'storniert', no_show: 'nicht erschienen', picked_up: 'abgeholt' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const short = (v) => toDate(v).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' });
/** zuletzt an diesem Platz gespeicherter Vertrag (Verleihschein/Duplikat/Rechnung im Leerzustand) – überlebt Seitenwechsel */
let lastSavedRental = null;

/** Preisliste zum Ausgabetag (SPEC §1.4): gültig am Tag, die jüngste zuerst; sonst die aktive bzw. die Standardliste */
function priceListFor(data, start) {
  const lists = (data?.lists || []).filter((l) => l.active !== 0);
  const day = String(start || '').slice(0, 10);
  const valid = lists.filter((l) => (!l.valid_from || l.valid_from.slice(0, 10) <= day) && (!l.valid_to || l.valid_to.slice(0, 10) >= day) && (l.valid_from || l.valid_to));
  valid.sort((a, b) => String(b.valid_from).localeCompare(String(a.valid_from)));
  return valid[0] || lists.find((l) => l.id === data?.active) || lists.find((l) => l.is_default) || null;
}

export default function Desk() {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  const { user, settings } = useAuth();
  const { connected } = useLiveStatus() || {};
  const scanRef = useRef(null);
  const [term, setTerm] = useState('');
  const [force, setForce] = useState(false); // Artikel-Code ohne Treffer (404) → als Text suchen
  const [pending, setPending] = useState(0); // Scans in der Warteschlange
  const [status, setStatus] = useState(null); // Ergebniszeile neben „Scan“: { tone: 'ok'|'bad', text }
  const [sel, setSel] = useState(null); // gewählte Rasterzeile (key)
  const [priceEdit, setPriceEdit] = useState(null); // Artikel-ID mit offenem Preisfeld
  const [picker, setPicker] = useState(null); // Ohne Barcode: { idx, cat }
  const [newCustomer, setNewCustomer] = useState(null);
  const [menu, setMenu] = useState(null); // 'period'
  const [lastSaved, setLastSaved] = useState(lastSavedRental);

  const { focusScan, backToScan } = useScanRouting({ scanRef, rowSelector: '.dk-row' });
  const closeMenu = () => {
    setMenu(null);
    backToScan();
  };

  const d = useRentalDraft({
    resumeId: loc.state?.resume,
    focusScan,
    onClearUi: () => {
      setMenu(null);
      setSel(null);
      setPriceEdit(null);
    },
    focusNewPerson: () => setTimeout(() => document.querySelector('.dk [aria-label="Name der Person"]')?.focus(), 60)
  });
  // neuester Stand für asynchrone Abläufe (Rückfragen, Scan-Warteschlange)
  const dRef = useRef(d);
  dRef.current = d;
  const { s, totals, days, minDays, returnHour, categories } = d;
  const { customer, persons, active, start, end } = s;
  const idle = !d.renting;
  const items = totals.items;
  const tIdx = Math.min(active, Math.max(0, persons.length - 1));
  const target = persons[tIdx];

  const say = (tone, text) => setStatus({ tone, text, at: Date.now() });

  /* ---------------- Daten für Kacheln und Statuszeile ---------------- */
  const today = isoDay(new Date());
  const { data: resv } = useApi('/reservations', { to: today }, ['reservations']);
  const { data: openRentals } = useApi('/rentals', { filter: 'open', limit: 1000 }, ['rentals']);
  const { data: priceLists } = useApi('/price-lists', null, ['settings']);
  const { data: branches } = useApi('/branches', null, []);
  const priceList = priceListFor(priceLists, start)?.name || '';
  const branch = (branches || []).find((b) => b.id === user?.branch_id)?.name || '';
  let station = '';
  try {
    station = localStorage.getItem('alpinrent.station') || '';
  } catch {
    /* ohne Speicher */
  }
  const resToday = useMemo(() => {
    const now = new Date();
    const list = (resv || []).filter((r) => RES_OPEN.includes(r.status) && r.start_at.slice(0, 10) <= today);
    return { n: list.length, late: list.filter((r) => toDate(r.start_at) < now).length };
  }, [resv, today]);
  const retToday = useMemo(() => {
    const now = new Date();
    const list = (openRentals || []).filter((r) => r.end_at.slice(0, 10) <= today);
    const over = list.filter((r) => toDate(r.end_at) < now).length;
    return { due: list.length - over, over };
  }, [openRentals, today]);

  /* ---------------- Suche (R5) über dem Scanfeld ---------------- */
  const kind = classify(term).kind;
  const uniTerm = force || kind === 'text' ? term.trim() : '';
  const uni = useUniSearch(uniTerm, LIMITS_LOW);
  const uniRef = useRef(uni);
  uniRef.current = uni;
  const clearTerm = () => {
    setTerm('');
    setForce(false);
    uni.reset();
  };
  const exec = async (go) => {
    if (!go) return;
    if (go.expand) return uni.expand(go.expand);
    clearTerm();
    if (go.path) return nav(go.path);
    if (go.customer) return switchCustomer(go.customer);
    if (go.reservation) return takeOverReservation(go.reservation);
    if (go.create != null) return setNewCustomer(newCustomerFrom(go.create));
    if (go.article) {
      try {
        const a = await lookupBarcode(go.article.barcode);
        if (a) routeArticle(a);
      } catch (e) {
        toast.error(e);
      }
    }
  };
  // Artikel-Code ohne Treffer: nach dem Umschalten auf Textsuche einmal Enter auslösen (Meldung „Kein Artikel …“ + Liste)
  const searchAfter = useRef(false);
  useEffect(() => {
    if (!searchAfter.current || !uniTerm) return;
    searchAfter.current = false;
    uniRef.current.submit({ exec, onCode: routeArticle, codeChecked: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniTerm]);

  /* ---------------- Kunde wechseln / schließen (SPEC §1.2) ---------------- */
  /** Kunde laden – ist ein anderer Vorgang offen, erst fragen (Parken und wechseln / Positionen mitnehmen / Zurück) */
  const switchCustomer = async (c) => {
    const D = dRef.current;
    const cur = D.sRef.current;
    if (cur.customer?.id === c.id) {
      say('ok', 'Kunde ist schon geladen');
      focusScan();
      return true;
    }
    if (cur.customer) {
      const reasons = dirtyReasons(cur);
      if (reasons.length) {
        const take = cur.persons.some((p) => p.items.length) && !cur.reservation;
        const v = await confirm({
          title: `Vorgang für ${customerName(cur.customer)} offen`,
          message: `${reasons.map((r) => r.text).join(' · ')}. Der Vorgang bleibt unter „In Arbeit“, wenn Sie parken.`,
          ok: 'Parken und wechseln',
          ...(take && { alt: 'Positionen mitnehmen' }),
          cancel: 'Zurück'
        });
        if (!v) {
          focusScan();
          return false;
        }
        if (v === 'alt') {
          await D.pickCustomer(c);
          say('ok', `${c.customer_no || ''} ${customerName(c)} geladen – Positionen mitgenommen`.trim());
          return true;
        }
        D.park();
      } else {
        await D.reset(false);
      }
      await tick();
      await tick();
    }
    const D2 = dRef.current;
    if (!D2.resumeFor((x) => x.customer?.id === c.id)) await D2.pickCustomer(c);
    say('ok', `${c.customer_no || ''} ${customerName(c)} geladen`.trim());
    focusScan();
    return true;
  };

  /** F12 / Esc im leeren Scanfeld / Kachel „Schließen“ / „Kunde schließen“ */
  const closeFlow = async () => {
    const D = dRef.current;
    const reasons = dirtyReasons(D.sRef.current);
    if (reasons.length) {
      const v = await confirm({
        title: 'Verleih verwerfen?',
        message: `${reasons.map((r) => r.text).join(' · ')} – geht beim Verwerfen verloren. Parken legt den Vorgang unter „In Arbeit“.`,
        ok: 'Verwerfen',
        alt: 'Parken',
        cancel: 'Zurück',
        danger: true
      });
      if (v === true) await D.reset(false);
      else if (v === 'alt') D.park();
      else return focusScan();
    } else if (D.renting) {
      await D.reset(false);
    }
    clearTerm();
    setStatus(null);
    focusScan();
  };

  /** Reservierung übernehmen (R3, „Ausgeben“ in der Heute-Liste, Trefferliste) */
  const takeOverReservation = async (rid, known) => {
    const D = dRef.current;
    const cur = D.sRef.current;
    if (cur.reservation?.id === rid) {
      say('ok', 'Reservierung ist schon geladen');
      return focusScan();
    }
    let r = known;
    if (!r) {
      try {
        r = await api.get(`/reservations/${rid}`);
      } catch (e) {
        return toast.error(e);
      }
    }
    const owner = r.customer_id ?? r.customer?.id;
    if (cur.customer && cur.customer.id !== owner && dirtyReasons(cur).length) {
      const v = await confirm({
        title: `Vorgang für ${customerName(cur.customer)} offen`,
        message: `${dirtyReasons(cur).map((x) => x.text).join(' · ')}. Der Vorgang bleibt unter „In Arbeit“, wenn Sie parken.`,
        ok: 'Parken und wechseln',
        cancel: 'Zurück'
      });
      if (!v) return focusScan();
      D.park();
      await tick();
      await tick();
      const D2 = dRef.current;
      if (!D2.resumeFor((x) => x.reservation?.id === rid)) await D2.loadReservation(rid).catch(toast.error);
    } else if (cur.customer && cur.customer.id !== owner) {
      await D.reset(false);
      await tick();
      await tick();
      const D2 = dRef.current;
      if (!D2.resumeFor((x) => x.reservation?.id === rid)) await D2.loadReservation(rid).catch(toast.error);
    } else {
      await D.takeOver(rid);
    }
    say('ok', `${r.reservation_no || 'Reservierung'} übernommen`);
    focusScan();
  };

  /* ---------------- Scan-Router R1–R5 ---------------- */
  /** R4: Artikel nach Fall f (frei) bzw. g (nicht verleihbar); verliehen → vorerst Hinweis „Rückgabe öffnen“ (Schritt 6) */
  const routeArticle = (a, idx) => {
    const D = dRef.current;
    const cur = D.sRef.current;
    const label = [a.brand, a.model].filter(Boolean).join(' ') || articleLabel(a) || a.category_name;
    if (a.current) {
      D.addArticle(a, idx);
      say('bad', `${a.barcode} ist verliehen (${a.current.contract_no})`);
      return;
    }
    if (hasArticle(cur, a.id)) {
      D.addArticle(a, idx);
      say('bad', `${a.barcode} ist schon erfasst`);
      return;
    }
    const dec = decideArticle(a, { customerId: cur.customer?.id ?? null, blocked: !!cur.customer?.blocked });
    if (dec.case === 'f' && dec.blocked) {
      beep(220, 200);
      D.setNote({ tone: 'danger', text: 'Kunde ist gesperrt – kein neuer Verleih' });
      say('bad', 'Kunde ist gesperrt – kein neuer Verleih');
      return;
    }
    if (dec.case === 'f') {
      const i = idx ?? Math.min(cur.active, Math.max(0, cur.persons.length - 1));
      const who = cur.persons[i]?.name || (cur.persons[i]?.is_customer && cur.customer ? cur.customer.first_name || customerName(cur.customer) : '') || `Person ${i + 1}`;
      D.addArticle(a, idx);
      say('ok', `${a.barcode} ${label} → ${who} (neu)`);
      return;
    }
    beep(220, 200);
    D.setNote({ tone: 'warn', text: <><b>{a.barcode}</b> · {label} ist nicht verfügbar: {dec.statusText}</> });
    say('bad', `${a.barcode} nicht verfügbar: ${dec.statusText}`);
  };

  const route = async ({ kind: k, code }, idx) => {
    const D = dRef.current;
    if (k === 'customer') {
      const list = await api.get('/customers', { q: code, limit: 5 });
      const hit = exactCustomer(list, code);
      if (!hit) {
        beep(220, 200);
        D.setNote({ tone: 'danger', text: <>Kunde <b>{code}</b> nicht gefunden</> });
        return say('bad', `Kunde ${code} nicht gefunden`);
      }
      const c = await freshCustomer(hit.id).catch(() => hit);
      return switchCustomer(c);
    }
    if (k === 'contract') {
      const list = await api.get('/rentals', { q: code, limit: 5 });
      const r = exactContract(list, code);
      if (!r) {
        beep(220, 200);
        D.setNote({ tone: 'danger', text: <>Vertrag <b>{code}</b> nicht gefunden</> });
        return say('bad', `Vertrag ${code} nicht gefunden`);
      }
      const same = D.sRef.current.customer?.id === r.customer_id;
      if (!same) {
        const c = await freshCustomer(r.customer_id);
        if (!(await switchCustomer(c))) return;
        await tick();
      }
      const open = r.status === 'active' || r.status === 'partial' || r.status === 'open';
      dRef.current.setNote(
        r.status === 'cancelled'
          ? { tone: 'warn', text: <>Vertrag <b>{code}</b> ist storniert.</> }
          : { tone: 'info', text: <>Vertrag <b>{code}</b>{open ? ' – Rückgabe am Platz folgt; bis dahin über die Rückgabe.' : ' ist abgeschlossen.'}</>, action: open ? ['Rückgabe öffnen', () => nav(`/rueckgabe?vertrag=${r.id}`)] : ['Vertrag öffnen', () => nav(`/vertraege/${r.id}`)] }
      );
      return say('ok', same ? 'Kunde ist schon geladen' : `${code} · ${customerName(r)} geladen`);
    }
    if (k === 'reservation') {
      const list = await api.get('/reservations', { q: code, all: 1 });
      const r = exactReservation(list, code);
      if (!r) {
        beep(220, 200);
        D.setNote({ tone: 'danger', text: <>Reservierung <b>{code}</b> nicht gefunden</> });
        return say('bad', `Reservierung ${code} nicht gefunden`);
      }
      if (RES_OPEN.includes(r.status)) return takeOverReservation(r.id, null);
      beep(220, 200);
      const text = r.status === 'picked_up' ? `Reservierung ${code} wurde bereits abgeholt` : `Reservierung ${code} ist ${RES_STATE[r.status] || r.status}`;
      D.setNote({ tone: 'warn', text });
      return say('bad', text);
    }
    if (k === 'article') {
      const a = await lookupBarcode(code);
      if (a) return routeArticle(a, idx);
      // R5: kein Artikel – als Text suchen (Trefferliste über dem Feld)
      searchAfter.current = true;
      setTerm(code);
      setForce(true);
      return say('bad', `Kein Artikel mit Barcode „${code}“`);
    }
  };

  /** Warteschlange: Scans laufen streng nacheinander (zweiter Scan wartet auf die Antwort des ersten) */
  const queue = useRef(Promise.resolve());
  const enqueue = (k, idx) => {
    setPending((n) => n + 1);
    queue.current = queue.current
      .then(() => route(k, idx))
      .catch((e) => {
        beep(220, 200);
        toast.error(e);
      })
      .finally(() => setPending((n) => n - 1));
  };
  /** Code aus einem Feld (Auswahlliste, Personenfeld): wie im Scanfeld, Artikel gehen an die Person idx */
  const routeCode = (code, idx) => {
    const k = classify(code);
    if (k.kind === 'empty') return;
    if (k.kind === 'text') {
      setTerm(k.code);
      return focusScan();
    }
    enqueue(k, idx);
  };

  const submitScan = () => {
    const k = classify(term);
    if (k.kind === 'empty') return;
    if (uni.moved || k.kind === 'text') {
      uni.submit({ exec, onCode: routeArticle, codeChecked: true });
      return;
    }
    clearTerm();
    enqueue(k);
  };

  /** Pfeil ↓ aus dem leeren Scanfeld: in die Heute-Liste bzw. ins Raster (zuletzt gescannte Zeile) */
  const intoRows = (e) => {
    if (term || !['ArrowDown', 'ArrowUp'].includes(e.key)) return false;
    if (idle) {
      const b = [...document.querySelectorAll('.dk-today-list .td-act')];
      if (!b.length) return false;
      e.preventDefault();
      (e.key === 'ArrowDown' ? b[0] : b.at(-1)).focus();
      return true;
    }
    const rows = [...document.querySelectorAll('.dk-grid .dk-row')];
    if (!rows.length) return false;
    e.preventDefault();
    const fl = d.flash && document.querySelector(`.dk-grid [data-row="n${d.flash.id}"]`);
    const el = fl || (e.key === 'ArrowDown' ? rows[0] : rows.at(-1));
    setSel(el.dataset.row);
    el.focus();
    return true;
  };
  const onScanKey = (e) => {
    if (uni.showing && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && uni.move(e.key === 'ArrowDown' ? 1 : -1)) return e.preventDefault();
    if (intoRows(e)) return;
    if (e.key === 'Enter' && e.shiftKey && uni.showing) {
      e.preventDefault();
      uni.submit({ exec, onCode: routeArticle, alt: true, codeChecked: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (term) clearTerm();
      else closeFlow();
    }
  };

  useScanCapture({ scanRef, enabled: true, onScan: (code) => routeCode(code), onType: () => setMenu(null), focusScan });

  /* ---------------- Kassieren (nur neuer Verleih) ---------------- */
  const co = useCheckout({
    draft: d,
    focusScan,
    onDone: (r) => {
      lastSavedRental = { id: r.rentalId, no: r.contractNo };
      setLastSaved(lastSavedRental);
      setStatus({ tone: 'ok', text: `${r.contractNo} gespeichert` });
      focusScan();
    }
  });
  const ctaReason = !items.length ? NOTHING : d.blockReason;
  const openCheckout = () => {
    if (!items.length) {
      toast.info(NOTHING);
      return focusScan();
    }
    if (d.blockReason) {
      toast.warn(d.blockReason);
      return focusScan();
    }
    co.open();
  };

  /* ---------------- Personen, Tage, Rabatt ---------------- */
  const addPerson = () => (customer ? d.addPerson() : toast.info('Zuerst einen Kunden laden'));
  const openPicker = (cat = '', idx = tIdx) => setPicker({ idx, cat });
  const onDays = (n, typing) => {
    d.setDays(n);
    d.set({ daysSet: true });
    if (!typing) backToScan();
  };
  const onDiscount = (v) => d.set({ discount: v, discountSet: true });

  // Strg+↑/↓: vorherige/nächste Person (nicht in Dialogen)
  useEffect(() => {
    const h = (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || document.querySelector(OVERLAY)) return;
      const D = dRef.current;
      const n = D.sRef.current.persons.length;
      if (n < 2) return;
      e.preventDefault();
      const a = Math.min(D.sRef.current.active, n - 1);
      D.set({ active: Math.max(0, Math.min(n - 1, a + (e.key === 'ArrowDown' ? 1 : -1))) });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  useFKeys({
    F9: { label: 'Kassieren', fn: openCheckout, go: true },
    F10: { label: 'Person hinzufügen', fn: addPerson, disabled: !customer },
    F11: { label: 'Ohne Barcode', fn: () => openPicker('') },
    F12: { label: 'Schließen', fn: closeFlow }
  });

  // Menüzeile: „In Arbeit“ setzt einen Verleih fort, „Theke“ legt einen offenen zur Seite (wie bisher auf /)
  useEffect(() => {
    const st = loc.state;
    if (st?.resume && st.resume !== s.id) d.resume(st.resume);
    else if (st?.resume || !st) focusScan();
    else if (st?.home && d.renting) d.park();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.key]);

  /* ---------------- Werkzeuge und Kacheln ---------------- */
  const selRow = sel && draftRows(persons).find((r) => r.key === sel);
  const poleCats = (categories || []).filter((c) => c.active !== 0 && /st(ö|oe|o)ck/i.test(c.name));
  const pole = target ? poleLength(target.height_cm) : null;
  const printLast = (q, title) => (lastSaved ? { on: true, fn: () => openPrint(`/print/contract/${lastSaved.id}${q}`), title: `${title} ${lastSaved.no}` } : { on: false, reason: idle ? 'Noch kein Vertrag an diesem Platz gespeichert' : 'Wird beim Kassieren gedruckt' });
  const periodTool = { on: true, fn: () => (menu === 'period' ? closeMenu() : setMenu('period')), title: 'Ausgabe und Rückgabe ändern', popup: 'dialog', expanded: menu === 'period' };
  const tools = {
    Verleihschein: printLast('', 'Verleihschein'),
    Duplikat: printLast('?copy=1', 'Duplikat'),
    Rechnung: printLast('?doc=rechnung', 'Rechnung'),
    Zeitraum: periodTool,
    Rückgabezeit: { ...periodTool, title: 'Rückgabezeit – Zeitraum ändern' },
    'Kunde suchen': { on: true, fn: () => { scanRef.current?.focus(); say('ok', 'Namen tippen oder Karte scannen'); } },
    'Neuer Kunde': { on: true, fn: () => setNewCustomer(newCustomerFrom('')) },
    'Kunde speichern': { on: false, reason: 'Keine Änderungen' },
    'Kundenakte öffnen': customer ? { on: true, fn: () => nav(`/kunden/${customer.id}`) } : { on: false, reason: 'Zuerst einen Kunden laden' },
    'Ohne Barcode': { on: true, fn: () => openPicker('') },
    Tauschen: { on: false, reason: 'Keine offenen Geräte' },
    Schaden: { on: false, reason: 'Keine offenen Geräte' },
    Parken: d.renting ? { on: true, fn: () => { d.park(); focusScan(); } } : { on: false, reason: 'Nichts zu parken' },
    Verwerfen: d.dirty ? { on: true, fn: () => d.reset(true) } : { on: false, reason: 'Nichts zu verwerfen' },
    Hilfe: { on: true, fn: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true })) }
  };
  const tiles = {
    Reservierungen: {
      on: true,
      fn: () => nav('/reservierungen'),
      sub: resToday.n ? <>{resToday.n} heute{resToday.late ? <> · <em className="warn">{resToday.late} verspätet</em></> : null}</> : 'keine heute',
      badges: [resToday.n && [resToday.n, 'neutral'], resToday.late && [resToday.late, 'warn']].filter(Boolean),
      title: `– ${resToday.n} heute fällig${resToday.late ? `, ${resToday.late} verspätet` : ''}`
    },
    'Rückgaben heute': {
      on: true,
      fn: () => nav('/rueckgabe'),
      sub: retToday.due || retToday.over ? <>{retToday.due} fällig{retToday.over ? <> · <em className="danger">{retToday.over} überfällig</em></> : null}</> : 'keine fällig',
      badges: [retToday.due && [retToday.due, 'neutral'], retToday.over && [retToday.over, 'danger']].filter(Boolean),
      title: `– ${retToday.due} heute fällig${retToday.over ? `, ${retToday.over} überfällig` : ''}`
    },
    'Alle zurück': { on: false, reason: 'Keine offenen Geräte' },
    'Ohne Barcode': { on: true, fn: () => openPicker(''), kbd: 'F11' },
    Stöcke: poleCats.length ? { on: true, fn: () => openPicker(poleCats[0].id), sub: pole ? `Länge ≈ ${pole} cm` : undefined } : { on: false, reason: 'Keine Kategorie ‚Stöcke‘ angelegt (Stammdaten › Kategorien)' },
    'Person hinzufügen': customer ? { on: true, fn: addPerson, kbd: 'F10' } : { on: false, reason: 'Zuerst einen Kunden laden' },
    Tauschen: { on: false, reason: 'Keine offenen Geräte' },
    Verlängern: { on: false, reason: 'Keine offenen Geräte' },
    Schaden: { on: false, reason: 'Keine offenen Geräte' },
    Rabatt: d.renting ? { on: true, fn: () => { const el = document.querySelector('.dk [aria-label="Rabatt"]'); el?.focus(); el?.select?.(); } } : { on: false, reason: 'Zuerst einen Kunden laden' },
    'Manuelle Preisvergabe': selRow?.kind === 'neu' ? { on: true, fn: () => setPriceEdit(selRow.id) } : { on: false, reason: 'Zeile wählen' },
    Analyse: customer ? { on: true, fn: () => nav(`/kunden/${customer.id}`), title: '– Kundenverlauf in der Kundenakte' } : { on: false, reason: 'Zuerst einen Kunden laden' },
    Schließen: d.renting ? { on: true, fn: closeFlow } : { on: false, reason: 'Nichts geöffnet' }
  };

  /* ---------------- Zeitraum-Popover (wie bisher) ---------------- */
  const lateStart = new Date(start) > new Date(new Date(start).setHours(returnHour, 0, 0, 0));
  const periodPop = (
    <Popover open={menu === 'period'} onClose={closeMenu} align="left" width={400} className="pop-period">
      <div className="pop-title">Mietzeitraum</div>
      <div className="pf"><span>Ausgabe</span><DateTimeField label="Ausgabe" value={start} onChange={(v) => d.set({ start: v, daysSet: true })} onBad={(b) => d.setBadDate((x) => ({ ...x, start: b }))} /></div>
      <div className="pf"><span>Rückgabe</span><DateTimeField label="Rückgabe" value={end} onChange={(v) => d.set({ end: v, daysSet: true })} onBad={(b) => d.setBadDate((x) => ({ ...x, end: b }))} /></div>
      <div className="pop-sub">Miettage</div>
      <div className="day-chips">
        {DAY_BUTTONS.map((n) => (
          <button key={n} type="button" className={days === n && !d.badPeriod && !d.dateBad ? 'active' : ''} disabled={n < minDays} title={n < minDays ? `Ausgabe nach ${returnHour}:00 Uhr – Rückgabe frühestens am Folgetag` : undefined} onClick={() => onDays(n, true)}>{n}</button>
        ))}
      </div>
      <div className="pop-info">
        Rückgabe jeweils bis {returnHour}:00 Uhr – Preise nach Staffel.
        {lateStart && <> Ausgabe nach {returnHour}:00 Uhr: Rückgabe frühestens am Folgetag, der Ausgabetag zählt mit.</>}
      </div>
      <div className="pop-foot"><span className={d.badPeriod || d.dateBad ? 'warn' : 'muted'}>{d.dateBad ? DATE_HINT : d.badPeriod ? 'Rückgabe liegt vor der Ausgabe' : `${cap(dayLabel(start))} ${fmtTime(start)} bis ${dayLabel(end)} ${fmtTime(end)} · ${tage(days)}`}</span><button type="button" className="btn btn-soft" onClick={closeMenu}>Fertig</button></div>
    </Popover>
  );
  const sd = toDate(start);
  const period = {
    long: `${sd.toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '')} ${short(start)} – ${toDate(end).toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', '')} ${short(end)}`,
    short: `${short(start)}–${short(end)}`
  };

  /* ---------------- Unterleiste ---------------- */
  const pd = target ? dinOf(target) : { din: null };
  const needsZ = !!target?.items.some((x) => x.needs_din);
  const z = {
    name: target ? target.name || (target.is_customer && customer ? customer.first_name : '') || `Person ${tIdx + 1}` : '',
    none: !!target && target.items.length > 0 && !needsZ,
    cat: target?.items[0]?.category_name || '',
    din: pd.din != null ? fmtDin(pd.din) : '–',
    dinWarn: !!target && pd.din != null && !target.din_manual && oddOf(target).length > 0,
    sole: target?.sole_length_mm ? String(target.sole_length_mm) : '–',
    pole: pole ? String(pole) : '–'
  };
  const scanBox = (
    <ScanBox
      ref={scanRef}
      value={term}
      onChange={(v) => {
        setTerm(v);
        setForce(false);
      }}
      onSubmit={submitScan}
      onKeyDown={onScanKey}
      busy={pending > 0}
      persons={persons}
      active={tIdx}
      onPickPerson={(k) => {
        d.set({ active: k });
        focusScan();
      }}
      uni={uni}
      exec={exec}
      term={uniTerm}
    />
  );

  const pickerFor = picker ? (persons[picker.idx] ? persons[picker.idx].name || `Person ${picker.idx + 1}` : customer ? customerName(customer) : undefined) : undefined;

  return (
    <div className="dk" data-state={idle ? 'idle' : 'open'}>
      <h1 className="sr-only">Theke</h1>
      <DeskToolbar tools={tools} period={period} returnTime={fmtTime(end)} periodPop={periodPop} />

      <div className="dk-band">
        <div className="dk-card dk-formcard">
          <FormBand
            d={d}
            idle={idle}
            priceList={priceList}
            settings={settings}
            onScanCode={(code) => routeCode(code)}
            onCloseCustomer={closeFlow}
            onTakeOver={(rid) => takeOverReservation(rid)}
            onResList={() => nav('/reservierungen')}
            onDays={onDays}
            onDiscount={onDiscount}
            backToScan={backToScan}
            focusScan={focusScan}
            onAddPerson={addPerson}
            scanForPerson={(code, i) => {
              if (dRef.current.sRef.current.active !== i) d.set({ active: i });
              routeCode(code, i);
              focusScan();
            }}
          />
        </div>
        <QuickTiles tiles={tiles} />
      </div>

      {idle ? (
        <TodayPanel
          onResume={(id) => d.resume(id)}
          onPickup={(id) => takeOverReservation(id)}
          onReturn={async (rentalId) => {
            try {
              const r = await api.get(`/rentals/${rentalId}`);
              const c = await freshCustomer(r.customer_id);
              if (!(await switchCustomer(c))) return;
              await tick();
              dRef.current.setNote({ tone: 'info', text: <>Vertrag <b>{r.contract_no}</b> – Rückgabe am Platz folgt; bis dahin über die Rückgabe.</>, action: ['Rückgabe öffnen', () => nav(`/rueckgabe?vertrag=${rentalId}`)] });
            } catch (e) {
              toast.error(e);
            }
          }}
          onWithoutBarcode={(cat) => openPicker(cat || '')}
          backTo={() => scanRef.current?.focus()}
        />
      ) : (
        <PositionsGrid
          d={d}
          sel={sel}
          setSel={setSel}
          priceEdit={priceEdit}
          setPriceEdit={setPriceEdit}
          focusScan={focusScan}
          onPickWanted={(pi, cat) => openPicker(cat, pi)}
          onWithoutBarcode={() => openPicker('')}
          note={d.note}
          onNoteClose={() => {
            d.setNote(null);
            focusScan();
          }}
        />
      )}

      <BottomStrip
        scan={scanBox}
        status={status}
        z={z}
        devices={0}
        newCount={items.length}
        newAmount={totals.toPay}
        amount={items.length ? totals.toPay : 0}
        cta={{ on: !ctaReason, reason: ctaReason, fn: openCheckout, label: 'Kassieren', amount: items.length ? fmtMoney(totals.toPay) : '' }}
      />
      <StatusLine
        connected={connected !== false}
        items={[
          ['', settings?.company_name],
          [/filiale/i.test(branch) ? '' : 'Filiale', branch],
          ['Arbeitsplatz', station],
          ['Benutzer', user?.display_name],
          ['Preisliste', priceList]
        ]}
        keys={[['F9', 'Kassieren'], ['F10', 'Person'], ['F11', 'Ohne Barcode'], ['F12', 'Schließen'], ['Strg+↑↓', 'Person', true]]}
      />

      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={d.allIds}
        forName={pickerFor}
        onClose={() => { setPicker(null); focusScan(); }}
        onPick={(a) => {
          const idx = picker?.idx;
          setPicker(null);
          routeArticle(a, idx);
          focusScan();
        }}
      />
      <CustomerModal open={!!newCustomer} customer={newCustomer} onClose={() => { setNewCustomer(null); focusScan(); }} onSaved={(c) => switchCustomer(c)} />
      <CheckoutPanel co={co} d={d} />
    </div>
  );
}
