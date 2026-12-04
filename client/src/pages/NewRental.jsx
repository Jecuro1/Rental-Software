import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  UserPlus, Trash2, ListPlus, CheckCircle2, ShieldCheck, X, CircleDashed, ChevronRight, ChevronLeft, ChevronDown,
  Banknote, CreditCard, FileText, Clock, Check, Ruler
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced, useHotkey } from '../lib/hooks.js';
import { calculateDin, ageFrom } from '../lib/din.js';
import { fmtMoney, fmtDin, fmtWeekday, fmtTime, toInput, addDays, daysBetween, articleLabel, customerName, SKIER_TYPES } from '../lib/format.js';
import { Button, Card, Field, Input, Select, ScanInput, CategoryChip, Badge, Empty, beep, useToast } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';

let keySeq = 1;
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

/** Z-Wert einer Person (manuell oder automatisch nach ISO 11088) */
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

const STEPS = ['Kunde & Zeitraum', 'Ausrüstung', 'Bezahlen'];
const DAY_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 10, 14];

export default function NewRental() {
  const nav = useNavigate();
  const toast = useToast();
  const { settings } = useAuth();
  const [params] = useSearchParams();
  const scanRef = useRef(null);
  const { data: categories } = useApi('/categories', null, ['categories']);

  const returnHour = Number(settings.return_hour ?? 17);
  const [step, setStep] = useState(0);
  const [customer, setCustomer] = useState(null);
  const [start, setStart] = useState(toInput(new Date()));
  const [end, setEnd] = useState(toInput(addDays(new Date(), 0, returnHour)));
  const [persons, setPersons] = useState([]);
  const [active, setActive] = useState(0);
  const [prices, setPrices] = useState({});
  const [discount, setDiscount] = useState(0);
  const [insurance, setInsurance] = useState(false);
  const [deposit, setDeposit] = useState({ amount: '', type: '' });
  const [pay, setPay] = useState({ method: 'karte', amount: null });
  const [notes, setNotes] = useState('');
  const [reservation, setReservation] = useState(null);
  const [picker, setPicker] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  const [showDates, setShowDates] = useState(false);

  const days = daysBetween(start, end);

  // Reservierung übernehmen -> direkt zu Schritt 2
  useEffect(() => {
    const rid = params.get('reservation');
    if (!rid) return;
    api.get(`/reservations/${rid}`).then((r) => {
      setReservation(r);
      setCustomer(r.customer);
      setStart(toInput(new Date() > new Date(r.start_at.replace(' ', 'T')) ? new Date() : r.start_at));
      setEnd(toInput(r.end_at));
      setNotes(r.notes || '');
      const groups = {};
      for (const l of r.lines) {
        const k = l.person_name || customerName(r.customer);
        groups[k] ||= newPerson({ name: k, height_cm: l.height_cm || '', weight_kg: l.weight_kg || '', shoe_size: l.shoe_size || '', skier_type: l.skier_type || '2' });
        for (let i = 0; i < l.quantity; i++) groups[k].wanted.push({ category_id: l.category_id, category_name: l.category_name, color: l.category_color });
      }
      const ps = Object.values(groups);
      if (ps[0] && ps[0].name === customerName(r.customer)) Object.assign(ps[0], { ...personFromCustomer(r.customer), key: ps[0].key, wanted: ps[0].wanted });
      setPersons(ps.length ? ps : [personFromCustomer(r.customer)]);
      setStep(1);
    });
  }, [params]);

  useEffect(() => {
    const cid = params.get('customer');
    if (cid) api.get(`/customers/${cid}`).then(pickCustomer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const pickCustomer = (c) => {
    setCustomer(c);
    if (c) {
      setDiscount(c.discount_percent || 0);
      setPersons((ps) => (ps.length ? ps.map((p, i) => (i === 0 && !p.items.length ? { ...personFromCustomer(c), key: p.key, wanted: p.wanted } : p)) : [personFromCustomer(c)]));
    }
  };

  // Preise für den Zeitraum holen
  const catIds = useMemo(() => [...new Set(persons.flatMap((p) => p.items.map((i) => i.category_id)))], [persons]);
  const qKey = useDebounced(`${start}|${end}|${catIds.join(',')}`, 150);
  useEffect(() => {
    if (!catIds.length) return;
    api.post('/quote', { category_ids: catIds, start_at: start, end_at: end }).then((r) => setPrices(r.prices));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qKey]);

  useEffect(() => {
    if (step === 1) setTimeout(() => scanRef.current?.focus(), 60);
  }, [step, active]);

  const updatePerson = (idx, patch) => setPersons((ps) => ps.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  const allIds = persons.flatMap((p) => p.items.map((i) => i.id));

  const addArticle = (a, idx = active) => {
    if (allIds.includes(a.id)) {
      toast.warn(`${a.barcode} ist bereits erfasst`);
      beep(300);
      return;
    }
    if (a.status !== 'available') {
      const who = a.current ? ` an ${a.current.first_name || ''} ${a.current.last_name} (${a.current.contract_no})` : '';
      toast.error(`${a.barcode} ist nicht verfügbar: ${a.status === 'rented' ? 'verliehen' + who : a.status}`);
      return;
    }
    let target = idx;
    if (!persons.length) {
      setPersons([customer ? personFromCustomer(customer) : newPerson({ name: 'Person 1' })]);
      target = 0;
    }
    setPersons((ps) =>
      ps.map((p, i) => {
        if (i !== target) return p;
        const w = [...p.wanted];
        const wi = w.findIndex((x) => x.category_id === a.category_id);
        if (wi >= 0) w.splice(wi, 1);
        return { ...p, items: [...p.items, a], wanted: w };
      })
    );
    setLastScan(a.id);
    beep(1046);
  };

  const onScan = async (code) => {
    try {
      addArticle(await api.get(`/articles/barcode/${encodeURIComponent(code)}`));
    } catch (e) {
      toast.error(e);
    }
  };

  const removeItem = (pi, id) => setPersons((ps) => ps.map((p, i) => (i === pi ? { ...p, items: p.items.filter((x) => x.id !== id) } : p)));
  const addPerson = () => {
    setPersons((ps) => [...ps, newPerson({ name: `Person ${ps.length + 1}` })]);
    setActive(persons.length);
  };

  // Summen
  const items = persons.flatMap((p) => p.items);
  const priceOf = (it) => (it.price_override != null && it.price_override !== '' ? Number(it.price_override) : prices[it.category_id] ?? 0);
  const subtotal = items.reduce((s, it) => s + priceOf(it), 0);
  const discountAmt = (subtotal * (Number(discount) || 0)) / 100;
  const insuranceFee = insurance ? ((subtotal - discountAmt) * Number(settings.insurance_percent || 0)) / 100 : 0;
  const total = Math.round((subtotal - discountAmt + insuranceFee) * 100) / 100;
  const prepaid = reservation?.prepaid || 0;
  const toPay = Math.max(0, Math.round((total - prepaid) * 100) / 100);
  const payAmount = pay.method === 'later' ? 0 : pay.amount == null ? toPay : Number(pay.amount) || 0;
  const depositSuggestion = items.reduce((s, it) => s + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  const missing = persons.flatMap((p) => p.wanted);
  const dinMissing = persons.filter((p) => p.items.some((i) => i.needs_din) && dinOf(p).din == null);

  const canNext = step === 0 ? !!customer : step === 1 ? items.length > 0 : true;
  const next = () => {
    if (step === 0 && !customer) return toast.error('Bitte zuerst einen Kunden wählen');
    if (step === 1 && !items.length) return toast.error('Noch keine Artikel erfasst');
    if (step === 1 && dinMissing.length) toast.warn(`Z-Wert fehlt für: ${dinMissing.map((p) => p.name).join(', ')}`);
    if (step < 2) setStep(step + 1);
    else submit();
  };
  useHotkey('ctrl+enter', next, [step, customer, items.length, dinMissing.length, payAmount, pay.method]);

  const submit = async () => {
    if (!customer) return toast.error('Bitte zuerst einen Kunden wählen');
    if (!items.length) return toast.error('Noch keine Artikel erfasst');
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
        persons: persons.map((p) => {
          const d = dinOf(p);
          return { ...p, din: d.din, skier_code: d.code, items: p.items.map((i) => ({ article_id: i.id, price: i.price_override ?? undefined })) };
        })
      });
      toast(`Vertrag ${r.contract_no} erstellt`);
      nav(`/vertraege/${r.id}?print=1`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const setDays = (n) => setEnd(toInput(addDays(start, n - 1, returnHour)));

  return (
    <div className="wizard">
      <div className="page-head">
        <div>
          <h1>Neuer Verleih {reservation && <Badge color="violet">Reservierung {reservation.reservation_no}</Badge>}</h1>
        </div>
        <Stepper step={step} setStep={(s) => (s <= step || (s === 1 && customer) || (s === 2 && items.length)) && setStep(s)} />
      </div>

      {/* ---------- Schritt 1: Kunde & Zeitraum ---------- */}
      {step === 0 && (
        <div className="wizard-body">
          <section className="step-section">
            <h2 className="step-title"><span className="step-num">1</span> Wer mietet?</h2>
            <CustomerPicker value={customer} onChange={pickCustomer} autoFocus={!params.get('reservation')} />
          </section>

          <section className="step-section">
            <h2 className="step-title"><span className="step-num">2</span> Wie viele Tage?</h2>
            <div className="day-grid">
              {DAY_BUTTONS.map((n) => (
                <button key={n} className={`day-btn ${days === n ? 'active' : ''}`} onClick={() => setDays(n)}>
                  <b>{n}</b>
                  <span>{n === 1 ? 'Tag' : 'Tage'}</span>
                </button>
              ))}
            </div>
            <div className="period-line">
              <Clock size={18} />
              <span>
                <b>{fmtWeekday(start)}</b> {fmtTime(start)} Uhr  →  <b>{fmtWeekday(end)}</b> {fmtTime(end)} Uhr
              </span>
              <Badge color="blue">{days} {days === 1 ? 'Tag' : 'Tage'}</Badge>
              <button className="link-btn" onClick={() => setShowDates(!showDates)}>
                {showDates ? 'ausblenden' : 'Zeitraum genau einstellen'}
              </button>
            </div>
            {showDates && (
              <div className="grid g2 mt" style={{ maxWidth: 520 }}>
                <Field label="Beginn"><Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
                <Field label="Rückgabe"><Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ---------- Schritt 2: Ausrüstung ---------- */}
      {step === 1 && (
        <div className="equip">
          <aside className="person-tabs">
            <div className="person-tabs-title">Personen</div>
            {persons.map((p, idx) => {
              const d = dinOf(p);
              return (
                <button key={p.key} className={`person-tab ${idx === active ? 'active' : ''}`} onClick={() => setActive(idx)}>
                  <span className="avatar">{idx + 1}</span>
                  <span className="grow" style={{ textAlign: 'left', minWidth: 0 }}>
                    <span className="person-tab-name">{p.name || `Person ${idx + 1}`}</span>
                    <span className="person-tab-sub">
                      {p.items.length} Artikel{d.din != null ? ` · Z-Wert ${fmtDin(d.din)}` : ''}
                      {p.wanted.length ? ` · ${p.wanted.length} offen` : ''}
                    </span>
                  </span>
                </button>
              );
            })}
            <button className="person-tab add" onClick={addPerson}><UserPlus size={18} /> Person hinzufügen</button>
          </aside>

          <div className="equip-main">
            {persons[active] ? (
              <PersonPanel
                p={persons[active]}
                idx={active}
                scanRef={scanRef}
                onScan={onScan}
                onChange={(patch) => updatePerson(active, patch)}
                onRemove={persons.length > 1 ? () => { setPersons((ps) => ps.filter((_, i) => i !== active)); setActive(0); } : null}
                onRemoveItem={(id) => removeItem(active, id)}
                onPick={(cat) => setPicker({ idx: active, cat })}
                priceOf={priceOf}
                lastScan={lastScan}
              />
            ) : (
              <>
                <ScanInput ref={scanRef} onScan={onScan} big placeholder="Ersten Artikel scannen …" />
                <Card className="mt"><Empty title="Noch keine Person" /></Card>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---------- Schritt 3: Bezahlen ---------- */}
      {step === 2 && (
        <div className="pay-layout">
          <Card title="Zusammenfassung" pad={false}>
            <div className="card-body summary-head">
              <div><span className="muted">Kunde</span><b>{customerName(customer)}</b></div>
              <div><span className="muted">Zeitraum</span><b>{fmtWeekday(start)} – {fmtWeekday(end)}</b> ({days} T.)</div>
            </div>
            {persons.filter((p) => p.items.length).map((p) => {
              const d = dinOf(p);
              return (
                <div key={p.key}>
                  <div className="summary-person">{p.name} {d.din != null && <Badge color="blue">Z-Wert {fmtDin(d.din)}</Badge>}</div>
                  {p.items.map((it) => (
                    <div key={it.id} className="summary-row">
                      <CategoryChip name={it.category_name} color={it.category_color} />
                      <span className="grow muted">{articleLabel(it)}</span>
                      <b>{fmtMoney(priceOf(it))}</b>
                    </div>
                  ))}
                </div>
              );
            })}
            {missing.length > 0 && <div className="alert" style={{ margin: 16 }}><CircleDashed size={16} /> Aus der Reservierung noch nicht ausgegeben: {missing.map((m) => m.category_name).join(', ')}</div>}
          </Card>

          <div className="col gap">
            <Card title="Extras">
              <div className="option-row">
                <label className="check big"><input type="checkbox" checked={insurance} onChange={(e) => setInsurance(e.target.checked)} /><ShieldCheck size={18} /> Bruch- & Diebstahlschutz <span className="muted">({settings.insurance_percent || 0} %)</span></label>
                <span>{fmtMoney(insuranceFee)}</span>
              </div>
              <div className="option-row">
                <span>Rabatt</span>
                <span className="row gap-s"><Input type="number" min="0" max="100" value={discount} onChange={(e) => setDiscount(e.target.value)} style={{ width: 80 }} /> %</span>
              </div>
              <div className="option-row">
                <span>Kaution {depositSuggestion > 0 && <span className="muted small">(Vorschlag {fmtMoney(depositSuggestion)})</span>}</span>
                <span className="row gap-s">
                  <Input type="number" value={deposit.amount} placeholder="0" onChange={(e) => setDeposit({ ...deposit, amount: e.target.value })} style={{ width: 90 }} />
                  <Select placeholder="als …" value={deposit.type} onChange={(e) => setDeposit({ ...deposit, type: e.target.value })} options={[['bar', 'Bargeld'], ['ausweis', 'Ausweis'], ['kreditkarte', 'Kreditkarte']]} style={{ width: 130 }} />
                </span>
              </div>
              <div className="option-row">
                <span>Notiz</span>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} style={{ maxWidth: 260 }} />
              </div>
            </Card>

            <Card title="Zahlung">
              <div className="pay-methods">
                {[['karte', 'Karte', CreditCard], ['bar', 'Bar', Banknote], ['rechnung', 'Rechnung', FileText], ['later', 'Bei Rückgabe', Clock]].map(([v, l, I]) => (
                  <button key={v} className={`pay-method ${pay.method === v ? 'active' : ''}`} onClick={() => setPay({ method: v, amount: null })}>
                    <I size={22} /> {l}
                  </button>
                ))}
              </div>
              {pay.method !== 'later' && (
                <div className="option-row mt">
                  <span>Betrag jetzt</span>
                  <Input type="number" step="0.01" value={pay.amount ?? toPay} onChange={(e) => setPay({ ...pay, amount: e.target.value })} style={{ width: 120, textAlign: 'right', fontWeight: 700 }} />
                </div>
              )}
              {prepaid > 0 && <div className="option-row green"><span>Anzahlung aus Reservierung</span><b>−{fmtMoney(prepaid)}</b></div>}
              {payAmount < toPay && <div className="muted small mt">Offen bei Rückgabe: {fmtMoney(toPay - payAmount)}</div>}
            </Card>
          </div>
        </div>
      )}

      {/* ---------- Fußleiste ---------- */}
      <div className="wizard-bar">
        <div className="wizard-bar-info">
          <span><b>{customer ? customerName(customer) : 'Kein Kunde'}</b></span>
          <span className="muted">{days} {days === 1 ? 'Tag' : 'Tage'} · {items.length} Artikel{persons.length > 1 ? ` · ${persons.length} Personen` : ''}</span>
        </div>
        <div className="wizard-bar-total">
          {discountAmt > 0 && <span className="muted small">−{fmtMoney(discountAmt)} Rabatt</span>}
          <span className="muted">Gesamt</span>
          <b>{fmtMoney(total)}</b>
        </div>
        {step > 0 && <Button size="lg" icon={ChevronLeft} onClick={() => setStep(step - 1)}>Zurück</Button>}
        {step < 2 ? (
          <Button size="lg" variant="primary" onClick={next} disabled={!canNext}>
            Weiter: {STEPS[step + 1]} <ChevronRight size={20} />
          </Button>
        ) : (
          <Button size="lg" variant="success" icon={CheckCircle2} loading={busy} onClick={submit}>
            {payAmount > 0 ? `${fmtMoney(payAmount)} kassieren & drucken` : 'Abschließen & drucken'}
          </Button>
        )}
      </div>

      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={allIds}
        onClose={() => setPicker(null)}
        onPick={(a) => { addArticle(a, picker.idx); setPicker(null); }}
      />
    </div>
  );
}

function Stepper({ step, setStep }) {
  return (
    <div className="stepper">
      {STEPS.map((s, i) => (
        <button key={s} className={`stepper-item ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`} onClick={() => setStep(i)}>
          <span className="stepper-num">{i < step ? <Check size={15} /> : i + 1}</span>
          {s}
          {i < STEPS.length - 1 && <ChevronRight size={16} className="stepper-sep" />}
        </button>
      ))}
    </div>
  );
}

function PersonPanel({ p, idx, scanRef, onScan, onChange, onRemove, onRemoveItem, onPick, priceOf, lastScan }) {
  const d = dinOf(p);
  const needsDin = p.items.some((i) => i.needs_din);
  const [open, setOpen] = useState(false);
  const showBody = open || (needsDin && d.din == null);
  const f = (k) => ({ value: p[k] ?? '', onChange: (e) => onChange({ [k]: e.target.value }) });

  return (
    <>
      <div className="row gap mb">
        <Input value={p.name} onChange={(e) => onChange({ name: e.target.value })} placeholder={`Name Person ${idx + 1}`} className="person-name-input" />
        {onRemove && <Button variant="ghost" icon={X} onClick={onRemove}>Person entfernen</Button>}
      </div>

      <ScanInput ref={scanRef} onScan={onScan} big autoFocus placeholder={`Artikel für ${p.name || 'diese Person'} scannen …`} />

      <div className="item-list mt">
        {!p.items.length && !p.wanted.length && <div className="item-empty">Noch keine Ausrüstung – Barcode scannen oder <button className="link-btn" onClick={() => onPick()}>Artikel ohne Barcode wählen</button></div>}
        {p.items.map((it) => (
          <div key={it.id} className={`item-big ${lastScan === it.id ? 'flash-ok' : ''}`}>
            <span className="item-color" style={{ background: it.category_color }} />
            <div className="grow">
              <div className="item-title">{it.category_name}</div>
              <div className="muted">{articleLabel(it)} · <span className="mono">{it.barcode}</span></div>
            </div>
            {!!it.needs_din && <Badge color={d.din != null ? 'blue' : 'amber'}>{d.din != null ? `Z-Wert ${fmtDin(d.din)}` : 'Z-Wert fehlt'}</Badge>}
            <PriceEdit
              value={priceOf(it)}
              overridden={it.price_override != null && it.price_override !== ''}
              onChange={(v) => onChange({ items: p.items.map((x) => (x.id === it.id ? { ...x, price_override: v } : x)) })}
            />
            <button className="icon-btn" onClick={() => onRemoveItem(it.id)} title="Entfernen"><Trash2 size={18} /></button>
          </div>
        ))}
        {p.wanted.map((w, i) => (
          <div key={'w' + i} className="item-big wanted">
            <span className="item-color" style={{ background: w.color }} />
            <div className="grow">
              <div className="item-title">{w.category_name}</div>
              <div className="muted">reserviert – bitte scannen</div>
            </div>
            <Button size="sm" onClick={() => onPick(w.category_id)}>Auswählen</Button>
          </div>
        ))}
      </div>
      {p.items.length > 0 && (
        <button className="link-btn mt" onClick={() => onPick()}><ListPlus size={16} /> Artikel ohne Barcode wählen</button>
      )}

      <div className={`body-data ${showBody ? 'open' : ''}`}>
        <button className="body-data-head" onClick={() => setOpen(!showBody)}>
          <Ruler size={18} />
          <span className="grow">
            <b>Körperdaten & Bindungseinstellung</b>
            <span className="muted"> {[p.height_cm && `${p.height_cm} cm`, p.weight_kg && `${p.weight_kg} kg`, p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`].filter(Boolean).join(' · ')}</span>
          </span>
          <span className={`din-pill ${d.din == null ? 'empty' : ''}`}>Z-Wert {fmtDin(d.din)}</span>
          <ChevronDown size={18} className="chev" />
        </button>
        {showBody && (
          <div className="body-data-grid">
            <Field label="Größe (cm)"><Input type="number" {...f('height_cm')} /></Field>
            <Field label="Gewicht (kg)"><Input type="number" {...f('weight_kg')} /></Field>
            <Field label="Jahrgang"><Input type="number" placeholder="z.B. 1990" {...f('birth_year')} /></Field>
            <Field label="Schuhgröße"><Input type="number" step="0.5" {...f('shoe_size')} /></Field>
            <Field label="Sohlenlänge (mm)"><Input type="number" {...f('sole_length_mm')} /></Field>
            <Field label="Fahrkönnen"><Select options={SKIER_TYPES} {...f('skier_type')} /></Field>
            <Field label={d.code ? `Z-Wert (Code ${d.code})` : 'Z-Wert'} hint={<button className="link-btn small" onClick={() => onChange({ din_manual: !p.din_manual, din: d.din })}>{p.din_manual ? 'wieder automatisch' : 'von Hand ändern'}</button>}>
              {p.din_manual ? (
                <Input type="number" step="0.25" value={p.din ?? ''} onChange={(e) => onChange({ din: e.target.value })} />
              ) : (
                <div className="din-value">{fmtDin(d.din)}</div>
              )}
            </Field>
          </div>
        )}
      </div>
    </>
  );
}

/** Preis als Betrag anzeigen, per Klick änderbar */
function PriceEdit({ value, overridden, onChange }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  if (edit) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); onChange(v === '' ? null : v); setEdit(false); }} className="row gap-s">
        <Input autoFocus type="number" step="0.5" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { onChange(v === '' ? null : v); setEdit(false); }} className="price-input" />
      </form>
    );
  }
  return (
    <button className="price-btn" title="Preis ändern" onClick={() => { setV(overridden ? String(value) : ''); setEdit(true); }}>
      {fmtMoney(value)}
      {overridden && <span className="badge badge-amber">geändert</span>}
    </button>
  );
}
