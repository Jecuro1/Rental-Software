import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtPct, fmtDin, fmtDate, fmtDateTime, customerName, articleLabel, numText, round2, SKIER_TYPES, PAY_METHODS } from '../lib/format.js';
import { Barcode, Button, Spinner } from '../components/ui.jsx';
import { prepaidOf } from '../desk/contracts.js';
import { DEFAULT_SKIER_TYPE } from '../lib/din.js';
import { opt } from '../lib/station.js';

const right = { textAlign: 'right' };
const METHOD = Object.fromEntries(PAY_METHODS);
/** Positionen auf dem Papier: ohne getauschte (zurück mit Preis 0) */
const shownItems = (r) => r.items.filter((i) => !(i.returned_at && i.price === 0));

/** Fußtext des Ladens (System › Texte auf Ausdrucken) – ohne Text nichts (A4 wie bisher) */
function Foot({ s }) {
  const t = String(s.print_footer || '').trim();
  return t ? <div className="doc-foot">{t}</div> : null;
}

/** Kopf mit Firma links und Titel/Barcode rechts (Vertrag und Rechnung) */
function DocHead({ s, title, r, note }) {
  return (
    <div className="row between" style={{ alignItems: 'flex-start' }}>
      <div>
        <h1>{s.company_name}</h1>
        <div>{s.company_address}</div>
        <div>{[s.company_phone, s.company_email].filter(Boolean).join(' · ')}</div>
        {s.company_uid && <div>UID: {s.company_uid}</div>}
      </div>
      <div style={{ textAlign: 'right' }}>
        <h1>{title}</h1>
        <div style={{ color: '#000' }}><Barcode value={r.contract_no} height={36} width={1.4} /></div>
        {note && <div style={{ color: '#333', fontSize: 11 }}>{note}</div>}
      </div>
    </div>
  );
}

/**
 * Rechnung zum Vertrag (SPEC §6.4, ?doc=rechnung): eigene Seite nach dem Vertrag – Positionen mit Preis, Rabatt,
 * Bruchschutz, Verspätung, Schaden, Summe, darin enthaltene MwSt (settings.tax_rate), Zahlungen, Saldo.
 * Keine eigene Rechnungsnummer (Owner-Frage Q5) – Bezug ist die Vertragsnummer.
 */
