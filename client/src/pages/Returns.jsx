import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, FileText, X, CheckCheck, ScanLine, Undo2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtTime, customerName } from '../lib/format.js';
import { toDate, isoDay, dayDiff, dayWord, since, until, dayTime, stamp, dueText, useNow } from '../lib/when.js';
import { Input, ScanInput, beep, useToast, PayMethodPicker, Segmented, Kbd, Avatar } from '../components/ui.jsx';
import TodayRow, { intoRows, rowKeys } from '../components/TodayRow.jsx';
import ItemLine, { groupByPerson } from '../components/ItemLine.jsx';
import { MoneyRows, DepositInfo, PaymentList, hasDeposit, depositType } from '../components/RentalMoney.jsx';

export default function Returns() {
  const toast = useToast();
  const nav = useNavigate();
  const now = useNow();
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
  const handled = useRef('');
  useEffect(() => {
    const id = params.get('vertrag');
    const scan = params.get('scan');
    if (!id && !scan) return;
    const key = `${id}|${scan}`;
    setParams({}, { replace: true });
    if (handled.current === key) return;
    handled.current = key;
    // von der Theke gescannt: Artikel gleich zurückbuchen – der Vertrag kommt mit der Antwort
    if (scan) {
      returnBarcode(scan)
        .then(() => toast(`${scan} zurückgenommen`))
        .catch((e) => {
          toast.error(e);
          if (id) loadRental(id);
        });
    } else loadRental(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // zuletzt zurückgebuchte Zeile in den sichtbaren Bereich holen (lange Familienverträge)
  useEffect(() => {
    if (flash) document.querySelector(`[data-il="${flash}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [flash]);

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
          toast(`${list.length} Verträge gefunden – bitte unten wählen`);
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

  /* ---------- offene Verträge (Startzustand) ---------- */
  const lists = useMemo(() => {
    const all = (openList || []).slice().sort((a, b) => a.end_at.localeCompare(b.end_at) || String(a.contract_no).localeCompare(String(b.contract_no)));
    const t = isoDay(now);
    const over = (r) => toDate(r.end_at) < now;
    return { due: all.filter((r) => r.end_at.slice(0, 10) === t || over(r)), overdue: all.filter(over), all };
  }, [openList, now]);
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
  const itemsOut = lists.all.reduce((t, r) => t + r.items_out, 0);

  /* ---------- Vertrag ---------- */
  const items = rental?.items || [];
  const open = items.filter((i) => !i.returned_at);
  const back = items.length - open.length;
  const allBack = !!rental && open.length === 0;
  const due = rental ? Math.max(0, rental.balance) : 0;
  const refund = !!rental && rental.balance < -0.009 && rental.status !== 'cancelled';
  const depositOpen = hasDeposit(rental) && !rental.deposit_returned;
  // genau EIN nächster Schritt ist betont: kassieren / erstatten → Kaution → nächster Kunde
  const next = !rental ? null : due > 0.009 ? 'pay' : refund ? 'refund' : allBack && depositOpen ? 'deposit' : allBack ? 'done' : null;
  const change = method === 'bar' && given ? Number(given) - due : null;
  const groups = useMemo(() => groupByPerson(rental), [rental]);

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

  /** ↓ aus dem leeren Feld in die Liste, Esc leert das Feld */
  const onFieldKey = (e) => {
    if (intoRows(e)) return;
    if (e.key === 'Escape' && q) {
      e.preventDefault();
      setQ('');
    }
  };

  if (!rental) {
    const dateLine = now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
    return (
      <div className="theke">
        <div className="home">
          <div className="home-hero">
            <div className="home-date">
              {dateLine}
              {openList ? <> · <span>{lists.due.length} heute fällig</span>{lists.overdue.length ? <> · <span>{lists.overdue.length} überfällig</span></> : null}</> : null}
            </div>
            <h1 className="home-title">Rückgabe</h1>
            <form className={`uni ${damage.on ? 'dmg' : ''}`} onSubmit={(e) => { e.preventDefault(); const code = q.trim(); if (!code) return; setQ(''); onScan(code); }} role="search">
              <ScanLine size={24} strokeWidth={2} className="uni-ico" />
              <input
                ref={scanRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onFieldKey}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : 'Artikel scannen – oder Vertrag, Name, Telefon'}
                title="Ein gescannter Artikel wird sofort zurückgebucht, der Vertrag öffnet sich"
                aria-label="Artikel scannen oder Vertrag suchen"
              />
              {q ? <button type="button" className="uni-clear" onClick={() => setQ('')}>Leeren</button> : <Kbd>Enter</Kbd>}
            </form>
            <DamageBar damage={damage} setDamage={setDamage} toggle={toggleDamage} />
          </div>

          <section className="today surface">
            <header className="td-head">
              <h2>Offene Verträge <span>· {q.trim() ? `Treffer für „${q.trim()}“` : `${itemsOut} Artikel unterwegs`}</span></h2>
              <Segmented value={filter} onChange={setFilter} items={[['due', 'Heute fällig', lists.due.length], ['overdue', 'Überfällig', lists.overdue.length, 'red'], ['all', 'Alle', lists.all.length]]} />
            </header>
            <div className="td-body scroll-fade" onKeyDown={(e) => rowKeys(e, () => scanRef.current?.focus())}>
              {rows.map((r) => <TodayRow key={r.id} {...openRow(r, now)} go={() => loadRental(r.id)} />)}
              {openList && !rows.length && (
                <div className="td-empty">
                  <span className="td-ok"><Check size={18} strokeWidth={2.4} /></span>
                  <span>
                    <b>{q.trim() ? `Keine offenen Verträge zu „${q.trim()}“` : filter === 'due' ? 'Heute ist nichts mehr fällig' : filter === 'overdue' ? 'Nichts überfällig' : 'Nichts verliehen'}</b>
                    Artikel einfach scannen – der passende Vertrag öffnet sich.
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  const late = !allBack && toDate(rental.end_at) < now;
  const persons = rental.persons?.length || 0;
  // Zuschläge nur benennen – Beträge stehen darunter in der Abrechnung
  const extra = [rental.late_fee > 0 && 'Verspätung', rental.damage_fee > 0 && 'Schaden'].filter(Boolean).join(' und ');
  const extraOnly = due <= (rental.late_fee || 0) + (rental.damage_fee || 0) + 0.009;

  return (
    <div className="theke rental">
      <div className="r-main">
        <header className="cbar surface">
          <div className="cbar-who">
            <Avatar name={customerName(rental.customer)} size={44} />
            <div className="cbar-name">
              <b title={customerName(rental.customer)}>{customerName(rental.customer)}</b>
              <span className="sr-no">{rental.contract_no}</span>
            </div>
            <div className="cbar-meta">
              {[rental.customer?.phone, rental.customer?.hotel, persons > 1 ? `${persons} Personen` : null].filter(Boolean).join('  ·  ') || 'keine Kontaktdaten'}
            </div>
            {rental.notes && <div className="cbar-note" title={rental.notes}><AlertTriangle size={14} /> <span>{rental.notes}</span></div>}
          </div>
          <div className="period">
            <div className="period-static">
              <span className="pb-l">Ausgabe {dayTime(rental.start_at, now)} · {rental.days} {rental.days === 1 ? 'Tag' : 'Tage'}</span>
              <span className={`pb-v ${allBack ? 'ok' : late ? 'danger' : ''}`}>
                {allBack ? `alles zurück${rental.closed_at ? ` · ${stamp(rental.closed_at, now)}` : ''}` : dueText(rental.end_at, now)}
              </span>
            </div>
            <button type="button" className="btn btn-soft" onClick={() => nav(`/vertraege/${rental.id}`)} title="Vertrag öffnen"><FileText size={16} /> Vertrag</button>
            <button type="button" className="icon-btn soft" onClick={reset} title="Schließen – nächster Kunde (Esc)"><X size={20} /></button>
          </div>
        </header>

        <section className="cart surface">
          <div className="cart-scan">
            <ScanInput ref={scanRef} big onScan={onScan} placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : 'Nächsten Artikel scannen'} />
            <button type="button" className={`btn btn-soft btn-lg ${damage.on ? 'on-warn' : ''}`} onClick={toggleDamage} title="Nächsten Artikel als beschädigt erfassen">
              <AlertTriangle size={16} /> {damage.on ? 'Schaden: an' : 'Schaden'}
            </button>
          </div>
          {damage.on && <DamageBar damage={damage} setDamage={setDamage} inline />}

          <div className="ret-progress">
            <div className="rp-txt"><b>{back} von {items.length}</b> zurück</div>
            <div className="rp-bar"><i style={{ width: `${items.length ? (back / items.length) * 100 : 0}%` }} /></div>
            {open.length > 0 && (
              <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={returnAll} title={`Alle ${open.length} offenen Artikel zurücknehmen (F10)`}>
                <CheckCheck size={16} /> Alle zurück <kbd className="kbd">F10</kbd>
              </button>
            )}
          </div>

          <div className="cart-body ig-list scroll-fade fade-b">
            {groups.map((g) => {
              const n = g.items.filter((i) => i.returned_at).length;
              return (
                <section className="ig" key={g.id}>
                  <header className="ig-head">
                    <span className="ig-name">{g.name}</span>
                    <span className={`ig-meta ${n === g.items.length ? 'ok' : ''}`}>{n === g.items.length ? 'alles zurück' : `${n} von ${g.items.length} zurück`}</span>
                  </header>
                  {g.items.map((i) => <ItemLine key={i.id} it={i} now={now} busy={busy} flash={flash === i.id} onReturn={(x) => returnOne(x.barcode)} />)}
                </section>
              );
            })}
          </div>
        </section>
      </div>

      <aside className="checkout surface">
        <div className="co-top">
          <span className={`co-label ${next === 'done' ? 'ok' : ''}`}>{next === 'done' ? <><Check size={16} strokeWidth={2.6} /> Erledigt</> : refund ? 'Guthaben Kunde' : due > 0.009 ? 'Saldo offen' : 'Saldo'}</span>
          <div className={`co-amount ${due > 0.009 || refund ? '' : 'zero'}`}>{fmtMoney(refund ? -rental.balance : due)}</div>
          <span className={`co-meta ${next === 'done' ? 'ok' : ''}`}>
            {next === 'done' ? 'Alles zurück und bezahlt'
              : due > 0.009 ? (!extra ? 'bei Rückgabe zu kassieren' : extraOnly ? `Nachzahlung für ${extra}` : `inkl. ${extra}`)
              : refund ? 'an den Kunden auszuzahlen'
              : 'alles bezahlt'}
          </span>
        </div>

        <div className="co-body scroll-fade">
          <MoneyRows r={rental} />

          {(due > 0.009 || refund) && (
            <div className="co-sec">
              <div className="co-sec-l">{refund ? 'Erstattung' : extra ? 'Nachzahlung' : 'Zahlung'} · Zahlart</div>
              <PayMethodPicker value={method} onChange={setMethod} />
              {method === 'bar' && due > 0.009 && (
                <>
                  <label className="co-field"><span>Gegeben</span><span className="money-in"><i>€</i><Input type="number" value={given} onChange={(e) => setGiven(e.target.value)} /></span></label>
                  <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
                </>
              )}
            </div>
          )}

          {hasDeposit(rental) && (
            <DepositInfo
              r={rental}
              note={!depositOpen ? null : !allBack ? 'Zurück, sobald alle Artikel da sind' : rental.deposit_type === 'bar' && rental.deposit > 0 ? `${fmtMoney(rental.deposit)} bar auszahlen` : `${depositType(rental) || 'Kaution'} aushändigen`}
            />
          )}

          <PaymentList payments={rental.payments} now={now} />
        </div>

        <div className="co-foot">
          {next === 'pay' && <button type="button" className="btn-cta" disabled={busy} onClick={pay}><span>{fmtMoney(due)} kassieren</span><kbd>F9</kbd></button>}
          {next === 'refund' && <button type="button" className="btn-cta" disabled={busy} onClick={payBack}><span>{fmtMoney(-rental.balance)} erstatten</span><kbd>F9</kbd></button>}
          {next === 'deposit' && <button type="button" className="btn-cta" disabled={busy} onClick={depositBack}><span>Kaution zurückgeben</span><kbd>F11</kbd></button>}
          {next === 'done' && <button type="button" className="btn-cta" onClick={reset}><span>Nächster Kunde</span><kbd>F12</kbd></button>}
          {!next && <div className="cta-reason">{open.length === 1 ? 'Noch 1 Artikel offen' : `Noch ${open.length} Artikel offen`} – scannen oder „Alle zurück“</div>}
          {next !== 'done' && <button type="button" className="btn btn-next" onClick={reset}>Nächster Kunde <kbd>F12</kbd></button>}
        </div>
      </aside>
    </div>
  );
}

/** offener Vertrag als Zeile der Tagesliste (gleiche Sprache wie „Heute“ auf der Theke) */
function openRow(r, now) {
  const at = toDate(r.end_at);
  const late = at < now;
  const d = dayDiff(now, at);
  const bal = r.total - r.paid;
  return {
    tone: late ? 'danger' : '',
    time: fmtTime(r.end_at),
    when: d === 0 && late ? 'überfällig' : dayWord(at, now),
    name: customerName(r),
    kind: late ? `Rückgabe überfällig ${since(at, now)}` : `Rückgabe ${until(at, now)}`,
    detail: [r.contract_no, r.items_out < r.items ? `${r.items_out} von ${r.items} Artikeln offen` : `${r.items_out} Artikel offen`, bal > 0.009 && `${fmtMoney(bal)} offen`].filter(Boolean).join(' · '),
    phone: r.phone,
    hotel: r.hotel,
    action: 'Rücknehmen',
    icon: Undo2,
    label: `Rücknehmen ${r.contract_no}`
  };
}

/** Schaden erfassen: kurzer Hinweis + Felder, nur wenn eingeschaltet */
function DamageBar({ damage, setDamage, toggle, inline }) {
  if (!inline && !damage.on) {
    return (
      <div className="quick">
        <button type="button" className="quick-btn" onClick={toggle} title="Nächsten Artikel als beschädigt erfassen (F12)"><AlertTriangle size={17} /> Schaden erfassen <kbd className="kbd">F12</kbd></button>
      </div>
    );
  }
  return (
    <div className={`dmg-bar ${inline ? 'inline' : ''}`}>
      <AlertTriangle size={17} />
      <span className="dmg-t">Nächster Scan wird als Schaden erfasst</span>
      <Input placeholder="Was ist kaputt?" value={damage.note} onChange={(e) => setDamage({ ...damage, note: e.target.value })} />
      <span className="money-in dmg-fee"><i>€</i><Input type="number" placeholder="Gebühr" value={damage.fee} onChange={(e) => setDamage({ ...damage, fee: e.target.value })} /></span>
      {!inline && <button type="button" className="btn btn-soft" onClick={toggle}>Aus</button>}
    </div>
  );
}
