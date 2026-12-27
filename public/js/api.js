import { normTeamName, displayTeamName } from './teamNames.js';
import { savedAndroidToken, saveAndroidToken } from './androidApp.js';

export { normTeamName, displayTeamName };

const API = '/api';

function getToken() {
  return localStorage.getItem('matchday_token');
}

function setToken(token) {
  if (token) localStorage.setItem('matchday_token', token);
  else localStorage.removeItem('matchday_token');
}

/** Normalise un id championnat (évite les resets string vs number). */
export function compId(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function sameCompId(a, b) {
  const na = compId(a);
  const nb = compId(b);
  return na != null && nb != null && na === nb;
}

export function findCompetition(comps, id) {
  const wanted = compId(id);
  if (wanted == null) return null;
  return comps.find(c => sameCompId(c.id, wanted)) ?? null;
}

export function loadSavedCompId(key, comps) {
  const saved = compId(localStorage.getItem(key));
  if (saved == null) return null;
  return findCompetition(comps, saved) ? saved : null;
}

export function saveCompId(key, id) {
  const n = compId(id);
  if (n != null) localStorage.setItem(key, String(n));
}

/** Fiches déjà lues, gardées peu de temps : les rouvrir ou les précharger ne coûte rien. */
const footballCache = new Map();
const FOOTBALL_CACHE_MS = 2 * 60_000;

function cachedApi(path) {
  const hit = footballCache.get(path);
  if (hit && hit.expiresAt > Date.now()) return hit.promise;
  const entry = { promise: api(path), expiresAt: Date.now() + FOOTBALL_CACHE_MS };
  footballCache.set(path, entry);
  entry.promise.catch(() => {
    if (footballCache.get(path) === entry) footballCache.delete(path);
  });
  return entry.promise;
}

export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  // Une écriture (prono, changement de compte…) peut périmer les fiches gardées en mémoire.
  if (options.method && options.method !== 'GET') footballCache.clear();
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Repli des images cassées (logos, écussons). Remplace les attributs
// `onerror="…"` inline, interdits par la CSP sans 'unsafe-inline'.
// L'événement `error` ne remonte pas : on l'écoute en phase de capture.
//   data-fallback="next"          → masque l'image, affiche l'élément suivant
//   data-fallback-text="…"        → remplace l'image par ce texte
//   data-fallback="photo"         → ajoute `is-missing` au conteneur [data-photo]
if (typeof document !== 'undefined') {
  const markMissing = img => img.closest('[data-photo]')?.classList.add('is-missing');
  // Sans photo, BSD répond 200 avec un PNG transparent de 1×1 : pas d'`error`.
  document.addEventListener('load', (event) => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.dataset.fallback === 'photo' && img.naturalWidth <= 1) markMissing(img);
  }, true);
  document.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.dataset.fallback === 'photo') {
      markMissing(img);
    } else if (img.dataset.fallback === 'next') {
      img.classList.add('hidden');
      img.nextElementSibling?.classList.remove('hidden');
    } else if (img.dataset.fallbackText !== undefined) {
      img.replaceWith(document.createTextNode(img.dataset.fallbackText));
    }
  }, true);
}

