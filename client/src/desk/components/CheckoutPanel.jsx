/**
 * Kassieren als rechtes Seitenpanel (DESIGN §2.12, SPEC §6.2) – technisch der vorhandene Modal (.modal-backdrop + h2
 * „Kassieren“): FKeyProvider ruht, Esc schließt. Deshalb ein EIGENER F9-Handler (e.repeat ignoriert), der denselben Knopf
 * auslöst – synchron im Tastendruck, damit das Druckfenster nicht vom Popup-Blocker verschluckt wird (§6.3 Schritt 0).
 * Schritt 4: nur der neue Verleih (Altverträge/Kautionen folgen mit Schritt 7); Rechnen und Ausführen: desk/useCheckout.js.
 */
import { useEffect, useRef } from 'react';
import { ShoppingBag, Wallet, Printer, StickyNote } from 'lucide-react';
import { fmtMoney, fmtNum, fmtPct, fmtTime, parseNum, customerName, DEPOSIT_TYPES } from '../../lib/format.js';
import { dayLabel } from '../../lib/rental/model.js';
import { offsetText } from '../checkout.js';
import { Modal, MoneyInput, PayMethodPicker } from '../../components/ui.jsx';

const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
/** Schnellbeträge für „Gegeben“: passend, nächste 10 / 50 / 100 darüber */
function quickGiven(bar) {
  if (!(bar > 0)) return [];
  const up = (n) => Math.ceil((bar + 0.001) / n) * n;
  return [...new Set([bar, up(10), up(50), up(100)])].filter((v, i) => i === 0 || v > bar).slice(0, 4);
}

