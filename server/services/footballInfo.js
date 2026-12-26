/**
 * Infos football à la demande (fiche club, compos, stats, tête-à-tête) lues
 * chez BSD et gardées en cache mémoire pour limiter les appels à l'API.
 */
import { createTtlCache } from '../lib/ttlCache.js';
import { extractResults } from './bsd.js';

const BASE_URL = process.env.BSD_BASE_URL || 'https://sports.bzzoiro.com';
// BSD_READ_TOKEN : lecture seule (fiches club, compos…) sans déclencher la sync
// de démarrage, qui ne regarde que BSD_API_TOKEN. Utile en préprod.
const TOKEN = (process.env.BSD_READ_TOKEN?.trim() || process.env.BSD_API_TOKEN?.trim()) || '';

export const FOOTBALL_INFO_DISABLED = 'FOOTBALL_INFO_DISABLED';
const TIMEOUT_MS = Number(process.env.BSD_TIMEOUT_MS) || 12000;

const MIN = 60_000;
const HOUR = 60 * MIN;

const cache = createTtlCache({ maxEntries: 800 });

export async function bsdGet(path, params = {}) {
  if (!TOKEN) {
    throw Object.assign(new Error('Aucun token BSD (BSD_READ_TOKEN ou BSD_API_TOKEN)'), { code: FOOTBALL_INFO_DISABLED });
  }
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== '') url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    headers: { Accept: 'application/json', Authorization: `Token ${TOKEN}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw Object.assign(new Error(`BSD ${res.status}`), { status: 502 });
  return res.json();
}

/* ---------- Normalisation (fonctions pures, testées) ---------- */

const LIVE = new Set(['inprogress', 'live', 'halftime', 'penalties', 'extra_time']);
const FINISHED = new Set(['finished', 'ended', 'FT', 'aet', 'ap']);

export function eventPhase(status) {
  if (FINISHED.has(status)) return 'finished';
  if (LIVE.has(status)) return 'live';
  if (['postponed', 'cancelled', 'canceled'].includes(status)) return 'off';
  return 'upcoming';
}

export function normalizeClubEvent(e) {
  return {
    id: e.id,
    date: e.event_date,
    phase: eventPhase(e.status),
    leagueId: e.league_id ?? null,
    round: e.round_number ?? null,
    roundLabel: e.round_label ?? e.round_name ?? null,
    home: { id: e.home_team_id ?? null, name: e.home_team ?? '', score: e.home_score ?? null },
    away: { id: e.away_team_id ?? null, name: e.away_team ?? '', score: e.away_score ?? null },
  };
}

export function ageFromBirth(dateOfBirth, today = new Date()) {
  if (!dateOfBirth) return null;
  const d = new Date(dateOfBirth);
  if (Number.isNaN(d.getTime())) return null;
  let age = today.getUTCFullYear() - d.getUTCFullYear();
  const m = today.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}

const POSITION_ORDER = { G: 0, D: 1, M: 2, F: 3 };

export function normalizePosition(pos) {
  const p = String(pos ?? '').trim().toUpperCase();
  if (p.startsWith('G')) return 'G';
  if (p.startsWith('D')) return 'D';
  if (p.startsWith('M')) return 'M';
  if (p.startsWith('F') || p.startsWith('A') || p.startsWith('S')) return 'F';
  return 'M';
}

export function normalizeSquad(data, today = new Date()) {
  const players = Array.isArray(data?.players) ? data.players : [];
  return players
    .map(p => ({
      id: p.id,
      name: p.name ?? p.short_name ?? '',
      shortName: p.short_name ?? p.name ?? '',
      position: normalizePosition(p.position),
      number: p.jersey_number ?? null,
      nationality: p.nationality ?? null,
      age: ageFromBirth(p.date_of_birth, today),
      availability: p.availability ?? 'available',
      injury: p.injury_type || null,
      returnDate: p.injury_expected_return ?? null,
    }))
    .sort((a, b) => (POSITION_ORDER[a.position] - POSITION_ORDER[b.position])
      || ((a.number ?? 999) - (b.number ?? 999)));
}

/** Bilan domicile / extérieur d'une équipe sur des matchs terminés. */
export function homeAwayRecord(events, teamId) {
  const blank = () => ({ w: 0, d: 0, l: 0, gf: 0, ga: 0 });
  const rec = { home: blank(), away: blank() };
  for (const e of events) {
    if (e.phase !== 'finished' || e.home.score == null || e.away.score == null) continue;
    const isHome = Number(e.home.id) === Number(teamId);
    const isAway = Number(e.away.id) === Number(teamId);
    if (!isHome && !isAway) continue;
    const side = isHome ? rec.home : rec.away;
    const gf = isHome ? e.home.score : e.away.score;
    const ga = isHome ? e.away.score : e.home.score;
    side.gf += gf;
    side.ga += ga;
    if (gf > ga) side.w += 1; else if (gf < ga) side.l += 1; else side.d += 1;
  }
  return rec;
}

export function seasonStart(today = new Date()) {
  const y = today.getUTCMonth() >= 6 ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
  return `${y}-07-01`;
}

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function lineupPlayer(p) {
  return {
    id: p.id,
    name: p.short_name ?? p.name ?? '',
    fullName: p.name ?? p.short_name ?? '',
    position: normalizePosition(p.position),
    number: p.jersey_number ?? null,
    captain: Boolean(p.captain),
  };
}

/**
 * Répartit les titulaires en lignes (gardien puis lignes de la formation).
 * Si la formation ne correspond pas au nombre de joueurs, regroupe par poste.
 */
export function lineupRows(starters, formation) {
  if (!starters.length) return [];
  const gkIndex = starters.findIndex(p => p.position === 'G');
  const gk = gkIndex >= 0 ? starters[gkIndex] : starters[0];
  const outfield = starters.filter(p => p !== gk);
  const counts = String(formation ?? '').split('-').map(Number).filter(n => Number.isInteger(n) && n > 0);
  if (counts.length && counts.reduce((a, b) => a + b, 0) === outfield.length) {
    const rows = [[gk]];
    let i = 0;
    for (const n of counts) {
      rows.push(outfield.slice(i, i + n));
      i += n;
    }
    return rows;
  }
  const byPos = ['D', 'M', 'F'].map(pos => outfield.filter(p => p.position === pos)).filter(r => r.length);
  return [[gk], ...byPos];
}

function normalizeSide(side) {
  if (!side) return null;
  const starters = (side.players ?? []).map(lineupPlayer);
  return {
    teamId: side.team_id ?? null,
    formation: side.formation ?? null,
    rows: lineupRows(starters, side.formation),
    subs: (side.substitutes ?? []).map(lineupPlayer),
  };
}

export function normalizeLineups(data) {
  const status = data?.lineup_status ?? 'unavailable';
  const lineups = data?.lineups;
  if (!lineups || status === 'unavailable') return { status: 'unavailable', home: null, away: null };
  return {
    status: status === 'confirmed' ? 'confirmed' : 'predicted',
    home: normalizeSide(lineups.home),
    away: normalizeSide(lineups.away),
  };
}

/**
 * Buts et passes décisives tirés des incidents BSD, disponibles dès le but
 * (player-stats reste vide tant que le match n'est pas fini). Le passeur est
 * repéré dans la séquence de l'action, sinon par son nom. Les CSC sont comptés à part.
 * @returns {{ goals: Map<number, number>, ownGoals: Map<number, number>, assists: Map<number|string, number> } | null}
 */
export function goalsFromIncidents(data) {
  const goals = (data?.incidents ?? []).filter(i => i?.type === 'goal');
  if (!goals.length) return null;
  const add = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  const result = { goals: new Map(), ownGoals: new Map(), assists: new Map() };
  for (const g of goals) {
    if (/own/i.test(g.goal_type ?? '')) {
      if (g.player_id != null) add(result.ownGoals, Number(g.player_id));
      continue;
    }
    if (g.player_id != null) add(result.goals, Number(g.player_id));
    const passer = (g.sequence ?? []).find(step => step?.assist && step.pid != null);
    if (passer) add(result.assists, Number(passer.pid));
    else if (g.assist) add(result.assists, String(g.assist));
  }
  return result;
}

/**
 * Ajoute aux joueurs des compos leurs buts, passes décisives et note BSD,
 * et désigne le meilleur joueur (note la plus haute). Buts et passes viennent
 * des incidents quand il y en a, sinon de player-stats. Les petits championnats
 * n'ont souvent ni note ni minutes : on garde alors seulement buts et passes.
 */
export function mergeLineupStats(lineups, playerStats, incidents = null) {
  const list = extractResults(playerStats ?? {});
  const fromIncidents = goalsFromIncidents(incidents);
  if (!lineups || (!list.length && !fromIncidents)) return { ...lineups, mvp: null };
  const byId = new Map(list.map(s => [Number(s.player_id), s]));
  let mvp = null;
  const withStats = (p, side) => {
    const s = byId.get(Number(p.id));
    if (!s && !fromIncidents) return p;
    const rating = s?.rating != null && Number.isFinite(Number(s.rating)) ? Number(s.rating) : null;
    const goals = fromIncidents ? (fromIncidents.goals.get(Number(p.id)) ?? 0) : (s.goals ?? 0);
    const assists = fromIncidents
      ? (fromIncidents.assists.get(Number(p.id)) ?? fromIncidents.assists.get(String(p.name)) ?? 0)
      : (s.goal_assist ?? 0);
    const ownGoals = fromIncidents?.ownGoals.get(Number(p.id)) ?? 0;
    const player = { ...p, goals, assists, rating, ...(ownGoals ? { ownGoals } : {}) };
    if (rating != null && (!mvp || rating > mvp.rating)) {
      mvp = { id: p.id, name: p.fullName || p.name, side, rating, goals, assists };
    }
    return player;
  };
  const side = (s, key) => s && {
    ...s,
    rows: s.rows.map(row => row.map(p => withStats(p, key))),
    subs: s.subs.map(p => withStats(p, key)),
  };
  const home = side(lineups.home, 'home');
  const away = side(lineups.away, 'away');
  return { ...lineups, home, away, mvp };
}

const STAT_ROWS = [
  { key: 'ball_possession', label: 'Possession', unit: '%' },
  { key: 'xg', label: 'Buts attendus (xG)', decimals: 2, pick: v => v?.actual },
  { key: 'total_shots', label: 'Tirs' },
  { key: 'shots_on_target', label: 'Tirs cadrés' },
  { key: 'big_chances', label: 'Grosses occasions' },
  { key: 'passes', label: 'Passes' },
  { key: 'pass_accuracy_pct', label: 'Précision des passes', unit: '%', decimals: 0 },
  { key: 'corner_kicks', label: 'Corners' },
  { key: 'fouls', label: 'Fautes' },
  { key: 'offsides', label: 'Hors-jeu' },
  { key: 'yellow_cards', label: 'Cartons jaunes' },
  { key: 'red_cards', label: 'Cartons rouges', hideIfZero: true },
];

function statValue(raw, row) {
  const v = row.pick ? row.pick(raw) : raw;
  const n = typeof v === 'object' && v !== null ? v.value : v;
  if (n == null || n === '' || Number.isNaN(Number(n))) return null;
  const num = Number(n);
  return row.decimals != null ? Number(num.toFixed(row.decimals)) : num;
}

export function normalizeStats(data) {
  const home = data?.stats?.home ?? {};
  const away = data?.stats?.away ?? {};
  const rows = [];
  for (const row of STAT_ROWS) {
    const h = statValue(home[row.key], row);
    const a = statValue(away[row.key], row);
    if (h == null && a == null) continue;
    if (row.hideIfZero && !h && !a) continue;
    rows.push({ key: row.key, label: row.label, unit: row.unit ?? '', home: h ?? 0, away: a ?? 0 });
  }
  return rows;
}

/** Meilleures notes et buteurs, avec les noms tirés des compositions. */
export function summarizePlayerStats(data, lineups, { homeTeamId, awayTeamId, incidents = null } = {}, limit = 3) {
  const list = extractResults(data ?? {});
  const names = new Map();
  for (const side of [lineups?.home, lineups?.away]) {
    if (!side) continue;
    for (const p of [...side.rows.flat(), ...side.subs]) names.set(Number(p.id), p);
  }
  const named = list
    .filter(s => (s.minutes_played ?? 0) > 0)
    .map(s => {
      const p = names.get(Number(s.player_id));
      const side = Number(s.team_id) === Number(homeTeamId) ? 'home'
        : Number(s.team_id) === Number(awayTeamId) ? 'away' : null;
      return {
        playerId: s.player_id,
        name: p?.fullName ?? p?.name ?? null,
        side,
        rating: s.rating ?? null,
        goals: s.goals ?? 0,
        assists: s.goal_assist ?? 0,
        saves: s.saves ?? 0,
      };
    })
    .filter(s => s.name);

  const top = named
    .filter(s => s.rating != null)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, limit);

  const scorers = { home: [], away: [] };
  for (const s of named) {
    if (s.goals > 0 && s.side) scorers[s.side].push({ name: s.name, goals: s.goals });
  }
  // Un CSC s'affiche du côté de l'équipe qui en profite, à l'opposé du joueur.
  for (const [playerId, count] of goalsFromIncidents(incidents)?.ownGoals ?? []) {
    const player = named.find(s => Number(s.playerId) === playerId);
    if (player?.side) scorers[player.side === 'home' ? 'away' : 'home'].push({ name: player.name, goals: count, own: true });
  }
  return { top, scorers };
}

export function normalizeH2h(data, limit = 10) {
  if (!data) return null;
  const recent = (data.recent_matches ?? []).slice(0, limit).map(m => ({
    eventId: m.event_id ?? null,
    date: m.date ?? null,
    home: { id: m.home_team_id ?? null, name: m.home ?? '', score: m.home_score ?? null },
    away: { id: m.away_team_id ?? null, name: m.away ?? '', score: m.away_score ?? null },
  }));
  return {
    total: data.total_matches ?? recent.length,
    homeWins: data.home_wins ?? 0,
    draws: data.draws ?? 0,
    awayWins: data.away_wins ?? 0,
    homeGoals: data.home_goals ?? 0,
    awayGoals: data.away_goals ?? 0,
    avgGoals: data.avg_total_goals ?? null,
    recent,
  };
}

const PROFILE_LABELS = {
  offensive: 'Offensif',
  attacking: 'Offensif',
  balanced: 'Équilibré',
  defensive: 'Défensif',
  possession: 'Possession',
  counter: 'Contre-attaque',
};
const LINE_LABELS = { high: 'bloc haut', mid: 'bloc médian', low: 'bloc bas' };

export function normalizeCoach(c) {
  if (!c) return null;
  const style = [PROFILE_LABELS[c.tactical_profile] ?? null, LINE_LABELS[c.defensive_line] ?? null]
    .filter(Boolean).join(' · ');
  return {
    name: c.short_name ?? c.name ?? null,
    formation: c.preferred_formation ?? null,
    style: style || null,
  };
}

const AVAILABILITY_LABELS = {
  injured: 'Blessé',
  suspended: 'Suspendu',
  doubtful: 'Incertain',
  unavailable: 'Absent',
};

export function absentPlayers(squad) {
  return squad
    .filter(p => p.availability && p.availability !== 'available')
    .map(p => ({
      name: p.shortName || p.name,
      reason: AVAILABILITY_LABELS[p.availability] ?? 'Absent',
      injury: p.injury,
      returnDate: p.returnDate,
    }));
}

/* ---------- Chargements mis en cache ---------- */

const ttlForEvent = (value) => {
  const phase = value?.phase;
  if (phase === 'finished') return 24 * HOUR;
  if (phase === 'live') return MIN;
  return 10 * MIN;
};

export function getEventDetail(eventId) {
  return cache.get(`event:${eventId}`, ttlForEvent, async () => {
    const e = await bsdGet(`/api/v2/events/${eventId}/`);
    if (!e) return null;
    return {
      ...normalizeClubEvent(e),
      homeCoach: normalizeCoach(e.home_coach),
      awayCoach: normalizeCoach(e.away_coach),
    };
  });
}

export function getSquad(teamId) {
  return cache.get(`squad:${teamId}`, 6 * HOUR, async () => normalizeSquad(await bsdGet(`/api/v2/teams/${teamId}/squad/`)));
}

/** Matchs de la saison d'une équipe, du plus ancien au plus récent (fiches club et joueur). */
export function getTeamEvents(teamId, today = new Date()) {
  return cache.get(`team-events:${teamId}`, 30 * MIN, async () => {
    const to = new Date(today.getTime() + 90 * 24 * HOUR);
    const events = await bsdGet('/api/v2/events/', {
      team_id: teamId, date_from: seasonStart(today), date_to: isoDay(to), limit: 120,
    });
    return extractResults(events ?? {})
      .filter(e => !e.replaced_by)
      .map(normalizeClubEvent)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
  });
}

export function getClub(teamId, today = new Date()) {
  return cache.get(`club:${teamId}`, 30 * MIN, async () => {
    const [team, squad, all] = await Promise.all([
      bsdGet(`/api/v2/teams/${teamId}/`),
      getSquad(teamId),
      getTeamEvents(teamId, today),
    ]);
    if (!team) return null;
    const upcoming = all.filter(e => e.phase === 'upcoming' || e.phase === 'live').slice(0, 6);
    const results = all.filter(e => e.phase === 'finished').reverse().slice(0, 10);
    return {
      team: {
        id: team.id,
        name: team.name ?? '',
        shortName: team.short_name ?? team.name ?? '',
        country: team.country ?? null,
        coach: team.coach?.name ?? null,
      },
      squad,
      upcoming,
      results,
      record: homeAwayRecord(all, teamId),
    };
  });
}

export function getLineups(eventId, phase) {
  const ttl = (v) => (phase === 'finished' && v.status === 'confirmed' ? 24 * HOUR : 5 * MIN);
  return cache.get(`lineups:${eventId}`, ttl, async () => normalizeLineups(await bsdGet(`/api/v2/events/${eventId}/lineups/`)));
}

function getPlayerStats(eventId, phase) {
  const ttl = phase === 'finished' ? 24 * HOUR : MIN;
  return cache.get(`player-stats:${eventId}`, ttl, () => bsdGet(`/api/v2/events/${eventId}/player-stats/`));
}

function getIncidents(eventId, phase) {
  const ttl = phase === 'finished' ? 24 * HOUR : MIN;
  return cache.get(`incidents:${eventId}`, ttl, () => bsdGet(`/api/v2/events/${eventId}/incidents/`));
}

/** Incidents d'un match en cours, assez frais pour annoncer un but ou un penalty. */
export function getLiveIncidents(eventId) {
  return cache.get(`incidents-live:${eventId}`, 15_000, () => bsdGet(`/api/v2/events/${eventId}/incidents/`));
}

/** Compos + buts, passes et notes une fois le match commencé (relues chaque minute en direct). */
export async function getLineupsWithStats(eventId, phase) {
  const lineups = await getLineups(eventId, phase);
  if (phase === 'upcoming' || lineups.status === 'unavailable') return { ...lineups, mvp: null };
  // Sans stats joueurs ni incidents, on montre quand même les compos.
  const [players, incidents] = await Promise.all([
    getPlayerStats(eventId, phase).catch(() => null),
    getIncidents(eventId, phase).catch(() => null),
  ]);
  return mergeLineupStats(lineups, players, incidents);
}

export async function getMatchStats(eventId, { phase, homeTeamId, awayTeamId }) {
  const ttl = phase === 'finished' ? 24 * HOUR : MIN;
  return cache.get(`stats:${eventId}`, ttl, async () => {
    const [stats, players, lineups, incidents] = await Promise.all([
      bsdGet(`/api/v2/events/${eventId}/stats/`),
      getPlayerStats(eventId, phase),
      getLineups(eventId, phase),
      getIncidents(eventId, phase).catch(() => null),
    ]);
    return {
      rows: normalizeStats(stats),
      ...summarizePlayerStats(players, lineups, { homeTeamId, awayTeamId, incidents }),
    };
  });
}

export async function getH2h(eventId, { homeTeamId, awayTeamId }) {
  const [h2h, detail, homeSquad, awaySquad] = await Promise.all([
    cache.get(`h2h:${eventId}`, 12 * HOUR, async () => normalizeH2h(await bsdGet(`/api/v2/events/${eventId}/h2h/`))),
    getEventDetail(eventId).catch(() => null),
    homeTeamId ? getSquad(homeTeamId).catch(() => []) : [],
    awayTeamId ? getSquad(awayTeamId).catch(() => []) : [],
  ]);
  return {
    h2h,
    coaches: { home: detail?.homeCoach ?? null, away: detail?.awayCoach ?? null },
    absents: { home: absentPlayers(homeSquad), away: absentPlayers(awaySquad) },
  };
}

export function clearFootballInfoCache() {
  cache.clear();
}