export async function apiPublic(path) {
  const res = await fetch(`${API}${path}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

/** Le téléphone ne doit plus recevoir les alertes du joueur qui se déconnecte. */
function forgetAndroidDevice() {
  const device = savedAndroidToken();
  if (!device || !getToken()) return;
  // keepalive : la page est rechargée juste après.
  api('/notifications/android', { method: 'DELETE', body: JSON.stringify({ token: device }), keepalive: true })
    .catch(() => {});
  saveAndroidToken(null);
}

export const auth = {
  register: (body) => api('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => api('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  sendOtp: (body) => api('/auth/send-otp', { method: 'POST', body: JSON.stringify(body) }),
  verifyOtp: (body) => api('/auth/verify-otp', { method: 'POST', body: JSON.stringify(body) }),
  resendOtp: (body) => api('/auth/resend-otp', { method: 'POST', body: JSON.stringify(body) }),
  changePassword: (body) => api('/auth/change-password', { method: 'POST', body: JSON.stringify(body) }),
  me: () => api('/auth/me'),
  updateProfile: (body) => api('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
  logout: () => {
    forgetAndroidDevice();
    setToken(null);
  },
  setToken,
  getToken,
  isLoggedIn: () => !!getToken(),
};

export const groups = {
  list: () => api('/groups/mine'),
  public: () => api('/groups/public'),
  publicList: () => apiPublic('/groups/public/list'),
  create: (body) => api('/groups', { method: 'POST', body: JSON.stringify(body) }),
  join: (payload) => {
    const body = typeof payload === 'string' ? { inviteCode: payload } : payload;
    return api('/groups/join', { method: 'POST', body: JSON.stringify(body) });
  },
  get: (id) => api(`/groups/${id}`),
  competitions: () => api('/groups/competitions'),
  updateCompetitions: (id, competitionIds) =>
    api(`/groups/${id}/competitions`, { method: 'PATCH', body: JSON.stringify({ competitionIds }) }),
  clubs: (groupId) => api(`/groups/${groupId}/clubs`),
};

export const specialBets = {
  list: (groupId) => api(`/groups/${groupId}/special-bets`),
  group: (groupId) => api(`/groups/${groupId}/special-bets/group`),
  teams: (groupId, competitionId) => api(`/groups/${groupId}/special-bets/teams/${competitionId}`),
  save: (groupId, body) => api(`/groups/${groupId}/special-bets`, { method: 'POST', body: JSON.stringify(body) }),
};

export const matches = {
  list: (groupId, params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api(`/groups/${groupId}/matches${q ? '?' + q : ''}`);
  },
  detail: (groupId, matchId) => api(`/groups/${groupId}/matches/${matchId}`),
  live: (groupId) => api(`/groups/${groupId}/live`),
  predict: (groupId, body) =>
    api(`/groups/${groupId}/predictions`, { method: 'POST', body: JSON.stringify(body) }),
  groupPredictions: (groupId, matchId) =>
    api(`/groups/${groupId}/matches/${matchId}/predictions`),
};

/** Matchs suivis en direct (alertes buts, mi-temps, fin). */
export const liveFollows = {
  list: () => api('/notifications/follows'),
  set: (matchId, followed) =>
    api(`/notifications/follows/${matchId}`, { method: 'PUT', body: JSON.stringify({ followed }) }),
};

/** Infos football (BSD) : fiche club et onglets du match. */
export const football = {
  club: (groupId, teamId) => cachedApi(`/groups/${groupId}/teams/${teamId}`),
  /** part : 'profile' | 'career' | 'recent' | 'honours' */
  player: (groupId, playerId, part) => cachedApi(`/groups/${groupId}/players/${playerId}/${part}`),
  /** Sans cache : la réponse peut être « calcul en cours ». */
  playerRadar: (groupId, playerId) => api(`/groups/${groupId}/players/${playerId}/radar`),
  search: (groupId, q) => api(`/groups/${groupId}/search?${new URLSearchParams({ q })}`),
  searchPlayers: (groupId, q) => api(`/groups/${groupId}/search?${new URLSearchParams({ q, part: 'players' })}`),
  insights: (groupId, matchId, kind) => api(`/groups/${groupId}/matches/${matchId}/insights/${kind}`),
};

/** Actualités foot. section : 'france' | 'etranger' | 'videos' */
export const news = {
  list: (section) => cachedApi(`/news?${new URLSearchParams({ section })}`),
  /** Sources proposées et celles coupées par le joueur. */
  sources: () => cachedApi('/news/sources'),
  saveSources: (off) => api('/news/sources', { method: 'PUT', body: JSON.stringify({ off }) }),
};

export const standings = {
  general: (groupId, competitionId) => {
    const q = competitionId ? `?competitionId=${competitionId}` : '';
    return api(`/groups/${groupId}/standings${q}`);
  },
  matchday: (groupId, matchday, competitionId) => {
    const q = competitionId ? `?competitionId=${competitionId}` : '';
    return api(`/groups/${groupId}/standings/matchday/${matchday}${q}`);
  },
  official: (groupId, competitionId) =>
    api(`/groups/${groupId}/standings/official/${competitionId}`),
  allOfficial: (groupId, competitionId) =>
    api(`/groups/${groupId}/standings/official${competitionId ? `?competitionId=${competitionId}` : ''}`),
  stats: (groupId, userId) => {
    const q = userId ? `?userId=${userId}` : '';
    return api(`/groups/${groupId}/stats${q}`);
  },
  profile: (groupId) => api(`/groups/${groupId}/profile`),
  analytics: (groupId) => api(`/groups/${groupId}/analytics`),
  history: (groupId, competitionId) => {
    const q = competitionId ? `?competitionId=${competitionId}` : '';
    return api(`/groups/${groupId}/standings/history${q}`);
  },
  duel: (groupId, userIdA, userIdB) => api(`/groups/${groupId}/duel?a=${userIdA}&b=${userIdB}`),
};

export const seasonXi = {
  get: (groupId, userId) => {
    const q = userId ? `?userId=${userId}` : '';
    return api(`/groups/${groupId}/season-xi${q}`);
  },
  save: (groupId, players, formation = '433') =>
    api(`/groups/${groupId}/season-xi`, {
      method: 'PUT',
      body: JSON.stringify({ players, formation }),
    }),
  search: (groupId, q, competitionId) => {
    const params = new URLSearchParams({ q });
    if (competitionId) params.set('competitionId', competitionId);
    return api(`/groups/${groupId}/season-xi/search?${params}`);
  },
  browse: (groupId, competitionId, q) => {
    const params = new URLSearchParams();
    if (competitionId) params.set('competitionId', competitionId);
    if (q) params.set('q', q);
    const qs = params.toString();
    return api(`/groups/${groupId}/season-xi/browse${qs ? `?${qs}` : ''}`);
  },
};

export const chat = {
  list: (groupId) => api(`/groups/${groupId}/chat`),
  send: (groupId, content) =>
    api(`/groups/${groupId}/chat`, { method: 'POST', body: JSON.stringify({ content }) }),
  react: (groupId, messageId, emoji) =>
    api(`/groups/${groupId}/chat/${messageId}/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) }),
};

