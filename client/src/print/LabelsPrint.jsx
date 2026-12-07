import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { articleLabel } from '../lib/format.js';
import { Barcode, Button, Spinner } from '../components/ui.jsx';

/** Barcode-Etiketten (A4-Bogen 3-spaltig oder Etikettendrucker) */
export default function LabelsPrint() {
  const [params] = useSearchParams();
  const ids = (params.get('ids') || '').split(',').map(Number);
  const { data } = useApi('/articles', { all: 1, limit: 5000 });
  const list = (data || []).filter((a) => ids.includes(a.id));
  useEffect(() => {
    if (!list.length) return;
    // als Druckfenster geöffnet: nach dem Druck schließen, damit das Hauptfenster (Scanfeld) den Fokus zurückbekommt
    const done = () => setTimeout(() => window.close(), 150);
    if (window.opener) window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [list.length]);
  if (!data) return <Spinner />;
  return (
    <div style={{ padding: 20 }}>
      <div className="no-print row between mb">
        <span>{list.length} Etiketten</span>
        <Button variant="primary" icon={Printer} onClick={() => window.print()}>Drucken</Button>
      </div>
      <div className="labels">
        {list.map((a) => (
          <div key={a.id} className="label-cell">
            <div style={{ fontSize: 10, fontWeight: 700 }}>{a.category_name}</div>
            <Barcode value={a.barcode} height={42} width={1.5} fontSize={12} />
            <div style={{ fontSize: 10 }}>{articleLabel(a)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
