/**
 * Envoi vers l'app Android par Firebase Cloud Messaging (API HTTP v1), sans SDK :
 * un jeton OAuth signé avec le compte de service, puis un POST par téléphone.
 */
import jwt from 'jsonwebtoken';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TIMEOUT_MS = 10_000;

let parsed = { raw: null, account: null };
let access = { key: null, value: null, expiresAt: 0 };

/** FIREBASE_SERVICE_ACCOUNT : le fichier JSON de Firebase, encodé en base64 ou sur une ligne. */
function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim() || null;
  if (raw === parsed.raw) return parsed.account;
  let account = null;
  if (raw) {
    try {
      const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
      if (json.project_id && json.client_email && json.private_key) account = json;
    } catch { /* signalé ci-dessous */ }
    // Jamais le contenu : la clé privée ne doit pas finir dans les logs.
    if (!account) console.warn('FIREBASE_SERVICE_ACCOUNT illisible : notifications Android désactivées');
  }
  parsed = { raw, account };
  return account;
}

export function isFcmConfigured() {
  return serviceAccount() != null;
}

async function accessToken(account) {
  if (access.key === account.private_key && access.expiresAt > Date.now()) return access.value;
  const assertion = jwt.sign({ scope: SCOPE }, account.private_key, {
    algorithm: 'RS256', issuer: account.client_email, audience: TOKEN_URL, expiresIn: 3600,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw Object.assign(new Error(`Connexion Firebase refusée (${data.error ?? res.status})`), { status: res.status });
  }
  access = {
    key: account.private_key,
    value: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in ?? 3600) - 60) * 1000,
  };
  return access.value;
}

/**
 * Message de données seul : c'est l'app qui dessine la notification.
 * L'erreur porte `unregistered` quand l'app a été désinstallée du téléphone.
 */
export async function sendFcm(token, card, { collapseKey } = {}) {
  const account = serviceAccount();
  if (!account) throw new Error('Firebase non configuré');
  const { ttl = 3600, ...content } = card;
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(account)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        data: { card: JSON.stringify(content) },
        android: { priority: 'HIGH', ttl: `${ttl}s`, ...(collapseKey ? { collapse_key: collapseKey } : {}) },
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return;
  const { error } = await res.json().catch(() => ({}));
  const code = error?.details?.find(d => d.errorCode)?.errorCode ?? error?.status ?? res.status;
  throw Object.assign(new Error(`FCM ${code}`), { status: res.status, unregistered: code === 'UNREGISTERED' });
}
