import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus, X, Pencil, FolderOpen, RefreshCw, ScanLine, Minus, Plus, Search, AlertTriangle, ChevronDown, ChevronUp, ArrowRight, ArrowUp, CalendarCheck, Users, Calculator } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { DEFAULT_SKIER_TYPE } from '../lib/din.js';
import { fmtMoney, fmtDin, fmtTime, addDays, customerName, articleLabel, fmtNum, parseNum, fmtPct, numText, SKIER_TYPES, STATUS, DEPOSIT_TYPES, DATE_HINT } from '../lib/format.js';
import { dinOf, oddOf, dayLabel, readPrice } from '../lib/rental/model.js';
import { rentalPayload } from '../lib/rental/money.js';
import { useRentalDraft } from '../lib/rental/useRentalDraft.jsx';
import { useScanRouting, useScanCapture } from '../lib/rental/useScanRouting.js';
import { Input, ScanInput, beep, useToast, PayMethodPicker, Kbd, Avatar, Popover, MoneyInput, PercentInput, useScanGuard } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import CounterHome from '../components/CounterHome.jsx';
import { newCustomerFrom } from '../components/UniSearch.jsx';
import CustomerModal from '../components/CustomerModal.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';
import CatIcon from '../components/CatIcon.jsx';
import { DateTimeField } from '../components/ListKit.jsx';
import { openPrint } from './RentalDetail.jsx';

const DAY_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 10, 14];
/** Fahrkönnen kurz (I- … III) mit voller Bezeichnung als Hinweis */
const TYPES = SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1], l]);

/**
 * Theke (Route /): Startzustand (CounterHome) und Verleih-Maske. Nur noch Layout – Zustand und Abläufe des Entwurfs liegen in
 * useRentalDraft (lib/rental/useRentalDraft.jsx), Fokus und Scanner-Weg in useScanRouting/useScanCapture.
 */
