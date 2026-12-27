/**
 * Pastille de l'onglet Chat : messages des autres arrivés depuis la dernière lecture.
 * Le dernier message lu est gardé sur l'appareil, par joueur et par groupe.
 */
import { api } from './api.js';

const POLL_MS = 30_000;
const SEEN_KEY = 'matchday_chat_seen';

let ctx = null;
let shownKey = null;
let count = 0;
/** Une réponse demandée avant une lecture du chat est périmée. */
let version = 0;

const keyOf = (userId, groupId) => (userId && groupId ? `${userId}:${groupId}` : null);

function readSeen() {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY)) ?? {}; } catch { return {}; }
}

function writeSeen(key, id) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify({ ...readSeen(), [key]: id })); } catch { /* stockage refusé */ }
}

export function badgeText(n) {
  return n > 9 ? '9+' : String(n);
}

/** Ce que la réponse du serveur change : nombre à montrer, et repère de lecture à enregistrer (ou null). */
export function readUnread(seen, { count: n, lastId }) {
  // Premier passage sur cet appareil, ou base repartie de plus bas : on part d'ici, sans pastille.
  if (seen == null || lastId < seen) return { count: 0, seen: lastId };
  return { count: n, seen: null };
}

const currentKey = () => keyOf(ctx?.getUserId(), ctx?.getGroupId());

function paint() {
  const badge = document.querySelector('[data-chat-badge]');
  if (!badge) return;
  // Sur l'écran Chat, la conversation elle-même signale les nouveaux messages.
  const n = shownKey === currentKey() && !ctx.isChatOpen() ? count : 0;
  badge.hidden = !n;
  badge.firstElementChild.textContent = n ? badgeText(n) : '';
  badge.lastElementChild.textContent = n ? `, ${n} message${n > 1 ? 's' : ''} non lu${n > 1 ? 's' : ''}` : '';
}

async function check() {
  const key = currentKey();
  if (!key) return;
  const asked = ++version;
  const seen = readSeen()[key];
  const res = await api(`/groups/${ctx.getGroupId()}/chat/unread${seen == null ? '' : `?after=${Number(seen)}`}`);
  if (asked !== version || key !== currentKey()) return;
  const next = readUnread(seen, res);
  if (next.seen != null) writeSeen(key, next.seen);
  shownKey = key;
  count = next.count;
  paint();
}

const checkQuietly = () => check().catch(() => {}); // réseau coupé : on garde la pastille

/** Conversation lue jusqu'à ce message. */
export function markChatSeen(userId, groupId, lastId) {
  const key = keyOf(userId, groupId);
  if (!key || !lastId || readSeen()[key] >= lastId) return;
  writeSeen(key, lastId);
  if (key !== currentKey()) return;
  version += 1;
  shownKey = key;
  count = 0;
  paint();
}

/** À rappeler après chaque rendu de la barre de navigation. */
export function refreshChatBadge() {
  if (!ctx) return;
  paint();
  if (currentKey() !== shownKey) checkQuietly();
}

/** @param next { getUserId, getGroupId, isChatOpen } */
export function startChatUnread(next) {
  ctx = next;
  setInterval(() => { if (!document.hidden) checkQuietly(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkQuietly(); });
  // Chat lu dans un autre onglet du navigateur.
  window.addEventListener('storage', (e) => { if (e.key === SEEN_KEY) checkQuietly(); });
  refreshChatBadge();
}
