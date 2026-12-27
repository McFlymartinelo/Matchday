/**
 * Alertes en direct pour les matchs suivis : coup d'envoi, buts, mi-temps, fin.
 * Un joueur suit un match s'il suit l'une des deux équipes (team_follows) ou s'il
 * a touché la cloche du match. Le choix fait sur un match (match_follows.followed
 * = 1 ou 0) l'emporte toujours : il permet de décocher un match d'une équipe suivie.
 */
import { all, get, run } from '../db/connection.js';
import { sendPushToUser, buildMatchDeepLink, parseLiveEventList } from './notifications.js';
import { getLiveIncidents } from './footballInfo.js';
import { normalizeLiveEvents } from '../lib/liveEvents.js';
import { shouldInvertPsgRennes } from '../lib/matchOverrides.js';
import { liveCard } from '../lib/androidCards.js';
import { matchNotification } from '../lib/webCards.js';

const PRE_MATCH_STATUSES = new Set(['scheduled', 'notstarted', 'not_started', 'postponed', null, undefined, '']);
const FINISHED_STATUSES = new Set(['finished', 'FT', 'ended']);
const BREAK_PERIODS = new Set(['halftime', 'half_time', 'ht', 'pause']);
/** Au-delà, l'alerte part sans le nom du buteur plutôt que d'attendre BSD. */
const SCORER_WAIT_MS = 4000;
const CLOSED_STATUSES = new Set([...FINISHED_STATUSES, 'postponed', 'cancelled', 'canceled']);

/** Condition SQL « le joueur `userCol` suit le match `m` » (alias f = match_follows). */
function followedSql(userCol) {
  return `(f.followed = 1 OR (f.followed IS NULL AND EXISTS (
    SELECT 1 FROM team_follows tf
    WHERE tf.user_id = ${userCol} AND tf.bsd_team_id IN (m.home_bsd_team_id, m.away_bsd_team_id)
  )))`;
}

/* ---------- Équipes suivies ---------- */

export async function listFollowedTeams(userId) {
  const rows = await all(
    'SELECT bsd_team_id, team_name FROM team_follows WHERE user_id = ? ORDER BY team_name COLLATE NOCASE',
    [userId]
  );
  return rows.map(r => ({ teamId: Number(r.bsd_team_id), name: r.team_name }));
}

export async function setTeamFollow(userId, teamId, name, followed) {
  if (followed) {
    await run(
      `INSERT INTO team_follows (user_id, bsd_team_id, team_name) VALUES (?, ?, ?)
       ON CONFLICT(user_id, bsd_team_id) DO UPDATE SET team_name = excluded.team_name`,
      [userId, teamId, name]
    );
  } else {
    await run('DELETE FROM team_follows WHERE user_id = ? AND bsd_team_id = ?', [userId, teamId]);
  }
}

/* ---------- Matchs suivis ---------- */

/** Pose le choix explicite du joueur pour un match (true = suivi, false = décoché). */
export async function setMatchFollow(userId, matchId, followed) {
  await run(
    `INSERT INTO match_follows (user_id, match_id, followed) VALUES (?, ?, ?)
     ON CONFLICT(user_id, match_id) DO UPDATE SET followed = excluded.followed`,
    [userId, matchId, followed ? 1 : 0]
  );
}

/** Ids des matchs suivis par le joueur parmi `matchIds`. */
export async function getFollowedMatchIds(userId, matchIds) {
  if (!matchIds.length) return new Set();
  const placeholders = matchIds.map(() => '?').join(',');
  const rows = await all(
    `SELECT m.id FROM matches m
     LEFT JOIN match_follows f ON f.match_id = m.id AND f.user_id = ?
     WHERE m.id IN (${placeholders}) AND ${followedSql('?')}`,
    [userId, ...matchIds, userId]
  );
  return new Set(rows.map(r => Number(r.id)));
}

