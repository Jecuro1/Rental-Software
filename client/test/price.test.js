// Preis-Eingabe streng (map-verleih §23.21: nie still € 0): readPrice (lib/rental/model.js) und das Umformatieren
// eines Betragsfelds beim Verlassen (moneyBlurText, lib/format.js) – Grundlage des Dialogs „Preis ändern“ (Altposition).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPrice } from '../src/lib/rental/model.js';
import { moneyBlurText, parseNum, fmtAmount, fmtMoney, fmtNum } from '../src/lib/format.js';

test('readPrice: Unlesbares ist kein Preis (nie still 0)', () => {
  for (const t of ['abc', '2O', '20 Stk', '', '  ', '-5', '1.234,50', '12,345']) assert.equal(readPrice(t), undefined, t);
  // Gegenprobe: parseNum macht daraus 0 – deshalb darf der Dialog nicht mit parseNum lesen
  assert.equal(parseNum('abc'), 0);
  assert.equal(parseNum('45,-'), 0);
});

test('readPrice: übliche Schreibweisen, 0 bleibt bewusst möglich', () => {
  assert.equal(readPrice('45,-'), 45);
  assert.equal(readPrice('45'), 45);
  assert.equal(readPrice('45,5'), 45.5);
  assert.equal(readPrice('€ 25,50'), 25.5);
  assert.equal(readPrice('0,00'), 0);
  assert.equal(readPrice('0'), 0);
});

test('moneyBlurText mit strengem Leser: Unlesbares bleibt stehen, Lesbares wird sauber', () => {
  assert.equal(moneyBlurText('abc', readPrice), null);
  assert.equal(moneyBlurText('45,-', readPrice), '45,00');
  assert.equal(moneyBlurText(' 45 ', readPrice), '45,00');
  assert.equal(moneyBlurText('45,00', readPrice), null);
  assert.equal(moneyBlurText('', readPrice), null);
});

test('moneyBlurText ohne Leser: Verhalten der übrigen Masken unverändert (parseNum)', () => {
  assert.equal(moneyBlurText('abc'), '0,00');
  assert.equal(moneyBlurText('1.000'), '1000,00');
  assert.equal(moneyBlurText('12,5'), '12,50');
  assert.equal(moneyBlurText('12,50'), null);
  assert.equal(moneyBlurText('  '), null);
});

test('fmtAmount: große Anzeigen mit Tausenderpunkt wie fmtMoney, Eingabefelder (fmtNum) ohne', () => {
  assert.equal(fmtAmount(1428), '1.428,00');
  assert.equal(fmtAmount(49), '49,00');
  assert.equal(fmtAmount(-12.5), '12,50');
  assert.equal(fmtAmount(0.004), '0,00');
  assert.equal(fmtMoney(1428), `€\u00a0${fmtAmount(1428)}`);
  assert.equal(fmtNum(1428), '1428,00');
});