/** newCustomer: Bandstand eines Neukunden (wird beim Kassieren angelegt) – nur für die Kopfzeile */
export default function CheckoutPanel({ co, d, newCustomer = null }) {
  const open = !!co.dialog;
  const runRef = useRef(co.run);
  runRef.current = co.run;
  const busyRef = useRef(false);
  busyRef.current = co.busy;

  // eigener F9-Handler des Dialogs (der FKeyProvider ruht, solange ein .modal-backdrop existiert)
  useEffect(() => {
    if (!open) return;
    const h = (e) => {
      if (e.key !== 'F9' || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      if (e.repeat || busyRef.current || co.running.current) return;
      runRef.current();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, co.running]);

  if (!open) return null;
  const { plan, sel, cash } = co;
  const nr = plan.newRental;
  const { s, totals, days } = d;
  const c = s.customer || newCustomer;
  const later = sel.method === 'later';
  const quick = sel.method === 'bar' ? quickGiven(cash.bar) : [];
  const sums = s.persons.map((p, i) => [p.name || `Person ${i + 1}`, p.items.reduce((t, it) => t + totals.priceOf(it), 0), p.items.length]).filter(([, , n]) => n);
  const parts = nr ? [`${nr.count} ${nr.count === 1 ? 'Position' : 'Positionen'}`, tage(days), `bis ${dayLabel(s.end)} ${fmtTime(s.end)}`, s.insurance && 'Bruchschutz', nr.discountAmt > 0 && `Rabatt ${fmtPct(s.discount)} %`, nr.prepaid > 0 && `Anzahlung ${fmtMoney(nr.prepaid)}`].filter(Boolean) : [];
  const depType = DEPOSIT_TYPES.find(([v]) => v === nr?.deposit.type)?.[1];
  const hint = !nr ? '' : later ? 'Nichts wird kassiert – der Betrag bleibt am Vertrag offen.' : sel.printContract || sel.printInvoice ? `Druckt ${[sel.printContract && 'Verleihschein', sel.printInvoice && 'Rechnung'].filter(Boolean).join(' und ')}` : 'Kein Druck';
  const offset = offsetText(cash, sel.method);
  const now = new Date();

  return (
    <Modal
      open={open}
      onClose={co.close}
      title="Kassieren"
      className="dk-sheet"
      backClassName="dk-sheet-back"
      width={600}
      footer={
        <>
          <span className="foot-note dk-co-hint">{hint}</span>
          <button type="button" className="btn btn-ghost" onClick={co.close} disabled={co.busy} title="Zurück (Esc)">Zurück</button>
          <button type="button" className="dk-cta dk-co-go" onClick={() => co.run()} aria-disabled={co.busy || undefined} aria-busy={co.busy || undefined}>
            <span className="dk-cta-l">{co.busy ? 'Buche …' : cash.label}</span>
            <kbd aria-hidden="true">F9</kbd>
          </button>
        </>
      }
    >
      <p className="dk-co-who">{[customerName(c), c?.customer_no, `${dayLabel(now)} ${fmtTime(now)}`].filter(Boolean).join(' · ')}</p>

      <div className="dk-co-sec">
        <div className="dk-co-h">Was wird kassiert</div>
        {nr && (
          <div className="dk-co-line" data-tone="acc">
            <span className="dk-co-ico" aria-hidden="true"><ShoppingBag size={15} /></span>
            <span className="dk-co-tx">
              <b>Neuer Verleih</b>
              <span>{parts.join(' · ')}</span>
              {sums.length > 1 && <span className="dk-co-sums">{sums.map(([n, v]) => `${n} ${fmtMoney(v)}`).join(' · ')}</span>}
            </span>
            <span className="dk-co-amt" data-strike={later || undefined}>{fmtMoney(nr.toPay)}</span>
          </div>
        )}
        {nr && nr.deposit.amount > 0 && (
          <div className="dk-co-line" data-tone="muted">
            <span className="dk-co-ico" aria-hidden="true"><Wallet size={15} /></span>
            <span className="dk-co-tx"><b>Kaution neu</b><span>{depType || 'Art wählen'}{nr.deposit.type === 'bar' ? ' – wird mit kassiert' : ''}</span></span>
            <span className="dk-co-amt">{fmtMoney(nr.deposit.amount)}</span>
          </div>
        )}
        {nr && (
          <label className="dk-co-note">
            <span className="dk-co-ico" aria-hidden="true"><StickyNote size={15} /></span>
            <input className="input" value={s.notes || ''} placeholder="Notiz zum Verleih (optional)" aria-label="Notiz zum Verleih" onChange={(e) => d.set({ notes: e.target.value })} />
          </label>
        )}
      </div>

      <div className="dk-co-total">
        <span>{cash.zuZahlen < 0 ? 'Erstatten' : 'Zu zahlen'}</span>
        <b data-zero={Math.abs(cash.zuZahlen) <= 0.009 || undefined}><span className="dk-cur">€</span>{fmtNum(Math.abs(cash.zuZahlen))}</b>
      </div>

      <div className="dk-co-sec">
        <div className="dk-co-h">Zahlart</div>
        <div className="dk-co-pay"><PayMethodPicker value={sel.method} onChange={co.chooseMethod} withLater /></div>
        {!later && cash.payNewEditable && (
          <label className="dk-co-f">
            <span>Jetzt bezahlt</span>
            <MoneyInput value={sel.payNew ?? fmtNum(nr.toPay)} ariaLabel="Jetzt bezahlt" inputClassName={cash.over > 0.009 ? 'bad' : ''} onChange={(v) => co.setSel({ payNew: v })} />
          </label>
        )}
        {sel.method === 'bar' && cash.bar > 0.009 && (
          <>
            <label className="dk-co-f">
              <span>Gegeben</span>
              <MoneyInput value={sel.given} placeholder="Betrag" ariaLabel="Gegeben" onChange={(v) => co.setSel({ given: v })} />
            </label>
            <div className="dk-co-quick">
              {quick.map((v, i) => <button key={v} type="button" className="btn btn-soft btn-sm" onClick={() => co.setSel({ given: fmtNum(v) })}>{i === 0 ? 'Passend' : fmtMoney(v)}</button>)}
            </div>
            <div className="dk-co-change" data-bad={cash.change != null && cash.change < -0.009 ? '1' : undefined}>
              <span>Rückgeld</span>
              <b>{cash.change == null ? '–' : fmtMoney(cash.change)}</b>
            </div>
          </>
        )}
        {cash.payout > 0.009 && <div className="dk-co-change" data-tone="warn"><span>Auszahlen</span><b>{fmtMoney(cash.payout)}</b></div>}
        {offset && <p className="dk-co-offset">{offset}</p>}
        {!later && cash.over > 0.009 && <p className="dk-co-offset warn">{fmtMoney(cash.over)} mehr als zu zahlen – Kassieren fragt nach (Guthaben)</p>}
        {!later && nr && cash.payNewEditable && sel.payNew != null && parseNum(sel.payNew) < nr.toPay - 0.009 ? <p className="dk-co-offset">Offen am Vertrag: {fmtMoney(nr.toPay - parseNum(sel.payNew))}</p> : null}
      </div>

      <div className="dk-co-sec">
        <div className="dk-co-h"><Printer size={14} aria-hidden="true" /> Druck</div>
        <div className="dk-co-print">
          <label className="dk-check"><input type="checkbox" checked={!!sel.printContract} disabled={!nr} onChange={(e) => co.setSel({ printContract: e.target.checked })} /> Verleihschein</label>
          <label className="dk-check"><input type="checkbox" checked={!!sel.printInvoice} onChange={(e) => co.setSel({ printInvoice: e.target.checked })} /> Rechnung</label>
        </div>
      </div>
    </Modal>
  );
}
