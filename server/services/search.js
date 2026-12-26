/**
 * Recherche globale : clubs, joueurs, matchs, championnats et membres du groupe.
 * Tout vient de la base ou des clubs déjà en cache, sauf les joueurs (BSD).
 */
import { all } from '../db/connection.js';
import { createTtlCache } from '../lib/ttlCache.js';
import { extractResults, normalizeTeamName } from './bsd.js';
import { bsdGet, normalizePosition } from './footballInfo.js';
import { getGroupTeamMap } from './groupTeams.js';

export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 60;

const HOUR = 3600_000;
const PLAYERS_PAGE = 200;
/** Deux lettres ramèneraient des milliers de joueurs. */
const MIN_PLAYER_QUERY_LENGTH = 3;
const LIMITS = { clubs: 6, players: 20, matches: 4, members: 6 };

const cache = createTtlCache({ maxEntries: 300 });

/* ---------- Texte (fonctions pures, testées) ---------- */

const SPECIAL_LETTERS = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' };

/** Minuscules, sans accents ni ponctuation : « Bodø/Glimt » → « bodo glimt ». */
export function foldText(value) {
  return normalizeTeamName(
    String(value ?? '').toLowerCase().replace(/[øłđðßæœıþ]/g, c => SPECIAL_LETTERS[c])
  );
}

/**
 * Pertinence d'un texte pour une recherche déjà normalisée. Chaque mot cherché
 * doit commencer un mot du texte : « kane » ne trouve pas « Nykänen ».
 * @returns {number} 0 (aucun rapport) à 3 (texte identique)
 */
export function matchScore(text, query) {
  const target = foldText(text);
  if (!target || !query) return 0;
  if (target === query) return 3;
  const words = target.split(' ');
  if (!query.split(' ').every(token => words.some(w => w.startsWith(token)))) return 0;
  return target.startsWith(query) ? 2 : 1;
}

/** Surnoms et noms français, clés = nom BSD normalisé. */
const CLUB_ALIASES = {
  'paris saint germain': ['PSG', 'Paris SG'],
  'olympique de marseille': ['OM'],
  'olympique lyonnais': ['OL', 'Lyon'],
  'losc lille': ['LOSC'],
  'stade rennais': ['Rennes', 'SRFC'],
  'stade brestois': ['Brest'],
  'as monaco': ['ASM'],
  'manchester united': ['Man United', 'Man Utd', 'MU'],
  'manchester city': ['Man City'],
  'tottenham hotspur': ['Spurs'],
  'fc barcelona': ['Barça', 'Barcelone', 'FCB'],
  'atletico madrid': ['Atleti'],
  'deportivo de a coruna': ['La Corogne'],
  'real racing club': ['Racing Santander'],
  'sevilla': ['Séville'],
  'valencia': ['Valence'],
  'fc bayern munchen': ['Bayern Munich'],
  'borussia dortmund': ['BVB'],
  'borussia m gladbach': ['Mönchengladbach'],
  'eintracht frankfurt': ['Francfort'],
  'hamburger sv': ['Hambourg', 'HSV'],
  'sv werder bremen': ['Brême'],
  '1 fc koln': ['Cologne'],
  '1 fsv mainz 05': ['Mayence'],
  'fc augsburg': ['Augsbourg'],
  'sc freiburg': ['Fribourg'],
  'inter': ['Inter Milan', 'Internazionale'],
  'ac milan': ['Milan AC'],
  'as roma': ['Rome'],
  'juventus': ['Juve'],
  'ssc napoli': ['Naples'],
  'atalanta': ['Bergame'],
  'bologna': ['Bologne'],
  'genoa': ['Gênes'],
  'venezia': ['Venise'],
  'club brugge kv': ['Bruges'],
  'aek athens': ['Athènes'],
  'sporting cp': ['Sporting Portugal', 'Sporting Lisbonne'],
};

export function rankClubs(clubs, query) {
  return clubs
    .map((club) => {
      const names = [club.team_name, club.short_name, ...(CLUB_ALIASES[foldText(club.team_name)] ?? [])];
      return { club, score: Math.max(...names.map(n => matchScore(n, query))) };
    })
    .filter(r => r.score > 0)
    .sort((a, b) => b.score - a.score || a.club.team_name.localeCompare(b.club.team_name, 'fr'))
    .map(r => r.club);
}

/**
 * Joueurs des clubs suivis d'abord, puis les autres joueurs sous contrat.
 * Sans club connu, la fiche serait vide : on ne les montre pas.
 */
export function rankPlayers(players, query, teamMap) {
  return players
    .map((p) => {
      const teamId = p.current_team_id ?? p.current_team?.id ?? null;
      const club = teamMap.get(teamId) ?? null;
      return {
        id: p.id,
        name: p.name ?? p.short_name ?? '',
        position: normalizePosition(p.position),
        club: club?.team_name ?? p.current_team?.name ?? null,
        compCode: club?.comp_code ?? null,
        followed: Boolean(club),
        score: Math.max(matchScore(p.name, query), matchScore(p.short_name, query)),
        value: Number(p.market_value_eur) || 0,
      };
    })
    .filter(p => p.id && p.name && p.club && p.score > 0)
    .sort((a, b) => Number(b.followed) - Number(a.followed)
      || b.value - a.value
      || b.score - a.score
      || a.name.localeCompare(b.name, 'fr'))
    .map(({ score, value, ...player }) => player);
}

