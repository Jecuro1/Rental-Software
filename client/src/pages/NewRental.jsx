import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { User, CalendarClock, Users, ScanLine, Calculator, UserPlus, Trash2, Pencil, RefreshCw, FolderOpen, Search, CheckCircle2, X, Phone, BedDouble, MapPin, Mail } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { calculateDin, ageFrom } from '../lib/din.js';
import { fmtMoney, fmtDin, fmtTime, fmtWeekday, toInput, addDays, daysBetween, customerName, SKIER_TYPES } from '../lib/format.js';
import { Button, Card, Input, Select, ScanInput, Badge, beep, useToast, PayMethodPicker, useConfirm, moneyTone, Kbd, Avatar, EmptyState } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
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
    setTimeout(() => document.querySelector('.persons-table tbody tr:last-child input')?.focus(), 60);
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
  const startDate = start.slice(0, 10);
  const today = new Date().toLocaleDateString('sv-SE');
  const tomorrow = addDays(new Date(), 1).toLocaleDateString('sv-SE');
  // gleiche Wortwahl für Ausgabe und Rückgabe: heute / morgen / Wochentag
  const relDay = (v) => (v.slice(0, 10) === today ? 'heute' : v.slice(0, 10) === tomorrow ? 'morgen' : fmtWeekday(v));

  // zuletzt gescannte Position sichtbar halten (rein optisch: nur scrollen, keine Daten)
  useEffect(() => {
    if (lastScan) document.querySelector('.verleih .pos-table tr.flash-ok')?.scrollIntoView({ block: 'nearest' });
  }, [lastScan]);

  const zeit = (
    <div className={`zeit ${customer ? 'zeit-row' : ''}`}>
      <label className="zl-a">Ausgabe{customer && <small>{relDay(start)}</small>}</label>
      <Input className="zi-a" type="datetime-local" value={start} onChange={(e) => set({ start: e.target.value })} />
      <label className="days-tile" title="Anzahl Miettage">
        <Input type="number" min="1" value={days} onChange={(e) => setDays(Number(e.target.value) || 1)} />
        <span>{days === 1 ? 'Tag' : 'Tage'}</span>
      </label>
      <label className="zl-b">Rückgabe{customer && <small>{relDay(end)}</small>}</label>
      <Input className="zi-b" type="datetime-local" value={end} onChange={(e) => set({ end: e.target.value })} />
      <label className="zl-c">Schnellwahl</label>
      <div className="days-row" title="Schnellwahl Miettage">
        {DAY_BUTTONS.map((n) => (
          <button key={n} type="button" className={`day-s ${days === n ? 'active' : ''}`} onClick={() => setDays(n)}>{n}</button>
        ))}
        {!customer && startDate !== today && <span className="muted small" style={{ marginLeft: 4 }}>Ausgabe {fmtWeekday(start)}</span>}
      </div>
    </div>
  );

  return (
    <div className="verleih">
      {/* ================= KOPF: Kunde + Zeitraum ================= */}
      <div className={`head-row ${customer ? 'one' : ''}`}>
        {!customer ? (
          <>
            <Card title="Kunde" icon={User}>
              <CustomerPicker value={null} onChange={pickCustomer} autoFocus />
              <TodayPickups onPick={(id) => loadReservation(id).catch(toast.error)} />
            </Card>
            <Card title="Mietzeitraum" icon={CalendarClock}
              actions={<Badge color="blue">bis {fmtWeekday(end)}, {fmtTime(end)} Uhr</Badge>}>
              {zeit}
            </Card>
          </>
        ) : (
          /* Kunde + Mietzeitraum als eine flache Leiste: mehr Platz für die Positionen */
          <Card
            className="vhead"
            title={
              <span className="vh-who">
                <Avatar name={customerName(customer)} size={30} />
                <span className="vh-body">
                  <b className="vh-name" title={customerName(customer)}>{customerName(customer)}</b>
                  <span className="id-chip">{customer.customer_no}</span>
                  {customer.blocked ? <Badge color="red" dot>Gesperrt</Badge> : null}
                  {customer.discount_percent > 0 && <Badge color="green">Stammrabatt {customer.discount_percent} %</Badge>}
                  {reservation && <Badge color="violet">Reservierung {reservation.reservation_no}</Badge>}
                  <span className="vh-meta">
                    <span title={`Telefon: ${customer.phone || '–'}`}><Phone size={13} /> {customer.phone || '–'}</span>
                    <span title={`Unterkunft: ${customer.hotel || 'keine'}`}><BedDouble size={13} /> {customer.hotel || <i>keine Unterkunft</i>}</span>
                    <span title={`Ort: ${[customer.zip, customer.city, customer.country].filter(Boolean).join(' ') || '–'}`}><MapPin size={13} /> {[customer.zip, customer.city, customer.country].filter(Boolean).join(' ') || '–'}</span>
                    <span title={`E-Mail: ${customer.email || '–'}`}><Mail size={13} /> {customer.email || '–'}</span>
                  </span>
                </span>
              </span>
            }
            actions={
              <>
                <Button size="sm" icon={Pencil} onClick={() => setEditCustomer(customer)}>Ändern</Button>
                <Button size="sm" icon={FolderOpen} onClick={() => nav(`/kunden/${customer.id}`)}>Akte</Button>
                <Button size="sm" icon={RefreshCw} onClick={() => set({ customer: null })}>Wechseln</Button>
              </>
            }
          >
            {zeit}
            {customer.notes && <div className="cust-hint">{customer.notes}</div>}
          </Card>
        )}
      </div>

      {/* ================= PERSONEN ================= */}
      <Card
        title={`Personen · ${persons.length}`}
        icon={Users}
        pad={false}
        className="persons-card"
        actions={<Button size="sm" icon={UserPlus} onClick={addPerson} disabled={!customer} title="Person hinzufügen (F10)">Person hinzufügen</Button>}
      >
        <div className="table-wrap persons-wrap">
          <table className="table persons-table">
            <thead>
              <tr>
                {/* bei knapper Bildschirmhöhe entfällt der Kartenkopf – Titel und „Person hinzufügen“ stehen dann im Tabellenkopf */}
                <th style={{ width: 28 }} className="ph-ico"><Users size={14} strokeWidth={2} /></th>
                <th><span className="ph-full">Name</span><span className="ph-compact">Personen · {persons.length}</span></th>
                <th className="num" style={{ width: 70 }}>Jahrg.</th>
                <th className="num" style={{ width: 66 }}>Größe</th>
                <th className="num" style={{ width: 66 }}>Gewicht</th>
                <th className="num" style={{ width: 60 }}>Schuh</th>
                <th className="num" style={{ width: 66 }}>Sohle</th>
                <th style={{ width: 92 }}>Fahrkönnen</th>
                <th style={{ width: 44 }}>Code</th>
                <th className="num" style={{ width: 86 }}>Z-Wert</th>
                <th className="num" style={{ width: 44 }}>Art.</th>
                <th style={{ width: 28 }} className="ph-add">
                  <button type="button" className="icon-btn ph-compact" onClick={addPerson} disabled={!customer} title="Person hinzufügen (F10)" aria-label="Person hinzufügen"><UserPlus size={15} /></button>
                </th>
              </tr>
            </thead>
            <tbody>
              {!persons.length && (
                <tr className="empty-row slim">
                  <td colSpan={12}>
                    <EmptyState compact icon={customer ? UserPlus : User} title={customer ? 'Noch keine Person' : 'Noch kein Kunde gewählt'}>
                      {customer ? 'Person hinzufügen (F10) oder gleich Artikel scannen' : 'Oben Kunde suchen oder neu anlegen – die Personen folgen automatisch'}
                    </EmptyState>
                  </td>
                </tr>
              )}
              {persons.map((p, idx) => {
                const d = dinOf(p);
                const needs = p.items.some((i) => i.needs_din);
                const f = (k) => ({ value: p[k] ?? '', onChange: (e) => updatePerson(idx, { [k]: e.target.value }), onFocus: () => set({ active: idx }) });
                return (
                  <tr key={p.key} className={idx === active ? 'sel' : ''} onClick={() => set({ active: idx })}>
                    <td className="center"><input type="radio" className="person-radio" checked={idx === active} onChange={() => set({ active: idx })} title="Gescannte Artikel gehen an diese Person" /></td>
                    <td className="cell-in"><Input {...f('name')} placeholder={`Person ${idx + 1}`} style={{ fontWeight: 600 }} /></td>
                    <td className="cell-in"><Input type="number" {...f('birth_year')} className="right" placeholder="Jahr" /></td>
                    <td className="cell-in"><Input type="number" {...f('height_cm')} className="right" placeholder="cm" /></td>
                    <td className="cell-in"><Input type="number" {...f('weight_kg')} className="right" placeholder="kg" /></td>
                    <td className="cell-in"><Input type="number" step="0.5" {...f('shoe_size')} className="right" placeholder="EU" /></td>
                    <td className="cell-in"><Input type="number" {...f('sole_length_mm')} className="right" placeholder="mm" /></td>
                    <td className="cell-in"><Select options={TYPES} {...f('skier_type')} /></td>
                    <td className="center mono">{d.code || '–'}</td>
                    <td className="num">
                      {p.din_manual ? (
                        <Input type="number" step="0.25" value={p.din ?? ''} onChange={(e) => updatePerson(idx, { din: e.target.value })} className="mini-input" style={{ width: 56 }} />
                      ) : (
                        <span className={`din-cell ${d.din == null && needs ? 'missing' : ''}`}>{d.din == null ? (needs ? 'fehlt' : '–') : fmtDin(d.din)}</span>
                      )}
                      <button className="icon-btn" title={p.din_manual ? 'Wieder automatisch berechnen' : 'Z-Wert von Hand eingeben'} onClick={(e) => { e.stopPropagation(); updatePerson(idx, { din_manual: !p.din_manual, din: d.din }); }}>
                        <Pencil size={11} />
                      </button>
                    </td>
                    <td className="num">{p.items.length}{p.wanted.length ? <span className="amber"> +{p.wanted.length}</span> : ''}</td>
                    <td>{persons.length > 1 && <button className="icon-btn" title="Person entfernen" onClick={(e) => { e.stopPropagation(); removePerson(idx); }}><X size={14} /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ================= POSITIONEN ================= */}
      <Card className="fill" pad={false}>
        <div className="col" style={{ height: '100%' }}>
          <div className="scan-area">
            <div className="row gap">
              <h3 className="scan-title" title={`${items.length} Artikel · ${days} ${days === 1 ? 'Tag' : 'Tage'}`}>
                <span className="card-ico"><ScanLine size={15} strokeWidth={2} /></span> Mietartikel
              </h3>
              <div className="grow"><ScanInput ref={scanRef} big onScan={onScan} autoFocus={false} placeholder="Barcode scannen oder eingeben + Enter" /></div>
              <span className="muted small nowrap">für</span>
              <Select value={active} onChange={(e) => set({ active: Number(e.target.value) })} options={persons.map((p, i) => [i, p.name || `Person ${i + 1}`])} placeholder={persons.length ? undefined : '– keine Person –'} className="scan-side" style={{ width: 160 }} disabled={!persons.length} />
              <Button icon={Search} onClick={() => setPicker({ idx: active, cat: '' })} className="scan-side" title="Artikel suchen (F11)">Artikel suchen</Button>
            </div>
            <div className="cat-quick">
              <span className="muted small" style={{ alignSelf: 'center' }}>Ohne Barcode:</span>
              {(categories || []).filter((c) => c.active).map((c) => (
                <button key={c.id} type="button" className="cat-q" title={`${c.name}: ${c.available} frei – Artikel wählen`} onClick={() => setPicker({ idx: active, cat: c.id })}>
                  <i style={{ background: c.color }} />{c.name}<span className={c.available ? '' : 'red'}>{c.available}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="table-wrap grow">
            <table className="table pos-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }} className="num">Pos</th>
                  <th>Person</th>
                  <th>Barcode</th>
                  <th>Kategorie</th>
                  <th>Artikel</th>
                  <th>Länge / Größe</th>
                  <th className="num">Z-Wert</th>
                  <th className="num" style={{ width: 110 }}>Preis</th>
                  <th style={{ width: 30 }} />
                </tr>
              </thead>
              <tbody>
                {!items.length && !persons.some((p) => p.wanted.length) && (
                  <tr className="empty-row tall">
                    <td colSpan={9}>
                      <EmptyState icon={ScanLine} title="Noch keine Artikel erfasst">
                        Barcode scannen, „Artikel suchen“ (F11) oder oben eine Kategorie ohne Barcode anklicken
                      </EmptyState>
                    </td>
                  </tr>
                )}
                {(() => {
                  let pos = 0;
                  return persons.flatMap((p, idx) => {
                    const d = dinOf(p);
                    return [
                      ...p.items.map((it) => (
                        <tr key={it.id} className={lastScan === it.id ? 'flash-ok' : ''} onClick={() => set({ active: idx })}>
                          <td className="num muted">{++pos}</td>
                          <td className="strong">{p.name || `Person ${idx + 1}`}</td>
                          <td className="col-barcode">{it.barcode}</td>
                          <td><span className="color-bar" style={{ background: it.category_color }} />{it.category_name}</td>
                          <td className="col-article">{[it.brand, it.model].filter(Boolean).join(' · ')}</td>
                          <td>{[it.length_cm && `${it.length_cm} cm`, it.size].filter(Boolean).join(' · ')}</td>
                          <td className="num">{it.needs_din ? <span className={`din-cell ${d.din == null ? 'missing' : ''}`}>{d.din == null ? 'fehlt' : fmtDin(d.din)}</span> : ''}</td>
                          <td className="num">
                            <PriceEdit
                              value={priceOf(it)}
                              overridden={it.price_override != null && it.price_override !== ''}
                              onChange={(v) => updatePerson(idx, { items: p.items.map((y) => (y.id === it.id ? { ...y, price_override: v } : y)) })}
                            />
                          </td>
                          <td><button className="icon-btn" title="Position entfernen" onClick={() => removeItem(idx, it.id)}><Trash2 size={14} /></button></td>
                        </tr>
                      )),
                      ...p.wanted.map((w, i) => (
                        <tr key={`w${p.key}-${i}`} className="wanted-row" onClick={() => setPicker({ idx, cat: w.category_id })}>
                          <td />
                          <td>{p.name}</td>
                          <td>–</td>
                          <td><span className="color-bar" style={{ background: w.color }} />{w.category_name}</td>
                          <td colSpan={5}>reserviert – Artikel scannen oder hier klicken</td>
                        </tr>
                      ))
                    ];
                  });
                })()}
              </tbody>
              {items.length > 0 && (
                <tfoot>
                  <tr><td colSpan={7}>{items.length} Positionen</td><td className="num">{fmtMoney(subtotal)}</td><td /></tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </Card>

      {/* ================= ABRECHNUNG ================= */}
      <Card title="Abrechnung" icon={Calculator} className="sumcol">
        <table className="sum-tab">
          <tbody>
            <tr><td>Miete ({items.length} Art. × {days} T.)</td><td>{fmtMoney(subtotal)}</td></tr>
            <tr>
              <td><span className="row gap-s">Rabatt <Input type="number" min="0" max="100" value={discount} onChange={(e) => set({ discount: e.target.value })} className="mini-input" style={{ width: 52 }} /> %</span></td>
              <td>{discountAmt > 0 ? `−${fmtMoney(discountAmt)}` : '–'}</td>
            </tr>
            <tr>
              <td><label className="check"><input type="checkbox" checked={insurance} onChange={(e) => set({ insurance: e.target.checked })} /> Bruchschutz {settings.insurance_percent || 0} %</label></td>
              <td>{insurance ? fmtMoney(insuranceFee) : '–'}</td>
            </tr>
            {prepaid > 0 && <tr><td>Anzahlung (Reservierung)</td><td className="green">−{fmtMoney(prepaid)}</td></tr>}
            <tr className="total"><td>Gesamt</td><td>{fmtMoney(total)}</td></tr>
          </tbody>
        </table>

        <div className={`lcd mt ${moneyTone(toPay)}`}>
          <small>Zu zahlen</small>
          <b>{fmtMoney(toPay)}</b>
        </div>

        <div className="sec-label">Zahlart</div>
        <PayMethodPicker value={pay.method} onChange={(m) => set({ pay: { method: m, amount: null, given: '' } })} withLater />

        <div className="frm one mt">
          {pay.method !== 'later' && (
            <>
              <label>Betrag</label>
              <span className="money-in"><i>€</i><Input type="number" step="0.01" value={pay.amount ?? toPay} onChange={(e) => set({ pay: { ...pay, amount: e.target.value } })} className="right" style={{ fontWeight: 700 }} /></span>
            </>
          )}
          {pay.method === 'bar' && (
            <>
              <label>Gegeben</label>
              <span className="money-in"><i>€</i><Input type="number" step="0.01" value={pay.given} onChange={(e) => set({ pay: { ...pay, given: e.target.value } })} className="right" /></span>
              <label>Rückgeld</label>
              <div className={`val right ${change < 0 ? 'red' : 'green'}`} style={{ justifyContent: 'flex-end', fontSize: 16 }}>{change == null ? '–' : fmtMoney(change)}</div>
            </>
          )}
          <label>Kaution</label>
          <div className="row gap-s">
            <span className="money-in grow"><i>€</i><Input type="number" value={deposit.amount} placeholder={depositSuggestion ? String(depositSuggestion) : '0'} onChange={(e) => set({ deposit: { ...deposit, amount: e.target.value } })} className="right" /></span>
            <Select placeholder="als …" value={deposit.type} onChange={(e) => set({ deposit: { ...deposit, type: e.target.value } })} options={[['bar', 'Bar'], ['ausweis', 'Ausweis'], ['kreditkarte', 'Kreditkarte']]} style={{ width: 110 }} />
          </div>
          <label>Notiz</label>
          <Input value={notes} onChange={(e) => set({ notes: e.target.value })} />
        </div>

        {pay.method !== 'later' && payAmount < toPay - 0.009 && <div className="alert mt small">Offen bei Rückgabe: {fmtMoney(toPay - payAmount)}</div>}
        {dinMissing.length > 0 && <div className="alert mt small">Z-Wert fehlt: {dinMissing.map((p) => p.name || 'Person').join(', ')}</div>}

        <div className="grow" style={{ minHeight: 8 }} />
        <div className="sum-actions">
          <Button variant="success" size="lg" icon={CheckCircle2} loading={busy} disabled={!customer || !items.length} onClick={submit} className="w100">
            Abschließen & Drucken <Kbd>F9</Kbd>
          </Button>
          <Button variant="ghost" icon={X} onClick={() => reset()} disabled={!dirty} className="w100" title="Verwerfen (F12)">Verwerfen</Button>
        </div>
      </Card>

      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={allIds}
        onClose={() => { setPicker(null); focusScan(); }}
        onPick={(a) => { addArticle(a, picker.idx); setPicker(null); focusScan(); }}
      />
      <CustomerModal open={!!editCustomer} customer={editCustomer} onClose={() => setEditCustomer(null)} onSaved={(c) => set({ customer: c })} />
    </div>
  );
}

/** Abholungen heute (Reservierungen) */
function TodayPickups({ onPick }) {
  const { data } = useApi('/dashboard', null, ['reservations', 'rentals']);
  const today = new Date().toLocaleDateString('sv-SE');
  const list = (data?.pickups || []).filter((r) => r.start_at.slice(0, 10) <= today);
  return (
    <div className="pickups">
      {/* heute fällige und überfällige (noch nicht abgeholte) Reservierungen */}
      <div className="sec-label" style={{ marginTop: 0 }}>Offene Abholungen · {list.length}</div>
      <table className="table">
        <tbody>
          {!list.length && <tr className="empty-row"><td style={{ height: 30 }}>Keine offenen Abholungen</td></tr>}
          {list.map((r) => {
            const late = r.start_at.slice(0, 10) < today;
            return (
              <tr key={r.id} className="clickable" onDoubleClick={() => onPick(r.id)}>
                <td style={{ width: 60 }}>
                  <span className={`time-box ${late ? 'late' : ''}`} title={late ? `überfällig – Abholung war ${fmtWeekday(r.start_at)}, ${fmtTime(r.start_at)} Uhr` : `Abholung heute ${fmtTime(r.start_at)} Uhr`}>
                    {late ? `${fmtWeekday(r.start_at).replace(',', '')} ${fmtTime(r.start_at)}` : fmtTime(r.start_at)}
                  </span>
                </td>
                <td className="strong">{customerName(r)}</td>
                <td className="muted">{r.qty} Art.{r.hotel ? ` · ${r.hotel}` : ''}</td>
                <td className="right"><Button size="sm" variant="tonal" onClick={() => onPick(r.id)}>Übernehmen</Button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Preis anzeigen, per Klick änderbar */
function PriceEdit({ value, overridden, onChange }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  if (edit) {
    const done = () => { onChange(v === '' ? null : v); setEdit(false); };
    return (
      <form onSubmit={(e) => { e.preventDefault(); done(); }} style={{ display: 'inline' }}>
        <Input autoFocus type="number" step="0.5" value={v} onChange={(e) => setV(e.target.value)} onBlur={done} className="price-input" />
      </form>
    );
  }
  return (
    <button className="price-btn" title="Preis ändern" onClick={(e) => { e.stopPropagation(); setV(overridden ? String(value) : ''); setEdit(true); }}>
      {overridden && <span className="badge badge-amber">manuell</span>}
      {fmtMoney(value)}
    </button>
  );
}
