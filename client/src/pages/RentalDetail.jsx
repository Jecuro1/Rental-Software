import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Printer, CalendarPlus, PlusCircle, Repeat, Undo2, Ban, ArrowLeft, User, Settings2, CheckCheck, AlertTriangle, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDin, fmtPct, fmtNum, numText, customerName, toInput, addDays, daysBetween, round2, parsePct, parseNum, SKIER_TYPES } from '../lib/format.js';
import { toDate, dayTime, dueText, dayDiff, shortDay, useNow } from '../lib/when.js';
import { DEFAULT_SKIER_TYPE } from '../lib/din.js';
import { Badge, Button, Field, Input, Modal, ScanInput, StatusBadge, Spinner, useToast, useConfirm, TB, TBMenu, Avatar, Kbd, PercentInput, MoneyInput, beep } from '../components/ui.jsx';
import { DateTimeField, DATE_HINT } from '../components/ListKit.jsx';
import PaymentBox from '../components/PaymentBox.jsx';
import SignaturePad from '../components/SignaturePad.jsx';
import ItemLine, { groupByPerson } from '../components/ItemLine.jsx';
import { MoneyRows, DepositInfo, PaymentList, hasDeposit, useLateSoon, LATE_SOON, SALDO_SOON } from '../components/RentalMoney.jsx';

export const openPrint = (url) => window.open(url, '_blank', 'width=900,height=1000');

const typeLabel = Object.fromEntries(SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1]]));

/**
 * Maße einer Person als eine Zeile („Jg. 1979 · 182 cm · 84 kg · Schuh 44 · Sohle 305 mm · Typ III“).
 * Fahrkönnen nicht erfragt, Z-Wert automatisch (Code vorhanden): „Typ I (angenommen)“ – damit wurde gerechnet.
 */
