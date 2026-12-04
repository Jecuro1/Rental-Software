import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus, Trash2, ListPlus, CheckCircle2, ShieldCheck, User, CalendarRange, X, CircleDashed } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtMoney, toInput, addDays, daysBetween, articleLabel, customerName, SKIER_TYPES, PAY_METHODS } from '../lib/format.js';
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

export default function NewRental() {
  const nav = useNavigate();
  const toast = useToast();
  const { settings } = useAuth();
  const [params] = useSearchParams();
  const scanRef = useRef(null);
  const { data: categories } = useApi('/categories', null, ['categories']);

  const returnHour = Number(settings.return_hour ?? 17);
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

  const days = daysBetween(start, end);

  // Reservierung übernehmen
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
    });
  }, [params]);

  useEffect(() => {
    const cid = params.get('customer');
    if (cid) api.get(`/customers/${cid}`).then(pickCustomer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Neuer Kunde -> erste Person = Kunde
  const pickCustomer = (c) => {
    setCustomer(c);
    if (c) {
      setDiscount(c.discount_percent || 0);
      setPersons((ps) => (ps.length ? ps.map((p, i) => (i === 0 && !p.items.length ? { ...personFromCustomer(c), key: p.key, wanted: p.wanted } : p)) : [personFromCustomer(c)]));
      setTimeout(() => scanRef.current?.focus(), 50);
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
      const a = await api.get(`/articles/barcode/${encodeURIComponent(code)}`);
      addArticle(a);
    } catch (e) {
      toast.error(e);
    }
  };

  const removeItem = (pi, id) => setPersons((ps) => ps.map((p, i) => (i === pi ? { ...p, items: p.items.filter((x) => x.id !== id) } : p)));

  // Summen
  const items = persons.flatMap((p) => p.items);
  const priceOf = (it) => (it.price_override != null && it.price_override !== '' ? Number(it.price_override) : prices[it.category_id] ?? 0);
  const subtotal = items.reduce((s, it) => s + priceOf(it), 0);
  const discountAmt = (subtotal * (Number(discount) || 0)) / 100;
  const insuranceFee = insurance ? ((subtotal - discountAmt) * Number(settings.insurance_percent || 0)) / 100 : 0;
  const total = Math.round((subtotal - discountAmt + insuranceFee) * 100) / 100;
  const prepaid = reservation?.prepaid || 0;
  const toPay = Math.max(0, Math.round((total - prepaid) * 100) / 100);
  const payAmount = pay.amount == null ? toPay : Number(pay.amount) || 0;
  const depositSuggestion = items.reduce((s, it) => s + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  const missing = persons.flatMap((p) => p.wanted);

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
        persons: persons.map((p) => ({
          ...p,
          din: p.din_manual ? Number(p.din) : p.din ?? null,
          items: p.items.map((i) => ({ article_id: i.id, price: i.price_override ?? undefined }))
        }))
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
    <>
      <div className="page-head">
        <div>
          <h1>Neuer Verleih</h1>
          <p>
            Kunde wählen → Personen & Körperdaten → Artikel scannen → abschließen.
            {reservation && <Badge color="violet"> aus Reservierung {reservation.reservation_no}</Badge>}
          </p>
        </div>
      </div>

      <div className="pos">
        <div>
          <Card title="Kunde" icon={User}>
            <CustomerPicker value={customer} onChange={pickCustomer} autoFocus={!params.get('reservation')} />
          </Card>

          <div className="mt-l">
            <ScanInput ref={scanRef} onScan={onScan} big autoFocus={false} placeholder={`Artikel scannen → wird ${persons[active]?.name || 'Person 1'} zugeordnet`} />
          </div>

          <div className="row between mt-l mb">
            <h2>Personen & Ausrüstung</h2>
            <div className="row gap-s">
              <Button icon={ListPlus} onClick={() => setPicker({ idx: active })}>Artikel ohne Barcode</Button>
              <Button icon={UserPlus} onClick={() => { setPersons((ps) => [...ps, newPerson({ name: `Person ${ps.length + 1}` })]); setActive(persons.length); }}>
                Person hinzufügen
              </Button>
            </div>
          </div>

          {!persons.length && <Card><Empty icon={User} title="Noch keine Person">Kunde wählen oder direkt einen Artikel scannen.</Empty></Card>}

          {persons.map((p, idx) => (
            <PersonCard
              key={p.key}
              p={p}
              idx={idx}
              active={idx === active}
              onActivate={() => setActive(idx)}
              onChange={(patch) => updatePerson(idx, patch)}
              onRemove={() => { setPersons((ps) => ps.filter((_, i) => i !== idx)); setActive(0); }}
              onRemoveItem={(id) => removeItem(idx, id)}
              onPick={(cat) => setPicker({ idx, cat })}
              priceOf={priceOf}
              lastScan={lastScan}
            />
          ))}
        </div>

        <div className="summary">
          <Card title="Mietzeitraum" icon={CalendarRange}>
            <div className="grid g2">
              <Field label="Von"><Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
              <Field label="Bis"><Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
            </div>
            <div className="quick-days mt">
              {[1, 2, 3, 4, 5, 6, 7, 14].map((n) => (
                <Button key={n} size="sm" variant={days === n ? 'primary' : 'default'} onClick={() => setDays(n)}>{n}</Button>
              ))}
            </div>
            <div className="muted small mt">{days} {days === 1 ? 'Tag' : 'Tage'} · Rückgabe bis {returnHour}:00 Uhr</div>
          </Card>

          <Card title="Abrechnung" className="mt">
            {missing.length > 0 && (
              <div className="alert mb">
                <CircleDashed size={16} /> Noch offen aus Reservierung: {missing.map((m) => m.category_name).join(', ')}
              </div>
            )}
            <div className="sum-line"><span>{items.length} Artikel</span><span>{fmtMoney(subtotal)}</span></div>
            <div className="sum-line">
              <span className="row gap-s">Rabatt <Input type="number" min="0" max="100" value={discount} onChange={(e) => setDiscount(e.target.value)} style={{ width: 70, height: 28 }} /> %</span>
              <span>−{fmtMoney(discountAmt)}</span>
            </div>
            <div className="sum-line">
              <label className="check"><input type="checkbox" checked={insurance} onChange={(e) => setInsurance(e.target.checked)} /> <ShieldCheck size={15} /> Bruch-/Diebstahlschutz ({settings.insurance_percent || 0}%)</label>
              <span>{fmtMoney(insuranceFee)}</span>
            </div>
            {prepaid > 0 && <div className="sum-line green"><span>Anzahlung</span><span>−{fmtMoney(prepaid)}</span></div>}
            <div className="sum-total"><span>Gesamt</span><b>{fmtMoney(total)}</b></div>

            <div className="grid g2 mt">
              <Field label="Zahlart">
                <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} options={PAY_METHODS} />
              </Field>
              <Field label="Jetzt kassieren">
                <Input type="number" step="0.01" value={pay.amount ?? toPay} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
              </Field>
              <Field label="Kaution" hint={depositSuggestion ? `Vorschlag: ${fmtMoney(depositSuggestion)}` : null}>
                <Input type="number" value={deposit.amount} placeholder="0" onChange={(e) => setDeposit({ ...deposit, amount: e.target.value })} />
              </Field>
              <Field label="Kaution als">
                <Select placeholder="–" value={deposit.type} onChange={(e) => setDeposit({ ...deposit, type: e.target.value })} options={[['bar', 'Bargeld'], ['ausweis', 'Ausweis'], ['kreditkarte', 'Kreditkarte (Vorautor.)']]} />
              </Field>
            </div>
            <Field label="Notiz zum Vertrag" className="mt">
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <Button variant="success" size="lg" icon={CheckCircle2} className="mt" style={{ width: '100%' }} loading={busy} onClick={submit}>
              Abschließen & Vertrag drucken
            </Button>
            {payAmount < toPay && items.length > 0 && <div className="muted small mt">Offen bleiben: {fmtMoney(toPay - payAmount)} (bei Rückgabe kassieren)</div>}
          </Card>
        </div>
      </div>

      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={allIds}
        onClose={() => setPicker(null)}
        onPick={(a) => { addArticle(a, picker.idx); setPicker(null); }}
      />
    </>
  );
}

function PersonCard({ p, idx, active, onActivate, onChange, onRemove, onRemoveItem, onPick, priceOf, lastScan }) {
  const f = (k) => ({ value: p[k] ?? '', onChange: (e) => onChange({ [k]: e.target.value }) });
  const key = useDebounced(`${p.weight_kg}|${p.height_cm}|${p.sole_length_mm}|${p.skier_type}|${p.birth_year}`, 300);

  // Z-Wert automatisch berechnen (ISO 11088)
  useEffect(() => {
    if (p.din_manual) return;
    if (!p.weight_kg || !p.sole_length_mm) return onChange({ din: null, skier_code: null });
    api
      .post('/din', { weight_kg: p.weight_kg, height_cm: p.height_cm, sole_length_mm: p.sole_length_mm, skier_type: p.skier_type, birth_year: p.birth_year })
      .then((r) => onChange({ din: r.din, skier_code: r.code }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, p.din_manual]);

  const needsDin = p.items.some((i) => i.needs_din);

  return (
    <div className={`person-card ${active ? 'active' : ''}`} onClick={onActivate}>
      <div className="person-head">
        <div className="avatar" style={{ width: 28, height: 28, fontSize: 12, background: active ? 'var(--primary)' : 'var(--gray-soft)', color: active ? 'white' : 'var(--text-2)' }}>{idx + 1}</div>
        <Input value={p.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Name" style={{ maxWidth: 240, height: 32, fontWeight: 600 }} />
        {active && <Badge color="blue">Scan-Ziel</Badge>}
        <div className="grow" />
        <span className="muted small">{p.items.length} Artikel</span>
        <button className="icon-btn" title="Person entfernen" onClick={(e) => { e.stopPropagation(); onRemove(); }}>
          <X size={16} />
        </button>
      </div>
      <div className="person-body">
        <Field label="Größe cm"><Input type="number" {...f('height_cm')} /></Field>
        <Field label="Gewicht kg"><Input type="number" {...f('weight_kg')} /></Field>
        <Field label="Jahrgang"><Input type="number" placeholder="1990" {...f('birth_year')} /></Field>
        <Field label="Schuh EU"><Input type="number" step="0.5" {...f('shoe_size')} /></Field>
        <Field label="Sohle mm"><Input type="number" {...f('sole_length_mm')} /></Field>
        <Field label="Fahrertyp"><Select options={SKIER_TYPES.map(([v, l]) => [v, l.split(' (')[0]])} {...f('skier_type')} /></Field>
        <div className="din-box" title="Z-Wert nach ISO 11088 – vom Techniker zu prüfen">
          {p.din_manual ? (
            <Input type="number" step="0.25" value={p.din ?? ''} onChange={(e) => onChange({ din: e.target.value })} style={{ height: 30, textAlign: 'center', fontWeight: 700 }} onClick={(e) => e.stopPropagation()} />
          ) : (
            <b>{p.din ?? '–'}</b>
          )}
          <span>
            Z-Wert {p.skier_code ? `(${p.skier_code})` : ''}{' '}
            <a href="#" onClick={(e) => { e.preventDefault(); onChange({ din_manual: !p.din_manual }); }}>{p.din_manual ? 'auto' : 'ändern'}</a>
          </span>
        </div>
      </div>
      {needsDin && !p.din && <div className="alert" style={{ margin: '0 14px 10px' }}>Für Ski bitte Gewicht und Sohlenlänge erfassen (Bindungseinstellung).</div>}
      {p.items.map((it) => (
        <div key={it.id} className={`item-row ${lastScan === it.id ? 'flash-ok' : ''}`}>
          <CategoryChip name={it.category_name} color={it.category_color} />
          <span className="mono muted">{it.barcode}</span>
          <span className="grow">{articleLabel(it)}</span>
          {!!it.needs_din && p.din != null && <Badge color="blue">Z {p.din}</Badge>}
          <Input
            type="number"
            step="0.5"
            title="Preis überschreiben"
            value={it.price_override ?? ''}
            placeholder={priceOf(it).toFixed(2)}
            onChange={(e) => onChange({ items: p.items.map((x) => (x.id === it.id ? { ...x, price_override: e.target.value === '' ? null : e.target.value } : x)) })}
            style={{ width: 90, height: 30, textAlign: 'right' }}
          />
          <button className="icon-btn" onClick={() => onRemoveItem(it.id)} title="Entfernen"><Trash2 size={16} /></button>
        </div>
      ))}
      {p.wanted.map((w, i) => (
        <div key={'w' + i} className="item-row" style={{ opacity: 0.75 }}>
          <CategoryChip name={w.category_name} color={w.color} />
          <span className="grow muted">reserviert – bitte scannen</span>
          <Button size="sm" onClick={(e) => { e.stopPropagation(); onPick(w.category_id); }}>Auswählen</Button>
        </div>
      ))}
    </div>
  );
}
