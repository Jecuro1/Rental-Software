import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Printer, CalendarPlus, PlusCircle, Repeat, Undo2, Ban, PenLine, ArrowLeft, User, Settings2, FileText, Users, ListChecks, Receipt, Coins, Wrench, CheckCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDin, fmtDateTime, fmtTime, customerName, articleLabel, toInput, addDays, daysBetween, PAY_METHODS, SKIER_TYPES } from '../lib/format.js';
import { Button, Card, Input, Modal, ScanInput, CategoryChip, StatusBadge, Badge, Spinner, useToast, useConfirm, TB, TBMenu, moneyTone, EmptyState, Avatar } from '../components/ui.jsx';
import PaymentBox from '../components/PaymentBox.jsx';
import SignaturePad from '../components/SignaturePad.jsx';

export const openPrint = (url) => window.open(url, '_blank', 'width=900,height=1000');

/** Zeilenumbruch nur nach „·“ und nie zwischen Zahl und Einheit */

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
        {/* Vertragskopf als ruhige Kundenleiste (wie Theke und Rückgabe) – lässt der Artikelliste Platz */}
        <header className="cbar surface rd-a">
          <div className="cbar-who">
            <Avatar name={customerName(r.customer)} size={46} />
            <div className="cbar-txt">
              <div className="cbar-name">
                <b title={customerName(r.customer)}>{customerName(r.customer)}</b>
                {r.customer.customer_no && <span className="sr-no">{r.customer.customer_no}</span>}
              </div>
              <div className="cbar-meta" title={[r.customer.phone, r.customer.email, r.customer.hotel].filter(Boolean).join(' · ')}>
                {[r.customer.phone, r.customer.email, r.customer.hotel].filter(Boolean).join('  ·  ') || 'keine Kontaktdaten'}
              </div>
              {r.notes && <div className="cbar-note">{r.notes}</div>}
            </div>
          </div>
          <div className="period ret-period">
            <div className="period-static">
              <span className="pb-l">Ausgabe {fmtDateTime(r.start_at)} · erstellt von {r.user_name || '–'} · {r.branch_name || '–'}</span>
              <span className={`pb-v ${r.overdue ? 'danger' : ''}`}>Rückgabe bis {fmtDateTime(r.end_at)} · {r.days} {r.days === 1 ? 'Tag' : 'Tage'}</span>
            </div>
          </div>
        </header>

        <Card title={`Personen · ${r.persons.length}`} icon={Users} className="rd-b" pad={false}>
          <div className="table-wrap" style={{ maxHeight: 150 }}>
            <table className="table rd-persons">
              <thead>
                <tr><th className="rp-name">Name</th><th>Maße &amp; Fahrkönnen</th><th style={{ width: 70 }}>Code</th><th className="num" style={{ width: 90 }}>Z-Wert</th><th className="num" style={{ width: 90 }}>Artikel</th></tr>
              </thead>
              <tbody>
                {r.persons.map((p) => {
                  const m = [p.birth_year && `Jg. ${p.birth_year}`, p.height_cm && `${p.height_cm} cm`, p.weight_kg && `${p.weight_kg} kg`, p.shoe_size && `Schuh ${p.shoe_size}`, p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`, typeLabel[p.skier_type] && `Typ ${typeLabel[p.skier_type]}`].filter(Boolean);
                  return (
                    <tr key={p.id}>
                      <td className="strong nowrap">{p.name}</td>
                      <td className={m.length ? 'nowrap' : 'muted'}>{m.length ? m.join(' · ') : 'keine Angaben'}</td>
                      <td>{p.skier_code || DASH}</td>
                      <td className="num strong blue">{p.din != null ? fmtDin(p.din) : DASH}</td>
                      <td className="num">{r.items.filter((i) => i.person_id === p.id).length}</td>
                    </tr>
                  );
                })}
                {!r.persons.length && <tr className="empty-row"><td colSpan={5}>Keine Personen</td></tr>}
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
          <table className="table t2">
            <thead>
              <tr><th>Artikel</th><th>Kategorie</th><th>Status</th><th className="num">Preis</th><th className="row-acts" /></tr>
            </thead>
            <tbody>
              {r.items.map((i) => (
                <tr key={i.id} className={i.returned_at ? 'row-done' : ''}>
                  <td style={{ maxWidth: 0, width: '100%' }} title={articleLabel(i)}>
                    <b className="c2-main">{articleLabel(i)}</b>
                    <span className="c2-sub">{[i.barcode, personName(i.person_id)].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="nowrap"><CategoryChip name={i.category_name} color={i.category_color} /></td>
                  <td className="nowrap">
                    {i.returned_at ? <span className="green">zurück {fmtDateTime(i.returned_at)}</span> : <StatusBadge status="rented" />}
                    {i.damage_note ? <> <Badge color="amber"><Wrench size={11} /> {i.damage_note}</Badge></> : null}
                  </td>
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
              <tr><td colSpan={3}>{r.items.length} Artikel</td><td className="num">{fmtMoney(r.items.reduce((s, i) => s + i.price, 0))}</td><td /></tr>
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
