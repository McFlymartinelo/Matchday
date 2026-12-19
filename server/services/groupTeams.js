import { all } from '../db/connection.js';
import * as bsd from './bsd.js';

const teamMapCache = new Map();
const inFlight = new Map();
const CACHE_MS = 3600000;
/** Une ligue a échoué : on retente vite plutôt que de garder un trou pendant 1 h. */
const PARTIAL_CACHE_MS = 120000;

/** Clubs d'une ligue : classement et liste BSD demandés en parallèle. */
async function loadLeagueTeams(c) {
  const [standingTeams, teamsData] = await Promise.all([
    bsd.getStandingTeams(c.bsd_league_id),
    bsd.getTeams({ league_id: c.bsd_league_id, limit: 200 }).catch(() => null),
  ]);
  const bsdTeams = teamsData ? bsd.extractResults(teamsData) : [];

  const shortNames = new Map();
  for (const t of bsdTeams) {
    shortNames.set(t.id, t.short_name ?? (t.name || '').split(' ').pop());
  }

  const teams = standingTeams?.length
    ? standingTeams
    : bsdTeams.map(t => ({ team_id: t.id, team_name: t.name })).filter(t => t.team_id && t.team_name);

  return teams.map(t => toClub(c, t, shortNames.get(t.team_id) ?? t.team_name.split(' ').pop()));
}

function toClub(c, t, shortName) {
  return {
    team_id: t.team_id,
    team_name: t.team_name,
    short_name: shortName,
    competition_id: c.id,
    comp_code: c.code,
    comp_nom: c.nom,
    logo_url: `https://sports.bzzoiro.com/img/team/${t.team_id}/?bg=transparent`,
  };
}

/**
 * Repli sans BSD (préprod sans token, panne) : les clubs de la dernière saison
 * présente dans les matchs en base.
 */
async function loadLeagueTeamsFromDb(c) {
  const rows = await all(
    `SELECT t.team_id, t.team_name FROM (
       SELECT home_bsd_team_id AS team_id, home_team_name AS team_name, season
         FROM matches WHERE competition_id = ?
       UNION
       SELECT away_bsd_team_id, away_team_name, season
         FROM matches WHERE competition_id = ?
     ) t
     WHERE t.team_id IS NOT NULL
       AND t.season = (SELECT MAX(season) FROM matches WHERE competition_id = ?)`,
    [c.id, c.id, c.id]
  );
  // Pas de nom court en base : le dernier mot confondrait les « United ».
  return rows.map(t => toClub(c, t, t.team_name));
}

async function buildGroupTeamMap(groupId, cacheKey) {
  const comps = await all(
    `SELECT c.id, c.code, c.bsd_league_id, c.nom FROM competitions c
     JOIN group_competitions gc ON gc.competition_id = c.id
     WHERE gc.group_id = ? AND c.bsd_league_id IS NOT NULL`,
    [groupId]
  );

  const results = await Promise.allSettled(comps.map(loadLeagueTeams));

  const previous = [...(teamMapCache.get(cacheKey)?.map.values() ?? [])];
  const map = new Map();
  let complete = true;
  for (const [i, r] of results.entries()) {
    let teams = r.status === 'fulfilled' ? r.value : [];
    if (!teams.length) {
      complete = false;
      // L'ancienne liste BSD reste meilleure que le repli sur la base.
      teams = previous.filter(t => t.competition_id === comps[i].id);
      if (!teams.length) teams = await loadLeagueTeamsFromDb(comps[i]);
    }
    for (const team of teams) map.set(team.team_id, team);
  }

  if (map.size) {
    teamMapCache.set(cacheKey, { at: Date.now(), map, ttl: complete ? CACHE_MS : PARTIAL_CACHE_MS });
  }
  return map;
}

export async function getGroupTeamMap(groupId) {
  const cacheKey = `${groupId}:v2`;
  const cached = teamMapCache.get(cacheKey);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.map;

  // Matchs, classement et profil demandent les clubs en même temps : un seul appel BSD.
  if (!inFlight.has(cacheKey)) {
    inFlight.set(
      cacheKey,
      buildGroupTeamMap(groupId, cacheKey).finally(() => inFlight.delete(cacheKey))
    );
  }
  try {
    const map = await inFlight.get(cacheKey);
    return !map.size && cached ? cached.map : map;
  } catch (err) {
    // BSD en panne : mieux vaut l'ancienne liste qu'aucune.
    if (cached) return cached.map;
    throw err;
  }
}

export async function getGroupTeamsList(groupId) {
  const map = await getGroupTeamMap(groupId);
  return [...map.values()].sort((a, b) => {
    const comp = a.comp_nom.localeCompare(b.comp_nom, 'fr');
    if (comp !== 0) return comp;
    return a.team_name.localeCompare(b.team_name, 'fr');
  });
}
