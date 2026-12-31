/**
 * Veille du direct, commune à toute l'app : anime la carte du match quand il se passe
 * quelque chose, ou affiche un bandeau si cette carte n'est pas sous les yeux.
 */
import { matches, teamCrest, displayTeamName, escapeHtml } from './api.js';
import { footballPagesDepth } from './footballPages.js';
import { matchMoment, momentTexts, pronoNow } from './liveMoments.js';

const LIVE_POLL_MS = 30_000;
const IDLE_POLL_MS = 120_000;
/** App restée en veille plus longtemps : on reprend sans rejouer ce qui a été manqué. */
const MISSED_MS = 150_000;
const MARK_MS = 2 * 60_000;
const FX_MS = 2700;
const BANNER_MS = 5000;

let ctx = null;
let groupId = null;
let lastPollAt = 0;
let lastTryAt = 0;
let pending = null;
let board = new Map();
const marks = new Map();
const cancelledAt = new Map();
const listeners = new Set();
const bannerQueue = [];
let bannerTimer = null;

/** @param next { getGroupId, onOpen(matchId) } */
export function startLiveWatch(next) {
  if (ctx) return;
  ctx = next;
  setInterval(() => {
    if (document.hidden) return;
    const every = [...board.values()].some(m => m.live) ? LIVE_POLL_MS : IDLE_POLL_MS;
    if (ctx.getGroupId() !== groupId || Date.now() - lastTryAt >= every - 1000) checkLive();
  }, 10_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkLive(); });
  checkLive();
}

