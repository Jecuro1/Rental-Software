/**
 * Scans während einer Rückfrage/eines Dialogs (SPEC §4.10): Solange ein `.modal-backdrop` offen ist, erkennt ein
 * keydown-Handler in der Capture-Phase Scanner-Eingaben außerhalb von Textfeldern (≥ 3 Zeichen, Abstände < 50 ms, Enter
 * < 50 ms nach dem letzten Zeichen). Das Enter wird geschluckt (der fokussierte Knopf löst NICHT aus), der Code wartet in
 * `held`; Doppel-Piep 2× 880 Hz. Nach dem Schließen des letzten Dialogs gibt der Hook die Codes an onRelease(codes, at)
 * – at: Zeitpunkt des ersten gehaltenen Scans (der Aufrufer entscheidet, ob der Schirm inzwischen verlassen wurde).
 * Textfelder in Dialogen melden ihre Scans selbst über hold(code) (useScanGuard).
 * Die Wartezeile („1 Scan wartet – …“) zeigt die Oberfläche mit heldLine(n) im obersten Dialog (heldTarget()).
 */
import { useEffect, useRef, useState } from 'react';
import { beep } from '../components/ui.jsx';

/** gleiche Schwelle wie im Scanfeld: Abstand zwischen zwei Zeichen eines Scanners */
const GAP = 50;
const MIN = 3;

const typing = (el) => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)));
const anyModal = () => !!document.querySelector('.modal-backdrop');

/** Text der Wartezeile: „1 Scan wartet – …“ / „2 Scans warten – …“ */
export const heldLine = (n) => `${n} ${n === 1 ? 'Scan wartet' : 'Scans warten'} – wird nach dieser Rückfrage verarbeitet`;

/** Ziel für die Wartezeile: Inhalt des obersten Dialogs */
export const heldTarget = () => {
  const all = document.querySelectorAll('.modal-backdrop');
  const top = all[all.length - 1];
  return top?.querySelector('.modal-body') || top?.querySelector('.modal') || null;
};

export function useModalScanBuffer({ onRelease } = {}) {
  const [held, setHeld] = useState([]);
  const heldRef = useRef([]);
  const firstAt = useRef(0);
  const seq = useRef([]);
  const [open, setOpen] = useState(false);
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;

  const hold = (code) => {
    if (!heldRef.current.length) firstAt.current = Date.now();
    heldRef.current = [...heldRef.current, code];
    setHeld(heldRef.current);
    beep(880, 60);
    setTimeout(() => beep(880, 60), 110);
  };
  const holdRef = useRef(hold);
  holdRef.current = hold;

  // offene Dialoge beobachten (Modal hängt sein .modal-backdrop direkt an body)
  useEffect(() => {
    const check = () => setOpen(anyModal());
    const mo = new MutationObserver(check);
    mo.observe(document.body, { childList: true });
    check();
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const h = (e) => {
      if (!anyModal()) {
        seq.current = [];
        return;
      }
      const now = performance.now();
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (typing(e.target)) {
          seq.current = [];
          return;
        }
        const last = seq.current.at(-1);
        if (last && now - last.t > GAP) seq.current = [];
        seq.current.push({ t: now, ch: e.key });
        return;
      }
      if (e.key === 'Shift') return;
      if (e.key !== 'Enter') {
        seq.current = [];
        return;
      }
      const q = seq.current;
      seq.current = [];
      if (q.length < MIN || now - q.at(-1).t >= GAP) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      holdRef.current(q.map((x) => x.ch).join(''));
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  // letzter Dialog zu → gehaltene Scans freigeben (kurz warten: eine Folge-Rückfrage öffnet oft im selben Durchlauf)
  useEffect(() => {
    if (open || !held.length) return undefined;
    const t = setTimeout(() => {
      if (anyModal() || !heldRef.current.length) return;
      const codes = heldRef.current;
      const at = firstAt.current;
      heldRef.current = [];
      setHeld([]);
      releaseRef.current?.(codes, at);
    }, 30);
    return () => clearTimeout(t);
  }, [open, held]);

  /** alles Gehaltene verwerfen (Schirm verlassen) – Ergebnis: die verworfenen Codes */
  const drop = () => {
    const codes = heldRef.current;
    heldRef.current = [];
    setHeld([]);
    return codes;
  };

  return { held, open, hold, drop };
}