const measures = (p) =>
  [
    p.birth_year && `Jg. ${p.birth_year}`,
    p.height_cm && `${p.height_cm} cm`,
    p.weight_kg && `${numText(p.weight_kg)} kg`,
    p.shoe_size && `Schuh ${numText(p.shoe_size)}`,
    p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`,
    typeLabel[p.skier_type] ? `Typ ${typeLabel[p.skier_type]}` : p.din != null && p.skier_code ? `Typ ${typeLabel[DEFAULT_SKIER_TYPE]} (angenommen)` : null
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
  // sofort wirksame Sperre für Buchungen (kassieren, Kaution, verlängern …): ein Doppelklick bucht nur einmal
  const busyRef = useRef(false);
  // „Artikel hinzufügen“: mehrere Scans nacheinander – Warteschlange, damit schnelle Scans sich nicht überholen
  const addQueue = useRef(Promise.resolve());
  const [added, setAdded] = useState([]);
  const openAdd = () => {
    setAdded([]);
    setModal('add');
  };

  useEffect(() => {
    if (params.get('print') && r) {
      openPrint(`/print/contract/${r.id}`);
      setParams({}, { replace: true });
    }
  }, [params, r, setParams]);

  const isOpen = !!r && ['active', 'partial'].includes(r.status);
  // überfällig: Verspätung, die beim Zurückbuchen jetzt noch dazukäme – dieselbe Schätzung wie in der Rückgabe
  const soon = useLateSoon(r, now, settings);
  const print = () => openPrint(`/print/contract/${r.id}`);
  const extend = () => setModal('extend');

  useFKeys(r ? {
    F9: { label: 'Drucken', fn: print },
    F10: { label: 'Verlängern', fn: extend, disabled: !isOpen },
    F11: { label: 'Rücknehmen', fn: () => nav(`/rueckgabe?vertrag=${r.id}`), disabled: !isOpen },
    F12: { label: 'Artikel hinzufügen', fn: openAdd, disabled: !isOpen },
  } : {});

  useEffect(() => {
    const h = (e) => {
      // schon behandelt (Suche Strg+K, Dialog) → nicht zusätzlich zurückspringen
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal-backdrop, .palette')) nav(-1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [nav]);

  if (loading && !r) return <Spinner />;
  if (!r) return null;

  const act = async (fn, msg) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      setData(await fn());
      if (msg) toast(msg);
      setModal(null);
    } catch (e) {
      toast.error(e);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  // Scan im Dialog „Artikel hinzufügen“: buchen, Ton, Dialog bleibt offen und das Scanfeld behält den Fokus – erst
  // „Fertig“ oder Esc schließt (sonst ginge der zweite Scan, z. B. Stöcke nach den Ski, still verloren)
  const addItem = (code) => {
    addQueue.current = addQueue.current.then(async () => {
      try {
        setData(await api.post(`/rentals/${r.id}/items`, { barcode: code }));
        setAdded((a) => [...a, code]);
        beep(1046);
        toast(`${code} hinzugefügt`);
      } catch (e) {
        beep(220, 200);
        toast.error(e);
      }
    });
  };
  const closeAdd = () => {
    setModal(null);
    setAdded([]);
  };

  const back = r.items.filter((i) => i.returned_at).length;
  const allBack = r.items.length > 0 && back === r.items.length;
  const late = isOpen && toDate(r.end_at) < now;
  const dueToday = isOpen && !late && dayDiff(now, toDate(r.end_at)) === 0;
  const cancel = async () => (await confirm({ title: 'Vertrag stornieren?', message: 'Alle Artikel werden wieder verfügbar.', danger: true, ok: 'Stornieren' })) && act(() => api.post(`/rentals/${r.id}/cancel`), 'Vertrag storniert');
  const sum = r.items.reduce((s, i) => s + i.price, 0);
  const groups = groupByPerson(r, true);
  const returnOne = (i) => act(async () => (await api.post('/rentals/return', { barcode: i.barcode })).rental, `${i.barcode} zurückgenommen`);
  const bal = r.balance;
  // Verspätung im Anmarsch: wie in der Rückgabe kein grünes „alles bezahlt“, sondern der Saldo bei Rückgabe jetzt („≈“)
  const lateComing = !!soon && (soon.rest == null || soon.rest > 0.009);
  const rest = lateComing && soon.rest != null ? soon.rest : 0;
  const atReturn = rest ? round2(bal + rest) : null;

  return (
    <div className="page fill">
      <div className="toolbar">
        <TB icon={ArrowLeft} onClick={() => nav(-1)} fk="Esc">Zurück</TB>
        <div className="vsep" />
        <span className="title">Vertrag <span className="mono">{r.contract_no}</span></span>
        {/* Status wie in der Vertragsliste: überfällig rot, heute fällig bernstein */}
        {late ? <Badge color="red" dot>Überfällig</Badge> : dueToday ? <Badge color="amber" dot>Heute fällig</Badge> : <StatusBadge status={r.status} />}
        <div className="vsep" />
        {/* Kopf: wenige ruhige Aktionen, Seltenes im „Mehr“. Offener Vertrag: Hauptaktion „Rücknehmen“ unten in der rechten
            Karte wie bei Verleih, Rückgabe und Reservierung; abgeschlossen bleibt „Drucken“ rechts im Kopf (Tasten unverändert) */}
        {isOpen && <TB icon={Printer} fk="F9" onClick={print}>Drucken</TB>}
        <TB icon={CalendarPlus} fk="F10" disabled={!isOpen} onClick={extend}>Verlängern</TB>
        <div className="tb-spacer" />
        <TBMenu items={[
          isOpen && ['Artikel hinzufügen', PlusCircle, openAdd],
          // abgeschlossen mit Verspätung: „Anpassen“ bleibt, damit sich die Verspätung nachträglich senken/erlassen lässt
          (isOpen || (r.status === 'closed' && r.late_fee > 0)) && ['Anpassen', Settings2, () => setModal('adjust')],
          ['Kundenakte öffnen', User, () => nav(`/kunden/${r.customer.id}`)],
          can('manager') && r.status !== 'cancelled' && ['Vertrag stornieren', Ban, cancel, false, true]
        ]} />
        {!isOpen && <button type="button" className="btn btn-head" onClick={print}><Printer size={17} /> Drucken <Kbd>F9</Kbd></button>}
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
                <Button size="sm" icon={CheckCheck} className="td-head-end" title="Alle offenen Artikel ohne Scan zurücknehmen" onClick={async () => (await confirm({ title: `${r.items.length - back} Artikel ohne Scan zurückbuchen?`, message: 'Alle offenen Artikel werden ohne Scan zurückgebucht.', ok: 'Zurückbuchen', focusCancel: true })) && act(() => api.post(`/rentals/${r.id}/return-all`), 'Alle Artikel zurückgenommen')}>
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
            <span className="co-label">{atReturn != null ? (atReturn < -0.009 ? 'Guthaben bei Rückgabe jetzt' : SALDO_SOON) : bal < -0.009 ? 'Guthaben Kunde' : bal > 0.009 ? 'Saldo offen' : 'Saldo'}</span>
            <div className={`co-amount ${atReturn != null || Math.abs(bal) > 0.009 ? '' : 'zero'}`}>{atReturn != null ? `≈\u00a0${fmtMoney(Math.abs(atReturn))}` : fmtMoney(Math.abs(bal))}</div>
            <span className={`co-meta ${Math.abs(bal) <= 0.009 && !lateComing ? 'ok' : ''}`}>
              {/* Verspätung im Anmarsch auch bei offenem Saldo nennen (gleicher Text wie die Rückgabe) – sonst wirkt der Betrag endgültig */}
              {atReturn != null ? LATE_SOON
                : Math.abs(bal) > 0.009 ? (bal < 0 ? 'an den Kunden auszuzahlen' : lateComing ? `zu kassieren · ${LATE_SOON}` : 'noch zu kassieren')
                : lateComing ? `bisher bezahlt · ${LATE_SOON}` : 'alles bezahlt'}
            </span>
          </div>
          <div className="co-body scroll-fade">
            <MoneyRows r={r} late={rest} />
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
          {isOpen && (
            <div className="co-foot">
              <button type="button" className="btn-cta" onClick={() => nav(`/rueckgabe?vertrag=${r.id}`)}><Undo2 size={20} /><span>Rücknehmen</span><kbd>F11</kbd></button>
            </div>
          )}
        </aside>
      </div>

      <AdjustModal open={modal === 'adjust'} r={r} busy={busy} onClose={() => setModal(null)} onSave={(body) => act(() => api.put(`/rentals/${r.id}`, body), 'Gespeichert')} />

      <ExtendModal open={modal === 'extend'} r={r} busy={busy} onClose={() => setModal(null)} onSave={(end_at) => act(() => api.post(`/rentals/${r.id}/extend`, { end_at }), 'Verlängert')} />

      <Modal open={modal === 'add'} onClose={closeAdd} title="Artikel zum Vertrag hinzufügen"
        footer={<><span className="foot-note">Wird der ersten Person zugeordnet und für die Restlaufzeit berechnet.</span><div className="grow" /><Button variant="primary" onClick={closeAdd}>Fertig</Button></>}>
        <ScanInput onScan={addItem} placeholder="Barcode scannen – auch mehrere nacheinander …" />
        <p className={`small mt ${added.length ? '' : 'muted'}`} role="status">
          {added.length ? <>Hinzugefügt: <b>{added.join(' · ')}</b></> : 'Noch nichts hinzugefügt'}
        </p>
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

const EXT_DAYS = [1, 2, 3, 7];
// Vorzeichen mit geschütztem Leerzeichen wie bei fmtMoney („− € 12,00“ / „+ € 12,00“), bricht nicht um
const plusMoney = (v) => `${v < 0 ? '\u2212' : '+'}\u00a0${fmtMoney(Math.abs(v))}`;

/**
 * Verlängern: Schnellwahl +1/+2/+3/+7 Tage (mit Zieltag), Datum für Sonderfälle und vor dem Buchen der neue Preis.
 * Gerechnet wird wie der Server beim Verlängern (priceFor → Bruchschutz neu → recalcRental): offene, nicht getauschte
 * Positionen bekommen den Staffelpreis aus /quote, alle anderen behalten ihren Preis; Rabatt, Bruchschutz, Verspätung
 * und Schäden wie im Vertrag. Basis der Schnellwahl ist das Mietende – bei überfälligen Verträgen heute zur
 * Rückgabestunde, sonst läge „+1“ in der Vergangenheit.
 */
function ExtendModal({ open, r, busy, onClose, onSave }) {
  const { settings } = useAuth();
  const hour = Number(settings.return_hour ?? 17);
  const [to, setTo] = useState('');
  const [bad, setBad] = useState(false); // Datum/Uhrzeit unlesbar → Verlängern gesperrt
  const [quote, setQuote] = useState(null);
  const late = toDate(r.end_at) < new Date();
  const base = useMemo(() => (late ? addDays(new Date(), 0, hour) : toDate(r.end_at)), [late, hour, r.end_at, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // überfällig und die Rückgabestunde heute noch nicht vorbei → „Heute“ als erste Wahl
  const offsets = late && base > new Date() ? [0, ...EXT_DAYS] : EXT_DAYS;

  useEffect(() => {
    if (!open) return;
    setTo(toInput(addDays(base, offsets[0] === 0 ? 0 : 1)));
    setBad(false);
    setQuote(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Staffelpreise für die neue Dauer – nur Kategorien, die der Server beim Verlängern neu berechnet
  const catIds = useMemo(() => [...new Set(r.items.filter((i) => !i.returned_at && !i.swapped_from).map((i) => i.category_id))], [r.items]);
  const dTo = useDebounced(to, 150);
  const beforeStart = !!to && !bad && toDate(to) < toDate(r.start_at);
  useEffect(() => {
    if (!open || !dTo || bad || beforeStart || !catIds.length) {
      setQuote(null);
      return;
    }
    let live = true;
    api.post('/quote', { category_ids: catIds, start_at: r.start_at, end_at: dTo }).then((q) => live && setQuote({ ...q, to: dTo }), () => live && setQuote(null));
    return () => {
      live = false;
    };
  }, [open, dTo, bad, beforeStart, catIds, r.start_at]);

  const prices = !catIds.length ? {} : quote && quote.to === to ? quote.prices : null;
  const calc = useMemo(() => {
    if (!prices || bad || beforeStart) return null;
    const sub = round2(r.items.reduce((s, i) => s + (!i.returned_at && !i.swapped_from && prices[i.category_id] != null ? prices[i.category_id] : i.price), 0));
    const dp = Number(r.discount_percent) || 0;
    const ins = r.insurance ? round2(((sub - (sub * dp) / 100) * Number(settings.insurance_percent || 0)) / 100) : Number(r.insurance_fee) || 0;
    const dmg = round2(r.items.reduce((s, i) => s + (Number(i.damage_fee) || 0), 0));
    const total = round2(sub - round2((sub * dp) / 100) + ins + (Number(r.late_fee) || 0) + dmg);
    return { total, delta: round2(total - r.total), open: round2(total - r.paid) };
  }, [prices, bad, beforeStart, r, settings.insurance_percent]);

  const days = to && !bad ? daysBetween(r.start_at, to) : null;
  const earlier = !!to && !bad && !beforeStart && toDate(to) < toDate(r.end_at);
  const note = bad ? DATE_HINT : beforeStart ? 'Mietende liegt vor der Ausgabe' : earlier ? `Früher als bisher (${dayTime(r.end_at, new Date())}) – der Vertrag wird verkürzt` : '';
  const delta = calc && Math.abs(calc.delta) > 0.009 ? calc.delta : 0;
  const save = () => !bad && !beforeStart && to && onSave(to);

  return (
    <Modal open={open} onClose={onClose} title="Mietdauer verlängern" width={560}
      footer={<><span className={`foot-note ${note ? 'warn' : ''}`}>{note}</span><div className="grow" /><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={!to || bad || beforeStart} onClick={save}>{delta ? `${earlier ? 'Ändern' : 'Verlängern'} · ${plusMoney(delta)}` : earlier ? 'Ändern' : 'Verlängern'}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <button type="submit" hidden />
        <span className="field-label">{late ? 'Überfällig – ab heute verlängern' : 'Verlängern um'}</span>
        <div className="ext-chips">
          {offsets.map((n) => {
            const v = toInput(addDays(base, n));
            return (
              <button key={n} type="button" className={v === to ? 'active' : ''} onClick={() => setTo(v)}>
                <b>{n === 0 ? 'Heute' : `+${n} ${n === 1 ? 'Tag' : 'Tage'}`}</b>
                <small>{n === 0 ? `bis ${String(hour).padStart(2, '0')}:00` : shortDay(addDays(base, n))}</small>
              </button>
            );
          })}
        </div>
        <div className="form-grid g2">
          <Field label="Neues Mietende"><DateTimeField label="Neues Mietende" value={to} onChange={setTo} onBad={setBad} /></Field>
          <Field label="Neue Dauer"><div className="field-val">{days && !beforeStart ? `${days} ${days === 1 ? 'Tag' : 'Tage'}` : '–'} <small>bisher {r.days}</small></div></Field>
        </div>
        <div className="ext-sum">
          <span>
            {earlier ? 'Preisänderung' : 'Aufpreis'}
            <small>{calc ? <>Miete neu {fmtMoney(calc.total)} · {calc.open > 0.009 ? `danach offen ${fmtMoney(calc.open)}` : calc.open < -0.009 ? `danach Guthaben ${fmtMoney(-calc.open)}` : 'danach alles bezahlt'}</> : bad || beforeStart ? 'Mietende prüfen' : 'wird berechnet …'}</small>
          </span>
          <b className={calc ? '' : 'dim'}>{calc ? (delta ? plusMoney(delta) : fmtMoney(0)) : '–'}</b>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Vertrag anpassen: Rabatt, Bruchschutz, Notiz, bei gebuchter Verspätung auch diese (senken/erlassen) – Speichern rechts unten
 * wie in allen Dialogen. Gesendet wird nur, was sich geändert hat: der Server lehnt für Mitarbeiter jeden Rabatt über 20 % ab,
 * auch einen unveränderten (z. B. 25 % Stammrabatt Partnerhotel) – sonst ließen sich Notiz, Bruchschutz und Verspätung nicht ändern.
 */
function AdjustModal({ open, r, busy, onClose, onSave }) {
  const { settings, can } = useAuth();
  const [d, setD] = useState(r.discount_percent);
  const [ins, setIns] = useState(!!r.insurance);
  const [notes, setNotes] = useState(r.notes || '');
  // Stand beim Öffnen – Vergleichsbasis für „geändert“ (nicht der live neu geladene Vertrag)
  const [was, setWas] = useState(() => ({ d: Number(r.discount_percent) || 0, ins: !!r.insurance, notes: r.notes || '' }));
  // Verspätung: Betrag beim Öffnen (Obergrenze) und Eingabe; 0 oder leer = ganz erlassen
  const [lateWas, setLateWas] = useState(0);
  const [late, setLate] = useState('');
  // nur beim Öffnen befüllen: Live-Neuladen des Vertrags (Änderung an einer anderen Kasse) darf Getipptes nicht überschreiben;
  // vor dem ersten Zeichnen (sonst blitzte kurz der Stand vom letzten Öffnen samt Hinweis auf)
  const rRef = useRef(r);
  rRef.current = r;
  useLayoutEffect(() => {
    if (!open) return;
    const x = rRef.current;
    setD(x.discount_percent);
    setIns(!!x.insurance);
    setNotes(x.notes || '');
    setWas({ d: Number(x.discount_percent) || 0, ins: !!x.insurance, notes: x.notes || '' });
    setLateWas(Number(x.late_fee) || 0);
    setLate(fmtNum(x.late_fee));
  }, [open]);
  // Rabatt nur 0–100 % (über 100 ergäbe einen negativen Vertrag, negativ einen versteckten Aufschlag); leer = 0,
  // Komma erlaubt („5,5“), Unlesbares sperrt Speichern
  const dNum = parsePct(d);
  const badD = !Number.isFinite(dNum) || dNum < 0 || dNum > 100;
  const dChanged = !badD && Math.abs(dNum - was.d) > 0.0001;
  // Mitarbeiter: Rabatt über 20 % nur durch Leitung (Regel des Servers) – gleich im Feld zeigen statt Fehlermeldung nach dem Speichern
  const staffD = dChanged && dNum > 20 && !can('manager');
  // Verspätung nur senken (0 bis gebuchter Betrag) – Unlesbares sperrt Speichern statt still 0 zu werden
  const showLate = lateWas > 0;
  const lNum = round2(parseNum(late));
  const badL = showLate && (!/^[\d\s.,€]*$/.test(String(late)) || lNum < 0 || lNum > lateWas + 0.009);
  const save = () => {
    if (badD || staffD || badL) return;
    const body = {};
    if (dChanged) body.discount_percent = dNum;
    if (ins !== was.ins) body.insurance = ins;
    if (notes !== was.notes) body.notes = notes;
    if (showLate && Math.abs(lNum - lateWas) > 0.009) body.late_fee = lNum;
    if (!Object.keys(body).length) return onClose();
    onSave(body);
  };
  const warn = badD ? 'Rabatt nur 0–100 %' : staffD ? 'Rabatt über 20 % nur durch Leitung' : badL ? `Verspätung nur 0 bis ${fmtMoney(lateWas)}` : '';
  return (
    <Modal open={open} onClose={onClose} title="Vertrag anpassen" width={520}
      footer={<>{warn && <span className="foot-note warn">{warn}</span>}<div className="grow" /><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={badD || staffD || badL} onClick={save}>Speichern</Button></>}>
      <form className="form-grid g2" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
        <button type="submit" hidden />
        <Field label="Rabatt"><PercentInput autoFocus value={d} inputClassName={badD || staffD ? 'bad' : ''} aria-invalid={badD || staffD || undefined} onChange={setD} /></Field>
        {/* gleicher Schalter und gleiche Angabe wie in der Kasse des Verleihs */}
        <Field label="Bruchschutz">
          <span className="switch-row field-check">
            <span className="switch"><input type="checkbox" checked={ins} onChange={(e) => setIns(e.target.checked)} aria-label="Bruchschutz" /><i /></span>
            <span>{fmtPct(settings.insurance_percent)} % vom Mietpreis</span>
          </span>
        </Field>
        {showLate && (
          <Field label="Verspätung" hint={`gebucht ${fmtMoney(lateWas)} · 0 = erlassen`}>
            <MoneyInput value={late} ariaLabel="Verspätung" inputClassName={badL ? 'bad' : ''} onChange={setLate} />
          </Field>
        )}
        <Field label="Notiz zum Vertrag" span={2}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}
