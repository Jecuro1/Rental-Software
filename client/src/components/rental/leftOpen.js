/**
 * Texte rund um einen offenen Vertrag (Rückgabe, später Theke) – herausgelöst aus pages/Returns.jsx, Wortlaut unverändert.
 * Rein (kein React, kein DOM): darf nur lib/format.js importieren.
 */
import { fmtMoney, DEPOSIT_TYPES } from '../../lib/format.js';

const DEP = Object.fromEntries(DEPOSIT_TYPES);
/** Art der Kaution als Text („Ausweis“, „Kreditkarte“ …) */
export const depositType = (r) => DEP[r?.deposit_type] || r?.deposit_type || '';
/** Kaution vorhanden – auch ohne Betrag (z. B. Ausweis hinterlegt) */
export const hasDeposit = (r) => !!r && (r.deposit > 0 || !!r.deposit_type);

/** Artikel kurz: „Skischuhe · Atomic Hawx“ (ohne Marke/Modell nur die Kategorie) */
export const itemText = (i) => {
  const model = [i.brand, i.model].filter(Boolean).join(' ');
  return `${i.category_name}${model ? ` · ${model}` : ''}`;
};

/** Was an einem Vertrag noch offen ist – leer heißt: fertig (alles zurück, bezahlt, Kaution erledigt) */
export const leftOpen = (r) => {
  const n = r.items.filter((i) => !i.returned_at).length;
  return [
    n > 0 && `${n} Artikel offen`,
    r.balance > 0.009 && `${fmtMoney(r.balance)} offen`,
    r.balance < -0.009 && r.status !== 'cancelled' && `${fmtMoney(-r.balance)} Guthaben`,
    hasDeposit(r) && !r.deposit_returned && 'Kaution offen'
  ].filter(Boolean);
};

/** Geld und Kaution, die vor dem Verlassen noch zu erledigen sind (Teile der Rückfrage „Vertrag noch nicht erledigt“) */
export const leaveParts = (r) => {
  const due = Math.max(0, r.balance);
  const refund = r.balance < -0.009 && r.status !== 'cancelled';
  const depositOpen = hasDeposit(r) && !r.deposit_returned;
  return [
    due > 0.009 && `Noch ${fmtMoney(due)} offen`,
    refund && `Guthaben ${fmtMoney(-r.balance)} noch nicht erstattet`,
    depositOpen && (r.deposit_type === 'bar' && r.deposit > 0 ? `Kaution ${fmtMoney(r.deposit)} bar zurückgeben` : `${depositType(r) || 'Kaution'} aushändigen`)
  ].filter(Boolean);
};

/** Rückfrage, wenn alles zurück ist, aber Geld oder Kaution noch offen – Fokus auf „Zurück“ (Enter vom Scanner bucht nichts) */
export const leaveConfirm = (r) => ({
  title: 'Vertrag noch nicht erledigt',
  message: `${leaveParts(r).join(' · ')} – trotzdem weiter?`,
  ok: 'Trotzdem weiter',
  cancel: 'Zurück',
  focusCancel: true
});
