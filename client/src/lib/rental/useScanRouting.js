/**
 * Fokus und Scanner-Weg einer Verleih-Maske – herausgelöst aus pages/NewRental.jsx, Verhalten unverändert.
 * Das Layout kennt das Scanfeld (scanRef); diese Hooks sorgen dafür, dass ein Scan nie still verloren geht.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useScanGuard } from '../../components/ui.jsx';
import { isTypingField } from './model.js';
import { burstTracker, burstReplaces } from './scanBurst.js';

/** offene Dialoge und die Suche (Strg+K) – dort bleibt der Fokus, globale Tasten ruhen */
export const OVERLAY = '.modal-backdrop, .palette';
/** dazu schwebende Felder (Zeitraum, Ohne Barcode) – ein Klick darin schickt den Fokus nicht zurück ins Scanfeld */
export const OVERLAY_OR_POPOVER = `${OVERLAY}, .popover`;
/** Zeile der Artikelliste (Tastatur: Entf entfernt, Enter ändert den Preis) */
export const ROW = '.ln';
/** Verzögerung, nach der der Fokus ins Scanfeld geht (nach Dialog-Schließen und Fokus-Rückgabe) */
export const FOCUS_MS = 60;

/**
 * focusScan: Scanfeld fokussieren – aber nie einem offenen Dialog oder der Suche (Strg+K) den Fokus wegnehmen.
 * backToScan: nach einem Klick ohne Eingabefeld (Tage ±, Bruchschutz, Zahlart, Kaution-Vorschlag, Zeitraum „Fertig“/Esc)
 * Fokus zurück ins Scanfeld, damit der nächste Scan dort landet. Nie aus einem Feld (Rabatt, Betrag, Gegeben …), einer
 * Artikelzeile (Entf/Enter), einem schwebenden Feld, einem Dialog oder der Suche heraus.
 */
export function useScanRouting({ scanRef, rowSelector = ROW }) {
  return useMemo(() => {
    const focusScan = () => setTimeout(() => !document.querySelector(OVERLAY) && scanRef.current?.focus(), FOCUS_MS);
    const backToScan = () =>
      setTimeout(() => {
        const a = document.activeElement;
        if (document.querySelector(OVERLAY_OR_POPOVER) || isTypingField(a) || a?.closest?.(rowSelector)) return;
        scanRef.current?.focus();
      }, FOCUS_MS);
    return { focusScan, backToScan };
  }, [scanRef, rowSelector]);
}

/**
 * Scanner nach einem Mausklick: Tasten ohne Eingabefeld gehen ins Scanfeld.
 * Nach einem Klick auf Knopf, Schalter oder Zeile hat kein Eingabefeld den Fokus: ein Scan ginge still verloren, und das
 * Scanner-Enter löste den Knopf noch einmal aus (Tage + → ein Tag mehr). Ein druckbares Zeichen holt deshalb den Fokus ins
 * Scanfeld – der Browser schreibt es dann schon dort hinein, ebenso die folgenden Zeichen und das Enter. Leertaste, Enter,
 * Pfeile und Entf allein bleiben, wo sie sind (Schalter, Knöpfe, Artikelzeile: Enter = Preis, Entf = entfernen).
 * In einer Auswahlliste (Staat, Art der Kaution, Können, Scan-Ziel) erkennt die Scanner-Prüfung den Scan am Enter → onScan(code).
 * Enter ohne Scan in einer Auswahl → Scanfeld (wie jedes Bandfeld, SPEC §10): sonst öffnete Enter die native Liste, und
 * die schluckt den nächsten Scan still (die Seite bekommt bei offener Liste keine Tasten). Eine Ziffer holt den Fokus gleich
 * ins Scanfeld (langsamer Scanner) – keine Option beginnt mit einer Ziffer, die Buchstaben-Schnellwahl bleibt.
 * Die Liste öffnet weiter mit Leertaste, Alt+↓ oder Maus.
 * enabled: nur solange die Maske scannt (Theke: Verleih offen); onType: bevor der Fokus wechselt (z. B. Popover schließen).
 * onBurst(code): Scanner-Salve, die im Scanfeld an stehengebliebenen Text angehängt würde („Hub“ + Scan 1026 → „Hub1026“):
 * dieses Enter wird abgefangen, nur der gescannte Code geht an die Maske (lib/rental/scanBurst.js). Ohne onBurst wie bisher.
 */
export function useScanCapture({ scanRef, enabled, onScan, onType, focusScan, onBurst }) {
  const selGuard = useScanGuard();
  const latest = useRef({});
  latest.current = { onScan, onType, focusScan, onBurst };
  const burst = useRef(null);
  burst.current ||= burstTracker();
  useEffect(() => {
    if (!enabled) return;
    const h = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !scanRef.current) return;
      if (document.querySelector(OVERLAY)) return burst.current.reset();
      const a = document.activeElement;
      const scan = scanRef.current;
      if (latest.current.onBurst) {
        // Zeitpunkt der Taste selbst (e.timeStamp), nicht der Verarbeitung: rendert die Seite gerade (Klick auf einen Schalter
        // kurz vor dem Scan), stauen sich die Tasten – mit der Verarbeitungszeit sähe das wie eine Pause mitten im Scan aus,
        // und der Anfang des Codes gälte als stehengebliebener Text
        const now = e.timeStamp > 0 ? e.timeStamp : performance.now();
        // Salve mitschreiben – Wert des Scanfelds VOR dem Zeichen (beim ersten Zeichen noch vor dem Fokuswechsel unten)
        if (e.key.length === 1 && !e.repeat) {
          const toScan = a === scan || (!isTypingField(a) && e.key !== ' ') || (a?.tagName === 'SELECT' && /^\d$/.test(e.key));
          burst.current.char(e.key, now, scan.value, toScan);
        } else if (e.key === 'Enter' && a === scan && !e.shiftKey) {
          const hit = burst.current.enter(now);
          if (burstReplaces(hit)) {
            e.preventDefault();
            e.stopPropagation();
            latest.current.onBurst(hit.code);
            return;
          }
        } else if (e.key !== 'Shift' && e.key !== 'CapsLock') burst.current.reset();
      }
      if (a?.tagName === 'SELECT') {
        const hit = selGuard(e);
        if (hit) {
          e.preventDefault();
          e.stopPropagation();
          latest.current.onScan(hit.code);
          latest.current.focusScan?.();
          return;
        }
        if (a.closest('.popover')) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          // übernehmen und zurück ins Scanfeld – ohne preventDefault öffnete Chromium die Liste
          e.preventDefault();
          e.stopPropagation();
          latest.current.focusScan?.();
        } else if (/^\d$/.test(e.key)) {
          latest.current.onType?.();
          scanRef.current.focus();
        }
        return;
      }
      if (isTypingField(a) || e.key.length !== 1 || e.key === ' ') return;
      latest.current.onType?.();
      scanRef.current.focus();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}
