/**
 * Kassieren als rechtes Seitenpanel (DESIGN §2.12, SPEC §6.2) – technisch der vorhandene Modal (.modal-backdrop + h2
 * „Kassieren“): FKeyProvider ruht, Esc schließt. Deshalb ein EIGENER F9-Handler (e.repeat ignoriert), der denselben Knopf
 * auslöst – synchron im Tastendruck, damit das Druckfenster nicht vom Popup-Blocker verschluckt wird (§6.3 Schritt 0).
 * Inhalt: neuer Verleih, Altverträge mit Saldo (Checkbox, „Erlassen“ an der gebuchten Verspätung), Guthaben erstatten,
 * Kautionen „Zurück / Behalten“ (depositDefault), Kaution neu, Notiz, Zahlart (Laufkunde: nur Karte/Bar), Gegeben/Rückgeld,
 * Druck. Rechnen und Ausführen: desk/checkout.js und desk/useCheckout.js.
 */
import { useEffect, useRef, useState } from 'react';
import { ShoppingBag, Wallet, Printer, StickyNote, Clock, Undo2, ShieldCheck, RotateCcw, Plus, UserRound, Coins } from 'lucide-react';
import { fmtMoney, fmtNum, fmtAmount, fmtTime, parseNum, customerName } from '../../lib/format.js';
import { dayLabel } from '../../lib/rental/model.js';
import { offsetText, cashTotalText, changeInfo, foreignInfoText, depositDefault, printHint, newDepositLine, payBreakdown, LATER } from '../checkout.js';
import { Modal, MoneyInput, PayMethodPicker, useScanGuard } from '../../components/ui.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { activePay } from '../../lib/station.js';

const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
/** Schnellbeträge für „Gegeben“: passend, nächste 10 / 50 / 100 darüber */
function quickGiven(bar) {
  if (!(bar > 0)) return [];
  const up = (n) => Math.ceil((bar + 0.001) / n) * n;
  return [...new Set([bar, up(10), up(50), up(100)])].filter((v, i) => i === 0 || v > bar).slice(0, 4);
}

/** Laufkunde zahlt sofort (§1.7): Rechnung und Später gesperrt */
const WALKIN_OFF = { rechnung: 'Laufkunde zahlt sofort', later: 'Laufkunde zahlt sofort' };

/**
 * Zusammensetzung eines Altvertrags: „Miete € 41,00 · Verspätung € 18,00 · Schaden € 0,00 − bezahlt € 10,00“. Jedes Paar
 * Bezeichnung + Betrag bricht nie um (.nowrap, „Erlassen“ gehört zur Verspätung) – umbrochen wird nur an „ · “ / „ − “.
 */
function OldParts({ o, onWaive, busy }) {
  return (
    <span className="dk-co-parts">
      <span className="nowrap">Miete {fmtMoney(o.rent)}</span>
      {o.late > 0.009 ? (
        <>
          {' · '}
          <span className="nowrap">
            Verspätung {fmtMoney(o.late)}
            {onWaive ? (
              <button type="button" className="dk-mini dk-co-waive" disabled={busy} title={`Verspätung ${o.contract_no} erlassen`} onClick={() => onWaive(o.id)}>Erlassen</button>
            ) : null}
          </span>
        </>
      ) : null}
      {o.damage > 0.009 ? <>{' · '}<span className="nowrap">Schaden {fmtMoney(o.damage)}</span></> : null}
      {o.paid > 0.009 ? <>{' − '}<span className="nowrap">bezahlt {fmtMoney(o.paid)}</span></> : null}
    </span>
  );
}

