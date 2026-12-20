import { createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { sessionSecret } from './config.js';
import { DomainError } from './errors.js';

const scryptAsync = promisify(scrypt);
export const SESSION_COOKIE = 'catraca_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, expectedHex] = String(stored || '').split(':');
  if (!salt || !expectedHex) return false;
  const derived = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function sign(payload) {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

export function sessionCookieValue(userId) {
  const payload = Buffer.from(
    JSON.stringify({ userId, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function sessionSetCookieHeader(userId) {
  return `${SESSION_COOKIE}=${sessionCookieValue(userId)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
}

export function sessionClearCookieHeader() {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) cookies[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return cookies;
}

export function sessionUserId(req) {
  const raw = parseCookies(req)[SESSION_COOKIE];
  if (!raw) return null;
  const [payload, signature] = raw.split('.');
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.userId || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.userId;
  } catch {
    return null;
  }
}

export async function currentUser(pool, req) {
  const userId = sessionUserId(req);
  if (!userId) return null;
  const { rows } = await pool.query(
    'SELECT id, name, email, role FROM users WHERE id = $1',
    [userId],
  );
  return rows[0] || null;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Cadastro pelo produto é só de participante; organizador vem da seed.
export async function registerParticipant(pool, { name, email, password }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = normalizeEmail(email);
  if (!cleanName) throw new DomainError('invalid_request', 422, 'Informe o nome.');
  if (!isValidEmail(cleanEmail)) throw new DomainError('invalid_request', 422, 'Informe um e-mail válido.');
  if (!password || String(password).length < 6) {
    throw new DomainError('invalid_request', 422, 'A senha deve ter pelo menos 6 caracteres.');
  }
  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
  if (existing.rows.length > 0) {
    throw new DomainError('email_taken', 422, 'Já existe uma conta com este e-mail.');
  }
  const user = { id: randomUUID(), name: cleanName, email: cleanEmail, role: 'participant' };
  await pool.query(
    'INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)',
    [user.id, user.name, user.email, await hashPassword(String(password)), user.role],
  );
  return user;
}

export async function authenticate(pool, { email, password }) {
  const { rows } = await pool.query(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
    [normalizeEmail(email)],
  );
  const user = rows[0];
  if (!user || !(await verifyPassword(String(password || ''), user.password_hash))) {
    throw new DomainError('invalid_credentials', 401, 'E-mail ou senha inválidos.');
  }
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}
