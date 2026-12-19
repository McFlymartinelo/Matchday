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

const cache = createTtlCache({ maxEntries: 4 });

export function normalizeLiveSnapshot(data) {
  const map = new Map();
  for (const event of extractResults(data ?? {})) {
    const id = Number(event?.id);
    if (!id) continue;
    const norm = applyVenueOverride(normalizeEvent(event, 0));
    map.set(id, {
      status: norm.status,
      home_score: norm.home_score ?? null,
      away_score: norm.away_score ?? null,
      live_minute: norm.live_minute ?? null,
      live_period: norm.live_period ?? null,
      home_score_ht: norm.home_score_ht ?? null,
      away_score_ht: norm.away_score_ht ?? null,
    });
  }
  return map;
}

function loadLiveSnapshot() {
  return cache.get('live', SNAPSHOT_TTL_MS, async () => (
    normalizeLiveSnapshot(await bsdGet('/api/v2/events/live/'))
  ));
}

/** Snapshot live, ou null si BSD ne répond pas dans le délai imparti. */
export async function getLiveSnapshot(waitMs = SNAPSHOT_WAIT_MS) {
  const pending = loadLiveSnapshot().catch(() => null);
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

export async function overlayLiveMatches(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const snapshot = await getLiveSnapshot();
  if (!snapshot?.size) return rows;

  let changed = false;
  const out = rows.map((row) => {
    const eventId = row?.bsd_event_id != null ? Number(row.bsd_event_id) : null;
    if (!eventId) return row;
    const live = snapshot.get(eventId);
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
