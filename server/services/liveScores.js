/**
 * Direct BSD à la demande pour la liste des matchs.
 * En prod la sync live met la base à jour ; en préprod (crons désactivés,
 * pas de BSD_API_TOKEN) on superpose le flux /events/live/ avec BSD_READ_TOKEN
 * pour afficher le score et la minute sans écrire en base.
 */
import { createTtlCache } from '../lib/ttlCache.js';
import { normalizeEvent, extractResults } from './bsd.js';
import { applyVenueOverride } from '../lib/matchOverrides.js';
import { bsdGet } from './footballInfo.js';

const SNAPSHOT_TTL_MS = Math.max(5000, Number(process.env.LIVE_SNAPSHOT_TTL_MS) || 15000);
const SNAPSHOT_WAIT_MS = Math.max(100, Number(process.env.LIVE_SNAPSHOT_WAIT_MS) || 900);

const cache = createTtlCache({ maxEntries: 200 });

const CLOSED_STATUSES = new Set(['finished', 'FT', 'ended', 'postponed', 'cancelled', 'canceled']);
const LIVE_STATUSES = new Set(['live', 'inprogress', 'halftime', 'extra_time', 'penalties']);
/** Au-delà, un match encore « à venir » en base est forcément commencé ou fini. */
const OVERDUE_MS = 3 * 3600_000;
const OVERDUE_WINDOW_MS = 3 * 86400_000;

export function normalizeLiveSnapshot(data) {
  const map = new Map();
  for (const event of extractResults(data ?? {})) {
    const id = Number(event?.id);
    if (!id) continue;
    map.set(id, liveFields(event));
  }
  return map;
}

function liveFields(event) {
  const norm = applyVenueOverride(normalizeEvent(event, 0));
  return {
    status: norm.status,
    home_score: norm.home_score ?? null,
    away_score: norm.away_score ?? null,
    live_minute: norm.live_minute ?? null,
    live_period: norm.live_period ?? null,
    home_score_ht: norm.home_score_ht ?? null,
    away_score_ht: norm.away_score_ht ?? null,
  };
}

/** Match que le flux live ne couvre plus : resté « en direct », ou coup d'envoi dépassé. */
function isStale(row, now) {
  if (CLOSED_STATUSES.has(row.status)) return false;
  if (LIVE_STATUSES.has(row.status)) return true;
  const age = now - new Date(row.kickoff_at).getTime();
  return age > OVERDUE_MS && age < OVERDUE_WINDOW_MS;
}

function loadEvent(eventId) {
  const ttl = (value) => (CLOSED_STATUSES.has(value?.status) ? 3600_000 : 60_000);
  return cache.get(`event:${eventId}`, ttl, async () => {
    const event = await bsdGet(`/api/v2/events/${eventId}/`);
    return event ? liveFields(event) : null;
  });
}

/**
 * Le flux /events/live/ retire les matchs terminés : leur score final se lit
 * sur la fiche de l'événement. Renvoie une Map bsd_event_id → champs live.
 */
export async function resolveStaleMatches(rows, snapshot) {
  const now = Date.now();
  const ids = rows
    .filter((row) => {
      const id = Number(row?.bsd_event_id);
      return id > 0 && !snapshot.has(id) && isStale(row, now);
    })
    .map((row) => Number(row.bsd_event_id));
  const resolved = new Map();
  await Promise.all(ids.map(async (id) => {
    const fields = await loadEvent(id).catch(() => null);
    // « scheduled » n'apporte rien et effacerait ce que la base sait déjà.
    if (fields && fields.status !== 'scheduled') resolved.set(id, fields);
  }));
  return resolved;
}

function loadLiveSnapshot() {
  return cache.get('live', SNAPSHOT_TTL_MS, async () => (
    normalizeLiveSnapshot(await bsdGet('/api/v2/events/live/'))
  ));
}

/** Résultat de la promesse, ou null si elle échoue ou dépasse le délai. */
export async function withDeadline(promise, waitMs) {
  const pending = promise.catch(() => null);
  if (!waitMs) return pending;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  try {
    return await Promise.race([pending, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Snapshot live, ou null si BSD ne répond pas dans le délai imparti. */
export function getLiveSnapshot(waitMs = SNAPSHOT_WAIT_MS) {
  return withDeadline(loadLiveSnapshot(), waitMs);
}

export async function overlayLiveMatches(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const snapshot = await getLiveSnapshot();
  if (!snapshot) return rows;
  const resolved = await withDeadline(resolveStaleMatches(rows, snapshot), SNAPSHOT_WAIT_MS);

  let changed = false;
  const out = rows.map((row) => {
    const eventId = row?.bsd_event_id != null ? Number(row.bsd_event_id) : null;
    if (!eventId) return row;
    const live = snapshot.get(eventId) ?? resolved?.get(eventId);
    if (!live) return row;
    changed = true;
    return { ...row, ...live };
  });
  return changed ? out : rows;
}

export async function overlayLiveMatch(row) {
  if (!row) return row;
  const [out] = await overlayLiveMatches([row]);
  return out;
}

export function clearLiveSnapshotCache() {
  cache.clear();
}
