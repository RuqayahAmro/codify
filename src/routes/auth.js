const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const db = require('../lib/db');
const { authenticate, requireRole } = require('../lib/auth');

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' }
});

function assertJwtSecret() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters');
  }
}

function issueToken(user) {
  assertJwtSecret();
  return jwt.sign(
    { sub: String(user.id), id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h', issuer: 'codify-api', audience: 'codify-app' }
  );
}

function setAuthCookie(res, token) {
  res.cookie('codify_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000
  });
}

router.post('/register', loginLimiter, async (req, res, next) => {
  try {
    assertJwtSecret();
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2 || name.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid name and email are required' });
    }
    if (password.length < 10 || password.length > 128 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Password must be 10–128 characters and no more than 72 UTF-8 bytes' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await db.execute(
      'INSERT INTO users (name,email,password_hash,role) VALUES (:name,:email,:passwordHash,:role)',
      { name, email, passwordHash, role: 'student' }
    );
    const user = { id: result.insertId, name, email, role: 'student' };
    setAuthCookie(res, issueToken(user));
    res.status(201).json({ user });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email is already registered' });
    next(error);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    assertJwtSecret();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

    const [rows] = await db.execute(
      'SELECT id,name,email,password_hash,role,is_active FROM users WHERE email=:email LIMIT 1',
      { email }
    );
    const user = rows[0];
    if (!user || !user.is_active || !await bcrypt.compare(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    delete user.password_hash;
    delete user.is_active;
    setAuthCookie(res, issueToken(user));
    res.json({ user });
  } catch (error) { next(error); }
});

router.post('/logout', (_req, res) => {
  res.clearCookie('codify_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  });
  res.status(204).end();
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    assertJwtSecret();
    const [rows] = await db.execute(
      'SELECT id,name,email,role,created_at FROM users WHERE id=:id AND is_active=true',
      { id: req.user.id || req.user.sub }
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    res.json({ user: rows[0] });
  } catch (error) { next(error); }
});

router.patch('/me', authenticate, async (req, res, next) => {
  try {
    const userId = req.user.id || req.user.sub;
    const [[user]] = await db.execute(
      'SELECT id,name,email,password_hash,role FROM users WHERE id=:id AND is_active=true',
      { id: userId }
    );
    if (!user) return res.status(404).json({ error: 'User not found' });

    const name = req.body.name == null ? user.name : String(req.body.name).trim();
    if (name.length < 2 || name.length > 150) return res.status(400).json({ error: 'Name must be 2–150 characters' });

    let passwordHash = user.password_hash;
    if (req.body.new_password != null && req.body.new_password !== '') {
      const currentPassword = String(req.body.current_password || '');
      const newPassword = String(req.body.new_password);
      if (!await bcrypt.compare(currentPassword, user.password_hash)) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
      if (newPassword.length < 10 || newPassword.length > 128 || Buffer.byteLength(newPassword, 'utf8') > 72) {
        return res.status(400).json({ error: 'New password must be 10–128 characters and no more than 72 UTF-8 bytes' });
      }
      passwordHash = await bcrypt.hash(newPassword, 12);
    }

    await db.execute(
      'UPDATE users SET name=:name,password_hash=:passwordHash WHERE id=:id',
      { name, passwordHash, id: userId }
    );
    res.json({ user: { id: user.id, name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/instructors', authenticate, requireRole('admin'), async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2 || name.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid name and email are required' });
    }
    if (password.length < 10 || password.length > 128 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Password must be 10–128 characters and no more than 72 UTF-8 bytes' });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await db.execute(
      'INSERT INTO users (name,email,password_hash,role) VALUES (:name,:email,:passwordHash,:role)',
      { name, email, passwordHash, role: 'instructor' }
    );
    res.status(201).json({
      user: { id: result.insertId, name, email, role: 'instructor' }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email is already registered' });
    next(error);
  }
});

module.exports = router;
