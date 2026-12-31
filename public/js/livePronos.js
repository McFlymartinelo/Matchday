/**
 * Pronos du groupe sous la carte d'un match en direct (téléphone et tablette) :
 * une ligne à toucher, puis la liste des joueurs, reclassée à chaque but.
 */
import { matches, escapeHtml } from './api.js';
import { renderAvatarHtml } from './avatars.js';
import { provisionalPoints } from './desktopMatches.js';

const COLON = '<span class="score-colon" aria-hidden="true">:</span>';
const MOVE_MS = 420;

/** Un prono ne change plus après le coup d'envoi : une seule demande par match. */
const loaded = new Map();
/** Matchs dépliés : le choix survit au rafraîchissement des cartes. */
const opened = new Set();
const keyOf = (groupId, matchId) => `${groupId}:${Number(matchId)}`;

/** Joueurs classés selon le score actuel ([domicile, extérieur], ou null s'il est inconnu). */
export function livePronoRows(predictions, score, scoring, userId) {
  return predictions
    .filter(p => p.home_score != null && p.away_score != null)
    .map((p) => {
      const mine = Number(p.user_id) === Number(userId);
      return {
        id: Number(p.user_id), mine, name: mine ? 'Toi' : p.display_name, displayName: p.display_name, avatar: p.avatar,
        home: Number(p.home_score), away: Number(p.away_score),
        points: score ? provisionalPoints(p, score[0], score[1], scoring) : null,
      };
    })
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.name.localeCompare(b.name, 'fr'));
}

export function livePronoCount(rows) {
  if (!rows.length || rows[0].points == null) return '';
  const scored = rows.filter(r => r.points > 0).length;
  return scored ? `${scored} avec des points` : 'Aucun point';
}

/** Emplacement vide, rempli par `drawLivePronos`. */
export function livePronosHtml(matchId) {
  const id = Number(matchId);
  return `<button type="button" class="live-pronos-toggle" data-live-pronos aria-expanded="false" aria-controls="live-pronos-${id}">Pronos du groupe
      <span data-live-pronos-count></span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="live-pronos" id="live-pronos-${id}" data-live-pronos-list hidden></div>`;
}

function rowHtml(r) {
  const points = r.points == null ? '' : r.points > 0 ? `+${r.points} pt${r.points > 1 ? 's' : ''}` : '0 pt';
  return `<li data-user="${r.id}"${r.mine ? ' class="is-me"' : ''}>
    <span class="prono-avatar" aria-hidden="true">${renderAvatarHtml(r.avatar, r.displayName, undefined, 'sm')}</span>
    <span class="live-pronos-name">${escapeHtml(r.name)}</span>
    <b class="live-pronos-score">${r.home}${COLON}${r.away}</b>
    <span class="live-pronos-pts${r.points > 0 ? ' is-scored' : ''}">${points}</span>
  </li>`;
}

/** Le score lu est celui affiché : les points ne contredisent jamais la carte, quel que soit le relevé. */
function shownScore(card) {
  const found = /(\d+)\D+(\d+)/.exec(card.querySelector('[data-live-score]')?.textContent ?? '');
  return found ? [Number(found[1]), Number(found[2])] : null;
}

/** L'animation d'un but s'arrête au-dessus de la liste (voir `.live-fx`). */
function setListHeight(card, list) {
  card.style.setProperty('--live-pronos-h', `${list.offsetHeight}px`);
}

function drawCard(card, state) {
  const toggle = card.querySelector('[data-live-pronos]');
  const list = card.querySelector('[data-live-pronos-list]');
  if (!toggle || !list) return;
  const key = keyOf(state.group.id, card.dataset.match);
  const data = loaded.get(key);
  const isOpen = opened.has(key);
  toggle.setAttribute('aria-expanded', String(isOpen));
  list.hidden = !isOpen;
  card.classList.toggle('pronos-open', isOpen);

  if (!data?.predictions) {
    toggle.querySelector('[data-live-pronos-count]').textContent = '';
    list.innerHTML = `<p>${data?.failed ? 'Pronos indisponibles pour le moment.' : 'Chargement…'}</p>`;
    return;
  }

  const rows = livePronoRows(data.predictions, shownScore(card), data.scoring, state.user?.id);
  toggle.querySelector('[data-live-pronos-count]').textContent = rows.length ? livePronoCount(rows) : 'Aucun prono';
  const html = rows.length ? `<ul>${rows.map(rowHtml).join('')}</ul>` : '<p>Personne n’a posé de prono.</p>';
  // Rien de neuf : ne pas couper un déplacement en cours.
  if (list.dataset.drawn === html) { setListHeight(card, list); return; }
  const before = new Map([...list.querySelectorAll('[data-user]')].map(n => [n.dataset.user, n.offsetTop]));
  list.innerHTML = html;
  list.dataset.drawn = html;
  setListHeight(card, list);
  if (!isOpen || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const node of list.querySelectorAll('[data-user]')) {
    const move = (before.get(node.dataset.user) ?? node.offsetTop) - node.offsetTop;
    if (move) node.animate([{ transform: `translateY(${move}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

async function loadCard(card, state) {
  const { id: groupId } = state.group;
  const matchId = Number(card.dataset.match);
  const key = keyOf(groupId, matchId);
  const known = loaded.get(key);
  if (known && !known.failed) return;
  loaded.set(key, {});
  try {
    const { predictions, scoring } = await matches.groupPredictions(groupId, matchId);
    loaded.set(key, { predictions, scoring });
  } catch {
    loaded.set(key, { failed: true }); // nouvel essai au prochain relevé
  }
  // La carte a pu être redessinée pendant l'attente.
  if (Number(state.group?.id) !== Number(groupId)) return;
  document.querySelectorAll(`.match-card-live[data-match="${matchId}"]`).forEach(c => drawCard(c, state));
}

/** À rappeler après chaque rendu des cartes et chaque changement de score. */
export function drawLivePronos(root, state) {
  if (!state?.group) return;
  for (const card of root.querySelectorAll('.match-card-live[data-match]')) {
    const toggle = card.querySelector('[data-live-pronos]');
    if (!toggle) continue;
    toggle.onclick = () => {
      const key = keyOf(state.group.id, card.dataset.match);
      if (!opened.delete(key)) opened.add(key);
      loadCard(card, state);
      drawCard(card, state);
    };
    loadCard(card, state);
    drawCard(card, state);
  }
}

export function resetLivePronos() {
  loaded.clear();
  opened.clear();
}
