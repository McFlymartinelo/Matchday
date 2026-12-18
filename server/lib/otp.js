import crypto from 'node:crypto';
import { get, run } from '../db/connection.js';
import { getJwtSecret } from '../middleware/auth.js';

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;
export const OTP_PURPOSES = Object.freeze(['register', 'login']);

const OTP_MAX = 10 ** OTP_LENGTH;
const DEFAULT_RESEND_MS = 30_000;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export function validateEmail(email) {
  const value = normalizeEmail(email);
  if (!value) return 'Entre une adresse mail';
  if (value.length > 254 || !EMAIL_RE.test(value)) return 'Adresse mail invalide';
  return null;
}

export function validateOtpCode(code) {
  if (!/^\d{6}$/.test(String(code ?? '').trim())) return 'Code à 6 chiffres invalide';
  return null;
}

export function maskEmail(email) {
  const value = normalizeEmail(email);
  const at = value.indexOf('@');
  if (at < 0) return '***';
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (!domain) return '***';
  return `${local.slice(0, 1) || '*'}***@${domain}`;
}

export function generateOtpCode() {
  return String(crypto.randomInt(0, OTP_MAX)).padStart(OTP_LENGTH, '0');
}

/**
 * Poivre des codes OTP : le secret JWT. Un dump de la base ne permet donc pas
 * de rejouer un code sans connaître aussi ce secret.
 */
function otpPepper() {
  const secret = getJwtSecret();
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET manquant pour hasher les codes OTP');
  }
  return secret || 'dev-secret';
}

function hashOtp(code) {
  return crypto
    .createHmac('sha256', otpPepper())
    .update(String(code ?? '').trim())
    .digest('hex');
}

function hashesMatch(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function resendCooldownMs() {
  const raw = Number(process.env.AUTH_OTP_RESEND_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_RESEND_MS;
}

/**
 * SQLite `datetime('now')` renvoie « YYYY-MM-DD HH:MM:SS » sans fuseau.
 * On le traite explicitement comme UTC pour ne pas fausser les cooldowns
 * selon le fuseau du serveur.
 */
function dbTimestamp(value) {
  if (!value) return NaN;
  let raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw)) {
    raw = `${raw.replace(' ', 'T')}Z`;
  }
  return new Date(raw).getTime();
}

function assertPurpose(purpose) {
  if (!OTP_PURPOSES.includes(purpose)) {
    throw new Error(`Purpose OTP invalide : ${purpose}`);
  }
}

/** Nettoyage opportuniste : pas de cron nécessaire. */
export async function cleanupExpiredOtps() {
  await run('DELETE FROM email_otps WHERE expires_at <= ?', [new Date().toISOString()]);
}

export function shouldEchoOtp() {
  if (process.env.NODE_ENV === 'production') return false;
  if (process.env.AUTH_OTP_ECHO === '0') return false;
  return process.env.NODE_ENV === 'test' || process.env.AUTH_OTP_ECHO === '1';
}

/**
 * Émet un code et invalide les précédents pour le même email/purpose.
 * `userId` est nullable : un email inconnu peut être vérifié avant inscription.
 */
export async function issueOtpForEmail(email, purpose, userId = null) {
  const mail = normalizeEmail(email);
  if (!mail) throw new Error('Aucune adresse mail');
  assertPurpose(purpose);

  await cleanupExpiredOtps();

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  // Un seul code actif par couple (email, purpose) et par utilisateur.
  await run('DELETE FROM email_otps WHERE email = ? AND purpose = ?', [mail, purpose]);
  if (userId) {
    await run('DELETE FROM email_otps WHERE user_id = ? AND purpose = ?', [userId, purpose]);
  }

  await run(
    `INSERT INTO email_otps (user_id, email, purpose, code_hash, expires_at, attempts)
     VALUES (?, ?, ?, ?, ?, 0)`,
    [userId, mail, purpose, hashOtp(code), expiresAt]
  );

  return { code, expiresAt };
}

export async function issueOtp(userId, purpose) {
  const user = await get('SELECT email FROM users WHERE id = ?', [userId]);
  if (!user?.email) throw new Error('Aucune adresse mail');
  return issueOtpForEmail(user.email, purpose, userId);
}

function resendWait(row) {
  if (!row) return { ok: true };

  // Un code expiré ne doit jamais bloquer un renvoi.
  if (row.expires_at && dbTimestamp(row.expires_at) <= Date.now()) {
    return { ok: true };
  }

  const createdAt = dbTimestamp(row.created_at);
  if (!Number.isFinite(createdAt)) return { ok: true };

  const wait = resendCooldownMs() - (Date.now() - createdAt);
  return wait > 0 ? { ok: false, waitMs: wait } : { ok: true };
}

export async function canResendOtp(userId, purpose) {
  const row = await get(
    `SELECT created_at, expires_at FROM email_otps
     WHERE user_id = ? AND purpose = ?
     ORDER BY id DESC LIMIT 1`,
    [userId, purpose]
  );
  return resendWait(row);
}

export async function canResendOtpByEmail(email, purpose) {
  const row = await get(
    `SELECT created_at, expires_at FROM email_otps
     WHERE email = ? AND purpose = ?
     ORDER BY id DESC LIMIT 1`,
    [normalizeEmail(email), purpose]
  );
  return resendWait(row);
}

async function consumeOtpRow(row, code) {
  if (!row) return { ok: false, error: 'Aucun code en cours — demande-en un nouveau' };

  if (dbTimestamp(row.expires_at) <= Date.now()) {
    await run('DELETE FROM email_otps WHERE id = ?', [row.id]);
    return { ok: false, error: 'Code expiré — renvoie-en un' };
  }

  const attempts = Number(row.attempts) || 0;
  if (attempts >= MAX_OTP_ATTEMPTS) {
    await run('DELETE FROM email_otps WHERE id = ?', [row.id]);
    return { ok: false, error: 'Trop de tentatives — renvoie un nouveau code' };
  }

  const nextAttempts = attempts + 1;
  if (!hashesMatch(row.code_hash, hashOtp(code))) {
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      // Le code est invalidé dès la 5e mauvaise saisie.
      await run('DELETE FROM email_otps WHERE id = ?', [row.id]);
      return { ok: false, error: 'Trop de tentatives — renvoie un nouveau code' };
    }
    await run('UPDATE email_otps SET attempts = ? WHERE id = ?', [nextAttempts, row.id]);
    return { ok: false, error: 'Code incorrect' };
  }

  await run('DELETE FROM email_otps WHERE id = ?', [row.id]);
  return { ok: true, purpose: row.purpose, email: row.email, userId: row.user_id };
}

export async function verifyOtp(userId, purpose, code) {
  assertPurpose(purpose);
  const row = await get(
    `SELECT * FROM email_otps
     WHERE user_id = ? AND purpose = ?
     ORDER BY id DESC LIMIT 1`,
    [userId, purpose]
  );
  return consumeOtpRow(row, code);
}

export async function verifyOtpByEmail(email, code, purpose = null) {
  if (purpose) assertPurpose(purpose);
  const params = [normalizeEmail(email)];
  let sql = 'SELECT * FROM email_otps WHERE email = ?';
  if (purpose) {
    sql += ' AND purpose = ?';
    params.push(purpose);
  }
  sql += ' ORDER BY id DESC LIMIT 1';
  const row = await get(sql, params);
  return consumeOtpRow(row, code);
}
