/**
 * Fiche joueur : identité, saison, carrière, derniers matchs et transferts,
 * lus chez BSD à la demande et gardés en cache mémoire.
 */
import { createTtlCache } from '../lib/ttlCache.js';
import { extractResults } from './bsd.js';
import { bsdGet, getEventDetail, getTeamEvents, ageFromBirth, normalizePosition } from './footballInfo.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const RECENT_MATCHES = 6;

const cache = createTtlCache({ maxEntries: 600 });

/**
 * Une fiche demande plusieurs dizaines d'appels BSD : lancés tous d'un coup, les
 * derniers dépassent le délai maximal. On en laisse partir quatre à la fois.
 */
export function createLimiter(max) {
  let active = 0;
  const waiting = [];
  return async (task) => {
    while (active >= max) await new Promise(resolve => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

const limit = createLimiter(4);
const get = (path, params) => limit(() => bsdGet(path, params));

/* ---------- Normalisation (fonctions pures, testées) ---------- */

/** Sélection nationale (A ou jeunes) : « France », « France U19 » dont le pays est « France ». */
export function isNationalTeam(team) {
  return Boolean(team?.country && team?.name?.startsWith(team.country));
}

function splitLabel(year) {
  return `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
}

/**
 * Regroupe les lignes BSD (saison × compétition × équipe) en saisons de club.
 * La sélection est comptée à part : elle n'entre pas dans les totaux.
 * @param {Array} rows lignes de /players/{id}/career/
 * @param {Map} seasons id de saison → { year, start_date }
 * @param {Map} leagues id → nom de compétition
 * @param {Map} teams id → { name, country }
 */
export function buildCareer(rows, seasons, leagues, teams) {
  const startsMidYear = (s) => Number(String(s?.start_date ?? '').slice(5, 7)) >= 7;
  const clubRows = rows.filter(r => seasons.has(r.season_id) && !isNationalTeam(teams.get(r.team_id)));
  // Les clubs au calendrier « à cheval » rangent aussi les matchs amicaux (année civile) dedans.
  const splitTeams = new Set(clubRows.filter(r => startsMidYear(seasons.get(r.season_id))).map(r => r.team_id));

  const bySeason = new Map();
  for (const r of clubRows) {
    const s = seasons.get(r.season_id);
    const split = splitTeams.has(r.team_id) || startsMidYear(s);
    const label = split ? splitLabel(s.year) : String(s.year);
    const entry = bySeason.get(label) ?? { label, year: s.year, matches: 0, goals: 0, assists: 0, clubs: new Map(), rows: [] };
    const matches = r.matches ?? 0;
    entry.matches += matches;
    entry.goals += r.goals ?? 0;
    entry.assists += r.assists ?? 0;
    entry.clubs.set(r.team_id, (entry.clubs.get(r.team_id) ?? 0) + matches);
    entry.rows.push({
      leagueId: r.league_id,
      name: leagues.get(r.league_id) ?? 'Compétition',
      matches,
      goals: r.goals ?? 0,
      assists: r.assists ?? 0,
      rating: r.avg_rating ?? null,
    });
    bySeason.set(label, entry);
  }

  return [...bySeason.values()]
    .sort((a, b) => a.year - b.year || a.label.localeCompare(b.label))
    .map(({ clubs, ...entry }) => ({
      ...entry,
      club: [...clubs].sort((a, b) => b[1] - a[1]).map(([id]) => teams.get(id)?.name).filter(Boolean).join(', '),
      rows: entry.rows.sort((a, b) => b.matches - a.matches),
    }));
}

const YOUTH = /\b(U1\d|U2\d|Youth|Academy|Juvenil|Primavera)\b|\s(II|B)$/i;

/**
 * Transferts du plus récent au plus ancien. BSD ne signale pas les prêts : un
 * aller sans indemnité suivi d'un retour en fin de saison (30/06 ou 31/12) en est un.
 */
export function normalizeTransfers(list) {
  const moves = [...(list ?? [])].sort((a, b) => String(b.transfer_date).localeCompare(String(a.transfer_date)));
  const hidden = new Set();
  const loans = new Set();
  moves.forEach((back, i) => {
    if (back.fee_eur > 0 || !/-(06-30|12-31)$/.test(String(back.transfer_date))) return;
    const out = moves.slice(i + 1).find(m =>
      m.from_team_id === back.to_team_id && m.to_team_id === back.from_team_id && !(m.fee_eur > 0)
      && new Date(back.transfer_date) - new Date(m.transfer_date) <= 400 * 24 * HOUR);
    if (out) {
      loans.add(out);
      hidden.add(back);
    }
  });

  return moves.filter(m => !hidden.has(m)).map((m) => {
    let kind = 'unknown';
    if (loans.has(m)) kind = 'loan';
    else if (m.fee_eur > 0) kind = 'fee';
    else if (YOUTH.test(m.from_team_name ?? '') && String(m.from_team_name).startsWith(m.to_team_name)) kind = 'youth';
    else if (/free|libre/i.test(m.fee_description ?? '')) kind = 'free';
    return {
      date: m.transfer_date,
      from: m.from_team_name ?? '',
      to: m.to_team_name ?? '',
      toId: m.to_team_id ?? null,
      fee: kind === 'fee' ? m.fee_eur : null,
      kind,
    };
  });
}

export function normalizeProfile(p, today = new Date()) {
  return {
    id: p.id,
    name: p.name ?? p.short_name ?? '',
    position: normalizePosition(p.position),
    number: p.jersey_number ?? null,
    nationality: p.nationality ?? null,
    age: ageFromBirth(p.date_of_birth, today),
    birthDate: p.date_of_birth ?? null,
    heightCm: p.height_cm ?? null,
    foot: { R: 'droit', L: 'gauche', B: 'deux pieds' }[p.preferred_foot] ?? null,
    club: p.current_team ? { id: p.current_team.id, name: p.current_team.name ?? '' } : null,
    marketValue: p.market_value_eur ?? null,
    availability: p.availability ?? 'available',
    injury: p.injury_type || null,
    returnDate: p.injury_expected_return ?? null,
  };
}

/** Un match récent vu du côté du joueur. */
export function recentMatch(stat, event) {
  const isHome = Number(event.home.id) === Number(stat.team_id);
  const gf = isHome ? event.home.score : event.away.score;
  const ga = isHome ? event.away.score : event.home.score;
  return {
    date: event.date,
    leagueId: event.leagueId,
    isHome,
    opponent: (isHome ? event.away : event.home).name,
    homeScore: event.home.score,
    awayScore: event.away.score,
    result: gf == null || ga == null ? null : gf > ga ? 'V' : gf < ga ? 'D' : 'N',
    minutes: stat.minutes_played ?? 0,
    goals: stat.goals ?? 0,
    assists: stat.goal_assist ?? 0,
    rating: stat.rating ?? null,
  };
}

/* ---------- Chargements mis en cache ---------- */

function getTeam(id) {
  return cache.get(`team:${id}`, 24 * HOUR, () => get(`/api/v2/teams/${id}/`));
}

/** Noms de toutes les compétitions en un seul appel, partagé par toutes les fiches. */
function getLeagueNames() {
  return cache.get('league-names', 24 * HOUR, async () => {
    const data = await get('/api/v2/leagues/', { limit: 200 });
    return new Map(extractResults(data ?? {}).map(l => [l.id, l.name]));
  });
}

async function getLeagueName(id) {
  const names = await getLeagueNames().catch(() => new Map());
  return names.get(id)
    ?? cache.get(`league-name:${id}`, 24 * HOUR, async () => (await get(`/api/v2/leagues/${id}/`))?.name ?? null);
}

function getLeagueSeasons(id) {
  return cache.get(`league-seasons:${id}`, 24 * HOUR, async () => {
    const data = await get(`/api/v2/leagues/${id}/seasons/`);
    return data?.seasons ?? extractResults(data ?? {});
  });
}

async function loadCareer(playerId) {
  const data = await get(`/api/v2/players/${playerId}/career/`);
  const rows = data?.seasons ?? [];
  const leagueIds = [...new Set(rows.map(r => r.league_id))];
  const teamIds = [...new Set(rows.map(r => r.team_id))];
  const [names, seasonLists, teamList] = await Promise.all([
    Promise.all(leagueIds.map(getLeagueName)),
    Promise.all(leagueIds.map(getLeagueSeasons)),
    Promise.all(teamIds.map(getTeam)),
  ]);
  const seasons = new Map(seasonLists.flat().map(s => [s.id, s]));
  const leagues = new Map(leagueIds.map((id, i) => [id, names[i]]));
  const teams = new Map(teamIds.map((id, i) => [id, teamList[i]]));
  return {
    seasons: buildCareer(rows, seasons, leagues, teams),
    totalMatches: rows.reduce((sum, r) => sum + (r.matches ?? 0), 0),
  };
}

/**
 * Matchs correspondant aux stats d'un joueur. Le calendrier de son équipe les donne
 * en un appel ; les autres (saison passée, match pas encore fini) sont lus un par un.
 */
async function loadPlayedEvents(played) {
  const byTeam = new Map();
  for (const s of played) byTeam.set(s.team_id, (byTeam.get(s.team_id) ?? 0) + 1);
  const teamIds = [...byTeam].filter(([id, n]) => id != null && n > 1).map(([id]) => id);
  const lists = await Promise.all(teamIds.map(id => limit(() => getTeamEvents(id)).catch(() => [])));
  const known = new Map(lists.flat().filter(e => e.phase === 'finished').map(e => [e.id, e]));
  return Promise.all(played.map(s => known.get(s.event_id) ?? limit(() => getEventDetail(s.event_id))));
}

async function loadRecent(playerId) {
  // Marge : les remplaçants restés sur le banc figurent avec 0 minute.
  const data = await get(`/api/v2/players/${playerId}/stats/`, { limit: 20 });
  const played = extractResults(data ?? {}).filter(s => s.minutes_played > 0).slice(0, RECENT_MATCHES);
  const events = await loadPlayedEvents(played);
  const matches = played.flatMap((s, i) => (events[i] ? [recentMatch(s, events[i])] : []));
  const leagueIds = [...new Set(matches.map(m => m.leagueId).filter(Boolean))];
  const names = await Promise.all(leagueIds.map(id => getLeagueName(id).catch(() => null)));
  const byId = new Map(leagueIds.map((id, i) => [id, names[i]]));
  return matches.map(m => ({ ...m, competition: byId.get(m.leagueId) ?? null }));
}

/** Une section en échec n'empêche pas d'afficher le reste (vaut alors null). */
const orNull = (promise) => promise.catch((err) => {
  console.warn('[football] section joueur indisponible :', err?.message);
  return null;
});

/**
 * Identité et transferts : deux appels rapides, affichés sans attendre le reste.
 * Ils passent hors file pour ne pas patienter derrière la carrière d'un autre joueur.
 */
export function getPlayerProfile(playerId) {
  const ttl = (v) => (v && !v.transfers ? MIN : 30 * MIN);
  return cache.get(`profile:${playerId}`, ttl, async () => {
    const [profile, transfers] = await Promise.all([
      bsdGet(`/api/v2/players/${playerId}/`),
      orNull(bsdGet(`/api/v2/players/${playerId}/transfers/`).then(d => normalizeTransfers(d?.transfers))),
    ]);
    return profile ? { player: normalizeProfile(profile), transfers } : null;
  });
}

export function getPlayerCareer(playerId) {
  return cache.get(`career:${playerId}`, 30 * MIN, () => loadCareer(playerId));
}

export function getPlayerRecent(playerId) {
  return cache.get(`recent:${playerId}`, 30 * MIN, () => loadRecent(playerId));
}
