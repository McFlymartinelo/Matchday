import { api, showToast } from './api.js';
import {
  isAndroidApp, androidPushStatus, requestAndroidPush, openAndroidPushSettings, savedAndroidToken, saveAndroidToken,
} from './androidApp.js';

const SW_URL = '/sw.js?v=18';
const PENDING_NAV_KEY = 'matchday_pending_nav';
const SW_REGISTER_OPTS = { scope: '/', updateViaCache: 'none' };

/** Écrans qu'une notification peut ouvrir. */
export const NOTIF_SCREENS = new Set(['matches', 'standings']);

let cachedVapid = null;

let navHandler = null;
let pushHandler = null;

export function parseNavFromPayload(payload) {
  if (!payload) return null;
  if (payload.matchId) {
    return {
      matchId: Number(payload.matchId),
      groupId: payload.groupId ? Number(payload.groupId) : null,
      competitionId: payload.competitionId ? Number(payload.competitionId) : null,
    };
  }
  if (payload.url) {
    try {
      const params = new URL(payload.url, window.location.origin).searchParams;
      return {
        matchId: params.get('match') ? Number(params.get('match')) : null,
        groupId: params.get('group') ? Number(params.get('group')) : null,
        competitionId: params.get('comp') ? Number(params.get('comp')) : null,
        screen: params.get('screen'),
      };
    } catch { /* ignore */ }
  }
  return null;
}

export function stashNotificationDeepLinkFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const matchId = params.get('match');
  const screen = params.get('screen');
  if (!matchId && !NOTIF_SCREENS.has(screen)) return;

  sessionStorage.setItem(PENDING_NAV_KEY, JSON.stringify({
    matchId: matchId ? Number(matchId) : null,
    groupId: params.get('group') ? Number(params.get('group')) : null,
    competitionId: params.get('comp') ? Number(params.get('comp')) : null,
    screen,
  }));
  history.replaceState(history.state, '', window.location.pathname);
}

export function stashPendingNav(payload) {
  const nav = parseNavFromPayload(payload);
  if (!nav?.matchId) return;
  sessionStorage.setItem(PENDING_NAV_KEY, JSON.stringify(nav));
}

export function consumePendingNav() {
  const raw = sessionStorage.getItem(PENDING_NAV_KEY);
  if (!raw) return null;
  sessionStorage.removeItem(PENDING_NAV_KEY);
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function navigateToMatchDeepLink(payload) {
  stashPendingNav(payload);
  const nav = parseNavFromPayload(payload);
  const path = payload?.url || (nav?.matchId
    ? `/?screen=matches&group=${nav.groupId || ''}&match=${nav.matchId}${nav.competitionId ? `&comp=${nav.competitionId}` : ''}`
    : '/?screen=matches');
  window.location.assign(path.startsWith('/') ? path : `/${path}`);
}

export function registerPushHandlers({ onNav, onPush }) {
  navHandler = onNav;
  pushHandler = onPush;
}

function handleServiceWorkerMessage(event) {
  const { type, payload } = event.data ?? {};
  if (type === 'MATCHDAY_NAV') {
    if (parseNavFromPayload(payload)?.matchId) {
      navigateToMatchDeepLink(payload);
      return;
    }
    stashPendingNav(payload);
    if (navHandler) {
      navHandler(payload);
      return;
    }
    const path = payload?.url || '/?screen=matches';
    window.location.assign(path.startsWith('/') ? path : `/${path}`);
    return;
  }
  if (type === 'MATCHDAY_PUSH') {
    pushHandler?.(payload);
  }
  if (type === 'MATCHDAY_PUSH_RESUBSCRIBE') {
    syncPushIfEnabled().catch(() => {});
  }
}

if ('serviceWorker' in navigator) {
  // Un nouveau service worker ne recharge pas la page : c'est le joueur qui choisit (appUpdate.js).
  navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
  navigator.serviceWorker.register(SW_URL, SW_REGISTER_OPTS)
    .then(reg => reg.update().catch(() => {}))
    .catch(() => {});
  getVapidPublicKeyCached().catch(() => {});
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

export function notificationsEnabled() {
  return localStorage.getItem('matchday_notifications') === 'on';
}

export function isIosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandaloneDisplay() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function parseIosVersion() {
  const m = navigator.userAgent.match(/OS (\d+)[_.](\d+)/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]) };
}

export function formatIosVersion(version) {
  return version ? `${version.major}.${version.minor}` : null;
}

/**
 * Pourquoi le push est disponible ou non.
 * - `ok` : on peut s’abonner
 * - `ios-needs-install` : Safari iPhone hors PWA (Apple n’expose pas PushManager)
 * - `ios-outdated` : PWA iPhone mais iOS < 16.4
 * - `insecure` : pas de HTTPS (PushManager absent)
 * - `unsupported` : navigateur sans Push/Notification
 */
