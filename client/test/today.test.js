// Prüft die Einträge der Heute-Liste im Leerzustand (client/src/desk/today.js, SPEC §9, DESIGN §2.16):
// Reihenfolge, Personenzahl je Zeile, offener Saldo und Anzahlung getrennt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayEntries } from '../src/desk/today.js';

const NOW = new Date(2026, 11, 9, 14, 30);

test('Heute-Liste: In Arbeit → Abholungen → Rückgaben (Überfällige zuerst), Personen je Zeile', () => {
  const rows = todayEntries({
    now: NOW,
    drafts: [{ id: 7, at: NOW.getTime() - 60000, name: 'Max Müller', items: 5, persons: 2, reservation_no: null, pending: null }],
    resv: [
      { id: 3, start_at: '2026-12-09 10:00:00', status: 'confirmed', first_name: 'Max', last_name: 'Müller', reservation_no: 'R-2026-000003', summary: 'Snowboard ×2', qty: 2, prepaid: 50 },
      { id: 4, start_at: '2026-12-09 16:00:00', status: 'open', first_name: 'Anna', last_name: 'Huber', reservation_no: 'R-2026-000004', summary: '', qty: 1, prepaid: 0 },
      { id: 5, start_at: '2026-12-11 09:00:00', status: 'open', first_name: 'Zu', last_name: 'Früh', reservation_no: 'R-2026-000005', qty: 1 },
      { id: 6, start_at: '2026-12-09 09:00:00', status: 'cancelled', first_name: 'Weg', last_name: 'Storniert', reservation_no: 'R-2026-000006', qty: 1 }
    ],
    open: [
      { id: 11, end_at: '2026-12-09 17:00:00', contract_no: 'V-2026-000011', first_name: 'Petra', last_name: 'Gruber', items: 6, items_out: 6, total: 100, paid: 100, persons: 1 },
      { id: 12, end_at: '2026-12-05 17:00:00', contract_no: 'V-2026-000012', first_name: 'Jonas', last_name: 'Berger', items: 4, items_out: 3, total: 80, paid: 61, persons: 2 },
      { id: 13, end_at: '2026-12-12 17:00:00', contract_no: 'V-2026-000013', first_name: 'Später', last_name: 'Fällig', items: 1, items_out: 1, total: 0, paid: 0, persons: 1 }
    ]
  });
  assert.deepEqual(rows.map((r) => r.key), ['d7', 's3', 's4', 'r12', 'r11']);
  assert.deepEqual(rows.map((r) => r.persons), [2, undefined, undefined, 2, 1]);
  const late = rows.find((r) => r.key === 'r12');
  assert.equal(late.late, true);
  assert.equal(late.open, 19);
  assert.equal(late.what, '3 von 4 Geräten offen');
  assert.equal(rows.find((r) => r.key === 'r11').what, '6 Geräte offen');
});

test('Heute-Liste: Anzahlung der Abholung ist kein offener Saldo', () => {
  const [pick] = todayEntries({
    now: NOW,
    resv: [{ id: 3, start_at: '2026-12-09 10:00:00', status: 'confirmed', first_name: 'Max', last_name: 'Müller', reservation_no: 'R-2026-000003', summary: 'Snowboard ×2', qty: 2, prepaid: 50 }]
  });
  assert.equal(pick.type, 'pickup');
  assert.equal(pick.prepaid, 50);
  assert.equal(pick.open, undefined);
  assert.equal(pick.late, true);
});
