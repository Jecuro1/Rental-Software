import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, User, FileText, Package, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { useDebounced } from '../lib/hooks.js';
import { customerName, articleLabel, fmtDate } from '../lib/format.js';

/** gleiche Namen wie Seitenleiste und Seitentitel; Taste wie in der Seitenleiste */
const ACTIONS = [
  ['Verleih', '/', 'F2'],
  ['Rückgabe', '/rueckgabe', 'F3'],
  ['Kunden', '/kunden', 'F4'],
  ['Reservierungen', '/reservierungen', 'F5'],
  ['Verträge', '/vertraege', 'F6'],
  ['Artikel', '/inventar', 'F7'],
  ['Kasse', '/kasse', 'F8'],
  ['Statistik', '/auswertungen'],
  ['Stammdaten', '/einstellungen']
];

/** Globale Suche (Strg+K): Kunden, Verträge, Artikel per Barcode, Funktionen */
export default function CommandPalette({ onClose }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 180);
  const [res, setRes] = useState({ customers: [], rentals: [], articles: [] });
  const [sel, setSel] = useState(0);

  useEffect(() => {
    if (dq.trim().length < 2) return setRes({ customers: [], rentals: [], articles: [] });
    Promise.all([
      api.get('/customers', { q: dq, limit: 6 }),
      api.get('/rentals', { q: dq, limit: 6 }),
      api.get('/articles', { q: dq, limit: 6, all: 1 })
    ]).then(([customers, rentals, articles]) => setRes({ customers, rentals, articles }));
  }, [dq]);

  const items = useMemo(() => {
    const out = [];
    const ql = q.toLowerCase();
    ACTIONS.filter(([l]) => !ql || l.toLowerCase().includes(ql)).forEach(([label, to, key]) =>
      out.push({ group: 'Funktionen', icon: ArrowRight, label, hint: key, go: () => nav(to) })
    );
    res.customers.forEach((c) =>
      out.push({ group: 'Kunden', icon: User, label: customerName(c), hint: [c.customer_no, c.phone, c.hotel].filter(Boolean).join(' · '), go: () => nav(`/kunden/${c.id}`) })
    );
    res.rentals.forEach((r) =>
      out.push({ group: 'Verträge', icon: FileText, label: `${r.contract_no} – ${customerName(r)}`, hint: `bis ${fmtDate(r.end_at)}`, go: () => nav(`/vertraege/${r.id}`) })
    );
    res.articles.forEach((a) =>
      out.push({ group: 'Artikel', icon: Package, label: `${a.barcode} · ${articleLabel(a)}`, hint: a.category_name, go: () => nav(`/inventar?id=${a.id}`) })
    );
    return out;
  }, [res, q, nav]);

  useEffect(() => setSel(0), [items.length]);

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    if (e.key === 'Enter' && items[sel]) { items[sel].go(); onClose(); }
    if (e.key === 'Escape') onClose();
  };

  let lastGroup = null;
  return (
    <div className="palette" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette-box">
        <div className="palette-input">
          <Search size={20} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Name, Telefon, Vertragsnr., Barcode oder Funktion …" />
        </div>
        <div className="palette-list">
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? <div className="palette-group">{it.group}</div> : null;
            lastGroup = it.group;
            const I = it.icon;
            return (
              <div key={i}>
                {head}
                <div className={`palette-item ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => { it.go(); onClose(); }}>
                  <I size={17} /> <span>{it.label}</span> {it.group === 'Funktionen' ? (it.hint ? <kbd className="kbd pal-key">{it.hint}</kbd> : null) : <span className="muted">{it.hint}</span>}
                </div>
              </div>
            );
          })}
          {!items.length && <div className="empty">Keine Treffer</div>}
        </div>
      </div>
    </div>
  );
}