export function detectPushContext() {
  const ios = isIosDevice();
  const standalone = isStandaloneDisplay();
  const secure = window.isSecureContext !== false;
  const hasPush = 'serviceWorker' in navigator && 'PushManager' in window;
  const hasNotification = 'Notification' in window;
  const iosVersion = ios ? parseIosVersion() : null;
  const canSubscribe = secure && hasPush && hasNotification;
  const needsInstall = ios && !standalone;

  let reason = 'ok';
  if (!secure) reason = 'insecure';
  else if (ios && !standalone) reason = 'ios-needs-install';
  else if (ios && iosVersion && (iosVersion.major < 16 || (iosVersion.major === 16 && iosVersion.minor < 4))) {
    reason = 'ios-outdated';
  } else if (!canSubscribe) reason = 'unsupported';

  return {
    ios,
    standalone,
    secure,
    hasPush,
    hasNotification,
    iosVersion,
    canSubscribe,
    needsInstall,
    reason,
  };
}

/** Message court expliquant pourquoi le push est indisponible. */
export function pushUnavailableMessage(ctx = detectPushContext()) {
  const version = formatIosVersion(ctx.iosVersion);
  switch (ctx.reason) {
    case 'insecure':
      return 'Les push exigent HTTPS : ouvre Matchday depuis son adresse https:// (pas une IP locale).';
    case 'ios-needs-install':
      return 'Sur iPhone, Safari ne gère pas les push. Ajoute Matchday à l’écran d’accueil (Partager → Sur l’écran d’accueil), puis ouvre l’icône.';
    case 'ios-outdated':
      return `Les push iPhone demandent iOS 16.4 ou plus${version ? ` (ton iPhone : iOS ${version})` : ''}. Mets à jour iOS dans Réglages → Général → Mise à jour logicielle.`;
    case 'app-unavailable':
      return 'Les notifications ne sont pas encore disponibles dans cette version de l’app. Vérifie ta connexion ou installe la dernière version.';
    case 'unsupported':
      return ctx.ios
        ? 'Matchday ne reçoit pas encore les push. Ferme complètement l’app, rouvre-la depuis l’icône de l’écran d’accueil, puis réessaie.'
        : 'Ce navigateur ne gère pas les push. Utilise Chrome, Edge ou Firefox à jour.';
    default:
      return null;
  }
}

async function getVapidPublicKeyCached() {
  if (cachedVapid?.publicKey) return cachedVapid;
  cachedVapid = await api('/notifications/vapid-public-key');
  return cachedVapid;
}

async function getServiceWorkerRegistration() {
  const reg = await navigator.serviceWorker.register(SW_URL, SW_REGISTER_OPTS);
  await navigator.serviceWorker.ready;
  return reg;
}

/** Notification système — iOS n’a pas `new Notification()`, uniquement le SW. */
export function showSystemNotification(title, body, clickUrl) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;

  const openUrl = clickUrl || '/?screen=matches';
  const options = { body, icon: '/icons/icon-192.png', tag: `md-${Date.now()}`, data: { url: openUrl } };

  if (!isIosDevice()) {
    try {
      const n = new Notification(title, options);
      n.onclick = () => {
        n.close();
        window.focus();
        window.location.assign(openUrl);
      };
      return true;
    } catch {
      /* fallback SW */
    }
  }

  navigator.serviceWorker.ready
    .then(reg => reg.showNotification(title, options))
    .catch(() => {});
  return true;
}

async function getAndroidStatus() {
  const app = await androidPushStatus();
  const ready = !!app?.configured;
  return {
    ...detectPushContext(),
    android: true,
    supported: ready,
    pushSupported: ready,
    reason: ready ? 'ok' : 'app-unavailable',
    permission: app?.permission ?? 'default',
    enabled: notificationsEnabled(),
    subscription: !!savedAndroidToken(),
  };
}

export async function getNotificationStatus() {
  if (isAndroidApp()) return getAndroidStatus();
  const ctx = detectPushContext();
  const status = {
    supported: ctx.canSubscribe,
    pushSupported: ctx.canSubscribe,
    permission: ctx.canSubscribe ? Notification.permission : 'default',
    enabled: notificationsEnabled(),
    subscription: false,
    vapidConfigured: false,
    ...ctx,
  };

  if (ctx.canSubscribe && Notification.permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      status.subscription = !!(await reg?.pushManager?.getSubscription());
    } catch { /* ignore */ }
  }

  try {
    const vapid = await getVapidPublicKeyCached();
    status.vapidConfigured = !!vapid.configured;
  } catch { /* ignore */ }

  return status;
}

export async function showLocalTestNotification() {
  if (Notification.permission !== 'granted') {
    throw new Error('Permission non accordée');
  }
  showSystemNotification(
    'Matchday · test',
    'Si tu vois ceci, les notifications de ton appareil fonctionnent.'
  );
}

