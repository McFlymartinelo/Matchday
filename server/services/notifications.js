import webpush from 'web-push';
import { all, get, run } from '../db/connection.js';
import { isFcmConfigured, sendFcm } from './fcm.js';
import { reminderCard, morningCard, noticeCard } from '../lib/androidCards.js';
import { displayTeamName } from '../../public/js/teamNames.js';
import { matchNotification, morningNotification } from '../lib/webCards.js';

const REMINDER_MINUTES = Number(process.env.NOTIFICATION_REMINDER_MINUTES ?? 60);
const WINDOW_MINUTES = Number(process.env.NOTIFICATION_WINDOW_MINUTES ?? 5);
const MORNING_TZ = process.env.NOTIFICATION_MORNING_TZ?.trim() || 'Europe/Paris';

export function getParisCalendarDay(date = new Date()) {
  return date.toLocaleDateString('en-CA', { timeZone: MORNING_TZ });
}

/** Heure locale « 21:00 » dans le fuseau des rappels. */
export function formatKickoffTime(value) {
  return new Date(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: MORNING_TZ });
}

function parseDbDate(value) {
  if (!value) return null;
  const raw = String(value);
  if (raw.includes('T')) return new Date(raw);
  return new Date(`${raw.replace(' ', 'T')}Z`);
}

let vapidConfigured = false;

export function configureWebPush() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@matchday.app';

  if (!publicKey || !privateKey) {
    vapidConfigured = false;
    return { ok: false, error: 'VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY manquants dans .env' };
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return { ok: true, publicKey };
}

export function getVapidPublicKey() {
  configureWebPush();
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

export function isPushConfigured() {
  configureWebPush();
  return vapidConfigured;
}

/**
 * Matchs sans pronostic dont le coup d'envoi est dans ~1h (fenêtre configurable).
 */
export async function findPendingReminderTargets(options = {}) {
  const minutes = options.minutes ?? REMINDER_MINUTES;
  const window = options.windowMinutes ?? WINDOW_MINUTES;
  const minOffset = minutes - window;
  const maxOffset = minutes + window;
  const matchId = options.matchId ?? null;

  let sql = `
    SELECT m.id AS match_id, m.competition_id, m.home_team_name, m.away_team_name, m.kickoff_at,
           m.home_bsd_team_id, m.away_bsd_team_id,
           gm.user_id, g.id AS group_id, g.name AS group_name, c.nom AS comp_nom
    FROM matches m
    JOIN competitions c ON c.id = m.competition_id
    JOIN group_competitions gc ON gc.competition_id = m.competition_id
    JOIN groups g ON g.id = gc.group_id
    JOIN group_members gm ON gm.group_id = g.id AND COALESCE(gm.notify_reminders, 1) = 1
    LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = gm.user_id AND p.group_id = g.id
    JOIN users u ON u.id = gm.user_id AND COALESCE(u.notify_before, 1) = 1
    LEFT JOIN notification_log nl ON nl.user_id = gm.user_id AND nl.match_id = m.id AND nl.type = 'prono_reminder'
    WHERE m.status IN ('scheduled', 'notstarted')
      AND datetime(m.kickoff_at) > datetime('now')
      AND datetime(m.kickoff_at) >= datetime('now', '+${minOffset} minutes')
      AND datetime(m.kickoff_at) <= datetime('now', '+${maxOffset} minutes')
      AND p.id IS NULL
      AND nl.id IS NULL
  `;
  const params = [];
  if (matchId) {
    sql += ' AND m.id = ?';
    params.push(matchId);
  }
  if (options.userId) {
    sql += ' AND gm.user_id = ?';
    params.push(options.userId);
  }
  if (options.groupId) {
    sql += ' AND g.id = ?';
    params.push(options.groupId);
  }

  return all(sql, params);
}

export async function savePushSubscription(userId, subscription) {
  const { endpoint, keys } = subscription;
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error('Subscription push invalide');
  }
  await run(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [userId, endpoint, keys.p256dh, keys.auth]
  );
}

export async function removePushSubscription(userId, endpoint) {
  await run('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', [userId, endpoint]);
}

export async function removeAllPushSubscriptions(userId) {
  await run('DELETE FROM push_subscriptions WHERE user_id = ?', [userId]);
}

