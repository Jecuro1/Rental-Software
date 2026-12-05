import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Undo2, AlertTriangle, Check, Wrench, FileText, ListChecks, Receipt, User, CheckCircle2, X, CheckCheck, Inbox } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDateTime, fmtTime, customerName, articleLabel } from '../lib/format.js';
import { Button, Card, Input, ScanInput, CategoryChip, Badge, beep, useToast, PayMethodPicker, Segmented, SearchBox, StatusBadge, Kbd, moneyTone, EmptyState } from '../components/ui.jsx';

const today = () => new Date().toLocaleDateString('sv-SE');
const isOver = (r) => new Date(r.end_at.replace(' ', 'T')) < new Date();

/** Zeilenumbruch nur nach „·“ und nie zwischen Zahl und Einheit (z.B. „178 cm“) */
const nbLabel = (s) => s.replace(/ · /g, '\u00a0· ').replace(/(\d) (cm|MP|mm)\b/g, '$1\u00a0$2').replace(/(\p{L})-(\p{L})/gu, '$1\u2011$2');

export default function Returns() {
  const toast = useToast();
  const nav = useNavigate();
  const scanRef = useRef(null);
  const [rental, setRental] = useState(null);
  const [damage, setDamage] = useState({ on: false, note: '', fee: '' });
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('karte');
  const [given, setGiven] = useState('');
  const [filter, setFilter] = useState('due');
  const [q, setQ] = useState('');
  const [flash, setFlash] = useState(null);

  const { data: openList } = useApi('/rentals', { filter: 'open', limit: 1000 }, ['rentals']);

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
    setGiven('');
    refocus();
  };

  const loadRental = async (id) => {
    try {
      setRental(await api.get(`/rentals/${id}`));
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
    const it = r.rental.items.find((i) => i.barcode === code);
    if (it) setFlash(it.id);
    setDamage({ on: false, note: '', fee: '' });
    beep(r.rental_status === 'closed' ? 1318 : 1046);
    if (r.late_fee > 0) toast.warn(`Verspätet: +${fmtMoney(r.late_fee)}`);
  };

  const onScan = async (code) => {
    try {
      await returnBarcode(code);
    } catch (e) {
      if (e.status !== 404) {
        beep(220, 200);
        toast.error(e);
        refocus();
        return;
      }
      // kein offener Artikel → nach Vertrag / Kunde suchen
      try {
        const list = await api.get('/rentals', { filter: 'open', q: code, limit: 20 });
        if (list.length === 1) await loadRental(list[0].id);
        else if (list.length > 1) {
          setFilter('all');
          setQ(code);
          toast(`${list.length} Verträge gefunden – bitte links wählen`);
        } else {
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

  /* ---------- Liste links ---------- */
  const lists = useMemo(() => {
    const all = (openList || []).slice().sort((a, b) => a.end_at.localeCompare(b.end_at));
    const t = today();
    return {
      due: all.filter((r) => r.end_at.slice(0, 10) === t || isOver(r)),
      overdue: all.filter(isOver),
      all,
    };
  }, [openList]);
  // ist heute nichts mehr fällig → gleich alle offenen zeigen
  const autoAll = useRef(false);
  useEffect(() => {
    if (openList && !autoAll.current) {
      autoAll.current = true;
      if (!lists.due.length && lists.all.length) setFilter('all');
    }
  }, [openList, lists]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const src = lists[filter] || [];
    if (!s) return src;
    return src.filter((r) => [r.contract_no, r.first_name, r.last_name, r.hotel, r.phone].some((v) => String(v || '').toLowerCase().includes(s)));
  }, [lists, filter, q]);

  /* ---------- Vertrag rechts ---------- */
  const items = rental?.items || [];
  const open = items.filter((i) => !i.returned_at);
  const back = items.length - open.length;
  const allBack = !!rental && open.length === 0;
  const due = rental ? Math.max(0, rental.balance) : 0;
  const refund = !!rental && rental.balance < -0.009 && rental.status !== 'cancelled';
  const depositOpen = !!rental && rental.deposit > 0 && !rental.deposit_returned;
  const finished = rental && allBack && due <= 0.009 && !refund && !depositOpen;
  const change = method === 'bar' && given ? Number(given) - due : null;
  const personName = (id) => rental?.persons?.find((p) => p.id === id)?.name || '–';

  const pay = () => act(() => api.post(`/rentals/${rental.id}/pay`, { amount: due, method }), `${fmtMoney(due)} kassiert`);
  const payBack = () => act(() => api.post(`/rentals/${rental.id}/pay`, { amount: rental.balance, method }), 'Guthaben erstattet');
  const returnAll = () => act(() => api.post(`/rentals/${rental.id}/return-all`), 'Alle Artikel zurückgenommen');
  const depositBack = () => act(() => api.post(`/rentals/${rental.id}/deposit-return`), 'Kaution zurückgegeben');
  const toggleDamage = () => {
    setDamage((d) => ({ ...d, on: !d.on }));
    refocus();
  };

  useFKeys({
    F9: { label: refund ? 'Erstatten' : 'Kassieren', fn: refund ? payBack : pay, disabled: !rental || (due <= 0.009 && !refund) || busy, go: true },
    F10: { label: 'Alle zurück', fn: returnAll, disabled: !rental || !open.length || busy },
    F11: { label: 'Kaution zurück', fn: depositBack, disabled: !depositOpen || !allBack || busy },
    F12: rental ? { label: 'Nächster Kunde', fn: reset } : { label: damage.on ? 'Schaden AUS' : 'Schaden', fn: toggleDamage },
  });

  useEffect(() => {
    const h = (e) => {
      if (e.key === 'Escape' && rental && !document.querySelector('.modal-backdrop, .palette')) reset();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  return (
    <div className="page fill">
      <div className="toolbar ret-head">
        <span className="title"><Undo2 size={18} /> Rückgabe</span>
        <div className="vsep" />
        <ScanInput ref={scanRef} big onScan={onScan} placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : 'Artikel-Barcode scannen  ·  oder Vertrags-Nr. / Name / Telefon'} />
        <Button className={damage.on ? 'dmg-on' : ''} icon={AlertTriangle} onClick={toggleDamage}>
          {damage.on ? 'Schaden erfassen: AN' : 'Schaden erfassen'}
        </Button>
        {damage.on && (
          <>
            <Input placeholder="Was ist kaputt?" value={damage.note} onChange={(e) => setDamage({ ...damage, note: e.target.value })} style={{ width: 220 }} />
            <Input type="number" placeholder="Gebühr €" value={damage.fee} onChange={(e) => setDamage({ ...damage, fee: e.target.value })} style={{ width: 100 }} />
          </>
        )}
      </div>

      <div className="split ret-split">
        {/* ---------- Offene Verträge ---------- */}
        <Card title={<><span className="t-long">Offene Verträge</span><span className="t-short">Offen</span></>} icon={ListChecks} className="fill ret-list" pad={false}
          actions={<Segmented value={filter} onChange={setFilter} items={[['due', 'Heute', lists.due.length], ['overdue', 'Überfällig', lists.overdue.length, 'red'], ['all', 'Alle', lists.all.length]]} />}>
          <div className="list-filter"><SearchBox value={q} onChange={setQ} placeholder="Vertrag, Name, Hotel, Telefon …" /></div>
          <table className="table">
            <thead>
              <tr><th>Vertrag</th><th>Kunde</th><th>Hotel</th><th>Rückgabe bis</th><th className="num">Art.</th><th className="num">Offen</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const over = isOver(r);
                const bal = r.total - r.paid;
                return (
                  <tr key={r.id} className={`clickable ${rental?.id === r.id ? 'sel' : ''} ${over ? 'row-danger' : ''}`} onClick={() => loadRental(r.id)}>
                    <td className="mono">{r.contract_no}</td>
                    <td className="strong" title={customerName(r)}>{customerName(r)}</td>
                    <td className="muted ellipsis" style={{ maxWidth: 120 }}>{r.hotel || ''}</td>
                    <td className="nowrap">{r.end_at.slice(0, 10) === today() ? <>heute {fmtTime(r.end_at)}</> : <><span className="t-long">{fmtDateTime(r.end_at)}</span><span className="t-short">{fmtDateTime(r.end_at).replace(/^(\d\d\.\d\d\.)\d\d,/, '$1')}</span></>}</td>
                    <td className="num">{r.items_out}/{r.items}</td>
                    <td className={`num ${bal > 0.009 ? 'red strong' : 'muted'}`}>{bal > 0.009 ? fmtMoney(bal) : '–'}</td>
                  </tr>
                );
              })}
              {!rows.length && (
                <tr className="empty-row"><td colSpan={6}><EmptyState compact icon={Inbox} title={q ? 'Keine Treffer' : filter === 'due' ? 'Heute keine Rückgaben mehr fällig' : filter === 'overdue' ? 'Nichts überfällig' : 'Nichts verliehen'} /></td></tr>
              )}
            </tbody>
          </table>
        </Card>

        {/* ---------- Vertrag ---------- */}
        {!rental ? (
          <Card title="Vertrag" icon={FileText} className="fill">
            <div className="ret-empty">
              <span className="ret-ico"><Undo2 size={34} strokeWidth={1.7} /></span>
              <b>Artikel scannen – der Vertrag öffnet sich automatisch.</b>
              <span>Oder links einen offenen Vertrag wählen. Mit <span className="kbd">F12</span> wird der nächste Artikel als beschädigt erfasst.</span>
            </div>
          </Card>
        ) : (
          <div className="ret-detail">
            <Card title={<>Vertrag <span className="mono">{rental.contract_no}</span></>} icon={User} className="rd-head"
              actions={<>
                <StatusBadge status={rental.status} />
                {rental.overdue && <Badge color="red" dot>überfällig</Badge>}
                <Button size="sm" icon={FileText} title="Vertrag öffnen" onClick={() => nav(`/vertraege/${rental.id}`)}><span className="t-long">Vertrag öffnen</span><span className="t-short">Öffnen</span></Button>
                <Button size="sm" variant="ghost" icon={X} onClick={reset} title="Schließen (Esc)" />
              </>}>
              <div className="frm">
                <label>Kunde</label><div className="val ellipsis" style={{ fontSize: 15 }} title={customerName(rental.customer)}>{customerName(rental.customer)} {rental.customer?.customer_no && <span className="muted mono small">{rental.customer.customer_no}</span>}</div>
                <label>Ausgabe</label><div className="val">{fmtDateTime(rental.start_at)}</div>
                <label>Telefon</label><div className="val">{rental.customer?.phone || '–'}</div>
                <label>Rückgabe bis</label><div className={`val ${rental.overdue ? 'red' : ''}`}>{fmtDateTime(rental.end_at)} <span className="muted small">({rental.days} Tg.)</span></div>
                <label>Hotel</label><div className="val ellipsis" title={rental.customer?.hotel || ''}>{rental.customer?.hotel || '–'}</div>
                <label>Personen</label><div className="val">{rental.persons?.length || 0}</div>
                {rental.notes && <><label>Notiz</label><div className="val span3 amber">{rental.notes}</div></>}
              </div>
            </Card>

            <Card title={`Artikel · ${back} von ${items.length} zurück`} icon={ListChecks} className="fill rd-items" pad={false}
              actions={open.length > 0 && <Button size="sm" icon={CheckCheck} loading={busy} onClick={returnAll} title={`Alle ${open.length} offenen Artikel zurücknehmen (F10)`}>Alle zurück</Button>}>
              <div className="progress"><i style={{ width: `${items.length ? (back / items.length) * 100 : 0}%` }} /></div>
              <table className="table">
                <thead>
                  <tr><th style={{ width: 28 }} /><th>Person</th><th>Barcode</th><th>Kategorie</th><th>Artikel</th><th className="right" style={{ width: 90 }}>Zurück</th></tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id} className={`${i.returned_at ? 'row-done' : ''} ${flash === i.id ? 'flash-ok' : ''}`}>
                      <td><span className={`ret-check ${i.returned_at ? 'on' : ''}`}><Check size={13} strokeWidth={3} /></span></td>
                      <td><span className="t-long">{personName(i.person_id)}</span><span className="t-short">{personName(i.person_id).split(' ')[0]}</span></td>
                      <td className="col-barcode">{i.barcode}</td>
                      <td><CategoryChip name={i.category_name} color={i.category_color} /></td>
                      <td className="col-article art-cell" style={{ maxWidth: 0, width: '100%' }} title={articleLabel(i)}>
                        <div className="clamp-2">{nbLabel(articleLabel(i))} {i.damage_note && <Badge color="amber"><Wrench size={11} /> {i.damage_note}</Badge>}</div>
                      </td>
                      <td className="nowrap right">
                        {i.returned_at ? <span className="green strong">✓ {fmtTime(i.returned_at)}</span> : <Button size="sm" variant="tonal" loading={busy} onClick={() => returnOne(i.barcode)}>Zurück</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card title="Abrechnung" icon={Receipt} className="rd-sum">
              {finished && (
                <div className="done-banner mb">
                  <CheckCircle2 size={22} /> Erledigt – alles zurück & bezahlt
                </div>
              )}
              <table className="sum-tab">
                <tbody>
                  <tr><td>Miete</td><td>{fmtMoney(rental.subtotal)}</td></tr>
                  {rental.discount_amount > 0 && <tr><td>Rabatt {rental.discount_percent} %</td><td>− {fmtMoney(rental.discount_amount)}</td></tr>}
                  {rental.insurance_fee > 0 && <tr><td>Bruchschutz</td><td>{fmtMoney(rental.insurance_fee)}</td></tr>}
                  {rental.late_fee > 0 && <tr className="amber"><td>Verspätung</td><td>{fmtMoney(rental.late_fee)}</td></tr>}
                  {rental.damage_fee > 0 && <tr className="amber"><td>Schäden</td><td>{fmtMoney(rental.damage_fee)}</td></tr>}
                  <tr className="total"><td>Gesamt</td><td>{fmtMoney(rental.total)}</td></tr>
                  <tr><td>Bezahlt</td><td className="green">{fmtMoney(rental.paid)}</td></tr>
                </tbody>
              </table>
              <div className={`lcd mt ${refund ? 'lcd-neg' : moneyTone(due, 'lcd-ok')}`}>
                <small>{refund ? 'Guthaben Kunde' : 'Saldo offen'}</small>
                <b>{fmtMoney(refund ? -rental.balance : due)}</b>
              </div>
              {(due > 0.009 || refund) && (
                <>
                  <div className="mt"><PayMethodPicker value={method} onChange={setMethod} /></div>
                  {method === 'bar' && due > 0.009 && (
                    <div className="frm one mt">
                      <label>Gegeben</label><Input type="number" value={given} onChange={(e) => setGiven(e.target.value)} placeholder="€" />
                      <label>Rückgeld</label><div className={`val ${change < 0 ? 'red' : 'green'}`} style={{ fontSize: 16 }}>{change == null ? '–' : fmtMoney(change)}</div>
                    </div>
                  )}
                  {due > 0.009 ? (
                    <Button variant="success" size="lg" className="mt w100" loading={busy} onClick={pay}>{fmtMoney(due)} kassieren <Kbd>F9</Kbd></Button>
                  ) : (
                    <Button size="lg" className="mt w100" loading={busy} onClick={payBack}>{fmtMoney(-rental.balance)} erstatten <Kbd>F9</Kbd></Button>
                  )}
                </>
              )}
              {rental.deposit > 0 && (
                <div className="dep-box mt">
                  <div>
                    <div className="muted small">Kaution ({rental.deposit_type || '–'})</div>
                    <b>{fmtMoney(rental.deposit)}</b> {rental.deposit_returned ? <Badge color="green">zurückgegeben</Badge> : null}
                  </div>
                  {depositOpen && (
                    <Button variant="tonal" disabled={!allBack} loading={busy} onClick={depositBack} title={allBack ? '' : 'Erst wenn alle Artikel zurück sind'}>
                      Kaution zurück
                    </Button>
                  )}
                </div>
              )}
              <div className="grow" />
              <Button size="lg" className="mt w100" icon={Undo2} onClick={reset} title="Nächster Kunde (F12)">Nächster Kunde</Button>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
