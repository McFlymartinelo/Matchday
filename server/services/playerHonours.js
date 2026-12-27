/**
 * Palmarès des joueurs : BSD n'en a pas, on le lit donc sur Wikipédia et on le garde
 * en base une semaine. La date de naissance donnée par BSD désigne la bonne page,
 * même pour des homonymes.
 */
import { get, run } from '../db/connection.js';
import { createTtlCache } from '../lib/ttlCache.js';
import { birthDate, parseHonours } from '../lib/playerHonours.js';
import { createLimiter, getPlayerProfile } from './playerInfo.js';

const API = 'https://en.wikipedia.org/w/api.php';
const MIN = 60_000;
const WEEK = 7 * 24 * 60 * MIN;
const TIMEOUT_MS = 10_000;
/** À augmenter quand la lecture des pages change : les palmarès gardés sont alors relus. */
const VERSION = 2;

const cache = createTtlCache({ maxEntries: 500 });
// Wikipédia limite les rafales : une page à la fois.
const limit = createLimiter(1);
/** Après un refus (429), on n'insiste pas avant le délai demandé. */
let pausedUntil = 0;

async function wiki(params) {
  if (Date.now() < pausedUntil) throw new Error('Wikipédia en pause (429)');
  const url = `${API}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'revisions', rvprop: 'content', rvslots: 'main', ...params })}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'football-app/1.0' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429) pausedUntil = Date.now() + Math.min(Number(res.headers.get('retry-after')) || 30, 600) * 1000;
  if (!res.ok) throw new Error(`Wikipédia ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(`Wikipédia : ${data.error.code}`);
  return (data.query?.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map(p => ({ id: p.pageid, title: p.title, text: p.revisions?.[0]?.slots?.main?.content ?? '' }));
}

/** Page du joueur : celle dont l'encadré porte sa date de naissance. */
async function findPage(name, born) {
  // Le plus souvent la page porte le nom du joueur : une seule requête suffit.
  const [direct] = await wiki({ titles: name, redirects: '1' });
  if (direct && birthDate(direct.text) === born) return direct;
  // Le début des pages suffit pour comparer les dates ; on ne lit en entier que la bonne.
  const candidates = await wiki({ generator: 'search', gsrsearch: `${name} footballer`, gsrlimit: '8', rvsection: '0' });
  const match = candidates.find(p => birthDate(p.text) === born);
  return match ? (await wiki({ pageids: String(match.id) }))[0] ?? null : null;
}

async function loadHonours(playerId) {
  const saved = await get('SELECT honours, fetched_at FROM player_honours WHERE bsd_player_id = ?', [playerId]);
  const kept = saved ? JSON.parse(saved.honours) : null;
  if (kept?.version === VERSION && Date.now() - saved.fetched_at < WEEK) return kept.data;

  const profile = await getPlayerProfile(playerId);
  const { name, birthDate: born } = profile?.player ?? {};
  if (!name || !born) return null;
  let data;
  try {
    const page = await limit(() => findPage(name, born));
    const honours = page && parseHonours(page.text);
    data = honours ? { ...honours, page: page.title } : null;
  } catch (err) {
    // Wikipédia injoignable : mieux vaut un palmarès d'il y a quelques semaines que rien.
    if (kept?.version === VERSION) return kept.data;
    throw err;
  }
  await run('INSERT OR REPLACE INTO player_honours (bsd_player_id, honours, fetched_at) VALUES (?, ?, ?)',
    [playerId, JSON.stringify({ version: VERSION, data }), Date.now()]);
  return data;
}

/** @returns {Promise<null | object>} null quand aucun palmarès n'est connu */
export function getPlayerHonours(playerId) {
  return cache.get(String(playerId), 30 * MIN, () => loadHonours(playerId));
}

/** Pour les tests. */
export const clearPlayerHonoursCache = () => {
  cache.clear();
  pausedUntil = 0;
};
