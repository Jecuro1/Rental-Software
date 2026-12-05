import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Printer, CalendarPlus, PlusCircle, Repeat, Undo2, Ban, PenLine, ArrowLeft, User, Settings2, FileText, Users, ListChecks, Receipt, Coins, Wrench, CheckCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDin, fmtDateTime, fmtTime, customerName, articleLabel, toInput, addDays, daysBetween, PAY_METHODS, SKIER_TYPES } from '../lib/format.js';
import { Button, Card, Input, Modal, ScanInput, CategoryChip, StatusBadge, Badge, Spinner, useToast, useConfirm, TB, TBMenu, moneyTone, EmptyState } from '../components/ui.jsx';
import PaymentBox from '../components/PaymentBox.jsx';
import SignaturePad from '../components/SignaturePad.jsx';

export const openPrint = (url) => window.open(url, '_blank', 'width=900,height=1000');

/** Zeilenumbruch nur nach „·“ und nie zwischen Zahl und Einheit */
const nbLabel = (s) => s.replace(/ · /g, '\u00a0· ').replace(/(\d) (cm|MP|mm)\b/g, '$1\u00a0$2').replace(/(\p{L})-(\p{L})/gu, '$1\u2011$2');

const typeLabel = Object.fromEntries(SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1]]));
/** leerer Wert in Nur-Lese-Tabellen: gedämpfter Strich */
const DASH = <span className="dash">–</span>;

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

  const isOpen = !!r && ['active', 'partial'].includes(r.status);
  const print = () => openPrint(`/print/contract/${r.id}`);
  const extend = () => {
    setExtendTo(toInput(addDays(r.end_at, 1)));
    setModal('extend');
  };

  useFKeys(r ? {
    F9: { label: 'Drucken', fn: print },
    F10: { label: 'Verlängern', fn: extend, disabled: !isOpen },
    F11: { label: 'Rückgabe', fn: () => nav(`/rueckgabe?vertrag=${r.id}`), disabled: !isOpen },
    F12: { label: 'Artikel hinzufügen', fn: () => setModal('add'), disabled: !isOpen },
  } : {});

  useEffect(() => {
    const h = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop, .palette')) nav(-1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [nav]);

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

  const methodLabel = Object.fromEntries(PAY_METHODS);
  const personName = (pid) => r.persons.find((p) => p.id === pid)?.name || '–';
  const back = r.items.filter((i) => i.returned_at).length;

  return (
    <div className="page fill">
      <div className={`toolbar ${r.overdue ? 'tight' : ''}`}>
        <TB icon={ArrowLeft} onClick={() => nav(-1)} fk="Esc">Zurück</TB>
        <div className="vsep" />
        <span className="title"><FileText size={18} /> <span className="tl-word">Vertrag</span> <span className="mono">{r.contract_no}</span></span>
        <StatusBadge status={r.status} />
        {r.overdue && <Badge color="red" dot>überfällig</Badge>}
        <div className="vsep" />
        <TB icon={Printer} fk="F9" onClick={print}>Drucken</TB>
        <TB icon={CalendarPlus} fk="F10" disabled={!isOpen} onClick={extend}>Verlängern</TB>
        <TB icon={Undo2} fk="F11" disabled={!isOpen} onClick={() => nav(`/rueckgabe?vertrag=${r.id}`)}>Rückgabe</TB>
        <TB icon={PlusCircle} fk="F12" disabled={!isOpen} onClick={() => setModal('add')}>Artikel hinzufügen</TB>
        <div className="tb-spacer" />
        {/* Nebenaktionen: breit nebeneinander, kompakt (≤ 1500 px) gesammelt hinter „Mehr“ – immer eine Knopfform */}
        <TB icon={PenLine} className="tb-wide" onClick={() => setModal('sign')}>Unterschrift</TB>
        <TB icon={Settings2} className="tb-wide" disabled={!isOpen} onClick={() => setModal('adjust')}>Anpassen</TB>
        <TB icon={User} className="tb-wide" title="Kundenakte öffnen" onClick={() => nav(`/kunden/${r.customer.id}`)}>Kunde</TB>
        <TBMenu className="tb-narrow" items={[
          ['Unterschrift', PenLine, () => setModal('sign')],
          ['Anpassen', Settings2, () => setModal('adjust'), !isOpen],
          ['Kundenakte öffnen', User, () => nav(`/kunden/${r.customer.id}`)],
        ]} />
        {can('manager') && r.status !== 'cancelled' && <div className="vsep" />}
        {can('manager') && r.status !== 'cancelled' && (
          <TB icon={Ban} tone="danger" onClick={async () => (await confirm({ message: 'Vertrag wirklich stornieren? Alle Artikel werden wieder verfügbar.', danger: true, ok: 'Stornieren' })) && act(() => api.post(`/rentals/${r.id}/cancel`), 'Vertrag storniert')}>
            Storno
          </TB>
        )}
      </div>

      <div className="rd-grid">
        <Card title="Vertragskopf" icon={User} className="rd-a">
          <div className="frm frm-6">
            <label>Kunde</label><div className="val ellipsis" style={{ fontSize: 15 }} title={customerName(r.customer)}>{customerName(r.customer)}</div>
            <label>Kd.-Nr.</label><div className="val mono">{r.customer.customer_no || '–'}</div>
            <label>Ausgabe</label><div className="val">{fmtDateTime(r.start_at)}</div>
            <label>Telefon</label><div className="val">{r.customer.phone || '–'}</div>
            <label>Hotel</label><div className="val ellipsis" title={r.customer.hotel || ''}>{r.customer.hotel || '–'}</div>
            <label>Rückgabe bis</label><div className={`val ${r.overdue ? 'red' : ''}`}>{fmtDateTime(r.end_at)} <span className="muted small">({r.days} Tg.)</span></div>
            <label>E-Mail</label><div className="val ellipsis">{r.customer.email || '–'}</div>
            <label>Erstellt</label><div className="val">{fmtDateTime(r.created_at)}</div>
            <label>Von</label><div className="val">{r.user_name || '–'} · {r.branch_name || '–'}</div>
            {r.notes && <><label>Notiz</label><div className="val amber" style={{ gridColumn: 'span 5' }}>{r.notes}</div></>}
          </div>
        </Card>

        <Card title={`Personen · ${r.persons.length}`} icon={Users} className="rd-b" pad={false}>
          <div className="table-wrap" style={{ maxHeight: 150 }}>
            <table className="table rd-persons">
              <thead>
                <tr>
                  <th className="rp-name">Name</th><th className="num" style={{ width: 62 }}>Jg.</th><th className="num" style={{ width: 80 }}>Größe</th><th className="num" style={{ width: 80 }}>Gewicht</th>
                  <th className="num" style={{ width: 64 }}>Schuh</th><th className="num" style={{ width: 84 }}>Sohle</th><th style={{ width: 70 }} className="pl-gap">Typ</th><th style={{ width: 58 }}>Code</th>
                  <th className="num" style={{ width: 70 }}>Z-Wert</th><th className="num" style={{ width: 64 }}>Art.</th>
                </tr>
              </thead>
              <tbody>
                {r.persons.map((p) => (
                  <tr key={p.id}>
                    <td className="strong">{p.name}</td>
                    <td className="num">{p.birth_year || DASH}</td>
                    <td className="num">{p.height_cm ? `${p.height_cm} cm` : DASH}</td>
                    <td className="num">{p.weight_kg ? `${p.weight_kg} kg` : DASH}</td>
                    <td className="num">{p.shoe_size || DASH}</td>
                    <td className="num">{p.sole_length_mm ? `${p.sole_length_mm} mm` : DASH}</td>
                    <td className="pl-gap">{typeLabel[p.skier_type] || DASH}</td>
                    <td className="mono">{p.skier_code || DASH}</td>
                    <td className="num strong blue">{p.din != null ? fmtDin(p.din) : DASH}</td>
                    <td className="num">{r.items.filter((i) => i.person_id === p.id).length}</td>
                  </tr>
                ))}
                {!r.persons.length && <tr className="empty-row"><td colSpan={10}>Keine Personen</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={`Artikel · ${back} von ${r.items.length} zurück`} icon={ListChecks} className="fill rd-c" pad={false}
          actions={isOpen && (
            <Button size="sm" icon={CheckCheck} title="Alle offenen Artikel ohne Scan zurücknehmen" onClick={async () => (await confirm({ message: 'Alle offenen Artikel ohne Scan zurücknehmen?', ok: 'Zurücknehmen' })) && act(() => api.post(`/rentals/${r.id}/return-all`), 'Alle Artikel zurückgenommen')}>
              Alle zurück
            </Button>
          )}>
          <table className="table">
            <thead>
              <tr><th>Person</th><th>Barcode</th><th>Kategorie</th><th>Artikel</th><th>Status</th><th>Schaden</th><th className="num">Preis</th><th className="row-acts" /></tr>
            </thead>
            <tbody>
              {r.items.map((i) => (
                <tr key={i.id} className={i.returned_at ? 'row-done' : ''}>
                  <td>{personName(i.person_id)}</td>
                  <td className="col-barcode">{i.barcode}</td>
                  <td><CategoryChip name={i.category_name} color={i.category_color} /></td>
                  <td className="col-article art-cell" style={{ maxWidth: 0, width: '100%' }} title={articleLabel(i)}><div className="clamp-2">{nbLabel(articleLabel(i))}</div></td>
                  <td className="nowrap">{i.returned_at ? <span className="green">zurück {fmtDateTime(i.returned_at)}</span> : <StatusBadge status="rented" />}</td>
                  <td>{i.damage_note ? <Badge color="amber"><Wrench size={11} /> {i.damage_note}</Badge> : ''}</td>
                  <td className="num strong">{fmtMoney(i.price)}</td>
                  <td className="nowrap row-acts">
                    {!i.returned_at && isOpen && (
                      <>
                        <Button size="sm" variant="ghost" icon={Repeat} title="Artikel tauschen" onClick={() => setModal({ swap: i })}><span className="lbl-wide">Tausch</span></Button>
                        <Button size="sm" variant="tonal" title="Artikel zurücknehmen" onClick={() => act(async () => (await api.post('/rentals/return', { barcode: i.barcode })).rental, `${i.barcode} zurückgenommen`)}>Zurück</Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={6}>{r.items.length} Artikel</td><td className="num">{fmtMoney(r.items.reduce((s, i) => s + i.price, 0))}</td><td /></tr>
            </tfoot>
          </table>
        </Card>

        <div className="rd-side">
          <Card title="Abrechnung" icon={Receipt}>
            <table className="sum-tab">
              <tbody>
                <tr><td>Miete</td><td>{fmtMoney(r.subtotal)}</td></tr>
                {r.discount_amount > 0 && <tr><td>Rabatt {r.discount_percent} %</td><td>− {fmtMoney(r.discount_amount)}</td></tr>}
                {r.insurance ? <tr><td>Bruchschutz</td><td>{fmtMoney(r.insurance_fee)}</td></tr> : null}
                {r.late_fee > 0 && <tr className="amber"><td>Verspätung</td><td>{fmtMoney(r.late_fee)}</td></tr>}
                {r.damage_fee > 0 && <tr className="amber"><td>Schäden</td><td>{fmtMoney(r.damage_fee)}</td></tr>}
                <tr className="total"><td>Gesamt</td><td>{fmtMoney(r.total)}</td></tr>
                <tr><td>Bezahlt</td><td className="green">{fmtMoney(r.paid)}</td></tr>
                {r.deposit > 0 && (
                  <tr><td>Kaution ({r.deposit_type || '–'})</td><td>{fmtMoney(r.deposit)} {r.deposit_returned ? <Badge color="green">zurück</Badge> : <Badge color="amber">hinterlegt</Badge>}</td></tr>
                )}
              </tbody>
            </table>
            <div className={`lcd mt ${moneyTone(r.balance, 'lcd-ok')}`}>
              <small>{r.balance < -0.009 ? 'Guthaben Kunde' : 'Saldo offen'}</small>
              <b>{fmtMoney(Math.abs(r.balance))}</b>
            </div>
            {Math.abs(r.balance) > 0.009 && r.status !== 'cancelled' && (
              <div className="mt">
                <PaymentBox due={r.balance} busy={busy} onPay={(p) => act(() => api.post(`/rentals/${r.id}/pay`, p), 'Zahlung gebucht')} />
              </div>
            )}
            {r.deposit > 0 && !r.deposit_returned && (
              <Button className="mt w100" icon={Coins} loading={busy} onClick={() => act(() => api.post(`/rentals/${r.id}/deposit-return`), 'Kaution zurückgegeben')}>Kaution zurückgeben</Button>
            )}
          </Card>
          <Card title="Zahlungen" icon={Coins} pad={false} className="fill">
            <table className="table">
              <thead><tr><th>Zeit</th><th>Art</th><th className="num">Betrag</th></tr></thead>
              <tbody>
                {r.payments.map((p) => (
                  <tr key={p.id} title={`${p.text || ''} · ${p.user_name || ''}`}>
                    <td className="nowrap">{fmtDateTime(p.created_at).slice(0, 6)} {fmtTime(p.created_at)}</td>
                    <td>{methodLabel[p.method] || p.method}{p.ref_type !== 'rental' ? <span className="muted small"> · {p.ref_type === 'deposit' ? 'Kaution' : 'Kaution zurück'}</span> : null}</td>
                    <td className={`num strong ${p.amount < 0 ? 'red' : ''}`}>{fmtMoney(p.amount)}</td>
                  </tr>
                ))}
                {!r.payments.length && <tr className="empty-row"><td colSpan={3}><EmptyState compact icon={Coins} title="Noch keine Zahlungen" /></td></tr>}
              </tbody>
            </table>
          </Card>
          {r.signature && (
            <Card title="Unterschrift" icon={PenLine}>
              <img src={r.signature} alt="Unterschrift" style={{ width: '100%', maxHeight: 90, objectFit: 'contain', background: 'white', border: '1px solid var(--border)' }} />
            </Card>
          )}
        </div>
      </div>

      <Modal open={modal === 'adjust'} onClose={() => setModal(null)} title="Vertrag anpassen" width={460}>
        <DiscountEdit r={r} onSave={(body) => act(() => api.put(`/rentals/${r.id}`, body), 'Gespeichert')} />
      </Modal>

      <Modal open={modal === 'extend'} onClose={() => setModal(null)} title="Mietdauer verlängern" width={420}
        footer={<><Button onClick={() => setModal(null)}>Abbrechen</Button><Button variant="primary" loading={busy} onClick={() => act(() => api.post(`/rentals/${r.id}/extend`, { end_at: extendTo }), 'Verlängert')}>Verlängern</Button></>}>
        <div className="frm one">
          <label>Neues Mietende</label><Input type="datetime-local" value={extendTo} onChange={(e) => setExtendTo(e.target.value)} />
          <label>Neue Dauer</label><div className="val">{extendTo ? daysBetween(r.start_at, extendTo) : '–'} Tage</div>
        </div>
        <div className="muted small mt">Preise werden nach Staffel neu berechnet.</div>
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
    </div>
  );
}

function DiscountEdit({ r, onSave }) {
  const [d, setD] = useState(r.discount_percent);
  const [ins, setIns] = useState(!!r.insurance);
  const [notes, setNotes] = useState(r.notes || '');
  useEffect(() => { setD(r.discount_percent); setIns(!!r.insurance); setNotes(r.notes || ''); }, [r]);
  return (
    <div className="frm one">
      <label>Rabatt %</label><Input type="number" value={d} onChange={(e) => setD(e.target.value)} />
      <label>Bruchschutz</label><label className="check"><input type="checkbox" checked={ins} onChange={(e) => setIns(e.target.checked)} /> Versicherung</label>
      <label>Notiz</label><Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      <span /><Button variant="primary" onClick={() => onSave({ discount_percent: Number(d), insurance: ins, notes })}>Speichern</Button>
    </div>
  );
}
