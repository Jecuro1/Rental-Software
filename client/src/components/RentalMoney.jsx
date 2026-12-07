import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtMoney, fmtPct, daysBetween, round2, toInput, PAY_METHODS, DEPOSIT_TYPES } from '../lib/format.js';
import { dayTime, toDate, isoDay } from '../lib/when.js';

/** Abrechnung, Kaution und Zahlungen eines Vertrags – gleiche Bausteine in Rückgabe und Vertragsdetail */

const METHOD = Object.fromEntries(PAY_METHODS);
const DEP = Object.fromEntries(DEPOSIT_TYPES);
export const depositType = (r) => DEP[r?.deposit_type] || r?.deposit_type || '';
/** Kaution vorhanden – auch ohne Betrag (z. B. Ausweis hinterlegt) */
export const hasDeposit = (r) => !!r && (r.deposit > 0 || !!r.deposit_type);

/**
 * Kommt beim Zurückbuchen noch Verspätung dazu? Regel wie der Server (lateFeeFor): offener Vertrag, Kulanzzeit vorbei
 * UND ein späterer Kalendertag als geplant.
 */
export const lateFeeComing = (r, now, settings) =>
  !!r && ['active', 'partial'].includes(r.status) &&
  now - toDate(r.end_at) > Number(settings?.grace_minutes ?? 60) * 60000 &&
  daysBetween(r.start_at, now) > r.days;

/** EIN Text für Verspätung, die erst beim Zurückbuchen gebucht wird – gleich in Rückgabe und Vertragsdetail */
export const LATE_SOON = 'Verspätung kommt bei Rückgabe dazu';
/** Kopf der Abrechnung, solange Verspätung kommt: Saldo, wie er bei Rückgabe JETZT wäre (Betrag mit „≈“) */
export const SALDO_SOON = 'Saldo bei Rückgabe jetzt';

/**
 * Verspätung, die beim Zurückbuchen JETZT noch dazukäme – gerechnet wie der Server (lateFeeFor) je offener Position:
 * Staffelpreis für die Tage bis heute minus Staffelpreis für die geplanten Tage (ohne Rabatt und Bruchschutz, auch
 * für eingetauschte Artikel). Preise kommen aus /quote; sie gelten je Vertrag und Kalendertag, nach jedem Scan wird
 * nur neu summiert (kein Springen des Betrags).
 * off: Verspätung erlassen. Ergebnis: null = keine Verspätung im Anmarsch, sonst { rest } (rest null = Preise laden noch).
 */
export function useLateSoon(r, now, settings, off = false) {
  const coming = !off && lateFeeComing(r, now, settings);
  const open = coming ? r.items.filter((i) => !i.returned_at) : [];
  const cats = [...new Set(open.map((i) => i.category_id))].sort((a, b) => a - b);
  const base = coming ? `${r.id}|${r.start_at}|${r.end_at}|${isoDay(now)}` : '';
  const [q, setQ] = useState(null); // { base, now: { Kategorie: Preis }, plan: { Kategorie: Preis } }
  const known = !!q && q.base === base && cats.every((c) => q.now[c] != null && q.plan[c] != null);
  const want = coming && !known ? `${base}|${cats.join(',')}` : '';
  useEffect(() => {
    if (!want) return undefined;
    let live = true;
    const body = { category_ids: cats, start_at: r.start_at };
    Promise.all([api.post('/quote', { ...body, end_at: toInput(now) }), api.post('/quote', { ...body, end_at: r.end_at })]).then(
      ([a, b]) => live && setQ({ base, now: a.prices, plan: b.prices }),
      () => {} // ohne Preise bleibt es beim Hinweis ohne Betrag
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);
  if (!coming) return null;
  if (!known) return { rest: null };
  return { rest: round2(open.reduce((s, i) => s + round2(q.now[i.category_id] - q.plan[i.category_id]), 0)) };
}

/**
 * onWaive (nur Rückgabe): kleiner Textknopf „Erlassen“ in der Zeile Verspätung – Kulanz direkt an der Theke, auch schon
 * vor dem ersten Scan. late: Verspätung, die bei Rückgabe jetzt noch dazukäme (useLateSoon) – dann zeigen Verspätung und
 * Gesamt den Betrag bei Rückgabe jetzt („≈“), gebucht ist er erst mit dem Scan.
 */
export function MoneyRows({ r, onWaive, busy, late }) {
  const soon = late > 0.009 ? late : 0;
  return (
    <div className="co-rows">
      <div className="co-row"><span>Miete</span><b>{fmtMoney(r.subtotal)}</b></div>
      {r.discount_amount > 0 && <div className="co-row"><span>Rabatt {fmtPct(r.discount_percent)} %</span><b>{fmtMoney(-r.discount_amount)}</b></div>}
      {(r.insurance || r.insurance_fee > 0) ? <div className="co-row"><span>Bruchschutz</span><b>{fmtMoney(r.insurance_fee)}</b></div> : null}
      {(r.late_fee > 0 || soon > 0) && (
        <div className="co-row warn">
          <span>
            Verspätung
            {soon > 0 && <small title={`${LATE_SOON} – gebucht wird beim Zurückbuchen`}>bis jetzt</small>}
            {onWaive && <button type="button" className="co-row-act" disabled={busy} onClick={onWaive} title="Verspätung nicht berechnen (Kulanz) – auch für die weiteren Artikel dieses Vertrags">Erlassen</button>}
          </span>
          <b>{soon > 0 ? `≈\u00a0${fmtMoney(round2(r.late_fee + soon))}` : fmtMoney(r.late_fee)}</b>
        </div>
      )}
      {r.damage_fee > 0 && <div className="co-row warn"><span>Schäden</span><b>{fmtMoney(r.damage_fee)}</b></div>}
      <div className="co-row total"><span>Gesamt</span><b>{soon > 0 ? `≈\u00a0${fmtMoney(round2(r.total + soon))}` : fmtMoney(r.total)}</b></div>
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