export function showToast(msg, type = 'default') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `toast toast-${type}`;
  el.classList.add('show');
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

export function compColors(code) {
  const map = {
    L1: { color: 'var(--l1)', bg: 'var(--l1-bg)', cls: 'l1' },
    LDC: { color: 'var(--ldc)', bg: 'var(--ldc-bg)', cls: 'ldc' },
    PL: { color: 'var(--pl)', bg: 'var(--pl-bg)', cls: 'pl' },
    PD: { color: 'var(--liga)', bg: 'var(--liga-bg)', cls: 'liga' },
    SA: { color: 'var(--serie)', bg: 'var(--serie-bg)', cls: 'serie' },
    BL1: { color: 'var(--bundesliga)', bg: 'var(--bundesliga-bg)', cls: 'bl1' },
  };
  return map[code] ?? { color: 'var(--accent-text)', bg: 'var(--accent-soft)', cls: 'all' };
}

export function compLogoHtml(comp, className = 'comp-logo') {
  const logo = comp?.logo?.replace(/\.svg(\?.*)?$/i, '.png$1');
  if (logo) {
    const fallback = escapeHtml(comp.emoji ?? comp.code ?? '');
    return `<img src="${logo}" alt="" class="${className}" loading="lazy"
      data-fallback-text="${fallback}">`;
  }
  return comp?.emoji ?? '';
}

const teamLogoMaps = new Map();

/**
 * Nom d'équipe → id BSD, pour les matchs sans id direct.
 * `maxWaitMs` : au-delà, on rend une carte vide plutôt que de bloquer l'écran ;
 * la requête continue et sert au rendu suivant.
 */
