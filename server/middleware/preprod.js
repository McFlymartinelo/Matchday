import crypto from 'crypto';
import { CARD_PATH } from '../lib/cardLink.js';

const GATE_COOKIE = 'matchday_preprod_gate';
const GATE_PATH = '/__preprod_gate';

/** Vrai quand l'instance tourne en mode préproduction (PREPROD=true). */
export function isPreprod() {
  const value = String(process.env.PREPROD || '').trim().toLowerCase();
  return value === 'true' || value === '1';
}

function preprodAllowlist() {
  if (!isPreprod()) return null;
  const raw = process.env.PREPROD_ALLOWED_EMAILS?.trim();
  if (!raw) return null;
  const entries = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return entries.length ? new Set(entries) : null;
}

export function isPreprodAllowlistActive() {
  return !!preprodAllowlist();
}

/**
 * En préprod, seuls les emails/pseudos listés dans PREPROD_ALLOWED_EMAILS
 * peuvent utiliser l'application (défense en profondeur derrière la porte).
 * Hors préprod ou sans liste configurée : tout le monde passe.
 */
export function isPreprodIdentityAllowed(identity) {
  const allow = preprodAllowlist();
  if (!allow) return true;
  if (!identity) return false;
  const email = String(identity.email || '').trim().toLowerCase();
  const username = String(identity.username || '').trim().toLowerCase();
  return (!!email && allow.has(email)) || (!!username && allow.has(username));
}

function gatePassword() {
  return process.env.PREPROD_GATE_PASSWORD || '';
}

function gateKey() {
  const base = process.env.PREPROD_GATE_SECRET?.trim() || gatePassword();
  return crypto.createHash('sha256').update(`matchday-preprod-gate:${base}`).digest();
}

function safeEqual(a, b) {
  const ah = crypto.createHash('sha256').update(String(a)).digest();
  const bh = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ah, bh);
}

function gateTtlSeconds() {
  const days = Number(process.env.PREPROD_GATE_TTL_DAYS);
  const safeDays = Number.isFinite(days) && days > 0 && days <= 365 ? days : 30;
  return Math.round(safeDays * 86400);
}

function signGateToken(exp) {
  return crypto.createHmac('sha256', gateKey()).update(`v1:${exp}`).digest('hex');
}

function issueGateToken() {
  const exp = Math.floor(Date.now() / 1000) + gateTtlSeconds();
  return `${exp}.${signGateToken(String(exp))}`;
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function hasValidGateCookie(req) {
  const raw = readCookie(req, GATE_COOKIE);
  if (!raw) return false;
  const [expRaw, sig] = raw.split('.');
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000) || !sig) return false;
  const expected = signGateToken(expRaw);
  if (sig.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function gatePage(error = '') {
  const errorHtml = error
    ? `<p class="error" role="alert">${escapeHtml(error)}</p>`
    : '';
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Matchday · Préprod</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    padding: 24px; background: #10131c; color: #f4f5f8;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  .card {
    width: 100%; max-width: 360px; padding: 28px 24px;
    border: 1px solid rgba(255,255,255,.1); border-radius: 18px;
    background: rgba(255,255,255,.04); box-shadow: 0 18px 60px rgba(0,0,0,.35);
  }
  .badge {
    display: inline-block; padding: 4px 10px; margin-bottom: 16px;
    border-radius: 999px; background: rgba(107,63,214,.25);
    color: #c7b5ff; font-size: 12px; font-weight: 700; letter-spacing: .04em;
    text-transform: uppercase;
  }
  h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: -.02em; }
  p { margin: 0 0 20px; color: #b7bccb; font-size: 14px; line-height: 1.5; }
  label { display: block; margin-bottom: 8px; font-size: 13px; color: #b7bccb; }
  input[type=password] {
    width: 100%; padding: 12px 14px; border-radius: 10px;
    border: 1px solid rgba(255,255,255,.14); background: #0b0e16;
    color: #fff; font-size: 16px; outline: none;
  }
  input[type=password]:focus { border-color: #7d55ff; }
  button {
    width: 100%; margin-top: 12px; padding: 12px 14px; border: 0;
    border-radius: 10px; background: #6b3fd6; color: #fff;
    font-size: 15px; font-weight: 700; cursor: pointer;
  }
  button:hover { background: #7d55ff; }
  .error { margin: 0 0 14px; color: #ff8a8a; font-size: 13px; }
</style>
</head>
<body>
  <main class="card">
    <span class="badge">Préproduction</span>
    <h1>Matchday</h1>
    <p>Accès privé. Entre le mot de passe pour ouvrir cette version.</p>
    ${errorHtml}
    <form method="post" action="${GATE_PATH}">
      <label for="preprod-password">Mot de passe</label>
      <input id="preprod-password" name="password" type="password" autocomplete="current-password" autofocus required>
      <button type="submit">Entrer</button>
    </form>
  </main>
</body>
</html>`;
}

function isLoopback(ip) {
  const value = String(ip || '').replace(/^::ffff:/, '');
  return value === '127.0.0.1' || value === '::1';
}

function handleGate(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    if (hasValidGateCookie(req)) return res.redirect(303, '/');
    return res.type('html').send(gatePage());
  }
  if (req.method !== 'POST') return res.status(405).end();

  const provided = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!provided || !safeEqual(provided, gatePassword())) {
    return res.status(401).type('html').send(gatePage('Mot de passe incorrect.'));
  }

  const ttl = gateTtlSeconds();
  const cookie = [
    `${GATE_COOKIE}=${encodeURIComponent(issueGateToken())}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${ttl}`,
  ];
  if (req.secure) cookie.push('Secure');
  res.setHeader('Set-Cookie', cookie.join('; '));
  return res.redirect(303, '/');
}

/**
 * Porte d'entrée de la préprod (cookie signé, sans Authorization pour ne pas
 * entrer en conflit avec le JWT Bearer de l'API). Activée uniquement quand
 * PREPROD=true. Échoue fermé si PREPROD_GATE_PASSWORD n'est pas défini.
 */
export function preprodGate(req, res, next) {
  if (!isPreprod()) return next();

  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (req.path === '/robots.txt') {
    return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  }
  // Healthcheck Docker local (jamais exposé via le tunnel).
  if (req.path === '/api/health' && isLoopback(req.ip)) return next();

  // Fichiers PWA publics (aucune donnée) : le navigateur les récupère sans
  // toujours envoyer le cookie (contrôle d'installabilité). Sans eux, 401 →
  // « impossible d'installer l'app ».
  if (
    req.method === 'GET'
    && (req.path === '/manifest.json' || req.path === '/sw.js' || req.path.startsWith('/icons/')
      // Images de notification : signées, et chargées hors de la page.
      || req.path.startsWith(`${CARD_PATH}/`))
  ) {
    return next();
  }

  if (!gatePassword()) {
    console.error('[preprod] PREPROD_GATE_PASSWORD manquant : accès refusé');
    return res.status(503).type('text/plain').send('Préproduction non configurée');
  }

  if (req.path === GATE_PATH) return handleGate(req, res);
  if (hasValidGateCookie(req)) return next();

  const accept = String(req.headers.accept || '');
  if (req.method === 'GET' && accept.includes('text/html')) {
    return res.type('html').send(gatePage());
  }
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Préproduction verrouillée' });
  }
  return res.status(401).type('text/plain').send('Préproduction verrouillée');
}
