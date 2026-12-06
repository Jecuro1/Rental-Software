import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus, X, MoreHorizontal, Pencil, FolderOpen, RefreshCw, ScanLine, Minus, Plus, Search, AlertTriangle, ChevronDown } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { calculateDin, ageFrom } from '../lib/din.js';
import { fmtMoney, fmtDin, fmtTime, fmtWeekday, toInput, addDays, daysBetween, customerName, articleLabel, SKIER_TYPES, STATUS } from '../lib/format.js';
import { Input, Select, ScanInput, beep, useToast, PayMethodPicker, useConfirm, Kbd, Avatar, Popover } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import CounterHome from '../components/CounterHome.jsx';
import CustomerModal from '../components/CustomerModal.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';
import { openPrint } from './RentalDetail.jsx';

let keySeq = 1;
/** angefangener Verleih bleibt erhalten, wenn kurz in eine andere Maske gewechselt wird */
let draft = null;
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
const TYPES = SKIER_TYPES.map(([v, l]) => [v, l.replace(/ \(.*\)/, '')]);

export default function NewRental() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = useAuth();
  const [params, setParams] = useSearchParams();
  const scanRef = useRef(null);
  const { data: categories } = useApi('/categories', null, ['categories', 'articles', 'rentals']);
  const returnHour = Number(settings.return_hour ?? 17);

  const blank = () => ({
    customer: null,
    start: toInput(new Date()),
    end: toInput(addDays(new Date(), 0, returnHour)),
    persons: [],
    active: 0,
    discount: 0,
    insurance: false,
    deposit: { amount: '', type: '' },
    pay: { method: 'karte', amount: null, given: '' },
    notes: '',
    reservation: null
  });
  const fromLink = params.get('reservation') || params.get('customer');
  const [s, setS] = useState(() => (!fromLink && draft ? draft.s : blank()));
  const set = (patch) => setS((x) => ({ ...x, ...(typeof patch === 'function' ? patch(x) : patch) }));
  const { customer, start, end, persons, active, discount, insurance, deposit, pay, notes, reservation } = s;
  const [prices, setPrices] = useState(() => (!fromLink && draft ? draft.prices : {}));
  const [picker, setPicker] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  const [editCustomer, setEditCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState(null);
  const [menu, setMenu] = useState(null); // offenes schwebendes Feld: 'customer' | 'period' | 'cats' | Person-Key
  const homeRef = useRef(null);
  const days = daysBetween(start, end);

  const focusScan = () => setTimeout(() => scanRef.current?.focus(), 60);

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
    if (rid) loadReservation(rid).catch(toast.error);
    if (cid) api.get(`/customers/${cid}`).then(pickCustomer);
    if (rid || cid) setParams({}, { replace: true });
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

  const addArticle = (a, idx = active) => {
    if (allIds.includes(a.id)) {
      beep(300);
      return toast.warn(`${a.barcode} ist bereits erfasst`);
    }
    if (a.status !== 'available') {
      const who = a.current ? ` an ${a.current.first_name || ''} ${a.current.last_name} (${a.current.contract_no})` : '';
      beep(220, 200);
      return toast.error(`${a.barcode} ist nicht verfügbar: ${a.status === 'rented' ? 'verliehen' + who : a.status}`);
    }
    set((x) => {
      let ps = x.persons;
      let target = idx;
      if (!ps.length) {
        ps = [x.customer ? personFromCustomer(x.customer) : newPerson({ name: 'Person 1' })];
        target = 0;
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
    setLastScan(a.id);
    beep(1046);
  };

  const onScan = async (code) => {
    try {
      addArticle(await api.get(`/articles/barcode/${encodeURIComponent(code)}`));
    } catch (e) {
      beep(220, 200);
      toast.error(e);
    }
  };

  const removeItem = (pi, id) => updatePerson(pi, { items: persons[pi].items.filter((x) => x.id !== id) });
  const addPerson = () => {
    if (!customer) return toast.error('Zuerst einen Kunden wählen');
    set((x) => ({ persons: [...x.persons, newPerson({ name: '' })], active: x.persons.length }));
    setTimeout(() => [...document.querySelectorAll('.cart .psec-name')].at(-1)?.focus(), 60);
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
  const payAmount = pay.method === 'later' ? 0 : pay.amount == null ? toPay : Number(pay.amount) || 0;
  const change = pay.method === 'bar' && pay.given ? Number(pay.given) - payAmount : null;
  const depositSuggestion = items.reduce((t, it) => t + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  const dinMissing = persons.filter((p) => p.items.some((i) => i.needs_din) && dinOf(p).din == null);
  const dirty = !!customer || items.length > 0;
  useEffect(() => {
    draft = dirty ? { s, prices } : null;
  }, [dirty, s, prices]);

  const reset = async (ask = true) => {
    if (ask && dirty && !(await confirm({ message: 'Aktuellen Verleih verwerfen?', ok: 'Verwerfen', danger: true }))) return;
    setS(blank());
    setPrices({});
  };

  const submit = async () => {
    if (busy) return;
    if (!customer) return toast.error('Bitte zuerst einen Kunden wählen');
    if (!items.length) return toast.error('Noch keine Artikel erfasst');
    if (dinMissing.length && !(await confirm({ message: `Z-Wert fehlt für: ${dinMissing.map((p) => p.name || 'Person').join(', ')}. Trotzdem abschließen?`, ok: 'Trotzdem' }))) return;
    setBusy(true);
    try {
      const r = await api.post('/rentals', {
        customer_id: customer.id,
        start_at: start,
        end_at: end,
        discount_percent: Number(discount) || 0,
        insurance,
        deposit: Number(deposit.amount) || 0,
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

  const setDays = (n) => set({ end: toInput(addDays(start, Math.max(1, n) - 1, returnHour)) });
  const today = new Date().toLocaleDateString('sv-SE');
  const tomorrow = addDays(new Date(), 1).toLocaleDateString('sv-SE');
  // gleiche Wortwahl für Ausgabe und Rückgabe: heute / morgen / Wochentag
  const relDay = (v) => (v.slice(0, 10) === today ? 'heute' : v.slice(0, 10) === tomorrow ? 'morgen' : fmtWeekday(v));

  // zuletzt gescannte Position sichtbar halten (rein optisch: nur scrollen, keine Daten)
  useEffect(() => {
    if (lastScan) document.querySelector('.cart .item.flash')?.scrollIntoView({ block: 'nearest' });
  }, [lastScan]);


  /* ---------- Theke: Startzustand (Suche + heutiger Tag) ---------- */
  const renting = !!customer || persons.length > 0 || !!reservation;
  const closeMenu = () => setMenu(null);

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
  const openNewCustomer = (term) => {
    const parts = String(term || '').trim().split(/\s+/).filter(Boolean);
    const last = parts.length > 1 ? parts.pop() : parts[0] || '';
    setNewCustomer({ first_name: parts.length && parts[0] !== last ? parts.join(' ') : '', last_name: /\d/.test(last) ? '' : last, phone: /\d/.test(last) ? last : '', country: 'AT', language: 'de', discount_percent: 0 });
  };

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
          onCustomer={pickCustomer}
          onReservation={(id) => loadReservation(id).catch(toast.error)}
          onArticle={idleArticle}
          onNewCustomer={openNewCustomer}
          onWithoutBarcode={() => setPicker({ idx: active, cat: '' })}
        />
        {modals}
      </div>
    );
  }

  /* ---------- Theke: Verleih (Kunde gewählt) ---------- */
  const target = persons[active] || persons[0];
  const targetName = target ? target.name || `Person ${persons.indexOf(target) + 1}` : customer ? customerName(customer) : '';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  // gleiche Prüfung wie der Server (Rückgabe nicht vor Ausgabe) – hier nur sichtbar gemacht, statt erst beim Abschließen zu scheitern
  const badPeriod = !!(start && end && end < start);
  const blockReason = !customer ? 'Zuerst einen Kunden wählen' : !items.length ? 'Noch keine Artikel erfasst' : badPeriod ? 'Rückgabe liegt vor der Ausgabe – Zeitraum anpassen' : '';

  return (
    <div className="theke rental">
      <div className="r-main">
        {/* ---------- Kunde + Zeitraum: eine schlanke Leiste ---------- */}
        <header className="cbar surface">
          {customer ? (
            <div className="cbar-who">
              <Avatar name={customerName(customer)} size={46} />
              <div className="cbar-txt">
                <div className="cbar-name">
                  <b title={customerName(customer)}>{customerName(customer)}</b>
                  {customer.blocked ? <span className="pill danger">gesperrt</span> : null}
                  {customer.discount_percent > 0 && <span className="pill ok">Stammrabatt {customer.discount_percent} %</span>}
                  {reservation && <span className="pill accent">Reservierung {reservation.reservation_no}</span>}
                </div>
                <div className="cbar-meta">{[customer.customer_no, customer.phone, customer.hotel, [customer.zip, customer.city].filter(Boolean).join(' ')].filter(Boolean).join('  ·  ')}</div>
                {customer.notes && <div className="cbar-note"><AlertTriangle size={14} /> {customer.notes}</div>}
              </div>
              <div className="pop-anchor">
                <button type="button" className="icon-btn soft" title="Kunde bearbeiten, Akte, wechseln" onClick={() => setMenu(menu === 'customer' ? null : 'customer')} aria-haspopup="menu"><MoreHorizontal size={20} /></button>
                <Popover open={menu === 'customer'} onClose={closeMenu} width={250}>
                  <button className="menu-row" onClick={() => { closeMenu(); setEditCustomer(customer); }}><Pencil size={16} /> Kunde bearbeiten</button>
                  <button className="menu-row" onClick={() => { closeMenu(); nav(`/kunden/${customer.id}`); }}><FolderOpen size={16} /> Kundenakte öffnen</button>
                  <button className="menu-row" onClick={() => { closeMenu(); set({ customer: null }); }}><RefreshCw size={16} /> Anderen Kunden wählen</button>
                </Popover>
              </div>
            </div>
          ) : (
            <div className="cbar-pick">
              <span className="cbar-label">Kunde</span>
              <div className="grow"><CustomerPicker value={null} onChange={pickCustomer} autoFocus={!items.length} /></div>
            </div>
          )}

          <div className="period">
            <div className="stepper" title="Miettage">
              <button type="button" onClick={() => setDays(days - 1)} disabled={days <= 1} aria-label="Einen Tag weniger"><Minus size={16} /></button>
              <span><b>{days}</b> {days === 1 ? 'Tag' : 'Tage'}</span>
              <button type="button" onClick={() => setDays(days + 1)} aria-label="Einen Tag mehr"><Plus size={16} /></button>
            </div>
            <div className="pop-anchor">
              <button type="button" className={`period-btn ${menu === 'period' ? 'on' : ''} ${badPeriod ? 'warn' : ''}`} onClick={() => setMenu(menu === 'period' ? null : 'period')} title="Ausgabe und Rückgabe ändern">
                <span className="pb-l">Ausgabe {relDay(start)} {fmtTime(start)}</span>
                <span className="pb-v">Rückgabe {relDay(end)}, {fmtTime(end)} <ChevronDown size={15} /></span>
              </button>
              <Popover open={menu === 'period'} onClose={closeMenu} align="right" width={400} className="pop-period">
                <div className="pop-title">Mietzeitraum</div>
                <label className="pf"><span>Ausgabe</span><Input type="datetime-local" value={start} onChange={(e) => set({ start: e.target.value })} /></label>
                <label className="pf"><span>Rückgabe</span><Input type="datetime-local" value={end} onChange={(e) => set({ end: e.target.value })} /></label>
                <div className="pop-sub">Schnellwahl Miettage</div>
                <div className="day-chips">
                  {DAY_BUTTONS.map((n) => (
                    <button key={n} type="button" className={days === n ? 'active' : ''} onClick={() => setDays(n)}>{n}</button>
                  ))}
                </div>
                <div className="pop-foot"><span className="muted">{cap(relDay(start))} {fmtTime(start)} bis {relDay(end)} {fmtTime(end)} · {days} {days === 1 ? 'Tag' : 'Tage'}</span><button type="button" className="btn btn-soft" onClick={closeMenu}>Fertig</button></div>
              </Popover>
            </div>
          </div>
        </header>

        {/* ---------- Warenkorb, nach Personen ---------- */}
        <section className="cart surface">
          <div className="cart-scan">
            <ScanInput ref={scanRef} big onScan={onScan} autoFocus={false} placeholder={targetName ? `Artikel scannen für ${targetName}` : 'Artikel scannen'} />
            <div className="pop-anchor">
              <button type="button" className={`btn btn-soft btn-lg ${menu === 'cats' ? 'on' : ''}`} onClick={() => setMenu(menu === 'cats' ? null : 'cats')} title="Artikel ohne Barcode nach Kategorie wählen">
                Ohne Barcode <ChevronDown size={16} />
              </button>
              <Popover open={menu === 'cats'} onClose={closeMenu} align="right" width={460} className="pop-cats">
                <button type="button" className="menu-row strong" onClick={() => { closeMenu(); setPicker({ idx: active, cat: '' }); }}><Search size={16} /> Alle Artikel durchsuchen <Kbd>F11</Kbd></button>
                <div className="pop-sub">Kategorie wählen – für {targetName || 'die gewählte Person'}</div>
                <div className="cat-grid">
                  {(categories || []).filter((c) => c.active).map((c) => (
                    <button key={c.id} type="button" className="cat-tile" disabled={!c.available} onClick={() => { closeMenu(); setPicker({ idx: active, cat: c.id }); }}>
                      <i style={{ background: c.color }} />
                      <span>{c.name}</span>
                      <small>{c.available ? `${c.available} frei` : 'keine frei'}</small>
                    </button>
                  ))}
                </div>
              </Popover>
            </div>
          </div>

          <div className="cart-body">
            {persons.map((p, idx) => (
              <PersonSection
                key={p.key}
                p={p}
                idx={idx}
                on={idx === active}
                canRemove={persons.length > 1}
                lastScan={lastScan}
                menuOpen={menu === p.key}
                setMenu={(v) => setMenu(v ? p.key : null)}
                activate={() => active !== idx && set({ active: idx })}
                update={(patch) => updatePerson(idx, patch)}
                remove={() => removePerson(idx)}
                removeItem={(id) => removeItem(idx, id)}
                priceOf={priceOf}
                pickWanted={(cat) => setPicker({ idx, cat })}
              />
            ))}
            {customer && (
              <button type="button" className="add-person" onClick={addPerson} title="Person hinzufügen (F10)">
                <UserPlus size={18} /> Person hinzufügen <Kbd>F10</Kbd>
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

        <div className="co-body">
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
              <label className="co-field"><span>Jetzt bezahlt</span><span className="money-in"><i>€</i><Input type="number" step="0.01" value={pay.amount ?? toPay} onChange={(e) => set({ pay: { ...pay, amount: e.target.value } })} /></span></label>
            )}
            {pay.method === 'bar' && (
              <>
                <label className="co-field"><span>Gegeben</span><span className="money-in"><i>€</i><Input type="number" step="0.01" value={pay.given} onChange={(e) => set({ pay: { ...pay, given: e.target.value } })} /></span></label>
                <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
              </>
            )}
          </div>

          <div className="co-sec">
            <label className="co-field">
              <span>Kaution</span>
              <span className="co-dep">
                <span className="money-in"><i>€</i><Input type="number" value={deposit.amount} placeholder={depositSuggestion ? String(depositSuggestion) : '0'} onChange={(e) => set({ deposit: { ...deposit, amount: e.target.value } })} /></span>
                <Select placeholder="als …" value={deposit.type} onChange={(e) => set({ deposit: { ...deposit, type: e.target.value } })} options={[['bar', 'Bar'], ['ausweis', 'Ausweis'], ['kreditkarte', 'Kreditkarte']]} />
              </span>
            </label>
            <label className="co-field"><span>Notiz</span><Input value={notes} placeholder="zum Vertrag" onChange={(e) => set({ notes: e.target.value })} /></label>
          </div>

          {(dinMissing.length > 0 || (pay.method !== 'later' && payAmount < toPay - 0.009)) && (
            <div className="co-notes">
              {dinMissing.length > 0 && <div className="note warn"><AlertTriangle size={15} /> Z-Wert fehlt: {dinMissing.map((p) => p.name || 'Person').join(', ')}</div>}
              {pay.method !== 'later' && payAmount < toPay - 0.009 && <div className="note">Offen bei Rückgabe: {fmtMoney(toPay - payAmount)}</div>}
            </div>
          )}
        </div>

        <div className="co-foot">
          <button type="button" className="btn-cta" disabled={!!blockReason || busy} onClick={submit} aria-busy={busy || undefined}>
            <span>{busy ? 'Speichere …' : 'Abschließen & Drucken'}</span><kbd>F9</kbd>
          </button>
          {blockReason && <div className="cta-reason">{blockReason}</div>}
          <button type="button" className="link-quiet" onClick={() => reset()}>Verwerfen <kbd>F12</kbd></button>
        </div>
      </aside>

      {modals}
    </div>
  );
}

const TYPE_SHORT = Object.fromEntries(SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1]]));

/** Eine Person mit ihren Artikeln – Maße als eine Zeile, Bearbeiten im schwebenden Feld */
function PersonSection({ p, idx, on, canRemove, lastScan, menuOpen, setMenu, activate, update, remove, removeItem, priceOf, pickWanted }) {
  const d = dinOf(p);
  const needs = p.items.some((i) => i.needs_din);
  const parts = [
    p.birth_year && `Jg. ${p.birth_year}`,
    p.height_cm && `${p.height_cm} cm`,
    p.weight_kg && `${p.weight_kg} kg`,
    p.shoe_size && `Schuh ${String(p.shoe_size).replace('.', ',')}`,
    p.sole_length_mm && `Sohle ${p.sole_length_mm}`,
    (p.height_cm || p.weight_kg || p.sole_length_mm) && TYPE_SHORT[p.skier_type] && `Typ ${TYPE_SHORT[p.skier_type]}`
  ].filter(Boolean);
  const sum = p.items.reduce((t, it) => t + priceOf(it), 0);
  const f = (k) => ({ value: p[k] ?? '', onChange: (e) => update({ [k]: e.target.value }) });

  return (
    <section className={`psec ${on ? 'on' : ''}`} onMouseDown={activate}>
      <header className="psec-head">
        <span className="psec-mark" title={on ? 'Gescannte Artikel gehen an diese Person' : 'Klicken: Artikel für diese Person scannen'} />
        <input
          className="psec-name"
          value={p.name}
          placeholder={`Person ${idx + 1}`}
          onChange={(e) => update({ name: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setMenu(true); } }}
          aria-label="Name der Person"
          size={Math.max(8, (p.name || `Person ${idx + 1}`).length + 1)}
        />
        <div className="pop-anchor psec-measures">
          <button type="button" className={`measures ${parts.length ? '' : 'is-empty'}`} onClick={() => setMenu(!menuOpen)} title="Maße und Bindung bearbeiten">
            <span>{parts.length ? parts.join('  ·  ') : 'Maße eingeben'}</span> <Pencil size={13} />
          </button>
          <Popover open={menuOpen} onClose={() => setMenu(false)} width={440} className="pop-measures">
            <div className="pop-title">Maße & Bindung <span className="muted">· {p.name || `Person ${idx + 1}`}</span></div>
            <div className="mf-grid">
              <label className="pf"><span>Jahrgang</span><Input type="number" autoFocus {...f('birth_year')} placeholder="z.B. 1985" /></label>
              <label className="pf"><span>Größe cm</span><Input type="number" {...f('height_cm')} /></label>
              <label className="pf"><span>Gewicht kg</span><Input type="number" {...f('weight_kg')} /></label>
              <label className="pf"><span>Schuh EU</span><Input type="number" step="0.5" {...f('shoe_size')} /></label>
              <label className="pf"><span>Sohle mm</span><Input type="number" {...f('sole_length_mm')} /></label>
              <label className="pf"><span>Fahrkönnen</span><Select options={TYPES} {...f('skier_type')} /></label>
            </div>
            <div className="mf-din">
              <div className="mf-din-v">
                <span className="muted">Z-Wert</span>
                {p.din_manual ? (
                  <Input type="number" step="0.25" value={p.din ?? ''} onChange={(e) => update({ din: e.target.value })} className="mf-din-in" />
                ) : (
                  <b className={d.din == null ? 'none' : ''}>{d.din == null ? 'noch offen' : fmtDin(d.din)}</b>
                )}
                {!p.din_manual && d.code && <span className="muted">Code {d.code}</span>}
              </div>
              <label className="check"><input type="checkbox" checked={!!p.din_manual} onChange={() => update({ din_manual: !p.din_manual, din: d.din })} /> von Hand</label>
            </div>
            {!p.din_manual && d.din == null && <div className="pop-hint">Für den Z-Wert Gewicht und Sohlenlänge eingeben.</div>}
            <div className="pop-foot"><span /><button type="button" className="btn btn-soft" onClick={() => setMenu(false)}>Fertig</button></div>
          </Popover>
        </div>
        {d.din != null ? (
          <button type="button" className="zchip" onClick={() => setMenu(true)} title="Z-Wert (Bindungseinstellung)">Z {fmtDin(d.din)}</button>
        ) : needs ? (
          <button type="button" className="zchip missing" onClick={() => setMenu(true)} title="Z-Wert fehlt – Maße eingeben">Z-Wert fehlt</button>
        ) : null}
        <span className="psec-sum">{p.items.length ? fmtMoney(sum) : ''}</span>
        {canRemove && <button type="button" className="icon-btn psec-x" title="Person entfernen" onClick={(e) => { e.stopPropagation(); remove(); }}><X size={16} /></button>}
      </header>

      <div className="psec-items">
        {p.items.map((it) => (
          <div key={it.id} className={`item ${lastScan === it.id ? 'flash' : ''}`}>
            <span className="it-cat"><i style={{ background: it.category_color }} />{it.category_name}</span>
            <span className="it-art">{[it.brand, it.model].filter(Boolean).join(' ')}</span>
            <span className="it-size">{[it.length_cm && `${it.length_cm} cm`, it.size].filter(Boolean).join(' · ')}</span>
            <span className="it-code">{it.barcode}</span>
            <PriceEdit
              value={priceOf(it)}
              overridden={it.price_override != null && it.price_override !== ''}
              onChange={(v) => update({ items: p.items.map((y) => (y.id === it.id ? { ...y, price_override: v } : y)) })}
            />
            <button type="button" className="icon-btn it-x" title="Position entfernen" onClick={() => removeItem(it.id)}><X size={16} /></button>
          </div>
        ))}
        {p.wanted.map((w, i) => (
          <button key={`w${i}`} type="button" className="item wanted" onClick={() => pickWanted(w.category_id)}>
            <span className="it-cat"><i style={{ background: w.color }} />{w.category_name}</span>
            <span className="it-art">reserviert – Artikel scannen oder hier wählen</span>
          </button>
        ))}
        {!p.items.length && !p.wanted.length && (
          <div className="psec-empty"><ScanLine size={17} /> {on ? 'Artikel scannen – sie erscheinen hier' : 'Hier klicken, dann Artikel scannen'}</div>
        )}
      </div>
    </section>
  );
}

/** Preis anzeigen, per Klick änderbar */
function PriceEdit({ value, overridden, onChange }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  if (edit) {
    const done = () => { onChange(v === '' ? null : v); setEdit(false); };
    return (
      <form onSubmit={(e) => { e.preventDefault(); done(); }} className="it-price">
        <Input autoFocus type="number" step="0.5" value={v} onChange={(e) => setV(e.target.value)} onBlur={done} className="price-input" />
      </form>
    );
  }
  return (
    <button type="button" className={`it-price price-btn ${overridden ? 'manual' : ''}`} title={overridden ? 'Preis von Hand geändert – klicken zum Ändern' : 'Preis ändern'} onClick={(e) => { e.stopPropagation(); setV(overridden ? String(value) : ''); setEdit(true); }}>
      {fmtMoney(value)}
    </button>
  );
}
