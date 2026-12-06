import { fmtMoney, PAY_METHODS, DEPOSIT_TYPES } from '../lib/format.js';
import { dayTime } from '../lib/when.js';

/** Abrechnung, Kaution und Zahlungen eines Vertrags – gleiche Bausteine in Rückgabe und Vertragsdetail */

const METHOD = Object.fromEntries(PAY_METHODS);
const DEP = Object.fromEntries(DEPOSIT_TYPES);
export const depositType = (r) => DEP[r?.deposit_type] || r?.deposit_type || '';
/** Kaution vorhanden – auch ohne Betrag (z. B. Ausweis hinterlegt) */
export const hasDeposit = (r) => !!r && (r.deposit > 0 || !!r.deposit_type);

export function MoneyRows({ r }) {
  return (
    <div className="co-rows">
      <div className="co-row"><span>Miete</span><b>{fmtMoney(r.subtotal)}</b></div>
      {r.discount_amount > 0 && <div className="co-row"><span>Rabatt {r.discount_percent} %</span><b>− {fmtMoney(r.discount_amount)}</b></div>}
      {(r.insurance || r.insurance_fee > 0) ? <div className="co-row"><span>Bruchschutz</span><b>{fmtMoney(r.insurance_fee)}</b></div> : null}
      {r.late_fee > 0 && <div className="co-row warn"><span>Verspätung</span><b>{fmtMoney(r.late_fee)}</b></div>}
      {r.damage_fee > 0 && <div className="co-row warn"><span>Schäden</span><b>{fmtMoney(r.damage_fee)}</b></div>}
      <div className="co-row total"><span>Gesamt</span><b>{fmtMoney(r.total)}</b></div>
      <div className="co-row"><span>Bezahlt</span><b className={r.paid > 0.009 ? 'ok' : 'dim'}>{fmtMoney(r.paid)}</b></div>
    </div>
  );
}

/** Kaution: Betrag + Art, Zustand; darunter Hinweis oder Knopf */
export function DepositInfo({ r, note, children }) {
  const type = depositType(r);
  return (
    <div className="co-sec">
      <div className="co-sec-l">Kaution</div>
      <div className="co-depr">
        <span className="co-depr-v">
          <b>{r.deposit > 0 ? fmtMoney(r.deposit) : type}</b>
          {r.deposit > 0 && type && <small>{type}</small>}
        </span>
        <span className={`pill ${r.deposit_returned ? 'ok' : ''}`}>{r.deposit_returned ? 'zurückgegeben' : 'hinterlegt'}</span>
      </div>
      {note && <div className="co-note">{note}</div>}
      {children}
    </div>
  );
}

const payKind = (p) =>
  p.ref_type === 'deposit' ? 'Kaution erhalten' : p.ref_type === 'deposit_return' ? 'Kaution zurück' : `${METHOD[p.method] || p.method}${p.amount < 0 ? ' · Erstattung' : ''}`;

/** Zahlungen zum Vertrag: Zeit · Art · Betrag (ruhig, klein) */
export function PaymentList({ payments, now }) {
  if (!payments?.length) return null;
  return (
    <div className="co-sec">
      <div className="co-sec-l">Zahlungen</div>
      <div className="co-pays">
        {payments.map((p) => (
          <div key={p.id} className="co-pay" title={[p.text, p.user_name].filter(Boolean).join(' · ')}>
            <span className="co-pay-t">{dayTime(p.created_at, now)}</span>
            <span className="co-pay-k">{payKind(p)}</span>
            <b className={p.amount < 0 ? 'neg' : ''}>{fmtMoney(p.amount)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
