import { Router } from '../lib/asyncRouter.js';
import bcrypt from 'bcryptjs';
import { get, run } from '../db/connection.js';
import {
  authRequired,
  signToken,
  signOtpToken,
  readOtpToken,
  signEmailVerifiedToken,
  readEmailVerifiedToken,
} from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import {
  canResendOtp,
  canResendOtpByEmail,
  issueOtp,
  issueOtpForEmail,
  maskEmail,
  normalizeEmail,
  shouldEchoOtp,
  validateEmail,
  validateOtpCode,
  verifyOtp,
  verifyOtpByEmail,
} from '../lib/otp.js';
import { mailerConfigured, sendOtpEmail } from '../lib/mailer.js';
import { isPreprodAllowlistActive, isPreprodIdentityAllowed } from '../middleware/preprod.js';

const router = Router();

function intEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const authBurst = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: intEnv('AUTH_RATE_LIMIT_MAX', 20),
});
const otpBurst = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: intEnv('AUTH_OTP_RATE_LIMIT_MAX', 8),
});

// Hash factice pour garder un temps de réponse proche quand le compte n'existe pas.
const DUMMY_HASH = bcrypt.hashSync('matchday-dummy-password', 10);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

function failServer(res, err, context) {
  if (err instanceof HttpError) return fail(res, err.status, err.message);
  console.error(`[auth] ${context}:`, err?.message || err);
  return fail(res, 500, 'Une erreur est survenue. Réessaie dans un instant.');
}

function tooManyRequests(res, waitMs) {
  const retryAfter = Math.max(1, Math.ceil(waitMs / 1000));
  res.setHeader('Retry-After', String(retryAfter));
  return res.status(429).json({
    error: `Attends encore ${retryAfter}s`,
    retryAfter,
  });
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length === 0) return 'Entre un mot de passe';
  if (password.length < 6) return 'Mot de passe trop court — 6 caractères minimum';
  if (password.length > 128) return 'Mot de passe trop long — 128 caractères maximum';
  return null;
}

function validateUsername(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { error: 'Choisis un pseudo' };
  if (raw.length < 2) return { error: 'Pseudo trop court — 2 caractères minimum' };
  if (raw.length > 32) return { error: 'Pseudo trop long — 32 caractères maximum' };
  if (raw.includes('@')) return { error: 'Le pseudo ne peut pas contenir de @' };
  if (/[\u0000-\u001f\u007f]/.test(raw)) return { error: 'Pseudo invalide' };
  return { value: raw.toLowerCase(), display: raw };
}

function validateDisplayName(value, fallback) {
  if (value === undefined || value === null || value === '') {
    return { value: fallback };
  }
  if (typeof value !== 'string') return { error: 'Nom affiché invalide' };

  const name = value.trim();
  if (!name) return { value: fallback };
  if (name.length > 40) return { error: 'Nom affiché trop long — 40 caractères maximum' };
  if (/[\u0000-\u001f\u007f]/.test(name)) return { error: 'Nom affiché invalide' };
  return { value: name };
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    email: user.email || null,
    emailVerified: !!user.email_verified,
    avatar: user.avatar,
    profileColor: user.profile_color,
    isAdmin: !!user.is_admin,
  };
}

function otpPayload(user, purpose, code, channel = 'email') {
  const payload = {
    needsOtp: true,
    otpToken: signOtpToken(user, purpose),
    emailMasked: maskEmail(user.email),
    channel,
  };
  if (shouldEchoOtp()) payload.devOtp = code;
  return payload;
}

function sendOtpPayload(email, code, channel = 'email') {
  const payload = { ok: true, emailMasked: maskEmail(email), channel };
  if (shouldEchoOtp()) payload.devOtp = code;
  return payload;
}

