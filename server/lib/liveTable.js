import { matchSide, teamMatchKey } from './teamForm.js';

const FINISHED = new Set(['finished', 'FT', 'ended']);
/** Phase de ligue de la LDC : au-delà, les matchs ne comptent plus au classement. */
const LDC_LEAGUE_ROUNDS = 8;

const goalDiff = row => (row.goals_for ?? 0) - (row.goals_against ?? 0);

/** Matchs d'un club que le classement officiel ne compte pas encore (les plus récents). */
function uncountedMatches(row, matches, maxRounds) {
  const team = teamMatchKey(row.team_id, row.team_name);
  const own = matches
    .map(match => ({ match, side: matchSide(match, team) }))
    .filter(entry => entry.side)
    .sort((a, b) => Date.parse(a.match.kickoff_at) - Date.parse(b.match.kickoff_at));
  const missing = Math.min(own.length, maxRounds) - (row.played ?? 0);
  return missing > 0 ? own.slice(-missing) : [];
}

/**
 * Classement provisoire : l'officiel, plus les matchs en cours et ceux qui viennent de finir.
 * Le nombre de matchs joués évite de compter deux fois un match déjà intégré à l'officiel.
 * @param rows classement officiel, trié
 * @param matches matchs terminés et en cours de la saison (id, équipes, score, statut)
 * @returns {{ matches: number, rows: object[] } | null} null si aucun match du tableau n'est en cours
 */
export function buildLiveTable(rows, matches, { code } = {}) {
  const teams = rows.map(row => teamMatchKey(row.team_id, row.team_name));
  const inTable = (match) => ['home', 'away'].every(side => teams.some(team => matchSide(match, team) === side));
  const playable = matches.filter(m => m.home_score != null && m.away_score != null);
  const live = playable.filter(m => !FINISHED.has(m.status) && inTable(m));
  if (!live.length) return null;

  const counted = [...playable.filter(m => FINISHED.has(m.status) && inTable(m)), ...live];
  const maxRounds = String(code ?? '').toUpperCase() === 'LDC' ? LDC_LEAGUE_ROUNDS : Infinity;
  const liveIds = new Set();

  const updated = rows.map((row) => {
    const next = { ...row, official_position: row.position, live: null, moved: false };
    for (const { match, side } of uncountedMatches(row, counted, maxRounds)) {
      const gf = Number(side === 'home' ? match.home_score : match.away_score);
      const ga = Number(side === 'home' ? match.away_score : match.home_score);
      const result = gf > ga ? 'win' : gf < ga ? 'loss' : 'draw';
      next.moved = true;
      next.played = (next.played ?? 0) + 1;
      next.goals_for = (next.goals_for ?? 0) + gf;
      next.goals_against = (next.goals_against ?? 0) + ga;
      next.points = (next.points ?? 0) + (result === 'win' ? 3 : result === 'draw' ? 1 : 0);
      if (!FINISHED.has(match.status)) {
        liveIds.add(match.id);
        next.live = { matchId: match.id, home: Number(match.home_score), away: Number(match.away_score), result };
      }
    }
    return next;
  });
  if (!liveIds.size) return null;

  // Entre clubs à égalité qui ne jouent pas, l'ordre officiel (confrontations directes…) reste.
  const playingAt = new Set(updated.filter(r => r.moved).map(r => r.points));
  updated.sort((a, b) => b.points - a.points
    || (playingAt.has(a.points) ? goalDiff(b) - goalDiff(a) || b.goals_for - a.goals_for : 0)
    || a.official_position - b.official_position);

  return {
    matches: liveIds.size,
    // Les zones (Europe, relégation) appartiennent à la place, pas au club.
    rows: updated.map(({ moved, ...row }, index) => ({
      ...row,
      position: rows[index].position,
      zone_key: rows[index].zone_key,
      zone_label: rows[index].zone_label,
      zone_type: rows[index].zone_type,
    })),
  };
}
