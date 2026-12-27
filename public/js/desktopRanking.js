/**
 * Écran Classement sur grand écran (« Général » et « Par championnat ») : toi face à un joueur à
 * l'affiche, tout le groupe dessous, puis ta place au fil des journées ; la course en ultrawide.
 */
import { escapeHtml, compLogoHtml } from './api.js';
import { inkOn } from './clubColors.js';
import { COLON, fitDeskNames, groupRaceHtml, memberColor } from './desktopMatches.js';
import { pickRival, placeSteps } from './rankingData.js';

/** Corail de la marque : la couleur du joueur connecté, comme dans la course du groupe. */
const MY_COLOR = '#FF4F6E';

/** Joueur choisi à l'affiche, gardé d'un onglet à l'autre. */
const rivals = new Map();

const place = n => `${n}<sup>${Number(n) === 1 ? 'er' : 'e'}</sup>`;
const points = n => `${n} point${Math.abs(n) > 1 ? 's' : ''}`;
const firstName = name => String(name ?? '').trim().split(/\s+/)[0] || 'Joueur';
const decimal = (n, digits = 0) => Number(n ?? 0).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: 2 });

/**
 * @param ctx.rows     classement (au moins deux joueurs), du premier au dernier
 * @param ctx.history  places après chaque journée, ou null
 * @param ctx.comps    championnats à proposer au-dessus de l'affiche, ou null pour « Général »
 * @param ctx.tools    { deltaHtml, deltas, onComp, onDuel }
 */
