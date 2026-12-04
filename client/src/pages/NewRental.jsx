import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserPlus, Trash2, ShieldCheck, X, CheckCircle2, CalendarClock, RotateCcw, Pencil, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced, useHotkey } from '../lib/hooks.js';
import { calculateDin, ageFrom } from '../lib/din.js';
import { fmtMoney, fmtDin, fmtTime, toInput, addDays, daysBetween, articleLabel, customerName, SKIER_TYPES } from '../lib/format.js';
import { Button, Input, Select, ScanInput, Badge, beep, useToast, PayMethodPicker, Avatar, useConfirm } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import ArticlePicker from '../components/ArticlePicker.jsx';
import ThekeSwitch from '../components/ThekeSwitch.jsx';
import { openPrint } from './RentalDetail.jsx';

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

const DAY_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 10, 14];
const WD = (d) => new Date(String(d).replace(' ', 'T')).toLocaleDateString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit' });

export default function NewRental() {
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
    pay: { method: 'karte', amount: null },
    notes: '',
    reservation: null
  });
  const [s, setS] = useState(blank);
  const set = (patch) => setS((x) => ({ ...x, ...(typeof patch === 'function' ? patch(x) : patch) }));
  const { customer, start, end, persons, active, discount, insurance, deposit, pay, notes, reservation } = s;
  const [prices, setPrices] = useState({});
  const [picker, setPicker] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  const [showDates, setShowDates] = useState(false);
  const days = daysBetween(start, end);

  const focusScan = () => setTimeout(() => scanRef.current?.focus(), 60);

  // Reservierung übernehmen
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

  // Preise für den Zeitraum holen
  const catIds = useMemo(() => [...new Set(persons.flatMap((p) => p.items.map((i) => i.category_id)))], [persons]);
  const qKey = useDebounced(`${start}|${end}|${catIds.join(',')}`, 150);
  useEffect(() => {
    if (!catIds.length) return;
    api.post('/quote', { category_ids: catIds, start_at: start, end_at: end }).then((r) => setPrices(r.prices));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qKey]);

  const updatePerson = (idx, patch) => set((x) => ({ persons: x.persons.map((p, i) => (i === idx ? { ...p, ...patch } : p)) }));
  const allIds = persons.flatMap((p) => p.items.map((i) => i.id));

  const addArticle = (a, idx = active) => {
    if (allIds.includes(a.id)) {
      toast.warn(`${a.barcode} ist bereits erfasst`);
      beep(300);
      return;
    }
    if (a.status !== 'available') {
      const who = a.current ? ` an ${a.current.first_name || ''} ${a.current.last_name} (${a.current.contract_no})` : '';
      beep(220, 200);
      toast.error(`${a.barcode} ist nicht verfügbar: ${a.status === 'rented' ? 'verliehen' + who : a.status}`);
      return;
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
    set((x) => ({ persons: [...x.persons, newPerson({ name: `Person ${x.persons.length + 1}` })], active: x.persons.length }));
    focusScan();
  };
  const removePerson = (idx) => set((x) => ({ persons: x.persons.filter((_, i) => i !== idx), active: 0 }));

  // Summen
  const items = persons.flatMap((p) => p.items);
  const priceOf = (it) => (it.price_override != null && it.price_override !== '' ? Number(it.price_override) : prices[it.category_id] ?? 0);
  const subtotal = items.reduce((t, it) => t + priceOf(it), 0);
  const discountAmt = (subtotal * (Number(discount) || 0)) / 100;
  const insuranceFee = insurance ? ((subtotal - discountAmt) * Number(settings.insurance_percent || 0)) / 100 : 0;
  const total = Math.round((subtotal - discountAmt + insuranceFee) * 100) / 100;
  const prepaid = reservation?.prepaid || 0;
  const toPay = Math.max(0, Math.round((total - prepaid) * 100) / 100);
  const payAmount = pay.method === 'later' ? 0 : pay.amount == null ? toPay : Number(pay.amount) || 0;
  const depositSuggestion = items.reduce((t, it) => t + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  const dinMissing = persons.filter((p) => p.items.some((i) => i.needs_din) && dinOf(p).din == null);
  const dirty = !!customer || items.length > 0;

  const reset = async (ask = true) => {
    if (ask && dirty && !(await confirm({ message: 'Aktuellen Verleih verwerfen und neu beginnen?', ok: 'Verwerfen', danger: true }))) return;
    setS(blank());
    setPrices({});
  };

  const submit = async () => {
    if (busy) return;
    if (!customer) return toast.error('Bitte zuerst einen Kunden wählen');
    if (!items.length) return toast.error('Noch keine Artikel erfasst');
    if (dinMissing.length && !(await confirm({ message: `Z-Wert fehlt für: ${dinMissing.map((p) => p.name).join(', ')}. Trotzdem abschließen?`, ok: 'Trotzdem' }))) return;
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
      openPrint(`/print/contract/${r.id}`);
      toast(`Vertrag ${r.contract_no} erstellt – bereit für den nächsten Kunden`);
      reset(false);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  useHotkey('ctrl+enter', submit, [s, prices, busy]);

  const setDays = (n) => set({ end: toInput(addDays(start, n - 1, returnHour)) });
  const p = persons[active];

  return (
    <div className="theke">
      <div className="theke-head">
        <ThekeSwitch />
        {reservation && <Badge color="violet">aus Reservierung {reservation.reservation_no}</Badge>}
        <div className="grow" />
        {dirty && <Button icon={RotateCcw} onClick={() => reset()}>Neu beginnen</Button>}
      </div>

      <div className="theke-grid">
        {/* ============ 1. KUNDE & PERSONEN ============ */}
        <section className="theke-col">
          <div className="theke-col-head"><span className="num">1</span> Kunde</div>
          <div className="theke-col-body">
            <CustomerPicker value={customer} onChange={pickCustomer} autoFocus />
            {!customer && <TodayPickups onPick={(id) => loadReservation(id).catch(toast.error)} />}

            {customer && (
              <>
                <div className="theke-sub">Personen</div>
                <div className="col gap-s">
                  {persons.map((x, idx) => {
                    const d = dinOf(x);
                    return (
                      <button key={x.key} className={`pers ${idx === active ? 'active' : ''}`} onClick={() => { set({ active: idx }); focusScan(); }}>
                        <Avatar name={x.name || `P ${idx + 1}`} size={34} />
                        <span className="grow" style={{ minWidth: 0 }}>
                          <b>{x.name || `Person ${idx + 1}`}</b>
                          <small>{x.items.length} Artikel{d.din != null ? ` · Z ${fmtDin(d.din)}` : ''}{x.wanted.length ? ` · ${x.wanted.length} reserviert` : ''}</small>
                        </span>
                      </button>
                    );
                  })}
                  <button className="pers add" onClick={addPerson}><UserPlus size={18} /> Person hinzufügen</button>
                </div>

                {p && (
                  <>
                    <div className="theke-sub row between">
                      <span>Daten {p.name ? `· ${p.name}` : ''}</span>
                      {persons.length > 1 && <button className="link-btn small red" onClick={() => removePerson(active)}><X size={13} /> entfernen</button>}
                    </div>
                    <PersonData p={p} idx={active} onChange={(patch) => updatePerson(active, patch)} />
                  </>
                )}
              </>
            )}
          </div>
        </section>

        {/* ============ 2. ZEITRAUM & AUSRÜSTUNG ============ */}
        <section className="theke-col">
          <div className="theke-col-head"><span className="num">2</span> Zeitraum & Ausrüstung</div>
          <div className="theke-col-body">
            <div className="days-row">
              {DAY_BUTTONS.map((n) => (
                <button key={n} className={`day-s ${days === n ? 'active' : ''}`} onClick={() => setDays(n)}>
                  <b>{n}</b><span>{n === 1 ? 'Tag' : 'Tage'}</span>
                </button>
              ))}
            </div>
            <div className="period-s">
              <CalendarClock size={17} />
              <span><b>{WD(start)}</b> {fmtTime(start)} → <b>{WD(end)}</b> {fmtTime(end)} Uhr</span>
              <button className="link-btn small" onClick={() => setShowDates(!showDates)}><Pencil size={13} /> {showDates ? 'fertig' : 'genau einstellen'}</button>
            </div>
            {showDates && (
              <div className="row gap mt-s">
                <Input type="datetime-local" value={start} onChange={(e) => set({ start: e.target.value })} />
                <Input type="datetime-local" value={end} onChange={(e) => set({ end: e.target.value })} />
              </div>
            )}

            <div className="mt">
              <ScanInput ref={scanRef} onScan={onScan} big autoFocus={false} placeholder={p ? `Artikel für ${p.name || 'Person ' + (active + 1)} scannen …` : 'Artikel scannen …'} />
            </div>

            <div className="cat-quick">
              {(categories || []).filter((c) => c.active).map((c) => (
                <button key={c.id} className="cat-q" onClick={() => setPicker({ idx: active, cat: c.id })} title="Artikel ohne Scanner auswählen">
                  <i style={{ background: c.color }} />{c.name}<span className={c.available ? '' : 'red'}>{c.available}</span>
                </button>
              ))}
            </div>

            <div className="lines">
              {!items.length && !persons.some((x) => x.wanted.length) && (
                <div className="lines-empty">Barcode scannen – oder oben eine Kategorie antippen, um einen Artikel auszuwählen.</div>
              )}
              {persons.map((x, idx) =>
                x.items.length || x.wanted.length ? (
                  <div key={x.key} className={`lines-group ${idx === active && persons.length > 1 ? 'active' : ''}`}>
                    {persons.length > 1 && (
                      <button className="lines-person" onClick={() => set({ active: idx })}>
                        {x.name || `Person ${idx + 1}`} {dinOf(x).din != null && <span className="muted">· Z-Wert {fmtDin(dinOf(x).din)}</span>}
                      </button>
                    )}
                    {x.items.map((it) => {
                      const d = dinOf(x);
                      return (
                        <div key={it.id} className={`line ${lastScan === it.id ? 'flash-ok' : ''}`}>
                          <span className="line-color" style={{ background: it.category_color }} />
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="line-title">{it.category_name}</div>
                            <div className="line-sub">{articleLabel(it)} · <span className="mono">{it.barcode}</span></div>
                          </div>
                          {!!it.needs_din && <Badge color={d.din != null ? 'blue' : 'amber'}>{d.din != null ? `Z ${fmtDin(d.din)}` : 'Z-Wert fehlt'}</Badge>}
                          <PriceEdit
                            value={priceOf(it)}
                            overridden={it.price_override != null && it.price_override !== ''}
                            onChange={(v) => updatePerson(idx, { items: x.items.map((y) => (y.id === it.id ? { ...y, price_override: v } : y)) })}
                          />
                          <button className="icon-btn" onClick={() => removeItem(idx, it.id)} title="Entfernen"><Trash2 size={17} /></button>
                        </div>
                      );
                    })}
                    {x.wanted.map((w, i) => (
                      <div key={'w' + i} className="line wanted" onClick={() => setPicker({ idx, cat: w.category_id })}>
                        <span className="line-color" style={{ background: w.color }} />
                        <div className="grow"><div className="line-title">{w.category_name}</div><div className="line-sub">reserviert – scannen oder antippen</div></div>
                      </div>
                    ))}
                  </div>
                ) : null
              )}
            </div>
          </div>
        </section>

        {/* ============ 3. ABRECHNUNG ============ */}
        <section className="theke-col">
          <div className="theke-col-head"><span className="num">3</span> Bezahlen</div>
          <div className="theke-col-body">
            <div className="sum-rows">
              <div><span>{items.length} Artikel · {days} {days === 1 ? 'Tag' : 'Tage'}</span><b>{fmtMoney(subtotal)}</b></div>
              <div>
                <span>Rabatt</span>
                <span className="row gap-s">{discountAmt > 0 && <b className="green">−{fmtMoney(discountAmt)}</b>}<Input type="number" min="0" max="100" value={discount} onChange={(e) => set({ discount: e.target.value })} className="mini-input" /> %</span>
              </div>
              <label className="check">
                <input type="checkbox" checked={insurance} onChange={(e) => set({ insurance: e.target.checked })} />
                <ShieldCheck size={16} /> <span className="grow">Bruchschutz {settings.insurance_percent || 0} %</span>
                <b>{insurance ? fmtMoney(insuranceFee) : ''}</b>
              </label>
              {prepaid > 0 && <div className="green"><span>Anzahlung</span><b>−{fmtMoney(prepaid)}</b></div>}
            </div>

            <div className="total-box">
              <span>Zu bezahlen</span>
              <b>{fmtMoney(toPay)}</b>
            </div>

            <PayMethodPicker value={pay.method} onChange={(m) => set({ pay: { method: m, amount: null } })} withLater />
            {pay.method !== 'later' && (
              <div className="sum-rows mt-s">
                <div><span>Betrag jetzt</span><Input type="number" step="0.01" value={pay.amount ?? toPay} onChange={(e) => set({ pay: { ...pay, amount: e.target.value } })} className="mini-input" style={{ width: 110, textAlign: 'right', fontWeight: 700 }} /></div>
              </div>
            )}

            <div className="sum-rows mt">
              <div>
                <span>Kaution {depositSuggestion > 0 && !deposit.amount && <button className="link-btn small" onClick={() => set({ deposit: { amount: depositSuggestion, type: deposit.type || 'ausweis' } })}>{fmtMoney(depositSuggestion)}?</button>}</span>
                <span className="row gap-s">
                  <Input type="number" value={deposit.amount} placeholder="0" onChange={(e) => set({ deposit: { ...deposit, amount: e.target.value } })} className="mini-input" />
                  <Select placeholder="als" value={deposit.type} onChange={(e) => set({ deposit: { ...deposit, type: e.target.value } })} options={[['bar', 'Bar'], ['ausweis', 'Ausweis'], ['kreditkarte', 'Kreditk.']]} style={{ width: 96, height: 34 }} />
                </span>
              </div>
              <div><Input value={notes} placeholder="Notiz zum Vertrag …" onChange={(e) => set({ notes: e.target.value })} /></div>
            </div>

            {dinMissing.length > 0 && <div className="alert mt small"><AlertTriangle size={15} /> Z-Wert fehlt: {dinMissing.map((x) => x.name).join(', ')}</div>}

            <div className="grow" />
            <Button size="lg" variant="success" icon={CheckCircle2} loading={busy} disabled={!customer || !items.length} onClick={submit} className="theke-submit">
              {payAmount > 0 ? `${fmtMoney(payAmount)} kassieren & drucken` : 'Abschließen & drucken'}
            </Button>
            <div className="muted small center mt-s">Strg + Enter</div>
          </div>
        </section>
      </div>

      <ArticlePicker
        open={!!picker}
        categoryId={picker?.cat}
        exclude={allIds}
        onClose={() => { setPicker(null); focusScan(); }}
        onPick={(a) => { addArticle(a, picker.idx); setPicker(null); focusScan(); }}
      />
    </div>
  );
}

/** Körperdaten kompakt + Z-Wert */
function PersonData({ p, idx, onChange }) {
  const d = dinOf(p);
  const f = (k) => ({ value: p[k] ?? '', onChange: (e) => onChange({ [k]: e.target.value }) });
  return (
    <div className="pdata">
      <label className="span2"><span>Name</span><Input {...f('name')} placeholder={`Person ${idx + 1}`} /></label>
      <label><span>Größe cm</span><Input type="number" {...f('height_cm')} /></label>
      <label><span>Gewicht kg</span><Input type="number" {...f('weight_kg')} /></label>
      <label><span>Jahrgang</span><Input type="number" placeholder="1990" {...f('birth_year')} /></label>
      <label><span>Schuhgröße</span><Input type="number" step="0.5" {...f('shoe_size')} /></label>
      <label><span>Sohle mm</span><Input type="number" {...f('sole_length_mm')} /></label>
      <label><span>Fahrkönnen</span><Select options={SKIER_TYPES.map(([v, l]) => [v, l.replace(/ \(.*\)/, '')])} {...f('skier_type')} /></label>
      <div className="span2 din-box">
        <span>Z-Wert{d.code ? ` (Code ${d.code})` : ''}</span>
        {p.din_manual ? (
          <Input type="number" step="0.25" value={p.din ?? ''} onChange={(e) => onChange({ din: e.target.value })} className="mini-input" />
        ) : (
          <b className={d.din == null ? 'muted' : ''}>{fmtDin(d.din)}</b>
        )}
        <button className="link-btn small" onClick={() => onChange({ din_manual: !p.din_manual, din: d.din })}>{p.din_manual ? 'automatisch' : 'von Hand'}</button>
      </div>
    </div>
  );
}

/** Abholungen heute (Reservierungen) zum schnellen Übernehmen */
function TodayPickups({ onPick }) {
  const { data } = useApi('/dashboard', null, ['reservations', 'rentals']);
  const today = new Date().toLocaleDateString('sv-SE');
  const list = (data?.pickups || []).filter((r) => r.start_at.slice(0, 10) <= today);
  return (
    <>
      {data && (
        <div className="today-mini">
          <div><b>{data.kpi.items_out}</b><span>Artikel draußen</span></div>
          <div className={data.kpi.due_today ? 'amber' : ''}><b>{data.kpi.due_today}</b><span>Rückgaben heute</span></div>
          <div className={data.kpi.overdue ? 'red' : ''}><b>{data.kpi.overdue}</b><span>überfällig</span></div>
        </div>
      )}
      <div className="theke-sub">Abholungen heute {list.length ? `· ${list.length}` : ''}</div>
      {!list.length && <div className="muted small">Keine Reservierungen für heute.</div>}
      <div className="col gap-s">
        {list.map((r) => (
          <button key={r.id} className="pers" onClick={() => onPick(r.id)}>
            <span className="time-box" style={{ minWidth: 52, height: 36, fontSize: 14 }}>{fmtTime(r.start_at)}</span>
            <span className="grow" style={{ minWidth: 0 }}>
              <b>{customerName(r)}</b>
              <small>{r.qty} Artikel{r.hotel ? ' · ' + r.hotel : ''}</small>
            </span>
          </button>
        ))}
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
