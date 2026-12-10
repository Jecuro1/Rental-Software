// Prüft einheitliche Bezeichnungen (Begriffe-Befund): Artikelname gleich in Raster, Ohne-Barcode-Dialog und Scan-Meldungen
// (lib/format.js articleName/articleLabel, desk/contracts.js itemLabel) und ein Etikett für offene bzw. überfällige
// Verleihe eines Kunden (openRentalsTag, Zählung countOverdue aus lib/overdue.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleName, articleLabel, openRentalsTag } from '../src/lib/format.js';
import { itemLabel } from '../src/desk/contracts.js';
import { countOverdue } from '../src/lib/overdue.js';

const ski = { brand: 'Head', model: 'Supershape e-Rally', length_cm: 157, size: null, category_name: 'Ski Premium' };

test('Artikelname: Marke und Modell mit Leerzeichen – Raster und Dialog gleich, Maße abgesetzt', () => {
  assert.equal(articleName(ski), 'Head Supershape e-Rally');
  assert.equal(itemLabel(ski), 'Head Supershape e-Rally');
  assert.equal(articleLabel(ski), 'Head Supershape e-Rally · 157 cm');
  assert.ok(articleLabel(ski).startsWith(itemLabel(ski)));
  assert.equal(articleLabel({ brand: 'Uvex', model: null, size: 'M' }), 'Uvex · M');
  // ohne Marke/Modell: Raster nennt die Kategorie, der Dialog nur die Maße
  assert.equal(itemLabel({ category_name: 'Helm' }), 'Helm');
  assert.equal(articleLabel({ length_cm: 120 }), '120 cm');
  assert.equal(articleName(null), '');
});

test('Etikett offene Verleihe: überfällig rot vor „offen“, sonst „n offen“, ohne nichts', () => {
  assert.deepEqual(openRentalsTag(4, 4), { text: '4 überfällig', over: true, title: '4 überfällig' });
  assert.deepEqual(openRentalsTag(3, 1), { text: '1 überfällig', over: true, title: '3 offene Verleihe, davon 1 überfällig' });
  assert.deepEqual(openRentalsTag(2, 0), { text: '2 offen', over: false, title: '2 offene Verleihe' });
  assert.deepEqual(openRentalsTag(1, undefined), { text: '1 offen', over: false, title: '1 offener Verleih' });
  assert.equal(openRentalsTag(0, 0), null);
  assert.equal(openRentalsTag(undefined, undefined), null);
});

test('überfällige Verleihe je Kunde zählen (jeder Verleih einmal)', () => {
  const list = [{ id: 1, customer_id: 2 }, { id: 2, customer_id: 2 }, { id: 1, customer_id: 2 }, { id: 3, customer_id: 5 }, { id: 4 }];
  assert.deepEqual(countOverdue(list), { 2: 2, 5: 1 });
  assert.deepEqual(countOverdue(null), {});
});
