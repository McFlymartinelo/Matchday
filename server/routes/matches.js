import { Router } from '../lib/asyncRouter.js';
import { all, get, run } from '../db/connection.js';
import { authRequired, groupMemberRequired, groupAdminRequired } from '../middleware/auth.js';
import { CHAT_REACTIONS } from './chat.js';
import { filterMatchesByGroupCompetitions } from '../lib/scoring.js';
import { dedupeMatches } from '../lib/matches.js';
import { scorePrediction } from '../lib/scoring.js';
import * as footballInfo from '../services/footballInfo.js';
import { overlayLiveMatches, overlayLiveMatch } from '../services/liveScores.js';
import { getLiveBoard } from '../services/liveBoard.js';
import { searchGroup, searchPlayers, MAX_QUERY_LENGTH } from '../services/search.js';
import { getPlayerProfile, getPlayerCareer, getPlayerRecent } from '../services/playerInfo.js';
import { getPlayerRadar } from '../services/playerRadar.js';
import { getPlayerHonours } from '../services/playerHonours.js';
import { getFollowedMatchIds } from '../services/liveAlerts.js';

const router = Router();

async function getGroupCompetitionIds(groupId) {
  const rows = await all('SELECT competition_id FROM group_competitions WHERE group_id = ?', [groupId]);
  return rows.map(r => r.competition_id);
}

const LOCKED_STATUSES = new Set(['live', 'inprogress', 'halftime', 'extra_time', 'penalties', 'finished', 'FT', 'ended']);

function isMatchLocked(match) {
  return new Date(match.kickoff_at) <= new Date() || LOCKED_STATUSES.has(match.status);
}

export const MAX_PREDICTED_GOALS = 20;

/** Entier positif (nombre ou chaîne numérique), sinon null. */
function parseId(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Score pronostiqué : entier 0–20 (nombre ou chaîne numérique), sinon null. */
export function parseScore(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d{1,2}$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MAX_PREDICTED_GOALS ? n : null;
}

const LIVE_WINDOW_STATUSES = new Set(['live', 'inprogress', 'halftime', 'extra_time', 'penalties']);
const LIVE_WINDOW_PAST_MS = 4 * 60 * 60 * 1000;
const LIVE_WINDOW_AHEAD_MS = 24 * 60 * 60 * 1000;

router.get('/:groupId/matches', authRequired, groupMemberRequired, async (req, res) => {
  const compIds = await getGroupCompetitionIds(req.groupId);
  if (compIds.length === 0) return res.json([]);

  const placeholders = compIds.map(() => '?').join(',');
  const { competitionId, matchday } = req.query;

  let sql = `SELECT m.*, c.code as comp_code, c.nom as comp_nom, c.couleur, c.couleur_bg, c.emoji, c.saison_active
             FROM matches m JOIN competitions c ON c.id = m.competition_id
             WHERE m.competition_id IN (${placeholders})
               AND m.season = c.saison_active`;
  const params = [...compIds];

  if (competitionId) { sql += ' AND m.competition_id = ?'; params.push(Number(competitionId)); }
  if (matchday) { sql += ' AND m.matchday = ?'; params.push(Number(matchday)); }

  sql += ' ORDER BY m.kickoff_at ASC';
  let matches = await all(sql, params);

  // Filtrage serveur explicite
  matches = filterMatchesByGroupCompetitions(matches, compIds);
  // Direct BSD superposé (utile si la sync live n'a pas encore tourné, ex. préprod).
  matches = await overlayLiveMatches(matches);

  const predictions = await all(
    'SELECT match_id, home_score, away_score, points, points_detail FROM predictions WHERE group_id = ? AND user_id = ?',
    [req.groupId, req.user.id]
  );
  const predMap = Object.fromEntries(predictions.map(p => [p.match_id, p]));
  const followed = await getFollowedMatchIds(req.user.id, matches.map(m => m.id));

  const openCompIds = new Set(
    matches
      .filter(m => new Date(m.kickoff_at) > new Date() && !['finished', 'FT', 'ended'].includes(m.status))
      .map(m => m.competition_id)
  );

  // Onglet « Direct » : matchs en cours + ceux qui se jouent autour de maintenant, tous championnats.
  if (req.query.window === 'live') {
    const now = Date.now();
    matches = matches.filter(m => {
      if (LIVE_WINDOW_STATUSES.has(m.status)) return true;
      const kickoff = new Date(m.kickoff_at).getTime();
      return Number.isFinite(kickoff)
        && kickoff >= now - LIVE_WINDOW_PAST_MS
        && kickoff <= now + LIVE_WINDOW_AHEAD_MS;
    });
  }

  res.json(dedupeMatches(matches.map(m => {
    return {
      ...m,
      prediction: predMap[m.id] ?? null,
      followed: followed.has(Number(m.id)),
      isLocked: isMatchLocked(m),
      calendarClosed: !openCompIds.has(m.competition_id),
    };
  })).sort((a, b) => new Date(a.kickoff_at) - new Date(b.kickoff_at)));
});

router.get('/:groupId/matches/:matchId', authRequired, groupMemberRequired, async (req, res) => {
  let match = await get(
    `SELECT m.*, c.nom as comp_nom, c.code as comp_code, c.couleur FROM matches m
     JOIN competitions c ON c.id = m.competition_id WHERE m.id = ?`,
    [req.params.matchId]
  );
  if (!match) return res.status(404).json({ error: 'Match introuvable' });

  const compIds = await getGroupCompetitionIds(req.groupId);
  if (!compIds.includes(match.competition_id)) {
    return res.status(403).json({ error: 'Championnat non suivi par ce groupe' });
  }

  // Absents et tête-à-tête : servis par /insights/h2h (l'ancien endpoint BSD /unavailable/ répond 404).
  const unavailable = [];
  const h2h = [];
  match = await overlayLiveMatch(match);
  match.isLocked = isMatchLocked(match);
  const myPrediction = await get(
    'SELECT home_score, away_score, points, points_detail FROM predictions WHERE group_id = ? AND user_id = ? AND match_id = ?',
    [req.groupId, req.user.id, match.id]
  ) ?? null;

  const groupPreds = isMatchLocked(match)
    ? await all(
      `SELECT p.*, u.display_name, u.avatar FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.group_id = ? AND p.match_id = ?`,
      [req.groupId, match.id]
    )
    : [];

  res.json({ match, unavailable, h2h, predictions: groupPreds, myPrediction });
});

router.post('/:groupId/predictions', authRequired, groupMemberRequired, async (req, res) => {
  const matchId = parseId(req.body?.matchId);
  if (!matchId) return res.status(400).json({ error: 'Match invalide' });
  const homeScore = parseScore(req.body?.homeScore);
  const awayScore = parseScore(req.body?.awayScore);
  if (homeScore === null || awayScore === null) {
    return res.status(400).json({ error: `Score invalide — un nombre entre 0 et ${MAX_PREDICTED_GOALS}` });
  }

  const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) return res.status(404).json({ error: 'Match introuvable' });

  const compIds = await getGroupCompetitionIds(req.groupId);
  if (!compIds.includes(match.competition_id)) {
    return res.status(403).json({ error: 'Championnat non suivi' });
  }

  if (isMatchLocked(match)) {
    return res.status(400).json({ error: 'Pronostic verrouillé — match déjà commencé' });
  }

  await run(
    `INSERT INTO predictions (user_id, group_id, match_id, home_score, away_score, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, group_id, match_id) DO UPDATE SET
       home_score = excluded.home_score, away_score = excluded.away_score, updated_at = datetime('now')`,
    [req.user.id, req.groupId, matchId, homeScore, awayScore]
  );
  res.json({ ok: true });
});