/**
 * newCustomer: Bandstand eines Neukunden (wird beim Kassieren angelegt) – nur für die Kopfzeile; walkin: Laufkunde;
 * onWaive(id): „Erlassen“ an der gebuchten Verspätung eines Altvertrags (§4.6, danach baut der Dialog den Plan neu);
 * onScan(code): Scan in ein Textfeld des Panels („Jetzt bezahlt“, „Gegeben“, Notiz) – Feld bleibt, Code wartet (§4.10);
 * foreign: fremde Verleihe mit offenem Geld (Fall d) – nur Infozeile, kassiert wird beim anderen Kunden (Q15);
 * idDocument: Ausweis-Nr. aus dem Band für „Kaution neu: Ausweis · …“ (null = ohne Nummer, Laufkunde).
 */
export default function CheckoutPanel({ co, d, newCustomer = null, walkin = false, onWaive, onScan, foreign = [], idDocument = '' }) {
  const open = !!co.dialog;
  // „+ Notiz zum Verleih“ ist aufklappbar (DESIGN §2.12); eine vorhandene Notiz steht immer offen
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => {
    if (!open) setNoteOpen(false);
  }, [open]);
  const noteGuard = useScanGuard();
  const changeRef = useRef(null);
  const given = co.dialog?.sel?.given;
  // Rückgeld/„Fehlt“ bleibt beim Tippen in „Gegeben“ in Sicht (S: Panel-Inhalt scrollt)
  useEffect(() => {
    if (open && given) changeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, given]);
  const runRef = useRef(co.run);
  runRef.current = co.run;
  const busyRef = useRef(false);
  busyRef.current = co.busy;
  // Zahlart „Bar“ vom Benutzer gewählt → danach „Gegeben“ fokussieren (das Feld gibt es erst nach dem Neuzeichnen). Nur bei
  // echter Wahl – nicht bei Live-Neuplanung, „Erlassen“ oder übernommener Auswahl
  const givenRef = useRef(null);
  const wantGiven = useRef(false);
  useEffect(() => {
    if (!wantGiven.current) return;
    wantGiven.current = false;
    givenRef.current?.querySelector('input')?.focus();
  });
  const chooseMethod = (m) => {
    if (m === 'bar' && co.dialog?.sel?.method !== 'bar') wantGiven.current = true;
    co.chooseMethod(m);
  };
  // Zahlungsarten des Ladens (System › Zahlungsarten): steht die Vorgabe auf einer inaktiven Art → erste aktive (Bar immer)
  const { settings } = useAuth();
  const pay = activePay(settings);
  const curMethod = co.dialog?.sel?.method;
  useEffect(() => {
    if (!open || !curMethod || curMethod === LATER || pay.includes(curMethod)) return;
    co.chooseMethod(['karte', 'bar'].find((m) => pay.includes(m)) || 'bar');
  }, [open, curMethod, pay.join()]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const later = sel.method === LATER;
  const paidOld = later ? [] : plan.old.filter((o) => sel.old?.[o.id]);
  const quick = sel.method === 'bar' ? quickGiven(cash.bar) : [];
  // Aufteilung im Betragsblock (DESIGN-B §3.8): je Person, Rabatt, Bruchschutz, Anzahlung – steht sie dort, nennt die Zeile
  // „Neuer Verleih“ nur noch Umfang und Zeitraum (nichts doppelt)
  const people = s.persons.map((p, i) => ({ name: p.name || `Person ${i + 1}`, amount: p.items.reduce((t, it) => t + totals.priceOf(it), 0), count: p.items.length }));
  const brk = payBreakdown(nr, people);
  const parts = nr ? [`${nr.count} ${nr.count === 1 ? 'Position' : 'Positionen'}`, tage(days), `bis ${dayLabel(s.end)} ${fmtTime(s.end)}`, !brk.length && s.insurance && 'Bruchschutz'].filter(Boolean) : [];
  // kommt zum neuen Verleih noch Altes dazu, steht über der Aufteilung, wofür sie gilt
  const brkOf = brk.length > 0 && (plan.old.length > 0 || plan.deposits.some((x) => x.cash));
  const depLine = newDepositLine(nr, { idDocument, suggestion: totals.depositSuggestion });
  const hint = printHint(plan, sel);
  const locked = co.busy || co.locked;
  const mark = (id) => (co.changed?.has(id) ? <span className="dk-co-chg">geändert – neu geladen</span> : null);
  const offset = offsetText(cash, sel.method);
  const cashTotal = cashTotalText(cash, sel.method);
  const chg = changeInfo(cash);
  const showNote = !!nr && (noteOpen || !!String(s.notes || '').trim());
  const now = new Date();

  return (
    <Modal
      open={open}
      onClose={co.close}
      title="Kassieren"
      icon={<Coins size={22} />}
      className="dk-sheet"
      backClassName="dk-sheet-back"
      width={600}
      footer={
        <>
          <span className="foot-note dk-co-hint">{hint}</span>
          <button type="button" className="btn btn-ghost" onClick={co.close} disabled={co.busy} title="Zurück (Esc)">Zurück <kbd aria-hidden="true">Esc</kbd></button>
          <button type="button" className="dk-cta dk-co-go" onClick={() => co.run()} aria-disabled={locked || undefined} aria-busy={co.busy || undefined} title={co.locked ? 'Eben geändert – bitte prüfen' : undefined}>
            <span className="dk-cta-l">{co.busy ? 'Buche …' : cash.label}</span>
            <kbd aria-hidden="true">F9</kbd>
          </button>
        </>
      }
    >
      <p className="dk-co-who">{[walkin ? 'Laufkunde' : customerName(c), c?.customer_no, `${dayLabel(now)} ${fmtTime(now)}`].filter(Boolean).join(' · ')}</p>

      <div className="dk-co-sec">
        <div className="dk-co-h">Was wird kassiert</div>
        {nr && (
          <div className="dk-co-line" data-tone="acc">
            <span className="dk-co-ico" aria-hidden="true"><ShoppingBag size={15} /></span>
            <span className="dk-co-tx">
              <b>Neuer Verleih</b>
              <span>{parts.join(' · ')}</span>
            </span>
            <span className="dk-co-amt" data-strike={later || undefined}>{fmtMoney(nr.toPay)}</span>
          </div>
        )}
        {plan.old.map((o) => {
          const on = !!sel.old?.[o.id];
          const off = later || !on;
          const refund = o.kind === 'refund';
          const name = refund ? `Guthaben ${o.contract_no} erstatten` : `${o.contract_no} kassieren`;
          return (
            <div key={o.id} className="dk-co-line dk-co-old" data-tone={refund ? 'ok' : o.lateComing || o.late > 0.009 ? 'danger' : 'warn'} data-off={off || undefined} data-chg={co.changed?.has(o.id) || undefined}>
              <span className="dk-co-ico" aria-hidden="true">{refund ? <RotateCcw size={15} /> : <Clock size={15} />}</span>
              <span className="dk-co-tx">
                <b>{refund ? <>Guthaben {o.contract_no} erstatten</> : <>Nachzahlung {o.contract_no}</>}{mark(o.id)}</b>
                {refund ? <span className="dk-co-parts"><span className="nowrap">Gebucht {fmtMoney(o.total)}</span>{' · '}<span className="nowrap">bezahlt {fmtMoney(o.paid)}</span></span> : <OldParts o={o} onWaive={!later && onWaive && !co.busy ? onWaive : null} busy={locked} />}
                {o.lateComing && !refund ? <span className="dk-co-warn">Verspätung kommt bei Rückgabe dazu</span> : null}
              </span>
              <span className="dk-co-amt" data-strike={off || undefined}>{refund ? `− ${fmtMoney(-o.balance)}` : fmtMoney(o.balance)}</span>
              <input type="checkbox" className="dk-co-cb" aria-label={name} title={name} checked={on} disabled={later || co.busy} onChange={(e) => co.toggleOld(o.id, e.target.checked)} />
            </div>
          );
        })}
        {plan.deposits.map((x) => {
          const def = depositDefault(x, plan, sel);
          const v = sel.deposits?.[x.id] || def.value;
          return (
            <div key={`d${x.id}`} className="dk-co-line dk-co-dep" data-tone="ok" data-chg={co.changed?.has(x.id) || undefined}>
              <span className="dk-co-ico" aria-hidden="true">{x.cash ? <Undo2 size={15} /> : <ShieldCheck size={15} />}</span>
              <span className="dk-co-tx">
                <b>Kaution zurück · <span className="nowrap">{x.contract_no}</span>{mark(x.id)}</b>
                <span>{v === 'back' ? x.text : 'bleibt beim Kunden offen'}</span>
                {def.backBlocked && def.reason ? <span className="dk-co-warn">{def.reason}</span> : null}
              </span>
              <span className="dk-co-amt" data-strike={v !== 'back' || undefined}>{x.cash ? `− ${fmtMoney(x.amount)}` : ''}</span>
              <div className="segmented dk-co-seg" role="radiogroup" aria-label={`Kaution ${x.contract_no}`}>
                <button type="button" role="radio" aria-checked={v === 'back'} className={v === 'back' ? 'active' : ''} disabled={def.backBlocked || co.busy} title={def.backBlocked ? def.reason : undefined} onClick={() => co.chooseDeposit(x.id, 'back')}>Zurück</button>
                <button type="button" role="radio" aria-checked={v !== 'back'} className={v !== 'back' ? 'active' : ''} disabled={co.busy} onClick={() => co.chooseDeposit(x.id, 'keep')}>Behalten</button>
              </div>
            </div>
          );
        })}
        {depLine?.text ? (
          <div className="dk-co-line" data-tone="muted">
            <span className="dk-co-ico" aria-hidden="true"><Wallet size={15} /></span>
            <span className="dk-co-tx"><b>Kaution neu</b><span>{depLine.text}</span></span>
            <span className="dk-co-amt">{depLine.amount != null ? fmtMoney(depLine.amount) : ''}</span>
          </div>
        ) : depLine?.hint ? (
          <p className="dk-co-offset dk-co-nodep">{depLine.hint}</p>
        ) : null}
        {foreign.map((r) => (
          <div key={`f${r.id}`} className="dk-co-line dk-co-foreign" data-tone="warn">
            <span className="dk-co-ico" aria-hidden="true"><UserRound size={15} /></span>
            <span className="dk-co-tx"><span>{foreignInfoText(r)}</span></span>
          </div>
        ))}
        {showNote ? (
          <label className="dk-co-note">
            <span className="dk-co-ico" aria-hidden="true"><StickyNote size={15} /></span>
            <input
              className="input"
              value={s.notes || ''}
              placeholder="Notiz zum Verleih (optional)"
              aria-label="Notiz zum Verleih"
              autoFocus={noteOpen && !s.notes}
              onChange={(e) => d.set({ notes: e.target.value })}
              onKeyDown={(e) => {
                const hit = noteGuard(e);
                if (!hit) return;
                // Scanner im Notizfeld: Notiz bleibt, der Code wartet bis nach dem Kassieren (§4.10)
                e.preventDefault();
                d.set({ notes: hit.before });
                onScan?.(hit.code);
              }}
            />
          </label>
        ) : nr ? (
          <button type="button" className="dk-co-addnote" onClick={() => setNoteOpen(true)}><Plus size={14} aria-hidden="true" /> Notiz zum Verleih</button>
        ) : null}
      </div>

      <div className="dk-co-total" data-split={brk.length ? '1' : undefined}>
        <span>{cash.zuZahlen < 0 ? 'Erstatten' : 'Zu zahlen'}</span>
        <b data-zero={Math.abs(cash.zuZahlen) <= 0.009 || undefined}><span className="dk-cur">€</span>{fmtAmount(cash.zuZahlen)}</b>
        {brk.length ? (
          <dl className="dk-co-split" aria-label="Aufteilung des neuen Verleihs">
            {brkOf ? <dt className="dk-co-split-h">Neuer Verleih</dt> : null}
            {brk.map((r) => (
              <div key={r.label} data-sign={r.sign || undefined}>
                <dt title={r.label}>{r.label}</dt>
                <dd>{r.sign ? `${r.sign} ` : ''}{fmtMoney(r.amount)}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>

      <div className="dk-co-sec">
        <div className="dk-co-h">Zahlart</div>
        <div className="dk-co-pay"><PayMethodPicker value={sel.method} onChange={chooseMethod} withLater icons allowed={pay} disabled={walkin ? WALKIN_OFF : undefined} /></div>
        {!later && cash.payNewEditable && (
          <label className="dk-co-f">
            <span>Jetzt bezahlt</span>
            <MoneyInput value={sel.payNew ?? fmtNum(nr.toPay)} ariaLabel="Jetzt bezahlt" inputClassName={cash.over > 0.009 ? 'bad' : ''} onChange={(v) => co.setSel({ payNew: v })} onScan={onScan} />
          </label>
        )}
        {cashTotal && <p className="dk-co-cashsum">{cashTotal}</p>}
        {sel.method === 'bar' && cash.bar > 0.009 && (
          <>
            <div className="dk-co-given" ref={givenRef}>
              <label className="dk-co-f">
                <span>Gegeben</span>
                <MoneyInput value={sel.given} placeholder="Betrag" ariaLabel="Gegeben" onChange={(v) => co.setSel({ given: v })} onScan={onScan} />
              </label>
              <div ref={changeRef} className="dk-co-change" data-bad={chg.short ? '1' : undefined} title={chg.short ? 'Gegeben reicht nicht – es fehlt Geld in der Lade' : undefined}>
                <span>{chg.label}</span>
                <b>{chg.amount == null ? '–' : fmtMoney(chg.amount)}</b>
              </div>
            </div>
            <div className="dk-co-quick">
              {quick.map((v, i) => <button key={v} type="button" className="btn btn-soft btn-sm" onClick={() => co.setSel({ given: fmtNum(v) })}>{i === 0 ? `Passend ${fmtMoney(v)}` : fmtMoney(v)}</button>)}
            </div>
          </>
        )}
        {cash.payout > 0.009 && <div className="dk-co-change" data-tone="warn"><span>Auszahlen</span><b>{fmtMoney(cash.payout)}</b></div>}
        {offset && <p className="dk-co-offset">{offset}</p>}
        {!later && cash.over > 0.009 && <p className="dk-co-offset warn">{fmtMoney(cash.over)} mehr als zu zahlen – Kassieren fragt nach (Guthaben)</p>}
        {!later && nr && cash.payNewEditable && sel.payNew != null && parseNum(sel.payNew) < nr.toPay - 0.009 ? <p className="dk-co-offset">Offen am Verleih: {fmtMoney(nr.toPay - parseNum(sel.payNew))}</p> : null}
      </div>

      <div className="dk-co-sec">
        <div className="dk-co-h"><Printer size={14} aria-hidden="true" /> Druck</div>
        <div className="dk-co-print">
          <label className="dk-check"><input type="checkbox" checked={!!sel.printContract} disabled={!nr} onChange={(e) => co.setSel({ printContract: e.target.checked })} /> Verleihschein</label>
          <label className="dk-check"><input type="checkbox" checked={!!sel.printInvoice} disabled={!nr && !paidOld.length} onChange={(e) => co.setSel({ printInvoice: e.target.checked })} /> Rechnung</label>
        </div>
        {paidOld.length ? <p className="dk-co-offset">+ {paidOld.length === 1 ? '1 Zahlungsbeleg' : `${paidOld.length} Zahlungsbelege`} ({paidOld.map((o) => o.contract_no).join(', ')})</p> : null}
      </div>
    </Modal>
  );
}
