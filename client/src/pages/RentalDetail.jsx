import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Printer, CalendarPlus, PlusCircle, Repeat, Undo2, Ban, PenLine, ArrowLeft, User, Settings2, CheckCheck, AlertTriangle, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDin, customerName, toInput, addDays, daysBetween, SKIER_TYPES } from '../lib/format.js';
import { toDate, dayTime, dueText, useNow } from '../lib/when.js';
import { Button, Field, Input, Modal, ScanInput, StatusBadge, Spinner, useToast, useConfirm, TB, TBMenu, Avatar } from '../components/ui.jsx';
import { DateTimeField } from '../components/ListKit.jsx';
import PaymentBox from '../components/PaymentBox.jsx';
import SignaturePad from '../components/SignaturePad.jsx';
import ItemLine, { groupByPerson } from '../components/ItemLine.jsx';
import { MoneyRows, DepositInfo, PaymentList, hasDeposit } from '../components/RentalMoney.jsx';

export const openPrint = (url) => window.open(url, '_blank', 'width=900,height=1000');

const typeLabel = Object.fromEntries(SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1]]));

/** Maße einer Person als eine Zeile („Jg. 1979 · 182 cm · 84 kg · Schuh 44 · Sohle 305 mm · Typ III“) */
const measures = (p) =>
  [
    p.birth_year && `Jg. ${p.birth_year}`,
    p.height_cm && `${p.height_cm} cm`,
    p.weight_kg && `${p.weight_kg} kg`,
    p.shoe_size && `Schuh ${String(p.shoe_size).replace('.', ',')}`,
    p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`,
    typeLabel[p.skier_type] && `Typ ${typeLabel[p.skier_type]}`
  ].filter(Boolean).join(' · ');

export default function RentalDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow();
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

  const back = r.items.filter((i) => i.returned_at).length;
  const allBack = r.items.length > 0 && back === r.items.length;
  const late = isOpen && toDate(r.end_at) < now;
  const sum = r.items.reduce((s, i) => s + i.price, 0);
  const groups = groupByPerson(r, true);
  const returnOne = (i) => act(async () => (await api.post('/rentals/return', { barcode: i.barcode })).rental, `${i.barcode} zurückgenommen`);
  const bal = r.balance;

  return (
    <div className="page fill">
      <div className="toolbar">
        <TB icon={ArrowLeft} onClick={() => nav(-1)} fk="Esc">Zurück</TB>
        <div className="vsep" />
        <span className="title">Vertrag <span className="mono">{r.contract_no}</span></span>
        <StatusBadge status={r.status} />
        <div className="vsep" />
        <TB icon={Printer} fk="F9" onClick={print}>Drucken</TB>
        <TB icon={CalendarPlus} fk="F10" disabled={!isOpen} onClick={extend}>Verlängern</TB>
        <TB icon={Undo2} fk="F11" disabled={!isOpen} onClick={() => nav(`/rueckgabe?vertrag=${r.id}`)}>Rückgabe</TB>
        <TB icon={PlusCircle} fk="F12" disabled={!isOpen} onClick={() => setModal('add')}>Artikel hinzufügen</TB>
        <div className="tb-spacer" />
        {/* Nebenaktionen: breit nebeneinander, kompakt (≤ 1600 px) gesammelt hinter „Mehr“ – immer eine Knopfform */}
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
          <TB icon={Ban} tone="danger" onClick={async () => (await confirm({ title: 'Vertrag stornieren?', message: 'Alle Artikel werden wieder verfügbar.', danger: true, ok: 'Stornieren' })) && act(() => api.post(`/rentals/${r.id}/cancel`), 'Vertrag storniert')}>
            Storno
          </TB>
        )}
      </div>

      {/* gleiche Aufteilung wie Theke und Rückgabe: Kundenleiste + Positionen links, Abrechnung rechts */}
      <div className="rd-grid">
        <div className="r-main">
          <header className="cbar surface">
            <div className="cbar-who">
              <Avatar name={customerName(r.customer)} size={44} />
              <div className="cbar-name">
                <b title={customerName(r.customer)}>{customerName(r.customer)}</b>
                {r.customer.customer_no && <span className="sr-no">{r.customer.customer_no}</span>}
              </div>
              <div className="cbar-meta" title={[r.customer.phone, r.customer.email, r.customer.hotel].filter(Boolean).join(' · ')}>
                {[r.customer.phone, r.customer.email, r.customer.hotel].filter(Boolean).join('  ·  ') || 'keine Kontaktdaten'}
              </div>
              {r.notes && <div className="cbar-note" title={r.notes}><AlertTriangle size={14} /> <span>{r.notes}</span></div>}
            </div>
            <div className="period">
              <div className="period-static">
                <span className="pb-l">Ausgabe {dayTime(r.start_at, now)} · {r.days} {r.days === 1 ? 'Tag' : 'Tage'}</span>
                <span className={`pb-v ${late ? 'danger' : allBack && r.status === 'closed' ? 'ok' : ''}`}>
                  {isOpen ? dueText(r.end_at, now) : r.status === 'cancelled' ? `storniert${r.closed_at ? ` · ${dayTime(r.closed_at, now)}` : ''}` : `alles zurück${r.closed_at ? ` · ${dayTime(r.closed_at, now)}` : ''}`}
                </span>
              </div>
            </div>
          </header>

          <section className="cart surface rd-items">
            <header className="td-head">
              <h2>Artikel <span>· {back} von {r.items.length} zurück</span></h2>
              {isOpen && (
                <Button size="sm" icon={CheckCheck} className="td-head-end" title="Alle offenen Artikel ohne Scan zurücknehmen" onClick={async () => (await confirm({ title: 'Alle zurücknehmen?', message: 'Alle offenen Artikel werden ohne Scan zurückgebucht.', ok: 'Zurücknehmen' })) && act(() => api.post(`/rentals/${r.id}/return-all`), 'Alle Artikel zurückgenommen')}>
                  Alle zurück
                </Button>
              )}
            </header>
            <div className="cart-body ig-list scroll-fade fade-b">
              {groups.map((g) => {
                const m = g.person ? measures(g.person) : '';
                return (
                  <section className="ig" key={g.id}>
                    <header className="ig-head with-side">
                      <span className="ig-name">{g.name}</span>
                      <span className="ig-meta">
                        {g.person && <span className="ig-ms" title={m}>{m || 'keine Maße'}</span>}
                        {g.person?.skier_code && <span className="ig-code">Code {g.person.skier_code}</span>}
                        {g.person?.din != null && <span className="zchip" title="Z-Wert (Bindungseinstellung)">Z {fmtDin(g.person.din)}</span>}
                      </span>
                      <span className="ig-side">{g.items.length ? fmtMoney(g.items.reduce((t, i) => t + i.price, 0)) : ''}</span>
                    </header>
                    {g.items.map((i) => (
                      <ItemLine
                        key={i.id}
                        it={i}
                        now={now}
                        busy={busy}
                        price={i.price}
                        onReturn={isOpen ? returnOne : undefined}
                        actions={isOpen && <button type="button" className="il-act" title="Artikel tauschen" onClick={() => setModal({ swap: i })}><Repeat size={14} /> Tausch</button>}
                      />
                    ))}
                    {!g.items.length && <div className="ig-empty">Keine Artikel</div>}
                  </section>
                );
              })}
            </div>
            <footer className="rd-sum"><span>{r.items.length} Artikel</span><b>{fmtMoney(sum)}</b></footer>
          </section>
        </div>

        <aside className="checkout surface">
          <div className="co-top">
            <span className="co-label">{bal < -0.009 ? 'Guthaben Kunde' : bal > 0.009 ? 'Saldo offen' : 'Saldo'}</span>
            <div className={`co-amount ${Math.abs(bal) > 0.009 ? '' : 'zero'}`}>{fmtMoney(Math.abs(bal))}</div>
            <span className={`co-meta ${Math.abs(bal) <= 0.009 ? 'ok' : ''}`}>{Math.abs(bal) <= 0.009 ? 'alles bezahlt' : bal < 0 ? 'an den Kunden auszuzahlen' : 'noch zu kassieren'}</span>
          </div>
          <div className="co-body scroll-fade">
            <MoneyRows r={r} />
            {Math.abs(bal) > 0.009 && r.status !== 'cancelled' && (
              <PaymentBox due={bal} busy={busy} onPay={(p) => act(() => api.post(`/rentals/${r.id}/pay`, p), 'Zahlung gebucht')} />
            )}
            {hasDeposit(r) && (
              <DepositInfo r={r}>
                {!r.deposit_returned && <Button className="w100" loading={busy} onClick={() => act(() => api.post(`/rentals/${r.id}/deposit-return`), 'Kaution zurückgegeben')}>Kaution zurückgeben</Button>}
              </DepositInfo>
            )}
            <PaymentList payments={r.payments} now={now} />
            <div className="co-sec">
              <div className="co-sec-l">Unterschrift</div>
              {r.signature ? (
                <button type="button" className="co-sig" onClick={() => setModal('sign')} title="Neu unterschreiben lassen"><img src={r.signature} alt="Unterschrift" /></button>
              ) : (
                <button type="button" className="co-add" onClick={() => setModal('sign')}><Plus size={14} /> Unterschrift erfassen</button>
              )}
            </div>
            <div className="co-made" title={r.branch_name ? `Filiale ${r.branch_name}` : undefined}>Angelegt {dayTime(r.created_at, now)} von {r.user_name || '–'}</div>
          </div>
        </aside>
      </div>

      <AdjustModal open={modal === 'adjust'} r={r} busy={busy} onClose={() => setModal(null)} onSave={(body) => act(() => api.put(`/rentals/${r.id}`, body), 'Gespeichert')} />

      <Modal open={modal === 'extend'} onClose={() => setModal(null)} title="Mietdauer verlängern" width={540}
        footer={<><span className="foot-note">Preise werden nach Staffel neu berechnet.</span><div className="grow" /><Button variant="ghost" onClick={() => setModal(null)}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={!extendTo} onClick={() => act(() => api.post(`/rentals/${r.id}/extend`, { end_at: extendTo }), 'Verlängert')}>Verlängern</Button></>}>
        <div className="form-grid g2">
          <Field label="Neues Mietende"><DateTimeField label="Neues Mietende" value={extendTo} onChange={setExtendTo} /></Field>
          <Field label="Neue Dauer"><div className="field-val">{extendTo ? daysBetween(r.start_at, extendTo) : '–'} Tage <small>bisher {daysBetween(r.start_at, r.end_at)}</small></div></Field>
        </div>
      </Modal>

      <Modal open={modal === 'add'} onClose={() => setModal(null)} title="Artikel zum Vertrag hinzufügen"
        footer={<><span className="foot-note">Wird der ersten Person zugeordnet und für die Restlaufzeit berechnet.</span><div className="grow" /><Button variant="primary" onClick={() => setModal(null)}>Fertig</Button></>}>
        <ScanInput onScan={(code) => act(() => api.post(`/rentals/${r.id}/items`, { barcode: code }), `${code} hinzugefügt`)} />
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

/** Vertrag anpassen: Rabatt, Bruchschutz, Notiz – Speichern rechts unten wie in allen Dialogen */
function AdjustModal({ open, r, busy, onClose, onSave }) {
  const [d, setD] = useState(r.discount_percent);
  const [ins, setIns] = useState(!!r.insurance);
  const [notes, setNotes] = useState(r.notes || '');
  useEffect(() => { setD(r.discount_percent); setIns(!!r.insurance); setNotes(r.notes || ''); }, [r, open]);
  const save = () => onSave({ discount_percent: Number(d), insurance: ins, notes });
  return (
    <Modal open={open} onClose={onClose} title="Vertrag anpassen" width={520}
      footer={<><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} onClick={save}>Speichern</Button></>}>
      <form className="form-grid g2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <button type="submit" hidden />
        <Field label="Rabatt"><span className="unit-in"><Input type="number" min="0" max="100" autoFocus value={d} onChange={(e) => setD(e.target.value)} /><i>%</i></span></Field>
        <Field label="Bruchschutz"><label className="check field-check"><input type="checkbox" checked={ins} onChange={(e) => setIns(e.target.checked)} /> Versicherung</label></Field>
        <Field label="Notiz zum Vertrag" span={2}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}
