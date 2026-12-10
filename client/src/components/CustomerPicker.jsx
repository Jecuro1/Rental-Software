import { useEffect, useRef, useState } from 'react';
import { UserPlus, Search, X, Pencil } from 'lucide-react';
import { api } from '../lib/api.js';
import { useDebounced } from '../lib/hooks.js';
import { customerName, fmtPct, openRentalsTag } from '../lib/format.js';
import { overdueByCustomer } from '../lib/overdue.js';
import { Button, Badge, useToast, useScanGuard } from './ui.jsx';
import CustomerModal from './CustomerModal.jsx';

/** Etikett offene/überfällige Verleihe wie in Strg+K: überfällig rot mit Punkt, offen grau */
const OpenTag = ({ t }) => (t ? <span title={t.title}>{t.over ? <Badge color="red" dot>{t.text}</Badge> : <Badge color="gray">{t.text}</Badge>}</span> : null);

/** Treffer eindeutig genug, um ohne Liste übernommen zu werden: genau einer, oder genau ein Name/eine Kundennummer passt exakt */
function sure(list, term) {
  if (list.length === 1) return list[0];
  const t = term.toLowerCase();
  const exact = list.filter((c) => customerName(c).toLowerCase() === t || String(c.customer_no || '').toLowerCase() === t);
  return exact.length === 1 ? exact[0] : null;
}

/**
 * Kunde suchen / anlegen – mit Tastatur bedienbar.
 * Enter nimmt nie eine veraltete Liste: passt die gezeigte Liste nicht zum getippten Begriff (schnell getippt, Kartenleser),
 * wird sofort gesucht – „Neuer Kunde“ nur, wenn es den Kunden wirklich nicht gibt.
 * onScan(code): ein Barcode-Scan ins Feld (Scanner-Folge + Enter, siehe useScanGuard) sucht keinen Kunden, sondern geht an die
 * Maske (Verleih nach „Wechseln“: Artikel in den Warenkorb) – das Feld behält, was vorher drinstand. Von Hand getippte
 * Ziffern (Telefon „0664…“) suchen wie bisher.
 */
