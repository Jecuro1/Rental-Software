import { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Download, Plus, Minus, ReceiptEuro, ChevronRight } from 'lucide-react';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { useMenuActions } from '../lib/menuActions.jsx';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtDateTime, fmtDate, toDateInput, customerName, parseNum, PAY_METHODS } from '../lib/format.js';
import { useNow } from '../lib/when.js';
import { Button, Field, Input, Modal, Spinner, SearchBox, Segmented, TBMenu, Kbd, EmptyState, useToast, MoneyInput } from '../components/ui.jsx';
import { RangeChip, rangeLabel, presetRange, listStamp } from '../components/ListKit.jsx';

export const TYPE_LABEL = { rental: 'Miete', service: 'Service', depot: 'Depot', sale: 'Verkauf', reservation: 'Anzahlung', deposit: 'Kaution', deposit_return: 'Kaution zurück', cash_in: 'Einlage', cash_out: 'Entnahme' };
const METHOD = Object.fromEntries(PAY_METHODS);
/** Schnellwahl im Kopf – dieselben Zeiträume wie im Zeitraum-Chip */
const SEGS = [['today', 'Heute'], ['yesterday', 'Gestern'], ['week', 'Diese Woche'], ['month', 'Dieser Monat']];
const MOVE_TEXT = { 1: ['Wechselgeld-Einlage', 'Kassenstart', 'Korrektur'], [-1]: ['Bankeinzahlung', 'Einkauf / Auslage', 'Korrektur'] };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export default function Cash() {
  const toast = useToast();
  const nav = useNavigate();
  const now = useNow();
  const { can, settings, user } = useAuth();
  const today = toDateInput(now);
  const [[from, to], setRange] = useState(() => presetRange('today'));
  const [rangeOpen, setRangeOpen] = useState(false);
  const [q, setQ] = useState('');
  const { data, reload } = useApi('/payments', { date: from, to }, ['payments']);
  const [move, setMove] = useState(null);
  const [busy, setBusy] = useState(false);
  // sofort wirksame Sperre: Doppelklick oder zweimal Enter (verstecktes Absenden im Formular) bucht nur einmal
  const busyRef = useRef(false);

  const seg = SEGS.find(([k]) => { const [a, b] = presetRange(k, now); return a === from && b === to; })?.[0];
  const einlage = () => setMove({ dir: 1, amount: '', text: MOVE_TEXT[1][0] });
  const entnahme = () => setMove({ dir: -1, amount: '', text: MOVE_TEXT[-1][0] });
  // Tagesabschluss: immer alle Buchungen des Zeitraums drucken (Suche vorher leeren)
  const print = () => { setQ(''); setTimeout(() => window.print(), 60); };
  useFKeys({
    F9: { label: 'Tagesabschluss drucken', fn: print, go: true },
    F10: { label: 'Einlage', fn: einlage, disabled: !can('manager') },
    F11: { label: 'Entnahme', fn: entnahme, disabled: !can('manager') },
    F12: { label: 'Zeitraum', fn: () => setRangeOpen((v) => !v) }
  });
  // Menüleiste (MENUE-SPEC §5.3): Tagesabschluss, Einlage/Entnahme (Leitung), Kassenbuch-Export des gewählten Zeitraums
  const lead = (fn) => (can('manager') ? { on: true, fn } : { on: false, reason: 'Nur Leitung' });
  useMenuActions({
    'kasse.drucken': { on: true, fn: print },
    'kasse.einlage': lead(einlage),
    'kasse.entnahme': lead(entnahme),
    'export.kassenbuch': lead(() => api.download(`/payments/export.csv?from=${from}&to=${to}`))
  });

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = data?.rows || [];
    if (!s) return all;
    return all.filter((p) => [p.text, p.first_name, p.last_name, p.user_name, TYPE_LABEL[p.ref_type], METHOD[p.method]].some((v) => String(v || '').toLowerCase().includes(s)));
  }, [data, q]);
  // Zeilenauswahl wie in den anderen Listen: ↑/↓ wählt, Enter öffnet den Vertrag der Buchung
  const [sel, setSel] = useState(null);
  useEffect(() => {
    if (rows.length && !rows.some((p) => p.id === sel)) setSel(rows[0].id);
  }, [rows, sel]);
  const linkOf = (p) => (p.ref_type === 'rental' && p.ref_id ? `/vertraege/${p.ref_id}` : null);
  useRowNav(rows, sel, setSel, (p) => linkOf(p) && nav(linkOf(p)));
  if (!data) return <Spinner />;

  const saveMove = async () => {
    const amount = move.dir * Math.abs(Math.round(parseNum(move.amount) * 100) / 100);
    if (!amount || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api.post('/payments/cash', { amount, text: move.text });
      toast(`${fmtMoney(Math.abs(amount))} ${move.dir > 0 ? 'eingelegt' : 'entnommen'}`);
      setMove(null);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const toShown = to > today ? today : to; // „Diese Woche“/„Dieser Monat“ enden für den Abschluss heute
  const oneDay = from === toShown; // auch „Diese Woche“ am Montag: nur heute, nicht „07.12. – 07.12.“
  const span = oneDay ? (from === today ? `heute, ${fmtDate(from)}` : fmtDate(from)) : `${fmtDate(from)} – ${fmtDate(toShown)}`;
  const sum = rows.reduce((s, p) => s + p.amount, 0);
  const hasLinks = rows.some(linkOf); // Spalte „Vertrag ›“ nur, wenn es Buchungen mit Vertrag gibt
  const moveAmt = move ? Math.abs(Math.round(parseNum(move.amount) * 100) / 100) : 0;

  return (
    <div className="page fill">
      <div className="toolbar no-print">
        <span className="title">Kasse</span>
        <Segmented value={seg || ''} onChange={(k) => setRange(presetRange(k, new Date()))} items={SEGS.map(([k, l]) => [k, l])} />
        <RangeChip from={from} to={to} onChange={(f, t) => setRange([f, t])} open={rangeOpen} setOpen={setRangeOpen} title="Kassenbuch im Zeitraum" fixed label={seg ? '' : rangeLabel(from, to)} />
        <div className="tb-spacer" />
        <TBMenu items={[can('manager') && ['Kassenbuch als CSV', Download, () => api.download(`/payments/export.csv?from=${from}&to=${to}`)]]} />
        <button type="button" className="btn btn-head" onClick={print}><Printer size={17} /> Tagesabschluss <Kbd>F9</Kbd></button>
      </div>

      <div className="print-only">
        <h1>Tagesabschluss {oneDay ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(toShown)}`}</h1>
        <p>{settings.company_name} · {settings.company_address} · UID {settings.company_uid}<br />Erstellt {fmtDateTime(new Date())} von {user.display_name}</p>
      </div>

      <div className="cash-grid">
        <section className="card lst">
          <div className="lst-head no-print">
            <SearchBox value={q} onChange={setQ} placeholder="Buchung, Kunde, Mitarbeiter …" autoFocus />
            {/* Anzahl nur bei Suche – sonst nennen Summenzeile und Umsatz rechts sie schon */}
            {q && <span className="lst-count">{rows.length} von {plural(data.rows.length, 'Buchung', 'Buchungen')}</span>}
          </div>
          <div className="lst-scroll has-foot">
            <table className="table t2 lst-table">
              <thead>
                <tr>
                  <th>Zeit</th>
                  <th style={{ width: '40%' }}>Buchung</th>
                  <th>Bereich</th>
                  <th>Zahlart</th>
                  <th className="num">Betrag</th>
                  {hasLinks && <th className="ra-col no-print"><span className="sr-only">Aktion</span></th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const link = linkOf(p);
                  const who = customerName(p);
                  return (
                    <tr key={p.id} className={`clickable ${sel === p.id ? 'sel' : ''}`} onClick={() => setSel(p.id)} onDoubleClick={() => link && nav(link)}>
                      <td className="nowrap">
                        <span className="c2-main">{oneDay ? listStamp(p.created_at, now).slice(-5) : listStamp(p.created_at, now)}</span>
                        <span className="c2-sub">{p.user_name || '–'}</span>
                      </td>
                      <td className="cl-flex">
                        <span className="c2-main">{p.text || TYPE_LABEL[p.ref_type]}</span>
                        <span className="c2-sub">{who || (p.ref_type?.startsWith('cash') ? 'Kasse' : '–')}</span>
                      </td>
                      <td className="nowrap"><span className="pill">{TYPE_LABEL[p.ref_type] || p.ref_type}</span></td>
                      <td className="nowrap">{METHOD[p.method] || p.method}</td>
                      <td className={`num nowrap strong ${p.amount < 0 ? 'neg' : ''}`}>{fmtMoney(p.amount)}</td>
                      {hasLinks && (
                        <td className="ra-col no-print">
                          {link ? <button type="button" className="btn btn-sm ra" title="Verleih öffnen (Enter)" onClick={(e) => { e.stopPropagation(); nav(link); }}>Verleih <ChevronRight size={15} /></button> : null}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr className="empty-row">
                    <td colSpan={hasLinks ? 6 : 5}>
                      <EmptyState icon={ReceiptEuro} title={q ? 'Keine passende Buchung' : 'Keine Buchungen im Zeitraum'}>{q ? 'Suche anpassen' : 'Oben einen anderen Zeitraum wählen'}</EmptyState>
                    </td>
                  </tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={4}>
                      <span className="c2-main">Summe · {plural(rows.length, 'Buchung', 'Buchungen')}</span>
                      <span className="c2-sub lst-keys no-print">↑ ↓ wählen · Enter öffnet den Verleih · F9 druckt den Abschluss</span>
                    </td>
                    <td className="num nowrap">{fmtMoney(sum)}</td>
                    {hasLinks && <td className="no-print" />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        <aside className="checkout surface cash-side">
          <div className="co-top">
            <span className="co-label">Umsatz <small>ohne Kaution</small></span>
            <div className={`co-amount ${Math.abs(data.revenue) > 0.009 ? '' : 'zero'}`}>{fmtMoney(data.revenue)}</div>
            <div className="co-meta">{span}</div>
          </div>
          <div className="co-body scroll-fade">
            <div className="cash-drawer">
              <div className="co-row total"><span>Bargeld-Saldo</span><b className={data.cash_total < -0.009 ? 'neg' : ''}>{fmtMoney(data.cash_total)}</b></div>
              <div className="co-note">alle Bar-Buchungen im Zeitraum, auch Kaution, Einlage und Entnahme</div>
              {can('manager') && (
                <div className="cash-moves no-print">
                  <button type="button" className="btn btn-soft" title="Bargeld einlegen (F10)" onClick={einlage}><Plus size={16} /> Einlage <Kbd>F10</Kbd></button>
                  <button type="button" className="btn btn-soft" title="Bargeld entnehmen (F11)" onClick={entnahme}><Minus size={16} /> Entnahme <Kbd>F11</Kbd></button>
                </div>
              )}
            </div>
            <SumSec title="Nach Zahlart" rows={Object.entries(data.by_method).map(([k, v]) => [METHOD[k] || k, v])} empty="Keine Zahlungen" />
            <SumSec title="Nach Bereich" rows={Object.entries(data.by_type).map(([k, v]) => [TYPE_LABEL[k] || k, v])} empty="Keine Umsätze" />
            <SumSec title="Umsatzsteuer" rows={Object.entries(data.by_tax).map(([k, v]) => [<>{k} % <small>von {fmtMoney(v.net)} netto</small></>, v.tax, k])} empty="Keine Umsätze" />
            {/* leere Aufschlüsselungen stehen nur im Ausdruck – am Bildschirm ein Satz statt dreimal „Keine …“
                (Bereich und Steuer zählen nur Umsätze; Einlage/Entnahme/Kaution erscheinen allein unter Zahlart) */}
            {!Object.keys(data.by_type).length && (
              <div className="co-sec no-print"><div className="co-note">{Object.keys(data.by_method).length ? 'Bereich und Umsatzsteuer erscheinen mit dem ersten Umsatz' : 'Aufschlüsselung nach Zahlart, Bereich und Steuer erscheint mit der ersten Zahlung'}</div></div>
            )}
          </div>
        </aside>
      </div>

      <div className="print-only" style={{ marginTop: 60 }}>
        <div className="row gap-l"><div className="grow sig-line" style={{ borderTop: '1px solid #000' }}>Kassenstand gezählt</div><div className="grow sig-line" style={{ borderTop: '1px solid #000' }}>Unterschrift</div></div>
      </div>

      <Modal open={!!move} onClose={() => setMove(null)} title={move?.dir > 0 ? 'Bargeld einlegen' : 'Bargeld entnehmen'} width={480}
        footer={<><Button variant="ghost" onClick={() => setMove(null)}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={!moveAmt} onClick={saveMove}>{moveAmt ? `${fmtMoney(moveAmt)} ${move?.dir > 0 ? 'einlegen' : 'entnehmen'}` : 'Buchen'}</Button></>}>
        {move && (
          <form className="move-form" onSubmit={(e) => { e.preventDefault(); saveMove(); }}>
            <button type="submit" hidden />
            <Field label="Betrag">
              <MoneyInput className="money-big" autoFocus placeholder="0,00" ariaLabel="Betrag" value={move.amount} onChange={(v) => setMove({ ...move, amount: v })} />
            </Field>
            <Field label="Text">
              <Input value={move.text} onChange={(e) => setMove({ ...move, text: e.target.value })} />
            </Field>
            <div className="chips">
              {MOVE_TEXT[move.dir].map((t) => (
                <button key={t} type="button" className={`chip ${move.text === t ? 'active' : ''}`} onClick={() => setMove({ ...move, text: t })}>{t}</button>
              ))}
            </div>
            {seg === 'today' && (
              <div className="move-after">
                <span>Bargeld-Saldo heute danach</span>
                <b>{fmtMoney(data.cash_total + move.dir * moveAmt)}</b>
              </div>
            )}
          </form>
        )}
      </Modal>
    </div>
  );
}

/** Summenblock der rechten Spalte: Bezeichnung links, Betrag rechts – leer nur im Ausdruck (als eine ruhige Zeile) */
function SumSec({ title, rows, empty }) {
  return (
    <div className={`co-sec ${rows.length ? '' : 'sum-empty'}`}>
      <div className="co-sec-l">{title}</div>
      <div className="co-rows">
        {rows.map(([label, v, key]) => (
          <div key={key ?? label} className="co-row"><span>{label}</span><b className={v < -0.009 ? 'neg' : ''}>{fmtMoney(v)}</b></div>
        ))}
        {!rows.length && <div className="co-row"><span className="muted">{empty}</span><b className="dim">–</b></div>}
      </div>
    </div>
  );
}
