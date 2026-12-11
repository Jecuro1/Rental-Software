import { Router } from 'express';
import { db, nextNumber, audit, getSettings } from '../db.js';
import { httpError, toLocal } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';
import { priceFor, rentalDays, recalcRental, round2, applyGroupAutomation } from '../pricing.js';
import { calculateDin, ageFrom } from '../din.js';

const r = Router();

const OPEN = "('active','partial')";

function loadRental(id) {
  const rental = db
    .prepare(
      `SELECT r.*, u.display_name AS user_name, b.name AS branch_name FROM rentals r
       LEFT JOIN users u ON u.id = r.user_id LEFT JOIN branches b ON b.id = r.branch_id WHERE r.id = ?`
    )
    .get(id);
  if (!rental) throw httpError(404, 'Verleih nicht gefunden');
  rental.customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(rental.customer_id);
  rental.persons = db.prepare('SELECT * FROM rental_persons WHERE rental_id = ? ORDER BY id').all(id);
  rental.items = db
    .prepare(
      `SELECT ri.*, a.barcode, a.barcode2, a.brand, a.model, a.size, a.length_cm, a.status AS article_status,
        c.name AS category_name, c.color AS category_color, c.needs_din
       FROM rental_items ri JOIN articles a ON a.id = ri.article_id JOIN categories c ON c.id = ri.category_id
       WHERE ri.rental_id = ? ORDER BY ri.person_id, c.sort, ri.id`
    )
    .all(id);
  rental.payments = db
    .prepare(
      `SELECT p.*, u.display_name AS user_name FROM payments p LEFT JOIN users u ON u.id = p.user_id
       WHERE p.ref_type IN ('rental','deposit','deposit_return') AND p.ref_id = ? ORDER BY p.created_at`
    )
    .all(id);
  rental.balance = round2(rental.total - rental.paid);
  rental.overdue = ['active', 'partial'].includes(rental.status) && new Date(rental.end_at) < new Date();
  return rental;
}

function articleByBarcodeOrId({ barcode, article_id }) {
  const a = article_id
    ? db.prepare('SELECT * FROM articles WHERE id = ?').get(article_id)
    : db
        .prepare('SELECT * FROM articles WHERE barcode = @c OR barcode2 = @c ORDER BY barcode = @c DESC LIMIT 1')
        .get({ c: String(barcode || '').trim() });
  if (!a) throw httpError(404, `Artikel ${barcode || article_id} nicht gefunden`);
  return a;
}

function assertRentable(a) {
  // Artikelstatus (Zustand) und Service-Sperre aus dem Artikel-Fenster
  if (a.service_lock) throw httpError(409, `Artikel ${a.barcode} hat eine Service-Sperre`);
  if (['Defekt', 'Gestohlen', 'Abgängig'].includes(a.item_state)) throw httpError(409, `Artikel ${a.barcode} ist nicht verleihbar (${a.item_state})`);
  // Mehrfachverleih: Artikel darf gleichzeitig in mehreren Verleihen stehen
  if (a.status === 'rented' && a.multi_rent) return;
  if (a.status === 'rented') throw httpError(409, `Artikel ${a.barcode} ist bereits verliehen`);
  if (['retired', 'sold', 'defect'].includes(a.status)) throw httpError(409, `Artikel ${a.barcode} ist nicht verfügbar (${a.status})`);
}

