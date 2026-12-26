/** Matchs en cours d'un groupe, avec buteurs, penaltys, buts annulés et effet sur le prono. */
import { all, get } from '../db/connection.js';
import { dedupeMatches } from '../lib/matches.js';
import { normalizeLiveEvents } from '../lib/liveEvents.js';
import { shouldInvertPsgRennes } from '../lib/matchOverrides.js';
import { scorePrediction } from '../lib/scoring.js';
import { getLiveIncidents } from './footballInfo.js';
import { getLiveSnapshot, resolveStaleMatches, withDeadline } from './liveScores.js';

const WINDOW_MS = 4 * 3600_000;
const SNAPSHOT_WAIT_MS = 5000;
const FINISHED = new Set(['finished', 'FT', 'ended']);
const LIVE = new Set(['live', 'inprogress', 'halftime', 'extra_time', 'penalties']);

/**
 * Matchs en cours ou tout juste finis. Le score vient toujours du flux BSD : mélanger flux et
 * base ferait croire à un but annulé quand la base a une minute de retard.
 * @returns {Promise<object[] | null>} null si BSD ne répond pas
 */
export async function getCurrentMatches(compIds, { waitMs = 900 } = {}) {
  if (!compIds.length) return [];
  const now = Date.now();
  // Un jour de marge en SQL (les dates sont du texte), puis la vraie fenêtre en JS.
  const rows = (await all(
    `SELECT m.*, c.code AS comp_code FROM matches m JOIN competitions c ON c.id = m.competition_id
     WHERE m.competition_id IN (${compIds.map(() => '?').join(',')})
       AND m.season = c.saison_active AND m.bsd_event_id IS NOT NULL
       AND m.kickoff_at > ? AND m.kickoff_at < ?`,
    [...compIds, new Date(now - 86400_000).toISOString(), new Date(now + 86400_000).toISOString()]
  )).filter((m) => {
    const age = now - Date.parse(m.kickoff_at);
    return LIVE.has(m.status) || (age > -10 * 60_000 && age < WINDOW_MS);
  });
  if (!rows.length) return [];

  const snapshot = await getLiveSnapshot(waitMs);
  if (!snapshot) return null;
  const resolved = await withDeadline(resolveStaleMatches(rows, snapshot), waitMs) ?? new Map();
  return dedupeMatches(rows.map((row) => {
    const id = Number(row.bsd_event_id);
    if (FINISHED.has(row.status) && !snapshot.has(id)) return row;
    const fields = snapshot.get(id) ?? resolved.get(id);
    return fields ? { ...row, ...fields } : null;
  }).filter(m => m && m.home_score != null && m.away_score != null
    && (LIVE.has(m.status) || FINISHED.has(m.status))));
}

async function loadEvents(match) {
  const swapped = shouldInvertPsgRennes({
    ...match, home_team_name: match.away_team_name, away_team_name: match.home_team_name,
  });
  const data = await getLiveIncidents(Number(match.bsd_event_id)).catch(() => null);
  return normalizeLiveEvents(data, { swapped });
}

export async function getLiveBoard(groupId, userId) {
  const comps = await all('SELECT competition_id FROM group_competitions WHERE group_id = ?', [groupId]);
  const matches = await getCurrentMatches(comps.map(c => c.competition_id), { waitMs: SNAPSHOT_WAIT_MS });
  if (!matches) return { available: false, matches: [] };
  if (!matches.length) return { available: true, matches: [] };

  const [group, predictions, events] = await Promise.all([
    get('SELECT scoring_exact, scoring_diff, scoring_winner FROM groups WHERE id = ?', [groupId]),
    all(
      `SELECT match_id, home_score, away_score FROM predictions
       WHERE group_id = ? AND user_id = ? AND match_id IN (${matches.map(() => '?').join(',')})`,
      [groupId, userId, ...matches.map(m => m.id)]
    ),
    Promise.all(matches.map(m => (LIVE.has(m.status) ? loadEvents(m) : null))),
  ]);
  const scoring = { exact: group?.scoring_exact, diff: group?.scoring_diff, winner: group?.scoring_winner };
  const byMatch = new Map(predictions.map(p => [p.match_id, p]));

  return {
    available: true,
    matches: matches.map((m, index) => {
      const pred = byMatch.get(m.id);
      return {
        id: m.id,
        competitionId: m.competition_id,
        code: m.comp_code,
        live: LIVE.has(m.status),
        home: { name: m.home_team_name, teamId: m.home_bsd_team_id ?? null, score: Number(m.home_score) },
        away: { name: m.away_team_name, teamId: m.away_bsd_team_id ?? null, score: Number(m.away_score) },
        minute: m.live_minute ?? null,
        period: m.live_period ?? null,
        prono: pred
          ? scorePrediction(Number(pred.home_score), Number(pred.away_score), Number(m.home_score), Number(m.away_score), scoring)
          : null,
        scorers: events[index]?.scorers ?? [],
        events: events[index]?.events ?? [],
      };
    }),
  };
}