const PUSH_SHORT_REASON = {
  insecure: 'Push : HTTPS requis (pas une IP locale)',
  'ios-needs-install': 'Sur iPhone : installe l’app (Partager → Écran d’accueil), puis ouvre l’icône',
  'ios-outdated': 'Push iPhone : iOS 16.4+ requis — mets à jour iOS',
  unsupported: 'Push indisponible sur ce navigateur',
};

async function registerAndroidDevice(token) {
  await api('/notifications/android', { method: 'POST', body: JSON.stringify({ token }) });
  saveAndroidToken(token);
}

async function enableAndroidPush() {
  const app = await requestAndroidPush();
  if (!app.configured) {
    showToast('Notifications indisponibles dans cette version de l’app');
    return false;
  }
  if (app.permission !== 'granted') {
    localStorage.setItem('matchday_notifications', 'off');
    showToast('Permission refusée : autorise les notifications de Matchday');
    return false;
  }
  if (!app.token) {
    showToast('Google ne répond pas. Vérifie ta connexion puis réessaie');
    return false;
  }
  try {
    await registerAndroidDevice(app.token);
  } catch (err) {
    showToast(err.message || 'Activation impossible');
    return false;
  }
  localStorage.setItem('matchday_notifications', 'on');
  await sendAndroidTest();
  return true;
}

async function sendAndroidTest() {
  try {
    await api('/notifications/test', { method: 'POST' });
    showToast('Notification de test envoyée');
  } catch (err) {
    showToast(`Test non envoyé : ${err.message}`);
  }
}

async function disableAndroidPush() {
  const token = savedAndroidToken();
  if (token) {
    try {
      await api('/notifications/android', { method: 'DELETE', body: JSON.stringify({ token }) });
    } catch (err) {
      showToast(err.message || 'Désactivation impossible');
      return;
    }
    saveAndroidToken(null);
  }
  localStorage.setItem('matchday_notifications', 'off');
  showToast('Notifications désactivées');
}

/** Google peut changer le jeton : on le renvoie au serveur à chaque ouverture. */
async function syncAndroidPush() {
  const app = await androidPushStatus();
  if (!app?.configured) return;
  if (app.permission !== 'granted') {
    localStorage.setItem('matchday_notifications', 'off');
    return;
  }
  if (!app.token) return;
  try {
    await registerAndroidDevice(app.token);
  } catch (err) {
    console.warn('Sync push Android:', err.message);
  }
}

export async function enablePushNotifications() {
  if (isAndroidApp()) return enableAndroidPush();
  const ctx = detectPushContext();
  if (ctx.reason !== 'ok') {
    showToast(PUSH_SHORT_REASON[ctx.reason] || pushUnavailableMessage(ctx));
    return false;
  }

  // Précharge VAPID + SW pendant la boîte de permission (geste iOS conservé).
  const vapidPromise = getVapidPublicKeyCached();
  const swPromise = getServiceWorkerRegistration();

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    showToast(ctx.ios
      ? 'Permission refusée — Réglages iPhone → Notifications → Matchday'
      : 'Permission refusée — autorise Matchday dans le navigateur');
    localStorage.setItem('matchday_notifications', 'off');
    return false;
  }

  let vapid;
  try {
    vapid = await vapidPromise;
  } catch {
    showToast('Serveur push non configuré (VAPID dans .env)');
    return false;
  }
  if (!vapid.configured || !vapid.publicKey) {
    showToast('Clés VAPID manquantes — npm run vapid:keys');
    return false;
  }

  try {
    const reg = await swPromise;
    let sub = await reg.pushManager.getSubscription();
    if (!sub || !applicationServerKeyMatches(sub, vapid.publicKey)) {
      if (sub) await sub.unsubscribe();
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
    }

    const result = await api('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify(sub.toJSON()),
    });

    localStorage.setItem('matchday_notifications', 'on');
    await showLocalTestNotification();

    if (result.test?.sent > 0) {
      showToast('Push activé — une notif test doit apparaître');
    } else {
      showToast(ctx.ios
        ? 'Abonné — si rien n’arrive, ferme l’app et réessaie depuis l’icône'
        : 'Rappels activés — bannière + toast même si push OS bloqué');
    }
    return true;
  } catch (err) {
    showToast(err.message || 'Abonnement push refusé');
    return false;
  }
}

export async function disablePushNotifications() {
  if (isAndroidApp()) return disableAndroidPush();
  localStorage.setItem('matchday_notifications', 'off');
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api('/notifications/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
  } catch { /* ignore */ }
  showToast('Notifications désactivées');
}

function applicationServerKeyMatches(subscription, publicKey) {
  const expected = urlBase64ToUint8Array(publicKey);
  const actual = subscription.options?.applicationServerKey;
  if (!actual) return true;
  const bytes = new Uint8Array(actual);
  if (bytes.length !== expected.length) return false;
  return bytes.every((b, i) => b === expected[i]);
}

