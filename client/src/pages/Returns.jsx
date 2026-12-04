import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Undo2, AlertTriangle, CheckCircle2, ExternalLink, Coins, PackageCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtMoney, fmtDateTime, customerName, articleLabel, fmtTime } from '../lib/format.js';
import { Button, Card, Input, ScanInput, CategoryChip, Badge, Empty, beep, useToast, StatusBadge } from '../components/ui.jsx';
import PaymentBox from '../components/PaymentBox.jsx';

export default function Returns() {
  const toast = useToast();
  const nav = useNavigate();
  const scanRef = useRef(null);
  const [rental, setRental] = useState(null);
  const [log, setLog] = useState([]);
  const [damage, setDamage] = useState({ on: false, note: '', fee: '' });
  const [busy, setBusy] = useState(false);

  const refocus = () => setTimeout(() => scanRef.current?.focus(), 30);

  const onScan = async (code) => {
    try {
      const body = { barcode: code };
      if (damage.on) Object.assign(body, { damage_note: damage.note || 'Schaden', damage_fee: Number(damage.fee) || 0 });
      const r = await api.post('/rentals/return', body);
      setRental(r.rental);
      setLog((l) => [{ ...r.item, at: new Date(), late: r.late_fee, damage: body.damage_note, contract: r.rental.contract_no, name: customerName(r.rental.customer) }, ...l].slice(0, 30));
      setDamage({ on: false, note: '', fee: '' });
      beep(r.rental_status === 'closed' ? 1318 : 1046);
      if (r.late_fee > 0) toast.warn(`Verspätet: +${fmtMoney(r.late_fee)}`);
      if (r.rental_status === 'closed') toast('Vertrag vollständig zurückgegeben');
    } catch (e) {
      toast.error(e);
    }
    refocus();
  };

  const act = async (fn) => {
    setBusy(true);
    try {
      setRental(await fn());
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      refocus();
    }
  };

  const open = rental?.items.filter((i) => !i.returned_at) || [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Rückgabe</h1>
          <p>Einfach scannen – der passende Vertrag wird automatisch gefunden. Mehrere Kunden gleichzeitig möglich.</p>
        </div>
      </div>
      <ScanInput ref={scanRef} big onScan={onScan} placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : 'Zurückgegebenen Artikel scannen …'} />
      <div className="row gap mt">
        <label className="check">
          <input type="checkbox" checked={damage.on} onChange={(e) => { setDamage({ ...damage, on: e.target.checked }); refocus(); }} />
          <AlertTriangle size={15} className="amber" /> Nächster Artikel hat Schaden / muss in die Werkstatt
        </label>
        {damage.on && (
          <>
            <Input placeholder="Schadensbeschreibung" value={damage.note} onChange={(e) => setDamage({ ...damage, note: e.target.value })} style={{ maxWidth: 320 }} />
            <Input type="number" placeholder="Gebühr €" value={damage.fee} onChange={(e) => setDamage({ ...damage, fee: e.target.value })} style={{ maxWidth: 120 }} />
          </>
        )}
      </div>

      <div className="grid mt-l" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr)' }}>
        <div>
          {!rental ? (
            <Card><Empty icon={Undo2} title="Bereit zum Scannen">Der Vertrag des ersten gescannten Artikels erscheint hier.</Empty></Card>
          ) : (
            <Card
              title={<>{customerName(rental.customer)} <span className="muted">· {rental.contract_no}</span></>}
              actions={<><StatusBadge status={rental.status} /><Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => nav(`/vertraege/${rental.id}`)}>Öffnen</Button></>}
              pad={false}
            >
              <div className="card-body">
                <div className="row gap-l wrap">
                  <div><div className="muted small">Mietende</div><b className={rental.overdue ? 'red' : ''}>{fmtDateTime(rental.end_at)}</b></div>
                  <div><div className="muted small">Noch offen</div><b>{open.length} von {rental.items.length}</b></div>
                  <div><div className="muted small">Gesamt</div><b>{fmtMoney(rental.total)}</b></div>
                  <div><div className="muted small">Saldo</div><b className={rental.balance > 0 ? 'red' : 'green'}>{fmtMoney(rental.balance)}</b></div>
                  {rental.deposit > 0 && <div><div className="muted small">Kaution ({rental.deposit_type})</div><b>{fmtMoney(rental.deposit)}</b> {rental.deposit_returned ? <Badge color="green">zurück</Badge> : null}</div>}
                </div>
              </div>
              {rental.items.map((i) => (
                <div key={i.id} className="item-row" style={i.returned_at ? { opacity: 0.55 } : null}>
                  {i.returned_at ? <CheckCircle2 size={17} className="green" /> : <PackageCheck size={17} className="muted" />}
                  <CategoryChip name={i.category_name} color={i.category_color} />
                  <span className="mono muted">{i.barcode}</span>
                  <span className="grow">{articleLabel(i)}</span>
                  {i.damage_note && <Badge color="amber">{i.damage_note}</Badge>}
                  <span className="muted small">{i.returned_at ? fmtTime(i.returned_at) : 'offen'}</span>
                </div>
              ))}
              {open.length > 0 && (
                <div className="card-body row end">
                  <Button loading={busy} onClick={() => act(() => api.post(`/rentals/${rental.id}/return-all`))}>Restliche {open.length} ohne Scan zurücknehmen</Button>
                </div>
              )}
            </Card>
          )}
        </div>
        <div className="col gap">
          {rental && rental.balance > 0.009 && (
            <Card title={`Offener Betrag ${fmtMoney(rental.balance)}`} icon={Coins}>
              {rental.late_fee > 0 && <div className="alert mb">inkl. Verspätung {fmtMoney(rental.late_fee)}</div>}
              <PaymentBox due={rental.balance} busy={busy} onPay={(p) => act(() => api.post(`/rentals/${rental.id}/pay`, p))} />
            </Card>
          )}
          {rental && rental.deposit > 0 && !rental.deposit_returned && rental.status === 'closed' && (
            <Card>
              <div className="row between">
                <span>Kaution <b>{fmtMoney(rental.deposit)}</b> ({rental.deposit_type}) zurückgeben</span>
                <Button variant="primary" loading={busy} onClick={() => act(() => api.post(`/rentals/${rental.id}/deposit-return`))}>Zurückgegeben</Button>
              </div>
            </Card>
          )}
          {rental && rental.status === 'closed' && rental.balance <= 0.009 && (rental.deposit_returned || !rental.deposit) && (
            <div className="alert green"><CheckCircle2 size={18} /> Vorgang abgeschlossen – alles erledigt.</div>
          )}
          <Card title="Zuletzt gescannt" pad={false}>
            {!log.length && <Empty title="Noch nichts gescannt" />}
            {log.map((l, i) => (
              <div key={i} className="list-item">
                <span className="mono">{l.barcode}</span>
                <div className="grow small">
                  {l.name} <span className="muted">· {l.contract}</span>
                  {l.damage && <div className="amber">Schaden: {l.damage}</div>}
                </div>
                {l.late > 0 && <Badge color="red">+{fmtMoney(l.late)}</Badge>}
                <span className="muted small">{fmtTime(l.at)}</span>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </>
  );
}