export default function CustomerPicker({ value, onChange, autoFocus, onScan }) {
  const toast = useToast();
  const guard = useScanGuard();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 150);
  // Treffer immer mit dem Begriff, für den sie gelten
  const [found, setFound] = useState({ q: '', list: [] });
  const list = found.list;
  const [sel, setSel] = useState(0);
  const [modal, setModal] = useState(null);
  const [over, setOver] = useState({}); // überfällige Verleihe je Kunde (Etikett wie in Strg+K und im Band)
  const moved = useRef(false); // mit ↑/↓ bewusst eine gezeigte Zeile gewählt
  const busy = useRef(false);

  useEffect(() => {
    const t = dq.trim();
    if (!t) return setFound({ q: '', list: [] });
    let alive = true; // späte Antwort eines älteren Begriffs überschreibt nichts
    api.get('/customers', { q: t, limit: 8 }).then((l) => {
      if (!alive) return;
      setFound((f) => (f.q === t ? f : { q: t, list: l }));
      if (!moved.current) setSel(0);
      if (l.some((c) => c.open_rentals > 0)) overdueByCustomer().then((m) => alive && setOver(m));
    }, () => {});
    return () => {
      alive = false;
    };
  }, [dq]);

  if (value) {
    return (
      <div className="row gap" style={{ padding: '4px 0' }}>
        <div className="avatar" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
          {(value.first_name?.[0] || '') + (value.last_name?.[0] || '')}
        </div>
        <div className="grow">
          <div className="strong" style={{ fontSize: 15 }}>
            {customerName(value)} {value.blocked ? <Badge color="red">gesperrt</Badge> : null}
            {value.discount_percent > 0 && <Badge color="green">−{fmtPct(value.discount_percent)} % Stammrabatt</Badge>}
          </div>
          <div className="muted small">
            {[value.customer_no, value.phone, value.hotel, value.city].filter(Boolean).join(' · ')}
          </div>
          {value.notes && <div className="small amber">⚠ {value.notes}</div>}
        </div>
        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setModal(value)} />
        <Button size="sm" variant="ghost" icon={X} onClick={() => onChange(null)}>Wechseln</Button>
        <CustomerModal open={!!modal} customer={modal} onClose={() => setModal(null)} onSaved={onChange} />
      </div>
    );
  }

  const onKey = async (e) => {
    const hit = onScan ? guard(e) : null;
    if (hit) {
      e.preventDefault();
      setQ(hit.before);
      moved.current = false;
      onScan(hit.code);
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); moved.current = true; setSel((s) => Math.min(list.length - 1, s + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); moved.current = true; setSel((s) => Math.max(0, s - 1)); }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const t = q.trim();
    if (!t || busy.current) return;
    // Liste passt zum Begriff (oder Zeile bewusst gewählt) → wie gezeigt
    if (found.q === t || (moved.current && list[sel])) {
      if (list[sel]) onChange(list[sel]);
      else openNew();
      return;
    }
    // Liste ist noch vom vorigen Begriff → jetzt suchen, nichts blind übernehmen
    busy.current = true;
    try {
      const l = await api.get('/customers', { q: t, limit: 8 });
      setFound({ q: t, list: l });
      setSel(0);
      moved.current = false;
      const one = sure(l, t);
      if (one) onChange(one);
      else if (!l.length) openNew();
      // mehrere Treffer: Liste zeigen – zweites Enter übernimmt die markierte Zeile
    } catch (err) {
      toast.error(err);
    } finally {
      busy.current = false;
    }
  };

  const openNew = () => {
    const parts = q.trim().split(/\s+/);
    const last = parts.length > 1 ? parts.pop() : parts[0] || '';
    setModal({ first_name: parts.length && parts[0] !== last ? parts.join(' ') : '', last_name: last, country: 'AT', language: 'de', discount_percent: 0 });
  };

  return (
    <div style={{ position: 'relative' }}>
      <div className="row gap">
        <div className="scan grow" style={{ height: 40 }}>
          <Search size={17} />
          <input autoFocus={autoFocus} value={q} onChange={(e) => { setQ(e.target.value); moved.current = false; }} onKeyDown={onKey} placeholder="Name, Tel., Hotel …" aria-label="Kunde suchen" title="Kunde suchen: Name, Telefon, Hotel oder Kundennummer" />
        </div>
        <Button icon={UserPlus} onClick={openNew} style={{ height: 40 }}>Neuer Kunde</Button>
      </div>
      {list.length > 0 && (
        <div className="card cust-drop" style={{ position: 'absolute', left: 0, right: 0, top: 'calc(100% + 6px)', zIndex: 20, overflow: 'hidden', padding: 4 }}>
          {list.map((c, i) => (
            <div key={c.id} className="list-item clickable" style={{ borderRadius: 8, borderBottom: 'none', ...(i === sel ? { background: 'var(--sel)' } : null) }} onMouseEnter={() => setSel(i)} onClick={() => onChange(c)}>
              <div className="grow">
                <div className="strong">{customerName(c)} {c.blocked ? <Badge color="red">gesperrt</Badge> : null}</div>
                <div className="muted small">{[c.customer_no, c.phone, c.hotel, c.city].filter(Boolean).join(' · ')}</div>
              </div>
              <OpenTag t={openRentalsTag(c.open_rentals, over[c.id])} />
            </div>
          ))}
        </div>
      )}
      {q.trim() && found.q === q.trim() && !list.length && (
        <div className="muted small mt">Kein Kunde gefunden – <a href="#" onClick={(e) => { e.preventDefault(); openNew(); }}>„{q}“ neu anlegen</a> (Enter)</div>
      )}
      <CustomerModal open={!!modal} customer={modal} onClose={() => setModal(null)} onSaved={onChange} />
    </div>
  );
}