export async function syncPushIfEnabled() {
  if (!notificationsEnabled()) return;
  if (isAndroidApp()) {
    // Sans attendre : la réponse de Google ne doit pas retarder l'affichage.
    syncAndroidPush();
    return;
  }
  const ctx = detectPushContext();
  // Sur iPhone hors PWA / iOS trop ancien : on garde le réglage, rien à synchroniser.
  if (ctx.reason === 'ios-needs-install' || ctx.reason === 'ios-outdated') return;
  if (ctx.reason !== 'ok' || Notification.permission !== 'granted') {
    localStorage.setItem('matchday_notifications', 'off');
    return;
  }

  try {
    const vapid = await getVapidPublicKeyCached();
    if (!vapid.configured || !vapid.publicKey) return;

    const reg = await getServiceWorkerRegistration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub || !applicationServerKeyMatches(sub, vapid.publicKey)) {
      if (sub) await sub.unsubscribe();
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
    }

    await api('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify({ ...sub.toJSON(), quiet: true }),
    });
  } catch (err) {
    console.warn('Sync push:', err.message);
  }
}

export async function sendTestPushFromApp() {
  if (isAndroidApp()) {
    await syncAndroidPush();
    return sendAndroidTest();
  }
  await syncPushIfEnabled();
  await showLocalTestNotification();
  try {
    const result = await api('/notifications/test', { method: 'POST' });
    if (result.result?.sent > 0) {
      showToast('Push serveur envoyé + test local ✓');
    } else {
      showToast('Test local OK — push serveur non délivré (normal sur Opera parfois)');
    }
  } catch (err) {
    showToast(`Test local OK — ${err.message}`);
  }
}

const PREVIEWS = [
  ['kickoff', 'Coup d’envoi'], ['goal', 'But'], ['halftime', 'Mi-temps'],
  ['end', 'Fin du match'], ['before', '1 h avant'], ['morning', 'Le matin'],
];

/** Aperçus réservés à la préprod et au local : inutiles aux joueurs. */
function previewHtml() {
  if (isAndroidApp() || !/^(preprod[.-]|localhost$|127\.0\.0\.1$)/.test(location.hostname)) return '';
  const buttons = PREVIEWS.map(([type, label]) => `<button type="button" class="rem-link" data-preview="${type}">${label}</button>`);
  return `<div>Voir une notif : ${buttons.join(' · ')}</div>`;
}

/** Affiche une notification d'exemple, dessinée par le service worker comme un vrai push. */
async function previewNotification(type) {
  const ctx = detectPushContext();
  if (ctx.reason !== 'ok') {
    showToast(PUSH_SHORT_REASON[ctx.reason] || pushUnavailableMessage(ctx));
    return;
  }
  if (await Notification.requestPermission() !== 'granted') {
    showToast('Autorise les notifications de Matchday puis réessaie');
    return;
  }
  const payload = await api(`/notifications/preview/${type}`);
  const reg = await navigator.serviceWorker.ready;
  reg.active.postMessage({ type: 'MATCHDAY_PREVIEW', payload });
  showToast('Notif envoyée');
}

export function setupPushMessageListener(onPush, onNav) {
  registerPushHandlers({ onPush, onNav });
}

const notifPrefsApi = {
  get: () => api('/notifications/preferences'),
  save: (body) => api('/notifications/preferences', { method: 'PUT', body: JSON.stringify(body) }),
  setGroup: (groupId, enabled) => api(`/notifications/groups/${groupId}`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  upcoming: (groupId) => api(`/notifications/upcoming?groupId=${encodeURIComponent(groupId)}`),
  follows: () => api('/notifications/follows'),
  unfollow: (matchId) => api(`/notifications/follows/${matchId}`, { method: 'PUT', body: JSON.stringify({ followed: false }) }),
  teams: () => api('/notifications/teams'),
  setTeam: (teamId, followed) => api(`/notifications/teams/${teamId}`, { method: 'PUT', body: JSON.stringify({ followed }) }),
  clubs: (groupId) => api(`/groups/${groupId}/clubs`),
};

const LIVE_EVENT_CHIPS = [
  ['goal', '⚽ Buts'],
  ['halftime', '⏸ Mi-temps'],
  ['end', '🏁 Fin + points'],
  ['kickoff', '🟢 Coup d’envoi'],
];

const LIVE_STATUSES = new Set(['live', 'inprogress', 'halftime', 'extra_time', 'penalties']);

function teamLogoUrl(teamId) {
  return `https://sports.bzzoiro.com/img/team/${Number(teamId)}/?bg=transparent`;
}

/** Logo BSD absent : on retire l'image (pas de onerror en ligne, la CSP l'interdit). */
function hideBrokenLogos(root) {
  root?.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => img.remove(), { once: true });
  });
}

