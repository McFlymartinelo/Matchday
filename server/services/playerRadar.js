/**
 * Radar des joueurs : les stats de chaque match terminé sont lues une seule fois
 * chez BSD (un appel par match) puis gardées en base, car noter un joueur demande
 * celles de tout son championnat.
 */
import { all, run } from '../db/connection.js';
import { createTtlCache } from '../lib/ttlCache.js';
import { compactMatchStats, sumPlayers, requiredMinutes, buildRadar } from '../lib/playerRadar.js';
import { bsdGet, getSquad } from './footballInfo.js';
import { getPlayerProfile, createLimiter } from './playerInfo.js';
import { withDeadline } from './liveScores.js';

const MIN = 60_000;
/** Une feuille de match a au moins 22 joueurs : en dessous, BSD n'a pas fini de la remplir. */
const FULL_SHEET = 22;
/** Au-delà, la fiche affiche « calcul en cours » et redemande un peu plus tard. */
const WAIT_MS = 8000;
const LEAGUES = "bsd_league_id IS NOT NULL AND code <> 'LDC'";

const cache = createTtlCache({ maxEntries: 50 });
const limit = createLimiter(4);

/** Lit chez BSD les matchs terminés dont les stats manquent ; renvoie le nombre de matchs ajoutés. */
async function importMissingMatches(competition) {
  const missing = await all(
    `SELECT DISTINCT m.bsd_event_id AS id FROM matches m
     LEFT JOIN match_player_stats s ON s.bsd_event_id = m.bsd_event_id
     WHERE m.competition_id = ? AND m.season = ? AND m.status IN ('finished', 'FT', 'ended')
       AND m.bsd_event_id IS NOT NULL AND s.bsd_event_id IS NULL`,
    [competition.id, competition.saison_active]
  );
  let added = 0;
  let failure = null;
  await Promise.all(missing.map(({ id }) => limit(async () => {
    try {
      const data = await bsdGet(`/api/v2/events/${id}/player-stats/`);
      const rows = compactMatchStats(data?.player_stats);
      if (rows.length < FULL_SHEET) return;
      await run('INSERT OR REPLACE INTO match_player_stats (bsd_event_id, stats) VALUES (?, ?)', [id, JSON.stringify(rows)]);
      added += 1;
    } catch (err) {
      failure = err;
    }
  })));
  if (failure) console.warn(`[radar] ${competition.code} : des matchs n'ont pas pu être lus (${failure.message})`);
  return { added, failure };
}

/** Joueurs du championnat : totaux de la saison, nom, poste et club. */
async function loadLeague(competition) {
  const { failure } = await importMissingMatches(competition);
  const params = [competition.id, competition.saison_active];
  const [rows, teamRows] = await Promise.all([
    all(
      `SELECT s.stats FROM match_player_stats s
       JOIN (SELECT bsd_event_id, MIN(kickoff_at) AS kickoff_at FROM matches
             WHERE competition_id = ? AND season = ? GROUP BY bsd_event_id) m ON m.bsd_event_id = s.bsd_event_id
       ORDER BY m.kickoff_at`,
      params
    ),
    all(
      `SELECT DISTINCT home_bsd_team_id AS id, home_team_name AS name FROM matches
       WHERE competition_id = ? AND season = ? AND home_bsd_team_id IS NOT NULL`,
      params
    ),
  ]);
  if (!rows.length && failure) throw failure;

  const totals = sumPlayers(rows.map(r => JSON.parse(r.stats)));
  const teams = new Map(teamRows.map(t => [Number(t.id), t.name]));
  const squads = await Promise.all([...teams.keys()].map(id => limit(() => getSquad(id)).catch(() => [])));
  const people = new Map(squads.flat().map(p => [p.id, p]));
  return { totals, teams, people, minutes: requiredMinutes(totals.values()), incomplete: Boolean(failure) };
}

function getLeague(competition) {
  const ttl = league => (league.incomplete ? 2 * MIN : 30 * MIN);
  return cache.get(`${competition.id}:${competition.saison_active}`, ttl, () => loadLeague(competition));
}

/** Championnat où joue ce club cette saison (la Ligue des champions ne compte pas). */
async function findCompetition(teamId) {
  const rows = await all(
    `SELECT c.id, c.code, c.nom, c.saison_active FROM competitions c
     WHERE ${LEAGUES} AND EXISTS (
       SELECT 1 FROM matches m WHERE m.competition_id = c.id AND m.season = c.saison_active AND m.home_bsd_team_id = ?
     )`,
    [teamId]
  );
  return rows[0] ?? null;
}

/**
 * Radar d'un joueur et de tous ceux à qui le comparer.
 * status : 'ready', 'pending' (première lecture du championnat en cours), 'short'
 * (pas assez joué) ou 'none' (championnat non suivi) ; null si le joueur est inconnu.
 */
export async function getPlayerRadar(playerId, waitMs = WAIT_MS) {
  const profile = await getPlayerProfile(playerId);
  if (!profile) return null;
  const { player } = profile;
  const competition = player.club ? await findCompetition(player.club.id) : null;
  if (!competition) return { status: 'none' };

  const loading = getLeague(competition);
  let failure = null;
  loading.catch((err) => { failure = err; });
  const league = await withDeadline(loading, waitMs);
  if (!league) {
    if (failure) throw failure;
    return { status: 'pending' };
  }

  const { position } = player;
  const played = league.totals.get(player.id)?.minutes_played ?? 0;
  const base = { position, league: competition.nom, compCode: competition.code, minMinutes: league.minutes };
  if (!played || played < league.minutes) return { ...base, status: 'short', minutes: played };

  // Le poste du joueur affiché vient de sa fiche : il peut manquer dans l'effectif de son club.
  const peers = [...league.totals.values()].filter(p => p.minutes_played >= league.minutes
    && (p.id === player.id || league.people.get(p.id)?.position === position));
  const radar = buildRadar(peers, position);
  if (!radar) return { ...base, status: 'none' };
  return {
    ...base,
    status: 'ready',
    axes: radar.axes,
    players: radar.players.map(({ team, ...p }) => ({
      ...p,
      name: p.id === player.id ? player.name : league.people.get(p.id).name,
      club: league.teams.get(team) ?? '',
    })),
  };
}

/** Tâche de fond : garde les stats des matchs à jour pour que les fiches s'ouvrent sans attendre. */
export async function syncPlayerStats() {
  const competitions = await all(`SELECT id, code, saison_active FROM competitions WHERE ${LEAGUES}`);
  let total = 0;
  for (const competition of competitions) total += (await importMissingMatches(competition)).added;
  return total;
}

export function clearPlayerRadarCache() {
  cache.clear();
}
