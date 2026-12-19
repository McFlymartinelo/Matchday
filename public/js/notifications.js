import { api, showToast } from './api.js';

const SW_URL = '/sw.js?v=18';
const PENDING_NAV_KEY = 'matchday_pending_nav';
const SW_REGISTER_OPTS = { scope: '/', updateViaCache: 'none' };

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
      };
    } catch { /* ignore */ }
  }
  return null;
}

export function stashNotificationDeepLinkFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const matchId = params.get('match');
  const screen = params.get('screen');
  if (!matchId && screen !== 'matches') return;

  sessionStorage.setItem(PENDING_NAV_KEY, JSON.stringify({
    matchId: matchId ? Number(matchId) : null,
    groupId: params.get('group') ? Number(params.get('group')) : null,
    competitionId: params.get('comp') ? Number(params.get('comp')) : null,
  }));
  history.replaceState({}, '', window.location.pathname);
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
  const hadSwController = !!navigator.serviceWorker.controller;
  let swReloading = false;

  // Quand une nouvelle version du SW prend le contrôle (déploiement), on
  // recharge une fois pour charger le nouvel index.html + les nouveaux assets (servis en no-cache).
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSwController || swReloading) return;
    swReloading = true;
    window.location.reload();
  });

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
  const options = { body, tag: `md-${Date.now()}`, data: { url: openUrl } };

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

export async function getNotificationStatus() {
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

export async function enablePushNotifications() {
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

export function setupPushMessageListener(onPush, onNav) {
  registerPushHandlers({ onPush, onNav });
}

const notifPrefsApi = {
  get: () => api('/notifications/preferences'),
  save: (body) => api('/notifications/preferences', { method: 'PUT', body: JSON.stringify(body) }),
  upcoming: (groupId) => api(`/notifications/upcoming?groupId=${encodeURIComponent(groupId)}`),
};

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
  const context = [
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
      <div>Serveur (VAPID) : <b>${status.vapidConfigured ? 'ok' : 'manquant'}</b></div>
      <div>Contexte : ${escapeText(context)}</div>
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

export function closeNotificationPanel() {
  document.getElementById('notif-panel')?.remove();
}

/**
 * Feuille « Rappels de match » : état sur cet appareil, choix matin / avant-match,
 * prochains rappels prévus. Les détails techniques restent sous « Diagnostic ».
 */
export function openNotificationPanel(_anchorEl, { onEnabled, onDisabled, groupId } = {}) {
  closeNotificationPanel();

  const overlay = document.createElement('div');
  overlay.id = 'notif-panel';
  overlay.className = 'modal-overlay rem-overlay';
  overlay.innerHTML = `<div class="modal-sheet rem-sheet" role="dialog" aria-modal="true" aria-labelledby="rem-title">
    <div class="modal-head">
      <div class="jn" id="rem-title">Rappels de match</div>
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

  async function paint() {
    const status = await getNotificationStatus();
    const kind = inactiveCase(status);
    let prefs = { morning: true, before: true };
    let upcoming = [];
    if (!kind) {
      try { prefs = await notifPrefsApi.get(); } catch { /* défauts */ }
      if (groupId) {
        try { upcoming = await notifPrefsApi.upcoming(groupId); } catch { /* ignore */ }
      }
    }
    if (!document.body.contains(overlay)) return;

    const active = !kind && (prefs.morning || prefs.before);
    const pill = kind
      ? '<span class="rem-pill is-off">Désactivés</span>'
      : `<span class="rem-pill ${active ? 'is-on' : 'is-off'}">${active ? 'Activés' : 'En pause'}</span>`;
    overlay.querySelector('.modal-head .jn').innerHTML = `Rappels de match ${pill}`;

    body.innerHTML = kind
      ? `${inactiveHtml(kind, status)}${diagnosticHtml(status)}`
      : `<div class="rem-toggles">
          ${toggleHtml('rem-morning', 'Le matin', 'Les matchs du jour à pronostiquer', prefs.morning)}
          ${toggleHtml('rem-before', '1 h avant le match', 'Seulement si tu n’as pas encore pronostiqué', prefs.before)}
        </div>
        <div class="rem-section-label">Prochains rappels</div>
        <div class="rem-upcoming">
          ${upcoming.length
            ? upcoming.map(u => {
              const w = formatReminderWhen(u.at);
              return `<div class="rem-upcoming-row">
                <span class="rem-when"><b>${w.time}</b><small>${escapeText(w.day)}</small></span>
                <span class="rem-what"><b>${escapeText(u.title)}</b><small>${escapeText(u.detail)}</small></span>
              </div>`;
            }).join('')
            : `<div class="rem-empty">${active ? 'Aucun rappel prévu : tout est pronostiqué pour les prochains jours.' : 'Aucun rappel : les deux sont en pause.'}</div>`}
        </div>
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
    body.querySelector('#notif-recheck')?.addEventListener('click', async () => {
      if (Notification.permission === 'denied') {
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
    body.querySelector('#notif-off')?.addEventListener('click', async () => {
      await disablePushNotifications();
      onDisabled?.();
      paint();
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