function foldText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function followRowHtml(f) {
  const isLive = LIVE_STATUSES.has(f.status);
  const when = isLive
    ? { time: f.liveMinute != null ? `${f.liveMinute}’` : 'Live', day: 'en direct' }
    : formatReminderWhen(f.kickoffAt);
  const parts = isLive && f.homeScore != null ? [`${f.homeScore}–${f.awayScore}`] : [f.competition ?? ''];
  if (f.prono) parts.push(`ton prono ${f.prono}`);
  if (!f.viaTeam) parts.push('ajouté à la main');
  return `<div class="rem-upcoming-row rem-follow-row">
    <span class="rem-when${isLive ? ' is-live' : ''}"><b>${escapeText(when.time)}</b><small>${escapeText(when.day)}</small></span>
    <span class="rem-what"><b>${escapeText(f.home)} – ${escapeText(f.away)}</b><small>${escapeText(parts.filter(Boolean).join(' · '))}</small></span>
    <button type="button" class="rem-unfollow" data-unfollow="${f.matchId}">Décocher</button>
  </div>`;
}

function liveSectionHtml(prefs, follows, teams) {
  const events = new Set(prefs.liveEvents ?? ['goal', 'halftime', 'end']);
  return `<div class="rem-section-label">Mes équipes</div>
    <p class="rem-hint">Leurs matchs sont suivis en direct. Décoche un match avec « Suivi » sur sa carte, ou coche « Suivre » sur n’importe quel autre.</p>
    <div class="rem-teams">
      ${teams.map(t => `<span class="rem-team">
        <img src="${teamLogoUrl(t.teamId)}" alt="" loading="lazy">${escapeText(t.name)}
        <button type="button" class="rem-team-remove" data-team-remove="${t.teamId}" aria-label="Ne plus suivre ${escapeText(t.name)}">✕</button>
      </span>`).join('')}
      <button type="button" class="rem-team-add" id="rem-team-add" aria-expanded="false">＋ ${teams.length ? 'Ajouter' : 'Choisir mes équipes'}</button>
    </div>
    <div class="rem-team-picker" id="rem-team-picker" hidden>
      <input type="search" class="rem-team-search" id="rem-team-search" placeholder="Chercher une équipe" autocomplete="off" aria-label="Chercher une équipe">
      <div class="rem-team-results" id="rem-team-results" role="list"></div>
    </div>
    <div class="rem-section-label">Alertes pendant le match</div>
    <div class="rem-chips" role="group" aria-label="Alertes à recevoir pendant un match suivi">
      ${LIVE_EVENT_CHIPS.map(([key, label]) => `<button type="button" class="rem-chip${events.has(key) ? ' is-on' : ''}" data-live-event="${key}" aria-pressed="${events.has(key)}">${label}</button>`).join('')}
    </div>
    <div class="rem-section-label">Matchs suivis${follows.length ? ` · ${follows.length}` : ''}</div>
    <div class="rem-upcoming">
      ${follows.length
        ? follows.map(followRowHtml).join('')
        : '<div class="rem-empty">Aucun match suivi dans les 7 prochains jours.</div>'}
    </div>`;
}

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatReminderWhen(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  const day = sameDay(d, today) ? 'auj.' : sameDay(d, tomorrow) ? 'demain'
    : d.toLocaleDateString('fr-FR', { weekday: 'short' });
  return { time, day };
}

/** Le cas à afficher quand les rappels ne tournent pas sur cet appareil. */
function inactiveCase(status) {
  if (status.reason === 'ios-needs-install') return 'ios';
  if (status.reason !== 'ok') return 'unavailable';
  if (status.permission === 'denied') return 'denied';
  if (!status.enabled) return 'off';
  return null;
}

