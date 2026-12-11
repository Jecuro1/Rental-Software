/**
 * Hauptbildschirm „Theke“ im EasyRent-Aufbau – Route '/' (seit SPEC §13.2 Schritt 9; ersetzt die frühere Startseite
 * CounterHome und die Verleih-Maske NewRental). Nur Komposition: Entwurf und Abläufe liegen in useRentalDraft, Kassieren
 * in desk/useCheckout, Entscheidungen des Scanfelds in desk/scanRouter (rein). Aufbau von oben nach unten (DESIGN §1.1): Werkzeugleiste → Formularband +
 * Schnellknöpfe → Positionsraster (bzw. „Heute an der Theke“) → Unterleiste mit Scanfeld → Statuszeile.
 *
 * Stand Schritt 5: Kunde direkt im Band bearbeiten/anlegen (desk/useDeskCustomer, SPEC §1.2/§1.3) – gespeichert wird nur
 * explizit („Kunde speichern“/Strg+S, Schritt 2 von F9, Rückfrage beim Schließen).
 * Stand Schritt 6: offene Geräte des Kunden (desk/useOpenDevices, §3/§5.1) im Raster, Rückgabe am Platz (Fälle a–h, §4.3),
 * Schaden-/Tauschmodus, Zeilen- und Kopfaktionen, Scans während Rückfragen (desk/useModalScanBuffer, §4.10),
 * Verlassen-Sperre bei offenem Geld aus Rückgaben, Live §7.5, Unterleiste §6.1.
 * Stand Schritt 7: Kassieren vollständig (§6.2–§6.4) – neuer Verleih, Altsalden, Guthaben, Kautionen in einem Panel,
 * Teilfehler-Bericht „Kassieren unvollständig“, Druck mit Zahlungsbelegen, danach Leerzustand mit „Wieder öffnen“ (G9);
 * Laufkunde (§1.7) über die Einstellung walkin_customer_no.
 * Scanfeld: R1 Kunden-Code, R2 Vertragsnummer (anheften), R3 Reservierungsnummer, R4 Artikel, R5 Textsuche (UniSearch).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLive, useLiveStatus } from '../lib/live.jsx';
import { useApi, useMedia } from '../lib/hooks.js';
import { getDraft, dropDraft, findDraft } from '../lib/drafts.js';
import { setLeaveGuard, canLeave } from '../lib/leaveGuard.js';
import { useFKeys, useSaveKey } from '../lib/fkeys.jsx';
import { useMenuActions, useMenuRunner } from '../lib/menuActions.jsx';
import { WERKZEUGE, KACHELN, KACHELN_LEER, SPALTEN, druckenFor, menuPath, findItem } from '../lib/menu.js';
import { getProfile, getView, withSeps, getRecent, pushRecent, saveRecent, opt, missingRequired, nameCase, birthdayToday, secs } from '../lib/station.js';
import { useLocalVersion } from '../lib/useLocal.js';
import { fmtMoney, fmtTime, fmtDin, customerName, articleLabel, round2, DATE_HINT } from '../lib/format.js';
import { isoDay, toDate } from '../lib/when.js';
import { dinOf, oddOf, poleLength, dayLabel, dirtyReasons, hasArticle, isPlaceholder, newPerson, personFromRental, applyArticle, articleTarget, moveItem, suggestPersonAfterReturn } from '../lib/rental/model.js';
import { blockReason as blockReasonOf } from '../lib/rental/money.js';
import { useRentalDraft, freshCustomer } from '../lib/rental/useRentalDraft.jsx';
import { useScanRouting, useScanCapture, OVERLAY, FOCUS_MS } from '../lib/rental/useScanRouting.js';
import { beep, sound, useToast, useConfirm, Popover, Modal } from '../components/ui.jsx';
import SignaturePad from '../components/SignaturePad.jsx';
import { useUniSearch, newCustomerFrom, lookupBarcode, LIMITS_LOW } from '../components/UniSearch.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';
import { DateTimeField } from '../components/ListKit.jsx';
import { openPrint } from './RentalDetail.jsx';
import { classify, exactCustomer, exactContract, exactReservation, decideArticle, decideSwap, statusText, RETURN_CASES } from '../desk/scanRouter.js';
import { useOpenDevices } from '../desk/useOpenDevices.js';
import { useLateSoonMany } from '../desk/useLateSoonMany.js';
import { useModalScanBuffer, heldLine, heldTarget } from '../desk/useModalScanBuffer.js';
import {
  isOpen, openItems, allBack, balanceOf, depositOpen, openIndex, pendingList, pendingSummary, pendingConfirm, leftBehindText, foreignLine, foreignOf,
  returnParts, partsText, articleParts, mismatchText, foreignReturnText, itemLabel, ownerName
} from '../desk/contracts.js';
import { hasDeposit, depositType } from '../components/rental/leftOpen.js';
import DamageBar from '../components/rental/DamageBar.jsx';
import SwapBar from '../components/rental/SwapBar.jsx';
import ExtendModal from '../components/rental/ExtendModal.jsx';
import AdjustModal from '../components/rental/AdjustModal.jsx';
import { contractRows, personOf } from '../desk/components/ContractRows.jsx';
import { DamageDialog, PriceDialog, CreditDialog, DinDialog } from '../desk/components/DeskDialogs.jsx';
import { useCheckout } from '../desk/useCheckout.js';
import { useDeskCustomer } from '../desk/useDeskCustomer.js';
import { personPull, bandSnapshot, FIELD_LABEL } from '../desk/customer.js';
import DuplicateDialog from '../desk/components/DuplicateDialog.jsx';
import { NOTHING, resultParts } from '../desk/checkout.js';
import DeskToolbar from '../desk/components/DeskToolbar.jsx';
import FormBand from '../desk/components/FormBand.jsx';
import QuickTiles from '../desk/components/QuickTiles.jsx';
import PositionsGrid, { draftRows } from '../desk/components/PositionsGrid.jsx';
import TodayPanel from '../desk/components/TodayPanel.jsx';
import BottomStrip, { ScanBox } from '../desk/components/BottomStrip.jsx';
import CheckoutPanel from '../desk/components/CheckoutPanel.jsx';
import { ReservationListDialog, ReturnListDialog, AnalyseDialog } from '../desk/components/DeskLists.jsx';
import DiscountPopover from '../desk/components/DiscountPopover.jsx';

const DAY_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 10, 14];
const UNI_OPTS = { loadBlocked: true };
const RES_OPEN = ['open', 'confirmed'];
const RES_STATE = { cancelled: 'storniert', no_show: 'nicht erschienen', picked_up: 'abgeholt' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const short = (v) => toDate(v).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' });
/** Fälligkeit in Rückfragen: „06.12. 17:00, überfällig“ */
const fmtDue = (v) => `${short(v)} ${fmtTime(v)}${toDate(v) < new Date() ? ', überfällig' : ''}`;
/** Rückfrage-Inhalt: Gründe als Aufzählung (DESIGN 2.13), danach ein erklärender Satz */
const reasonsBody = (reasons, tail) => (
  <>
    <ul className="dk-confirm-list dk-reasons">
      {reasons.map((r) => <li key={r.key}>{cap(r.text)}</li>)}
    </ul>
    <p>{tail}</p>
  </>
);
/** Verleih-Nr. im Text einer Rückfrage: neutrales Etikett, bricht nie am Bindestrich um (DESIGN 2.13) */
const VNr = ({ no }) => (no ? <span className="dk-tag dk-tag-in">{no}</span> : null);
/** feste Listen für die Ansicht je Rolle (unbekannte Kennungen alter Stände fallen weg) */
const KNOWN = { tools: WERKZEUGE.map((x) => x.id), tiles: KACHELN.map((x) => x.id), cols: SPALTEN.map((x) => x.id) };
const NO_PAY = 'An diesem Platz wird nicht kassiert';
/** Raster „Leistungen“ der Kachel Service (MENUE-SPEC §10 B9): Gruppe aus einem Stichwort im Namen */
const SERVICE_GROUPS = [
  ['Ski-Service', /service|kante|wachs|belag/i],
  ['Snowboard', /board/i],
  ['Bindung', /bindung/i],
  ['Stöcke', /stock|stöck/i],
  ['Reparaturen', /reparatur|p-?tex/i]
];
const serviceGroup = (name) => (SERVICE_GROUPS.find(([, re]) => re.test(name)) || ['Weitere'])[0];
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

