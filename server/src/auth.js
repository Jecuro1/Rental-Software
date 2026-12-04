import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { db } from './db.js';

export function signToken(user) {
  return jwt.sign({ uid: user.id, role: user.role }, config.jwtSecret, { expiresIn: `${config.tokenHours}h` });
}

export function verifyToken(token) {
  try {
    const p = jwt.verify(token, config.jwtSecret);
    const user = db
      .prepare('SELECT id, username, display_name, role, branch_id, active FROM users WHERE id = ?')
      .get(p.uid);
    return user && user.active ? user : null;
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  const user = token && verifyToken(token);
  if (!user) return res.status(401).json({ error: 'Nicht angemeldet' });
  req.user = user;
  next();
}

const RANK = { staff: 1, manager: 2, admin: 3 };
export const requireRole = (role) => (req, res, next) => {
  if ((RANK[req.user?.role] || 0) < RANK[role]) return res.status(403).json({ error: 'Keine Berechtigung' });
  next();
};