async function deliverOtp(email, code, purpose) {
  if (!mailerConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      throw new HttpError(
        503,
        "L'envoi du code par mail n'est pas configuré. Contacte un administrateur."
      );
    }
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[auth] OTP ${purpose} pour ${maskEmail(email)} : ${code} (dev uniquement)`);
    }
    return 'email';
  }

  try {
    await sendOtpEmail(email, code, purpose);
    return 'email';
  } catch (err) {
    // On ne logge jamais le code en production.
    console.error('[auth] Envoi OTP échoué :', err?.message || err);
    if (process.env.NODE_ENV === 'production') {
      throw new HttpError(503, "Impossible d'envoyer le mail. Réessaie dans un instant.");
    }
    console.warn(`[auth] SMTP indisponible — OTP ${purpose} pour ${maskEmail(email)} : ${code} (dev uniquement)`);
    return 'email';
  }
}

async function startOtp(user, purpose) {
  if (!isPreprodIdentityAllowed(user)) throw new HttpError(403, 'Accès réservé à la préproduction');
  if (!user?.email) throw new HttpError(400, 'Aucune adresse mail');
  const { code } = await issueOtp(user.id, purpose);
  const channel = await deliverOtp(user.email, code, purpose);
  return otpPayload(user, purpose, code, channel);
}

function findUserByEmail(email) {
  return get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', [normalizeEmail(email)]);
}

// ---------------------------------------------------------------------------
// Inscription
// ---------------------------------------------------------------------------

router.post('/register', authBurst, async (req, res) => {
  try {
    const body = req.body ?? {};
    const usernameCheck = validateUsername(body.username);
    if (usernameCheck.error) return fail(res, 400, usernameCheck.error);

    const emailError = validateEmail(body.email);
    if (emailError) return fail(res, 400, emailError);

    const passwordError = validatePassword(body.password);
    if (passwordError) return fail(res, 400, passwordError);

    const displayCheck = validateDisplayName(body.displayName, usernameCheck.display);
    if (displayCheck.error) return fail(res, 400, displayCheck.error);

    const username = usernameCheck.value;
    const email = normalizeEmail(body.email);
    const displayName = displayCheck.value;

    if (isPreprodAllowlistActive() && !isPreprodIdentityAllowed({ email })) {
      return fail(res, 403, 'Inscription désactivée en préproduction');
    }

    const existingName = await get(
      'SELECT id FROM users WHERE username = ? COLLATE NOCASE',
      [username]
    );
    if (existingName) return fail(res, 409, 'Ce pseudo existe déjà');

    const existingEmail = await findUserByEmail(email);
    if (existingEmail) return fail(res, 409, 'Cette adresse mail est déjà utilisée');

    // Un email déjà vérifié via /send-otp + /verify-otp permet de créer le
    // compte directement vérifié, sans second code.
    let verified = 0;
    if (body.emailToken) {
      let payload;
      try {
        payload = readEmailVerifiedToken(body.emailToken);
      } catch {
        return fail(res, 401, 'Vérification email expirée — renvoie un code');
      }
      if (payload.email !== email) return fail(res, 400, 'Email non vérifié');
      verified = 1;
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    let result;
    try {
      result = await run(
        `INSERT INTO users (username, password_hash, display_name, email, email_verified)
         VALUES (?, ?, ?, ?, ?)`,
        [username, passwordHash, displayName, email, verified]
      );
    } catch (err) {
      // Filet de sécurité en cas de course entre deux inscriptions.
      if (/UNIQUE constraint failed: users\.username/i.test(String(err.message))) {
        return fail(res, 409, 'Ce pseudo existe déjà');
      }
      if (/UNIQUE constraint failed: users\.email/i.test(String(err.message))) {
        return fail(res, 409, 'Cette adresse mail est déjà utilisée');
      }
      throw err;
    }

    const user = {
      id: Number(result.lastInsertRowid),
      username,
      display_name: displayName,
      email,
      email_verified: verified,
      avatar: '⚽',
      profile_color: '#6B3FD6',
      is_admin: 0,
    };

    if (verified) {
      return res.status(201).json({ token: signToken(user), user: publicUser(user) });
    }

    return res.status(201).json(await startOtp(user, 'register'));
  } catch (err) {
    return failServer(res, err, 'register');
  }
});

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

router.post('/login', authBurst, async (req, res) => {
  try {
    const body = req.body ?? {};
    const ident = String(body.username ?? body.email ?? '').trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!ident || !password) return fail(res, 401, 'Identifiants incorrects');

    const user = await get(
      `SELECT * FROM users
       WHERE username = ? COLLATE NOCASE
          OR (email IS NOT NULL AND email = ? COLLATE NOCASE)`,
      [ident, ident]
    );

    if (!user) {
      await bcrypt.compare(password, DUMMY_HASH);
      return fail(res, 401, 'Identifiants incorrects');
    }

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    if (!passwordOk) return fail(res, 401, 'Identifiants incorrects');

    if (!isPreprodIdentityAllowed(user)) {
      return fail(res, 403, 'Accès réservé à la préproduction');
    }

    // Les anciens comptes sans email restent connectables directement.
    if (!user.email) {
      return res.json({ token: signToken(user), user: publicUser(user) });
    }

    return res.json(await startOtp(user, 'login'));
  } catch (err) {
    return failServer(res, err, 'login');
  }
});

// ---------------------------------------------------------------------------
// Vérification d'un email / OTP
// ---------------------------------------------------------------------------

router.post('/send-otp', otpBurst, async (req, res) => {
  try {
    const emailError = validateEmail(req.body?.email);
    if (emailError) return fail(res, 400, emailError);

    const email = normalizeEmail(req.body.email);
    const user = await findUserByEmail(email);
    if (isPreprodAllowlistActive() && !isPreprodIdentityAllowed(user)) {
      return res.json({ ok: true, emailMasked: maskEmail(email), channel: 'email' });
    }
    // L'existence du compte détermine le sujet du mail, pas la réponse HTTP.
    const purpose = user ? 'login' : 'register';

    const wait = user
      ? await canResendOtp(user.id, purpose)
      : await canResendOtpByEmail(email, purpose);
    if (!wait.ok) return tooManyRequests(res, wait.waitMs);

    const { code } = await issueOtpForEmail(email, purpose, user?.id ?? null);
    await deliverOtp(email, code, purpose);

    return res.json(sendOtpPayload(email, code));
  } catch (err) {
    return failServer(res, err, 'send-otp');
  }
});

router.post('/verify-otp', authBurst, async (req, res) => {
  try {
    const body = req.body ?? {};
    const code = String(body.otp ?? body.code ?? '').trim();
    const codeError = validateOtpCode(code);
    if (codeError) return fail(res, 400, codeError);

    // Mode "email + code" : utilisé par le parcours send-otp (sans session OTP).
    if (body.email) {
      const emailError = validateEmail(body.email);
      if (emailError) return fail(res, 400, emailError);

      const email = normalizeEmail(body.email);
      const user = await findUserByEmail(email);
      if (isPreprodAllowlistActive() && !isPreprodIdentityAllowed(user ?? { email })) {
        return fail(res, 403, 'Accès réservé à la préproduction');
      }
      const purpose = user ? 'login' : 'register';
      const result = await verifyOtpByEmail(email, code, purpose);
      if (!result.ok) return fail(res, 400, result.error);

      if (!user) {
        return res.json({
          needsProfile: true,
          email,
          emailMasked: maskEmail(email),
          emailToken: signEmailVerifiedToken(email),
        });
      }

      await run('UPDATE users SET email_verified = 1 WHERE id = ?', [user.id]);
      const fresh = await get('SELECT * FROM users WHERE id = ?', [user.id]);
      return res.json({ token: signToken(fresh), user: publicUser(fresh) });
    }

    // Mode "otpToken + code" : session courte émise par register/login/resend.
    if (!body.otpToken) return fail(res, 400, 'Session OTP manquante');

    let payload;
    try {
      payload = readOtpToken(body.otpToken);
    } catch {
      return fail(res, 401, 'Code expiré — reconnecte-toi');
    }

    const result = await verifyOtp(payload.id, payload.otpPurpose, code);
    if (!result.ok) return fail(res, 400, result.error);

    await run('UPDATE users SET email_verified = 1 WHERE id = ?', [payload.id]);
    const user = await get('SELECT * FROM users WHERE id = ?', [payload.id]);
    if (!user) return fail(res, 404, 'Utilisateur introuvable');
    if (!isPreprodIdentityAllowed(user)) {
      return fail(res, 403, 'Accès réservé à la préproduction');
    }

    return res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    return failServer(res, err, 'verify-otp');
  }
});

router.post('/resend-otp', authBurst, otpBurst, async (req, res) => {
  try {
    const otpToken = req.body?.otpToken;
    if (!otpToken) return fail(res, 400, 'Session OTP manquante');

    let payload;
    try {
      payload = readOtpToken(otpToken);
    } catch {
      return fail(res, 401, 'Code expiré — reconnecte-toi');
    }

    const wait = await canResendOtp(payload.id, payload.otpPurpose);
    if (!wait.ok) return tooManyRequests(res, wait.waitMs);

    const user = await get('SELECT * FROM users WHERE id = ?', [payload.id]);
    if (!user?.email) return fail(res, 400, 'Aucune adresse mail');

    return res.json(await startOtp(user, payload.otpPurpose));
  } catch (err) {
    return failServer(res, err, 'resend-otp');
  }
});

// ---------------------------------------------------------------------------
// Mot de passe et profil
// ---------------------------------------------------------------------------

router.post('/change-password', authRequired, authBurst, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body ?? {};

    const passwordError = validatePassword(newPassword);
    if (passwordError) return fail(res, 400, passwordError);

    const user = await get('SELECT id, password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!user || !(await bcrypt.compare(String(currentPassword ?? ''), user.password_hash))) {
      return fail(res, 401, 'Mot de passe actuel incorrect');
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
    return res.json({ ok: true });
  } catch (err) {
    return failServer(res, err, 'change-password');
  }
});

router.get('/me', authRequired, async (req, res) => {
  try {
    const user = await get(
      `SELECT id, username, display_name, email, email_verified, avatar, profile_color, is_admin
       FROM users WHERE id = ?`,
      [req.user.id]
    );
    if (!user) return fail(res, 404, 'Utilisateur introuvable');
    return res.json(publicUser(user));
  } catch (err) {
    return failServer(res, err, 'me');
  }
});

router.patch('/me', authRequired, async (req, res) => {
  try {
    const body = req.body ?? {};
    const updates = [];
    const params = [];

    if (Object.hasOwn(body, 'displayName')) {
      if (typeof body.displayName !== 'string') {
        return fail(res, 400, 'Nom affiché invalide');
      }
      const displayName = body.displayName.trim();
      if (!displayName) return fail(res, 400, 'Le nom affiché ne peut pas être vide');
      if (displayName.length > 40) {
        return fail(res, 400, 'Nom affiché trop long — 40 caractères maximum');
      }
      if (/[\u0000-\u001f\u007f]/.test(displayName)) {
        return fail(res, 400, 'Nom affiché invalide');
      }
      updates.push('display_name = ?');
      params.push(displayName);
    }

    if (Object.hasOwn(body, 'avatar')) {
      if (typeof body.avatar !== 'string') return fail(res, 400, 'Avatar invalide');
      const avatar = body.avatar.trim();
      if (avatar.length > 512) return fail(res, 400, 'Avatar trop long');
      if (/[\u0000-\u001f\u007f]/.test(avatar)) return fail(res, 400, 'Avatar invalide');
      updates.push('avatar = ?');
      params.push(avatar);
    }

    if (Object.hasOwn(body, 'profileColor')) {
      if (typeof body.profileColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(body.profileColor)) {
        return fail(res, 400, 'Couleur de profil invalide');
      }
      updates.push('profile_color = ?');
      params.push(body.profileColor);
    }

    if (updates.length === 0) return fail(res, 400, 'Rien à mettre à jour');

    params.push(req.user.id);
    await run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    return res.json({ ok: true });
  } catch (err) {
    return failServer(res, err, 'patch-me');
  }
});

export default router;