/** Kachel „Service ▸“ (MENUE-SPEC §10 B9): Leistungen und Preise vom Server, nach Stichwort gruppiert – reine Auskunft */
function ServicePanel() {
  const { data } = useApi('/service-types', null, ['service']);
  const list = (data || []).filter((x) => x.active !== 0);
  const groups = [];
  for (const x of list) {
    const g = serviceGroup(x.name);
    (groups.find((y) => y[0] === g) || groups[groups.push([g, []]) - 1])[1].push(x);
  }
  const order = [...SERVICE_GROUPS.map(([g]) => g), 'Weitere'];
  groups.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  return (
    <div className="dk-svc-in" role="region" aria-label="Leistungen und Preise">
      <div className="pop-sub">Leistungen &amp; Preise – Buchen kommt mit dem Werkstatt-Auftrag</div>
      {!data ? <div className="dk-svc-empty muted">Wird geladen …</div> : null}
      {data && !list.length ? <div className="dk-svc-empty muted">Noch keine Leistungen angelegt ({menuPath('leistungen')})</div> : null}
      {groups.map(([g, xs]) => (
        <div key={g} className="dk-svc-g">
          <div className="dk-svc-h">{g}</div>
          {xs.map((x) => (
            <div key={x.id} className="dk-svc-r">
              <span className="dk-ell">{x.name}</span>
              <span className="dk-svc-d muted">{x.duration_min ? `${x.duration_min} Min.` : ''}</span>
              <b className="num">{fmtMoney(x.price)}</b>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function Desk() {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings, can, user } = useAuth();
  const manager = can('manager');
  // Arbeitsplatz-Profil, Ansicht je Rolle und Verlauf „Zuletzt bediente Kunden“ – lokal auf diesem PC (System › Arbeitsplatz)
  const localVer = useLocalVersion();
  const profile = useMemo(() => getProfile(), [localVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = useMemo(() => getView(profile.role, KNOWN), [profile.role, localVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const recent = useMemo(() => getRecent(), [localVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const runner = useMenuRunner();
  /* Laufkunde (§1.7): Kundennummer des Laufkunden-Kontos aus den Einstellungen */
  const walkinNo = String(settings?.walkin_customer_no || '').trim();
  /** ist c das Laufkunden-Konto? Dann wird es nie wie ein normaler Kunde geladen (fremde Laufkunden-Verleihe, §1.7/§3.2) */
  const isWalkinCust = (c) => !!walkinNo && String(c?.customer_no || '').toUpperCase() === walkinNo.toUpperCase();
  const { connected } = useLiveStatus() || {};
  const scanRef = useRef(null);
  const [term, setTerm] = useState('');
  const [force, setForce] = useState(false); // Artikel-Code ohne Treffer (404) → als Text suchen
  const [pending, setPending] = useState(0); // Scans in der Warteschlange
  const [status, setStatus] = useState(null); // Ergebniszeile neben „Scan“: { tone: 'ok'|'bad'|'info', text, parts? }
  const [sel, setSel] = useState(null); // gewählte Rasterzeile (key)
  const [priceEdit, setPriceEdit] = useState(null); // Artikel-ID mit offenem Preisfeld
  const [picker, setPicker] = useState(null); // Ohne Barcode: { idx, cat }
  const [dup, setDup] = useState(null); // Rückfrage „Kunde vielleicht schon vorhanden“: { hits, resolve }
  const [menu, setMenu] = useState(null); // 'period' | 'disc' (Rabatt) | 'poles' (Stöcke) | 'print:<q>' (Verleih wählen)
  const [lists, setLists] = useState(null); // Listen-Dialog der Kacheln: 'res' | 'ret' | 'an'
  const [lastSaved, setLastSaved] = useState(lastSavedRental);
  // Schritt 6: Altverträge
  const [flashOld, setFlashOld] = useState(null); // { id: Positions-Id, n } – Zeile nach Buchung hervorheben
  const [mode, setModeState] = useState(null); // { kind: 'damage', note, fee } | { kind: 'swap', item|null }
  const modeRef = useRef(null);
  const setMode = (m) => {
    modeRef.current = m;
    setModeState(m);
  };
  const [dmgFor, setDmgFor] = useState(null); // Zeile „verliehen“ für „Zurück mit Schaden“
  const [priceFor, setPriceFor] = useState(null); // Altzeile für „Preis ändern“
  const [creditInfo, setCreditInfo] = useState(null); // { item, rental, q }
  const [dinFor, setDinFor] = useState(null); // { rentalId, person, shoe }
  const [signFor, setSignFor] = useState(null); // Verleih, der am Bildschirm unterschrieben wird (Drucken ▾)
  const histNav = useRef(null); // Kunde, der gerade über ◀ ▶ geladen wird (kommt nicht neu in den Verlauf)
  const [histMoved, setHistMoved] = useState(false); // ▶ erst nach ◀
  const [extendR, setExtendR] = useState(null);
  const [adjustR, setAdjustR] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(() => new Map()); // Entwurfsartikel, die inzwischen nicht mehr frei sind (§7.5)
  const narrow = useMedia('(max-width: 1600px)');

  const dev = useOpenDevices({ onFlash: (id) => setFlashOld((f) => ({ id, n: (f?.n || 0) + 1 })) });
  const devRef = useRef(dev);
  devRef.current = dev;

  const { backToScan } = useScanRouting({ scanRef, rowSelector: '.dk-row, .dk-sec-old' });
  // Fokus-Reihenfolge: ein gezielter Feld-Fokus (focusField) gewinnt gegen ein noch ausstehendes focusScan von vorher –
  // z. B. „Neuer Kunde“ bei geladenem Kunden: Schließen plant focusScan, der Neukunde-Modus will den Nachnamen
  const fieldGen = useRef(0);
  // (sonst wie useScanRouting: nie einem offenen Dialog oder der Suche den Fokus wegnehmen)
  const focusScan = useMemo(() => () => {
    const g = fieldGen.current;
    return setTimeout(() => g === fieldGen.current && !document.querySelector(OVERLAY) && scanRef.current?.focus(), FOCUS_MS);
  }, []);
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

  /* ---------------- Kunde im Band (SPEC §1.2) ---------------- */
  // Kundenperson: ihre Maße gehören zum Kundenstamm; beim Neukunden der Platzhalter „Person 1“ (wird beim Anlegen zur Kundenperson)
  const custPerson = persons.find((p) => p.is_customer) || (!customer && persons.length === 1 && isPlaceholder(persons[0]) ? persons[0] : null);
  // Kundenkarte (FormBand readingOf): Formular über den Stift geöffnet – beim Kundenwechsel wieder zu, nach dem Speichern auch
  const [custEdit, setCustEdit] = useState(false);
  /** Fokus auf ein Bandfeld (fehlender Nachname, unlesbares Datum, Pflichtfeld); öffnet dafür das Formular der Kundenkarte */
  const focusField = (k) => {
    fieldGen.current += 1;
    setCustEdit(true);
    setTimeout(() => {
      const el = document.querySelector(`.dk :is(input, select, textarea)[aria-label="${FIELD_LABEL[k] || k}"]`);
      el?.focus();
      el?.select?.();
    }, 30);
  };
  const cust = useDeskCustomer({
    person: custPerson,
    pickCustomer: (c, o) => dRef.current.pickCustomer(c, o),
    setPersonPatch: (patch) => {
      const D = dRef.current;
      const i = D.sRef.current.persons.findIndex((p) => p.is_customer);
      if (i >= 0) D.updatePerson(i, patch);
    },
    // gespeicherter Stand wird der Kunde des Entwurfs (sonst meldete der Live-Abgleich die eigene Änderung als fremde)
    onSaved: (c) => dRef.current.set((x) => (x.customer?.id === c.id ? { customer: { ...x.customer, ...c } } : {})),
    focusField,
    askDuplicate: (hits) => new Promise((resolve) => setDup({ hits, resolve }))
  });
  const custRef = useRef(cust);
  custRef.current = cust;
  const bandCustId = cust.loaded?.id;
  useEffect(() => setCustEdit(false), [bandCustId]);
  /**
   * Band-Angaben für dirtyReasons (§1.2: Kunden-Änderungen, Neukunde mit Nachname). isNew = Neukunde erfasst (§1.3): ein
   * reiner Suchbegriff im Nachnamen macht den Vorgang nicht „offen“ – Kundenkarte, Artikel des Besitzers (Fall b), Schließen
   * und Parken verwerfen ihn still; angelegt werden kann er trotzdem (newOk, Strg+S, F9).
   */
  const custInfo = () => {
    const C = custRef.current;
    return { changed: C.changedOf(), isNew: C.newMode, form: C.sRef.current.form };
  };
  // Neukunde mit Nachname zählt wie ein Kunde (wird beim Kassieren angelegt, §6.3 Schritt 2)
  const newOk = !customer && cust.isNew && String(cust.form.last_name || '').trim() !== '';
  // Leerzustand (§7.1): kein Kunde, kein Neukunde, keine Positionen; die Heute-Liste steht, solange der Entwurf leer ist
  const idle = !d.renting && !cust.isNew;
  // Heute-Liste nur ohne Entwurf und ohne Altverträge/fremde Rückgaben auf dem Schirm
  const showToday = !d.renting && !dev.customer && !dev.foreignTouched.size;
  // leere Theke: kein Kunde, kein Neukunde, kein Vorgang, keine fremden Rückgaben – vorgangsbezogene Knöpfe, Kacheln und
  // Menüeinträge, die gerade gesperrt sind, werden dann ausgeblendet statt grau (Kritik „viel Ausgegrautes“ an EasyRent);
  // sie erscheinen, sobald ein Kunde geladen ist. Grau mit Grund bleiben nur kurzfristige Zustände bei geladenem Kunden.
  const blank = showToday && !cust.isNew;
  const items = totals.items;
  const tIdx = Math.min(active, Math.max(0, persons.length - 1));
  const target = persons[tIdx];

  /**
   * Ergebniszeile (§4.1): 'ok' = gebucht/erledigt (✓ grün), 'bad' = Fehler/Warnung, 'info' = nichts gebucht bzw. Anleitung
   * (neutral, ohne Haken). parts: Teile, von denen nur die Bezeichnung gekürzt werden darf (contracts.js partsText).
   */
  const say = (tone, text, parts) => setStatus({ tone, text, parts, at: Date.now() });
  const sayParts = (tone, parts) => say(tone, partsText(parts), parts);

  // Kunde des Entwurfs → Band: neuer Kunde lädt das Band, Leeren/Parken leert es, Fortsetzen legt die geparkten Bandeingaben
  // über den frischen Stand vom Server (§7.2, Konflikte nach der Live-Regel)
  const custKey = `${s.id}|${customer?.id ?? ''}`;
  const prevCustKey = useRef(null);
  useEffect(() => {
    const prev = prevCustKey.current;
    prevCustKey.current = custKey;
    if (prev === custKey) return;
    const C = custRef.current;
    const parked = dRef.current.sRef.current.cust;
    const c = customer;
    if (c) {
      const walkin = !!dRef.current.sRef.current.walkin;
      if (C.sRef.current.loaded?.id === c.id && C.sRef.current.walkin === walkin) return; // eben angelegt/übernommen
      C.loadFrom(c, { walkin });
      if (parked?.loadedId === c.id) {
        const sid = s.id;
        freshCustomer(c.id).then(
          (fresh) => dRef.current.sRef.current.id === sid && custRef.current.restore(parked, fresh),
          () => custRef.current.restore(parked, c)
        );
      }
      return;
    }
    const sameDraft = prev != null && prev.split('|')[0] === String(s.id);
    if (!sameDraft && parked?.isNew) {
      C.restore(parked, null);
      return;
    }
    if (!sameDraft || C.sRef.current.loaded) C.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custKey]);
  // Band → Entwurf (s.cust): geparkte Vorgänge behalten Änderungen und Neukunde-Eingaben
  const changedKey = cust.changed.join(',');
  useEffect(() => {
    const C = custRef.current;
    const snap = bandSnapshot(C);
    const cur = dRef.current.sRef.current.cust;
    const empty = !snap.isNew && !snap.loadedId;
    if (empty && !cur) return;
    if (cur && JSON.stringify(cur) === JSON.stringify(snap)) return;
    // Band und Entwurf müssen zum selben Kunden gehören (Übergang beim Wechseln: Band lädt gleich nach)
    if (snap.loadedId && snap.loadedId !== dRef.current.sRef.current.customer?.id) return;
    dRef.current.set({ cust: empty ? undefined : snap });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cust.form, cust.base, cust.isNew, cust.newMode, cust.chosen, cust.loaded, changedKey]);

  /* ---------------- Offene Geräte des Kunden (§5.1) ---------------- */
  // fremde Verträge, die beim Wechsel zu ihrem Kunden in dessen Vorgang übergehen (§4.4 Punkt 1)
  const carry = useRef(null);
  // Zeitpunkt, an dem der Schirm zuletzt einen Kunden verlassen hat (gehaltene Scans davor werden verworfen, §4.10)
  const leftAt = useRef(0);
  const prevCid = useRef(null);
  const devKey = `${s.id}|${customer?.id ?? ''}`;
  useEffect(() => {
    const V = devRef.current;
    const c = customer;
    const cid = c?.id ?? null;
    if (prevCid.current != null && prevCid.current !== cid) leftAt.current = Date.now();
    prevCid.current = cid;
    if (!c) {
      if (V.sRef.current.customer) V.clear();
      return;
    }
    if (V.sRef.current.customer?.id === c.id) return;
    const parked = dRef.current.sRef.current.desk;
    const restore = parked?.customerId === c.id ? { ...parked } : {};
    const cr = carry.current;
    carry.current = null;
    if (cr?.customerId === c.id && cr.ids.length) {
      restore.touched = [...new Set([...(restore.touched || []), ...cr.ids])];
      restore.pinned = [...new Set([...(restore.pinned || []), ...cr.ids])];
    }
    if (cr?.customerId === c.id && cr.pin?.length) restore.pinned = [...new Set([...(restore.pinned || []), ...cr.pin])];
    // Laufkunde (§1.7): Altverträge des Kontos werden nicht geladen, nur in diesem Vorgang berührte/angeheftete
    V.load(c, { restore, walkin: !!dRef.current.sRef.current.walkin });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devKey]);
  // Vorgang → Entwurf (s.desk): geparkte Vorgänge behalten berührte/erlassene/angeheftete Verträge (§7.2) und – für die
  // Zeile „In Arbeit“ – das offene Geld aus Rückgaben (pending) im Stand dieses Augenblicks; jeder Weg zum Parken
  // (Werkzeug, F2/Theke, Schließen → Parken, andere Maske) nimmt so den aktuellen Betrag mit
  useEffect(() => {
    const V = devRef.current;
    const D = dRef.current;
    const cid = D.sRef.current.customer?.id ?? null;
    if (!cid || V.sRef.current.customer?.id !== cid || V.sRef.current.loading) return;
    const snap = V.snapshot();
    const owed = pendingSummary(pendingList(V.sRef.current));
    if (owed) snap.pending = owed;
    if (JSON.stringify(D.sRef.current.desk || null) === JSON.stringify(snap)) return;
    D.set({ desk: snap });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dev.touched, dev.foreignTouched, dev.waived, dev.pinned, dev.returnedNow, dev.reissued, dev.loading, dev.contracts]);
  /** warten, bis die Altverträge des Kunden geladen sind (Fall b/c: erst laden, dann buchen) */
  const waitDev = async (id) => {
    for (let i = 0; i < 500; i++) {
      const v = devRef.current.sRef.current;
      if (v.customer?.id === id && !v.loading) return true;
      if (i > 25 && dRef.current.sRef.current.customer?.id !== id) return false; // Kunde wurde nicht übernommen
      await new Promise((r) => setTimeout(r, 20));
    }
    return false;
  };
  /**
   * Offenes Geld aus Rückgaben dieses Vorgangs (§4.4 Punkt 1, wie Rückgabe „pending“): Rückfrage mit einer Zeile je Vertrag,
   * „Trotzdem weiter“ → Warnhinweis je Vertrag. skip: Wechselziel – dessen fremde Verträge fragen nicht. Ergebnis true = weiter.
   */
  const askPending = async (skip) => {
    const list = pendingList({ ...devRef.current.sRef.current, skipCustomerId: skip });
    if (!list.length) return true;
    const p = pendingConfirm(list);
    const ok = await confirm({
      title: p.title,
      message: list.length > 1 ? <><ul className="dk-confirm-list">{p.lines.map((l) => <li key={l}>{l}</li>)}</ul><p>Trotzdem weiter?</p></> : `${p.lines[0]} – trotzdem weiter?`,
      ok: p.ok,
      cancel: p.cancel,
      focusCancel: true
    });
    if (!ok) {
      focusScan();
      return false;
    }
    list.forEach((r) => toast.warn(leftBehindText(r)));
    return true;
  };
  // Verlassen-Sperre (§7.3): andere Maske nur nach Rückfrage, solange Geld/Kaution aus Rückgaben offen ist
  const leaveAsk = useRef(null);
  leaveAsk.current = () => askPending();
  const hasPending = dev.pending.length > 0;
  useEffect(() => (hasPending ? setLeaveGuard(() => leaveAsk.current()) : undefined), [hasPending]);

  /** Bandfeld ändern; Vor-/Nachname und Geb.Dat. ziehen Name bzw. Jahrgang der Kundenperson mit (§1.1/§2.3) */
  const setBand = (k, v) => {
    const C = custRef.current;
    const prev = C.sRef.current.form;
    C.setField(k, v);
    if (!['first_name', 'last_name', 'birth_date'].includes(k)) return;
    const D = dRef.current;
    const i = D.sRef.current.persons.findIndex((p) => p.is_customer);
    if (i < 0) return;
    const patch = personPull(prev, { ...prev, [k]: v }, D.sRef.current.persons[i]);
    if (patch) D.updatePerson(i, patch);
  };
  /** Neukunde-Modus aus einem Suchtext („Max Müller“ → Vor-/Nachname, Ziffern → Mobil), Fokus „Vorname“ */
  const fillNew = (text) => {
    const init = newCustomerFrom(text);
    custRef.current.setForm({ first_name: init.first_name, last_name: init.last_name, phone: init.phone });
    custRef.current.markNew();
    focusField(init.last_name ? 'first_name' : 'last_name');
  };
  /** „Kunde speichern“ / „Kunde anlegen“ / Strg+S */
  const saveBand = async () => {
    const C = custRef.current;
    if (C.busy || C.walkin) return;
    if (!C.loaded && !C.isNew) return;
    if (C.loaded && !C.changedOf().length) return say('info', 'Keine Änderungen');
    const r = await C.save();
    if (r?.created) say('ok', `Kunde ${r.customer.customer_no} angelegt`);
    else if (r?.adopted) say('ok', `${customerName(r.customer)} übernommen – Angaben prüfen`);
    else if (r) say('ok', 'Kundendaten gespeichert');
    if (r) {
      setCustEdit(false);
      focusScan();
    }
  };
  /** Rückfrage „Kundendaten geändert“ (§1.2 Punkt 3) – true = weiter (gespeichert oder verworfen) */
  const askCustChanged = async () => {
    const C = custRef.current;
    const v = await confirm({
      title: 'Kundendaten geändert',
      message: `${C.changedText()} geändert. Speichern?`,
      ok: 'Speichern',
      alt: 'Verwerfen',
      altDanger: true,
      cancel: 'Zurück'
    });
    if (v === 'alt') return true;
    if (v !== true) return false;
    return !!(await custRef.current.saveCustomer());
  };

  /* ---------------- Daten für Kacheln (Firma, Filiale, Arbeitsplatz stehen im Kopf: App.jsx .conn) ---------------- */
  const today = isoDay(new Date());
  const { data: resv } = useApi('/reservations', { to: today }, ['reservations']);
  const { data: openRentals } = useApi('/rentals', { filter: 'open', limit: 1000 }, ['rentals']);
  const { data: priceLists } = useApi('/price-lists', null, ['settings']);
  const priceList = priceListFor(priceLists, start)?.name || '';
  const resToday = useMemo(() => {
    const now = new Date();
    const list = (resv || []).filter((r) => RES_OPEN.includes(r.status) && r.start_at.slice(0, 10) <= today);
    // wie Reservierungen-Maske: „heute“ = Abholung heute, Zeit noch nicht vorbei; Verspätete getrennt (keine Doppelzählung)
    const late = list.filter((r) => toDate(r.start_at) < now).length;
    return { due: list.length - late, late };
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
  // gesperrte Kunden lädt die Theke wie die Nachname-Suche (§1.2, §4.1 „Aktion wie R1“) – die Akte bleibt Nebenaktion
  const uni = useUniSearch(uniTerm, LIMITS_LOW, undefined, UNI_OPTS);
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
    // andere Maske (Akte, Verleih, Details): Verlassen-Sperre wie alle Wege aus der Theke (§7.3) – bei „Zurück“ bleibt der
    // getippte Suchtext stehen. Offene Verleihe (go.contract, mit Deep-Link als path) springt die Theke selbst an (unten).
    if (go.path && !go.contract) {
      if (!(await canLeave())) return focusScan();
      clearTerm();
      return nav(go.path);
    }
    clearTerm();
    // offener Verleih aus der Trefferliste: direkt anspringen (wie /?vertrag=), ohne Navigation
    if (go.contract) {
      return enqueueJob(async () => {
        try {
          const r = await api.get(`/rentals/${go.contract}`);
          const same = await openContract(r);
          if (same != null) say('ok', same ? `${r.contract_no} · Kunde ist schon geladen` : `${r.contract_no} · ${customerName(r.customer || r)} geladen`);
        } catch (e) {
          toast.error(e);
        }
        focusScan();
      });
    }
    if (go.customer) return switchCustomer(go.customer);
    if (go.reservation) return takeOverReservation(go.reservation);
    if (go.create != null) return startNew(go.create);
    if (go.article) {
      try {
        const a = await lookupBarcode(go.article.barcode);
        if (a) queueArticle(a);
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
    uniRef.current.submit({ exec, onCode: queueArticle, codeChecked: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniTerm]);

  /* ---------------- Kunde wechseln / schließen (SPEC §1.2) ---------------- */
  /**
   * Kunde laden – ist ein anderer Vorgang offen, erst fragen (§4.4: Parken und wechseln / Positionen mitnehmen / Zurück;
   * nur Kundendaten geändert: §1.2 „Kundendaten geändert“). fromBand: Treffer der Nachname-Suche – der getippte Name war die
   * Suche, kein Neukunde. pin: Verträge, die nach dem Laden angeheftet erscheinen (Fall b: der Verleih des gescannten Artikels).
   * Laufkunden-Konto (§1.7): immer als Laufkunde (Band schreibgeschützt, nur berührte/angeheftete Verleihe, nur Karte/Bar) und
   * ohne Fortsetzen eines geparkten Laufkunden-Vorgangs – der gehört einem anderen Gast.
   */
  const switchCustomer = async (c, { fromBand = false, pin = [] } = {}) => {
    const D = dRef.current;
    const cur = D.sRef.current;
    if (cur.customer?.id === c.id) {
      say('ok', 'Kunde ist schon geladen');
      focusScan();
      return true;
    }
    const wk = isWalkinCust(c);
    const pickOpts = wk ? { walkin: true } : undefined;
    const loadedText = wk ? `${c.customer_no || ''} Laufkunde geladen`.trim() : `${c.customer_no || ''} ${customerName(c)} geladen`.trim();
    // 1. offenes Geld aus Rückgaben (fremde Verträge des Wechselziels gehen mit, §4.4)
    if (!(await askPending(c.id))) return false;
    carry.current = { customerId: c.id, ids: foreignOf(devRef.current.sRef.current.foreignTouched, c.id), pin };
    const info = custInfo();
    if (cur.customer || (info.isNew && !fromBand)) {
      const reasons = dirtyReasons(cur, info).filter((r) => !(fromBand && r.key === 'newCustomer'));
      const who = customerName(cur.customer) || customerName(info.form) || 'neuen Kunden';
      if (reasons.length && reasons.every((r) => r.key === 'customer')) {
        if (!(await askCustChanged())) {
          focusScan();
          return false;
        }
        await D.reset(false);
      } else if (reasons.length) {
        const take = cur.persons.some((p) => p.items.length) && !cur.reservation && !info.changed.length && !info.isNew;
        const v = await confirm({
          title: `Vorgang für ${who} offen`,
          message: reasonsBody(reasons, 'Der Vorgang bleibt unter „In Arbeit“, wenn Sie parken.'),
          ok: 'Parken und wechseln',
          ...(take && { alt: 'Positionen mitnehmen' }),
          cancel: 'Zurück'
        });
        if (!v) {
          focusScan();
          return false;
        }
        if (v === 'alt') {
          await D.pickCustomer(c, pickOpts);
          await waitDev(c.id);
          say('ok', `${loadedText} – Positionen mitgenommen`);
          return true;
        }
        D.park();
      } else {
        await D.reset(false);
      }
      custRef.current.reset();
      await tick();
      await tick();
    }
    const D2 = dRef.current;
    if (wk || !D2.resumeFor((x) => x.customer?.id === c.id)) await D2.pickCustomer(c, pickOpts);
    await waitDev(c.id);
    say('ok', loadedText);
    focusScan();
    return true;
  };

  /**
   * F12 / Esc im leeren Scanfeld / Kachel „Schließen“ / „Kunde schließen“ (§7.3): Vorgang mit anderen Gründen als
   * Kundendaten → „Verleih verwerfen?“ (Parken / Verwerfen / Zurück); Kundendaten geändert → „Kundendaten geändert“
   * (Speichern / Verwerfen / Zurück). Ergebnis: true = Schirm ist leer.
   */
  /**
   * Leerzustand herstellen (nach Schließen, Parken, F2/„Theke“): Band, Altverträge, Auswahl, Scanfeld und Ergebniszeile
   * leeren – nichts vom vorigen Kunden bleibt stehen. Der Entwurf selbst wird vorher geparkt bzw. verworfen.
   */
  const toIdle = () => {
    custRef.current.reset();
    devRef.current.clear();
    leftAt.current = Date.now();
    setSel(null);
    clearTerm();
    setStatus(null);
    focusScan();
    return true;
  };

  const closeFlow = async () => {
    if (modeRef.current) {
      endMode();
      return false;
    }
    if (!(await askPending())) return false;
    const D = dRef.current;
    const info = custInfo();
    const reasons = dirtyReasons(D.sRef.current, info);
    const other = reasons.filter((r) => r.key !== 'customer');
    if (other.length) {
      const v = await confirm({
        title: 'Verleih verwerfen?',
        message: reasonsBody(reasons, 'Das geht beim Verwerfen verloren. Parken legt den Vorgang unter „In Arbeit“.'),
        ok: 'Verwerfen',
        alt: 'Parken',
        cancel: 'Zurück',
        danger: true
      });
      if (v === 'alt') {
        D.park();
        return toIdle();
      }
      if (v !== true) {
        focusScan();
        return false;
      }
    }
    if (info.changed.length && !(await askCustChanged())) {
      focusScan();
      return false;
    }
    if (D.renting || D.dirty) await D.reset(false);
    return toIdle();
  };

  /** Werkzeug „Neuer Kunde“ / Suchtreffer „als neuen Kunden erfassen“: erst schließen (§7.3), dann Neukunde-Modus */
  const startNew = async (text = '') => {
    if (dRef.current.sRef.current.customer || custRef.current.isNew) {
      if (!(await closeFlow())) return;
      await tick();
    }
    fillNew(text);
  };

  /**
   * Reservierung auf einen leeren Schirm holen, ohne einen zweiten Vorgang für denselben Kunden zu beginnen (§4.4 Punkt 3):
   * 1. liegt sie schon „In Arbeit“ → dort weiter;
   * 2. hat ihr Kunde einen geparkten Verleih ohne Reservierung → fortsetzen und die Reservierung dort übernehmen (Nummer,
   *    Bruchschutz und Kaution bleiben, schon gescannte Artikel wandern auf die reservierten Plätze – wie „Reservierung
   *    übernehmen“ bei geladenem Kunden); hat er schon eine andere Reservierung → fragen, nie still ersetzen;
   * 3. sonst die Reservierung neu laden.
   * Ergebnis: Text für die Ergebniszeile, null = abgebrochen.
   */
  const reservationOnIdle = async (rid, owner, no) => {
    if (dRef.current.resumeFor((x) => x.reservation?.id === rid)) return `${no} – Verleih in Arbeit fortgesetzt`;
    const parked = findDraft((x) => x.customer?.id === owner && !x.walkin);
    if (parked) {
      const name = customerName(parked.s.customer);
      const other = parked.s.reservation;
      let v = true;
      if (other) {
        v = await confirm({
          title: `Verleih in Arbeit für ${name}`,
          message: `${name} hat schon einen geparkten Verleih mit ${other.reservation_no}. Diesen fortsetzen (${no} wird dann nicht übernommen) oder ${no} als eigenen Verleih ausgeben?`,
          ok: 'Fortsetzen',
          alt: `${no} getrennt ausgeben`,
          cancel: 'Zurück'
        });
        if (!v) return null;
      }
      if (v === true) {
        dRef.current.resume(parked.id);
        if (other) return `Verleih in Arbeit für ${name} fortgesetzt – ${no} nicht übernommen`;
        await tick();
        await tick();
        // frischer Stand des fortgesetzten Entwurfs (nicht der Abschluss von takeOver – der kennt noch den leeren Schirm)
        const D2 = dRef.current;
        const keep = D2.sRef.current.id === parked.id ? D2.sRef.current : parked.s;
        try {
          await D2.loadReservation(rid, keep);
        } catch (e) {
          toast.error(e);
          return `Verleih in Arbeit für ${name} fortgesetzt`;
        }
        return `Verleih in Arbeit für ${name} fortgesetzt – ${no} übernommen`;
      }
    }
    await dRef.current.loadReservation(rid).catch(toast.error);
    return `${no} übernommen`;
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
    const no = r.reservation_no || 'Reservierung';
    if (cur.customer?.id !== owner && !(await askPending(owner))) return;
    let text = `${no} übernommen`;
    if (cur.customer && cur.customer.id !== owner && dirtyReasons(cur).length) {
      const v = await confirm({
        title: `Vorgang für ${customerName(cur.customer)} offen`,
        message: reasonsBody(dirtyReasons(cur), 'Der Vorgang bleibt unter „In Arbeit“, wenn Sie parken.'),
        ok: 'Parken und wechseln',
        cancel: 'Zurück'
      });
      if (!v) return focusScan();
      D.park();
      await tick();
      await tick();
      text = await reservationOnIdle(rid, owner, no);
    } else if (cur.customer && cur.customer.id !== owner) {
      await D.reset(false);
      await tick();
      await tick();
      text = await reservationOnIdle(rid, owner, no);
    } else if (!cur.customer && !dRef.current.dirty) {
      // Leerzustand: auch hier zuerst ein geparkter Verleih desselben Kunden (kein zweiter Vorgang für ihn)
      text = await reservationOnIdle(rid, owner, no);
    } else {
      await D.takeOver(rid);
    }
    if (text) say('ok', text);
    focusScan();
  };

  /* ---------------- Scan-Router R1–R5 ---------------- */
  const labelOf = (a) => [a.brand, a.model].filter(Boolean).join(' ') || articleLabel(a) || a.category_name;
  /** Fehler/Warnung: tiefer Ton, Hinweisband und Ergebniszeile. key 'mode': Hinweis gehört zum Tausch-/Schadensmodus (endMode räumt ihn weg) */
  const bad = (text, tone = 'warn', key) => {
    beep(220, 200);
    dRef.current.setNote({ tone, text, ...(key && { key }) });
    say('bad', typeof text === 'string' ? text : '');
  };
  /** Hinweisband des Modus entfernen – fremde Hinweise (z. B. „Bindung neu einstellen“, §4.12) bleiben stehen */
  const dropModeNote = () => dRef.current.setNote((n) => (n?.key === 'mode' ? null : n));
  /**
   * Tausch-/Schadensmodus beenden (Esc, „Abbrechen“/„Aus“ in der Leiste, Kachel/Werkzeug erneut): die Aufforderung „… scannen“
   * darf nicht stehen bleiben – sonst wird der nächste Scan als Neuverleih gebucht, obwohl der Mitarbeiter tauschen wollte.
   */
  const endMode = () => {
    const k = modeRef.current?.kind;
    setMode(null);
    if (k === 'swap') say('info', 'Tausch abgebrochen – nichts getauscht');
    else if (k === 'damage') say('info', 'Schadensmodus aus');
    dropModeNote();
    focusScan();
  };
  /** Kachel/Werkzeug „Tauschen“/„Schaden“ als Umschalter: gleicher Modus → aus, anderer Modus → erst beenden */
  const toggleMode = (m) => {
    const k = modeRef.current?.kind;
    if (k) endMode();
    if (k === m.kind) return;
    setMode(m);
    focusScan();
  };

  /**
   * Vorschlag nach Rückgabe (SPEC §2.2): Person eines eigenen Altvertrags, deren Position eben zurückgebucht wurde und die
   * nicht in der Gruppe ist. Gilt genau für den nächsten Scan (takeSuggest leert ihn) und nur beim selben Kunden.
   */
  const suggestRef = useRef(null);
  const takeSuggest = () => {
    const x = suggestRef.current;
    suggestRef.current = null;
    return x;
  };
  const rememberReturn = (res) => {
    const cur = dRef.current.sRef.current;
    const mine = !!cur.customer && res.own && res.rental?.customer_id === cur.customer.id;
    const rp = mine ? res.rental.persons?.find((x) => x.id === res.item?.person_id) : null;
    const sug = rp ? suggestPersonAfterReturn(cur, rp, cur.customer) : null;
    suggestRef.current = sug ? { rp: sug, customerId: cur.customer.id } : null;
  };
  /** nach Fall f: Artikel liegt bei der Kundenperson und eben kam ein Gerät von X zurück → Hinweisband „Für X?“ */
  const offerSuggest = (a, idx, before, sug) => {
    const D = dRef.current;
    if (!sug || !before.customer || before.customer.blocked || sug.customerId !== before.customer.id || hasArticle(before, a.id)) return;
    const ps = applyArticle(before, a, idx ?? before.active).persons;
    const at = ps ? ps.findIndex((p) => p.items.some((x) => x.id === a.id)) : -1;
    if (at < 0 || !ps[at].is_customer) return;
    const { rp } = sug;
    D.setNote({
      tone: 'warn',
      key: 'suggest',
      text: <><b>{a.barcode}</b> liegt bei {ps[at].name || customerName(before.customer)}. Für <b>{rp.name}</b>?</>,
      action: [`Für ${rp.name}`, () => {
        const D2 = dRef.current;
        D2.set((x) => {
          const p = personFromRental(x, rp, x.customer);
          const y = { ...x, ...p };
          return { ...p, ...moveItem(y, a.id, y.active) };
        });
        D2.setNote(null);
        sayParts('ok', articleParts(a.barcode, labelOf(a), ` → ${rp.name} (neu)`));
        focusScan();
      }]
    });
  };

  /** Fall f: freier Artikel → neue Position (gesperrter Kunde → Hinweis) */
  const addNew = (a, idx) => {
    const D = dRef.current;
    const cur = D.sRef.current;
    if (cur.customer?.blocked) {
      beep(220, 200);
      D.setNote({ tone: 'danger', text: 'Kunde ist gesperrt – kein neuer Verleih' });
      return say('bad', 'Kunde ist gesperrt – kein neuer Verleih');
    }
    // Ziel wie applyArticle: ein reservierter Platz kann den Artikel zu einer anderen Person ziehen (§4.3 f)
    const { index: i, person: p } = articleTarget(cur, a, idx ?? cur.active);
    const who = p?.name || (p?.is_customer && cur.customer ? cur.customer.first_name || customerName(cur.customer) : '') || `Person ${i + 1}`;
    if (!D.addArticle(a, idx ?? cur.active)) return; // schon erfasst / nicht frei: der Hinweis sagt es, keine „(neu)“-Zeile
    sayParts('ok', articleParts(a.barcode, labelOf(a), ` → ${who} (neu)`));
  };

  /** Rückfrage a′/b′ „Eben erst ausgegeben“ (Fokus „Abbrechen“) – true = zurückbuchen */
  const askJustIssued = (a, dec) =>
    confirm({
      title: 'Eben erst ausgegeben',
      message: <p><b>{a.barcode} {labelOf(a)}</b> wurde eben erst ausgegeben ({fmtTime(dec.item?.issued_at)}, <span className="nowrap"><VNr no={dec.rental?.contract_no} />).</span> Wirklich zurückbuchen?</p>,
      width: 520,
      ok: 'Zurückbuchen',
      cancel: 'Abbrechen',
      focusCancel: true
    });

  /**
   * Ergebnis einer Rückbuchung zeigen (§4.5): Ergebniszeile, Rennen-Warnung, Fall h bei 404. expectNo: Verleih-Nr. des
   * erwarteten Verleihs aus dem Scan-Entscheid (Fall c/d: fremder Verleih, steht nicht in contracts).
   */
  const afterReturn = (barcode, res, expectRental, damage, expectNo) => {
    const D = dRef.current;
    if (res.corrected) {
      setTimeout(() => document.querySelector('.dk-mode [aria-label="Schadensgebühr"], .modal [aria-label="Schadensgebühr"]')?.focus(), 80);
      return res;
    }
    if (res.gone) {
      bad(`${barcode} ist schon zurück (an anderem Platz)`);
      return res;
    }
    if (!res.ok) return res;
    rememberReturn(res);
    if (damage && modeRef.current?.kind === 'damage') setMode(null);
    if (res.mismatch) {
      // nie die gebuchte Nummer einsetzen („nicht bei V-…3“ = dieselbe) – unbekannt → „dem erwarteten Verleih“
      const v = devRef.current.sRef.current;
      const want = expectNo || v.contracts.get(expectRental)?.contract_no || v.foreignTouched.get(expectRental)?.contract_no;
      D.setNote({ tone: 'danger', text: mismatchText(barcode, res.rental, want) });
    }
    sayParts(res.mismatch ? 'bad' : 'ok', returnParts(res.item, res.rental, res.late));
    return res;
  };
  const doReturn = async (a, { expectRental, expectNo, own, damage = null }) => {
    const res = await devRef.current.returnScan(a.barcode, { damage, expectRental, own });
    return afterReturn(a.barcode, res, expectRental, damage, expectNo);
  };

  /** zum Kunden eines Vertrags wechseln (Knopf „Zu Müller wechseln“, §4.4) */
  const switchTo = async (customerId) => {
    try {
      const c = await freshCustomer(customerId);
      dRef.current.setNote(null);
      await switchCustomer(c);
    } catch (e) {
      toast.error(e);
    }
  };
  const switchLabel = (r) => `Zu ${r.customer?.last_name || r.last_name || ownerName(r)} wechseln`;

  /** Tauschmodus (§4.8): Scan = neuer Artikel (Position gewählt) bzw. alte offene Position (ohne Auswahl) */
  const swapScan = async (a) => {
    const D = dRef.current;
    const V = devRef.current;
    const m = modeRef.current;
    const ctx = { customerId: D.sRef.current.customer?.id ?? null, walkin: !!D.sRef.current.walkin, contracts: V.sRef.current.contracts, draftIds: new Set(D.allIds) };
    let dec = decideSwap(a, m, ctx);
    if (dec.case === 'needRental') dec = decideSwap(a, m, { ...ctx, rental: await api.get(`/rentals/${dec.rentalId}`) });
    if (dec.error) {
      const t = {
        unknown: `Kein Artikel mit Barcode „${a?.barcode || ''}“`,
        inDraft: `${a.barcode} liegt schon im neuen Verleih – dort entfernen oder anderen scannen`,
        rented: `${a.barcode} ist verliehen (${dec.current?.contract_no || ''}) – anderen Artikel scannen`,
        notAvailable: `${a.barcode} ist nicht verfügbar: ${dec.statusText}`,
        notOwn: `${a.barcode} gehört nicht zu den offenen Geräten`
      }[dec.error];
      return bad(t, 'warn', 'mode');
    }
    if (dec.ok === 'pick') {
      setMode({ kind: 'swap', item: { ...dec.item, rental_id: dec.rentalId } });
      dropModeNote();
      return say('info', `Tausch: ${a.barcode} – jetzt neuen Artikel scannen`);
    }
    if (dec.otherCategory && !(await confirm({ title: 'Andere Kategorie', message: <p><b>{a.barcode}</b> ist <b>{a.category_name}</b>, nicht <b>{dec.item.category_name}</b>. Andere Kategorie – Preis wird neu berechnet, Z-Wert prüfen.</p>, width: 520, ok: 'Tauschen', cancel: 'Abbrechen', focusCancel: true })))
      return focusScan();
    const old = dec.item;
    const res = await V.swap(dec.rentalId, old.id, a.barcode);
    if (!res) return;
    setMode(null);
    dropModeNote();
    say('ok', `⇄ ${old.barcode} → ${a.barcode} getauscht · ${res.rental.contract_no}`);
    // Schuhtausch mit Bindungsfolge (§4.8): neuer Artikel ohne Z-Wert, dieselbe Person hat offene Ski mit Z-Wert
    if (!a.needs_din) {
      const pid = old.person_id;
      const ski = res.rental.items.some((i) => i.person_id === pid && !i.returned_at && i.needs_din);
      const person = res.rental.persons?.find((p) => p.id === pid);
      if (ski && person) setDinFor({ rentalId: res.rental.id, person, shoe: true });
    }
  };

  /** R4: Artikel nach Fall a–h (§4.3) – Entscheidung immer aus der frischen Server-Antwort a */
  const routeArticle = async (a, idx, sug = takeSuggest()) => {
    const D = dRef.current;
    const cur = D.sRef.current;
    const V = devRef.current;
    const vs = V.sRef.current;
    if (modeRef.current?.kind === 'swap') return swapScan(a);
    if (!a.current && hasArticle(cur, a.id)) {
      D.addArticle(a, idx);
      return say('bad', `${a.barcode} ist schon erfasst`);
    }
    const info = custInfo();
    const ctx = {
      customerId: cur.customer?.id ?? null,
      walkin: !!cur.walkin,
      dirty: dirtyReasons(cur, info).length > 0,
      isNew: info.isNew,
      blocked: !!cur.customer?.blocked,
      contracts: vs.contracts,
      index: openIndex(vs.contracts),
      returnedNow: vs.returnedNow,
      now: new Date()
    };
    let dec = decideArticle(a, ctx);
    if (dec.case === 'needRental') dec = decideArticle(a, { ...ctx, rental: await api.get(`/rentals/${dec.rentalId}`) });
    const m = modeRef.current;
    const damage = m?.kind === 'damage' && RETURN_CASES.includes(dec.case) ? { note: m.note, fee: m.fee } : null;
    const label = labelOf(a);
    const expectNo = dec.rental?.contract_no || a.current?.contract_no;
    switch (dec.case) {
      case 'a': {
        if (dec.justIssued && !(await askJustIssued(a, dec))) return say('info', `${a.barcode} nicht zurückgebucht`);
        if (dec.reload) await V.reload(dec.rentalId);
        return doReturn(a, { expectRental: dec.rentalId, expectNo, own: true, damage });
      }
      case 'b': {
        const c = await freshCustomer(dec.customerId);
        // Verleih anheften: beim Laufkunden (§1.7) ist er sonst nicht im Raster, auch wenn „Eben erst ausgegeben“ abgebrochen wird
        if (!(await switchCustomer(c, { pin: [dec.rentalId] }))) return;
        const who = isWalkinCust(c) ? 'Laufkunde' : customerName(c);
        if (dec.justIssued && !(await askJustIssued(a, dec))) return say('info', `${who} geladen – ${a.barcode} nicht zurückgebucht`);
        const res = await doReturn(a, { expectRental: dec.rentalId, expectNo, own: true, damage });
        if (res?.ok) say('ok', `Rückgabe ${a.barcode} · ${isWalkinCust(c) ? 'Laufkunde' : `Kunde ${who}`} geladen`);
        return;
      }
      case 'c': {
        const owner = dec.rental.customer || { first_name: a.current.first_name, last_name: a.current.last_name };
        const name = customerName(owner);
        const v = await confirm({
          title: `Artikel gehört ${name} (${dec.rental.contract_no})`,
          message: <p><b>{a.barcode} {label}</b> ist an <b>{name}</b> verliehen{dec.justIssued ? ` – eben erst ausgegeben (${fmtTime(dec.item?.issued_at)})` : ''}. Der Vorgang hier hat keinen Kunden.{m?.kind === 'damage' ? <> Der Schadensmodus gilt hier nicht – es wird <b>ohne Schaden</b> zurückgebucht.</> : null}</p>,
          width: dec.adopt ? 560 : 520,
          ...(dec.adopt ? { ok: `${owner.last_name || name} übernehmen und zurückbuchen`, alt: 'Nur zurückbuchen' } : { ok: 'Nur zurückbuchen' }),
          cancel: 'Abbrechen',
          focusCancel: true
        });
        if (!v) return focusScan();
        if (v === true && dec.adopt) {
          const c = await freshCustomer(dec.customerId);
          carry.current = { customerId: c.id, ids: [], pin: [dec.rentalId] };
          await D.pickCustomer(c, { keepDiscount: true, walkin: isWalkinCust(c) });
          if (!(await waitDev(c.id))) return;
          return doReturn(a, { expectRental: dec.rentalId, expectNo, own: true });
        }
        const res = await doReturn(a, { expectRental: dec.rentalId, expectNo, own: false });
        if (res?.ok && !res.mismatch) D.setNote({ tone: 'warn', text: foreignReturnText(a.barcode, res.rental), action: [switchLabel(res.rental), () => switchTo(res.rental.customer_id)] });
        return;
      }
      case 'd': {
        const name = customerName(dec.rental.customer || a.current);
        const ok = await confirm({
          title: 'Artikel gehört einem anderen Kunden',
          message: <p><b>{a.barcode} {label}</b> ist an <b>{name}</b> verliehen <span className="nowrap">(<VNr no={dec.rental.contract_no} />,</span> fällig {fmtDue(dec.rental.end_at)}). Jetzt dort zurückbuchen?</p>,
          width: 520,
          ok: 'Dort zurückbuchen',
          cancel: 'Abbrechen',
          danger: true
        });
        if (!ok) return say('info', `${a.barcode} nicht zurückgebucht`);
        const res = await doReturn(a, { expectRental: dec.rentalId, expectNo, own: false });
        if (res?.ok && !res.mismatch) D.setNote({ tone: 'warn', text: foreignReturnText(a.barcode, res.rental), action: [switchLabel(res.rental), () => switchTo(res.rental.customer_id)] });
        return;
      }
      case 'e': {
        beep(300, 200);
        D.setNote({
          tone: 'warn',
          text: <><b>{a.barcode}</b> ist eben zurückgekommen ({fmtTime(dec.returnedAt)}). Neu verleihen?</>,
          action: ['Neu verleihen', () => { dRef.current.setNote(null); addNew(a, idx); focusScan(); }]
        });
        return say('bad', `${a.barcode} ist eben zurückgekommen`);
      }
      case 'h': {
        await V.reload(dec.rentalId);
        return bad(`${a.barcode} ist schon zurück (an anderem Platz)`);
      }
      case 'f':
        addNew(a, idx);
        return offerSuggest(a, idx, cur, sug);
      default:
        beep(220, 200);
        D.setNote({ tone: 'warn', text: <><b>{a.barcode}</b> · {label} ist nicht verfügbar: {dec.statusText || statusText(a.status)}</> });
        return say('bad', `${a.barcode} nicht verfügbar: ${dec.statusText || statusText(a.status)}`);
    }
  };

  /** Vertrag anspringen (R2, Heute-Liste, §7.4 vertrag=): Kunde laden (gleicher Kunde → nicht neu), anheften, Kopf wählen. Ergebnis: true = Kunde war schon geladen, false = gewechselt, null = abgebrochen */
  const openContract = async (r) => {
    const same = dRef.current.sRef.current.customer?.id === r.customer_id;
    if (!same) {
      const c = await freshCustomer(r.customer_id);
      if (!(await switchCustomer(c))) return null;
    }
    await devRef.current.pin(r.id);
    setSel(`h${r.id}`);
    return same;
  };

  /**
   * Reservierung nicht mehr offen (§4.2 R3, auch ?reservation=): abgeholt → Hinweis mit Verleih-Nr. und Knopf „Verleih laden“
   * (Verleih über rental_id der Reservierung; fehlt er, ohne Nummer), storniert/nicht erschienen → Hinweis mit Status
   */
  const resClosed = async (r) => {
    const no = r.reservation_no;
    if (r.status !== 'picked_up') return bad(`Reservierung ${no} ist ${RES_STATE[r.status] || r.status}`);
    let rental = null;
    if (r.rental_id) {
      try {
        rental = await api.get(`/rentals/${r.rental_id}`);
      } catch {
        rental = null;
      }
    }
    const text = `Reservierung ${no} wurde bereits abgeholt${rental ? ` (${rental.contract_no})` : ''}`;
    beep(220, 200);
    dRef.current.setNote({
      tone: 'warn',
      text,
      action: rental
        ? ['Verleih laden', () => enqueueJob(async () => {
          dRef.current.setNote(null);
          const same = await openContract(rental);
          if (same == null) return;
          say('ok', same ? `${rental.contract_no} · Kunde ist schon geladen` : `${rental.contract_no} · ${customerName(rental.customer || rental)} geladen`);
          focusScan();
        })]
        : undefined
    });
    say('bad', text);
  };

  const route = async ({ kind: k, code }, idx) => {
    const D = dRef.current;
    const sug = takeSuggest(); // jeder Scan verbraucht den Vorschlag nach Rückgabe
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
        D.setNote({ tone: 'danger', text: <>Verleih <b>{code}</b> nicht gefunden</> });
        return say('bad', `Verleih ${code} nicht gefunden`);
      }
      const same = await openContract(r);
      if (same == null) return;
      if (r.status === 'cancelled') dRef.current.setNote({ tone: 'warn', text: <>Verleih <b>{code}</b> ist storniert.</> });
      return say('ok', same ? `${code} · Kunde ist schon geladen` : `${code} · ${customerName(r)} geladen`);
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
      return resClosed(r);
    }
    if (k === 'article') {
      const a = await lookupBarcode(code);
      if (a) return routeArticle(a, idx, sug);
      if (modeRef.current?.kind === 'swap') return bad(`Kein Artikel mit Barcode „${code}“`, 'warn', 'mode');
      // R5: kein Artikel – als Text suchen (Trefferliste über dem Feld)
      searchAfter.current = true;
      setTerm(code);
      setForce(true);
      return say('bad', `Kein Artikel mit Barcode „${code}“`);
    }
  };

  /** Warteschlange: Scans laufen streng nacheinander (zweiter Scan wartet auf die Antwort des ersten) */
  const queue = useRef(Promise.resolve());
  const enqueueJob = (fn) => {
    setPending((n) => n + 1);
    queue.current = queue.current
      .then(fn)
      .catch((e) => {
        beep(220, 200);
        toast.error(e);
      })
      .finally(() => setPending((n) => n - 1));
  };
  const enqueue = (k, idx) => enqueueJob(() => route(k, idx));
  /** Artikel aus Liste/Auswahl (UniSearch, Ohne Barcode, Zeilenaktion neu bestimmen) – ebenfalls in die Warteschlange */
  const queueArticle = (a, idx) => enqueueJob(() => routeArticle(a, idx));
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
      uni.submit({ exec, onCode: queueArticle, codeChecked: true });
      return;
    }
    clearTerm();
    enqueue(k);
  };

  /** Pfeil ↓ aus dem leeren Scanfeld: in die Heute-Liste bzw. ins Raster (zuletzt gescannte Zeile) */
  const intoRows = (e) => {
    // Strg+↑/↓ wechselt die Person (eigener Handler) – nie zugleich ins Raster springen
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    if (term || !['ArrowDown', 'ArrowUp'].includes(e.key)) return false;
    if (idle) {
      const b = [...document.querySelectorAll('.dk-today-list .td-act')];
      if (!b.length) return false;
      e.preventDefault();
      (e.key === 'ArrowDown' ? b[0] : b.at(-1)).focus();
      return true;
    }
    const rows = [...document.querySelectorAll('.dk-grid [data-row]')];
    if (!rows.length) return false;
    e.preventDefault();
    const fl = (d.flash && document.querySelector(`.dk-grid [data-row="n${d.flash.id}"]`)) || (flashOld && document.querySelector(`.dk-grid [data-row="o${flashOld.id}"]`));
    const el = fl || (e.key === 'ArrowDown' ? rows[0] : rows.at(-1));
    setSel(el.dataset.row);
    el.focus();
    return true;
  };
  const onScanKey = (e) => {
    const mod = e.ctrlKey || e.altKey || e.metaKey;
    if (!mod && uni.showing && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && uni.move(e.key === 'ArrowDown' ? 1 : -1)) return e.preventDefault();
    if (intoRows(e)) return;
    if (e.key === 'Enter' && e.shiftKey && uni.showing) {
      e.preventDefault();
      uni.submit({ exec, onCode: queueArticle, alt: true, codeChecked: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (term) clearTerm();
      else closeFlow();
    }
  };

  useScanCapture({
    scanRef,
    enabled: true,
    onScan: (code) => routeCode(code),
    onType: () => setMenu(null),
    focusScan,
    // Scanner-Salve an stehengebliebenen Text („xyzq“ nach „Nichts gefunden“, „Hub“ der Namenssuche): nur der Scan zählt
    onBurst: (code) => {
      clearTerm();
      routeCode(code);
    }
  });

  /* ---------------- Scans während Rückfragen (§4.10) ---------------- */
  const buf = useModalScanBuffer({
    onRelease: (codes, at) => {
      if (leftAt.current > at) {
        beep(220, 200);
        dRef.current.setNote({ tone: 'danger', text: `${codes.length} ${codes.length === 1 ? 'Scan' : 'Scans'} während der Rückfrage verworfen: ${codes.join(', ')} – bitte erneut scannen` });
        return;
      }
      codes.forEach((c) => routeCode(c));
    }
  });
  const heldEl = buf.open && buf.held.length ? heldTarget() : null;

  /* ---------------- Zeilen- und Kopfaktionen der Altverträge (§3.2) ---------------- */
  const withBusy = async (fn) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  };
  /** Rückfrage „Alle zurück“ mit Liste der nicht gescannten Teile (§4.9) – rentals: Verträge mit offenen Positionen */
  const askAllBack = (rentals) => {
    const n = rentals.reduce((t, r) => t + openItems(r).length, 0);
    return confirm({
      title: rentals.length === 1 ? `Alle zurück – ${rentals[0].contract_no}` : `Alle zurück – ${rentals.length} Verleihe`,
      message: (
        <>
          <p>{n === 1 ? 'Dieser Artikel wurde nicht gescannt:' : `Diese ${n} Artikel wurden nicht gescannt:`}</p>
          <ul className="dk-confirm-list">
            {rentals.flatMap((r) => openItems(r).map((i) => <li key={i.id}>{i.barcode} {itemLabel(i)}{rentals.length > 1 ? ` · ${r.contract_no}` : ''}</li>))}
          </ul>
        </>
      ),
      ok: 'Alle zurückbuchen',
      cancel: 'Abbrechen',
      focusCancel: true
    });
  };
  const allBackOne = async (r) => {
    if (!(await askAllBack([r]))) return focusScan();
    const res = await devRef.current.returnAll(r.id);
    if (res) say('ok', `↩ Alle zurück · ${r.contract_no}${Number(res.late_fee) > 0.009 ? ` (Verspätung ${fmtMoney(res.late_fee)})` : ''}`);
    focusScan();
  };
  const allBackMany = async () => {
    const list = devRef.current.list.filter((r) => isOpen(r) && openItems(r).length);
    if (!list.length) return;
    if (!(await askAllBack(list))) return focusScan();
    const { done, failed } = await devRef.current.returnAllMany(list.map((r) => r.id));
    if (failed) toast.warn(`${done.length} von ${list.length} Verleihen zurückgebucht – Fehler bei ${list.find((r) => r.id === failed)?.contract_no}`);
    else say('ok', `↩ Alle zurück · ${done.map((r) => r.contract_no).join(', ')}`);
    focusScan();
  };
  /** Vertrag öffnen (Kopf/Zeile): andere Maske – Verlassen-Sperre fragt bei offenem Geld */
  const gotoContract = async (id) => {
    if (await canLeave()) nav(`/vertraege/${id}`);
  };
  const onHead = async (k, r) => {
    const V = devRef.current;
    if (k === 'all') return allBackOne(r);
    if (k === 'extend') return setExtendR(r);
    if (k === 'adjust') return setAdjustR(r);
    if (k === 'dup') return openPrint(`/print/contract/${r.id}?copy=1`);
    if (k === 'open') return gotoContract(r.id);
    if (k === 'waive') {
      if (await V.waive(r.id)) say('ok', `Verspätung erlassen · ${r.contract_no}`);
      return focusScan();
    }
  };
  const onRow = async (k, row) => {
    const V = devRef.current;
    const { r, it } = row;
    switch (k) {
      case 'return': {
        const res = await V.returnRow({ rentalId: r.id, item: it });
        if ('redo' in res) {
          if (res.redo) await routeArticle(res.redo);
          else bad(`${it.barcode} ist schon zurück (an anderem Platz)`);
          return focusScan();
        }
        afterReturn(it.barcode, res, r.id, null);
        return focusScan();
      }
      case 'damage':
        return setDmgFor(row);
      case 'swap':
        setMode({ kind: 'swap', item: { ...it, rental_id: r.id } });
        dropModeNote();
        say('info', `Tausch: ${it.barcode} – neuen Artikel scannen`);
        return focusScan();
      case 'din':
        return setDinFor({ rentalId: r.id, person: personOf(r, it), shoe: false });
      case 'person': {
        const rp = personOf(r, it);
        if (!rp) return toast.info('Position ohne Person');
        if (!dRef.current.sRef.current.customer) return toast.info('Zuerst einen Kunden laden');
        d.set((x) => personFromRental(x, rp, x.customer));
        say('ok', `${rp.name} übernommen – nächster Scan geht an ${rp.name}`);
        return focusScan();
      }
      case 'price':
        if (!manager) return toast.warn('Nur Leitung');
        return setPriceFor(row);
      case 'remove': {
        if (!manager) return toast.warn('Nur Leitung');
        const ok = await confirm({ title: 'Position stornieren?', message: <p><b>{it.barcode} {itemLabel(it)}</b> wird aus <VNr no={r.contract_no} /> entfernt (Preis entfällt).</p>, width: 520, ok: 'Stornieren', cancel: 'Abbrechen', danger: true });
        if (ok && (await V.removeItem(r.id, it.id))) say('ok', `${it.barcode} storniert · ${r.contract_no}`);
        return focusScan();
      }
      case 'reissue': {
        const res = await V.reissue(it, r.id);
        if (res.ok) {
          say('ok', `↺ ${it.barcode} wieder ausgegeben · ${r.contract_no}`);
          if (res.fixFailed) dRef.current.setNote({ tone: 'danger', text: `Wieder ausgegeben, aber Preis/Verspätung nicht korrigiert – bitte ‚Anpassen‘ (${r.contract_no})`, action: ['Anpassen', () => setAdjustR(res.rental)] });
          else if (res.lateUnknown) dRef.current.setNote({ tone: 'warn', text: `Verspätung dieser Rückgabe bitte prüfen (Anpassen, ${r.contract_no})`, action: ['Anpassen', () => setAdjustR(res.rental)] });
        } else if (res.closed) {
          dRef.current.setNote({
            tone: 'warn',
            text: `${r.contract_no} ist schon geschlossen – die Rückgabe lässt sich nicht zurücknehmen. Artikel als neue Position verleihen (Ende wie ${r.contract_no}) und Preis anpassen.`,
            action: ['Als neue Position', async () => {
              dRef.current.setNote(null);
              const a = await lookupBarcode(it.barcode).catch(() => null);
              if (!a) return;
              dRef.current.set({ end: res.rental.end_at, daysSet: true });
              queueArticle(a);
            }]
          });
        } else if (res.cancelled) bad(`${r.contract_no} ist storniert`);
        else if (res.article) bad(`${it.barcode} ist inzwischen ${res.article.current ? `verliehen an ${customerName(res.article.current)} (${res.article.current.contract_no})` : statusText(res.article.status)}`);
        return focusScan();
      }
      case 'credit': {
        const q = await V.creditSuggest(r, it);
        if (!q) return;
        if (!(q.credit > 0.009)) {
          toast.info('Keine Gutschrift – genutzte Tage kosten gleich viel');
          return focusScan();
        }
        return setCreditInfo({ item: it, rental: r, q });
      }
      case 'open':
        return gotoContract(r.id);
      default:
    }
  };

  /* ---------------- Live: Entwurfsartikel inzwischen vergeben (§7.5) ---------------- */
  const checkDraft = async () => {
    const list = dRef.current.sRef.current.persons.flatMap((p) => p.items);
    if (!list.length) return setStale((m) => (m.size ? new Map() : m));
    const out = new Map();
    await Promise.all(
      list.map(async (it) => {
        try {
          const a = await api.get(`/articles/barcode/${encodeURIComponent(it.barcode)}`);
          if (a.current) out.set(it.id, `inzwischen verliehen (${a.current.contract_no})`);
          else if (a.status !== 'available') out.set(it.id, `inzwischen ${statusText(a.status)}`);
        } catch {
          /* still – beim Kassieren prüft der Server */
        }
      })
    );
    setStale(out);
  };
  const checkRef = useRef(checkDraft);
  checkRef.current = checkDraft;
  const artTimer = useRef(null);
  useLive(['articles'], () => {
    clearTimeout(artTimer.current);
    artTimer.current = setTimeout(() => checkRef.current(), 300);
  });
  useEffect(() => () => clearTimeout(artTimer.current), []);
  const wasConn = useRef(undefined);
  useEffect(() => {
    if (wasConn.current === false && connected === true) checkRef.current();
    wasConn.current = connected;
  }, [connected]);

  /* ---------------- Laufkunde (§1.7) ---------------- */
  /**
   * Laufkunde-Konto laden (Knopf „Laufkunde“, F9 ohne Kunde, „Wieder öffnen“): Kunde = Konto aus der Einstellung, Band
   * schreibgeschützt, erste Person ist eine normale Person ohne Namen. pin: Verträge, die danach angezeigt werden sollen.
   * Ergebnis true = geladen.
   */
  const startWalkin = async ({ pin = [] } = {}) => {
    if (!walkinNo) {
      toast.info('In den Einstellungen keinen Laufkunden festgelegt');
      return false;
    }
    let c;
    try {
      const list = await api.get('/customers', { q: walkinNo, limit: 5 });
      const hit = list.find((x) => String(x.customer_no || '').toUpperCase() === walkinNo.toUpperCase());
      if (!hit) {
        beep(220, 200);
        toast.error(`Laufkunde ${walkinNo} nicht gefunden – Einstellungen prüfen`);
        return false;
      }
      c = await freshCustomer(hit.id).catch(() => hit);
    } catch (e) {
      toast.error(e);
      return false;
    }
    const D = dRef.current;
    const cur = D.sRef.current;
    if (cur.customer && !(cur.customer.id === c.id && cur.walkin)) {
      if (!(await switchCustomer(c))) return false;
      await tick();
    }
    if (custRef.current.isNew) custRef.current.reset();
    if (!(dRef.current.sRef.current.customer?.id === c.id && dRef.current.sRef.current.walkin)) await dRef.current.pickCustomer(c, { walkin: true });
    await waitDev(c.id);
    for (const id of pin) await devRef.current.pin(id);
    say('info', 'Laufkunde – Name der Person eintragen, dann scannen');
    return true;
  };

  /* ---------------- Kassieren (§6.2–§6.4) ---------------- */
  const lateMap = useLateSoonMany(dev.contracts, new Date(), settings, dev.waived);
  /** „Wieder öffnen“ nach dem Kassieren: Kunde neu laden, eben gespeicherte/kassierte Verträge anheften */
  const reopen = async (r) => {
    setStatus(null);
    const pin = [r.rentalId, ...(r.paidIds || [])].filter(Boolean);
    if (r.walkin) return startWalkin({ pin });
    if (!r.customer) return;
    try {
      const c = await freshCustomer(r.customer.id);
      if (!(await switchCustomer(c))) return;
      for (const id of pin) await devRef.current.pin(id);
    } catch (e) {
      toast.error(e);
    }
  };
  const co = useCheckout({
    draft: d,
    devices: dev,
    cust,
    lateRest: lateMap,
    walkin: !!s.walkin,
    focusScan,
    onConflict: () => checkRef.current(),
    onDone: (r) => {
      if (r.rentalId) {
        lastSavedRental = { id: r.rentalId, no: r.contractNo };
        setLastSaved(lastSavedRental);
      }
      // G9: Schirm leer – ohne neuen Verleih steht der Entwurf noch (Kunde, ggf. Personen): offene Angaben parken, sonst leeren
      const D = dRef.current;
      if (D.sRef.current.customer || D.renting) {
        if (dirtyReasons(D.sRef.current, {}).some((x) => x.key !== 'customer')) D.park();
        else D.reset(false);
      }
      devRef.current.clear();
      leftAt.current = Date.now();
      setSel(null);
      clearTerm();
      const again = () => reopen(r);
      setStatus({ tone: 'ok', text: r.text, parts: resultParts(r.text), action: ['Wieder öffnen', again] });
      toast(
        <span className="toast-line">
          {r.text}
          <button type="button" className="toast-act" onClick={again}>Wieder öffnen</button>
        </span>,
        8000
      );
      // fremde Verleihe mit offenem Geld (Fall d) gehen mit dem Leeren aus dem Blick – melden wie beim Schließen (§4.4 Punkt 1),
      // mit „Zu <Name> wechseln“: kassiert wird dort (Q15)
      for (const f of r.foreignLeft || []) {
        toast.warn(
          <span className="toast-line">
            {leftBehindText(f)}
            <button type="button" className="toast-act" onClick={() => switchTo(f.customer_id)}>{switchLabel(f)}</button>
          </span>
        );
      }
      focusScan();
    },
    // Teilfehler: Schirm bleibt beim Kunden – Kunde (falls der Entwurf schon gespeichert und geleert ist) und Verträge neu laden
    onPartial: async (rep) => {
      const c = rep.customer;
      if (!c) return;
      const D = dRef.current;
      try {
        if (D.sRef.current.customer?.id !== c.id) {
          const fresh = await freshCustomer(c.id).catch(() => c);
          await D.pickCustomer(fresh, rep.walkin ? { walkin: true } : undefined);
          await waitDev(c.id);
        } else await devRef.current.reloadAll();
        for (const id of [rep.newId, ...rep.paidIds].filter(Boolean)) await devRef.current.pin(id);
      } catch (e) {
        toast.error(e);
      }
    }
  });
  // Neukunde mit Nachname: Sperrgründe wie mit Kunde (angelegt wird beim Kassieren, §6.3 Schritt 2)
  const staleIt = items.find((it) => stale.has(it.id));
  const reasonNow =
    (staleIt && `${staleIt.barcode} ist inzwischen nicht mehr frei – Zeile entfernen`) ||
    (newOk
      ? blockReasonOf({ customer: true, itemCount: items.length, dateBad: d.dateBad, badPeriod: d.badPeriod, badDiscount: totals.badDiscount, depositNoType: totals.depositNoType, pricesLoading: d.pricesLoading })
      : d.blockReason);
  // ohne Kunde und Nachname mit eingerichtetem Laufkunden fragt F9 „Als Laufkunde verbuchen?“ (§1.7) statt zu sperren
  const walkinAsk = !!walkinNo && !customer && !newOk;
  /**
   * F9 / Knopf „Kassieren“: Laufkunde-Rückfrage, Name der Person beim Laufkunden, Sperrgrund des neuen Verleihs; den Rest
   * (nichts zu kassieren, kommende Verspätung „Teilbetrag jetzt kassieren?“) prüft useCheckout beim Öffnen.
   */
  const openRef = useRef(null);
  const openCheckout = async () => {
    if (co.dialog || co.running.current) return;
    // Arbeitsplatz ohne Kasse (System › Dieser Arbeitsplatz): Kassieren gesperrt – F9, Knopf und Menü
    if (!profile.pay) {
      toast.info(NO_PAY);
      return focusScan();
    }
    const D = dRef.current;
    const cur = D.sRef.current;
    const its = cur.persons.flatMap((p) => p.items);
    const C = custRef.current;
    const newNow = !cur.customer && C.isNew && String(C.sRef.current.form.last_name || '').trim() !== '';
    if (its.length && !cur.customer && !newNow && walkinNo) {
      const ok = await confirm({
        title: 'Als Laufkunde verbuchen?',
        message: `Kein Kunde gewählt. ${its.length === 1 ? 'Die Position' : `Die ${its.length} Positionen`} auf den Laufkunden (${walkinNo}) buchen? Laufkunden zahlen sofort (Karte oder Bar).`,
        ok: 'Laufkunde',
        cancel: 'Zurück',
        focusCancel: true
      });
      if (!ok) return focusScan();
      if (!(await startWalkin())) return focusScan();
      await tick();
      await tick();
      return openRef.current();
    }
    if (cur.walkin && its.length) {
      const i = cur.persons.findIndex((p) => p.items.length && /^(Person \d+)?$/.test(String(p.name || '').trim()));
      if (i >= 0) {
        toast.warn('Laufkunde: Name der Person fehlt');
        D.set({ active: i });
        setTimeout(() => document.querySelector('.dk [aria-label="Name der Person"]')?.focus(), 60);
        return;
      }
    }
    if (its.length && reasonNow) {
      toast.warn(reasonNow);
      return focusScan();
    }
    // Theke & Warnungen (§8.3): Pflichtfelder beim Kassieren eines neuen Verleihs (nicht Laufkunde), Hinweis ohne Kaution
    if (its.length && !cur.walkin && (cur.customer || newNow)) {
      const miss = missingRequired(settings, C.sRef.current.form);
      if (miss.length) {
        const text = `${miss.map(([, l]) => l).join(', ')} ${miss.length === 1 ? 'fehlt' : 'fehlen'}`;
        toast.warn(text);
        if (opt(settings, 'desk_required_enforce')) {
          say('bad', text);
          return focusField(miss[0][0]);
        }
      }
      if (opt(settings, 'desk_warn_no_deposit') && !(Number(cur.deposit?.amount) > 0) && !cur.deposit?.type) toast.warn('Verleih ohne Kaution');
    }
    co.open();
  };
  openRef.current = openCheckout;
  /** „Erlassen“ im Kassieren-Panel (§4.6): Verspätung auf 0, der Dialog baut den Plan danach selbst neu */
  const waiveInPanel = async (id) => {
    const r = devRef.current.sRef.current.contracts.get(id);
    if (await devRef.current.waive(id)) say('ok', `Verspätung erlassen · ${r?.contract_no || ''}`);
  };

  /* ---------------- Personen, Tage, Rabatt ---------------- */
  const addPerson = () => {
    if (customer) return d.addPerson();
    if (!newOk) return toast.info('Zuerst einen Kunden wählen');
    // Neukunde: erste Person ist der Kunde selbst (Platzhalter, wird beim Anlegen zur Kundenperson), dazu die neue
    d.set((x) => {
      const ps = x.persons.length ? x.persons : [newPerson({ name: '' })];
      return { persons: [...ps, newPerson({ name: '' })], active: ps.length };
    });
    setTimeout(() => document.querySelector('.dk [aria-label="Name der Person"]')?.focus(), 60);
  };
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
      // wie die Knöpfe „Vorherige/Nächste Person“ (SPEC §2.2): danach ins Scanfeld – außer aus Feld oder Rasterzeile
      backToScan();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [backToScan]);

  // Strg+←/→: vorheriger/nächster Kunde wie ◀ ▶ (nicht in Dialogen). In Feldern mit Text springt Strg+← wie gewohnt
  // wortweise – dort nur im leeren Scanfeld; andere Eingabefelder, Auswahllisten und Textbereiche bleiben ausgenommen.
  const histRef = useRef(null);
  useEffect(() => {
    const h = (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(e.key) || document.querySelector(OVERLAY)) return;
      const t = e.target;
      const field = t?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
      if (field && !(field.tagName === 'INPUT' && field.closest('[role="search"]') && !field.value)) return;
      const a = e.key === 'ArrowLeft' ? histRef.current?.back : histRef.current?.fwd;
      if (!a?.on || !a.fn) return;
      e.preventDefault();
      a.fn();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // Strg+S: Kunde speichern/anlegen – überall auf dem Schirm (Browser-„Speichern unter“ nie), nicht in Dialogen
  useSaveKey(() => saveBand());

  useFKeys({
    F9: { label: 'Kassieren', fn: openCheckout, go: true },
    F10: { label: 'Person hinzufügen', fn: addPerson, disabled: !customer && !newOk },
    F11: { label: 'Ohne Barcode', fn: () => openPicker('') },
    F12: { label: 'Schließen', fn: closeFlow }
  });

  // Menüzeile: „In Arbeit“ setzt einen Verleih fort, „Theke“ legt einen offenen zur Seite (wie bisher auf /)
  useEffect(() => {
    const st = loc.state;
    if (st?.resume && st.resume !== s.id) {
      // Chip „In Arbeit … fortsetzen“ auf derselben Maske (App.go fragt dann nicht): wie F2 erst offenes Geld aus Rückgaben
      // (§4.4 Punkt 1; Kunde des Ziel-Entwurfs fragt für seine fremden Verleihe nicht), dann den jetzigen Vorgang parken
      // bzw. – nur Kunde ohne dirty-Gründe – ohne „In Arbeit“-Eintrag schließen (§7.3). „Zurück“ lässt alles stehen.
      const target = st.resume;
      askPending(getDraft(target)?.s?.customer?.id).then((ok) => {
        if (!ok || !getDraft(target)) return;
        const D = dRef.current;
        const cur = D.sRef.current;
        if (dirtyReasons(cur, custInfo()).length) D.park();
        else dropDraft(cur.id);
        D.resume(target);
      });
    } else if (st?.resume || !st) focusScan();
    else if (st?.home && (d.renting || custRef.current.isNew || devRef.current.sRef.current.foreignTouched.size)) {
      // F2/„Theke“ (§7.3): erst offenes Geld aus Rückgaben, dann nur parken, wenn es etwas zu bewahren gibt (dirty, §1.2) –
      // ein nur geladener Kunde (auch mit Rückgaben) wird ohne „In Arbeit“-Eintrag geschlossen
      askPending().then(async (ok) => {
        if (!ok) return;
        const D = dRef.current;
        if (dirtyReasons(D.sRef.current, custInfo()).length) D.park();
        else if (D.renting || D.dirty) await D.reset(false);
        toIdle();
      });
    } else if (st?.home) {
      // leere Theke nach F2, Menü „Theke“ oder Marke (auch von einer anderen Seite her): Fokus ins Scanfeld, damit
      // Einfügemarke, Fokusrahmen und Pfeil-/Enter-Bedienung gleich da sind – focusScan lässt offene Dialoge in Ruhe
      focusScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.key]);

  /*
   * Deep-Links (§7.4): ?customer=<id>, ?reservation=<id>, ?vertrag=<id>, ?artikel=<code> (aus einer Liste gewählt),
   * ?scan=<code> (wie ein Scan im Scanfeld). Laufen über die Warteschlange (nach dem Laden bzw. vorherigen Scans) mit den
   * Wechselregeln §4.4; die Parameter werden danach mit replace entfernt (Zurück im Browser lädt nicht erneut).
   */
  const [params, setParams] = useSearchParams();
  const linkKey = ['customer', 'reservation', 'vertrag', 'artikel', 'scan'].some((k) => params.has(k)) ? params.toString() : '';
  useEffect(() => {
    if (!linkKey) return;
    const p = new URLSearchParams(linkKey);
    setParams({}, { replace: true });
    const notFound = (e, text) => {
      beep(220, 200);
      if (e?.status === 404) {
        toast.error(text);
        say('bad', text);
      } else toast.error(e);
    };
    enqueueJob(async () => {
      const cid = p.get('customer');
      if (cid) {
        let c = null;
        try {
          c = await freshCustomer(cid);
        } catch (e) {
          notFound(e, 'Kunde nicht gefunden');
        }
        if (c) await switchCustomer(c);
      }
      const rid = p.get('reservation');
      if (rid) {
        let r = null;
        try {
          r = await api.get(`/reservations/${encodeURIComponent(rid)}`);
        } catch (e) {
          notFound(e, 'Reservierung nicht gefunden');
        }
        if (r && RES_OPEN.includes(r.status)) await takeOverReservation(r.id, r);
        else if (r) await resClosed(r);
      }
      const vid = p.get('vertrag');
      if (vid) {
        let r = null;
        try {
          r = await api.get(`/rentals/${encodeURIComponent(vid)}`);
        } catch (e) {
          notFound(e, 'Verleih nicht gefunden');
        }
        if (r) {
          const same = await openContract(r);
          if (same != null) {
            if (r.status === 'cancelled') dRef.current.setNote({ tone: 'warn', text: <>Verleih <b>{r.contract_no}</b> ist storniert.</> });
            say('ok', same ? `${r.contract_no} · Kunde ist schon geladen` : `${r.contract_no} · ${customerName(r.customer || r)} geladen`);
          }
        }
      }
      const art = p.get('artikel');
      if (art) {
        const a = await lookupBarcode(art);
        if (!a) bad(`Kein Artikel mit Barcode „${art}“`);
        else if (a.current?.rental_id) {
          // verliehen: Besitzer laden, Zeile wählen – nichts buchen
          const same = await openContract(await api.get(`/rentals/${a.current.rental_id}`));
          if (same != null) {
            setSel(`o${a.current.item_id}`);
            setFlashOld((f) => ({ id: a.current.item_id, n: (f?.n || 0) + 1 }));
            sayParts('info', articleParts(a.barcode, labelOf(a), ` · verliehen (${a.current.contract_no}) – nichts gebucht`));
          }
        } else await routeArticle(a);
      }
      const code = p.get('scan');
      if (code) {
        const k = classify(code);
        if (k.kind === 'text') {
          setTerm(k.code);
          focusScan();
        } else if (k.kind !== 'empty') await route(k);
      }
      focusScan();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey]);

  /**
   * Werkzeug „Verwerfen“ (§8.2 = Schließen-Ablauf ohne Parken): erst offenes Geld/Kaution aus Rückgaben (§7.3 Schritt 1),
   * dann Rückfrage „Verleih verwerfen?“ (Verwerfen / Abbrechen), Kundendaten-Änderungen inklusive
   */
  const discardFlow = async () => {
    if (!(await askPending())) return;
    const reasons = dirtyReasons(dRef.current.sRef.current, custInfo());
    const ok = await confirm({
      title: 'Verleih verwerfen?',
      message: reasons.length ? reasonsBody(reasons, 'Das geht beim Verwerfen verloren.') : 'Der Vorgang geht beim Verwerfen verloren.',
      ok: 'Verwerfen',
      danger: true
    });
    if (!ok) return focusScan();
    await dRef.current.reset(false);
    custRef.current.reset();
    focusScan();
  };

  /* ---------------- Werkzeuge und Kacheln ---------------- */
  const selRow = sel && draftRows(persons).find((r) => r.key === sel);
  // Altverträge: Zeilen, Auswahl, offene Geräte
  const oldRows = useMemo(() => contractRows(dev.shown), [dev.shown]);
  const selOld = sel && (sel[0] === 'o' || sel[0] === 'h') ? oldRows.find((r) => r.key === sel) || null : null;
  const openList = dev.list.filter((r) => isOpen(r) && openItems(r).length);
  const devOpen = openList.reduce((n, r) => n + openItems(r).length, 0);
  const extendTarget = selOld && isOpen(selOld.r) ? selOld.r : openList.length === 1 ? openList[0] : null;
  // Schadensmodus (§4.7, §8.1 T7): bei offenen Geräten und im Leerzustand (nächster Rückgabe-Scan, Fall b lädt den Kunden);
  // ein laufender Modus bleibt immer bedienbar (z. B. nach Parken). Gesperrt nur bei geladenem Kunden ohne offene Geräte.
  const schaden = selOld?.kind === 'out'
    ? { on: true, fn: () => setDmgFor(selOld), title: `– ${selOld.it.barcode} mit Schaden zurückbuchen` }
    : mode?.kind === 'damage' || devOpen || (idle && !dev.customer)
      ? { on: true, fn: () => toggleMode({ kind: 'damage', note: '', fee: '' }), pressed: mode?.kind === 'damage', title: mode?.kind === 'damage' ? '– Schadensmodus aus' : '– nächster Rückgabe-Scan mit Schaden' }
      : { on: false, reason: 'Keine offenen Geräte' };
  const tauschen = selOld?.kind === 'out'
    ? { on: true, fn: () => onRow('swap', selOld), title: `– ${selOld.it.barcode} tauschen` }
    : devOpen
      ? { on: true, fn: () => toggleMode({ kind: 'swap', item: null }), pressed: mode?.kind === 'swap', title: '– alten Artikel scannen' }
      : { on: false, reason: 'Keine offenen Geräte' };
  const verlaengern = extendTarget ? { on: true, fn: () => setExtendR(extendTarget), title: `– ${extendTarget.contract_no}` } : { on: false, reason: devOpen ? 'Verleih wählen' : 'Keine offenen Geräte' };
  const preis = selRow?.kind === 'neu'
    ? { on: true, fn: () => setPriceEdit(selRow.id) }
    : selOld && selOld.kind !== 'head'
      ? manager ? { on: true, fn: () => setPriceFor(selOld) } : { on: false, reason: 'Nur Leitung' }
      : { on: false, reason: 'Zeile wählen' };
  const poleCats = (categories || []).filter((c) => c.active !== 0 && /st(ö|oe|o)ck/i.test(c.name));
  const pole = target ? poleLength(target.height_cm) : null;
  /**
   * Ziel von Verleihschein/Duplikat/Rechnung (§6.4 printTarget): gewählter Verleih (Kopf oder Zeile); sonst beim geladenen
   * Kunden sein einziger angezeigter Verleih (mehrere → Auswahlliste); nur im Leerzustand der zuletzt hier gespeicherte.
   */
  const shownList = dev.shown.map((x) => x.rental);
  const printTarget = selOld ? selOld.r : dev.customer ? (shownList.length === 1 ? shownList[0] : null) : idle && !dev.foreignTouched.size && lastSaved ? { id: lastSaved.id, contract_no: lastSaved.no } : null;
  const printTool = (q, title) => {
    if (printTarget) return { on: true, fn: () => openPrint(`/print/contract/${printTarget.id}${q}`), title: `${title} ${printTarget.contract_no}` };
    const many = dev.customer && shownList.length > 1;
    return {
      on: false,
      reason: dev.customer && !shownList.length ? 'Kein Verleih beim Kunden' : 'Verleih wählen',
      ...(many && { fn: () => (menu === `print:${q}` ? closeMenu() : setMenu(`print:${q}`)), popup: 'menu', expanded: menu === `print:${q}`, clickable: true })
    };
  };
  const printQ = menu?.startsWith('print:') ? menu.slice(6) : null;
  const printPop = (
    <Popover open={printQ != null} onClose={closeMenu} align="left" width={340} className="dk-menu">
      <div className="pop-sub">{printQ?.includes('format=bon') ? 'Rechnung Bon' : printQ?.includes('nurBelege') ? 'Rechnung A4' : printQ === '?doc=rechnung' ? 'Verleihschein + Rechnung' : printQ === '?copy=1' ? 'Duplikat' : printQ?.includes('zusatz=bindung') ? 'Verleihschein mit Bindungs-Text' : 'Verleihschein'} – Verleih wählen</div>
      {shownList.map((r) => (
        <button key={r.id} type="button" className="menu-row" onClick={() => { closeMenu(); openPrint(`/print/contract/${r.id}${printQ}`); }}>
          <b>{r.contract_no}</b>
          <span className="dk-why">{isOpen(r) ? `${openItems(r).length} offen` : r.status === 'cancelled' ? 'storniert' : 'zurück'}</span>
        </button>
      ))}
    </Popover>
  );
  /** Kundenakte (Werkzeug, Analyse): andere Maske – Verlassen-Sperre fragt bei offenem Geld, ein offener Entwurf bleibt „In Arbeit“ */
  const openAkte = async () => {
    const c = dRef.current.sRef.current.customer;
    if (!c || !(await canLeave())) return;
    nav(`/kunden/${c.id}`);
  };
  /** Liste der Kachel schließen und eine Aktion dahinter einreihen (Scans warten wie bei Rückfragen) */
  const fromList = (fn) => {
    setLists(null);
    enqueueJob(fn);
  };
  // Rückgabe vor der Ausgabe bzw. unlesbares Datum: Datums-Chip rot (Beträge zeigen „–“, Kassieren ist gesperrt)
  const periodBad = d.badPeriod || d.dateBad;
  const periodTool = {
    on: true, fn: () => (menu === 'period' ? closeMenu() : setMenu('period')), popup: 'dialog', expanded: menu === 'period', bad: periodBad,
    title: d.dateBad ? `Zeitraum – ${DATE_HINT}` : d.badPeriod ? 'Zeitraum – Rückgabe liegt vor der Ausgabe, bitte korrigieren' : 'Ausgabe und Rückgabe ändern'
  };
  /* ---------------- Erweiterungen Schritt 5 (MENUE-SPEC §10) ---------------- */
  // Drucken ▾ (§7.1): dieselben Ziele wie das Menü „Datei“; Bindungs-Text nur, wenn er unter System › Texte auf Ausdrucken steht
  const bindText = String(opt(settings, 'print_binding_text') || '').trim();
  const signTool = printTarget
    ? { on: true, fn: () => setSignFor(printTarget), title: `Verleihschein ${printTarget.contract_no} unterschreiben` }
    : { on: false, reason: dev.customer && !shownList.length ? 'Kein Verleih beim Kunden' : 'Verleih wählen' };
  const printActs = {
    'druck.verleihschein': printTool('', 'Verleihschein'),
    'druck.beides': printTool('?doc=rechnung', 'Verleihschein + Rechnung'),
    'druck.rechnung': printTool('?doc=rechnung&nurBelege=1', 'Rechnung A4'),
    'druck.bon': printTool('?doc=rechnung&nurBelege=1&format=bon', 'Rechnung Bon'),
    'druck.duplikat': printTool('?copy=1', 'Duplikat'),
    'druck.unterschreiben': signTool,
    // die Zeile darüber heißt schon „… mit Bindungs-Text“: kurzer Einrichtungshinweis, passt ungekürzt ins Menü
    'druck.bindung': bindText ? printTool('?zusatz=bindung', 'Verleihschein mit Bindungs-Text') : { on: false, reason: `Text fehlt – ${menuPath('texte')}` }
  };
  // Storno (§10 B4): gewählte Zeile „neu“/„reserviert“ entfernen – wie Entf im Raster. Auf der Theke wird dabei kein
  // Verleih storniert: Menü und Suche zeigen deshalb „Position entfernen“ (Entf) ohne Gefahr-Rot (danger: false)
  const storno = selRow
    ? {
      on: true,
      sub: selRow.kind === 'neu' ? 'Position entfernen' : 'Reservierten Platz entfernen',
      keys: 'Entf',
      danger: false,
      title: `– ${selRow.kind === 'neu' ? selRow.it.barcode || 'Position' : 'reservierten Platz'} entfernen`,
      fn: () => {
        if (selRow.kind === 'neu') d.removeItem(selRow.pi, selRow.id);
        else d.updatePerson(selRow.pi, { wanted: selRow.p.wanted.filter((_, j) => j !== selRow.wi) });
        setSel(null);
        focusScan();
      }
    }
    : { on: false, reason: 'Position in der Liste wählen', danger: false };
  // Verlauf ◀ ▶ (§7.2, §10 B11): Stelle des geladenen Kunden im Verlauf; ▶ nur nach ◀
  const histAt = customer ? recent.findIndex((x) => x.id === customer.id) : -1;
  const histGo = (i) => {
    const e = recent[i];
    if (!e) return;
    histNav.current = e.id;
    enqueueJob(async () => {
      let c = null;
      try {
        c = await freshCustomer(e.id);
      } catch (err) {
        beep(220, 200);
        toast.error(err?.status === 404 ? 'Kunde nicht gefunden' : err);
      }
      if (c) await switchCustomer(c);
      setTimeout(() => { if (histNav.current === e.id) histNav.current = null; }, 800);
    });
  };
  const histBack = recent[histAt + 1] ? { on: true, fn: () => histGo(histAt + 1), title: `Vorheriger Kunde – ${recent[histAt + 1].name}` } : { on: false, reason: 'Kein früherer Kunde' };
  const histFwd = histMoved && histAt > 0 ? { on: true, fn: () => histGo(histAt - 1), title: `Nächster Kunde – ${recent[histAt - 1].name}` } : { on: false, reason: 'Kein späterer Kunde' };
  histRef.current = { back: histBack, fwd: histFwd };
  const etikett = customer ? { on: true, fn: () => openPrint(`/print/labels?kunde=${customer.id}`), title: `Etikett ${customer.customer_no || customerName(customer)}` } : { on: false, reason: 'Zuerst einen Kunden laden' };
  const zwertTool = { on: true, fn: () => runner.run({ cmd: 'zwert' }) };
  // Z-Wert-Rechner (§10 B12): Maße der gewählten Person; „Übernehmen“ setzt sie dort (Z-Wert rechnet die Person selbst)
  const personData = target
    ? {
      on: true,
      fn: () => ({
        person: { ...target, name: target.name || (target.is_customer && customer ? customerName(customer) : '') || `Person ${tIdx + 1}` },
        apply: cust.walkin && target.is_customer ? null : (f) => {
          const n = (v) => (String(v ?? '').trim() === '' ? '' : String(v).replace(',', '.'));
          d.updatePerson(tIdx, { weight_kg: n(f.weight_kg), height_cm: n(f.height_cm), birth_year: f.birth_year ? Number(f.birth_year) : '', skier_type: f.skier_type || '', sole_length_mm: n(f.sole_length_mm), din_manual: false });
          say('ok', 'Maße und Z-Wert übernommen');
        }
      })
    }
    : { on: false, reason: 'Keine Person gewählt' };
  // Kachel „Service ▸“ (§10 B9): reine Auskunft – Leistungen und Preise vom Server
  const serviceTile = { on: true, fn: () => (menu === 'service' ? closeMenu() : setMenu('service')), title: '– Leistungen und Preise der Werkstatt', expanded: menu === 'service' };
  const credit0 = shownList.some((r) => r.status !== 'cancelled' && balanceOf(r) < -0.009);
  /** bedienbar (auch „clickable“: gesperrt, aber mit Auswahlliste) */
  const usable = (a) => !!a && (!!a.on || !!(a.clickable && a.fn));
  /** ausblenden: auf der leeren Theke alles Gesperrte; sonst nur, was die Seite selbst als „hide“ meldet (z. B. Stöcke ohne Kategorie) */
  const gone = (a) => !!a && !usable(a) && (blank || !!a.hide);
  /** Meldungen für Menüleiste und Suche: auf der leeren Theke gesperrte mit hide (das Menü blendet sie aus) */
  const hideOff = (acts) => (blank ? Object.fromEntries(Object.entries(acts).map(([k, a]) => [k, a && !usable(a) ? { ...a, hide: true } : a])) : acts);
  const tools = {
    Verleihschein: printActs['druck.verleihschein'],
    Duplikat: printActs['druck.duplikat'],
    Rechnung: printActs['druck.beides'],
    Zeitraum: periodTool,
    Rückgabezeit: { ...periodTool, title: periodBad ? periodTool.title : 'Rückgabezeit – Zeitraum ändern' },
    'Kunde suchen': {
      on: true,
      fn: () => {
        if (!customer && !cust.isNew) return focusField('last_name');
        scanRef.current?.focus();
        say('info', 'Namen tippen oder Karte scannen');
      }
    },
    'Neuer Kunde': { on: true, fn: () => startNew('') },
    'Kunde speichern': cust.busy
      ? { on: false, reason: 'Wird gespeichert …' }
      : cust.loaded && cust.changed.length
        ? { on: true, fn: saveBand, title: `${cust.changedText()} speichern (Strg+S)` }
        : !cust.loaded && cust.isNew
          ? { on: true, fn: saveBand, title: 'Neuen Kunden anlegen (Strg+S)' }
          : { on: false, reason: 'Keine Änderungen' },
    'Kundenakte öffnen': customer ? { on: true, fn: openAkte, title: `Kundenakte öffnen – ${customerName(customer)}` } : { on: false, reason: 'Zuerst einen Kunden laden' },
    'Ohne Barcode': { on: true, fn: () => openPicker('') },
    Tauschen: tauschen,
    Schaden: schaden,
    Parken: d.renting || d.dirty ? { on: true, fn: () => { d.park(); toIdle(); } } : { on: false, reason: 'Nichts zu parken' },
    Verwerfen: d.dirty || cust.newMode ? { on: true, fn: discardFlow } : { on: false, reason: 'Nichts zu verwerfen' },
    Hilfe: { on: true, fn: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true })) },
    'Vorheriger Kunde': histBack,
    'Nächster Kunde': histFwd,
    'Kunde abschließen': !idle || dev.customer || dev.foreignTouched.size ? { on: true, fn: closeFlow } : { on: false, reason: 'Nichts geöffnet' },
    'Person hinzufügen': customer || newOk ? { on: true, fn: addPerson } : { on: false, reason: 'Zuerst einen Kunden laden' },
    Storno: storno,
    'Etikett Kunde': etikett,
    'Z-Wert-Rechner': zwertTool,
    'Benutzer wechseln': { on: true, fn: () => runner.run({ cmd: 'logout' }) }
  };
  const tiles = {
    Reservierungen: {
      on: true,
      fn: () => setLists('res'),
      // wie „Rückgaben heute“: eine 0 entfällt; nur heute → „2 heute fällig“, gemischt „2 heute · 1 verspätet“, nur verspätet → „3 verspätet“
      sub: resToday.due || resToday.late
        ? <>{resToday.due ? `${resToday.due} heute${resToday.late ? '' : ' fällig'}` : null}{resToday.due && resToday.late ? ' · ' : null}{resToday.late ? <em className="warn">{resToday.late} verspätet</em> : null}</>
        : 'keine heute',
      badges: [resToday.due && [resToday.due, 'neutral'], resToday.late && [resToday.late, 'warn']].filter(Boolean),
      title: `– ${[resToday.due && `${resToday.due} heute fällig`, resToday.late && `${resToday.late} verspätet`].filter(Boolean).join(', ') || 'keine heute'}`
    },
    'Rückgaben heute': {
      on: true,
      fn: () => setLists('ret'),
      // „heute“ = heute fällig (wie „3 heute · 1 verspätet“ bei Reservierungen); eine 0 entfällt (nie „0 fällig“ neben
      // den Überfälligen). Nur heute fällige → „3 heute fällig“. Längere Fassung passt bei L nicht in die Kachel (title nennt alles).
      sub: retToday.due || retToday.over
        ? <>{retToday.due ? `${retToday.due} heute${retToday.over ? '' : ' fällig'}` : null}{retToday.due && retToday.over ? ' · ' : null}{retToday.over ? <em className="danger">{retToday.over} überfällig</em> : null}</>
        : 'keine fällig',
      badges: [retToday.due && [retToday.due, 'neutral'], retToday.over && [retToday.over, 'danger']].filter(Boolean),
      title: `– ${[retToday.due && `${retToday.due} heute fällig`, retToday.over && `${retToday.over} überfällig`].filter(Boolean).join(', ') || 'keine fällig'}`
    },
    'Alle zurück': devOpen ? { on: true, fn: allBackMany, sub: `${devOpen} offen`, title: `– ${devOpen} Geräte zurückbuchen` } : { on: false, reason: 'Keine offenen Geräte' },
    'Ohne Barcode': { on: true, fn: () => openPicker(''), kbd: 'F11' },
    Stöcke: poleCats.length
      ? { on: true, fn: () => (poleCats.length === 1 ? openPicker(poleCats[0].id) : menu === 'poles' ? closeMenu() : setMenu('poles')), sub: pole ? `Länge ≈ ${pole} cm` : undefined, title: `– ${poleCats.map((c) => c.name).join(', ')} ohne Barcode${pole ? ` · Länge ≈ ${pole} cm` : ''}`, expanded: poleCats.length > 1 ? menu === 'poles' : undefined }
      : { on: false, reason: `Keine Kategorie ‚Stöcke‘ angelegt (${menuPath('verleihStammdaten')})`, hide: true }, // Einrichtung, kein kurzfristiger Zustand
    'Person hinzufügen': customer || newOk ? { on: true, fn: addPerson, kbd: 'F10' } : { on: false, reason: 'Zuerst einen Kunden laden' },
    Tauschen: tauschen,
    Verlängern: verlaengern,
    Schaden: schaden,
    Rabatt: items.length
      ? { on: true, fn: () => (menu === 'disc' ? closeMenu() : setMenu('disc')), title: '– Gesamtrabatt und Rabatt pro Umsatzart', expanded: menu === 'disc' }
      : { on: false, reason: 'Noch keine Artikel im neuen Verleih' },
    'Preis ändern': preis,
    Analyse: customer ? { on: true, fn: () => setLists('an'), title: '– Kundenverlauf' } : { on: false, reason: 'Zuerst einen Kunden laden' },
    Service: serviceTile,
    'Guthaben auszahlen': credit0 ? (profile.pay ? { on: true, fn: () => openRef.current() } : { on: false, reason: NO_PAY }) : { on: false, reason: 'Kein Guthaben' },
    'Bindungs-Text': printActs['druck.bindung'],
    'Z-Wert-Rechner': zwertTool,
    Schließen: !idle || dev.customer || dev.foreignTouched.size ? { on: true, fn: closeFlow } : { on: false, reason: 'Nichts geöffnet' }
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

  /* ---------------- Unterleiste (§6.1) ---------------- */
  const shownRentals = dev.shown.map((x) => x.rental);
  const alt = round2(shownRentals.filter((r) => r.status !== 'cancelled').reduce((t, r) => t + balanceOf(r), 0));
  // Zeitraum ungültig: der neue Verleih hat noch keinen Betrag (Anzeige „–“, Kassieren gesperrt)
  const neuAmount = items.length && !periodBad ? totals.toPay : 0;
  const amount = round2(alt + neuAmount);
  const lateSoon = round2(openList.filter((r) => !dev.waived.has(r.id)).reduce((t, r) => t + (Number(lateMap.get(r.id)) || 0), 0));
  const devContracts = dev.list.filter((r) => isOpen(r));
  const devTotal = devContracts.reduce((n, r) => n + (r.items || []).length, 0);
  const devWhere = devContracts.length === 1 ? devContracts[0].contract_no : devContracts.length > 1 ? `${devContracts.length} Verleihe` : '';
  const depBackList = shownRentals.filter((r) => allBack(r) && hasDeposit(r) && depositOpen(r));
  const depCash = round2(depBackList.reduce((t, r) => t + (Number(r.deposit) || 0), 0));
  const depIds = depBackList.filter((r) => !(Number(r.deposit) > 0)).length;
  const depBack = depBackList.length
    ? `Kaution zurück: ${[depCash > 0 ? `${fmtMoney(depCash)}${depBackList.length === 1 && depBackList[0].deposit_type ? ` ${depositType(depBackList[0]).toLowerCase()}` : ''}` : null, depIds ? `${depIds} ${depIds === 1 ? 'Ausweis' : 'Ausweise'}` : null].filter(Boolean).join(' · ')}`
    : '';
  // Kassieren-Knopf: gesperrt, wenn es nichts zu kassieren gibt (kein neuer Verleih, keine Salden, keine Kaution zurück)
  const nothing = !items.length && !shownRentals.some((r) => r.status !== 'cancelled' && Math.abs(balanceOf(r)) > 0.009) && !depBackList.length;
  const ctaReason = !profile.pay ? NO_PAY : nothing ? NOTHING : items.length && !walkinAsk ? reasonNow : null;
  /*
   * Menüleiste und Befehlssuche (MENUE-SPEC §5.3): dieselben Objekte wie Werkzeugleiste, Kacheln und F-Tasten – kein
   * eigener Ablauf. Kassieren wie der Knopf der Unterleiste; Guthaben auszahlen = Kassieren mit Erstattung (SPEC §6.2).
   */
  useMenuActions(hideOff({
    ...printActs,
    'verleih.storno': storno,
    'kunde.zurueck': histBack,
    'kunde.vor': histFwd,
    'kunde.etikett': etikett,
    'theke.person.daten': personData,
    'theke.kassieren': { on: !ctaReason, reason: ctaReason, fn: openCheckout },
    'theke.person': tiles['Person hinzufügen'],
    'theke.ohneBarcode': tools['Ohne Barcode'],
    'theke.stoecke': tiles['Stöcke'],
    'theke.zeitraum': tools.Zeitraum,
    'vorgang.parken': tools.Parken,
    'vorgang.verwerfen': tools.Verwerfen,
    'vorgang.schliessen': tiles['Schließen'],
    'rueckgabe.alle': tiles['Alle zurück'],
    'verleih.tauschen': tauschen,
    'verleih.schaden': schaden,
    'verleih.verlaengern': verlaengern,
    'kasse.rabatt': tiles.Rabatt,
    'kasse.preis': preis,
    'kasse.guthaben': tiles['Guthaben auszahlen'],
    'kunde.suchen': tools['Kunde suchen'],
    'kunde.neu': tools['Neuer Kunde'],
    'kunde.speichern': tools['Kunde speichern'],
    'kunde.akte': tools['Kundenakte öffnen'],
    'kunde.analyse': tiles.Analyse,
    'kunde.reservierung': customer
      ? { on: true, sub: customerName(customer), fn: async () => { if (await canLeave()) nav(`/reservierungen?neu=1&customer=${customer.id}`); } }
      : { on: false, reason: 'Zuerst einen Kunden laden' },
    'reservierung.uebernehmen': tiles.Reservierungen,
    // now: ohne Verzögerung (Menüleiste vor einem Dialog – der merkt sich so das Scanfeld als Rückkehrziel)
    'fokus.scan': { on: true, fn: focusScan, now: () => !document.querySelector(OVERLAY) && scanRef.current?.focus({ preventScroll: true }) }
  }));

  /* ---------------- Arbeitsplatz und Theke & Warnungen (MENUE-SPEC §8.2/§8.3) ---------------- */
  const live = useRef({});
  live.current = { settings, setBand, say, closeFlow, focusScan, custInfo, items: items.length, dev, menu, customer, s };
  // Verlauf „Zuletzt bediente Kunden“ (nicht Laufkunde); über ◀ ▶ geladen bleibt die Reihenfolge; Geburtstags-Hinweis
  const custId = customer?.id ?? null;
  useEffect(() => {
    if (!customer || isWalkinCust(customer) || s.walkin) return;
    if (histNav.current === customer.id) {
      histNav.current = null;
      setHistMoved(true);
    } else {
      setHistMoved(false);
      saveRecent(pushRecent(getRecent(), { id: customer.id, name: customerName(customer), no: customer.customer_no }));
    }
    if (opt(settings, 'desk_birthday_hint') && birthdayToday(customer.birth_date)) toast.info(`${customerName(customer)} hat heute Geburtstag`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custId]);
  // Namen groß schreiben beim Verlassen von Nachname/Vorname; Hinweis „Feststelltaste aktiv“ beim Tippen im Band
  useEffect(() => {
    const NAME = { Nachname: 'last_name', Vorname: 'first_name' };
    let caps = false;
    const out = (e) => {
      const t = e.target;
      const k = NAME[t?.getAttribute?.('aria-label')];
      if (!k || t.readOnly || !t.closest?.('.dk-form') || !opt(live.current.settings, 'desk_name_case')) return;
      const v = nameCase(t.value);
      if (v !== t.value) live.current.setBand(k, v);
    };
    const key = (e) => {
      const t = e.target;
      if (!e.getModifierState || !t?.closest?.('.dk-form') || !t.matches?.('input, textarea')) return;
      const on = e.getModifierState('CapsLock');
      if (on && !caps && opt(live.current.settings, 'desk_caps_warn')) live.current.say('info', 'Feststelltaste aktiv');
      caps = on;
    };
    document.addEventListener('focusout', out, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('focusout', out, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);
  // Bruchschutz bei neuem Verleih vorgewählt: beim ersten Artikel eines neuen Entwurfs (nie bei fortgesetzten)
  const insSeen = useRef({ id: null, n: 0 });
  useEffect(() => {
    const prev = insSeen.current;
    insSeen.current = { id: s.id, n: items.length };
    if (prev.id === s.id && prev.n === 0 && items.length > 0 && !s.insurance && opt(settings, 'desk_insurance_default')) d.set({ insurance: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, items.length]);
  // zweites Gerät derselben Art bei einer Person (Entwurf + offene Geräte): gelber Hinweis, kein Blocken
  const doubleKey = useMemo(() => {
    if (!opt(settings, 'desk_warn_double')) return '';
    const grp = (cid) => (categories || []).find((c) => c.id === cid)?.group_name || '';
    const hits = [];
    persons.forEach((p, i) => {
      const seen = new Map();
      for (const it of p.items) {
        const g = grp(it.category_id);
        if (!g || /zubeh/i.test(g)) continue;
        if (seen.has(g)) hits.push(`${p.name || `Person ${i + 1}`}|${g}|${it.id}`);
        seen.set(g, true);
      }
    });
    return hits.join('#');
  }, [persons, categories, settings]);
  const doubleSeen = useRef(new Set());
  useEffect(() => {
    for (const h of doubleKey ? doubleKey.split('#') : []) {
      if (doubleSeen.current.has(h)) continue;
      doubleSeen.current.add(h);
      const [who, g] = h.split('|');
      toast.warn(`${who} bekommt ein zweites Gerät „${g}“`);
    }
  }, [doubleKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Töne „Kunde fertig“ / „Offener Betrag“: beim Kunden ist das letzte offene Gerät zurück
  const lastOpen = useRef({ id: null, n: 0 });
  useEffect(() => {
    const prev = lastOpen.current;
    lastOpen.current = { id: custId, n: devOpen };
    if (prev.id === custId && custId && prev.n > 0 && devOpen === 0) sound(Math.abs(amount) > 0.009 ? 'open' : 'done');
  }, [custId, devOpen, amount]);
  // Zeitgeber: Scanfeld nach x s ohne Eingabe (Fokus auf keinem Feld, nichts offen); Kunde nach x s abschließen, wenn nichts verloren geht
  useEffect(() => {
    const scanAfter = secs(profile.scanAfter) * 1000;
    const closeAfter = secs(profile.closeAfter) * 1000;
    if (!scanAfter && !closeAfter) return;
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    const evs = ['keydown', 'mousedown', 'pointerdown', 'wheel', 'touchstart'];
    evs.forEach((ev) => window.addEventListener(ev, bump, true));
    const t = setInterval(() => {
      const L = live.current;
      const quiet = Date.now() - last;
      if (document.querySelector(OVERLAY) || document.querySelector('.popover, .mp') || L.menu) return;
      const a = document.activeElement;
      const inField = a && a.matches?.('input, select, textarea, [contenteditable="true"]');
      if (scanAfter && quiet >= scanAfter && !inField && document.querySelector('.dk')) {
        L.focusScan();
        last = Date.now();
        return;
      }
      if (closeAfter && quiet >= closeAfter && L.customer && !L.items && L.dev.pending.length === 0 && !L.dev.foreignTouched.size
        && !dirtyReasons(L.s, L.custInfo()).length) {
        last = Date.now();
        L.closeFlow();
      }
    }, 1000);
    return () => {
      clearInterval(t);
      evs.forEach((ev) => window.removeEventListener(ev, bump, true));
    };
  }, [profile.scanAfter, profile.closeAfter]);
  // Leisten über dem Raster: fremde Verträge (§3.1) und fehlende Live-Verbindung (§7.5)
  const foreign = [...dev.foreignTouched.values()];
  const strips = (
    <>
      {foreign.map((r) => (
        <div key={r.id} className="dk-strip warn" role="status">
          <span className="dk-strip-t">Fremder Verleih: {foreignLine(r)}</span>
          <button type="button" className="dk-alert-act" onClick={() => switchTo(r.customer_id)}>{switchLabel(r)}</button>
        </div>
      ))}
      {connected === false && <div className="dk-strip muted" role="status"><span className="dk-strip-t">Keine Live-Verbindung – Anzeige anderer Plätze evtl. veraltet</span></div>}
    </>
  );
  const pd = target ? dinOf(target) : { din: null };
  const needsZ = !!target?.items.some((x) => x.needs_din);
  const z = {
    name: target ? target.name || (target.is_customer && customer ? customer.first_name : '') || `Person ${tIdx + 1}` : '',
    pc: String((tIdx % 6) + 1),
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

  // Werkzeugleiste und Schnellknöpfe der Arbeitsplatz-Rolle (System › Ansicht anpassen). Leere Theke: gesperrte Knöpfe und
  // Kacheln entfallen (Drucken ▾, wenn kein Eintrag druckbar ist); Zeitraum bleibt (Vorbelegung für den nächsten Verleih)
  const toolState = (it) => (it.id === 'wz.drucken' ? { on: druckenFor(profile.role, profile.bon).some((x) => usable(printActs[x.id])) } : tools[it.label]);
  const toolItems = withSeps(view.tools.map((id) => WERKZEUGE.find((x) => x.id === id)).filter((it) => it && !gone(toolState(it))));
  const tileAll = view.tiles.map((id) => KACHELN.find((x) => x.id === id)).filter((it) => it && !tiles[it.label]?.hide);
  const tileRole = tileAll.filter((it) => !gone(tiles[it.label]));
  // leere Theke: freie Plätze (gleiche Zeilenzahl wie mit Kunde) mit Menübefehlen, die ohne Kunden etwas tun (KACHELN_LEER)
  const tileRows = Math.ceil(tileAll.length / 3);
  const tileLeer = blank
    ? KACHELN_LEER.filter((x) => !(x.dup && tileRole.some((t) => t.id === x.dup)) && findItem(x.ref)).slice(0, Math.max(0, tileRows * 3 - tileRole.length))
    : [];
  const tileItems = [...tileRole, ...tileLeer];
  const tileActs = { ...Object.fromEntries(tileLeer.map((x) => {
    const it = findItem(x.ref);
    return [x.label, { on: true, fn: () => runner.run(it), kbd: it.scope === 'global' ? it.keys : undefined }];
  })), ...tiles };
  /** Verleihschein unterschreiben (§10 B3): Druckfenster sofort öffnen (Popup-Sperre), Unterschrift speichern, dann drucken */
  const saveSignature = async (sig) => {
    const r = signFor;
    if (!sig || !r) return;
    const w = openPrint('about:blank');
    try {
      await api.put(`/rentals/${r.id}`, { signature: sig });
      setSignFor(null);
      say('ok', `Unterschrift gespeichert · ${r.contract_no}`);
      const url = `/print/contract/${r.id}`;
      if (w) w.location.href = url;
      else openPrint(url);
    } catch (e) {
      w?.close();
      toast.error(e);
    }
  };

  const pickerFor = picker ? (persons[picker.idx] ? persons[picker.idx].name || `Person ${picker.idx + 1}` : customer ? customerName(customer) : undefined) : undefined;

  return (
    <div className="dk" data-state={idle ? 'idle' : 'open'}>
      <h1 className="sr-only">Verleihmaske</h1>
      <DeskToolbar items={toolItems} tools={tools} print={druckenFor(profile.role, profile.bon)} printActs={printActs} period={period} returnTime={fmtTime(end)} periodPop={periodPop} printPop={printPop} narrow={narrow} />

      <div className="dk-band">
        <div className="dk-card dk-formcard">
          <FormBand
            d={d}
            cust={cust}
            band={{
              setField: setBand,
              pick: async (c) => {
                const full = await freshCustomer(c.id).catch(() => c);
                await switchCustomer(full, { fromBand: true });
              },
              create: fillNew,
              markNew: () => custRef.current.markNew(),
              save: saveBand
            }}
            idle={idle}
            priceList={priceList}
            settings={settings}
            editing={custEdit}
            onEdit={(k) => {
              if (k === false) {
                setCustEdit(false);
                focusScan();
              } else if (typeof k === 'string') focusField(k);
              else {
                // Stift: Formular auf, Fokus in den Nachnamen ohne Markierung (ein Scan überschreibt nichts)
                setCustEdit(true);
                setTimeout(() => document.getElementById('dk-last')?.focus(), 30);
              }
            }}
            onScanCode={(code) => routeCode(code)}
            onCloseCustomer={closeFlow}
            onWalkin={walkinNo ? () => startWalkin() : null}
            onTakeOver={(rid) => takeOverReservation(rid)}
            onResList={() => setLists('res')}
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
        <QuickTiles list={tileItems} tiles={tileActs} rows={tileRows}>
          <Popover open={menu === 'service'} onClose={closeMenu} align="right" width={420} className="dk-menu dk-tile-pop dk-svc">
            <ServicePanel />
          </Popover>
          <DiscountPopover open={menu === 'disc'} onClose={closeMenu} d={d} onDiscount={onDiscount} onScan={(code) => { closeMenu(); routeCode(code); }} />
          <Popover open={menu === 'poles'} onClose={closeMenu} align="right" width={300} className="dk-menu dk-tile-pop">
            <div className="pop-sub">Stöcke – Kategorie wählen</div>
            {poleCats.map((c) => (
              <button key={c.id} type="button" className="menu-row" onClick={() => { setMenu(null); openPicker(c.id); }}>{c.name}</button>
            ))}
          </Popover>
        </QuickTiles>
      </div>

      {showToday ? (
        <TodayPanel
          onResume={(id) => d.resume(id)}
          onPickup={(id) => takeOverReservation(id)}
          onReturn={async (rentalId) => {
            try {
              const r = await api.get(`/rentals/${rentalId}`);
              if ((await openContract(r)) != null) focusScan();
            } catch (e) {
              toast.error(e);
            }
          }}
          onWithoutBarcode={(cat) => openPicker(cat || '')}
          backTo={() => scanRef.current?.focus()}
          note={d.note}
          onNoteClose={() => {
            d.setNote(null);
            focusScan();
          }}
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
          old={oldRows}
          late={lateMap}
          waived={dev.waived}
          reissued={dev.reissued}
          manager={manager}
          flashOld={flashOld}
          onRow={(k, row) => enqueueJob(() => onRow(k, row))}
          onHead={(k, r) => enqueueJob(() => onHead(k, r))}
          strips={strips}
          narrow={narrow}
          stale={stale}
          cols={view.cols}
          plOf={(at) => priceListFor(priceLists, at)?.name || ''}
          userName={user?.display_name || user?.username || ''}
          periodBad={periodBad}
        />
      )}

      {/* Modusleiste (Schaden/Tausch): eigene Zeile über der Unterleiste – die Liste darüber wird kürzer, nichts wird überdeckt */}
      {mode?.kind === 'damage' && (
        <div className="dk-mode">
          <DamageBar
            damage={{ on: true, note: mode.note, fee: mode.fee }}
            setDamage={(x) => setMode({ kind: 'damage', note: x.note, fee: x.fee })}
            toggle={endMode}
            onScan={(code, x) => { setMode({ kind: 'damage', note: x.note, fee: x.fee }); routeCode(code); }}
            refocus={focusScan}
          />
        </div>
      )}
      {mode?.kind === 'swap' && (
        <div className="dk-mode">
          <SwapBar swap={mode} onCancel={endMode} />
        </div>
      )}

      <BottomStrip
        scan={scanBox}
        status={status}
        z={z}
        devices={devOpen}
        devTotal={devTotal}
        devWhere={devWhere}
        hasCustomer={!!s.customer}
        newCount={items.length}
        newAmount={periodBad ? null : totals.toPay}
        alt={alt}
        amount={amount}
        lateSoon={lateSoon}
        depBack={depBack}
        cta={{ on: !ctaReason, reason: ctaReason, fn: openCheckout, label: 'Kassieren', amount: amount > 0.009 ? fmtMoney(amount) : amount < -0.009 ? `Guthaben ${fmtMoney(-amount)}` : '' }}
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
          queueArticle(a, idx);
          focusScan();
        }}
      />
      <CheckoutPanel co={co} d={d} newCustomer={newOk ? cust.form : null} walkin={!!s.walkin} onWaive={waiveInPanel} onScan={buf.hold} foreign={co.dialog ? pendingList({ foreignTouched: dev.foreignTouched }) : []} idDocument={s.walkin ? null : cust.form.id_document || ''} />
      <Modal
        open={!!co.report}
        onClose={co.closeReport}
        title="Kassieren unvollständig"
        width={560}
        footer={
          <>
            {co.report?.newId ? <button type="button" className="btn btn-soft" onClick={co.printContract}>Verleihschein drucken</button> : null}
            {co.report?.paidIds?.length ? <button type="button" className="btn btn-soft" onClick={co.printReceipts}>Belege drucken</button> : null}
            <button type="button" className="btn btn-primary" onClick={co.closeReport}>Schließen</button>
          </>
        }
      >
        <p>Ein Schritt ist fehlgeschlagen. Es wurde nichts automatisch wiederholt – bitte prüfen und den Rest erneut kassieren.</p>
        <ul className="dk-co-log">
          {(co.report?.lines || []).map((l) => <li key={l} data-ok={l.startsWith('✓') || undefined}>{l}</li>)}
        </ul>
      </Modal>
      <DamageDialog
        item={dmgFor?.it || null}
        busy={busy}
        onScan={buf.hold}
        onClose={() => { setDmgFor(null); focusScan(); }}
        onSave={(dmg) =>
          withBusy(async () => {
            const row = dmgFor;
            const res = await devRef.current.returnRow({ rentalId: row.r.id, item: row.it }, { damage: dmg });
            if (res.corrected) return;
            setDmgFor(null);
            if ('redo' in res) bad(`${row.it.barcode} ist nicht mehr bei ${row.r.contract_no} offen – neu scannen`);
            else afterReturn(row.it.barcode, res, row.r.id, dmg);
            focusScan();
          })
        }
      />
      <PriceDialog
        item={priceFor?.it || null}
        busy={busy}
        onScan={buf.hold}
        onClose={() => { setPriceFor(null); focusScan(); }}
        onSave={(price) =>
          withBusy(async () => {
            const row = priceFor;
            const r = await devRef.current.setPrice(row.r.id, row.it.id, price);
            if (!r) return;
            setPriceFor(null);
            say('ok', `Preis ${row.it.barcode} → ${fmtMoney(price)} · ${r.contract_no}`);
            focusScan();
          })
        }
      />
      <CreditDialog
        info={creditInfo}
        busy={busy}
        onClose={() => { setCreditInfo(null); focusScan(); }}
        onSave={() =>
          withBusy(async () => {
            const { item, rental, q } = creditInfo;
            const r = await devRef.current.credit(rental.id, item.id, q.suggest);
            if (!r) return;
            setCreditInfo(null);
            say('ok', `Gutschrift ${fmtMoney(q.credit)} · ${r.contract_no}`);
            focusScan();
          })
        }
      />
      <Modal open={!!signFor} onClose={() => { setSignFor(null); focusScan(); }} title={signFor ? `Unterschrift des Mieters · ${signFor.contract_no}` : 'Unterschrift'} width={640}>
        {settings.contract_terms ? <p className="muted small dk-sign-terms">{settings.contract_terms}</p> : null}
        <SignaturePad onCancel={() => { setSignFor(null); focusScan(); }} onSave={saveSignature} />
      </Modal>
      <DinDialog
        open={!!dinFor}
        person={dinFor?.person}
        shoe={!!dinFor?.shoe}
        busy={busy}
        onScan={buf.hold}
        onClose={() => {
          if (dinFor?.shoe) dRef.current.setNote({ tone: 'danger', text: `Z-Wert prüfen – Schuh getauscht (${dinFor.person?.name || 'Person'})`, action: ['Z-Wert korrigieren', () => setDinFor({ ...dinFor })] });
          setDinFor(null);
          focusScan();
        }}
        onSave={(din) =>
          withBusy(async () => {
            const res = await devRef.current.fixDin(dinFor.rentalId, dinFor.person.id, din);
            if (!res) return;
            setDinFor(null);
            dRef.current.setNote({ tone: 'warn', text: `Bindung neu einstellen: Z-Wert ${fmtDin(res.old)} → ${fmtDin(res.din)} (${dinFor.person?.name || ''})` });
            focusScan();
          })
        }
      />
      {extendR && (
        <ExtendModal
          open
          r={extendR}
          busy={busy}
          onClose={() => { setExtendR(null); focusScan(); }}
          onSave={(to) =>
            withBusy(async () => {
              const r = await devRef.current.extend(extendR.id, to);
              if (!r) return;
              setExtendR(null);
              say('ok', `${r.contract_no} verlängert bis ${fmtDue(r.end_at).replace(', überfällig', '')}`);
              focusScan();
            })
          }
        />
      )}
      {adjustR && (
        <AdjustModal
          open
          r={adjustR}
          busy={busy}
          onClose={() => { setAdjustR(null); focusScan(); }}
          onSave={(body) =>
            withBusy(async () => {
              const r = await devRef.current.adjust(adjustR.id, body);
              if (!r) return;
              setAdjustR(null);
              say('ok', `${r.contract_no} angepasst`);
              focusScan();
            })
          }
        />
      )}
      {heldEl && createPortal(<p className="dk-held" role="status">{heldLine(buf.held.length)}</p>, heldEl)}
      <ReservationListDialog
        open={lists === 'res'}
        onClose={() => { setLists(null); focusScan(); }}
        customer={customer}
        onScan={buf.hold}
        onTake={(r) => fromList(() => takeOverReservation(r.id, r))}
      />
      <ReturnListDialog
        open={lists === 'ret'}
        onClose={() => { setLists(null); focusScan(); }}
        onScan={buf.hold}
        onLoad={(r) => fromList(async () => { if ((await openContract(r)) != null) focusScan(); })}
      />
      <AnalyseDialog
        open={lists === 'an' && !!customer}
        onClose={() => { setLists(null); focusScan(); }}
        customer={customer}
        onAkte={() => { setLists(null); openAkte(); }}
        onOpen={(h) => {
          if (h.kind === 'rental') return fromList(async () => { if ((await openContract(await api.get(`/rentals/${h.id}`))) != null) focusScan(); });
          if (RES_OPEN.includes(h.status)) return fromList(() => takeOverReservation(h.id));
          setLists(null);
          canLeave().then((ok) => ok && nav(h.go));
        }}
      />
      <DuplicateDialog
        hits={dup?.hits}
        onDone={(v) => {
          dup?.resolve(v);
          setDup(null);
        }}
      />
    </div>
  );
}