function inactiveHtml(kind, status) {
  if (kind === 'off') {
    return `<div class="rem-state">
      <h3 class="rem-state-title">Ne rate plus un prono</h3>
      <p>Un rappel le matin des jours de match, et 1 h avant le coup d’envoi si tu n’as rien saisi.</p>
      <button type="button" class="btn btn-primary" id="notif-on">Activer les rappels</button>
    </div>`;
  }
  if (kind === 'denied' && status.android) {
    return `<div class="rem-state">
      <span class="rem-state-kicker is-alert">Bloqués par Android</span>
      <h3 class="rem-state-title">Autorise Matchday</h3>
      <ol><li>Ouvre les réglages</li><li>Active <b>les notifications</b></li><li>Reviens ici</li></ol>
      <button type="button" class="btn btn-primary" id="notif-settings">Ouvrir les réglages</button>
      <button type="button" class="btn btn-secondary" id="notif-recheck">J’ai autorisé, vérifier</button>
    </div>`;
  }
  if (kind === 'denied') {
    return `<div class="rem-state">
      <span class="rem-state-kicker is-alert">Bloqués par ${status.ios ? 'l’iPhone' : 'le navigateur'}</span>
      <h3 class="rem-state-title">Autorise Matchday</h3>
      ${status.ios
        ? '<ol><li>Ouvre <b>Réglages</b> sur l’iPhone</li><li><b>Notifications</b> → <b>Matchday</b></li><li>Active <b>Autoriser les notifications</b>, puis reviens ici</li></ol>'
        : '<ol><li>Touche le cadenas à gauche de l’adresse</li><li>Notifications : <b>Autoriser</b></li><li>Reviens ici</li></ol>'}
      <button type="button" class="btn btn-secondary" id="notif-recheck">J’ai autorisé, vérifier</button>
    </div>`;
  }
  if (kind === 'ios') {
    return `<div class="rem-state">
      <span class="rem-state-kicker">iPhone, dans Safari</span>
      <h3 class="rem-state-title">Installe l’app d’abord</h3>
      <ol><li>Bouton <b>Partager</b> (carré + flèche)</li><li><b>Sur l’écran d’accueil</b></li><li>Ouvre Matchday depuis l’icône, puis reviens ici</li></ol>
    </div>`;
  }
  return `<div class="rem-state">
    <h3 class="rem-state-title">Rappels indisponibles ici</h3>
    <p>${escapeText(pushUnavailableMessage(status) ?? 'Ce navigateur ne peut pas recevoir de rappels.')}</p>
  </div>`;
}

function diagnosticHtml(status) {
  const context = status.android ? 'app Android' : [
    status.ios ? `iOS ${formatIosVersion(status.iosVersion) ?? '?'}` : 'hors iOS',
    status.standalone ? 'écran d’accueil' : 'navigateur',
    status.secure ? 'HTTPS' : 'HTTP',
    status.hasPush ? 'Push API ok' : 'Push API absente',
  ].join(' · ');
  return `<details class="rem-diag">
    <summary>Diagnostic</summary>
    <div class="rem-diag-body">
      <div>Permission : <b>${escapeText(status.permission)}</b></div>
      <div>Abonnement push : <b>${status.subscription ? 'oui' : 'non'}</b></div>
      ${status.android ? '' : `<div>Serveur (VAPID) : <b>${status.vapidConfigured ? 'ok' : 'manquant'}</b></div>`}
      <div>Contexte : ${escapeText(context)}</div>
      ${previewHtml()}
      ${status.enabled ? '<button type="button" class="rem-link" id="notif-off">Désactiver sur cet appareil</button>' : ''}
    </div>
  </details>`;
}

function toggleHtml(id, label, hint, on) {
  return `<div class="rem-toggle-row">
    <div class="rem-toggle-text"><div class="rem-toggle-label" id="${id}-label">${label}</div><div class="rem-toggle-hint">${hint}</div></div>
    <button type="button" class="rem-switch" role="switch" id="${id}" aria-checked="${on}" aria-labelledby="${id}-label"><span></span></button>
  </div>`;
}

/** « Groupes à notifier » : inutile avec un seul groupe, sauf pour le réactiver. */
function groupsSectionHtml(groups) {
  if (groups.length < 2 && groups.every(g => g.enabled)) return '';
  return `<div class="rem-section-label">Groupes à notifier</div>
    <p class="rem-hint">Les alertes pendant les matchs dépendent de tes équipes, pas de ce choix.</p>
    <div class="rem-toggles">
      ${groups.map(g => `<div class="rem-toggle-row rem-group-row${g.enabled ? '' : ' is-off'}">
        <div class="rem-toggle-text"><div class="rem-toggle-label" id="rem-group-${g.id}-label">${escapeText(g.name)}</div></div>
        <button type="button" class="rem-switch" role="switch" id="rem-group-${g.id}" data-group-reminders="${g.id}" aria-checked="${g.enabled}" aria-labelledby="rem-group-${g.id}-label"><span></span></button>
      </div>`).join('')}
    </div>`;
}

/** Pourquoi la liste des prochains rappels est vide. */
function noUpcomingText(active, mutedGroup) {
  if (!active) return 'Aucun rappel : les deux sont en pause.';
  if (mutedGroup) return `Les rappels de ${escapeText(mutedGroup.name)} sont coupés.`;
  return 'Aucun rappel prévu : tout est pronostiqué pour les prochains jours.';
}

export function closeNotificationPanel() {
  document.getElementById('notif-panel')?.remove();
}

/**
 * Feuille « Rappels de match » : état sur cet appareil, choix matin / avant-match,
 * prochains rappels prévus. Les détails techniques restent sous « Diagnostic ».
 */
