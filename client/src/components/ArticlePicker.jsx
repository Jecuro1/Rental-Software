import { useEffect, useState } from 'react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { articleLabel } from '../lib/format.js';
import { Modal, Select, Input, Field, CategoryChip, Empty, Spinner } from './ui.jsx';

/** Verfügbare Artikel ohne Barcode auswählen (gefiltert nach Kategorie, Länge, Größe) */
export default function ArticlePicker({ open, onClose, onPick, categoryId, length, exclude = [] }) {
  const [cat, setCat] = useState(categoryId || '');
  const [q, setQ] = useState('');
  const [len, setLen] = useState(length || '');
  const dq = useDebounced(q);
  useEffect(() => {
    if (open) {
      setCat(categoryId || '');
      setLen(length || '');
      setQ('');
    }
  }, [open, categoryId, length]);
  const { data: cats } = useApi(open ? '/categories' : null);
  const { data, loading } = useApi(open ? '/articles' : null, { status: 'available', category_id: cat, q: dq, length: len, limit: 200 }, ['articles']);
  const list = (data || []).filter((a) => !exclude.includes(a.id));

  return (
    <Modal open={open} onClose={onClose} title="Artikel auswählen" width={760}>
      <div className="row gap mb">
        <Field label="Kategorie" className="grow">
          <Select placeholder="Alle Kategorien" value={cat} onChange={(e) => setCat(e.target.value)} options={(cats || []).map((c) => [c.id, `${c.name} (${c.available} frei)`])} />
        </Field>
        <Field label="Länge ±5 cm">
          <Input type="number" value={len} onChange={(e) => setLen(e.target.value)} style={{ width: 110 }} />
        </Field>
        <Field label="Suche (Marke, Größe …)" className="grow">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
      </div>
      {loading && !data ? (
        <Spinner />
      ) : !list.length ? (
        <Empty title="Keine passenden Artikel verfügbar" />
      ) : (
        <div className="table-wrap" style={{ maxHeight: 420 }}>
          <table className="table">
            <thead>
              <tr><th>Barcode</th><th>Kategorie</th><th>Artikel</th><th>Zustand</th></tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className="clickable" onClick={() => onPick(a)}>
                  <td className="mono">{a.barcode}</td>
                  <td><CategoryChip name={a.category_name} color={a.category_color} /></td>
                  <td>{articleLabel(a)}</td>
                  <td className="muted">{a.condition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
