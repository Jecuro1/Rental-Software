import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Printer, CalendarPlus, PlusCircle, Repeat, Undo2, Ban, PenLine, Coins, ArrowLeft, User, ShieldCheck, Settings2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtDin, fmtDateTime, customerName, articleLabel, toInput, addDays, daysBetween, PAY_METHODS } from '../lib/format.js';
import { Button, Card, Field, Input, Modal, ScanInput, CategoryChip, StatusBadge, Badge, Spinner, Menu, useToast, useConfirm } from '../components/ui.jsx';
import PaymentBox from '../components/PaymentBox.jsx';
import SignaturePad from '../components/SignaturePad.jsx';

export const openPrint = (url) => window.open(url, '_blank', 'width=900,height=1000');

export default function RentalDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { can, settings } = useAuth();
  const [params, setParams] = useSearchParams();
  const { data: r, setData, loading } = useApi(`/rentals/${id}`, null, ['rentals']);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [extendTo, setExtendTo] = useState('');

  useEffect(() => {
    if (params.get('print') && r) {
      openPrint(`/print/contract/${r.id}`);
      setParams({}, { replace: true });
    }
  }, [params, r, setParams]);

  if (loading && !r) return <Spinner />;
  if (!r) return null;

  const act = async (fn, msg) => {
    setBusy(true);
    try {
      setData(await fn());
      if (msg) toast(msg);
      setModal(null);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const isOpen = ['active', 'partial'].includes(r.status);
  const methodLabel = Object.fromEntries(PAY_METHODS);

  return (
    <>
      <div className="page-head">
        <div>
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => nav(-1)}>Zurück</Button>
          <h1 className="row gap" style={{ marginTop: 6 }}>
            Vertrag {r.contract_no} <StatusBadge status={r.status} /> {r.overdue && <Badge color="red">überfällig</Badge>}
          </h1>
          <p>
            Erstellt {fmtDateTime(r.created_at)} von {r.user_name} · {r.branch_name}
          </p>
        </div>
        <div className="row gap wrap">
          <Button icon={Printer} onClick={() => openPrint(`/print/contract/${r.id}`)}>Drucken</Button>
          {isOpen && <Button icon={CalendarPlus} onClick={() => { setExtendTo(toInput(addDays(r.end_at, 1))); setModal('extend'); }}>Verlängern</Button>}
          {isOpen && (
            <Button variant="primary" icon={Undo2} onClick={async () => (await confirm({ message: 'Alle offenen Artikel ohne Scan zurücknehmen?', ok: 'Zurücknehmen' })) && act(() => api.post(`/rentals/${r.id}/return-all`), 'Alle Artikel zurückgenommen')}>
              Alles zurücknehmen
            </Button>
          )}
          <Menu items={[
            isOpen && ['Artikel hinzufügen', PlusCircle, () => setModal('add')],
            [r.signature ? 'Neu unterschreiben' : 'Unterschrift erfassen', PenLine, () => setModal('sign')],
            isOpen && ['Rabatt, Versicherung, Notiz', Settings2, () => setModal('adjust')],
            ['Kundenakte öffnen', User, () => nav(`/kunden/${r.customer.id}`)],
            can('manager') && r.status !== 'cancelled' && ['Vertrag stornieren', Ban, async () => (await confirm({ message: 'Vertrag wirklich stornieren? Alle Artikel werden wieder verfügbar.', danger: true, ok: 'Stornieren' })) && act(() => api.post(`/rentals/${r.id}/cancel`), 'Vertrag storniert'), true]
          ]} />
        </div>
      </div>

      <div className="pos">
        <div>
          <Card title="Kunde" icon={User}>
            <div className="row gap-l wrap">
              <div><div className="strong" style={{ fontSize: 16 }}>{customerName(r.customer)}</div><div className="muted small">{r.customer.customer_no}</div></div>
              <div><div className="muted small">Telefon</div>{r.customer.phone || '–'}</div>
              <div><div className="muted small">Unterkunft</div>{r.customer.hotel || '–'}</div>
              <div><div className="muted small">Zeitraum</div>{fmtDateTime(r.start_at)} – <b className={r.overdue ? 'red' : ''}>{fmtDateTime(r.end_at)}</b> ({r.days} T.)</div>
            </div>
            {r.notes && <div className="alert blue mt">{r.notes}</div>}
          </Card>

          {r.persons.map((p) => {
            const its = r.items.filter((i) => i.person_id === p.id);
            if (!its.length) return null;
            return (
              <div key={p.id} className="person-card mt">
                <div className="person-head" style={{ cursor: 'default' }}>
                  <b>{p.name}</b>
                  <span className="muted small">
                    {[p.height_cm && `${p.height_cm} cm`, p.weight_kg && `${p.weight_kg} kg`, p.birth_year && `Jg. ${p.birth_year}`, p.shoe_size && `Schuh ${p.shoe_size}`, p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`, p.skier_type && `Typ ${p.skier_type}`].filter(Boolean).join(' · ')}
                  </span>
                  <div className="grow" />
                  {p.din != null && <Badge color="blue">Z-Wert {fmtDin(p.din)} {p.skier_code ? `(${p.skier_code})` : ''}</Badge>}
                </div>
                {its.map((i) => (
                  <div key={i.id} className="item-row" style={i.returned_at ? { opacity: 0.55 } : null}>
                    <CategoryChip name={i.category_name} color={i.category_color} />
                    <span className="mono muted">{i.barcode}</span>
                    <span className="grow">
                      {articleLabel(i)}
                      {i.damage_note && <Badge color="amber">{i.damage_note}</Badge>}
                    </span>
                    <span className="muted small nowrap">{i.returned_at ? `zurück ${fmtDateTime(i.returned_at)}` : 'unterwegs'}</span>
                    <b className="nowrap" style={{ width: 80, textAlign: 'right' }}>{fmtMoney(i.price)}</b>
                    {!i.returned_at && isOpen && (
                      <>
                        <Button size="sm" icon={Repeat} title="Tauschen" onClick={() => setModal({ swap: i })}>Tausch</Button>
                        <Button size="sm" icon={Undo2} title="Zurücknehmen" onClick={() => act(async () => (await api.post('/rentals/return', { barcode: i.barcode })).rental, `${i.barcode} zurückgenommen`)} />
                      </>
                    )}
                  </div>
                ))}
              </div>
            );
          })}

          <Card title="Zahlungen" className="mt" pad={false}>
            {!r.payments.length && <div className="card-body muted">Noch keine Zahlungen</div>}
            {r.payments.map((p) => (
              <div key={p.id} className="list-item">
                <span className="grow">{p.text}</span>
                <span className="muted small">{fmtDateTime(p.created_at)} · {p.user_name}</span>
                <Badge>{methodLabel[p.method]}</Badge>
                <b className={p.amount < 0 ? 'red' : ''}>{fmtMoney(p.amount)}</b>
              </div>
            ))}
          </Card>
        </div>

        <div className="summary col gap">
          <Card title="Abrechnung">
            <div className="sum-line"><span>Mietpreis</span><span>{fmtMoney(r.subtotal)}</span></div>
            {r.discount_amount > 0 && <div className="sum-line"><span>Rabatt {r.discount_percent}%</span><span>−{fmtMoney(r.discount_amount)}</span></div>}
            {r.insurance ? <div className="sum-line"><span><ShieldCheck size={14} /> Versicherung</span><span>{fmtMoney(r.insurance_fee)}</span></div> : null}
            {r.late_fee > 0 && <div className="sum-line red"><span>Verspätung</span><span>{fmtMoney(r.late_fee)}</span></div>}
            {r.damage_fee > 0 && <div className="sum-line red"><span>Schäden</span><span>{fmtMoney(r.damage_fee)}</span></div>}
            <div className="sum-total"><span>Gesamt</span><b>{fmtMoney(r.total)}</b></div>
            <div className="sum-line"><span>Bezahlt</span><span>{fmtMoney(r.paid)}</span></div>
            <div className="sum-line strong"><span>Saldo</span><span className={r.balance > 0.009 ? 'red' : 'green'}>{fmtMoney(r.balance)}</span></div>
            {r.deposit > 0 && (
              <div className="sum-line">
                <span>Kaution ({r.deposit_type || '–'})</span>
                <span>{fmtMoney(r.deposit)} {r.deposit_returned ? <Badge color="green">zurück</Badge> : <Badge color="amber">hinterlegt</Badge>}</span>
              </div>
            )}
            {r.signature && <img src={r.signature} alt="Unterschrift" style={{ width: '100%', marginTop: 10, background: 'white', borderRadius: 8, border: '1px solid var(--border)' }} />}
          </Card>
          {Math.abs(r.balance) > 0.009 && r.status !== 'cancelled' && (
            <Card title={r.balance > 0 ? 'Kassieren' : 'Guthaben erstatten'} icon={Coins}>
              <PaymentBox due={r.balance} busy={busy} onPay={(p) => act(() => api.post(`/rentals/${r.id}/pay`, p), 'Zahlung gebucht')} />
            </Card>
          )}
          {r.deposit > 0 && !r.deposit_returned && (
            <Button onClick={() => act(() => api.post(`/rentals/${r.id}/deposit-return`), 'Kaution zurückgegeben')}>Kaution zurückgeben</Button>
          )}
        </div>
      </div>

      <Modal open={modal === 'adjust'} onClose={() => setModal(null)} title="Vertrag anpassen" width={460}>
        <DiscountEdit r={r} onSave={(body) => act(() => api.put(`/rentals/${r.id}`, body), 'Gespeichert')} />
      </Modal>

      <Modal open={modal === 'extend'} onClose={() => setModal(null)} title="Mietdauer verlängern" width={420}
        footer={<><Button onClick={() => setModal(null)}>Abbrechen</Button><Button variant="primary" loading={busy} onClick={() => act(() => api.post(`/rentals/${r.id}/extend`, { end_at: extendTo }), 'Verlängert')}>Verlängern</Button></>}>
        <Field label="Neues Mietende"><Input type="datetime-local" value={extendTo} onChange={(e) => setExtendTo(e.target.value)} /></Field>
        <div className="muted small mt">Neue Dauer: {extendTo ? daysBetween(r.start_at, extendTo) : '–'} Tage – Preise werden nach Staffel neu berechnet.</div>
      </Modal>

      <Modal open={modal === 'add'} onClose={() => setModal(null)} title="Artikel zum Vertrag hinzufügen">
        <ScanInput onScan={(code) => act(() => api.post(`/rentals/${r.id}/items`, { barcode: code }), `${code} hinzugefügt`)} />
        <p className="muted small mt">Wird der ersten Person zugeordnet und für die Restlaufzeit berechnet.</p>
      </Modal>

      <Modal open={!!modal?.swap} onClose={() => setModal(null)} title={`Tauschen: ${modal?.swap?.barcode} (${modal?.swap?.category_name})`}>
        <ScanInput onScan={(code) => act(() => api.post(`/rentals/${r.id}/swap`, { item_id: modal.swap.id, barcode: code }), 'Artikel getauscht')} placeholder="Neuen Artikel scannen …" />
        <p className="muted small mt">Gleiche Kategorie: Preis bleibt. Andere Kategorie (z.B. Upgrade): neuer Preis wird berechnet.</p>
      </Modal>

      <Modal open={modal === 'sign'} onClose={() => setModal(null)} title="Unterschrift des Mieters" width={640}>
        <p className="muted small">{settings.contract_terms}</p>
        <SignaturePad onCancel={() => setModal(null)} onSave={(sig) => sig && act(() => api.put(`/rentals/${r.id}`, { signature: sig }), 'Unterschrift gespeichert')} />
      </Modal>
    </>
  );
}

function DiscountEdit({ r, onSave }) {
  const [d, setD] = useState(r.discount_percent);
  const [ins, setIns] = useState(!!r.insurance);
  const [notes, setNotes] = useState(r.notes || '');
  useEffect(() => { setD(r.discount_percent); setIns(!!r.insurance); setNotes(r.notes || ''); }, [r]);
  return (
    <div>
      <div className="col gap">
        <Field label="Rabatt %"><Input type="number" value={d} onChange={(e) => setD(e.target.value)} /></Field>
        <label className="check"><input type="checkbox" checked={ins} onChange={(e) => setIns(e.target.checked)} /> Versicherung</label>
        <Field label="Notiz"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Button variant="primary" onClick={() => onSave({ discount_percent: Number(d), insurance: ins, notes })}>Speichern</Button>
      </div>
    </div>
  );
}