export function createRankingDesk({ el, state, rows, history, comps = null, comp = null, tools }) {
  const groupId = state.group.id;
  const mine = rows.find(r => Number(r.userId) === Number(state.user?.id));
  /** Compte hors classement : le premier prend la place de gauche. */
  const left = mine ?? rows[0];
  const isLeft = r => r === left;
  const nameOf = r => (r === mine ? 'Toi' : firstName(r.displayName));
  const rival = () => pickRival(rows, left, rivals.get(groupId));

  function halfHtml(r, side) {
    const bonus = [
      r.xiPoints ? `Mon 11 +${r.xiPoints}` : '',
      r.specialPoints ? `Vainqueur +${r.specialPoints}` : '',
    ].filter(Boolean).join(', ');
    return `<div class="desk-half is-${side}"><span class="rank-big">${place(r.rank)}</span>
      <span class="desk-name" title="${escapeHtml(r.displayName)}">${escapeHtml(nameOf(r))}</span>
      ${bonus ? `<span class="desk-place">${bonus}</span>` : ''}</div>`;
  }

  function gapText(a, b) {
    const d = b.totalPoints - a.totalPoints;
    if (!d) return 'Égalité';
    if (a !== mine) return `${points(Math.abs(d))} d'écart`;
    return d > 0 ? `${points(d)} à rattraper` : `${points(-d)} d'avance`;
  }

  function drawPoster() {
    const [a, b] = [left, rival()];
    const [home, away] = [a === mine ? MY_COLOR : memberColor(a), memberColor(b)];
    const line = (label, x, y, { suffix = '', digits = 0 } = {}) => `<b class="${x < y ? 'is-low' : ''}">${decimal(x, digits)}${suffix}</b><span>${label}</span><b class="${y < x ? 'is-low' : ''}">${decimal(y, digits)}${suffix}</b>`;
    const poster = el.querySelector('.desk-poster');
    poster.setAttribute('style', `--home:${home};--home-ink:${inkOn(home)};--away:${away};--away-ink:${inkOn(away)}`);
    poster.innerHTML = `${halfHtml(a, 'home')}
      <div class="desk-slab rank-slab">
        <p class="desk-day">${gapText(a, b)}</p>
        <div class="desk-score" role="img" aria-label="${escapeHtml(`${nameOf(a)} ${points(a.totalPoints)}, ${nameOf(b)} ${points(b.totalPoints)}`)}">${a.totalPoints}${COLON}${b.totalPoints}</div>
        <div class="rank-compare">
          ${line('Scores exacts', a.exactCount, b.exactCount)}
          ${line('Points par match', a.avgPerMatch, b.avgPerMatch, { digits: 2 })}
          ${line('Bons résultats', a.precision, b.precision, { suffix: ' %' })}
        </div>
        <button type="button" class="desk-link" data-rank-duel>Voir le duel complet</button>
      </div>
      ${halfHtml(b, 'away')}`;
    fitDeskNames(el);
  }

  function drawMates() {
    const chosen = rival();
    const box = el.querySelector('.rank-mates');
    const { scrollLeft } = box;
    box.innerHTML = rows.map((r) => {
      const color = r === mine ? MY_COLOR : memberColor(r);
      return `<button type="button" class="rank-mate${isLeft(r) ? ' is-me' : ''}" data-rank-rival="${Number(r.userId)}" style="--c:${color};--c-ink:${inkOn(color)}"
        ${isLeft(r) ? 'disabled' : `aria-pressed="${r === chosen}"`} title="${escapeHtml(r.displayName)}">
        <b>${r.rank}</b><span class="rank-mate-name">${escapeHtml(nameOf(r))}</span>${tools.deltaHtml(tools.deltas?.get(Number(r.userId)) || null)}<b class="rank-mate-pts">${r.totalPoints}</b>
      </button>`;
    }).join('');
    box.scrollLeft = scrollLeft;
  }

  function drawSeason() {
    const steps = placeSteps(history, left.userId);
    const box = el.querySelector('.rank-season');
    box.hidden = steps.length < 2;
    if (box.hidden) return;
    const max = Math.max(2, rows.length);
    box.innerHTML = `<h3>${left === mine ? 'Ta place' : `La place de ${escapeHtml(nameOf(left))}`} au fil des journées</h3>
      <ol>${steps.map(s => `<li style="--level:${(s.rank - 1) / (max - 1)}"><b>${place(s.rank)}</b><small>${escapeHtml(s.label)}</small></li>`).join('')}</ol>`;
  }

  function drawRace() {
    const track = el.querySelector('.desk-track');
    if (track.clientWidth) track.innerHTML = groupRaceHtml(rows, state.user?.id, track.clientWidth);
  }

  function onClick(e) {
    const mate = e.target.closest('[data-rank-rival]');
    if (mate) {
      const id = Number(mate.dataset.rankRival);
      rivals.set(groupId, id);
      drawPoster();
      el.querySelectorAll('[data-rank-rival][aria-pressed]').forEach(n => n.setAttribute('aria-pressed', Number(n.dataset.rankRival) === id));
      return;
    }
    const pill = e.target.closest('[data-standings-comp]');
    if (pill) { tools.onComp(pill.dataset.standingsComp); return; }
    if (e.target.closest('[data-rank-duel]')) tools.onDuel(left.userId, rival().userId);
  }

  el.classList.add('desk', 'is-rank');
  el.innerHTML = `${comps ? `<div class="rank-comps" role="group" aria-label="Championnat">${comps.map(c => `<button type="button" data-standings-comp="${c.id}" aria-pressed="${c === comp}">
      ${compLogoHtml(c, 'comp-pill-logo')} ${escapeHtml(c.nom)}</button>`).join('')}</div>` : ''}
    <section class="desk-poster" aria-label="Face à face${comp ? `, ${escapeHtml(comp.nom)}` : ''}"></section>
    <div class="rank-mates" role="group" aria-label="Joueurs du groupe : choisir l'adversaire à l'affiche"></div>
    <section class="rank-season"></section>
    <section class="desk-race"><h3>La course du groupe</h3><div class="desk-track"></div></section>`;
  el.addEventListener('click', onClick);
  drawPoster();
  drawMates();
  drawSeason();
  drawRace();
  el.querySelector('.rank-mate[aria-pressed="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });

  const resizeObserver = new ResizeObserver(() => requestAnimationFrame(() => {
    if (!el.isConnected) return;
    fitDeskNames(el);
    drawRace();
  }));
  resizeObserver.observe(el);
  document.fonts?.ready.then(() => { if (el.isConnected) fitDeskNames(el); });

  return {
    destroy() {
      el.classList.remove('desk', 'is-rank');
      el.removeEventListener('click', onClick);
      resizeObserver.disconnect();
    },
  };
}
