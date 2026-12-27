/**
 * App Android : une WebView n'a pas de Push API, c'est l'app qui donne l'autorisation
 * et le jeton du téléphone (`window.matchdayPush`, défini dans MainActivity.kt).
 */
const TOKEN_KEY = 'matchday_android_token';
const STATUS_TIMEOUT_MS = 8000;

export function isAndroidApp() {
  return typeof window.matchdayPush === 'function';
}

/** `{ configured, permission, token? }`, ou null si l'app ne répond pas (Firebase injoignable). */
export function androidPushStatus() {
  return Promise.race([
    window.matchdayPush('push-status'),
    new Promise(resolve => setTimeout(resolve, STATUS_TIMEOUT_MS, null)),
  ]);
}

/** Peut attendre la réponse du joueur à la demande d'Android. */
export function requestAndroidPush() {
  return window.matchdayPush('push-enable');
}

export function openAndroidPushSettings() {
  window.matchdayPush('push-settings');
}

/** Jeton que le serveur connaît pour ce téléphone. */
export function savedAndroidToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function saveAndroidToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}