/* ---------- Chargements ---------- */

/**
 * Clubs du groupe, rattachés à leur championnat national : la liste commune
 * garde la dernière compétition lue, donc la LDC pour les clubs qui la jouent.
 */
async function loadClubs(groupId) {
  const [teamMap, rows] = await Promise.all([
    getGroupTeamMap(groupId),
    all(
      `SELECT DISTINCT m.home_bsd_team_id AS team_id, c.id, c.code, c.nom
       FROM matches m
       JOIN competitions c ON c.id = m.competition_id AND m.season = c.saison_active
       JOIN group_competitions gc ON gc.competition_id = c.id AND gc.group_id = ?
       WHERE c.code <> 'LDC' AND m.home_bsd_team_id IS NOT NULL`,
      [groupId]
    ),
  ]);
  const clubs = new Map(teamMap);
  for (const c of rows) {
    const club = clubs.get(Number(c.team_id));
    if (club) clubs.set(Number(c.team_id), { ...club, competition_id: c.id, comp_code: c.code, comp_nom: c.nom });
  }
  return clubs;
}

/**
 * BSD cherche une suite exacte de lettres (« saint maximin » ne trouve pas
 * « Saint-Maximin ») : on lui envoie le mot le plus long et on filtre ici.
 * Le tri par valeur garde les joueurs connus quand un nom en ramène des centaines.
 */
function loadPlayers(name) {
  return cache.get(`players:${name}`, HOUR, async () => extractResults(
    await bsdGet('/api/v2/players/', { name, limit: PLAYERS_PAGE, ordering: '-market_value_eur' }) ?? {}
  ));
}

/** Joueurs, à part du reste : BSD met parfois plusieurs secondes à répondre. */
export async function searchPlayers(groupId, rawQuery) {
  const query = foldText(rawQuery);
  const name = query.split(' ').reduce((a, b) => (b.length > a.length ? b : a));
  if (name.length < MIN_PLAYER_QUERY_LENGTH) return [];
  const [players, teamMap] = await Promise.all([loadPlayers(name), loadClubs(groupId)]);
  return rankPlayers(players, query, teamMap).slice(0, LIMITS.players);
}

/** Prochain match (ou match en cours) de chaque club trouvé, dans les championnats du groupe. */
async function loadNextMatches(groupId, teamIds) {
  if (!teamIds.length) return [];
  const marks = teamIds.map(() => '?').join(',');
  const rows = await all(
    `SELECT m.id, m.home_team_name, m.away_team_name, m.home_bsd_team_id, m.away_bsd_team_id,
            m.kickoff_at, c.code AS comp_code
     FROM matches m
     JOIN competitions c ON c.id = m.competition_id AND m.season = c.saison_active
     JOIN group_competitions gc ON gc.competition_id = c.id AND gc.group_id = ?
     WHERE (m.home_bsd_team_id IN (${marks}) OR m.away_bsd_team_id IN (${marks}))
       AND m.status NOT IN ('finished', 'FT', 'ended', 'postponed', 'cancelled', 'canceled')
       AND datetime(m.kickoff_at) >= datetime('now', '-3 hours')
     ORDER BY datetime(m.kickoff_at)`,
    [groupId, ...teamIds, ...teamIds]
  );
  const picked = new Map();
  for (const teamId of teamIds) {
    const next = rows.find(r => [r.home_bsd_team_id, r.away_bsd_team_id].map(Number).includes(Number(teamId)));
    if (next) picked.set(next.id, next);
  }
  return [...picked.values()];
}

/** Clubs, matchs, championnats et membres : tout est en base ou déjà en cache. */
export async function searchGroup(groupId, rawQuery) {
  const query = foldText(rawQuery);
  if (query.length < MIN_QUERY_LENGTH) return { clubs: [], matches: [], competitions: [], members: [] };

  const teamMap = await loadClubs(groupId);
  const clubs = rankClubs([...teamMap.values()], query).slice(0, LIMITS.clubs);
  const [matches, competitions, members] = await Promise.all([
    loadNextMatches(groupId, clubs.map(c => c.team_id)),
    all(
      `SELECT c.id, c.code, c.nom, c.pays, c.logo, c.emoji FROM competitions c
       JOIN group_competitions gc ON gc.competition_id = c.id WHERE gc.group_id = ?`,
      [groupId]
    ),
    all(
      `SELECT u.id, u.display_name, u.avatar, u.profile_color FROM users u
       JOIN group_members gm ON gm.user_id = u.id WHERE gm.group_id = ?`,
      [groupId]
    ),
  ]);

  return {
    clubs: clubs.map(c => ({
      id: c.team_id, name: c.team_name, competitionId: c.competition_id, compCode: c.comp_code, compName: c.comp_nom,
    })),
    matches: matches.slice(0, LIMITS.matches),
    competitions: competitions.filter(c => [c.nom, c.pays, c.code].some(t => matchScore(t, query) > 0)),
    members: members.filter(u => matchScore(u.display_name, query) > 0).slice(0, LIMITS.members),
  };
}