/** Appelé après chaque relevé, avec la liste des matchs du moment. */
export function onLiveUpdate(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function checkLive() {
  pending ??= poll().catch(() => {}).finally(() => { pending = null; });
  return pending;
}

async function poll() {
  const id = ctx?.getGroupId();
  if (!id) return;
  lastTryAt = Date.now();
  const res = await matches.live(id);
  if (ctx.getGroupId() !== id) return;
  const now = Date.now();
  const replay = groupId === id && now - lastPollAt < MISSED_MS;
  if (groupId !== id) { board = new Map(); marks.clear(); cancelledAt.clear(); }
  groupId = id;
  // BSD muet : on garde l'état précédent plutôt que d'inventer un changement.
  if (!res.available) return;
  lastPollAt = now;

  const previous = board;
  board = new Map(res.matches.map(m => [m.id, m]));
  const moments = [];
  for (const m of res.matches) {
    const moment = replay ? matchMoment(previous.get(m.id), m, { now, cancelledAt: cancelledAt.get(m.id) }) : null;
    if (!moment) continue;
    if (moment.type === 'cancelled') cancelledAt.set(m.id, now);
    moments.push({ match: m, moment, texts: momentTexts(moment, m, displayTeamName) });
    marks.set(m.id, { until: now + MARK_MS, moment, texts: moments.at(-1).texts });
  }
  for (const item of moments) announce(item);
  decorateLiveCards();
  for (const listener of listeners) listener(res.matches);
}

function liveCard(matchId) {
  return document.querySelector(`.match-card-live[data-match="${Number(matchId)}"]`);
}

function isInSight(card) {
  if (!card || footballPagesDepth() || document.querySelector('.modal-overlay:not(.hidden)')) return false;
  // Une carte dépliée sur les pronos est haute : c'est le score qui doit être sous les yeux.
  const box = (card.querySelector('.match-top') ?? card).getBoundingClientRect();
  const middle = box.top + box.height / 2;
  return box.height > 0 && middle > 60 && middle < window.innerHeight - 60;
}

function announce({ match, moment, texts }) {
  const card = liveCard(match.id);
  if (isInSight(card)) playOnCard(card, match, moment, texts);
  else queueBanner({ match, moment, texts });
}

function digitHtml(value, rolls) {
  return `<span class="live-digit${rolls ? ' is-rolling' : ''}">${Number(value)}</span>`;
}

function playOnCard(card, match, moment, texts) {
  const score = card.querySelector('[data-live-score]');
  if (score && ['goal', 'cancelled'].includes(moment.type)) {
    score.innerHTML = `${digitHtml(match.home.score, moment.side === 'home')}<span class="score-colon" aria-hidden="true">:</span>${digitHtml(match.away.score, moment.side === 'away')}`;
    score.setAttribute('aria-label', `Score en direct ${match.home.score} à ${match.away.score}`);
  }
  card.querySelector('.live-fx')?.remove();
  const team = match[moment.side];
  const fx = document.createElement('div');
  fx.className = `live-fx${texts.dim ? ' is-dim' : ''}`;
  fx.setAttribute('role', 'status');
  fx.innerHTML = `<i></i><i></i><div class="live-fx-body">${teamCrest(displayTeamName(team.name), match.code, team.teamId)}
    <div><b class="${texts.style ? `is-${texts.style}` : ''}">${escapeHtml(texts.head)}</b><span>${escapeHtml(texts.sub)}</span></div></div>`;
  card.append(fx);
  card.classList.add('has-fx');
  setTimeout(() => {
    fx.remove();
    if (!card.querySelector('.live-fx')) card.classList.remove('has-fx');
  }, FX_MS);
}

function queueBanner(item) {
  // Un but puis son annulation : seul le dernier état du match compte.
  const same = bannerQueue.findIndex(q => q.match.id === item.match.id);
  if (same >= 0) bannerQueue.splice(same, 1);
  bannerQueue.push(item);
  if (!bannerTimer) showNextBanner();
}

function hideBanner() {
  document.getElementById('live-banner')?.classList.remove('is-on');
}

function showNextBanner() {
  const item = bannerQueue.shift();
  if (!item) { bannerTimer = null; return; }
  const { match, moment, texts } = item;
  let el = document.getElementById('live-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'live-banner';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  const team = match[moment.side];
  const vs = `${displayTeamName(match.home.name)} – ${displayTeamName(match.away.name)}`;
  el.innerHTML = `<button type="button">${teamCrest(displayTeamName(team.name), match.code, team.teamId)}
    <span class="live-banner-text"><strong>${escapeHtml(texts.title)}</strong><span>${escapeHtml([texts.detail, vs].filter(Boolean).join(' · '))}</span></span>
    <b>${match.home.score}:${match.away.score}</b></button>`;
  el.firstElementChild.onclick = () => { hideBanner(); ctx.onOpen(match.id); };
  void el.offsetWidth; // l'entrée se rejoue pour un bandeau créé à l'instant
  el.classList.add('is-on');
  bannerTimer = setTimeout(() => {
    hideBanner();
    bannerTimer = setTimeout(showNextBanner, 400);
  }, BANNER_MS);
}

function scorerHtml(scorer, isNew) {
  const suffix = { penalty: ' (pen.)', own: ' (csc)' }[scorer.kind] ?? '';
  return `<span${isNew ? ' class="is-new"' : ''}>${escapeHtml(`${scorer.player ?? 'Buteur inconnu'} ${scorer.label}${suffix}`)}</span>`;
}

/** Buteurs, effet sur le prono et étiquette « But » : à rappeler après chaque rendu des cartes. */
export function decorateLiveCards(root = document) {
  const now = Date.now();
  for (const card of root.querySelectorAll('.match-card-live[data-match]')) {
    const match = board.get(Number(card.dataset.match));
    if (!match) continue;
    let mark = marks.get(match.id);
    if (mark && mark.until <= now) { marks.delete(match.id); mark = null; }
    const goalSide = mark?.moment.type === 'goal' ? mark.moment.side : null;

    const scorers = card.querySelector('[data-live-scorers]');
    if (scorers) {
      const column = (side) => {
        // Un but retiré du score peut rester un instant dans la liste des buteurs.
        const list = match.scorers.filter(s => s.side === side).slice(0, match[side].score);
        const complete = list.length === match[side].score;
        const lines = list.map((s, i) => scorerHtml(s, goalSide === side && complete && i === list.length - 1));
        const gone = mark?.moment.type === 'cancelled' && mark.moment.side === side && mark.moment.player;
        if (gone) lines.push(`<s>${escapeHtml(`${gone} ${mark.moment.label ?? ''}`.trim())}</s>`);
        return lines.join('');
      };
      const [home, away] = [column('home'), column('away')];
      scorers.innerHTML = `<div>${home}</div><div>${away}</div>`;
      scorers.hidden = !home && !away;
    }

    const verdict = pronoNow(match.prono);
    const nowEl = card.querySelector('[data-live-now]');
    if (nowEl) {
      nowEl.textContent = verdict?.text ?? '';
      nowEl.hidden = !verdict;
      nowEl.classList.toggle('is-good', Boolean(verdict?.good));
      const ht = card.querySelector('[data-live-ht]');
      if (ht && verdict) ht.hidden = true;
    }

    card.classList.toggle('has-goal', Boolean(goalSide));
    const pill = card.querySelector('[data-live-pill]');
    if (pill) {
      pill.classList.toggle('is-goal', Boolean(goalSide) || mark?.moment.type === 'penalty');
      pill.classList.toggle('is-off', Boolean(mark?.texts.dim));
      const label = pill.querySelector('[data-live-pill-text]');
      if (mark && label) label.textContent = mark.texts.pill;
    }
  }
}
