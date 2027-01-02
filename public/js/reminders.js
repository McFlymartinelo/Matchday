import { api, matches, showToast, escapeHtml } from './api.js';
import { showSystemNotification, notificationsEnabled } from './notifications.js';

const REMINDER_MIN = Number(localStorage.getItem('matchday_reminder_min') || 55);
const REMINDER_MAX = Number(localStorage.getItem('matchday_reminder_max') || 65);

let pollTimer = null;

export function showReminderBanner(match, onGo) {
  document.querySelectorAll('.reminder-banner').forEach(el => el.remove());

  const mins = Math.max(1, Math.round((new Date(match.kickoff_at) - Date.now()) / 60000));
  const time = new Date(match.kickoff_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const banner = document.createElement('div');
  banner.className = 'reminder-banner';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `
    <div class="reminder-banner-inner">
      <span class="reminder-countdown" aria-hidden="true"><b>${mins}</b><small>min</small></span>
      <div class="reminder-banner-text">
        <strong>${escapeHtml(match.home_team_name)} – ${escapeHtml(match.away_team_name)}</strong>
        <span>Coup d’envoi ${time} · sans prono</span>
      </div>
      <button type="button" class="btn btn-primary reminder-go">Pronostiquer</button>
      <button type="button" class="reminder-close" aria-label="Fermer le rappel">✕</button>
    </div>
  `;

  // Glisser vers le haut pour fermer
  let startY = null;
  banner.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; }, { passive: true });
  banner.addEventListener('touchend', (e) => {
    if (startY != null && e.changedTouches[0].clientY - startY < -30) banner.remove();
    startY = null;
  });

  const nav = {
    matchId: match.id,
    groupId: match.groupId ?? match.group_id,
    competitionId: match.competition_id ?? match.competitionId,
  };

  banner.querySelector('.reminder-go').onclick = () => {
    banner.remove();
    if (nav.matchId) onGo?.(nav);
    else onGo?.();
  };
  banner.querySelector('.reminder-close').onclick = () => banner.remove();

  document.body.appendChild(banner);
}

export function alertForMatch(match, onGo) {
  const mins = Math.max(1, Math.round((new Date(match.kickoff_at) - Date.now()) / 60000));
  const time = new Date(match.kickoff_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const lead = mins >= 50 ? 'Plus qu’1 h' : `Plus que ${mins} min`;
  const title = `⏰ ${lead}`;
  const body = `${match.home_team_name} – ${match.away_team_name} à ${time}, tu n’as pas encore pronostiqué.`;
  const clickUrl = match.id && match.groupId
    ? `/?screen=matches&group=${match.groupId}${match.competition_id ? `&comp=${match.competition_id}` : ''}&match=${match.id}`
    : '/?screen=matches';

  showReminderBanner(match, onGo);
  showSystemNotification(title, body, clickUrl);
}

export async function checkMatchReminders(state, onGo) {
  if (!state.group?.id || !notificationsEnabled()) return [];

  // Respecte les choix « 1 h avant le match » et « Groupes à notifier ».
  try {
    const prefs = await api('/notifications/preferences');
    if (prefs.before === false) return [];
    if (prefs.groups?.some(g => g.id === Number(state.group.id) && !g.enabled)) return [];
  } catch { /* par défaut : actif */ }

  const list = await matches.list(state.group.id);
  const now = Date.now();
  const alerted = [];

  for (const m of list) {
    if (m.prediction || m.isLocked) continue;
    const mins = (new Date(m.kickoff_at) - now) / 60000;
    if (mins < REMINDER_MIN || mins > REMINDER_MAX) continue;

    const key = `md-reminder-${m.id}`;
    if (sessionStorage.getItem(key)) continue;

    sessionStorage.setItem(key, '1');
    alertForMatch(m, () => onGo?.({
      matchId: m.id,
      groupId: state.group?.id,
      competitionId: m.competition_id,
    }));
    alerted.push(m);
  }

  return alerted;
}

export function startMatchReminders(state, onGo) {
  stopMatchReminders();
  if (!notificationsEnabled()) return;

  const tick = () => checkMatchReminders(state, onGo).catch(() => {});
  tick();
  pollTimer = setInterval(tick, 60000);
}

export function stopMatchReminders() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

/** Pour les tests : simule un rappel visuel immédiat */
export function demoReminder(onGo) {
  alertForMatch({
    home_team_name: 'Paris Saint-Germain',
    away_team_name: 'Olympique de Marseille',
    kickoff_at: new Date(Date.now() + 3600000).toISOString(),
  }, onGo);
}

export function handlePushPayload(payload, state, onGo) {
  showToast(payload.title ?? payload.body ?? 'Notification');

  let nav = null;
  if (payload.matchId) {
    nav = {
      matchId: Number(payload.matchId),
      groupId: payload.groupId ? Number(payload.groupId) : state.group?.id,
      competitionId: payload.competitionId ? Number(payload.competitionId) : null,
    };
  } else if (payload.url) {
    try {
      const params = new URL(payload.url, window.location.origin).searchParams;
      nav = {
        matchId: params.get('match') ? Number(params.get('match')) : null,
        groupId: params.get('group') ? Number(params.get('group')) : state.group?.id,
        competitionId: params.get('comp') ? Number(params.get('comp')) : null,
      };
    } catch { /* ignore */ }
  }

  if (nav?.matchId) {
    showReminderBanner({
      id: nav.matchId,
      groupId: nav.groupId,
      competition_id: nav.competitionId,
      home_team_name: payload.body?.split(' vs ')?.[0] ?? 'Match',
      away_team_name: payload.body?.split(' vs ')?.[1]?.split(' dans')?.[0]?.trim() ?? '',
      kickoff_at: new Date(Date.now() + 3600000).toISOString(),
    }, onGo);
  } else if (payload.url?.includes('matches') || payload.url === '/?screen=matches') {
    showReminderBanner({
      home_team_name: payload.body?.split(' vs ')?.[0] ?? 'Match',
      away_team_name: payload.body?.split(' vs ')?.[1]?.split(' dans')?.[0] ?? '',
      kickoff_at: new Date(Date.now() + 3600000).toISOString(),
    }, onGo);
  }
}