/** Matchs suivis à venir (7 jours) ou en cours, pour la feuille de réglages. */
export async function listFollowedMatches(userId, { days = 7 } = {}) {
  const rows = await all(
    `SELECT m.id AS match_id, m.home_team_name, m.away_team_name, m.kickoff_at, m.status,
            m.home_score, m.away_score, m.live_minute, m.live_period, c.nom AS comp_nom,
            (f.followed IS NULL) AS via_team,
            (SELECT p.home_score || '-' || p.away_score FROM predictions p
              WHERE p.match_id = m.id AND p.user_id = ? ORDER BY p.group_id LIMIT 1) AS prono
     FROM matches m
     JOIN competitions c ON c.id = m.competition_id
     LEFT JOIN match_follows f ON f.match_id = m.id AND f.user_id = ?
     WHERE datetime(m.kickoff_at) >= datetime('now', '-4 hours')
       AND datetime(m.kickoff_at) <= datetime('now', '+${Number(days)} days')
       AND m.status NOT IN (${[...CLOSED_STATUSES].map(() => '?').join(',')})
       AND ${followedSql('?')}
     ORDER BY m.kickoff_at ASC
     LIMIT 20`,
    [userId, userId, ...CLOSED_STATUSES, userId]
  );
  return rows.map(r => ({
    matchId: r.match_id,
    home: r.home_team_name,
    away: r.away_team_name,
    kickoffAt: r.kickoff_at,
    status: r.status,
    homeScore: r.home_score,
    awayScore: r.away_score,
    liveMinute: r.live_minute,
    livePeriod: r.live_period,
    competition: r.comp_nom,
    viaTeam: Number(r.via_team) === 1,
    prono: r.prono ? r.prono.replace('-', '–') : null,
  }));
}

/* ---------- Détection des événements ---------- */

function toInt(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function isBreak(fields) {
  return BREAK_PERIODS.has(String(fields?.live_period ?? '').trim().toLowerCase());
}

/**
 * Événements à signaler entre deux états d'un match (ligne en base → nouvel état
 * du flux live). Chaque événement porte une clé stable pour la déduplication.
 */
export function detectLiveEvents(prev, next) {
  if (!prev || !next) return [];
  const events = [];
  const wasPre = PRE_MATCH_STATUSES.has(prev.status);
  const wasFinished = FINISHED_STATUSES.has(prev.status);
  const isFinished = FINISHED_STATUSES.has(next.status);
  const isPre = PRE_MATCH_STATUSES.has(next.status) || (CLOSED_STATUSES.has(next.status) && !isFinished);
  const h = toInt(next.home_score);
  const a = toInt(next.away_score);

  if (wasFinished || isPre) return events;

  if (wasPre) events.push({ type: 'kickoff', key: 'kickoff' });

  if (isFinished) {
    if (h != null && a != null) events.push({ type: 'end', key: 'end' });
    return events;
  }

  const prevHome = toInt(prev.home_score) ?? 0;
  const prevAway = toInt(prev.away_score) ?? 0;
  if (h != null && a != null && h + a > prevHome + prevAway) {
    // Les deux scores ont monté entre deux passages : pas de camp à désigner.
    const side = h > prevHome && a > prevAway ? null : h > prevHome ? 'home' : 'away';
    events.push({ type: 'goal', key: `goal_${h}_${a}`, side });
  }
  if (isBreak(next) && !isBreak(prev)) events.push({ type: 'halftime', key: 'halftime' });
  return events;
}

/* ---------- Messages ---------- */

export function buildLiveAlertPayload(match, event, target = {}) {
  const groupId = target.group_id ?? null;
  const competitionId = match.competition_id ?? null;
  const url = groupId
    ? buildMatchDeepLink({ group_id: groupId, match_id: match.id, competition_id: competitionId })
    : '/?screen=matches';
  const card = liveCard(match, event, { prono: target.prono ?? null, url });

  return {
    ...matchNotification(card, { type: event.type, groupId, competitionId }),
    url,
    matchId: match.id,
    groupId,
    competitionId,
    // Un seul tag par match : chaque alerte remplace la précédente.
    tag: `live-${match.id}`,
    renotify: true,
    android: card,
  };
}

/* ---------- Envoi ---------- */

/** Joueurs qui suivent le match, avec leurs préférences et leur prono. */
export async function findLiveAlertTargets(matchId) {
  const rows = await all(
    `SELECT u.id AS user_id, u.notify_live_events,
            (SELECT MIN(gm.group_id) FROM group_members gm
               JOIN group_competitions gc ON gc.group_id = gm.group_id
              WHERE gm.user_id = u.id AND gc.competition_id = m.competition_id) AS any_group_id,
            p.group_id, p.home_score, p.away_score, p.points
     FROM matches m
     JOIN users u
     LEFT JOIN match_follows f ON f.user_id = u.id AND f.match_id = m.id
     LEFT JOIN predictions p ON p.id = (
       SELECT p2.id FROM predictions p2 WHERE p2.user_id = u.id AND p2.match_id = m.id ORDER BY p2.group_id LIMIT 1
     )
     WHERE m.id = ?
       AND ${followedSql('u.id')}`,
    [matchId]
  );
  return rows.map(r => ({
    user_id: r.user_id,
    group_id: r.group_id ?? r.any_group_id ?? null,
    events: parseLiveEventList(r.notify_live_events),
    prono: r.home_score != null ? { home_score: r.home_score, away_score: r.away_score, points: r.points } : null,
  }));
}

/** Dernier buteur, s'il est bien du camp qui vient de marquer. */
export function scorerForGoal(scorers, side) {
  const last = scorers?.at(-1);
  return last && last.side === side ? last : null;
}

/** Buteurs du match, seulement si les incidents BSD sont à jour du score annoncé. */
export function scorersIfComplete(scorers, match) {
  const count = side => scorers.filter(s => s.side === side).length;
  const upToDate = count('home') === (toInt(match.home_score) ?? 0) && count('away') === (toInt(match.away_score) ?? 0);
  return upToDate ? scorers : null;
}

async function loadScorers(match) {
  const eventId = Number(match.bsd_event_id);
  if (!(eventId > 0)) return null;
  const swapped = shouldInvertPsgRennes({
    ...match, home_team_name: match.away_team_name, away_team_name: match.home_team_name,
  });
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, SCORER_WAIT_MS, null); });
  const data = await Promise.race([getLiveIncidents(eventId).catch(() => null), timeout]);
  clearTimeout(timer);
  return data ? scorersIfComplete(normalizeLiveEvents(data, { swapped }).scorers, match) : null;
}