router.post('/:groupId/predictions/:predictionId/reactions', authRequired, groupMemberRequired, async (req, res) => {
  const { emoji } = req.body ?? {};
  if (!CHAT_REACTIONS.includes(emoji)) {
    return res.status(400).json({ error: 'Emoji non autorisé' });
  }
  const predictionId = parseId(req.params.predictionId);
  if (!predictionId) return res.status(400).json({ error: 'Pronostic invalide' });

  // Le pronostic doit appartenir à ce groupe et être déjà révélé.
  const prediction = await get(
    `SELECT p.id, m.status, m.kickoff_at FROM predictions p
     JOIN matches m ON m.id = p.match_id
     WHERE p.id = ? AND p.group_id = ?`,
    [predictionId, req.groupId]
  );
  if (!prediction) return res.status(404).json({ error: 'Pronostic introuvable' });
  if (!isMatchLocked(prediction)) {
    return res.status(403).json({ error: 'Pronostics non encore révélés' });
  }

  await run(
    `INSERT INTO prediction_reactions (prediction_id, user_id, emoji) VALUES (?, ?, ?)
     ON CONFLICT(prediction_id, user_id, emoji) DO NOTHING`,
    [predictionId, req.user.id, emoji]
  );
  res.json({ ok: true });
});

router.get('/:groupId/matches/:matchId/predictions', authRequired, groupMemberRequired, async (req, res) => {
  const matchId = Number(req.params.matchId);
  const match = await get('SELECT status, competition_id, kickoff_at FROM matches WHERE id = ?', [matchId]);
  if (!match) return res.status(404).json({ error: 'Match introuvable' });

  if (!isMatchLocked(match)) {
    return res.status(403).json({ error: 'Pronostics non encore révélés' });
  }

  const compIds = await getGroupCompetitionIds(req.groupId);
  if (!compIds.includes(match.competition_id)) {
    return res.status(403).json({ error: 'Championnat non suivi par ce groupe' });
  }

  const predictions = await all(
    `SELECT p.user_id, p.home_score, p.away_score, p.points, p.points_detail, u.display_name, u.avatar
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.group_id = ? AND p.match_id = ?
     ORDER BY CASE WHEN p.points IS NULL THEN 1 ELSE 0 END, p.points DESC, u.display_name ASC`,
    [req.groupId, matchId]
  );

  // Barème du groupe : l'onglet Direct calcule les points provisoires à chaque but.
  const group = await get('SELECT scoring_exact, scoring_diff, scoring_winner FROM groups WHERE id = ?', [req.groupId]);
  res.json({
    predictions,
    scoring: { exact: group.scoring_exact, diff: group.scoring_diff, winner: group.scoring_winner },
  });
});

