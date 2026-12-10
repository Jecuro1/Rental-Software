/**
 * Scanner-Salve im Scanfeld der Theke erkennen (rein, ohne React – Test in client/test/scanRouter.test.js).
 * Problem: Bleibt Text im Scanfeld stehen („Nichts gefunden“, angefangene Namenssuche), hängt der nächste Scan sich an
 * („Hub1026“) und geht verloren. Der globale Tastenfang (useScanCapture, Capture-Phase am window) sieht jede Taste – auch
 * das erste Zeichen, bevor er den Fokus ins Scanfeld holt – und meldet dem Tracker jedes Zeichen mit dem Wert des Scanfelds
 * VOR diesem Zeichen. Beim Enter im Scanfeld gilt die Folge als Scan, wenn sie mindestens BURST_MIN Zeichen hat, alle
 * Abstände unter BURST_GAP liegen und das Enter weniger als BURST_ENTER nach dem letzten Zeichen kommt (gleiche Schwellen
 * wie useScanGuard). Stand vor der Salve schon Text im Feld (before), zählt nur die Salve selbst.
 */
export const BURST_GAP = 40;
export const BURST_ENTER = 80;
export const BURST_MIN = 4;

export function burstTracker() {
  let keys = [];
  let before = '';
  return {
    /**
     * druckbares Zeichen: ch, Zeitpunkt t (ms), value = Wert des Scanfelds vor diesem Zeichen, toScan = das Zeichen landet
     * im Scanfeld (Fokus dort oder der Fang holt ihn dorthin). Ein Zeichen woanders hin beendet die Salve.
     */
    char(ch, t, value, toScan = true) {
      if (!toScan) {
        keys = [];
        return;
      }
      const last = keys.at(-1);
      if (!last || t - last.t >= BURST_GAP) {
        keys = [];
        before = String(value ?? '');
      }
      keys.push({ ch, t });
    },
    /** andere Taste (Rücktaste, Pfeile …): keine Salve mehr */
    reset() {
      keys = [];
    },
    /** Enter im Scanfeld zum Zeitpunkt t: { code, before } bei einer Scanner-Salve, sonst null; setzt immer zurück */
    enter(t) {
      const k = keys;
      keys = [];
      if (k.length < BURST_MIN || t - k.at(-1).t >= BURST_ENTER) return null;
      return { code: k.map((x) => x.ch).join(''), before };
    }
  };
}

/** Salve, die den Text davor ersetzen muss: nur wenn vorher etwas im Feld stand (sonst bleibt alles beim normalen Enter) */
export const burstReplaces = (hit) => !!hit && String(hit.before).trim() !== '';