export function openNotificationPanel(_anchorEl, { onEnabled, onDisabled, onFollowChange, groupId } = {}) {
  closeNotificationPanel();

  const overlay = document.createElement('div');
  overlay.id = 'notif-panel';
  overlay.className = 'modal-overlay rem-overlay';
  overlay.innerHTML = `<div class="modal-sheet rem-sheet" role="dialog" aria-modal="true" aria-labelledby="rem-title">
    <div class="modal-head">
      <div class="jn" id="rem-title">Notifications</div>
      <button type="button" class="modal-close" id="rem-close" aria-label="Fermer">✕</button>
    </div>
    <div id="rem-body"><div class="rem-loading">Chargement…</div></div>
  </div>`;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  overlay.querySelector('#rem-close').onclick = close;
  overlay.querySelector('#rem-close').focus();

  const body = overlay.querySelector('#rem-body');

  let clubsPromise = null;

  async function setTeam(teamId, followed) {
    try {
      await notifPrefsApi.setTeam(teamId, followed);
      onFollowChange?.();
      paint();
    } catch (err) {
      showToast(err.message || 'Impossible de modifier tes équipes');
    }
  }

  /** « Mes équipes » : retrait d'une équipe, recherche et ajout. */
  function bindTeamPicker(teams) {
    body.querySelectorAll('[data-team-remove]').forEach((btn) => {
      btn.onclick = () => { btn.disabled = true; setTeam(Number(btn.dataset.teamRemove), false); };
    });
    const addBtn = body.querySelector('#rem-team-add');
    const picker = body.querySelector('#rem-team-picker');
    const search = body.querySelector('#rem-team-search');
    const results = body.querySelector('#rem-team-results');
    if (!addBtn || !picker || !search || !results) return;
    const followedIds = new Set(teams.map(t => t.teamId));
    hideBrokenLogos(body.querySelector('.rem-teams'));

    const renderResults = (clubs) => {
      const q = foldText(search.value.trim());
      const list = clubs
        .filter(c => !followedIds.has(Number(c.team_id)) && (!q || foldText(c.team_name).includes(q)))
        .slice(0, 8);
      results.innerHTML = list.length
        ? list.map(c => `<button type="button" class="rem-team-result" role="listitem" data-team-add="${Number(c.team_id)}">
            <img src="${teamLogoUrl(c.team_id)}" alt="" loading="lazy">
            <span><b>${escapeText(c.team_name)}</b><small>${escapeText(c.comp_nom ?? '')}</small></span>
          </button>`).join('')
        : '<div class="rem-empty">Aucune équipe trouvée.</div>';
      hideBrokenLogos(results);
      results.querySelectorAll('[data-team-add]').forEach((btn) => {
        btn.onclick = () => { btn.disabled = true; setTeam(Number(btn.dataset.teamAdd), true); };
      });
    };

    addBtn.onclick = async () => {
      const open = picker.hidden;
      picker.hidden = !open;
      addBtn.setAttribute('aria-expanded', String(open));
      if (!open) return;
      search.focus();
      if (!groupId) {
        results.innerHTML = '<div class="rem-empty">Ouvre un groupe pour choisir tes équipes.</div>';
        return;
      }
      results.innerHTML = '<div class="rem-loading">Chargement…</div>';
      clubsPromise ??= notifPrefsApi.clubs(groupId).then((rows) => {
        const seen = new Map();
        for (const c of rows ?? []) {
          if (!c?.team_id) continue;
          const prev = seen.get(Number(c.team_id));
          // Un club présent en coupe d'Europe s'affiche avec son championnat.
          if (!prev || (prev.comp_code === 'LDC' && c.comp_code !== 'LDC')) seen.set(Number(c.team_id), c);
        }
        return [...seen.values()].sort((a, b) => a.team_name.localeCompare(b.team_name, 'fr'));
      });
      try {
        const clubs = await clubsPromise;
        renderResults(clubs);
        search.oninput = () => renderResults(clubs);
      } catch (err) {
        clubsPromise = null;
        results.innerHTML = `<div class="rem-empty">${escapeText(err.message || 'Équipes indisponibles')}</div>`;
      }
    };
  }

  async function paint() {
    const status = await getNotificationStatus();
    const kind = inactiveCase(status);
    let prefs = { morning: true, before: true, liveEvents: ['goal', 'halftime', 'end'] };
    let upcoming = [];
    let follows = [];
    let teams = [];
    if (!kind) {
      const [p, u, f, t] = await Promise.all([
        notifPrefsApi.get().catch(() => null),
        groupId ? notifPrefsApi.upcoming(groupId).catch(() => []) : [],
        notifPrefsApi.follows().catch(() => []),
        notifPrefsApi.teams().catch(() => []),
      ]);
      if (p) prefs = p;
      upcoming = u;
      follows = f;
      teams = t;
    }
    if (!document.body.contains(overlay)) return;

    const active = !kind && (prefs.morning || prefs.before);
    const groups = prefs.groups ?? [];
    const openGroup = groups.find(g => g.id === Number(groupId));
    const pill = kind
      ? '<span class="rem-pill is-off">Désactivées</span>'
      : `<span class="rem-pill is-on">Activées</span>`;
    overlay.querySelector('.modal-head .jn').innerHTML = `Notifications ${pill}`;

    body.innerHTML = kind
      ? `${inactiveHtml(kind, status)}${diagnosticHtml(status)}`
      : `<div class="rem-section-label">Rappels pour pronostiquer</div>
        <div class="rem-toggles">
          ${toggleHtml('rem-morning', 'Le matin', 'Les matchs du jour à pronostiquer', prefs.morning)}
          ${toggleHtml('rem-before', '1 h avant le match', 'Seulement si tu n’as pas encore pronostiqué', prefs.before)}
        </div>
        ${groupsSectionHtml(groups)}
        <div class="rem-section-label">Prochains rappels${groups.length > 1 && openGroup ? ` · ${escapeText(openGroup.name)}` : ''}</div>
        <div class="rem-upcoming">
          ${upcoming.length
            ? upcoming.map(u => {
              const w = formatReminderWhen(u.at);
              return `<div class="rem-upcoming-row">
                <span class="rem-when"><b>${w.time}</b><small>${escapeText(w.day)}</small></span>
                <span class="rem-what"><b>${escapeText(u.title)}</b><small>${escapeText(u.detail)}</small></span>
              </div>`;
            }).join('')
            : `<div class="rem-empty">${noUpcomingText(active, openGroup?.enabled === false ? openGroup : null)}</div>`}
        </div>
        ${liveSectionHtml(prefs, follows, teams)}
        <div class="rem-actions">
          <button type="button" class="btn btn-secondary" id="notif-test">Envoyer un test</button>
        </div>
        ${diagnosticHtml(status)}`;

    body.querySelector('#notif-on')?.addEventListener('click', async () => {
      try {
        const ok = await enablePushNotifications();
        if (ok) onEnabled?.();
      } catch (err) {
        showToast(err.message || 'Impossible d’activer les rappels');
      }
      paint();
    });
    body.querySelector('#notif-settings')?.addEventListener('click', openAndroidPushSettings);
    body.querySelector('#notif-recheck')?.addEventListener('click', async () => {
      if (!status.android && Notification.permission === 'denied') {
        showToast('Toujours bloqué : autorise Matchday puis réessaie');
        return;
      }
      const ok = await enablePushNotifications();
      if (ok) onEnabled?.();
      paint();
    });
    body.querySelector('#notif-test')?.addEventListener('click', async () => {
      await sendTestPushFromApp();
      const { demoReminder } = await import('./reminders.js');
      demoReminder(onEnabled);
    });
    body.querySelectorAll('[data-preview]').forEach((btn) => {
      btn.onclick = () => previewNotification(btn.dataset.preview).catch(err => showToast(err.message || 'Test impossible'));
    });
    body.querySelector('#notif-off')?.addEventListener('click', async () => {
      await disablePushNotifications();
      onDisabled?.();
      paint();
    });

    body.querySelectorAll('[data-live-event]').forEach((chip) => {
      chip.onclick = async () => {
        const key = chip.dataset.liveEvent;
        const current = new Set(prefs.liveEvents ?? []);
        if (current.has(key)) current.delete(key); else current.add(key);
        chip.classList.toggle('is-on', current.has(key));
        chip.setAttribute('aria-pressed', String(current.has(key)));
        try {
          prefs = await notifPrefsApi.save({ liveEvents: [...current] });
        } catch (err) {
          paint();
          showToast(err.message || 'Réglage non enregistré');
        }
      };
    });
    body.querySelectorAll('[data-unfollow]').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          await notifPrefsApi.unfollow(Number(btn.dataset.unfollow));
          onFollowChange?.();
          paint();
        } catch (err) {
          btn.disabled = false;
          showToast(err.message || 'Impossible de modifier le suivi');
        }
      };
    });

    bindTeamPicker(teams);

    body.querySelectorAll('[data-group-reminders]').forEach((sw) => {
      sw.onclick = async () => {
        const next = sw.getAttribute('aria-checked') !== 'true';
        sw.disabled = true;
        sw.setAttribute('aria-checked', String(next));
        try {
          await notifPrefsApi.setGroup(Number(sw.dataset.groupReminders), next);
          await paint();
          body.querySelector(`#${sw.id}`)?.focus();
        } catch (err) {
          sw.disabled = false;
          sw.setAttribute('aria-checked', String(!next));
          showToast(err.message || 'Réglage non enregistré');
        }
      };
    });

    for (const key of ['morning', 'before']) {
      const sw = body.querySelector(`#rem-${key}`);
      if (!sw) continue;
      sw.onclick = async () => {
        const next = sw.getAttribute('aria-checked') !== 'true';
        sw.setAttribute('aria-checked', String(next));
        try {
          prefs = await notifPrefsApi.save({ [key]: next });
          paint();
        } catch (err) {
          sw.setAttribute('aria-checked', String(!next));
          showToast(err.message || 'Réglage non enregistré');
        }
      };
    }
  }

  paint();
}
