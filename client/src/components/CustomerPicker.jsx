import { useEffect, useState } from 'react';
import { UserPlus, Search, X, Pencil } from 'lucide-react';
import { api } from '../lib/api.js';
import { useDebounced } from '../lib/hooks.js';
import { customerName } from '../lib/format.js';
import { Button, Badge } from './ui.jsx';
import CustomerModal from './CustomerModal.jsx';

/** Kunde suchen / anlegen – mit Tastatur bedienbar */
export default function CustomerPicker({ value, onChange, autoFocus }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 150);
  const [list, setList] = useState([]);
  const [sel, setSel] = useState(0);
  const [modal, setModal] = useState(null);

  useEffect(() => {
    if (!dq.trim()) return setList([]);
    api.get('/customers', { q: dq, limit: 8 }).then((l) => {
      setList(l);
      setSel(0);
    });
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
            {value.discount_percent > 0 && <Badge color="green">−{value.discount_percent}% Stammrabatt</Badge>}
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

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(list.length - 1, s + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (list[sel]) onChange(list[sel]);
      else if (q.trim()) openNew();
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
          <input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Kunde suchen: Name, Telefon, Hotel …" title="Name, Telefon, Hotel oder Kundennummer" />
        </div>
        <Button icon={UserPlus} onClick={openNew} style={{ height: 40 }}>Neuer Kunde</Button>
      </div>
      {list.length > 0 && (
        <div className="card" style={{ position: 'absolute', left: 0, right: 0, top: 'calc(100% + 6px)', zIndex: 20, boxShadow: 'var(--shadow-lg)', overflow: 'hidden', padding: 4 }}>
          {list.map((c, i) => (
            <div key={c.id} className="list-item clickable" style={{ borderRadius: 8, borderBottom: 'none', ...(i === sel ? { background: 'var(--sel)' } : null) }} onMouseEnter={() => setSel(i)} onClick={() => onChange(c)}>
              <div className="grow">
                <div className="strong">{customerName(c)} {c.blocked ? <Badge color="red">gesperrt</Badge> : null}</div>
                <div className="muted small">{[c.customer_no, c.phone, c.hotel, c.city].filter(Boolean).join(' · ')}</div>
              </div>
              {c.open_rentals > 0 && <Badge color="blue">{c.open_rentals} offen</Badge>}
            </div>
          ))}
        </div>
      )}
      {dq.trim() && !list.length && (
        <div className="muted small mt">Kein Kunde gefunden – <a href="#" onClick={(e) => { e.preventDefault(); openNew(); }}>„{q}“ neu anlegen</a> (Enter)</div>
      )}
      <CustomerModal open={!!modal} customer={modal} onClose={() => setModal(null)} onSaved={onChange} />
    </div>
  );
}
