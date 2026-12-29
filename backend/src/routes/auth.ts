import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  clearSessionCookie,
  requireAdmin,
  setSessionCookie,
  signToken,
  type AuthenticatedRequest,
} from '../auth.js';
import { getDb, hashPassword, logAudit, verifyPassword, type UserRecord } from '../db.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again later.' },
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

router.post('/login', loginLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Username and password are required' });
    return;
  }

  const { username, password } = parsed.data;
  const user = getDb()
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(username) as unknown as UserRecord | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    logAudit(username, 'LOGIN_FAILED', 'Invalid credentials', req.ip);
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  const token = signToken(user);
  setSessionCookie(res, token);
  logAudit(user.username, 'LOGIN_SUCCESS', 'Administrator signed in', req.ip);

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      full_name: user.full_name,
      mobile_number: user.mobile_number,
      must_change_password: Boolean(user.must_change_password),
    },
  });
});

router.post('/logout', (req: AuthenticatedRequest, res) => {
  if (req.user) {
    logAudit(req.user.username, 'LOGOUT', 'Administrator signed out', req.ip);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', (req: AuthenticatedRequest, res) => {
  if (!req.user) {
    res.status(401).json({ authenticated: false, user: null });
    return;
  }
  res.json({ authenticated: true, user: req.user });
});

router.post('/change-password', requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    return;
  }

  const db = getDb();
  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.user!.id) as unknown as UserRecord | undefined;

  if (!user || !verifyPassword(parsed.data.currentPassword, user.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?'
  ).run(hashPassword(parsed.data.newPassword), now, user.id);

  logAudit(user.username, 'PASSWORD_CHANGED', 'Administrator updated account password', req.ip);
  res.json({ ok: true, message: 'Password updated successfully' });
});

export default router;
