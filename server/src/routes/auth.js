import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, audit, getSettings } from '../db.js';
import { signToken, requireAuth } from '../auth.js';
import { httpError } from '../util.js';

const r = Router();

// Einfacher Schutz gegen Durchprobieren von Passwörtern
const attempts = new Map();
function throttle(key) {
  const a = attempts.get(key) || { n: 0, until: 0 };
  if (a.until > Date.now()) throw httpError(429, 'Zu viele Versuche – bitte kurz warten');
  return a;
}
function fail(key, a) {
  a.n += 1;
  if (a.n >= 5) {
    a.until = Date.now() + 60_000;
    a.n = 0;
  }
  attempts.set(key, a);
}

const publicUser = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, role: u.role, branch_id: u.branch_id });

r.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const key = `${req.ip}:${username}`;
  const a = throttle(key);
  const u = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(username || ''));
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    fail(key, a);
    throw httpError(401, 'Benutzername oder Passwort falsch');
  }
  attempts.delete(key);
  audit(u.id, 'login');
  res.json({ token: signToken(u), user: publicUser(u) });
});

/** Schneller Benutzerwechsel an der Theke per PIN */
r.post('/pin', (req, res) => {
  const { user_id, pin } = req.body || {};
  const key = `${req.ip}:pin:${user_id}`;
  const a = throttle(key);
  const u = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(user_id);
  if (!u || !u.pin_hash || !bcrypt.compareSync(String(pin || ''), u.pin_hash)) {
    fail(key, a);
    throw httpError(401, 'PIN falsch');
  }
  attempts.delete(key);
  audit(u.id, 'login_pin');
  res.json({ token: signToken(u), user: publicUser(u) });
});

/** Öffentliche Infos für den Login-Bildschirm */
r.get('/info', (req, res) => {
  const s = getSettings();
  res.json({
    company_name: s.company_name,
    pin_users: db.prepare('SELECT id, display_name FROM users WHERE active = 1 AND pin_hash IS NOT NULL ORDER BY display_name').all()
  });
});

r.get('/me', requireAuth, (req, res) => res.json(publicUser(req.user)));

r.post('/password', requireAuth, (req, res) => {
  const { old_password, new_password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(old_password || ''), u.password_hash)) throw httpError(401, 'Altes Passwort falsch');
  if (!new_password || String(new_password).length < 4) throw httpError(400, 'Neues Passwort zu kurz (min. 4 Zeichen)');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(new_password, 10), u.id);
  audit(u.id, 'password_change');
  res.json({ ok: true });
});

export default r;
