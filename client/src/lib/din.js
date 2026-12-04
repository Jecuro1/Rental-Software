// Kopie von server/src/din.js – sofortige Berechnung in der Oberfläche (Server rechnet beim Speichern erneut)
/**
 * Z-Wert / Bindungseinstellung nach ISO 11088 (Tabellenverfahren).
 * Ergebnis ist ein Vorschlag – die Einstellung muss vom Techniker geprüft werden.
 */

const CODES = 'ABCDEFGHIJKLMNO'.split('');

// Gewicht (kg) -> Code
const WEIGHT = [
  [13, 'A'], [17, 'B'], [21, 'C'], [25, 'D'], [30, 'E'], [35, 'F'],
  [41, 'G'], [48, 'H'], [57, 'I'], [66, 'J'], [78, 'K'], [94, 'L'], [Infinity, 'M']
];
// Größe (cm) -> Code
const HEIGHT = [
  [148, 'H'], [157, 'I'], [166, 'J'], [178, 'K'], [194, 'L'], [Infinity, 'M']
];
// Sohlenlänge-Spalten (mm)
const SOLE = [230, 250, 270, 290, 310, 330, Infinity];

// Z-Werte je Code und Sohlenlängen-Spalte (null = nicht definiert)
const TABLE = {
  A: [0.75, 0.75, null, null, null, null, null],
  B: [1, 0.75, 0.75, null, null, null, null],
  C: [1.5, 1.25, 1.25, 1, null, null, null],
  D: [2, 1.75, 1.5, 1.5, 1.25, null, null],
  E: [2.5, 2.25, 2, 1.75, 1.5, 1.5, null],
  F: [3, 2.75, 2.5, 2.25, 2, 1.75, 1.75],
  G: [null, 3.5, 3, 2.75, 2.5, 2.25, 2],
  H: [null, null, 3.5, 3, 3, 2.75, 2.5],
  I: [null, null, 4.5, 4, 3.5, 3.5, 3],
  J: [null, null, 5.5, 5, 4.5, 4, 3.5],
  K: [null, null, 6.5, 6, 5.5, 5, 4.5],
  L: [null, null, 7.5, 7, 6.5, 6, 5.5],
  M: [null, null, null, 8.5, 8, 7, 6.5],
  N: [null, null, null, 10, 9.5, 8.5, 8],
  O: [null, null, null, 11.5, 11, 10, 9.5]
};

const lookup = (ranges, v) => ranges.find(([max]) => v <= max)[1];

/**
 * @param {object} p
 * @param {number} p.weightKg
 * @param {number} p.heightCm
 * @param {number} p.age
 * @param {string} p.skierType  '-1' | '1' | '2' | '3'
 * @param {number} p.soleLengthMm
 */
export function calculateDin({ weightKg, heightCm, age, skierType = '1', soleLengthMm }) {
  if (!weightKg || !soleLengthMm) return { error: 'Gewicht und Sohlenlänge erforderlich' };

  let idx = CODES.indexOf(lookup(WEIGHT, weightKg));
  if (heightCm) {
    // Bei Abweichung gilt der "höhere" (= kleinere) Code
    idx = Math.min(idx, CODES.indexOf(lookup(HEIGHT, heightCm)));
  }
  const baseCode = CODES[idx];

  const typeShift = { '-1': -1, 'I-': -1, '1': 0, I: 0, '2': 1, II: 1, '3': 2, III: 2, 'III+': 3 }[String(skierType)] ?? 0;
  idx += typeShift;
  if (age && (age >= 50 || age <= 9)) idx -= 1;
  idx = Math.max(0, Math.min(CODES.length - 1, idx));

  const code = CODES[idx];
  const col = SOLE.findIndex((max) => soleLengthMm <= max);
  const row = TABLE[code];
  let din = row[col];
  if (din == null) {
    // Nächstgelegenen definierten Wert der Zeile verwenden
    let best = null;
    let bestDist = Infinity;
    row.forEach((v, i) => {
      if (v != null && Math.abs(i - col) < bestDist) {
        best = v;
        bestDist = Math.abs(i - col);
      }
    });
    din = best;
  }
  return { baseCode, code, din, soleColumn: col };
}

export function ageFrom(birth) {
  if (!birth) return null;
  const year = typeof birth === 'number' ? birth : new Date(birth).getFullYear();
  if (!year || Number.isNaN(year)) return null;
  return new Date().getFullYear() - year;
}