export default function NewRental() {
  const nav = useNavigate();
  const toast = useToast();
  const { settings } = useAuth();
  const [params, setParams] = useSearchParams();
  const scanRef = useRef(null);
  const fromLink = params.get('reservation') || params.get('customer');
  // Start immer mit leerer Theke – außer „Fortsetzen“ (Menüzeile/Startseite) übergibt einen Verleih in Arbeit
  const loc = useLocation();
  const resumeId = fromLink ? null : loc.state?.resume;
  const [picker, setPicker] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState(null);
  const [menu, setMenu] = useState(null); // offenes schwebendes Feld: 'period' | 'cats'
  const [above, setAbove] = useState([]); // Personen, die im Warenkorb ganz nach oben weggerollt sind (Index)
  const homeRef = useRef(null);

  // Scanfeld fokussieren (nie einem offenen Dialog/der Suche den Fokus wegnehmen) bzw. nach einem Klick ohne Eingabefeld
  // zurück ins Scanfeld – siehe lib/rental/useScanRouting.js
  const { focusScan, backToScan } = useScanRouting({ scanRef });
  const closeMenu = () => {
    setMenu(null);
    backToScan();
  };

  const {
    s, set, categories, returnHour, days, minDays, totals, dinMissing, dinOdd, nameOf, openWanted, dirty, renting, badPeriod, dateBad, setBadDate,
    blockReason, blockWarn, note, setNote, flash, editKey, setEditKey, resHint, lastVisit, setLastVisit, takeLastVisit, allIds,
    loadReservation, pickCustomer, takeOver, customerEdited, updatePerson, addArticle, onScan, scanFromField, removeItem, addPerson, removePerson,
    setDepositAmount, setDays, park, resume, resumeFor, reset, preflight
  } = useRentalDraft({
    resumeId,
    focusScan,
    // Oberflächenzustand der Maske (nicht Teil des Entwurfs) – beim Parken, Fortsetzen und Verwerfen zurücksetzen
    onClearUi: () => {
      setMenu(null);
      setNotesOpen(false);
      setAbove([]);
    },
    focusNewPerson: () => setTimeout(() => [...document.querySelectorAll('.cart .per-name')].at(-1)?.focus(), 60)
  });
  const { customer, start, end, persons, active, discount, insurance, deposit, pay, notes, reservation } = s;
  const { items, priceOf, badDiscount, subtotal, discountAmt, insuranceFee, total, prepaid, toPay, payAmount, over, cashDeposit, cashDue, showCash, change, depositNoType, depositSuggestion } = totals;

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

  // Menüzeile: „Theke“/F2 legt einen offenen Verleih zur Seite, der „In Arbeit“-Chip setzt einen fort
  useEffect(() => {
    const st = loc.state;
    if (st?.resume && st.resume !== s.id) resume(st.resume);
    // Einstieg von einer anderen Maske über den „In Arbeit“-Chip: der Entwurf kam schon über den Anfangszustand –
    // nur das Scanfeld fokussieren wie bei resume(), sonst ginge der nächste Scan ins Leere
    else if (st?.resume) focusScan();
    else if (st?.home && renting) park();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.key]);

  // F9 läuft nur einmal gleichzeitig: zwischen den Rückfragen und dem Speichern liegen Abfragen beim Server (Kunde, Reservierung)
  const saving = useRef(false);
  const submit = async () => {
    if (busy || saving.current) return;
    saving.current = true;
    try {
      await save();
    } finally {
      saving.current = false;
    }
  };

  /** Prüfungen und Rückfragen (preflight), dann speichern und drucken – Body aus dem Stand dieses Renders */
  const save = async () => {
    if (!(await preflight())) return;
    setBusy(true);
    try {
      // Body exakt wie bisher (alle Personenfelder, Z-Wert, Handpreise) – siehe rentalPayload in lib/rental/money.js
      const r = await api.post('/rentals', rentalPayload(s, totals));
      openPrint(`/print/contract/${r.id}`);
      toast(`Verleih ${r.contract_no} gespeichert und gedruckt`);
      reset(false);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  useFKeys({
    F9: { label: 'Abschließen & Drucken', fn: submit, disabled: !!blockReason || busy, go: true },
    F10: { label: 'Person hinzufügen', fn: addPerson, disabled: !customer },
    // Beschriftungen wie in der F1-Hilfe (HelpDialog „Theke · Verleih“)
    F11: { label: 'Artikel ohne Barcode', fn: () => setPicker({ idx: active, cat: '' }) },
    F12: { label: 'Verleih verwerfen', fn: () => reset(), disabled: !dirty }
  });

  // gescannte/getroffene Position sichtbar machen (rein optisch: nur scrollen, keine Daten)
  useEffect(() => {
    if (flash) document.querySelector(`.cart [data-ln="${flash.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [flash]);

  /* ---------- Familie bei kleiner Höhe: welche Personen sind im Warenkorb ganz oben weggerollt? ---------- */
  const cartRef = useRef(null);
  const measureAbove = () => {
    const el = cartRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    const hidden = [...el.querySelectorAll(':scope > .per')].flatMap((sec, i) => (sec.getBoundingClientRect().bottom <= top + 6 ? [i] : []));
    setAbove((a) => (a.join() === hidden.join() ? a : hidden));
  };
  useEffect(() => {
    const t = setTimeout(measureAbove, 50); // nach dem Hinrollen zur gescannten Zeile
    return () => clearTimeout(t);
  });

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
  /** remove: Entf/Rücktaste entfernt die Zeile; enter: eigene Enter-Aktion (Platzhalter: „wählen“), sonst ändert Enter den Preis */
  const lineKey = (e, remove, enter) => {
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
    } else if (enter && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      enter();
    } else if (remove && e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.querySelector('.price-btn')?.click();
    }
  };

  /* ---------- Scanner nach einem Mausklick: Tasten ohne Eingabefeld gehen ins Scanfeld (Auswahllisten: Scan am Enter) ---------- */
  useScanCapture({ scanRef, enabled: renting, onScan, onType: () => setMenu(null), focusScan });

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

  // Titel der Artikel-Auswahl: für wen gebucht wird (der Hintergrund ist dabei unscharf)
  const pickerFor = (() => {
    if (!picker || !renting) return undefined;
    const i = Math.min(Math.max(0, Number(picker.idx) || 0), persons.length - 1);
    return persons[i] ? persons[i].name || `Person ${i + 1}` : customer ? customerName(customer) : undefined;
  })();
  const modals = (
    <>
      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={allIds}
        forName={pickerFor}
        onClose={() => { setPicker(null); if (renting) focusScan(); else homeRef.current?.focus(); }}
        onPick={(a) => { addArticle(a, picker.idx); setPicker(null); focusScan(); }}
      />
      <CustomerModal open={!!editCustomer} customer={editCustomer} onClose={() => setEditCustomer(null)} onSaved={customerEdited} />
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
          onWithoutBarcode={(cat) => setPicker({ idx: active, cat: cat || '' })}
        />
        {modals}
      </div>
    );
  }

  /* ---------- Theke: Verleih (Kunde gewählt) ---------- */
  // Kaution: Vorschlag (Summe der Kautionen der Kategorien), solange kein Betrag eingetragen ist
  const depositSugg = !deposit.amount && depositSuggestion > 0;
  const noteBtn = <button type="button" className="co-add" onClick={(e) => { e.preventDefault(); setNotesOpen(true); }}><Plus size={14} /> Notiz zum Verleih</button>;
  const tIdx = Math.min(active, Math.max(0, persons.length - 1));
  const target = persons[tIdx];
  const targetName = target ? target.name || `Person ${tIdx + 1}` : customer ? customerName(customer) : '';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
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
  // Abholung: statt der Kundennummer steht vorne die Reservierungsnummer – so passt bei 1366 px auch die Telefonnummer ganz
  const meta = customer ? [customer.hotel, [customer.zip, customer.city].filter(Boolean).join(' '), customer.phone, !reservation && customer.customer_no].filter(Boolean) : [];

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
                {/* kurz („−10 %“), damit sie bei langem Namen ganz bleibt – gekürzt wird nur der Name */}
                {customer.discount_percent > 0 && <span className="pill ok" title={`Stammrabatt ${fmtPct(customer.discount_percent)} %`}>−{fmtPct(customer.discount_percent)} %</span>}
              </div>
              <div className="cbar-acts">
                <button type="button" className="cb-act" onClick={() => setEditCustomer(customer)} title="Kunde bearbeiten"><Pencil size={15} /><span>Bearbeiten</span></button>
                <button type="button" className="cb-act keep" onClick={() => nav(`/kunden/${customer.id}`)} title="Kundenakte öffnen"><FolderOpen size={15} /><span>Akte</span></button>
                <button type="button" className="cb-act keep" onClick={() => set((x) => ({ customer: null, prevCustomerId: x.customer?.id }))} title="Anderen Kunden wählen"><RefreshCw size={15} /><span>Wechseln</span></button>
              </div>
              {/* Meta läuft unter Name und Aktionen über die volle Breite: Unterkunft und Ort zuerst, Kundennummer zuletzt */}
              <div className="cbar-meta" title={[reservation && `Reservierung ${reservation.reservation_no}`, ...meta, reservation && customer.customer_no].filter(Boolean).join(' · ')}>
                {reservation && <span className="cbar-res"><CalendarCheck size={14} aria-label="Reservierung" /> {reservation.reservation_no}{meta.length ? <i>·</i> : null}</span>}
                {meta.join('  ·  ')}
              </div>
              {customer.notes && <div className="cbar-note" title={customer.notes}><AlertTriangle size={14} /> <span>{customer.notes}</span></div>}
            </div>
          ) : (
            <div className="cbar-pick">
              <span className="cbar-label">Kunde</span>
              <div className="grow"><CustomerPicker value={null} onChange={pickCustomer} onScan={onScan} autoFocus={!items.length || s.prevCustomerId != null} /></div>
            </div>
          )}

          <div className="period">
            <div className="stepper" title="Miettage">
              <button type="button" onClick={() => { setDays(days - 1); backToScan(); }} disabled={days <= minDays} aria-label="Einen Tag weniger"><Minus size={16} /></button>
              <span><b>{days}</b> {days === 1 ? 'Tag' : 'Tage'}</span>
              <button type="button" onClick={() => { setDays(days + 1); backToScan(); }} aria-label="Einen Tag mehr"><Plus size={16} /></button>
            </div>
            <div className="pop-anchor">
              <button type="button" className={`period-btn ${menu === 'period' ? 'on' : ''} ${badPeriod || dateBad ? 'warn' : ''}`} onClick={() => (menu === 'period' ? closeMenu() : setMenu('period'))} title="Ausgabe und Rückgabe ändern">
                <span className="pb-c"><small>Ausgabe</small><b>{dayLabel(start)} {fmtTime(start)}</b></span>
                <ArrowRight size={15} className="pb-arrow" />
                <span className="pb-c"><small>Rückgabe</small><b>{dayLabel(end)} {fmtTime(end)}</b></span>
                <ChevronDown size={15} className="pb-chev" />
              </button>
              <Popover open={menu === 'period'} onClose={closeMenu} align="right" width={400} className="pop-period">
                <div className="pop-title">Mietzeitraum</div>
                <div className="pf"><span>Ausgabe</span><DateTimeField label="Ausgabe" value={start} onChange={(v) => set({ start: v })} onBad={(b) => setBadDate((x) => ({ ...x, start: b }))} /></div>
                <div className="pf"><span>Rückgabe</span><DateTimeField label="Rückgabe" value={end} onChange={(v) => set({ end: v })} onBad={(b) => setBadDate((x) => ({ ...x, end: b }))} /></div>
                <div className="pop-sub">Miettage</div>
                <div className="day-chips">
                  {DAY_BUTTONS.map((n) => (
                    <button key={n} type="button" className={days === n && !badPeriod && !dateBad ? 'active' : ''} disabled={n < minDays} title={n < minDays ? `Ausgabe nach ${returnHour}:00 Uhr – Rückgabe frühestens am Folgetag` : undefined} onClick={() => setDays(n)}>{n}</button>
                  ))}
                </div>
                <div className="pop-info">
                  Rückgabe jeweils bis {returnHour}:00 Uhr – Preise nach Staffel.
                  {lateStart && <> Ausgabe nach {returnHour}:00 Uhr: Rückgabe frühestens am Folgetag, der Ausgabetag zählt mit.</>}
                </div>
                <div className="pop-foot"><span className={badPeriod || dateBad ? 'warn' : 'muted'}>{dateBad ? DATE_HINT : badPeriod ? 'Rückgabe liegt vor der Ausgabe' : `${cap(dayLabel(start))} ${fmtTime(start)} bis ${dayLabel(end)} ${fmtTime(end)} · ${days} ${days === 1 ? 'Tag' : 'Tage'}`}</span><button type="button" className="btn btn-soft" onClick={closeMenu}>Fertig</button></div>
              </Popover>
            </div>
          </div>
        </header>

        {/* ---------- Warenkorb, nach Personen ---------- */}
        <section className="cart rent surface">
          <div className="cart-scan">
            {/* Person nur EINMAL nennen: bei einer Person im Platzhalter, ab zwei Personen in der Auswahl „für … ▾“ */}
            <ScanInput ref={scanRef} big onScan={onScan} autoFocus={false} kbd={false} onKeyDown={onScanKey} placeholder={persons.length > 1 || !targetName ? 'Artikel scannen' : `Artikel scannen für ${targetName}`}>
              {persons.length > 1 && (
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
              <button type="button" className={`btn btn-soft btn-lg ${menu === 'cats' ? 'on' : ''}`} onClick={() => (menu === 'cats' ? closeMenu() : setMenu('cats'))} title="Artikel ohne Barcode nach Kategorie wählen">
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

          <div className="cart-list">
          {/* Personen ganz oben weggerollt (Familie bei 1366 px): schmaler Hinweis an der Oberkante, Klick holt sie zurück */}
          {above.length > 0 && (
            <button type="button" className="up-hint" onClick={() => { cartRef.current?.scrollTo({ top: 0, behavior: 'smooth' }); focusScan(); }} title="Nach oben rollen">
              <ArrowUp size={14} />
              {above.length === 1
                ? <span><b>{persons[above[0]]?.name || `Person ${above[0] + 1}`}</b> · {persons[above[0]]?.items.length || 0} Artikel</span>
                : <span><b>{above.length} Personen</b> · {above.reduce((n, i) => n + (persons[i]?.items.length || 0), 0)} Artikel</span>}
            </button>
          )}
          <div className="cart-body scroll-fade fade-b" ref={cartRef} onScroll={measureAbove}>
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
                scan={(code) => { if (active !== idx) set({ active: idx }); onScan(code, idx); focusScan(); }}
              />
            ))}
            {customer && lastVisit && lastVisit.cid === customer.id && persons.length <= 1 && (
              <div className="last-visit" title={lastVisit.old ? 'Name, Jahrgang und Fahrkönnen – Maße bitte neu fragen (älter als 30 Tage)' : 'Name, Jahrgang, Maße und Fahrkönnen aus dem letzten Verleih'}>
                <Users size={16} />
                <span className="grow">Letztes Mal ({lastVisit.date.toLocaleDateString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace(',', '')}) dabei: <b>{lastVisit.persons.map((p) => (/^Person \d+$/.test(p.name.trim()) ? '1 weitere Person' : p.name)).join(', ')}</b></span>
                <button type="button" className="btn btn-sm btn-soft" onClick={takeLastVisit}>Übernehmen</button>
                <button type="button" className="icon-btn" onClick={() => { setLastVisit(null); focusScan(); }} title="Nicht übernehmen"><X size={15} /></button>
              </div>
            )}
            {customer && (
              <button type="button" className="add-person" onClick={addPerson} title="Person hinzufügen (F10)">
                <UserPlus size={17} /> Person hinzufügen <Kbd>F10</Kbd>
              </button>
            )}
          </div>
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

        {/* kurzer Fade unten (fade-short): ein Eingabefeld am unteren Rand wirkt sonst gesperrt */}
        <div className="co-body scroll-fade fade-short">
          <div className="co-rows">
            <div className="co-row"><span>Miete</span><b>{fmtMoney(subtotal)}</b></div>
            <div className="co-row">
              <span>Rabatt</span>
              <span className="co-pct" title={badDiscount ? 'Rabatt nur 0–100 % – Abschließen ist gesperrt' : undefined}>
                <PercentInput bare value={discount} inputClassName={badDiscount ? 'bad' : ''} aria-invalid={badDiscount || undefined} onChange={(v) => set({ discount: v })} onScan={scanFromField} onBlur={() => String(discount).trim() === '' && set({ discount: 0 })} aria-label="Rabatt in Prozent" /> %
              </span>
              <b className={discountAmt > 0 ? '' : 'dim'}>{discountAmt > 0 ? fmtMoney(-discountAmt) : '–'}</b>
            </div>
            <label className="co-row clickable-row">
              <span>Bruchschutz <small>{fmtPct(settings.insurance_percent)} %</small></span>
              <span className="switch"><input type="checkbox" checked={insurance} onChange={(e) => { set({ insurance: e.target.checked }); backToScan(); }} /><i /></span>
              <b className={insurance ? '' : 'dim'}>{insurance ? fmtMoney(insuranceFee) : '–'}</b>
            </label>
            {/* Gesamt (Vertragssumme) vor dem Abzug der Anzahlung – „Zu zahlen“ oben ist Gesamt minus Anzahlung */}
            {(prepaid > 0 || discountAmt > 0 || insurance) && <div className="co-row total"><span>Gesamt</span><b>{fmtMoney(total)}</b></div>}
            {prepaid > 0 && <div className="co-row"><span>Anzahlung</span><b className="ok">{fmtMoney(-prepaid)}</b></div>}
          </div>

          <div className="co-sec">
            {/* Bar-Kaution wird zusammen mit der Miete kassiert: Bar-Gesamt rechts neben „Zahlart“ (spart bei 768 px eine Zeile) */}
            <div className="co-sec-h">
              <span className="co-sec-l">Zahlart</span>
              {showCash && cashDeposit > 0 && (
                <span className="co-cashnote" title={pay.method === 'bar' && payAmount > 0 ? `Bar: Miete ${fmtMoney(payAmount)} + Kaution ${fmtMoney(cashDeposit)} = ${fmtMoney(cashDue)}` : `Bar: Kaution ${fmtMoney(cashDeposit)}`}>
                  {pay.method === 'bar' && payAmount > 0 ? <>Bar gesamt <b>{fmtMoney(cashDue)}</b> mit Kaution</> : <>Bar: Kaution <b>{fmtMoney(cashDeposit)}</b></>}
                </span>
              )}
            </div>
            <PayMethodPicker value={pay.method} onChange={(m) => { set({ pay: { method: m, amount: null, given: '' } }); backToScan(); }} withLater />
            {pay.method !== 'later' && (
              // Bar: wer hier den gegebenen Schein einträgt (mehr als zu zahlen), meint „Gegeben“ – beim Verlassen dorthin verschieben
              <label className="co-field" onBlur={() => set((x) => (x.pay.method === 'bar' && x.pay.given === '' && x.pay.amount != null && parseNum(x.pay.amount) > toPay + 0.009 ? { pay: { ...x.pay, amount: null, given: x.pay.amount } } : {}))}>
                <span>Jetzt bezahlt</span>
                {/* Scan ins Feld: folgte der Betrag dem zu Zahlenden, folgt er weiter (sonst bliebe er beim alten Betrag stehen) */}
                <MoneyInput value={pay.amount ?? fmtNum(toPay)} inputClassName={over > 0.009 ? 'bad' : ''} onChange={(v) => set((x) => ({ pay: { ...x.pay, amount: v } }))}
                  onScan={(code, before) => { if (before === fmtNum(toPay)) set((x) => ({ pay: { ...x.pay, amount: null } })); scanFromField(code); }} />
              </label>
            )}
            {showCash && (
              // Gegeben und Rückgeld in einer Zeile; das Rückgeld rechnet eine Bar-Kaution mit (wird zusammen kassiert)
              <label className="co-field co-cash">
                <span>Gegeben</span>
                <MoneyInput value={pay.given} placeholder="Betrag" onChange={(v) => set((x) => ({ pay: { ...x.pay, given: v } }))} onScan={scanFromField} />
                <span className="co-chg"><small>Rückgeld</small><b className={change == null ? 'dim' : change < 0 ? 'bad' : ''}>{change == null ? '–' : fmtMoney(change)}</b></span>
              </label>
            )}
          </div>

          <div className="co-sec">
            {/* Kaution: Überschrift wie „Zahlart“, Betrag und Art nebeneinander in voller Breite */}
            <label className="co-depl">
              <span className="co-sec-l">Kaution</span>
              <span className="co-dep">
                <MoneyInput value={deposit.amount} placeholder="Betrag" ariaLabel="Kaution Betrag" onChange={setDepositAmount} onScan={scanFromField} />
                <span className="sel-l">
                  <span aria-hidden="true">Art</span>
                  <select className={`input ${deposit.type ? '' : 'is-empty'} ${depositNoType ? 'bad' : ''}`} value={deposit.type} onChange={(e) => set((x) => ({ deposit: { amount: x.deposit.amount, type: e.target.value, auto: false } }))} aria-label="Art der Kaution">
                    <option value="">wählen</option>
                    {DEPOSIT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </span>
              </span>
              {depositSugg && (
                <button type="button" className="co-sugg" onClick={(e) => { e.preventDefault(); setDepositAmount(fmtNum(depositSuggestion)); backToScan(); }} title="Summe der Kautionen der gewählten Kategorien – Art „Bar“ ist vorbelegt">
                  Vorschlag {fmtMoney(depositSuggestion)} übernehmen
                </button>
              )}
              {/* „+ Notiz“ rechts in der Kopfzeile der Kaution – spart bei 768 px Höhe eine Zeile (Kaution bleibt bei Bar +
                  Bruchschutz + Hinweis unter dem Knopf ganz sichtbar); steht dort der Vorschlag, folgt sie unter der Kaution */}
              {!depositSugg && !(notes || notesOpen) && noteBtn}
            </label>
            {notes || notesOpen ? (
              <label className="co-field"><span>Notiz</span><Input value={notes} autoFocus={notesOpen && !notes} placeholder="zum Verleih" onChange={(e) => set({ notes: e.target.value })} /></label>
            ) : (
              depositSugg && noteBtn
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
            <div className={`cta-reason ${blockWarn ? 'warn' : ''}`}>{blockReason}</div>
          ) : (
            <>
              {openWanted > 0 && <div className="cta-reason warn">{openWanted} {openWanted === 1 ? 'reservierter Artikel' : 'reservierte Artikel'} noch nicht gescannt</div>}
              {resHint && (
                <div className="cta-reason warn" title={`${resHint.r.reservation_no} bleibt sonst offen und belegt weiter Artikel`}>
                  Reservierung {resHint.r.reservation_no} <button type="button" className="cta-link" onClick={() => takeOver(resHint.r.id)}>übernehmen</button>?
                </div>
              )}
              {dinMissing.length > 0 && <div className="cta-reason warn" title="Abschließen fragt nach – Z-Wert in der Personenzeile ergänzen"><AlertTriangle size={14} /> Z-Wert fehlt: {dinMissing.map(nameOf).join(', ')}</div>}
              {dinOdd.length > 0 && <div className="cta-reason warn" title={`Abschließen fragt nach – ${dinOdd.map((p) => `${nameOf(p)}: ${oddOf(p).map((o) => o.text).join(', ')}`).join(' · ')}`}><AlertTriangle size={14} /> Maße prüfen: {dinOdd.map(nameOf).join(', ')}</div>}
              {over > 0.009 && <div className="cta-reason warn" title="Abschließen fragt nach – sonst als Guthaben gebucht">{fmtMoney(over)} mehr als zu zahlen{pay.method === 'bar' ? ' – in „Gegeben“ eintragen' : ''}</div>}
            </>
          )}
          <div className="co-links">
            <button type="button" className="link-quiet" onClick={park} title="Theke freimachen – der Verleih bleibt unter „In Arbeit“ und lässt sich dort fortsetzen">Später fortsetzen</button>
            <button type="button" className="link-quiet" onClick={() => reset()}>Verwerfen <kbd>F12</kbd></button>
          </div>
        </div>
      </aside>

      {modals}
    </div>
  );
}

/** Eine Person mit ihren Artikeln – Maße als eine Zeile, Bearbeiten aufgeklappt darunter */
function PersonSection({ p, idx, on, canRemove, flash, editing, setEditing, activate, update, remove, removeItem, priceOf, pickWanted, lineKey, scan }) {
  const d = dinOf(p);
  const odd = oddOf(p);
  const needs = p.items.some((i) => i.needs_din);
  const guard = useScanGuard();
  // kein Fahrkönnen erfragt: gerechnet wird mit Typ I – angezeigt als „Typ I?“ (angenommen)
  const assumed = !TYPES.some(([v]) => v === String(p.skier_type));
  const type = TYPES.find(([v]) => v === (assumed ? DEFAULT_SKIER_TYPE : String(p.skier_type)));
  const parts = [
    p.birth_year && `Jg. ${p.birth_year}`,
    p.height_cm && `${p.height_cm} cm`,
    p.weight_kg && `${numText(p.weight_kg)} kg`,
    p.shoe_size && `Schuh ${String(p.shoe_size).replace('.', ',')}`,
    p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`
  ].filter(Boolean);
  const typeText = (p.height_cm || p.weight_kg || p.sole_length_mm) && type ? `Typ ${type[1]}${assumed ? '?' : ''}` : '';
  const sum = p.items.reduce((t, it) => t + priceOf(it), 0);
  /** Enter im Namensfeld: Scan (schnelle Folge oder Ziffernfolge ≥ 4 am Ende – kein Name endet so) → Artikel für diese Person, sonst Maße öffnen */
  const onNameKey = (e) => {
    const hit = guard(e);
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const m = hit ? null : String(e.target.value).match(/^(.*?)\s*(\d{4,})$/);
    if (hit || m) {
      update({ name: (hit ? hit.before : m[1]).trim() });
      scan(hit ? hit.code : m[2]);
      return;
    }
    setEditing(true);
  };

  return (
    <section className={`per ${on ? 'on' : ''}`} onMouseDown={activate}>
      <header className="per-head">
        <input
          className="per-name"
          value={p.name}
          placeholder={`Person ${idx + 1}`}
          onChange={(e) => update({ name: e.target.value })}
          onKeyDown={onNameKey}
          aria-label="Name der Person"
        />
        <div className="per-meta">
          {/* aufgeklappt stehen dieselben Werte darunter in der Maßzeile – oben dann nur der Knopf zum Zuklappen, kein Z-Chip */}
          {editing ? (
            <button type="button" className="measures on" onClick={() => setEditing(false)} aria-expanded="true" title="Maße schließen (Esc)">
              <span>Maße</span> <ChevronUp size={14} />
            </button>
          ) : (
            <button type="button" className={`measures ${parts.length || typeText ? '' : 'is-empty'}`} onClick={() => setEditing(true)} aria-expanded="false" title="Maße und Bindung bearbeiten">
              <span>
                {parts.length || typeText ? parts.join(' · ') : 'Maße eingeben'}
                {typeText && <>{parts.length ? ' · ' : ''}<span title={assumed ? 'Fahrkönnen nicht erfragt – Z-Wert mit Typ I gerechnet, bitte fragen' : type[2]}>{typeText}</span></>}
              </span> <Pencil size={13} />
            </button>
          )}
          {/* Z-Wert aus unplausiblen Maßen (8,4 kg, Jahrgang 1033 …): statt der Zahl „Z ? prüfen“ – gedruckt würde sonst ein falscher Wert */}
          {editing ? null : odd.length && !p.din_manual && (d.din != null || needs) ? (
            <button type="button" className="zchip missing" onClick={() => setEditing(true)} title={`Maße prüfen: ${odd.map((o) => o.text).join(', ')} – ungewöhnlich`}>Z ? prüfen</button>
          ) : d.din != null ? (
            <button type="button" className="zchip" onClick={() => setEditing(true)} title={`Z-Wert (Bindungseinstellung)${d.code ? ` · Code ${d.code}` : ''}${assumed ? ' · Fahrkönnen Typ I angenommen' : ''}`}>Z {fmtDin(d.din)}</button>
          ) : needs ? (
            <button type="button" className="zchip missing" onClick={() => setEditing(true)} title="Für den Z-Wert Gewicht und Sohlenlänge eingeben">Z-Wert fehlt</button>
          ) : null}
        </div>
        <span className="per-sum">{p.items.length ? fmtMoney(sum) : ''}</span>
        {canRemove ? <button type="button" className="icon-btn per-x" title="Person entfernen" onClick={(e) => { e.stopPropagation(); remove(); }}><X size={16} /></button> : <span />}
      </header>

      {editing && <MeasureRow p={p} d={d} odd={odd} update={update} close={() => setEditing(false)} scan={scan} />}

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
        {/* reservierter Platzhalter: Enter/Klick wählt aus der Liste, Entf oder × entfernt ihn (z. B. eigene Schuhe dabei) */}
        {p.wanted.map((w, i) => {
          const pick = () => pickWanted(w.category_id);
          const drop = () => update({ wanted: p.wanted.filter((_, j) => j !== i) });
          return (
            <div key={`w${i}`} className="ln wanted" role="button" tabIndex={0} onClick={pick} onKeyDown={(e) => lineKey(e, drop, pick)} title="Reserviert – passenden Artikel scannen oder hier aus der Liste wählen · Entf entfernt den Platzhalter (z. B. eigene Schuhe)">
              <CatIcon name={w.category_name} />
              <span className="ln-cat">{w.category_name}</span>
              <span className="ln-art">noch scannen</span>
              <span className="ln-pick">wählen</span>
              <button type="button" className="icon-btn ln-x" tabIndex={-1} title="Platzhalter entfernen (Entf)" onClick={(e) => { e.stopPropagation(); drop(); }}><X size={15} /></button>
            </div>
          );
        })}
        {!p.items.length && !p.wanted.length && (
          <div className="per-empty"><ScanLine size={16} /> {on ? 'Artikel scannen – sie erscheinen hier' : 'Hier klicken, dann Artikel scannen'}</div>
        )}
      </div>
    </section>
  );
}

/**
 * Maße & Bindung als aufgeklappte Zeile unter der Person: alle Felder in einer Reihe, Einheit im Feld.
 * Enter springt ins nächste Feld, im letzten schließt es; Esc schließt. Ein Scan in ein Feld (Scanner-Enter) bucht den Artikel
 * für diese Person, das Feld behält seinen Wert. Unplausible Werte (odd) sind gelb umrandet, der Z-Wert steht dann auf „prüfen“.
 */
function MeasureRow({ p, d, odd, update, close, scan }) {
  const guard = useScanGuard();
  const bad = Object.fromEntries(odd.map((o) => [o.field, o.text]));
  const mark = (k) => (bad[k] ? { className: 'bad', 'aria-invalid': true, title: `${bad[k]} – ungewöhnlich, bitte prüfen` } : {});
  const f = (k) => ({ 'data-k': k, value: p[k] ?? '', onChange: (e) => update({ [k]: e.target.value }), ...mark(k) });
  // kein Fahrkönnen gewählt: Typ I ist angenommen (damit rechnet der Z-Wert) – nur umrandet, bis jemand fragt und wählt
  const assumed = !TYPES.some(([v]) => v === String(p.skier_type));
  const cur = assumed ? DEFAULT_SKIER_TYPE : String(p.skier_type);
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    const hit = e.target.tagName === 'INPUT' ? guard(e) : null;
    if (hit && e.target.dataset.k) {
      // Scanner hat ins Maßfeld getippt (z. B. 1033 in den Jahrgang): alter Wert zurück, Artikel für diese Person
      e.preventDefault();
      update({ [e.target.dataset.k]: hit.before });
      scan(hit.code);
      return;
    }
    // Enter auf „Selbst eingeben“/„Fertig“ löst den Knopf selbst aus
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
  // dec: Nachkommastellen mit Komma (Gewicht, Schuh) – Textfeld statt type="number", das je nach Browsersprache das Komma verschluckt
  const unit = (k, label, u, dec) => (
    <label className="me-f">
      <span>{label}</span>
      <span className="unit-in">{dec ? <Input inputMode="decimal" autoComplete="off" aria-label={`${label} in ${u}`} {...f(k)} value={numText(p[k] ?? '')} /> : <Input type="number" aria-label={`${label} in ${u}`} {...f(k)} />}<i>{u}</i></span>
    </label>
  );
  return (
    <div className="me-row" onKeyDown={onKey}>
      <label className="me-f"><span>Jahrgang</span><Input type="number" autoFocus aria-label="Jahrgang" placeholder="z.B. 1985" {...f('birth_year')} /></label>
      {unit('height_cm', 'Größe', 'cm')}
      {unit('weight_kg', 'Gewicht', 'kg', true)}
      {unit('shoe_size', 'Schuh', 'EU', true)}
      {unit('sole_length_mm', 'Sohle', 'mm')}
      <div className="me-f me-type">
        <span>Fahrkönnen</span>
        <div className="seg-type" role="radiogroup" aria-label="Fahrkönnen" onKeyDown={onTypeKey}>
          {TYPES.map(([v, l, t]) => (
            <button key={v} type="button" role="radio" aria-checked={!assumed && cur === v} tabIndex={cur === v ? 0 : -1} className={cur !== v ? '' : assumed ? 'assumed' : 'active'} title={cur === v && assumed ? `${t} – angenommen, bitte fragen` : t} onClick={() => update({ skier_type: v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="me-f me-z">
        <span>Z-Wert{!p.din_manual && d.code ? <em> · Code {d.code}</em> : null}</span>
        <div className="me-zv">
          {p.din_manual ? (
            <Input inputMode="decimal" autoComplete="off" aria-label="Z-Wert von Hand" data-k="din" value={numText(p.din ?? '')} onChange={(e) => update({ din: e.target.value })} className="me-din" />
          ) : (
            <b className={d.din == null ? 'none' : odd.length ? 'odd' : ''} title={d.din == null ? 'Gewicht und Sohlenlänge eingeben' : odd.length ? `Maße prüfen: ${odd.map((o) => o.text).join(', ')} – damit wäre der Z-Wert falsch` : 'nach ISO 11088 – vom Techniker prüfen'}>{d.din == null ? '–' : odd.length ? 'prüfen' : fmtDin(d.din)}</b>
          )}
          {/* Aktion, kein Zustand: „Selbst eingeben“ öffnet ein Feld für den Z-Wert, „Automatisch rechnen“ rechnet wieder nach ISO 11088 */}
          {/* schmale Bildschirme: kurzes Verb („Eingeben“/„Rechnen“), damit die Zeile nicht gequetscht wird */}
          <button type="button" className="me-hand" onClick={() => update({ din_manual: !p.din_manual, din: d.din })} aria-label={p.din_manual ? 'Z-Wert automatisch rechnen' : 'Z-Wert selbst eingeben'} title={p.din_manual ? 'Z-Wert wieder nach ISO 11088 aus den Maßen rechnen' : 'Z-Wert selbst eintragen (z. B. Vorgabe des Technikers)'}>
            {p.din_manual ? <Calculator size={14} /> : <Pencil size={13} />}
            <span className="me-hand-l">{p.din_manual ? 'Automatisch rechnen' : 'Selbst eingeben'}</span>
            <span className="me-hand-s">{p.din_manual ? 'Rechnen' : 'Eingeben'}</span>
          </button>
        </div>
      </div>
      <button type="button" className="btn btn-soft me-done" onClick={close}>Fertig</button>
    </div>
  );
}

/** Preis anzeigen, per Klick (oder Enter auf der Zeile) änderbar – gelesen wird streng mit readPrice (lib/rental/model.js) */
function PriceEdit({ value, overridden, onChange }) {
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  const [bad, setBad] = useState(false);
  const ref = useRef(null);
  const closed = useRef(false); // Enter/Esc schließen genau einmal – das folgende Blur ändert nichts mehr
  /**
   * Bearbeiten beenden: apply = Preis übernehmen, back = Fokus zurück auf die Zeile (Tastatur).
   * Unlesbar: mit Enter bleibt das Feld offen (gelb), beim Verlassen bleibt der alte Preis – nie still 0.
   */
  const finish = (apply, back) => {
    if (closed.current) return;
    const empty = v.trim() === '';
    const n = apply && !empty ? readPrice(v) : null;
    if (apply && !empty && n === undefined && back) {
      setBad(true);
      return;
    }
    closed.current = true;
    const row = ref.current?.closest('.ln');
    if (apply && n !== undefined) onChange(empty ? null : String(n));
    else if (apply) toast.warn(`Preis nicht geändert – „${v.trim()}“ ist kein Betrag`);
    setBad(false);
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
          onChange={(e) => { setV(e.target.value); setBad(false); }}
          onBlur={() => finish(true, false)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); finish(false, true); } }}
          className={`price-input ${bad ? 'bad' : ''}`}
          aria-invalid={bad || undefined}
          title={bad ? 'Betrag nicht lesbar – z. B. 25 oder 25,50 (Esc: Preis bleibt)' : undefined}
        />
      </form>
    );
  }
  return (
    <button type="button" tabIndex={-1} className={`ln-price price-btn ${overridden ? 'manual' : ''}`} title={overridden ? 'Preis von Hand geändert – klicken zum Ändern (Enter)' : 'Preis ändern (Enter)'} onClick={(e) => { e.stopPropagation(); closed.current = false; setBad(false); setV(overridden ? String(value).replace('.', ',') : ''); setEdit(true); }}>
      {fmtMoney(value)}
    </button>
  );
}