router.post('/:groupId/recalculate', authRequired, groupAdminRequired, async (req, res) => {
  const group = await get('SELECT * FROM groups WHERE id = ?', [req.groupId]);
  const compIds = await getGroupCompetitionIds(req.groupId);
  if (compIds.length === 0) return res.json({ ok: true, recalculated: 0 });
  const scoring = { exact: group.scoring_exact, diff: group.scoring_diff, winner: group.scoring_winner };

  const preds = await all(
    `SELECT p.*, m.home_score as actual_home, m.away_score as actual_away FROM predictions p
     JOIN matches m ON m.id = p.match_id
     WHERE p.group_id = ? AND m.competition_id IN (${compIds.map(() => '?').join(',')})
       AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL`,
    [req.groupId, ...compIds]
  );

  for (const p of preds) {
    const points = scorePrediction(
      Number(p.home_score), Number(p.away_score),
      Number(p.actual_home), Number(p.actual_away), scoring
    );
    await run(
      'UPDATE predictions SET points = ?, points_detail = ? WHERE id = ?',
      [points.points, points.detail, p.id]
    );
  }

  res.json({ ok: true, recalculated: preds.length });
});

/** Phase d'un match en base (scheduled / live / finished…). */
function matchPhase(match) {
  if (['finished', 'FT', 'ended'].includes(match.status)) return 'finished';
  if (['live', 'inprogress'].includes(match.status)) return 'live';
  if (new Date(match.kickoff_at) <= new Date()) return 'live';
  return 'upcoming';
}

function bsdUnavailable(res, err) {
  if (err?.code === footballInfo.FOOTBALL_INFO_DISABLED) {
    return res.status(503).json({ error: 'Infos football non activées sur ce serveur.' });
  }
  console.warn('[football] BSD indisponible :', err?.message);
  return res.status(502).json({ error: 'Données football indisponibles pour le moment' });
}

// Veille du direct : scores, buteurs, penaltys et buts annulés des matchs du moment.
router.get('/:groupId/live', authRequired, groupMemberRequired, async (req, res) => {
  res.json(await getLiveBoard(req.groupId, req.user.id));
});

// Recherche globale. ?part=players ne lit que les joueurs, chez BSD ; sinon tout le reste.
router.get('/:groupId/search', authRequired, groupMemberRequired, async (req, res) => {
  const { q } = req.query;
  if (typeof q !== 'string' || q.length > MAX_QUERY_LENGTH) {
    return res.status(400).json({ error: 'Recherche invalide' });
  }
  if (req.query.part !== 'players') return res.json(await searchGroup(req.groupId, q));
  try {
    res.json({ players: await searchPlayers(req.groupId, q) });
  } catch (err) {
    bsdUnavailable(res, err);
  }
});

