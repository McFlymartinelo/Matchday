import { Router } from '../lib/asyncRouter.js';
import { all, get, run } from '../db/connection.js';
import { authRequired, groupMemberRequired, groupAdminRequired } from '../middleware/auth.js';
import { CHAT_REACTIONS } from './chat.js';
import { filterMatchesByGroupCompetitions } from '../lib/scoring.js';
import { dedupeMatches } from '../lib/matches.js';
import { scorePrediction } from '../lib/scoring.js';
import * as bsd from '../services/bsd.js';

const router = Router();

async function getGroupCompetitionIds(groupId) {
  const rows = await all('SELECT competition_id FROM group_competitions WHERE group_id = ?', [groupId]);
  return rows.map(r => r.competition_id);
}

const LOCKED_STATUSES = new Set(['live', 'inprogress', 'finished', 'FT', 'ended']);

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

  const predictions = await all(
    'SELECT match_id, home_score, away_score, points, points_detail FROM predictions WHERE group_id = ? AND user_id = ?',
    [req.groupId, req.user.id]
  );
  const predMap = Object.fromEntries(predictions.map(p => [p.match_id, p]));

  const openCompIds = new Set(
    matches
      .filter(m => new Date(m.kickoff_at) > new Date() && !['finished', 'FT', 'ended'].includes(m.status))
      .map(m => m.competition_id)
  );

  res.json(dedupeMatches(matches.map(m => {
    return {
      ...m,
      prediction: predMap[m.id] ?? null,
      isLocked: isMatchLocked(m),
      calendarClosed: !openCompIds.has(m.competition_id),
    };
  })).sort((a, b) => new Date(a.kickoff_at) - new Date(b.kickoff_at)));
});

router.get('/:groupId/matches/:matchId', authRequired, groupMemberRequired, async (req, res) => {
  const match = await get(
    `SELECT m.*, c.nom as comp_nom, c.couleur FROM matches m
     JOIN competitions c ON c.id = m.competition_id WHERE m.id = ?`,
    [req.params.matchId]
  );
  if (!match) return res.status(404).json({ error: 'Match introuvable' });

  const compIds = await getGroupCompetitionIds(req.groupId);
  if (!compIds.includes(match.competition_id)) {
    return res.status(403).json({ error: 'Championnat non suivi par ce groupe' });
  }

  let unavailable = [];
  let h2h = [];
  if (match.bsd_event_id) {
    try {
      const unavail = await bsd.getUnavailable(match.bsd_event_id);
      unavailable = unavail.results ?? unavail.unavailable ?? [];
    } catch { /* BSD indisponible */ }
  }

  const groupPreds = isMatchLocked(match)
    ? await all(
      `SELECT p.*, u.display_name, u.avatar FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.group_id = ? AND p.match_id = ?`,
      [req.groupId, match.id]
    )
    : [];

  res.json({ match, unavailable, h2h, predictions: groupPreds });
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
    `SELECT p.home_score, p.away_score, p.points, p.points_detail, u.display_name, u.avatar
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.group_id = ? AND p.match_id = ?
     ORDER BY CASE WHEN p.points IS NULL THEN 1 ELSE 0 END, p.points DESC, u.display_name ASC`,
    [req.groupId, matchId]
  );

  res.json({ predictions });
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

export default router;
