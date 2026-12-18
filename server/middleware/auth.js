import jwt from 'jsonwebtoken';
import { get } from '../db/connection.js';
import { isPreprodAllowlistActive, isPreprodIdentityAllowed } from './preprod.js';

/**
 * Secrets refusés en production : valeurs de démonstration ou vides.
 * On impose aussi une longueur minimale raisonnable pour éviter un secret
 * trivialement devinable (`x`, `1234`, etc.).
 */
const WEAK_SECRETS = new Set([
  '',
  'dev-secret',
  'change-me-in-production',
  'secret',
  'jwt-secret',
]);
const MIN_SECRET_LENGTH = 16;

export function getJwtSecret() {
  return process.env.JWT_SECRET?.trim() || '';
}

export function assertJwtSecret() {
  if (process.env.NODE_ENV !== 'production') return;

  const secret = getJwtSecret();
  if (!secret || WEAK_SECRETS.has(secret) || secret.length < MIN_SECRET_LENGTH) {
    throw new Error('JWT_SECRET doit être défini avec une valeur forte en production');
  }
}

function signingSecret() {
  assertJwtSecret();
  return getJwtSecret() || 'dev-secret';
}

/** JWT de session : 30 jours, payload minimal. */
export function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, isAdmin: !!user.is_admin },
    signingSecret(),
    { expiresIn: '30d' }
  );
}

/** JWT intermédiaire qui porte la session OTP (15 minutes). */
export function signOtpToken(user, otpPurpose) {
  return jwt.sign(
    { id: user.id, purpose: 'otp', otpPurpose },
    signingSecret(),
    { expiresIn: '15m' }
  );
}

export function readOtpToken(token) {
  const payload = jwt.verify(token, signingSecret());
  if (payload.purpose !== 'otp' || !payload.id) {
    throw new Error('Token OTP invalide');
  }
  return payload;
}

/** JWT émis après vérification d'un email sans compte (30 minutes). */
export function signEmailVerifiedToken(email) {
  return jwt.sign(
    { purpose: 'email-verified', email: String(email || '').trim().toLowerCase() },
    signingSecret(),
    { expiresIn: '30m' }
  );
}

export function readEmailVerifiedToken(token) {
  const payload = jwt.verify(token, signingSecret());
  if (payload.purpose !== 'email-verified' || !payload.email) {
    throw new Error('Token email invalide');
  }
  return payload;
}

export async function authRequired(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentification requise' });
  }

  let payload;
  try {
    payload = jwt.verify(header.slice(7), signingSecret());
    if (!payload?.id) throw new Error('Token sans utilisateur');
  } catch {
    return res.status(401).json({ error: 'Token invalide' });
  }

  if (isPreprodAllowlistActive()) {
    const user = await get('SELECT username, email FROM users WHERE id = ?', [payload.id]);
    if (!isPreprodIdentityAllowed(user)) {
      return res.status(403).json({ error: 'Accès réservé à la préproduction' });
    }
  }

  req.user = payload;
  next();
}

export async function groupMemberRequired(req, res, next) {
  const groupId = Number(req.params.groupId || req.body.groupId);
  if (!groupId) return res.status(400).json({ error: 'groupId requis' });

  const member = await get(
    'SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?',
    [groupId, req.user.id]
  );
  if (!member) return res.status(403).json({ error: 'Accès refusé à ce groupe' });
  req.groupId = groupId;
  next();
}

export async function groupAdminRequired(req, res, next) {
  const groupId = Number(req.params.groupId || req.body.groupId);
  const group = await get('SELECT admin_id FROM groups WHERE id = ?', [groupId]);
  if (!group || group.admin_id !== req.user.id) {
    return res.status(403).json({ error: 'Admin du groupe requis' });
  }
  req.groupId = groupId;
  next();
}

export async function adminRequired(req, res, next) {
  const user = await get('SELECT is_admin FROM users WHERE id = ?', [req.user.id]);
  if (!user?.is_admin) return res.status(403).json({ error: 'Admin requis' });
  next();
}