// Fiche club : effectif, calendrier, résultats, reliés aux matchs du groupe.
router.get('/:groupId/teams/:teamId', authRequired, groupMemberRequired, async (req, res) => {
  const teamId = parseId(req.params.teamId);
  if (!teamId) return res.status(400).json({ error: 'Club invalide' });

  // Lues pendant l'appel BSD : la base distante coûte un aller-retour par requête.
  const groupData = Promise.all([
    getGroupCompetitionIds(req.groupId),
    all('SELECT id, code, bsd_league_id FROM competitions'),
  ]);
  groupData.catch(() => {}); // l'erreur éventuelle est relevée au `await` plus bas

  let club;
  try {
    club = await footballInfo.getClub(teamId);
  } catch (err) {
    return bsdUnavailable(res, err);
  }
  if (!club) return res.status(404).json({ error: 'Club introuvable' });

  const eventIds = [...club.upcoming, ...club.results].map(e => e.id).filter(Boolean);
  const [compIds, competitions] = await groupData;
  const leagueCodes = Object.fromEntries(
    competitions.filter(c => c.bsd_league_id != null).map(c => [c.bsd_league_id, c.code])
  );

  const linked = {};
  if (eventIds.length && compIds.length) {
    const rows = await all(
      `SELECT m.id, m.bsd_event_id, m.competition_id, m.kickoff_at, m.status,
              p.home_score AS pred_home, p.away_score AS pred_away, p.points AS pred_points
       FROM matches m
       LEFT JOIN predictions p ON p.match_id = m.id AND p.group_id = ? AND p.user_id = ?
       WHERE m.bsd_event_id IN (${eventIds.map(() => '?').join(',')})
         AND m.competition_id IN (${compIds.map(() => '?').join(',')})`,
      [req.groupId, req.user.id, ...eventIds, ...compIds]
    );
    for (const r of rows) {
      linked[r.bsd_event_id] = {
        matchId: r.id,
        locked: isMatchLocked(r),
        prediction: r.pred_home != null ? { home: r.pred_home, away: r.pred_away, points: r.pred_points } : null,
      };
    }
  }

  const decorate = e => ({ ...e, compCode: leagueCodes[e.leagueId] ?? null, group: linked[e.id] ?? null });
  res.json({
    ...club,
    upcoming: club.upcoming.map(decorate),
    results: club.results.map(decorate),
  });
});

const PLAYER_PARTS = {
  profile: getPlayerProfile,
  career: getPlayerCareer,
  recent: getPlayerRecent,
  radar: getPlayerRadar,
  honours: getPlayerHonours,
};

// Fiche joueur en plusieurs parties, pour afficher chacune dès qu'elle est prête :
// profile (identité, transferts), career (saisons), recent (derniers matchs),
// radar (notes par rapport aux joueurs de son poste), honours (palmarès).
router.get('/:groupId/players/:playerId/:part', authRequired, groupMemberRequired, async (req, res) => {
  const playerId = parseId(req.params.playerId);
  const { part } = req.params;
  if (!playerId) return res.status(400).json({ error: 'Joueur invalide' });
  if (!Object.hasOwn(PLAYER_PARTS, part)) return res.status(400).json({ error: 'Requête invalide' });

  let data;
  try {
    data = await PLAYER_PARTS[part](playerId);
  } catch (err) {
    return bsdUnavailable(res, err);
  }
  // Un joueur sans palmarès connu n'est pas une erreur.
  if (part === 'honours') return res.json({ honours: data });
  if (!data) return res.status(404).json({ error: 'Joueur introuvable' });
  if (part === 'profile') return res.json(data);
  if (part === 'radar') return res.json({ radar: data });

  const competitions = await all('SELECT code, bsd_league_id FROM competitions WHERE bsd_league_id IS NOT NULL');
  const codes = Object.fromEntries(competitions.map(c => [c.bsd_league_id, c.code]));
  const withCode = item => ({ ...item, compCode: codes[item.leagueId] ?? null });
  if (part === 'recent') return res.json({ recent: data.map(withCode) });
  return res.json({
    career: { ...data, seasons: data.seasons.map(s => ({ ...s, rows: s.rows.map(withCode) })) },
  });
});

const INSIGHT_KINDS = new Set(['lineups', 'stats', 'h2h']);

// Onglets du match : compositions, statistiques, tête-à-tête.
router.get('/:groupId/matches/:matchId/insights/:kind', authRequired, groupMemberRequired, async (req, res) => {
  const matchId = parseId(req.params.matchId);
  const { kind } = req.params;
  if (!matchId || !INSIGHT_KINDS.has(kind)) return res.status(400).json({ error: 'Requête invalide' });

  const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) return res.status(404).json({ error: 'Match introuvable' });
  const compIds = await getGroupCompetitionIds(req.groupId);
  if (!compIds.includes(match.competition_id)) {
    return res.status(403).json({ error: 'Championnat non suivi par ce groupe' });
  }
  if (!match.bsd_event_id) return res.json({ available: false });

  const phase = matchPhase(match);
  const teams = { homeTeamId: match.home_bsd_team_id, awayTeamId: match.away_bsd_team_id };
  try {
    if (kind === 'lineups') {
      const lineups = await footballInfo.getLineupsWithStats(match.bsd_event_id, phase);
      return res.json({ available: lineups.status !== 'unavailable', phase, ...lineups });
    }
    if (kind === 'stats') {
      if (phase === 'upcoming') return res.json({ available: false, phase });
      const stats = await footballInfo.getMatchStats(match.bsd_event_id, { phase, ...teams });
      return res.json({ available: stats.rows.length > 0, phase, ...stats });
    }
    const h2h = await footballInfo.getH2h(match.bsd_event_id, teams);
    return res.json({ available: true, phase, ...h2h });
  } catch (err) {
    return bsdUnavailable(res, err);
  }
});

export default router;