async function getUserSubscriptions(userId) {
  return all('SELECT * FROM push_subscriptions WHERE user_id = ?', [userId]);
}

/* ---------- Téléphones Android ---------- */

/** Un téléphone n'appartient qu'au dernier joueur connecté dessus. */
export async function saveAndroidDevice(userId, token) {
  await run(
    `INSERT INTO android_devices (token, user_id) VALUES (?, ?)
     ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, updated_at = datetime('now')`,
    [token, userId]
  );
}

export async function removeAndroidDevice(userId, token) {
  await run('DELETE FROM android_devices WHERE user_id = ? AND token = ?', [userId, token]);
}

async function sendToAndroid(userId, { android, tag }) {
  if (!android || !isFcmConfigured()) return null;
  const devices = await all('SELECT token FROM android_devices WHERE user_id = ?', [userId]);
  if (!devices.length) return null;
  const result = { sent: 0, failed: 0, errors: [] };
  for (const { token } of devices) {
    try {
      await sendFcm(token, android, { collapseKey: tag });
      result.sent++;
    } catch (err) {
      result.failed++;
      result.errors.push({ host: 'fcm', status: err.status, message: err.message });
      if (err.unregistered) await run('DELETE FROM android_devices WHERE token = ?', [token]);
    }
  }
  return result;
}

/** Envoie au navigateur et à l'app Android ; `payload.android` décrit la notification de l'app. */
export async function sendPushToUser(userId, payload) {
  const { android, ...web } = payload;
  const [browser, phone] = await Promise.all([
    sendToBrowsers(userId, web),
    sendToAndroid(userId, { android, tag: payload.tag }),
  ]);
  if (!phone) return browser;
  return {
    sent: browser.sent + phone.sent,
    failed: browser.failed + phone.failed,
    skipped: false,
    errors: [...(browser.errors ?? []), ...phone.errors],
  };
}

async function sendToBrowsers(userId, payload) {
  if (!isPushConfigured()) {
    return { sent: 0, failed: 0, skipped: true, reason: 'VAPID non configuré' };
  }

  const subs = await getUserSubscriptions(userId);
  if (!subs.length) {
    return { sent: 0, failed: 0, skipped: true, reason: 'Aucun abonnement push — active la cloche 🔔' };
  }

  let sent = 0;
  let failed = 0;
  const errors = [];
  const body = JSON.stringify(payload);

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        body,
        // Pas de `topic` : Apple (web.push.apple.com) renvoie 400 BadWebPushTopic
        // dès que le topic dépasse 16 caractères (au lieu des 32 du RFC 8030).
        { TTL: 86400, urgency: 'high' }
      );
      sent++;
    } catch (err) {
      failed++;
      let host = '?';
      try { host = new URL(sub.endpoint).host; } catch { /* ignore */ }
      errors.push({
        endpoint: sub.endpoint.slice(0, 40),
        host,
        status: err.statusCode,
        message: err.message,
        body: typeof err.body === 'string' ? err.body.slice(0, 200) : undefined,
      });
      if (err.statusCode === 404 || err.statusCode === 410 || err.statusCode === 403) {
        await run('DELETE FROM push_subscriptions WHERE endpoint = ?', [sub.endpoint]);
      }
    }
  }

  return { sent, failed, skipped: false, errors };
}

export async function sendTestPush(userId) {
  const title = 'Matchday · test';
  const body = 'Les rappels fonctionnent. Tu seras prévenu le matin des jours de match et 1 h avant si tu n’as pas pronostiqué.';
  return sendPushToUser(userId, {
    title,
    body,
    url: '/?screen=matches',
    android: noticeCard({ title, body, url: '/?screen=matches' }),
    tag: `test-${Date.now()}`,
  });
}

export function buildMatchDeepLink({ group_id, match_id, competition_id, groupId, matchId, competitionId } = {}) {
  const g = groupId ?? group_id;
  const m = matchId ?? match_id;
  const c = competitionId ?? competition_id;
  const params = new URLSearchParams({ screen: 'matches', group: String(g), match: String(m) });
  if (c) params.set('comp', String(c));
  return `/?${params.toString()}`;
}

