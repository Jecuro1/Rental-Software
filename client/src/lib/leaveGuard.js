/**
 * Verlassen-Sperre für eine Maske mit unerledigtem Vorgang (BrowserRouter kennt kein useBlocker).
 * Die Maske registriert eine Rückfrage (z. B. Rückgabe: alles zurück, aber Geld oder Kaution offen); Menüzeile, Logo,
 * F2–F8, „In Arbeit“-Chip, Suche (Strg+K) und Abmelden fragen sie vor dem Wechsel. Es gibt höchstens eine Sperre.
 */
let guard = null;

/** Rückfrage registrieren – fn() liefert true (weiter) oder false (bleiben); Ergebnis: Funktion zum Aufheben */
export const setLeaveGuard = (fn) => {
  guard = fn;
  return () => {
    if (guard === fn) guard = null;
  };
};

/** synchron: ist gerade eine Sperre aktiv? (für Links, die vor preventDefault entscheiden müssen) */
export const hasLeaveGuard = () => !!guard;

/** darf die Maske verlassen werden? Ohne Sperre sofort ja, sonst entscheidet die Rückfrage */
export const canLeave = async () => !guard || !!(await guard());
