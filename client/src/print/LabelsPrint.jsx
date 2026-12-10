import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { articleLabel, customerName } from '../lib/format.js';
import { Barcode, Button, Spinner } from '../components/ui.jsx';

/** als Druckfenster geöffnet: drucken und danach schließen, damit das Hauptfenster (Scanfeld) den Fokus zurückbekommt */
function useAutoPrint(ready) {
  useEffect(() => {
    if (!ready) return;
    const done = () => setTimeout(() => window.close(), 150);
    if (window.opener) window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [ready]);
}

/** Kunden-Etikett 50 × 25 mm (?kunde=<id>, MENUE-SPEC §10 B15): Name und Kundennummer als Barcode (scanbar an der Theke) */
function CustomerLabel({ id }) {
  const { data: c, error } = useApi(`/customers/${id}`);
  useAutoPrint(!!c);
  if (error) return <div style={{ padding: 20 }}>Kunde nicht gefunden</div>;
  if (!c) return <Spinner />;
  return (
    <div style={{ padding: 20 }}>
      <div className="no-print row between mb">
        <span>Etikett Kunde</span>
        <Button variant="primary" icon={Printer} onClick={() => window.print()}>Drucken</Button>
      </div>
      <style>{'@page { size: 50mm 25mm; margin: 0; }'}</style>
      <div className="label-cell label-cust">
        <div className="label-name">{customerName(c)}</div>
        <Barcode value={c.customer_no} height={34} width={1.3} fontSize={11} />
      </div>
    </div>
  );
}

/** Barcode-Etiketten (A4-Bogen 3-spaltig oder Etikettendrucker); ?kunde=<id> = ein Kunden-Etikett */
export default function LabelsPrint() {
  const [params] = useSearchParams();
  const kunde = params.get('kunde');
  return kunde ? <CustomerLabel id={kunde} /> : <ArticleLabels ids={(params.get('ids') || '').split(',').map(Number)} />;
}

function ArticleLabels({ ids }) {
  const { data } = useApi('/articles', { all: 1, limit: 5000 });
  const list = (data || []).filter((a) => ids.includes(a.id));
  useAutoPrint(list.length > 0);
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