export function buildReminderPayload(target) {
  const kickoff = new Date(target.kickoff_at);
  const mins = Math.max(1, Math.round((kickoff - Date.now()) / 60000));
  const lead = mins >= 50 ? 'Dans 1 h' : `Dans ${mins} min`;
  const url = buildMatchDeepLink(target);
  const card = reminderCard(target, { lead, time: formatKickoffTime(kickoff), url });
  return {
    ...matchNotification(card, { suffix: ` · ${target.group_name}` }),
    url,
    matchId: target.match_id,
    groupId: target.group_id,
    competitionId: target.competition_id,
    tag: `prono-${target.match_id}`,
    android: card,
  };
}

async function logReminder(userId, matchId, type) {
  await run(
    `INSERT OR IGNORE INTO notification_log (user_id, match_id, type) VALUES (?, ?, ?)`,
    [userId, matchId, type]
  );
}

export async function sendPredictionReminders(options = {}) {
  const targets = await findPendingReminderTargets(options);
  const results = [];

  for (const t of targets) {
    const payload = buildReminderPayload(t);

    if (options.dryRun) {
      results.push({ ...t, payload, dryRun: true });
      continue;
    }

    try {
      const push = await sendPushToUser(t.user_id, payload);
      if (push.sent > 0) {
        await logReminder(t.user_id, t.match_id, 'prono_reminder');
      } else if (push.skipped) {
        console.warn(`Rappel 1h user=${t.user_id} match=${t.match_id}: ${push.reason}`);
      } else if (push.failed > 0) {
        console.warn(`Rappel 1h user=${t.user_id} match=${t.match_id}: ${push.failed} échec(s)`, push.errors);
      }
      results.push({ ...t, push, payload });
    } catch (err) {
      console.error(`Rappel 1h user=${t.user_id} match=${t.match_id}:`, err.message);
      results.push({ ...t, payload, push: { sent: 0, failed: 1, skipped: false, errors: [{ message: err.message }] } });
    }
  }

  return { count: targets.length, results };
}

/**
 * Matchs du jour (fuseau Paris) sans pronostic — rappel matinal groupé par ligue.
 */
