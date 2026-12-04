import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Undo2, AlertTriangle, CheckCircle2, ExternalLink, Check, Wrench, Phone, Hotel, PartyPopper } from 'lucide-react';
import { api } from '../lib/api.js';
import ThekeSwitch from '../components/ThekeSwitch.jsx';
import { useApi } from '../lib/hooks.js';
import { fmtMoney, fmtDateTime, customerName, articleLabel, fmtTime } from '../lib/format.js';
import { Button, Card, Input, ScanInput, CategoryChip, Badge, Empty, beep, useToast, PageHeader, Avatar, PayMethodPicker, Spinner } from '../components/ui.jsx';

export default function Returns() {
  const toast = useToast();
  const nav = useNavigate();
  const scanRef = useRef(null);
  const [rental, setRental] = useState(null);
  const [choices, setChoices] = useState(null);
  const [damage, setDamage] = useState({ on: false, note: '', fee: '' });
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('karte');
  const [given, setGiven] = useState('');

  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const id = params.get('vertrag');
    if (id) {
      loadRental(id);
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const refocus = () => setTimeout(() => scanRef.current?.focus(), 30);
  const reset = () => {
    setRental(null);
    setChoices(null);
    setGiven('');
    refocus();
  };

  const loadRental = async (id) => {
    try {
      setRental(await api.get(`/rentals/${id}`));
      setChoices(null);
      setGiven('');
    } catch (e) {
      toast.error(e);
    }
    refocus();
  };

  const returnBarcode = async (code) => {
    const body = { barcode: code };
    if (damage.on) Object.assign(body, { damage_note: damage.note || 'Schaden', damage_fee: Number(damage.fee) || 0, to_service: true });
    const r = await api.post('/rentals/return', body);
    setRental(r.rental);
    setChoices(null);
    setDamage({ on: false, note: '', fee: '' });
    beep(r.rental_status === 'closed' ? 1318 : 1046);
    if (r.late_fee > 0) toast.warn(`Verspätet: +${fmtMoney(r.late_fee)}`);
  };

  const onScan = async (code) => {
    try {
      await returnBarcode(code);
    } catch (e) {
      if (e.status !== 404) {
        toast.error(e);
        refocus();
        return;
      }
      // Kein offener Artikel – nach Vertrag / Kunde suchen
      try {
        const list = await api.get('/rentals', { filter: 'open', q: code, limit: 20 });
        if (list.length === 1) await loadRental(list[0].id);
        else if (list.length > 1) setChoices(list);
        else {
          beep(220, 200);
          toast.error(`Nichts gefunden für „${code}“`);
        }
      } catch (e2) {
        toast.error(e2);
      }
    }
    refocus();
  };

  const act = async (fn, msg) => {
    setBusy(true);
    try {
      const r = await fn();
      setRental(r.rental || r);
      if (msg) toast(msg);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      refocus();
    }
  };

  const returnOne = async (code) => {
    setBusy(true);
    try {
      await returnBarcode(code);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      refocus();
    }
  };

  const items = rental?.items || [];
  const open = items.filter((i) => !i.returned_at);
  const back = items.length - open.length;
  const allBack = rental && open.length === 0;
  const due = rental ? Math.max(0, rental.balance) : 0;
  const refund = rental && rental.balance < -0.009;
  const depositOpen = rental && rental.deposit > 0 && !rental.deposit_returned;
  const finished = rental && allBack && due <= 0.009 && !depositOpen;
  const change = method === 'bar' && given ? Number(given) - due : null;

  return (
    <>
      <div className="theke-head">
        <ThekeSwitch />
        <div className="grow" />
        {rental && <Button size="lg" icon={Undo2} onClick={reset}>Nächster Kunde</Button>}
      </div>

      <ScanInput ref={scanRef} big onScan={onScan} placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : 'Zurückgegebenen Artikel scannen oder Name / Vertrag suchen …'} />
      <div className="row gap mt wrap">
        <button className={`chip ${damage.on ? 'tone-amber active' : ''}`} onClick={() => { setDamage({ ...damage, on: !damage.on }); refocus(); }}>
          <AlertTriangle size={16} /> Nächster Artikel hat Schaden → Werkstatt
        </button>
        {damage.on && (
          <>
            <Input placeholder="Was ist kaputt?" value={damage.note} onChange={(e) => setDamage({ ...damage, note: e.target.value })} style={{ maxWidth: 320 }} />
            <Input type="number" placeholder="Gebühr €" value={damage.fee} onChange={(e) => setDamage({ ...damage, fee: e.target.value })} style={{ maxWidth: 120 }} />
          </>
        )}
      </div>

      {choices && (
        <>
          <div className="group-label mt-l">Mehrere Verträge gefunden – bitte wählen</div>
          <RentalRows rows={choices} onPick={loadRental} />
        </>
      )}

      {!rental && !choices && <DueToday onPick={loadRental} />}

      {rental && (
        <div className="ret-layout">
          <Card pad={false}>
            <div className="ret-customer">
              <Avatar name={customerName(rental.customer)} size={56} />
              <div className="grow">
                <div style={{ fontSize: 22, fontWeight: 750 }}>{customerName(rental.customer)}</div>
                <div className="muted row gap wrap">
                  <span className="mono">{rental.contract_no}</span>
                  {rental.customer?.phone && <span className="row gap-s"><Phone size={14} />{rental.customer.phone}</span>}
                  {rental.customer?.hotel && <span className="row gap-s"><Hotel size={14} />{rental.customer.hotel}</span>}
                </div>
              </div>
              <div className="right">
                <div className="muted small">Mietende</div>
                <b className={rental.overdue ? 'red' : ''}>{fmtDateTime(rental.end_at)}</b>
                {rental.overdue && <div><Badge color="red" dot>überfällig</Badge></div>}
              </div>
              <Button variant="ghost" icon={ExternalLink} onClick={() => nav(`/vertraege/${rental.id}`)} title="Vertrag öffnen" />
            </div>
            <div className="ret-progress">
              <div className="row between">
                <b style={{ fontSize: 17 }}>{back} von {items.length} zurück</b>
                {open.length > 0 && (
                  <Button size="sm" loading={busy} onClick={() => act(() => api.post(`/rentals/${rental.id}/return-all`), 'Alles zurückgenommen')}>
                    Alle {open.length} ohne Scan zurücknehmen
                  </Button>
                )}
              </div>
              <div className="bar"><i style={{ width: `${items.length ? (back / items.length) * 100 : 0}%`, background: 'var(--green)' }} /></div>
            </div>
            {items.map((i) => (
              <div key={i.id} className={`ret-item ${i.returned_at ? 'done' : ''}`}>
                <span className="ret-check"><Check size={20} strokeWidth={3} /></span>
                <div className="grow">
                  <div className="item-title strong" style={{ fontSize: 16 }}>{articleLabel(i)}</div>
                  <div className="row gap wrap small muted">
                    <CategoryChip name={i.category_name} color={i.category_color} />
                    <span className="mono">{i.barcode}</span>
                    {i.damage_note && <Badge color="amber"><Wrench size={12} /> {i.damage_note}</Badge>}
                  </div>
                </div>
                {i.returned_at ? (
                  <span className="green strong">zurück {fmtTime(i.returned_at)}</span>
                ) : (
                  <Button size="lg" loading={busy} onClick={() => returnOne(i.barcode)}>Zurück</Button>
                )}
              </div>
            ))}
          </Card>

          <div className="col gap">
            {finished ? (
              <div className="done-banner">
                <PartyPopper size={40} />
                Alles erledigt!
                <span className="small" style={{ fontWeight: 500 }}>Alle Artikel zurück, nichts offen.</span>
                <Button size="lg" variant="success" onClick={reset} className="mt">Nächster Kunde</Button>
              </div>
            ) : (
              <>
                {due > 0.009 && (
                  <Card>
                    <div className="due-box">
                      <div className="muted">Noch zu bezahlen</div>
                      <div className="amount red">{fmtMoney(due)}</div>
                      {rental.late_fee > 0 && <div className="small amber">inkl. Verspätung {fmtMoney(rental.late_fee)}</div>}
                    </div>
                    <PayMethodPicker value={method} onChange={setMethod} />
                    {method === 'bar' && (
                      <div className="row gap mt">
                        <Input type="number" placeholder="Gegeben €" value={given} onChange={(e) => setGiven(e.target.value)} />
                        <span className="nowrap">Rückgeld <b className={change < 0 ? 'red' : 'green'} style={{ fontSize: 18 }}>{change == null ? '–' : fmtMoney(change)}</b></span>
                      </div>
                    )}
                    <Button size="lg" variant="success" className="mt" style={{ width: '100%' }} loading={busy}
                      onClick={() => act(() => api.post(`/rentals/${rental.id}/pay`, { amount: due, method }), 'Bezahlt')}>
                      {fmtMoney(due)} kassieren
                    </Button>
                  </Card>
                )}
                {refund && (
                  <Card>
                    <div className="due-box">
                      <div className="muted">Guthaben des Kunden</div>
                      <div className="amount green">{fmtMoney(-rental.balance)}</div>
                    </div>
                    <Button size="lg" style={{ width: '100%' }} loading={busy} onClick={() => act(() => api.post(`/rentals/${rental.id}/pay`, { amount: rental.balance, method }), 'Erstattet')}>
                      Erstatten ({method})
                    </Button>
                  </Card>
                )}
                {depositOpen && (
                  <Card>
                    <div className="row between">
                      <div>
                        <div className="muted small">Kaution ({rental.deposit_type})</div>
                        <b style={{ fontSize: 22 }}>{fmtMoney(rental.deposit)}</b>
                      </div>
                      <Button variant="primary" size="lg" disabled={!allBack} loading={busy} onClick={() => act(() => api.post(`/rentals/${rental.id}/deposit-return`), 'Kaution zurückgegeben')}>
                        Zurückgeben
                      </Button>
                    </div>
                    {!allBack && <div className="muted small mt">Erst wenn alle Artikel zurück sind.</div>}
                  </Card>
                )}
                {!allBack && due <= 0.009 && !depositOpen && (
                  <Card><div className="muted center">Bezahlt – noch <b>{open.length}</b> Artikel ausständig.</div></Card>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function DueToday({ onPick }) {
  const { data: overdue } = useApi('/rentals', { filter: 'overdue' }, ['rentals']);
  const { data: today, loading } = useApi('/rentals', { filter: 'due_today' }, ['rentals']);
  const { data: open } = useApi('/rentals', { filter: 'open', limit: 30 }, ['rentals']);
  if (loading && !today) return <Spinner />;
  const seen = new Set();
  const rows = [...(overdue || []), ...(today || [])].filter((r) => !seen.has(r.id) && seen.add(r.id));
  const later = (open || []).filter((r) => !seen.has(r.id)).sort((a, b) => a.end_at.localeCompare(b.end_at));
  if (!rows.length && !later.length) return <Card className="mt-l"><Empty icon={CheckCircle2} title="Nichts verliehen">Einfach scannen, sobald ein Kunde zurückkommt.</Empty></Card>;
  return (
    <>
      <div className="group-label mt-l">Heute erwartet · {rows.length}</div>
      {rows.length ? <RentalRows rows={rows} onPick={onPick} /> : <div className="muted">Heute ist keine Rückgabe mehr fällig.</div>}
      {later.length > 0 && (
        <>
          <div className="group-label mt-l">Später fällig · {later.length}</div>
          <RentalRows rows={later} onPick={onPick} />
        </>
      )}
    </>
  );
}

export function RentalRows({ rows, onPick }) {
  const now = new Date();
  return (
    <div className="rows">
      {rows.map((r) => {
        const over = new Date(r.end_at.replace(' ', 'T')) < now;
        const bal = r.total - r.paid;
        return (
          <div key={r.id} className={`row-card ${over ? 'danger' : ''}`} onClick={() => onPick(r.id)}>
            <Avatar name={customerName(r)} />
            <div className="row-main">
              <div className="row-title">{customerName(r)}</div>
              <div className="row-sub">{r.contract_no} · {r.items_out ?? r.items} Artikel offen{r.hotel ? ' · ' + r.hotel : ''}{r.phone ? ' · ' + r.phone : ''}</div>
            </div>
            <div className="row-meta">
              {over ? <Badge color="red" dot>überfällig seit {fmtDateTime(r.end_at)}</Badge> : r.end_at.slice(0, 10) === new Date().toLocaleDateString('sv-SE') ? <Badge color="amber">heute bis {fmtTime(r.end_at)} Uhr</Badge> : <Badge>bis {fmtDateTime(r.end_at)}</Badge>}
              {bal > 0.009 && <span className="red strong">offen {fmtMoney(bal)}</span>}
            </div>
            <Button variant="primary">Rückgabe</Button>
          </div>
        );
      })}
    </div>
  );
}
