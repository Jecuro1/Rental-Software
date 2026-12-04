import { useState } from 'react';
import { ShoppingBag, Minus, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { fmtMoney } from '../lib/format.js';
import { Card, ScanInput, Empty, useToast, beep } from '../components/ui.jsx';
import PaymentBox from '../components/PaymentBox.jsx';

export default function Shop() {
  const toast = useToast();
  const { data: products } = useApi('/products', null, ['products']);
  const [cart, setCart] = useState([]);
  const [busy, setBusy] = useState(false);

  const add = (p) => {
    setCart((c) => {
      const ex = c.find((x) => x.product_id === p.id);
      return ex ? c.map((x) => (x === ex ? { ...x, qty: x.qty + 1 } : x)) : [...c, { product_id: p.id, name: p.name, price: p.price, qty: 1 }];
    });
    beep();
  };
  const total = cart.reduce((s, l) => s + l.price * l.qty, 0);

  const pay = async ({ method }) => {
    setBusy(true);
    try {
      const r = await api.post('/sales', { lines: cart, method });
      toast(`Beleg ${r.receipt_no}: ${fmtMoney(r.total)} kassiert`);
      setCart([]);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Shop / Verkauf</h1>
          <p>Zubehör und Verbrauchsartikel verkaufen (Produkte unter Einstellungen pflegen).</p>
        </div>
      </div>
      <div className="pos">
        <div>
          <ScanInput
            onScan={(code) => {
              const p = products?.find((x) => x.barcode === code);
              if (p) add(p);
              else toast.error(`Produkt ${code} unbekannt`);
            }}
            placeholder="Produkt-Barcode scannen …"
          />
          <div className="depot-grid mt-l" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
            {(products || []).filter((p) => p.active).map((p) => (
              <div key={p.id} className="slot" onClick={() => add(p)}>
                <b>{p.name}</b>
                <span className="strong">{fmtMoney(p.price)}</span>
                <span className={`small ${p.stock <= 3 ? 'red' : 'muted'}`}>Bestand {p.stock}</span>
              </div>
            ))}
          </div>
        </div>
        <Card title="Warenkorb" icon={ShoppingBag} className="summary">
          {!cart.length && <Empty title="Leer" />}
          {cart.map((l, i) => (
            <div key={l.product_id} className="row gap" style={{ padding: '6px 0' }}>
              <span className="grow">{l.name}</span>
              <button className="icon-btn" onClick={() => setCart(cart.map((x, k) => (k === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}><Minus size={14} /></button>
              <b>{l.qty}</b>
              <button className="icon-btn" onClick={() => setCart(cart.map((x, k) => (k === i ? { ...x, qty: x.qty + 1 } : x)))}><Plus size={14} /></button>
              <span style={{ width: 80, textAlign: 'right' }}>{fmtMoney(l.price * l.qty)}</span>
              <button className="icon-btn" onClick={() => setCart(cart.filter((_, k) => k !== i))}><Trash2 size={14} /></button>
            </div>
          ))}
          <div className="sum-total"><span>Summe</span><b>{fmtMoney(total)}</b></div>
          {cart.length > 0 && <PaymentBox due={Math.round(total * 100) / 100} busy={busy} onPay={pay} />}
        </Card>
      </div>
    </>
  );
}