export async function findMorningReminderTargets(options = {}) {
  const todayParis = options.day ?? getParisCalendarDay();

  let sql = `
    SELECT m.id AS match_id, m.competition_id, m.home_team_name, m.away_team_name, m.kickoff_at,
           m.home_bsd_team_id, m.away_bsd_team_id,
           gm.user_id, g.id AS group_id, g.name AS group_name, c.nom AS comp_nom
    FROM matches m
    JOIN competitions c ON c.id = m.competition_id
    JOIN group_competitions gc ON gc.competition_id = m.competition_id
    JOIN groups g ON g.id = gc.group_id
    JOIN group_members gm ON gm.group_id = g.id AND COALESCE(gm.notify_reminders, 1) = 1
    JOIN users u ON u.id = gm.user_id AND COALESCE(u.notify_morning, 1) = 1
    LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = gm.user_id AND p.group_id = g.id
    WHERE m.status IN ('scheduled', 'notstarted')
      AND datetime(m.kickoff_at) > datetime('now')
      AND p.id IS NULL
  `;
  const params = [];
  if (options.userId) {
    sql += ' AND gm.user_id = ?';
    params.push(options.userId);
  }
  if (options.groupId) {
    sql += ' AND g.id = ?';
    params.push(options.groupId);
  }

  const rows = await all(sql, params);
  const todayRows = rows.filter(r => getParisCalendarDay(new Date(r.kickoff_at)) === todayParis);

  const grouped = new Map();
  for (const row of todayRows) {
    const key = `${row.user_id}:${row.group_id}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }

  const targets = [];
  for (const matches of grouped.values()) {
    matches.sort((a, b) => new Date(a.kickoff_at) - new Date(b.kickoff_at));
    const first = matches[0];
    if (!options.skipDedup) {
      const alreadySent = await hasMorningReminderForMatches(first.user_id, matches, todayParis);
      if (alreadySent) continue;
    }
    targets.push({
      user_id: first.user_id,
      group_id: first.group_id,
      group_name: first.group_name,
      pendingCount: matches.length,
      match_id: first.match_id,
      competition_id: first.competition_id,
      kickoff_at: first.kickoff_at,
      home_team_name: first.home_team_name,
      away_team_name: first.away_team_name,
      match_ids: matches.map(m => m.match_id),
      matches,
    });
  }

  return targets;
}

async function hasMorningReminderForMatches(userId, matches, dayParis) {
  if (!matches.length) return false;
  const placeholders = matches.map(() => '?').join(',');
  const rows = await all(
    `SELECT sent_at FROM notification_log
     WHERE user_id = ? AND type = 'prono_morning' AND match_id IN (${placeholders})`,
    [userId, ...matches.map(m => m.match_id)]
  );
  return rows.some(r => getParisCalendarDay(parseDbDate(r.sent_at)) === dayParis);
}

export function buildMorningReminderPayload(target) {
  const count = target.pendingCount ?? 1;
  const time = formatKickoffTime(target.kickoff_at);
  const match = `${displayTeamName(target.home_team_name)} – ${displayTeamName(target.away_team_name)}`;
  // Titre court : au-delà d'une douzaine de caractères, Android le coupe une fois replié.
  const title = count === 1 ? '1 prono à faire' : `${count} pronos à faire`;
  const body = count === 1
    ? `${match} à ${time}. ${target.group_name}`
    : `Premier à ${time} : ${match}. ${target.group_name}`;

  const url = buildMatchDeepLink(target);
  const card = morningCard(target, { title, body, formatTime: formatKickoffTime, url });
  return {
    ...morningNotification(card),
    url,
    matchId: target.match_id,
    groupId: target.group_id,
    competitionId: target.competition_id,
    tag: `morning-${target.group_id}-${getParisCalendarDay()}`,
    android: card,
  };
}

export async function sendMorningReminders(options = {}) {
  const targets = await findMorningReminderTargets(options);
  const results = [];

  for (const t of targets) {
    const payload = buildMorningReminderPayload(t);

    if (options.dryRun) {
      results.push({ ...t, payload, dryRun: true });
      continue;
    }

    try {
      const push = await sendPushToUser(t.user_id, payload);
      if (push.sent > 0) {
        for (const matchId of t.match_ids) {
          await logReminder(t.user_id, matchId, 'prono_morning');
        }
      } else if (push.skipped) {
        console.warn(`Rappel matin user=${t.user_id}: ${push.reason}`);
      } else if (push.failed > 0) {
        console.warn(`Rappel matin user=${t.user_id}: ${push.failed} échec(s)`, push.errors);
      }
      results.push({ ...t, push, payload });
    } catch (err) {
      console.error(`Rappel matin user=${t.user_id}:`, err.message);
      results.push({ ...t, payload, push: { sent: 0, failed: 1, skipped: false, errors: [{ message: err.message }] } });
    }
  }

  return { count: targets.length, results };
}

/** Premier groupe de l'utilisateur, ou vérifie l'appartenance si groupId fourni. */
export async function resolveUserGroupId(userId, groupId = null) {
  if (groupId) {
    const row = await get(
      `SELECT g.id, g.name FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE g.id = ? AND gm.user_id = ?`,
      [groupId, userId]
    );
    if (!row) {
      throw new Error(`Groupe ${groupId} introuvable ou l'utilisateur n'en est pas membre`);
    }
    return row;
  }

  const groups = await all(
    `SELECT g.id, g.name FROM groups g
     JOIN group_members gm ON gm.group_id = g.id
     WHERE gm.user_id = ?
     ORDER BY g.id ASC`,
    [userId]
  );
  if (!groups.length) {
    throw new Error('Aucun groupe pour cet utilisateur');
  }
  return groups[0];
}

/** Crée un match test (coup d'envoi dans N minutes) sans pronostic. */
export async function seedTestReminderMatch(options = {}) {
  const minutes = options.minutes ?? 60;
  const userId = options.userId ?? 1;
  const kickoff = new Date(Date.now() + minutes * 60000).toISOString();
  const bsdEventId = options.bsdEventId ?? -888001;

  const group = await resolveUserGroupId(userId, options.groupId ?? null);
  const groupId = group.id;

  const comp = await get(
    `SELECT c.* FROM competitions c
     JOIN group_competitions gc ON gc.competition_id = c.id
     WHERE gc.group_id = ? LIMIT 1`,
    [groupId]
  );
  if (!comp) throw new Error('Aucun championnat dans ce groupe');

  await run('DELETE FROM notification_log WHERE match_id IN (SELECT id FROM matches WHERE bsd_event_id = ?)', [bsdEventId]);
  await run('DELETE FROM predictions WHERE match_id IN (SELECT id FROM matches WHERE bsd_event_id = ?)', [bsdEventId]);
  await run('DELETE FROM matches WHERE bsd_event_id = ?', [bsdEventId]);

  const result = await run(
    `INSERT INTO matches (bsd_event_id, competition_id, home_team_name, away_team_name,
      status, matchday, kickoff_at, season, updated_at)
     VALUES (?, ?, ?, ?, 'scheduled', 99, ?, ?, datetime('now'))`,
    [
      bsdEventId,
      comp.id,
      options.home ?? 'Paris Saint-Germain',
      options.away ?? 'Olympique de Marseille',
      kickoff,
      comp.saison_active ?? '2025-2026',
    ]
  );

  const matchId = Number(result.lastInsertRowid);
  await run(
    'DELETE FROM predictions WHERE user_id = ? AND group_id = ? AND match_id = ?',
    [userId, groupId, matchId]
  );

  return {
    matchId,
    kickoff,
    groupId,
    groupName: group.name,
    userId,
    home: options.home ?? 'Paris Saint-Germain',
    away: options.away ?? 'Olympique de Marseille',
  };
}

export async function cleanupTestReminderMatch(bsdEventId = -888001) {
  await run('DELETE FROM notification_log WHERE match_id IN (SELECT id FROM matches WHERE bsd_event_id = ?)', [bsdEventId]);
  await run('DELETE FROM predictions WHERE match_id IN (SELECT id FROM matches WHERE bsd_event_id = ?)', [bsdEventId]);
  await run('DELETE FROM matches WHERE bsd_event_id = ?', [bsdEventId]);
}

/* ---------- Préférences et prochains rappels ---------- */

export const LIVE_EVENT_TYPES = ['kickoff', 'goal', 'halftime', 'end'];
const DEFAULT_LIVE_EVENTS = 'goal,halftime,end';

export function parseLiveEventList(raw) {
  return String(raw ?? DEFAULT_LIVE_EVENTS).split(',').map(s => s.trim()).filter(s => LIVE_EVENT_TYPES.includes(s));
}

export async function getNotificationPreferences(userId) {
  const row = await get(
    'SELECT notify_morning, notify_before, notify_live_events FROM users WHERE id = ?',
    [userId]
  );
  const groups = await all(
    `SELECT g.id, g.name, gm.notify_reminders
     FROM group_members gm
     JOIN groups g ON g.id = gm.group_id
     WHERE gm.user_id = ?
     ORDER BY g.name`,
    [userId]
  );
  return {
    morning: Number(row?.notify_morning ?? 1) !== 0,
    before: Number(row?.notify_before ?? 1) !== 0,
    liveEvents: parseLiveEventList(row?.notify_live_events),
    groups: groups.map(g => ({ id: Number(g.id), name: g.name, enabled: Number(g.notify_reminders ?? 1) !== 0 })),
  };
}

/** Active ou coupe les rappels de pronos d'un groupe. Renvoie false si le joueur n'en est pas membre. */
export async function setGroupReminders(userId, groupId, enabled) {
  const res = await run(
    'UPDATE group_members SET notify_reminders = ? WHERE user_id = ? AND group_id = ?',
    [enabled ? 1 : 0, userId, groupId]
  );
  return Number(res.rowsAffected ?? res.changes ?? 0) > 0;
}

/** Liste d'événements live valide (sous-ensemble de LIVE_EVENT_TYPES), sinon null. */
export function normalizeLiveEvents(value) {
  if (!Array.isArray(value) || !value.every(v => LIVE_EVENT_TYPES.includes(v))) return null;
  return LIVE_EVENT_TYPES.filter(type => value.includes(type));
}

export async function setNotificationPreferences(userId, prefs = {}) {
  const current = await getNotificationPreferences(userId);
  const liveEvents = normalizeLiveEvents(prefs.liveEvents);
  const next = {
    morning: typeof prefs.morning === 'boolean' ? prefs.morning : current.morning,
    before: typeof prefs.before === 'boolean' ? prefs.before : current.before,
    liveEvents: liveEvents ?? current.liveEvents,
    groups: current.groups,
  };
  await run(
    `UPDATE users SET notify_morning = ?, notify_before = ?, notify_live_events = ?
     WHERE id = ?`,
    [next.morning ? 1 : 0, next.before ? 1 : 0, next.liveEvents.join(','), userId]
  );
  return next;
}

/** Instant (Date) de `hour`:00 à l'heure de Paris pour un jour calendaire « AAAA-MM-JJ ». */
function parisHourOn(day, hour) {
  const guess = new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);
  const parisHour = Number(guess.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: MORNING_TZ }));
  return new Date(guess.getTime() - (parisHour - hour) * 3600000);
}

/**
 * Prochains rappels prévus pour un joueur dans un groupe : matchs à venir sans
 * pronostic, selon ses préférences. Purement indicatif (calculé à la volée).
 */
export async function findUpcomingReminders(userId, groupId, options = {}) {
  const days = options.days ?? 7;
  const limit = options.limit ?? 3;
  const morningHour = Number(process.env.NOTIFICATION_MORNING_HOUR ?? 8);
  const morningOn = process.env.NOTIFICATION_MORNING_ENABLED !== 'false';
  const prefs = await getNotificationPreferences(userId);
  if (prefs.groups.some(g => g.id === Number(groupId) && !g.enabled)) return [];
  const now = options.now ?? new Date();

  const rows = await all(
    `SELECT m.id AS match_id, m.home_team_name, m.away_team_name, m.kickoff_at, c.nom AS comp_nom
     FROM matches m
     JOIN competitions c ON c.id = m.competition_id
     JOIN group_competitions gc ON gc.competition_id = m.competition_id AND gc.group_id = ?
     LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = ? AND p.group_id = ?
     LEFT JOIN notification_log nl ON nl.user_id = ? AND nl.match_id = m.id AND nl.type = 'prono_reminder'
     WHERE m.status IN ('scheduled', 'notstarted')
       AND datetime(m.kickoff_at) > datetime('now')
       AND datetime(m.kickoff_at) <= datetime('now', '+${Number(days)} days')
       AND p.id IS NULL
       AND nl.id IS NULL
     ORDER BY m.kickoff_at ASC`,
    [groupId, userId, groupId, userId]
  );

  const items = [];
  if (prefs.before) {
    // Un rappel par match, regroupés à l'affichage quand ils tombent à la même heure.
    const bySlot = new Map();
    for (const r of rows) {
      const at = new Date(new Date(r.kickoff_at).getTime() - REMINDER_MINUTES * 60000);
      if (at <= now) continue;
      const key = at.toISOString();
      if (!bySlot.has(key)) bySlot.set(key, []);
      bySlot.get(key).push(r);
    }
    for (const [at, list] of bySlot) {
      const first = list[0];
      const comps = [...new Set(list.map(r => r.comp_nom))].join(', ');
      items.push({
        kind: 'before',
        at,
        title: list.length === 1
          ? `${first.home_team_name} – ${first.away_team_name}`
          : `${list.length} matchs sans prono`,
        detail: `Coup d’envoi ${formatKickoffTime(first.kickoff_at)} · ${comps}`,
        matchIds: list.map(r => r.match_id),
      });
    }
  }
  if (prefs.morning && morningOn) {
    const byDay = new Map();
    for (const r of rows) {
      const day = getParisCalendarDay(new Date(r.kickoff_at));
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(r);
    }
    for (const [day, list] of byDay) {
      const at = parisHourOn(day, morningHour);
      if (at <= now) continue;
      const comps = [...new Set(list.map(r => r.comp_nom))].join(', ');
      items.push({
        kind: 'morning',
        at: at.toISOString(),
        title: list.length === 1 ? '1 match à pronostiquer' : `${list.length} matchs à pronostiquer`,
        detail: comps,
      });
    }
  }

  items.sort((a, b) => new Date(a.at) - new Date(b.at));
  return items.slice(0, limit);
}