async function claimAlert(userId, matchId, key) {
  const res = await run(
    'INSERT OR IGNORE INTO notification_log (user_id, match_id, type) VALUES (?, ?, ?)',
    [userId, matchId, `live_${key}`]
  );
  return Number(res.rowsAffected ?? res.changes ?? 0) > 0;
}

/**
 * Envoie les alertes d'un match aux joueurs qui le suivent. Chaque (joueur, événement)
 * n'est envoyé qu'une fois. Seul le dernier événement est poussé si plusieurs
 * arrivent dans le même passage (ex. but + fin) : la notif suivante remplacerait l'autre.
 */
export async function sendLiveAlerts(matchId, events, { dryRun = false } = {}) {
  if (!events.length) return { sent: 0, targets: 0 };
  const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) return { sent: 0, targets: 0 };
  const targets = await findLiveAlertTargets(matchId);
  let sent = 0;
  const results = [];

  const hasGoals = (toInt(match.home_score) ?? 0) + (toInt(match.away_score) ?? 0) > 0;
  if (hasGoals && events.some(e => targets.some(t => t.events.includes(e.type)))) {
    const scorers = await loadScorers(match);
    events = events.map(e => ({
      ...e, scorers, ...(e.type === 'goal' ? { scorer: scorerForGoal(scorers, e.side) } : {}),
    }));
  }

  for (const target of targets) {
    const wanted = events.filter(e => target.events.includes(e.type));
    if (!wanted.length) continue;
    const claimed = [];
    for (const event of wanted) {
      if (dryRun || await claimAlert(target.user_id, matchId, event.key)) claimed.push(event);
    }
    const last = claimed.at(-1);
    if (!last) continue;
    const payload = buildLiveAlertPayload(match, last, target);
    if (dryRun) {
      results.push({ userId: target.user_id, payload });
      continue;
    }
    try {
      const push = await sendPushToUser(target.user_id, payload);
      sent += push.sent;
      results.push({ userId: target.user_id, push: { sent: push.sent, failed: push.failed } });
    } catch (err) {
      console.error(`Alerte live user=${target.user_id} match=${matchId}:`, err.message);
    }
  }
  return { sent, targets: targets.length, results };
}