function addPayment({ ref_type, ref_id, customer_id, user, amount, method = 'bar', text }) {
  const s = getSettings();
  db.prepare(
    `INSERT INTO payments(ref_type, ref_id, customer_id, branch_id, user_id, amount, method, tax_rate, text)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).run(ref_type, ref_id, customer_id, user.branch_id, user.id, round2(amount), method, s.tax_rate ?? 20, text || null);
}

function issueItem(rentalId, person, article, { price, days, start_at, din }) {
  assertRentable(article);
  const p = price != null && price !== '' ? Number(price) : priceFor(article.category_id, days, start_at);
  db.prepare(
    'INSERT INTO rental_items(rental_id, person_id, article_id, category_id, price, din) VALUES (?,?,?,?,?,?)'
  ).run(rentalId, person ?? null, article.id, article.category_id, round2(p), din ?? null);
  db.prepare("UPDATE articles SET status = 'rented' WHERE id = ?").run(article.id);
}

function applyInsurance(rentalId) {
  const r = db.prepare('SELECT * FROM rentals WHERE id = ?').get(rentalId);
  if (!r.insurance) return;
  const pct = Number(getSettings().insurance_percent || 0);
  const items = db.prepare('SELECT COALESCE(SUM(price),0) s FROM rental_items WHERE rental_id = ?').get(rentalId).s;
  const base = items - (items * (r.discount_percent || 0)) / 100;
  db.prepare('UPDATE rentals SET insurance_fee = ? WHERE id = ?').run(round2((base * pct) / 100), rentalId);
}

/* ---------------- Liste ---------------- */

r.get('/', (req, res) => {
  const where = [];
  const p = {};
  const now = toLocal();
  switch (req.query.filter) {
    case 'open':
      where.push(`r.status IN ${OPEN}`);
      break;
    case 'overdue':
      where.push(`r.status IN ${OPEN} AND r.end_at < @now`);
      p.now = now;
      break;
    case 'due_today':
      where.push(`r.status IN ${OPEN} AND date(r.end_at) = date(@now)`);
      p.now = now;
      break;
    case 'unpaid':
      where.push(`r.status != 'cancelled' AND r.total - r.paid > 0.009`);
      break;
    case 'closed':
      where.push(`r.status = 'closed'`);
      break;
    default:
      break;
  }
  if (req.query.q) {
    where.push(`(r.contract_no LIKE @q OR c.last_name LIKE @q OR c.first_name LIKE @q OR c.phone LIKE @q OR c.hotel LIKE @q)`);
    p.q = `%${req.query.q}%`;
  }
  if (req.query.from) {
    where.push('date(r.start_at) >= date(@from)');
    p.from = req.query.from;
  }
  if (req.query.to) {
    where.push('date(r.start_at) <= date(@to)');
    p.to = req.query.to;
  }
  p.limit = Math.min(Number(req.query.limit) || 200, 2000);
  const rows = db
    .prepare(
      `SELECT r.id, r.contract_no, r.status, r.start_at, r.end_at, r.days, r.total, r.paid, r.deposit, r.deposit_returned,
        c.id AS customer_id, c.first_name, c.last_name, c.phone, c.hotel,
        (SELECT COUNT(*) FROM rental_items WHERE rental_id = r.id) AS items,
        (SELECT COUNT(*) FROM rental_items WHERE rental_id = r.id AND returned_at IS NULL) AS items_out,
        (SELECT COUNT(*) FROM rental_persons WHERE rental_id = r.id) AS persons
       FROM rentals r JOIN customers c ON c.id = r.customer_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY CASE WHEN r.status IN ${OPEN} THEN r.end_at END ASC, r.start_at DESC LIMIT @limit`
    )
    .all(p);
  res.json(rows);
});

r.get('/:id', (req, res) => res.json(loadRental(req.params.id)));

/* ---------------- Neuer Vertrag ---------------- */

r.post('/', (req, res) => {
  const b = req.body;
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(b.customer_id);
  if (!customer) throw httpError(400, 'Bitte Kunde wählen');
  if (customer.blocked) throw httpError(409, 'Kunde ist gesperrt');
  const persons = Array.isArray(b.persons) ? b.persons : [];
  const itemCount = persons.reduce((s, p) => s + (p.items?.length || 0), 0);
  if (!itemCount) throw httpError(400, 'Mindestens ein Artikel erforderlich');

  const start_at = toLocal(b.start_at || new Date());
  const end_at = toLocal(b.end_at || new Date());
  if (end_at < start_at) throw httpError(400, 'Rückgabe liegt vor Mietbeginn');
  const days = rentalDays(start_at, end_at);

  const id = db.transaction(() => {
    const contract_no = nextNumber('rental', 'V');
    const rentalId = db
      .prepare(
        `INSERT INTO rentals(contract_no, customer_id, branch_id, user_id, reservation_id, status, start_at, end_at, days,
          discount_percent, insurance, deposit, deposit_type, notes, signature)
         VALUES (?,?,?,?,?,'active',?,?,?,?,?,?,?,?,?)`
      )
      .run(
        contract_no, customer.id, req.user.branch_id, req.user.id, b.reservation_id || null, start_at, end_at, days,
        Number(b.discount_percent ?? customer.discount_percent ?? 0), b.insurance ? 1 : 0, Number(b.deposit || 0),
        b.deposit_type || null, b.notes || null, b.signature || null
      ).lastInsertRowid;

    const seen = new Set();
    for (const person of persons) {
      if (!person.items?.length) continue;
      let din = person.din ?? null;
      let code = person.skier_code ?? null;
      if (din == null && person.weight_kg && person.sole_length_mm) {
        const calc = calculateDin({
          weightKg: Number(person.weight_kg),
          heightCm: Number(person.height_cm) || null,
          age: ageFrom(person.birth_year),
          skierType: person.skier_type || '1',
          soleLengthMm: Number(person.sole_length_mm)
        });
        din = calc.din ?? null;
        code = calc.code ?? null;
      }
      const personId = db
        .prepare(
          `INSERT INTO rental_persons(rental_id, name, birth_year, height_cm, weight_kg, shoe_size, sole_length_mm, skier_type, din, skier_code)
           VALUES (?,?,?,?,?,?,?,?,?,?)`
        )
        .run(
          rentalId, person.name || `${customer.first_name || ''} ${customer.last_name}`.trim(), person.birth_year || null,
          person.height_cm || null, person.weight_kg || null, person.shoe_size || null, person.sole_length_mm || null,
          person.skier_type || null, din, code
        ).lastInsertRowid;
      for (const it of person.items) {
        const a = articleByBarcodeOrId(it);
        if (seen.has(a.id)) throw httpError(409, `Artikel ${a.barcode} doppelt erfasst`);
        seen.add(a.id);
        const cat = db.prepare('SELECT needs_din FROM categories WHERE id = ?').get(a.category_id);
        issueItem(rentalId, personId, a, { price: it.price, days, start_at, din: cat.needs_din ? din : null });
      }
    }

    applyInsurance(rentalId);
    recalcRental(rentalId);

    if (b.reservation_id) {
      db.prepare("UPDATE reservations SET status = 'picked_up', rental_id = ? WHERE id = ?").run(rentalId, b.reservation_id);
      const prepaid = db.prepare('SELECT prepaid FROM reservations WHERE id = ?').get(b.reservation_id)?.prepaid || 0;
      if (prepaid > 0) db.prepare('UPDATE rentals SET paid = paid + ? WHERE id = ?').run(prepaid, rentalId);
    }

    if (b.payment?.amount > 0) {
      addPayment({
        ref_type: 'rental', ref_id: rentalId, customer_id: customer.id, user: req.user,
        amount: b.payment.amount, method: b.payment.method, text: `Miete ${contract_no}`
      });
      db.prepare('UPDATE rentals SET paid = paid + ? WHERE id = ?').run(round2(b.payment.amount), rentalId);
    }
    if (Number(b.deposit) > 0 && b.deposit_type === 'bar') {
      addPayment({
        ref_type: 'deposit', ref_id: rentalId, customer_id: customer.id, user: req.user,
        amount: b.deposit, method: 'bar', text: `Kaution ${contract_no}`
      });
    }

    // Kundendaten (Körperdaten) für das nächste Mal merken
    const main = persons.find((p) => p.is_customer) || null;
    if (main) {
      db.prepare(
        `UPDATE customers SET height_cm = COALESCE(?, height_cm), weight_kg = COALESCE(?, weight_kg), shoe_size = COALESCE(?, shoe_size),
         sole_length_mm = COALESCE(?, sole_length_mm), skier_type = COALESCE(?, skier_type), updated_at = ? WHERE id = ?`
      ).run(main.height_cm || null, main.weight_kg || null, main.shoe_size || null, main.sole_length_mm || null, main.skier_type || null, toLocal(), customer.id);
    }
    return rentalId;
  })();

  audit(req.user.id, 'create', 'rental', id);
  emitChange('rentals', 'articles', 'categories', 'reservations', 'payments');
  res.status(201).json(loadRental(id));
});

/* ---------------- Artikel hinzufügen / entfernen / tauschen ---------------- */

r.post('/:id/items', (req, res) => {
  const rental = loadRental(req.params.id);
  if (!['active', 'partial'].includes(rental.status)) throw httpError(409, 'Verleih ist nicht offen');
  db.transaction(() => {
    const a = articleByBarcodeOrId(req.body);
    let personId = req.body.person_id || rental.persons[0]?.id;
    if (!personId) {
      personId = db
        .prepare('INSERT INTO rental_persons(rental_id, name) VALUES (?,?)')
        .run(rental.id, `${rental.customer.first_name || ''} ${rental.customer.last_name}`.trim()).lastInsertRowid;
    }
    const person = db.prepare('SELECT * FROM rental_persons WHERE id = ?').get(personId);
    const cat = db.prepare('SELECT needs_din FROM categories WHERE id = ?').get(a.category_id);
    const remaining = rentalDays(new Date() > new Date(rental.start_at) ? new Date() : rental.start_at, rental.end_at);
    issueItem(rental.id, personId, a, { price: req.body.price, days: remaining, start_at: rental.start_at, din: cat.needs_din ? person?.din : null });
    if (rental.status === 'partial') db.prepare("UPDATE rentals SET status = 'active' WHERE id = ?").run(rental.id);
    applyInsurance(rental.id);
    recalcRental(rental.id);
  })();
  emitChange('rentals', 'articles', 'categories');
  res.json(loadRental(rental.id));
});

r.delete('/:id/items/:itemId', (req, res) => {
  const item = db.prepare('SELECT * FROM rental_items WHERE id = ? AND rental_id = ?').get(req.params.itemId, req.params.id);
  if (!item) throw httpError(404, 'Position nicht gefunden');
  if (item.returned_at) throw httpError(409, 'Position bereits zurückgegeben');
  db.transaction(() => {
    db.prepare('DELETE FROM rental_items WHERE id = ?').run(item.id);
    db.prepare("UPDATE articles SET status = 'available' WHERE id = ?").run(item.article_id);
    applyInsurance(item.rental_id);
    recalcRental(item.rental_id);
    closeIfDone(item.rental_id);
  })();
  audit(req.user.id, 'remove_item', 'rental', item.rental_id, { article_id: item.article_id });
  emitChange('rentals', 'articles', 'categories');
  res.json(loadRental(item.rental_id));
});

/** Artikel tauschen (z.B. Schuh passt nicht, Upgrade auf Premium-Ski) */
r.post('/:id/swap', (req, res) => {
  const rental = loadRental(req.params.id);
  const old = rental.items.find((i) => i.id === Number(req.body.item_id));
  if (!old || old.returned_at) throw httpError(404, 'Offene Position nicht gefunden');
  db.transaction(() => {
    const a = articleByBarcodeOrId(req.body);
    assertRentable(a);
    const now = toLocal();
    const sameCat = a.category_id === old.category_id;
    const price = sameCat ? old.price : priceFor(a.category_id, rental.days, rental.start_at);
    db.prepare('UPDATE rental_items SET returned_at = ?, returned_by = ?, price = 0, damage_note = COALESCE(damage_note, ?) WHERE id = ?').run(
      now, req.user.id, 'getauscht', old.id
    );
    db.prepare("UPDATE articles SET status = 'available' WHERE id = ?").run(old.article_id);
    db.prepare(
      'INSERT INTO rental_items(rental_id, person_id, article_id, category_id, price, din, swapped_from) VALUES (?,?,?,?,?,?,?)'
    ).run(rental.id, old.person_id, a.id, a.category_id, price, old.din, old.id);
    db.prepare("UPDATE articles SET status = 'rented' WHERE id = ?").run(a.id);
    applyInsurance(rental.id);
    recalcRental(rental.id);
  })();
  audit(req.user.id, 'swap', 'rental', rental.id, { from: old.barcode, to: req.body.barcode });
  emitChange('rentals', 'articles', 'categories');
  res.json(loadRental(rental.id));
});

/* ---------------- Verlängern ---------------- */

r.post('/:id/extend', (req, res) => {
  const rental = loadRental(req.params.id);
  if (!['active', 'partial'].includes(rental.status)) throw httpError(409, 'Verleih ist nicht offen');
  const end_at = toLocal(req.body.end_at);
  if (end_at < rental.start_at) throw httpError(400, 'Ungültiges Enddatum');
  const days = rentalDays(rental.start_at, end_at);
  db.transaction(() => {
    db.prepare('UPDATE rentals SET end_at = ?, days = ? WHERE id = ?').run(end_at, days, rental.id);
    for (const it of rental.items) {
      if (it.returned_at || it.swapped_from) continue;
      db.prepare('UPDATE rental_items SET price = ? WHERE id = ?').run(priceFor(it.category_id, days, rental.start_at), it.id);
    }
    applyInsurance(rental.id);
    recalcRental(rental.id);
  })();
  audit(req.user.id, 'extend', 'rental', rental.id, { from: rental.end_at, to: end_at });
  emitChange('rentals');
  res.json(loadRental(rental.id));
});

/* ---------------- Rücknahme ---------------- */

function closeIfDone(rentalId) {
  const open = db.prepare('SELECT COUNT(*) n FROM rental_items WHERE rental_id = ? AND returned_at IS NULL').get(rentalId).n;
  const total = db.prepare('SELECT COUNT(*) n FROM rental_items WHERE rental_id = ?').get(rentalId).n;
  const status = open === 0 ? 'closed' : open < total ? 'partial' : 'active';
  db.prepare(`UPDATE rentals SET status = ?, closed_at = ${status === 'closed' ? "datetime('now','localtime')" : 'NULL'} WHERE id = ? AND status IN ${OPEN}`).run(
    status,
    rentalId
  );
  return status;
}

/** Verspätungsgebühr für eine Position */
function lateFeeFor(rental, item, returnedAt) {
  const s = getSettings();
  const grace = Number(s.grace_minutes ?? 60) * 60000;
  if (new Date(returnedAt).getTime() <= new Date(rental.end_at).getTime() + grace) return 0;
  const actualDays = rentalDays(rental.start_at, returnedAt);
  if (actualDays <= rental.days) return 0;
  return round2(priceFor(item.category_id, actualDays, rental.start_at) - priceFor(item.category_id, rental.days, rental.start_at));
}

function returnItem(item, rental, user, { damage_note, damage_fee, to_service, waive_late_fee }) {
  const now = toLocal();
  const late = waive_late_fee ? 0 : lateFeeFor(rental, item, now);
  db.prepare('UPDATE rental_items SET returned_at = ?, returned_by = ?, damage_note = ?, damage_fee = ? WHERE id = ?').run(
    now, user.id, damage_note || null, round2(Number(damage_fee) || 0), item.id
  );
  let status = to_service || damage_note ? 'service' : 'available';
  // Mehrfachverleih: solange der Artikel noch in einem anderen Verleih offen ist, bleibt er „verliehen“
  if (status === 'available' && db.prepare('SELECT 1 FROM rental_items WHERE article_id = ? AND returned_at IS NULL AND id != ?').get(item.article_id, item.id)) status = 'rented';
  db.prepare(
    'UPDATE articles SET status = ?, rental_count = rental_count + 1, rental_days = rental_days + ?, revenue = revenue + ? WHERE id = ?'
  ).run(status, rentalDays(rental.start_at, now), item.price, item.article_id);
  if (status === 'service') {
    db.prepare(
      `INSERT INTO service_orders(order_no, article_id, branch_id, user_id, kind, equipment, notes)
       VALUES (?,?,?,?, 'internal', ?, ?)`
    ).run(nextNumber('service', 'S'), item.article_id, user.branch_id, user.id, `${item.brand || ''} ${item.model || ''} (${item.barcode})`.trim(), damage_note || 'Nach Rückgabe prüfen');
  }
  applyGroupAutomation(item.article_id);
  if (late) db.prepare('UPDATE rentals SET late_fee = late_fee + ? WHERE id = ?').run(late, rental.id);
  return late;
}

/** Rücknahme per Scan – findet den offenen Vertrag automatisch */
r.post('/return', (req, res) => {
  const code = String(req.body.barcode || '').trim();
  const item = db
    .prepare(
      `SELECT ri.*, a.barcode, a.brand, a.model FROM rental_items ri JOIN articles a ON a.id = ri.article_id
       JOIN rentals r ON r.id = ri.rental_id
       WHERE (a.barcode = @c OR a.barcode2 = @c) AND ri.returned_at IS NULL AND r.status IN ${OPEN}
       ORDER BY a.barcode = @c DESC, ri.issued_at LIMIT 1`
    )
    .get({ c: code });
  if (!item) throw httpError(404, `Kein offener Verleih für Artikel ${code}`);
  const rental = db.prepare('SELECT * FROM rentals WHERE id = ?').get(item.rental_id);
  let late = 0;
  let status;
  db.transaction(() => {
    late = returnItem(item, rental, req.user, req.body);
    recalcRental(rental.id);
    status = closeIfDone(rental.id);
  })();
  audit(req.user.id, 'return', 'rental', rental.id, { barcode: code });
  emitChange('rentals', 'articles', 'categories', 'service');
  res.json({ item: { ...item, returned: true }, late_fee: late, rental_status: status, rental: loadRental(rental.id) });
});

r.post('/:id/return-all', (req, res) => {
  const rental = db.prepare('SELECT * FROM rentals WHERE id = ?').get(req.params.id);
  if (!rental) throw httpError(404, 'Verleih nicht gefunden');
  const items = db
    .prepare(
      `SELECT ri.*, a.barcode, a.brand, a.model FROM rental_items ri JOIN articles a ON a.id = ri.article_id
       WHERE ri.rental_id = ? AND ri.returned_at IS NULL`
    )
    .all(rental.id);
  db.transaction(() => {
    for (const it of items) returnItem(it, rental, req.user, { waive_late_fee: req.body.waive_late_fee });
    recalcRental(rental.id);
    closeIfDone(rental.id);
  })();
  audit(req.user.id, 'return_all', 'rental', rental.id);
  emitChange('rentals', 'articles', 'categories', 'service');
  res.json(loadRental(rental.id));
});

/* ---------------- Zahlung / Kaution / Rabatt ---------------- */

r.post('/:id/pay', (req, res) => {
  const rental = loadRental(req.params.id);
  const amount = round2(Number(req.body.amount));
  if (!amount) throw httpError(400, 'Betrag fehlt');
  db.transaction(() => {
    addPayment({
      ref_type: 'rental', ref_id: rental.id, customer_id: rental.customer_id, user: req.user, amount,
      method: req.body.method, text: `${amount < 0 ? 'Rückerstattung' : 'Zahlung'} ${rental.contract_no}`
    });
    db.prepare('UPDATE rentals SET paid = paid + ? WHERE id = ?').run(amount, rental.id);
  })();
  emitChange('rentals', 'payments');
  res.json(loadRental(rental.id));
});

r.post('/:id/deposit-return', (req, res) => {
  const rental = loadRental(req.params.id);
  if (rental.deposit_returned) throw httpError(409, 'Kaution bereits zurückgegeben');
  db.transaction(() => {
    if (rental.deposit > 0 && rental.deposit_type === 'bar') {
      addPayment({
        ref_type: 'deposit_return', ref_id: rental.id, customer_id: rental.customer_id, user: req.user,
        amount: -rental.deposit, method: 'bar', text: `Kaution zurück ${rental.contract_no}`
      });
    }
    db.prepare('UPDATE rentals SET deposit_returned = 1 WHERE id = ?').run(rental.id);
  })();
  emitChange('rentals', 'payments');
  res.json(loadRental(rental.id));
});

r.put('/:id', (req, res) => {
  const rental = loadRental(req.params.id);
  const b = req.body;
  db.transaction(() => {
    if (b.discount_percent != null) {
      if (Number(b.discount_percent) > 20 && req.user.role === 'staff') throw httpError(403, 'Rabatt > 20 % nur durch Leitung');
      db.prepare('UPDATE rentals SET discount_percent = ? WHERE id = ?').run(Number(b.discount_percent), rental.id);
    }
    if (b.insurance != null) db.prepare('UPDATE rentals SET insurance = ?, insurance_fee = 0 WHERE id = ?').run(b.insurance ? 1 : 0, rental.id);
    if (b.late_fee != null) db.prepare('UPDATE rentals SET late_fee = ? WHERE id = ?').run(Number(b.late_fee), rental.id);
    if (b.notes !== undefined) db.prepare('UPDATE rentals SET notes = ? WHERE id = ?').run(b.notes, rental.id);
    if (b.signature !== undefined) db.prepare('UPDATE rentals SET signature = ? WHERE id = ?').run(b.signature, rental.id);
    if (Array.isArray(b.prices)) {
      for (const p of b.prices) db.prepare('UPDATE rental_items SET price = ? WHERE id = ? AND rental_id = ?').run(round2(p.price), p.id, rental.id);
    }
    if (Array.isArray(b.persons)) {
      for (const p of b.persons) {
        db.prepare('UPDATE rental_persons SET din = ?, name = COALESCE(?, name) WHERE id = ? AND rental_id = ?').run(p.din ?? null, p.name || null, p.id, rental.id);
        db.prepare('UPDATE rental_items SET din = ? WHERE person_id = ? AND din IS NOT NULL').run(p.din ?? null, p.id);
      }
    }
    applyInsurance(rental.id);
    recalcRental(rental.id);
  })();
  audit(req.user.id, 'update', 'rental', rental.id, { ...b, signature: b.signature ? '[Unterschrift]' : undefined });
  emitChange('rentals');
  res.json(loadRental(rental.id));
});

r.post('/:id/cancel', requireRole('manager'), (req, res) => {
  const rental = loadRental(req.params.id);
  if (rental.status === 'cancelled') throw httpError(409, 'Bereits storniert');
  db.transaction(() => {
    for (const it of rental.items) {
      if (!it.returned_at) db.prepare("UPDATE articles SET status = 'available' WHERE id = ?").run(it.article_id);
    }
    db.prepare("UPDATE rental_items SET returned_at = COALESCE(returned_at, datetime('now','localtime')) WHERE rental_id = ?").run(rental.id);
    db.prepare("UPDATE rentals SET status = 'cancelled', closed_at = datetime('now','localtime') WHERE id = ?").run(rental.id);
  })();
  audit(req.user.id, 'cancel', 'rental', rental.id, { reason: req.body.reason });
  emitChange('rentals', 'articles', 'categories');
  res.json(loadRental(rental.id));
});

export default r;
