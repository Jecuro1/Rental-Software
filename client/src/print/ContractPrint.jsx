import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtPct, fmtDin, fmtDateTime, customerName, articleLabel, numText, SKIER_TYPES } from '../lib/format.js';
import { Barcode, Button, Spinner } from '../components/ui.jsx';
import { DEFAULT_SKIER_TYPE } from '../lib/din.js';

/** Mietvertrag (A4) – inkl. Bindungseinstellungen je Person */
export default function ContractPrint() {
  const { id } = useParams();
  const { data: r } = useApi(`/rentals/${id}`);
  const { settings: s } = useAuth();
  useEffect(() => {
    if (!(r && s.company_name)) return;
    // als Druckfenster der Theke geöffnet: nach dem Druck schließen – sonst behält dieses Fenster den Fokus und der nächste
    // Scan ginge hier verloren. Direkt aufgerufen (ohne opener) bleibt die Seite offen.
    const done = () => setTimeout(() => window.close(), 150);
    if (window.opener) window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [r, s.company_name]);
  if (!r) return <Spinner />;
  const c = r.customer;
  const typeLabel = Object.fromEntries(SKIER_TYPES);
  // Fahrkönnen nicht erfragt, Z-Wert automatisch (Code vorhanden): gerechnet wurde mit Typ I – das muss auf dem Vertrag stehen,
  // die Bedingungen sagen, der Z-Wert sei anhand des Fahrkönnens ermittelt. Bei Z-Wert von Hand wird nichts angenommen.
  const typeOf = (p) => (p.skier_type ? typeLabel[p.skier_type] : p.din != null && p.skier_code ? `${typeLabel[DEFAULT_SKIER_TYPE].split(' (')[0]} (angenommen)` : null);

  return (
    <div style={{ padding: 20, background: 'var(--bg)', minHeight: '100vh' }}>
      <div className="no-print row end mb" style={{ maxWidth: 820, margin: '0 auto 12px' }}>
        <Button variant="primary" icon={Printer} onClick={() => window.print()}>Drucken</Button>
      </div>
      <div className="doc">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>
            <h1>{s.company_name}</h1>
            <div>{s.company_address}</div>
            <div>{[s.company_phone, s.company_email].filter(Boolean).join(' · ')}</div>
            {s.company_uid && <div>UID: {s.company_uid}</div>}
          </div>
          <div style={{ textAlign: 'right' }}>
            <h1>Mietvertrag</h1>
            <div style={{ color: '#000' }}><Barcode value={r.contract_no} height={36} width={1.4} /></div>
          </div>
        </div>

        <table>
          <tbody>
            <tr>
              <td style={{ width: '50%', verticalAlign: 'top' }}>
                <b>Mieter</b><br />
                {customerName(c)} ({c.customer_no})<br />
                {[c.street, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ')}<br />
                {[c.phone, c.email].filter(Boolean).join(' · ')}<br />
                {c.hotel && <>Unterkunft: {c.hotel}</>}
                {c.id_document && <><br />Ausweis: {c.id_document}</>}
              </td>
              <td style={{ verticalAlign: 'top' }}>
                <b>Mietzeitraum</b><br />
                von {fmtDateTime(r.start_at)}<br />
                <b>bis {fmtDateTime(r.end_at)}</b> ({r.days} {r.days === 1 ? 'Tag' : 'Tage'})<br />
                Mitarbeiter: {r.user_name}
              </td>
            </tr>
          </tbody>
        </table>

        {r.persons.map((p) => {
          const its = r.items.filter((i) => i.person_id === p.id && !(i.returned_at && i.price === 0));
          if (!its.length) return null;
          return (
            <div key={p.id} style={{ marginTop: 10 }}>
              <b>{p.name}</b>{' '}
              <span style={{ color: '#555' }}>
                {[p.height_cm && `${p.height_cm} cm`, p.weight_kg && `${numText(p.weight_kg)} kg`, p.birth_year && `Jg. ${p.birth_year}`, p.shoe_size && `Schuh ${numText(p.shoe_size)}`, p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`, typeOf(p)].filter(Boolean).join(' · ')}
                {p.din != null && <> · <b style={{ color: '#000' }}>Z-Wert {fmtDin(p.din)}</b> {p.skier_code && `(Code ${p.skier_code})`}</>}
              </span>
              <table>
                <thead><tr><th>Barcode</th><th>Kategorie</th><th>Artikel</th><th>Z-Wert</th><th style={{ textAlign: 'right' }}>Preis</th></tr></thead>
                <tbody>
                  {its.map((i) => (
                    <tr key={i.id}><td>{i.barcode}</td><td>{i.category_name}</td><td>{articleLabel(i)}</td><td>{i.din != null ? fmtDin(i.din) : ''}</td><td style={{ textAlign: 'right' }}>{fmtMoney(i.price)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}

        <table style={{ width: 320, marginLeft: 'auto' }}>
          <tbody>
            <tr><td>Mietpreis</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.subtotal)}</td></tr>
            {r.discount_amount > 0 && <tr><td>Rabatt {fmtPct(r.discount_percent)} %</td><td style={{ textAlign: 'right' }}>{fmtMoney(-r.discount_amount)}</td></tr>}
            {r.insurance ? <tr><td>Bruch-/Diebstahlschutz</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.insurance_fee)}</td></tr> : null}
            {r.late_fee > 0 && <tr><td>Verspätung</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.late_fee)}</td></tr>}
            {r.damage_fee > 0 && <tr><td>Schäden</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.damage_fee)}</td></tr>}
            <tr><td><b>Gesamt (inkl. {fmtPct(s.tax_rate)} % USt.)</b></td><td style={{ textAlign: 'right' }}><b>{fmtMoney(r.total)}</b></td></tr>
            <tr><td>davon USt.</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.total - r.total / (1 + (s.tax_rate || 0) / 100))}</td></tr>
            <tr><td>Bezahlt</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.paid)}</td></tr>
            <tr><td><b>Offen</b></td><td style={{ textAlign: 'right' }}><b>{fmtMoney(r.balance)}</b></td></tr>
            {r.deposit > 0 && <tr><td>Kaution ({r.deposit_type})</td><td style={{ textAlign: 'right' }}>{fmtMoney(r.deposit)}</td></tr>}
          </tbody>
        </table>

        {r.notes && <p><b>Notiz:</b> {r.notes}</p>}
        <div className="terms">
          <b>Mietbedingungen:</b> {s.contract_terms}
          <br />
          Die Bindungseinstellung (Z-Wert) wurde gemäß ISO 11088 anhand der vom Mieter angegebenen Daten (Größe, Gewicht, Alter, Fahrkönnen, Sohlenlänge) ermittelt. Der Mieter bestätigt die Richtigkeit seiner Angaben.
        </div>
        <div className="row gap-l">
          <div className="grow">
            {r.signature ? <img src={r.signature} alt="" style={{ height: 70, marginTop: 20 }} /> : <div style={{ height: 50 }} />}
            <div className="sig-line" style={{ marginTop: r.signature ? 0 : 40 }}>Unterschrift Mieter</div>
          </div>
          <div className="grow">
            <div style={{ height: 50 }} />
            <div className="sig-line" style={{ marginTop: 40 }}>{s.company_name}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
