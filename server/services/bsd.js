import 'dotenv/config';

const BASE_URL = process.env.BSD_BASE_URL || 'https://sports.bzzoiro.com';
const TOKEN = process.env.BSD_API_TOKEN?.trim();
/** Au-delà, on abandonne l'appel : BSD qui traîne ne doit pas bloquer l'app. */
const TIMEOUT_MS = Number(process.env.BSD_TIMEOUT_MS) || 12000;

async function bsdFetch(path, params = {}) {
  if (!TOKEN) throw new Error('BSD_API_TOKEN manquant dans .env');

  const url = new URL(path.startsWith('http') ? path : `${BASE_URL}${path}`);
  Object.entries(params).forEach(([k, v]) => {
    if (v != null && v !== '') url.searchParams.set(k, v);
  });

  let res;
  try {
    res = await fetch(url.toString(), {
      headers: { Accept: 'application/json', Authorization: `Token ${TOKEN}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new Error(`BSD timeout (${TIMEOUT_MS} ms): ${path}`);
    throw err;
  }

  if (res.status === 401) {
    throw new Error('Token BSD invalide — vérifie BSD_API_TOKEN sur sports.bzzoiro.com');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`BSD ${res.status}: ${path}${body ? ` — ${body.slice(0, 240)}` : ''}`);
  }
  return res.json();
}

export async function getLeagues(params = {}) {
  return bsdFetch('/api/v2/leagues/', params);
}

/** Pagination des ligues BSD (la LDC n’est pas toujours dans les 200 premières). */
export async function getAllLeagues() {
  const leagues = [];
  const seen = new Set();
  const pageSize = 200;
  for (let offset = 0; offset < 2000; offset += pageSize) {
    const data = await getLeagues({ limit: pageSize, offset });
    const batch = extractResults(data);
    const fresh = [];
    for (const league of batch) {
      const id = league?.id;
      if (id != null) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      fresh.push(league);
    }
    leagues.push(...fresh);
    if (batch.length < pageSize || !fresh.length) break;
  }
  return leagues;
}

export async function getLeague(leagueId) {
  return bsdFetch(`/api/v2/leagues/${leagueId}/`);
}

export async function getEvents(params = {}) {
  return bsdFetch('/api/v2/events/', params);
}

export async function getLiveEvents(params = {}) {
  return bsdFetch('/api/v2/events/live/', params);
}

export async function getEventPlayerStats(eventId) {
  return bsdFetch(`/api/v2/events/${eventId}/player-stats/`);
}

export async function getPlayerStats(playerId) {
  return bsdFetch(`/api/v2/players/${playerId}/stats/`);
}

export async function searchPlayers(params = {}) {
  // BSD utilise le paramètre "name", pas "search"
  const { search, name, ...rest } = params;
  return bsdFetch('/api/v2/players/', { name: name ?? search, ...rest });
}

export async function getTeams(params = {}) {
  return bsdFetch('/api/v2/teams/', params);
}

export async function getTeamSquad(teamId) {
  return bsdFetch(`/api/v2/teams/${teamId}/squad/`);
}

export function normalizeXiPosition(pos) {
  const map = {
    G: 'GK', GK: 'GK', Goalkeeper: 'GK',
    D: 'DEF', DEF: 'DEF', Defender: 'DEF',
    M: 'MID', MID: 'MID', Midfielder: 'MID',
    F: 'FWD', FWD: 'FWD', Forward: 'FWD', Attacker: 'FWD',
  };
  return map[pos] ?? pos ?? 'MID';
}

export function normalizePlayerListItem(player, teamInfo) {
  const teamId = player.current_team_id ?? player.team_id ?? teamInfo?.team_id;
  return {
    player_id: player.id ?? player.player_id,
    player_name: player.name ?? player.player_name ?? player.short_name,
    team_id: teamId,
    team_name: teamInfo?.team_name ?? player.team_name ?? player.current_team_name ?? 'Club inconnu',
    competition_id: teamInfo?.competition_id,
    comp_code: teamInfo?.comp_code,
    comp_nom: teamInfo?.comp_nom,
    position: normalizeXiPosition(player.position ?? player.specific_position),
  };
}

export async function getStandings(leagueId, params = {}) {
  return bsdFetch(`/api/v2/leagues/${leagueId}/standings/`, params);
}

export async function getLeagueSeasons(leagueId) {
  return bsdFetch(`/api/v2/leagues/${leagueId}/seasons/`);
}

export async function getCurrentSeason(leagueId) {
  return bsdFetch(`/api/v2/leagues/${leagueId}/season/`);
}

/** Table plate ou payload groupé BSD (`groups` array / map). */
export function extractStandingsRows(data) {
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.standings) && data.standings.length) return data.standings;
  if (data.groups) {
    if (Array.isArray(data.groups)) {
      return data.groups.flatMap(g => (
        Array.isArray(g) ? g : (g.standings ?? g.table ?? g.rows ?? [])
      ));
    }
    if (typeof data.groups === 'object') {
      return Object.values(data.groups).flatMap(g => (
        Array.isArray(g) ? g : (g.standings ?? g.table ?? [])
      ));
    }
  }
  const extracted = extractResults(data);
  if (extracted.length && (extracted[0]?.team_name || extracted[0]?.team || extracted[0]?.name)) {
    return extracted;
  }
  return [];
}

/** BSD expose `pts` (pas `points`) dans la doc officielle. */
export function normalizeStandingRow(row) {
  if (!row || typeof row !== 'object') return null;
  const teamName = row.team?.name ?? row.team_name ?? row.name;
  if (!teamName) return null;
  return {
    position: row.position ?? row.rank ?? null,
    team_id: row.team_id ?? row.team?.id ?? null,
    team_name: teamName,
    played: row.played ?? row.p ?? row.all?.played ?? 0,
    won: row.won ?? row.w ?? row.all?.win ?? 0,
    drawn: row.drawn ?? row.d ?? row.all?.draw ?? 0,
    lost: row.lost ?? row.l ?? row.all?.lose ?? 0,
    goals_for: row.goals_for ?? row.gf ?? row.all?.goals?.for ?? 0,
    goals_against: row.goals_against ?? row.ga ?? row.all?.goals?.against ?? 0,
    points: row.points ?? row.pts ?? row.all?.points ?? 0,
    zone_key: row.zone?.key ?? row.zone_key ?? null,
    zone_label: row.zone?.label ?? row.zone_label ?? null,
    zone_type: row.zone?.type ?? row.zone_type ?? null,
  };
}

export function findSeasonIdForLabel(seasonsData, seasonLabel) {
  const list = extractResults(seasonsData);
  if (!list.length) return null;
  const exact = list.find(s => seasonLabelFromBsd(s) === seasonLabel);
  if (exact?.id) return exact.id;
  const y1 = Number(String(seasonLabel).slice(0, 4));
  const short = Number.isFinite(y1)
    ? `${String(y1).slice(2)}/${String(y1 + 1).slice(2)}`
    : null;
  const byName = list.find(s => short && String(s.name ?? '').includes(short));
  if (byName?.id) return byName.id;
  return list.find(s => s.is_current)?.id ?? null;
}

/** Matchs sur une plage de dates (pagination). */
export async function getEventsByDateRange(leagueId, dateFrom, dateTo) {
  const events = [];
  const pageSize = 200;
  for (let offset = 0; offset < 2000; offset += pageSize) {
    const data = await getEvents({
      league_id: leagueId,
      date_from: dateFrom,
      date_to: dateTo,
      limit: pageSize,
      offset,
    });
    const batch = extractResults(data);
    events.push(...batch);
    if (batch.length < pageSize) break;
  }
  return events;
}

export function seasonLabelFromKickoff(isoDate) {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '2025-2026';
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (m >= 6) return `${y}-${y + 1}`;
  return `${y - 1}-${y}`;
}

export async function getUnavailable(eventId) {
  return bsdFetch(`/api/v2/events/${eventId}/unavailable/`);
}

export function extractResults(data) {
  return data.results ?? data.events ?? data.player_stats ?? (Array.isArray(data) ? data : []);
}

/** Récupère tous les matchs d'une saison BSD (pagination). */
export async function getAllSeasonEvents(leagueId, seasonId) {
  const events = [];
  const pageSize = 200;
  for (let offset = 0; offset < 2000; offset += pageSize) {
    const data = await getEvents({ league_id: leagueId, season_id: seasonId, limit: pageSize, offset });
    const batch = extractResults(data);
    events.push(...batch);
    if (batch.length < pageSize) break;
  }
  return events;
}

export function normalizeTeamName(name) {
  return (name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Équipes du classement officiel BSD (source de vérité pour filtrer les matchs parasites). */
export async function getStandingTeams(leagueId, seasonId = null) {
  try {
    const params = seasonId ? { season_id: seasonId } : {};
    const data = await getStandings(leagueId, params);
    const rows = extractStandingsRows(data);
    if (rows.length < 8) return null;
    return rows
      .map(row => ({
        team_id: row.team_id ?? row.team?.id,
        team_name: row.team_name ?? row.team?.name ?? row.name,
      }))
      .filter(t => t.team_id && t.team_name);
  } catch {
    return null;
  }
}

export async function getStandingTeamNames(leagueId, seasonId = null) {
  const teams = await getStandingTeams(leagueId, seasonId);
  if (!teams?.length) return null;
  return new Set(teams.map(t => normalizeTeamName(t.team_name)));
}

export function eventTeamsInStandings(event, allowedTeams) {
  if (!allowedTeams?.size) return true;
  const home = normalizeTeamName(event.home_team ?? event.home_team_name);
  const away = normalizeTeamName(event.away_team ?? event.away_team_name);
  return allowedTeams.has(home) && allowedTeams.has(away);
}

/**
 * Retire les matchs d'une journée dont la date est aberrante
 * (ex. barrages L2 tagués en J1 de L1, 8 mois après les autres matchs).
 */
export function filterEventsByRoundDateConsistency(events) {
  const byRound = new Map();
  for (const e of events) {
    const rd = e.round_number ?? e.matchday ?? 0;
    if (!byRound.has(rd)) byRound.set(rd, []);
    byRound.get(rd).push(e);
  }

  const filtered = [];
  for (const roundEvents of byRound.values()) {
    const dated = roundEvents
      .map(e => ({ e, t: new Date(e.event_date ?? e.date ?? e.kickoff).getTime() }))
      .filter(x => !Number.isNaN(x.t));

    if (dated.length < 3) {
      filtered.push(...roundEvents);
      continue;
    }

    dated.sort((a, b) => a.t - b.t);
    const median = dated[Math.floor(dated.length / 2)].t;
    const maxDiff = 12 * 86400000;

    for (const { e, t } of dated) {
      if (Math.abs(t - median) <= maxDiff) filtered.push(e);
    }
  }
  return filtered;
}

export function filterValidLeagueEvents(events, allowedTeams) {
  let list = allowedTeams?.size
    ? events.filter(e => eventTeamsInStandings(e, allowedTeams))
    : events;
  list = filterEventsByRoundDateConsistency(list);
  return list;
}

export function isReplacedEvent(event) {
  return Boolean(event?.replaced_by) && (
    event.status === 'postponed' || event.status === 'cancelled' || event.status === 'canceled'
  );
}

/** Matchs récents + à venir (~14 jours d’historique, ~13 mois devant). */
export async function collectUpcomingFixtures(leagueId) {
  const from = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);
  const raw = await getEventsByDateRange(leagueId, from, to);
  // Calendrier officiel BSD — ne pas filtrer via le classement de la saison précédente
  // (sinon les promus/disparus manquent, ex. Le Mans, Troyes en L1 26/27).
  return filterEventsByRoundDateConsistency(raw);
}

/** Calendrier complet : matchs à venir + saison courante BSD. */
export async function collectLeagueFixtures(leagueId, league) {
  const rawById = new Map();
  const upcoming = await collectUpcomingFixtures(leagueId);
  for (const e of upcoming) rawById.set(e.id, e);

  const currentSeasonId = league?.current_season?.id;
  if (currentSeasonId) {
    const current = await getAllSeasonEvents(leagueId, currentSeasonId);
    for (const e of current) rawById.set(e.id, e);
  }

  return [...rawById.values()];
}

export function resolveActiveSeasonLabel(league, events) {
  const now = Date.now();
  const future = events
    .filter(e => {
      const t = new Date(e.event_date ?? e.date ?? e.kickoff).getTime();
      return !Number.isNaN(t) && t >= now && (e.status === 'notstarted' || e.status === 'scheduled');
    })
    .sort((a, b) => new Date(a.event_date) - new Date(b.event_date));

  if (future.length) return seasonLabelFromKickoff(future[0].event_date);
  return seasonLabelFromBsd(league?.current_season);
}

export function seasonLabelFromBsd(season) {
  if (!season) return '2025-2026';
  if (season.name?.includes('25/26') || season.year === 2025) return '2025-2026';
  if (season.name?.includes('26/27') || season.year === 2026) return '2026-2027';
  const y = season.year ?? new Date().getFullYear();
  return `${y}-${y + 1}`;
}

function toNullableInt(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** Champs live BSD (minute, période, score à la pause), sans les scores du match. */
export function normalizeLiveFields(event) {
  const minute = toNullableInt(event?.current_minute);
  const status = String(event?.status ?? '').trim().toLowerCase();
  const rawPeriod = event?.period == null ? '' : String(event.period).trim();
  const statusPeriod = ['halftime', 'half_time'].includes(status) ? 'halftime'
    : ['extra_time', 'extra-time'].includes(status) ? 'extra_time'
      : ['penalties', 'penalty_shootout'].includes(status) ? 'penalties'
        : '';
  return {
    live_minute: minute != null && minute >= 0 ? minute : null,
    live_period: rawPeriod || statusPeriod || null,
    home_score_ht: toNullableInt(event?.home_score_ht),
    away_score_ht: toNullableInt(event?.away_score_ht),
  };
}

export function normalizeEvent(event, competitionId) {
  return {
    bsd_event_id: event.id,
    competition_id: competitionId,
    home_team_name: event.home_team ?? 'Domicile',
    away_team_name: event.away_team ?? 'Extérieur',
    home_bsd_team_id: event.home_team_id ?? null,
    away_bsd_team_id: event.away_team_id ?? null,
    home_score: event.home_score ?? null,
    away_score: event.away_score ?? null,
    status: mapStatus(event.status),
    matchday: event.round_number ?? event.matchday ?? null,
    round_name: event.round_name ?? (typeof event.round === 'string' ? event.round : null) ?? event.stage_name ?? null,
    kickoff_at: event.event_date ?? event.date ?? event.kickoff,
    ...normalizeLiveFields(event),
  };
}

function mapStatus(status) {
  const map = {
    notstarted: 'scheduled',
    inprogress: 'live',
    live: 'live',
    halftime: 'live',
    half_time: 'live',
    extra_time: 'live',
    penalties: 'live',
    finished: 'finished',
    postponed: 'postponed',
    cancelled: 'cancelled',
    canceled: 'cancelled',
  };
  return map[status] ?? status ?? 'scheduled';
}

export function normalizePlayerStat(stat) {
  return {
    player_id: stat.player_id ?? stat.id,
    player_name: stat.player_name ?? stat.name ?? `Joueur ${stat.player_id}`,
    position: stat.position ?? stat.player?.position ?? 'MID',
    rating: stat.rating ?? null,
    goals: stat.goals ?? 0,
    assists: stat.goal_assist ?? stat.assists ?? 0,
    minutes: stat.minutes_played ?? stat.minutes ?? 0,
    team_id: stat.team_id,
    team_name: stat.team_name,
  };
}
