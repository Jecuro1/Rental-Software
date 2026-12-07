import { useEffect, useRef, useState } from 'react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { articleLabel, condWarn } from '../lib/format.js';
import { Modal, Select, Input, Field, CategoryChip, Empty, Spinner } from './ui.jsx';

/**
 * Verfügbare Artikel ohne Barcode auswählen (gefiltert nach Kategorie, Länge, Größe).
 * Tastatur: ↑/↓ (Bild ↑/↓ je 10) wählen die Zeile, Enter übernimmt – direkt aus Suche oder Längenfeld; die erste Zeile ist vorgewählt.
 * Suche: Marke, Modell, Größe, Barcode (Server) UND Kategoriename („Helm“, „Tourenski“) – ohne Kategorie oben werden die
 * freien Artikel passender Kategorien dazugemischt; das Kategorie-Feld springt dabei nicht um („Head“ ≠ Helm, „Lange“ ≠ Langlaufski).
 * forName: Person, für die gebucht wird (Titel „Artikel für Lena“).
 */
export default function ArticlePicker({ open, onClose, onPick, categoryId, length, exclude = [], forName }) {
  const [cat, setCat] = useState(categoryId || '');
  const [q, setQ] = useState('');
  const [len, setLen] = useState(length || '');
  const [sel, setSel] = useState(0);
  const tableRef = useRef(null);
  const dq = useDebounced(q);
  useEffect(() => {
    if (open) {
      setCat(categoryId || '');
      setLen(length || '');
      setQ('');
    }
  }, [open, categoryId, length]);
  useEffect(() => setSel(0), [open, cat, dq, len]);
  const { data: cats } = useApi(open ? '/categories' : null);
  const { data, loading } = useApi(open ? '/articles' : null, { status: 'available', category_id: cat, q: dq, length: len, limit: 200 }, ['articles']);
  // Kategorien, deren Name den Suchtext enthält (ab 3 Zeichen, nur ohne gewählte Kategorie)
  const qn = dq.trim().toLowerCase();
  const catHits = !cat && qn.length >= 3 ? (cats || []).filter((c) => c.available && c.name.toLowerCase().includes(qn)) : [];
  const hitIds = catHits.map((c) => c.id);
  const byCat = useApi(open && catHits.length ? '/articles' : null, { status: 'available', category_id: catHits.length === 1 ? catHits[0].id : '', length: len, limit: catHits.length === 1 ? 300 : 2000 }, ['articles']);
  const catLoading = catHits.length > 0 && byCat.loading;
  const order = (a) => (cats || []).findIndex((c) => c.id === a.category_id);
  const merged = [...(data || [])];
  if (catHits.length) {
    const have = new Set(merged.map((a) => a.id));
    for (const a of byCat.data || []) if (hitIds.includes(a.category_id) && !have.has(a.id)) merged.push(a);
    merged.sort((a, b) => order(a) - order(b) || String(a.brand || '').localeCompare(String(b.brand || '')) || (a.length_cm || 0) - (b.length_cm || 0) || String(a.barcode).localeCompare(String(b.barcode)));
  }
  const list = merged.filter((a) => !exclude.includes(a.id));
  const cur = Math.min(sel, Math.max(0, list.length - 1));

  const onKey = (e) => {
    if (e.target.tagName !== 'INPUT') return; // Kategorie-Auswahl behält ihre eigenen Pfeiltasten
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (step) {
      e.preventDefault();
      setSel(Math.max(0, Math.min(list.length - 1, cur + step)));
      setTimeout(() => tableRef.current?.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' }), 0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // erst übernehmen, wenn die Liste zur Eingabe passt – sonst träfe ein schnelles Enter einen veralteten Treffer
      if (q === dq && !loading && !catLoading && list[cur]) onPick(list[cur]);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={forName ? `Artikel für ${forName}` : 'Artikel auswählen'} width={760}>
      <div className="row gap mb" onKeyDown={onKey}>
        <Field label="Kategorie" className="grow">
          <Select placeholder="Alle Kategorien" value={cat} onChange={(e) => setCat(e.target.value)} options={(cats || []).map((c) => [c.id, `${c.name} (${c.available} frei)`])} />
        </Field>
        <Field label="Länge ±5 cm">
          <Input type="number" value={len} onChange={(e) => setLen(e.target.value)} style={{ width: 110 }} />
        </Field>
        <Field label="Suche (Marke, Kategorie, Größe …)" className="grow">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
      </div>
      {(loading && !data) || (catLoading && !byCat.data) ? (
        <Spinner />
      ) : !list.length ? (
        dq.trim() ? (
          <Empty title={`Kein freier Artikel zu „${dq.trim()}“`}>Gesucht wird in Marke, Modell, Größe, Barcode und Kategorie{cat ? ' der gewählten Kategorie' : ''} – oder oben eine Kategorie wählen.</Empty>
        ) : (
          <Empty title={cat ? 'In dieser Kategorie ist nichts frei' : 'Keine passenden Artikel verfügbar'} />
        )
      ) : (
        <>
          <div className="table-wrap" style={{ maxHeight: 420 }} ref={tableRef}>
            <table className="table">
              <thead>
                <tr><th>Barcode</th><th>Kategorie</th><th>Artikel</th></tr>
              </thead>
              <tbody>
                {list.map((a, i) => (
                  <tr key={a.id} className={`clickable ${i === cur ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => onPick(a)}>
                    <td className="mono">{a.barcode}</td>
                    <td><CategoryChip name={a.category_name} color={a.category_color} /></td>
                    {/* Zustand nur als Ausnahme (bernstein) – „gut“ in jeder Zeile sagte nichts */}
                    <td>{articleLabel(a)}{condWarn(a) && <span className="amber"> · {a.condition}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small mt">↑↓ wählen · Enter übernimmt</p>
        </>
      )}
    </Modal>
  );
}