function Invoice({ r, s, first }) {
  const c = r.customer;
  const tax = Number(s.tax_rate) || 0;
  const pays = (r.payments || []).filter((p) => p.ref_type === 'rental');
  const pre = prepaidOf(r);
  const person = Object.fromEntries((r.persons || []).map((p) => [p.id, p.name]));
  return (
    <div className={`doc${first ? '' : ' doc-next'}`}>
      <DocHead s={s} r={r} title={`Rechnung zu ${r.contract_no}`} note={`Datum ${fmtDate(new Date())}`} />
      <table>
        <tbody>
          <tr>
            <td style={{ width: '50%', verticalAlign: 'top' }}>
              <b>Rechnung an</b><br />
              {customerName(c)} ({c.customer_no})<br />
              {[c.street, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ')}
            </td>
            <td style={{ verticalAlign: 'top' }}>
              <b>Leistungszeitraum</b><br />
              {fmtDateTime(r.start_at)} – {fmtDateTime(r.end_at)} ({r.days} {r.days === 1 ? 'Tag' : 'Tage'})<br />
              Verleih-Nr. {r.contract_no}
            </td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>Person</th><th>Kategorie</th><th>Artikel</th><th style={right}>Preis</th></tr></thead>
        <tbody>
          {shownItems(r).map((i) => (
            <tr key={i.id}><td>{person[i.person_id] || ''}</td><td>{i.category_name}</td><td>{articleLabel(i)}</td><td style={right}>{fmtMoney(i.price)}</td></tr>
          ))}
        </tbody>
      </table>
      <table style={{ width: 340, marginLeft: 'auto' }}>
        <tbody>
          <tr><td>Mietpreis</td><td style={right}>{fmtMoney(r.subtotal)}</td></tr>
          {r.discount_amount > 0 && <tr><td>Rabatt {fmtPct(r.discount_percent)} %</td><td style={right}>{fmtMoney(-r.discount_amount)}</td></tr>}
          {r.insurance ? <tr><td>Bruch-/Diebstahlschutz</td><td style={right}>{fmtMoney(r.insurance_fee)}</td></tr> : null}
          {r.late_fee > 0 && <tr><td>Verspätung</td><td style={right}>{fmtMoney(r.late_fee)}</td></tr>}
          {r.damage_fee > 0 && <tr><td>Schäden</td><td style={right}>{fmtMoney(r.damage_fee)}</td></tr>}
          <tr><td><b>Summe</b></td><td style={right}><b>{fmtMoney(r.total)}</b></td></tr>
          <tr><td>darin enthalten {fmtPct(tax)} % MwSt.</td><td style={right}>{fmtMoney(round2(r.total - r.total / (1 + tax / 100)))}</td></tr>
          {pre > 0.009 && <tr><td>Anzahlung Reservierung</td><td style={right}>{fmtMoney(-pre)}</td></tr>}
          {pays.map((p) => (
            <tr key={p.id}><td>{p.amount < 0 ? 'Erstattet' : 'Bezahlt'} {fmtDateTime(p.created_at)} · {METHOD[p.method] || p.method}</td><td style={right}>{fmtMoney(-p.amount)}</td></tr>
          ))}
          <tr><td><b>{r.balance < -0.009 ? 'Guthaben' : 'Saldo offen'}</b></td><td style={right}><b>{fmtMoney(r.balance < -0.009 ? -r.balance : r.balance)}</b></td></tr>
        </tbody>
      </table>
      {r.deposit > 0 && <p>Kaution ({r.deposit_type}) {fmtMoney(r.deposit)} {r.deposit_returned ? '– zurückgegeben' : '– hinterlegt'} (nicht Teil der Rechnung)</p>}
      <Foot s={s} />
    </div>
  );
}

/**
 * Zahlungsbeleg zu einem Vertrag (SPEC §6.4, ?belege=): Kunde, Positionen kurz, Verspätung, Schaden, Summe, enthaltene MwSt,
 * ALLE Zahlungen dieses Vertrags mit Datum und Zahlart, Saldo. first: erste Seite des Druckfensters (kein Seitenumbruch davor).
 */
function Receipt({ r, s, first }) {
  const c = r.customer || {};
  const tax = Number(s.tax_rate) || 0;
  const pays = (r.payments || []).filter((p) => p.ref_type === 'rental');
  const pre = prepaidOf(r);
  const its = shownItems(r);
  return (
    <div className={`doc${first ? '' : ' doc-next'}`}>
      <DocHead s={s} r={r} title={`Zahlungsbeleg zu ${r.contract_no}`} note={`Datum ${fmtDateTime(new Date())}`} />
      <table>
        <tbody>
          <tr>
            <td style={{ width: '50%', verticalAlign: 'top' }}>
              <b>Kunde</b><br />
              {customerName(c)}{c.customer_no ? ` (${c.customer_no})` : ''}<br />
              {[c.street, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ')}
            </td>
            <td style={{ verticalAlign: 'top' }}>
              <b>Verleih-Nr. {r.contract_no}</b><br />
              {fmtDateTime(r.start_at)} – {fmtDateTime(r.end_at)} ({r.days} {r.days === 1 ? 'Tag' : 'Tage'})<br />
              {its.length} {its.length === 1 ? 'Position' : 'Positionen'}: {its.map((i) => i.barcode).join(', ')}
            </td>
          </tr>
        </tbody>
      </table>
      <table style={{ width: 380, marginLeft: 'auto' }}>
        <tbody>
          <tr><td>Miete (inkl. Rabatt/Bruchschutz)</td><td style={right}>{fmtMoney(round2(r.total - (r.late_fee || 0) - (r.damage_fee || 0)))}</td></tr>
          {r.late_fee > 0 && <tr><td>Verspätung</td><td style={right}>{fmtMoney(r.late_fee)}</td></tr>}
          {r.damage_fee > 0 && <tr><td>Schäden</td><td style={right}>{fmtMoney(r.damage_fee)}</td></tr>}
          <tr><td><b>Summe</b></td><td style={right}><b>{fmtMoney(r.total)}</b></td></tr>
          <tr><td>darin enthalten {fmtPct(tax)} % MwSt.</td><td style={right}>{fmtMoney(round2(r.total - r.total / (1 + tax / 100)))}</td></tr>
          {pre > 0.009 && <tr><td>Anzahlung Reservierung</td><td style={right}>{fmtMoney(-pre)}</td></tr>}
          {pays.map((p) => (
            <tr key={p.id}><td>{p.amount < 0 ? 'Erstattet' : 'Bezahlt'} {fmtDateTime(p.created_at)} · {METHOD[p.method] || p.method}</td><td style={right}>{fmtMoney(-p.amount)}</td></tr>
          ))}
          <tr><td><b>{r.balance < -0.009 ? 'Guthaben' : 'Saldo offen'}</b></td><td style={right}><b>{fmtMoney(r.balance < -0.009 ? -r.balance : r.balance)}</b></td></tr>
        </tbody>
      </table>
      {r.deposit > 0 && <p>Kaution ({r.deposit_type}) {fmtMoney(r.deposit)} {r.deposit_returned ? '– zurückgegeben' : '– hinterlegt'}</p>}
      <Foot s={s} />
    </div>
  );
}

/**
 * Mietvertrag (A4) – inkl. Bindungseinstellungen je Person. Suchparameter (SPEC §6.4, ohne Parameter unverändert):
 *   ?copy=1          Titel „Mietvertrag – Duplikat“ + Vermerk „Duplikat, gedruckt <Datum Zeit>“
 *   ?doc=rechnung    nach dem Vertrag eine zweite Seite „Rechnung zu V-…“
 *   ?belege=<ids>    danach je Vertrag eine Seite „Zahlungsbeleg zu V-…“ (Kassieren an der Theke, §6.3 Schritt 8)
 *   ?nurBelege=1     ohne Mietvertragsblatt: nur (Rechnung und) Zahlungsbelege, der Pfad-Vertrag zuerst
 *   ?format=bon      schmale Seite 80 mm für den Bondrucker (Rechnung/Zahlungsbeleg; A4 ohne Parameter unverändert)
 *   ?zusatz=bindung  Verleihschein mit dem Bindungs-Text des Ladens und eigener Unterschriftslinie
 * Texte auf Ausdrucken: Fußtext, „nur offene Artikel“ (solange der Verleih offene hat), „Preise zeigen“.
 */
export default function ContractPrint() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const copy = params.get('copy') === '1';
  const invoice = params.get('doc') === 'rechnung';
  const onlyReceipts = params.get('nurBelege') === '1';
  const bon = params.get('format') === 'bon';
  const binding = params.get('zusatz') === 'bindung';
  // Beleg-Ids: Pfad-Vertrag zuerst (nurBelege), keine doppelten
  const beleg = params.get('belege') || '';
  const receiptIds = [...new Set(beleg.split(',').map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))].sort((a, b) => (a === Number(id) ? -1 : b === Number(id) ? 1 : 0));
  const [printedAt] = useState(() => new Date());
  const { data: r } = useApi(`/rentals/${id}`);
  const { settings: s } = useAuth();
  const [receipts, setReceipts] = useState(receiptIds.length ? null : []);
  useEffect(() => {
    if (!beleg) return;
    let live = true;
    Promise.all(receiptIds.map((x) => (x === Number(id) && r ? Promise.resolve(r) : api.get(`/rentals/${x}`).catch(() => null)))).then((list) => live && setReceipts(list.filter(Boolean)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beleg, id, !!r]);
  useEffect(() => {
    if (!(r && s.company_name && receipts)) return;
    // als Druckfenster der Theke geöffnet: nach dem Druck schließen – sonst behält dieses Fenster den Fokus und der nächste
    // Scan ginge hier verloren. Direkt aufgerufen (ohne opener) bleibt die Seite offen.
    const done = () => setTimeout(() => window.close(), 150);
    if (window.opener) window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [r, s.company_name, receipts]);
  if (!r || !receipts) return <Spinner />;
  const c = r.customer;
  const typeLabel = Object.fromEntries(SKIER_TYPES);
  // nur offene Artikel, solange der Verleih noch offene hat (sonst alles – ein Duplikat nach der Rückgabe bleibt vollständig)
  const anyOpen = r.items.some((i) => !i.returned_at);
  const onlyOpen = !!opt(s, 'print_open_only') && anyOpen;
  const prices = !!opt(s, 'print_prices');
  const bindText = String(s.print_binding_text || '').trim();
  // Fahrkönnen nicht erfragt, Z-Wert automatisch (Code vorhanden): gerechnet wurde mit Typ I – das muss auf dem Vertrag stehen,
  // die Bedingungen sagen, der Z-Wert sei anhand des Fahrkönnens ermittelt. Bei Z-Wert von Hand wird nichts angenommen.
  const typeOf = (p) => (p.skier_type ? typeLabel[p.skier_type] : p.din != null && p.skier_code ? `${typeLabel[DEFAULT_SKIER_TYPE].split(' (')[0]} (angenommen)` : null);

  return (
    <div className={bon ? 'print-bon' : undefined} style={{ padding: 20, background: 'var(--bg)', minHeight: '100vh' }}>
      {bon ? <style>{'@page { size: 80mm auto; margin: 3mm; }'}</style> : null}
      <div className="no-print row end mb" style={{ maxWidth: 820, margin: '0 auto 12px' }}>
        <Button variant="primary" icon={Printer} onClick={() => window.print()}>Drucken</Button>
      </div>
      {!onlyReceipts && <div className="doc">
        <DocHead s={s} r={r} title={copy ? 'Verleihschein – Duplikat' : 'Verleihschein'} note={copy ? `Duplikat, gedruckt ${fmtDateTime(printedAt)}` : null} />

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
          const its = r.items.filter((i) => i.person_id === p.id && !(i.returned_at && i.price === 0) && !(onlyOpen && i.returned_at));
          if (!its.length) return null;
          return (
            <div key={p.id} style={{ marginTop: 10 }}>
              <b>{p.name}</b>{' '}
              <span style={{ color: '#555' }}>
                {[p.height_cm && `${p.height_cm} cm`, p.weight_kg && `${numText(p.weight_kg)} kg`, p.birth_year && `Jg. ${p.birth_year}`, p.shoe_size && `Schuh ${numText(p.shoe_size)}`, p.sole_length_mm && `Sohle ${p.sole_length_mm} mm`, typeOf(p)].filter(Boolean).join(' · ')}
                {p.din != null && <> · <b style={{ color: '#000' }}>Z-Wert {fmtDin(p.din)}</b> {p.skier_code && `(Code ${p.skier_code})`}</>}
              </span>
              <table>
                <thead><tr><th>Barcode</th><th>Kategorie</th><th>Artikel</th><th>Z-Wert</th>{prices && <th style={{ textAlign: 'right' }}>Preis</th>}</tr></thead>
                <tbody>
                  {its.map((i) => (
                    <tr key={i.id}><td>{i.barcode}</td><td>{i.category_name}</td><td>{articleLabel(i)}</td><td>{i.din != null ? fmtDin(i.din) : ''}</td>{prices && <td style={{ textAlign: 'right' }}>{fmtMoney(i.price)}</td>}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}

        {prices && <table style={{ width: 320, marginLeft: 'auto' }}>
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
        </table>}
        {!prices && r.deposit > 0 && <p>Kaution ({r.deposit_type}) {fmtMoney(r.deposit)}</p>}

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
        {binding && bindText && (
          <div className="doc-binding">
            <b>Bindungseinstellung</b>
            <p>{bindText}</p>
            <div className="sig-line">Unterschrift Mieter – Bindungseinstellung</div>
          </div>
        )}
        <Foot s={s} />
      </div>}
      {invoice && <Invoice r={r} s={s} first={onlyReceipts} />}
      {receipts.map((x, i) => <Receipt key={x.id} r={x} s={s} first={onlyReceipts && !invoice && i === 0} />)}
    </div>
  );
}