export async function buildTeamLogoMap(groupId, { maxWaitMs = null } = {}) {
  let pending = teamLogoMaps.get(groupId);
  if (!pending) {
    pending = groups.clubs(groupId).then((clubs) => {
      const map = new Map();
      for (const t of clubs) {
        map.set(normTeamName(t.team_name), t.team_id);
        if (t.short_name) map.set(normTeamName(t.short_name), t.team_id);
      }
      if (!map.size) teamLogoMaps.delete(groupId);
      return map;
    }).catch(() => {
      teamLogoMaps.delete(groupId);
      return new Map();
    });
    teamLogoMaps.set(groupId, pending);
  }
  if (maxWaitMs == null) return pending;
  return Promise.race([pending, new Promise(r => setTimeout(() => r(new Map()), maxWaitMs))]);
}

export function teamCrest(name, compCode, teamId = null) {
  const letters = (name || '???').replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || '???';
  const logoUrl = teamId ? `https://sports.bzzoiro.com/img/team/${teamId}/?bg=transparent` : null;

  if (logoUrl) {
    return `<span class="crest-wrap">
      <img src="${logoUrl}" alt="" class="crest-img" loading="lazy" data-fallback="next">
      <span class="crest-sm crest-fallback hidden">${letters}</span>
    </span>`;
  }

  return `<div class="crest-sm">${letters}</div>`;
}

/** Portrait BSD détouré (150×150 au plus). Repli : `is-missing` sur le conteneur [data-photo]. */
export function playerPhotoImg(playerId, { lazy = true } = {}) {
  const id = Number(playerId);
  if (!Number.isFinite(id) || id <= 0) return '';
  return `<img src="https://sports.bzzoiro.com/img/player/${id}/?bg=transparent" alt=""${lazy ? ' loading="lazy"' : ''} data-fallback="photo">`;
}

/** « Ousmane Dembélé » → « OD » ; « Lucas da Silva » → « LS » ; « Marquinhos » → « M ». */
export function nameInitials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return (words[0][0] + (words.length > 1 ? words.at(-1)[0] : '')).toUpperCase();
}

const PARIS_TZ = 'Europe/Paris';

export function parseKickoffDate(kickoff) {
  if (!kickoff) return null;
  const raw = String(kickoff);
  const d = raw.includes('T') || /Z|[+-]\d{2}:?\d{2}$/.test(raw)
    ? new Date(raw)
    : new Date(`${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatKickoffLabel(kickoff) {
  const d = parseKickoffDate(kickoff);
  if (!d) return '';

  const parts = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: PARIS_TZ,
  }).formatToParts(d);

  const pick = (type) => parts.find(p => p.type === type)?.value ?? '';
  const weekdayRaw = pick('weekday').replace(/\.$/, '');
  const day = pick('day');
  const month = pick('month').replace(/\.$/, '');
  const hour = pick('hour').padStart(2, '0');
  const minute = pick('minute').padStart(2, '0');
  if (!day || !hour) return '';

  const weekday = weekdayRaw
    ? `${weekdayRaw.charAt(0).toUpperCase()}${weekdayRaw.slice(1).toLowerCase()}.`
    : '';
  return `${weekday} ${day} ${month} · ${hour}h${minute}`.replace(/^\s+/, '');
}

export function formatCountdown(kickoff) {
  const d = parseKickoffDate(kickoff);
  if (!d) return null;
  const diff = d - new Date();
  if (diff <= 0) return null;
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (h >= 24) return `dans ${Math.floor(h / 24)} j ${h % 24} h`;
  if (h < 1) return `dans ${m} min`;
  return `dans ${h} h ${String(m).padStart(2, '0')}`;
}

/** Heure de coup d'envoi à Paris, en deux parties (« 21 », « 00 ») pour l'afficher avec le deux-points de la marque. */
export function kickoffClockParts(kickoff) {
  const d = parseKickoffDate(kickoff);
  if (!d) return null;
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: PARIS_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const hour = parts.find(p => p.type === 'hour')?.value;
  const minute = parts.find(p => p.type === 'minute')?.value;
  return hour && minute ? { hour, minute } : null;
}

/** Petit carré incliné à la couleur du championnat : seul usage de ces couleurs dans l'interface. */
export function leagueDotHtml(compCode) {
  return `<span class="league-dot" style="--league:${compColors(compCode).color}" aria-hidden="true"></span>`;
}

export function initials(name) {
  const raw = (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return escapeHtml(raw);
}
