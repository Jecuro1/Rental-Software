import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, Wrench, FileText, X, CheckCheck, ScanLine } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDateTime, fmtTime, customerName, articleLabel, STATUS } from '../lib/format.js';
import { Input, ScanInput, beep, useToast, PayMethodPicker, Segmented, Kbd, Avatar } from '../components/ui.jsx';

const today = () => new Date().toLocaleDateString('sv-SE');
const isOver = (r) => new Date(r.end_at.replace(' ', 'T')) < new Date();


export default function Returns() {
  const toast = useToast();
  const nav = useNavigate();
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
          toast(`${list.length} Verträge gefunden – bitte links wählen`);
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

  /* ---------- Liste links ---------- */
  const lists = useMemo(() => {
    const all = (openList || []).slice().sort((a, b) => a.end_at.localeCompare(b.end_at));
    const t = today();
    return {
      due: all.filter((r) => r.end_at.slice(0, 10) === t || isOver(r)),
      overdue: all.filter(isOver),
      all,
    };
  }, [openList]);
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

  /* ---------- Vertrag rechts ---------- */
  const items = rental?.items || [];
  const open = items.filter((i) => !i.returned_at);
  const back = items.length - open.length;
  const allBack = !!rental && open.length === 0;
  const due = rental ? Math.max(0, rental.balance) : 0;
  const refund = !!rental && rental.balance < -0.009 && rental.status !== 'cancelled';
  const depositOpen = !!rental && rental.deposit > 0 && !rental.deposit_returned;
  const finished = rental && allBack && due <= 0.009 && !refund && !depositOpen;
  const change = method === 'bar' && given ? Number(given) - due : null;
  // Artikel nach Personen gruppiert (Reihenfolge wie im Vertrag)
  const groups = useMemo(() => {
    if (!rental) return [];
    const g = (rental.persons || []).map((p) => [p.id, p.name || 'Person', items.filter((i) => i.person_id === p.id)]);
    const rest = items.filter((i) => !(rental.persons || []).some((p) => p.id === i.person_id));
    if (rest.length) g.push([0, 'Weitere Artikel', rest]);
    return g.filter(([, , l]) => l.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rental]);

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

  return (
    <div className={`theke ret ${rental ? 'rental' : 'ret-idle'}`}>
      {!rental ? (
        <div className="home ret-home">
          <div className="home-hero">
            <div className="home-date">Artikel scannen – der Vertrag öffnet sich, der Artikel ist sofort zurückgebucht.</div>
            <h1 className="home-title">Rückgabe</h1>
            <form className={`uni ${damage.on ? 'dmg' : ''}`} onSubmit={(e) => { e.preventDefault(); const code = q.trim(); if (!code) return; setQ(''); onScan(code); }} role="search">
              <ScanLine size={24} strokeWidth={2} className="uni-ico" />
              <input
                ref={scanRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className="searchbox-like"
                placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : 'Artikel scannen – oder Vertrag, Name, Telefon'}
                aria-label="Artikel scannen oder Vertrag suchen"
              />
              {q ? <button type="button" className="uni-clear" onClick={() => setQ('')}>Leeren</button> : <Kbd>Enter</Kbd>}
            </form>
            <DamageBar damage={damage} setDamage={setDamage} toggle={toggleDamage} />
          </div>

          <section className="surface lst ret-list">
            <header className="lst-head">
              <h2>Offene Verträge</h2>
              <Segmented value={filter} onChange={setFilter} items={[['due', 'Heute fällig', lists.due.length], ['overdue', 'Überfällig', lists.overdue.length, 'red'], ['all', 'Alle', lists.all.length]]} />
            </header>
            <div className="lst-body">
              {rows.map((r) => {
                const over = isOver(r);
                const bal = r.total - r.paid;
                return (
                  <button type="button" key={r.id} className="lrow" onClick={() => loadRental(r.id)}>
                    <Avatar name={customerName(r)} size={38} />
                    <span className="lrow-main"><b>{customerName(r)}</b><span>{r.contract_no}{r.hotel ? ` · ${r.hotel}` : ''}{r.phone ? ` · ${r.phone}` : ''}</span></span>
                    <span className="lrow-col">{r.items_out} von {r.items} offen</span>
                    <span className={`lrow-col ${bal > 0.009 ? 'danger strong' : 'dim'}`}>{bal > 0.009 ? `${fmtMoney(bal)} offen` : 'bezahlt'}</span>
                    <span className={`lrow-time ${over ? 'danger' : ''}`}>{r.end_at.slice(0, 10) === today() ? `heute ${fmtTime(r.end_at)}` : fmtDateTime(r.end_at)}</span>
                  </button>
                );
              })}
              {!rows.length && (
                <div className="lst-empty">{q ? `Keine offenen Verträge zu „${q}“` : filter === 'due' ? 'Heute ist nichts mehr fällig' : filter === 'overdue' ? 'Nichts überfällig' : 'Nichts verliehen'}</div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <>
          <div className="r-main">
            <header className="cbar surface">
              <div className="cbar-who">
                <Avatar name={customerName(rental.customer)} size={46} />
                <div className="cbar-txt">
                  <div className="cbar-name">
                    <b>{customerName(rental.customer)}</b>
                    <span className="sr-no">{rental.contract_no}</span>
                    {rental.overdue ? <span className="pill danger">überfällig</span> : <StatusPill status={rental.status} />}
                  </div>
                  <div className="cbar-meta">
                    {[rental.customer?.phone, rental.customer?.hotel, `${rental.persons?.length || 0} ${rental.persons?.length === 1 ? 'Person' : 'Personen'}`].filter(Boolean).join('  ·  ')}
                  </div>
                  {rental.notes && <div className="cbar-note"><AlertTriangle size={14} /> {rental.notes}</div>}
                </div>
              </div>
              <div className="period ret-period">
                <div className="period-static">
                  <span className="pb-l">Ausgabe {fmtDateTime(rental.start_at)}</span>
                  <span className={`pb-v ${rental.overdue ? 'danger' : ''}`}>Rückgabe bis {fmtDateTime(rental.end_at)} · {rental.days} {rental.days === 1 ? 'Tag' : 'Tage'}</span>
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
                  <button type="button" className="btn btn-soft" disabled={busy} onClick={returnAll} title={`Alle ${open.length} offenen Artikel zurücknehmen (F10)`}>
                    <CheckCheck size={16} /> Alle zurück <kbd className="kbd">F10</kbd>
                  </button>
                )}
              </div>

              <div className="cart-body">
                {groups.map(([pid, name, list]) => (
                  <section className="psec static" key={pid}>
                    <header className="psec-head">
                      <span className="psec-title">{name}</span>
                      <span className="psec-meta">{list.filter((i) => i.returned_at).length} von {list.length} zurück</span>
                    </header>
                    <div className="psec-items">
                      {list.map((i) => (
                        <div key={i.id} className={`item ret-item ${i.returned_at ? 'done' : ''} ${flash === i.id ? 'flash' : ''}`}>
                          <span className={`ret-check ${i.returned_at ? 'on' : ''}`}><Check size={14} strokeWidth={3} /></span>
                          <span className="it-cat"><i style={{ background: i.category_color }} />{i.category_name}</span>
                          <span className="it-art">{articleLabel(i)}{i.damage_note && <span className="pill warn"><Wrench size={12} /> {i.damage_note}</span>}</span>
                          <span className="it-code">{i.barcode}</span>
                          <span className="it-act">
                            {i.returned_at ? <span className="ok-txt">zurück {fmtTime(i.returned_at)}</span> : <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => returnOne(i.barcode)}>Zurück</button>}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </section>
          </div>

          <aside className="checkout surface">
            <div className="co-top">
              <span className="co-label">{refund ? 'Guthaben Kunde' : 'Saldo offen'}</span>
              <div className={`co-amount ${due > 0.009 || refund ? '' : 'zero'}`}>{fmtMoney(refund ? -rental.balance : due)}</div>
              <span className={`co-meta ${finished ? 'ok' : ''}`}>{finished ? 'Erledigt – alles zurück und bezahlt' : due > 0.009 ? 'bei Rückgabe zu kassieren' : refund ? 'an den Kunden auszuzahlen' : 'alles bezahlt'}</span>
            </div>

            <div className="co-body">
              <div className="co-rows">
                <div className="co-row"><span>Miete</span><b>{fmtMoney(rental.subtotal)}</b></div>
                {rental.discount_amount > 0 && <div className="co-row"><span>Rabatt {rental.discount_percent} %</span><b>− {fmtMoney(rental.discount_amount)}</b></div>}
                {rental.insurance_fee > 0 && <div className="co-row"><span>Bruchschutz</span><b>{fmtMoney(rental.insurance_fee)}</b></div>}
                {rental.late_fee > 0 && <div className="co-row warn"><span>Verspätung</span><b>{fmtMoney(rental.late_fee)}</b></div>}
                {rental.damage_fee > 0 && <div className="co-row warn"><span>Schäden</span><b>{fmtMoney(rental.damage_fee)}</b></div>}
                <div className="co-row total"><span>Gesamt</span><b>{fmtMoney(rental.total)}</b></div>
                <div className="co-row"><span>Bezahlt</span><b className="ok">{fmtMoney(rental.paid)}</b></div>
              </div>

              {(due > 0.009 || refund) && (
                <div className="co-sec">
                  <div className="co-sec-l">Zahlart</div>
                  <PayMethodPicker value={method} onChange={setMethod} />
                  {method === 'bar' && due > 0.009 && (
                    <>
                      <label className="co-field"><span>Gegeben</span><span className="money-in"><i>€</i><Input type="number" value={given} onChange={(e) => setGiven(e.target.value)} /></span></label>
                      <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
                    </>
                  )}
                </div>
              )}

              {rental.deposit > 0 && (
                <div className="co-sec">
                  <div className="dep-line">
                    <div>
                      <span className="co-sec-l">Kaution {rental.deposit_type ? `· ${rental.deposit_type}` : ''}</span>
                      <b>{fmtMoney(rental.deposit)}</b>
                      {rental.deposit_returned ? <span className="pill ok">zurückgegeben</span> : null}
                    </div>
                    {depositOpen && (
                      <button type="button" className="btn btn-soft" disabled={!allBack || busy} onClick={depositBack} title={allBack ? 'Kaution zurückgeben (F11)' : 'Erst wenn alle Artikel zurück sind'}>
                        Kaution zurück <kbd className="kbd">F11</kbd>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="co-foot">
              {due > 0.009 ? (
                <button type="button" className="btn-cta" disabled={busy} onClick={pay}><span>{fmtMoney(due)} kassieren</span><kbd>F9</kbd></button>
              ) : refund ? (
                <button type="button" className="btn-cta" disabled={busy} onClick={payBack}><span>{fmtMoney(-rental.balance)} erstatten</span><kbd>F9</kbd></button>
              ) : allBack ? (
                <button type="button" className="btn-cta" onClick={reset}><span>Nächster Kunde</span><kbd>F12</kbd></button>
              ) : null}
              {!(allBack && due <= 0.009 && !refund) && <button type="button" className="link-quiet" onClick={reset}>Nächster Kunde <kbd>F12</kbd></button>}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

function StatusPill({ status }) {
  const [label] = STATUS[status] || [status];
  return <span className={`pill ${status === 'closed' ? 'ok' : status === 'partial' ? 'warn' : 'accent'}`}>{label}</span>;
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
