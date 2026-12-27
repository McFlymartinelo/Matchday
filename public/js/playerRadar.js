/**
 * Radar des joueurs : disque de l'onglet « Stats » (un joueur) et toile du
 * face-à-face (deux joueurs du même poste). Notes calculées par le serveur.
 */
import { escapeHtml, displayTeamName, nameInitials, playerPhotoImg } from './api.js';

const GROUP_LABELS = { G: 'gardiens', D: 'défenseurs', M: 'milieux', F: 'attaquants' };
const CX = 179;
const CY = 158;
const R = 104;
const LINE = 13;

const f1 = n => n.toFixed(1);
const angle = (i, n) => -Math.PI / 2 + i * 2 * Math.PI / n;
const point = (i, n, r) => [CX + r * Math.cos(angle(i, n)), CY + r * Math.sin(angle(i, n))];
const radius = score => R * (score ?? 0) / 100;

function valueText(axis, value) {
  if (value == null) return '–';
  return axis.percent ? `${Math.round(value)} %` : value.toFixed(2).replace('.', ',').replace('-', '−');
}

const perMatch = axis => (axis.percent ? '' : ' / 90 min');
const familyName = name => String(name).trim().split(/\s+/).slice(1).join(' ') || String(name);
const findPlayer = (radar, id) => radar.players.find(p => p.id === Number(id));
const groupText = radar => `${GROUP_LABELS[radar.position]} de ${escapeHtml(radar.league)}`;

/* ---------- Dessin ---------- */

function sectorPath(i, n, r) {
  const [x1, y1] = point(i - 0.5, n, r);
  const [x2, y2] = point(i + 0.5, n, r);
  return `M${CX} ${CY}L${f1(x1)} ${f1(y1)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x2)} ${f1(y2)}Z`;
}

function ringsSvg() {
  return [25, 50, 75, 100].map(p => `<circle class="rd-ring${p === 50 ? ' is-mid' : ''}" cx="${CX}" cy="${CY}" r="${radius(p)}"/>`).join('');
}

/** Libellés autour du cercle, précédés de la note quand `scores` est fourni. */
function labelsSvg(axes, selected, scores) {
  const n = axes.length;
  return axes.map((axis, i) => {
    const [x, y] = point(i, n, R + 15);
    const cos = Math.cos(angle(i, n));
    const sin = Math.sin(angle(i, n));
    const anchor = cos > 0.2 ? 'start' : cos < -0.2 ? 'end' : 'middle';
    const lines = axis.short.map(text => ['', escapeHtml(text)]);
    if (scores) lines.unshift(['rd-val', scores[i] ?? '–']);
    let top = y - (lines.length - 1) * LINE / 2 + 4;
    if (sin < -0.9) top = y - (lines.length - 1) * LINE;
    else if (sin > 0.9) top = y + 9;
    return `<text class="rd-lab${i === selected ? ' is-on' : ''}" text-anchor="${anchor}">${lines.map(([cls, text], k) =>
      `<tspan${cls ? ` class="${cls}"` : ''} x="${f1(x)}" y="${f1(top + k * LINE)}">${text}</tspan>`).join('')}</text>`;
  }).join('');
}

/** Zones à toucher : une part entière par stat, libellé compris. */
function hitsSvg(axes, selected, describe) {
  return axes.map((axis, i) => `<path class="rd-hit" data-rd-axis="${i}" tabindex="0" role="button" aria-pressed="${i === selected}" aria-label="${escapeHtml(`${axis.name} : ${describe(axis, i)}`)}" d="${sectorPath(i, axes.length, R + 34)}"/>`).join('');
}

const svg = (label, body) => `<svg class="rd-svg" viewBox="0 0 358 318" role="group" aria-label="${escapeHtml(label)}">${body}</svg>`;

export function discSvg({ axes }, player, selected) {
  const n = axes.length;
  const wedges = player.scores.map((s, i) =>
    `<path class="rd-wedge${(s ?? 0) < 50 ? ' is-low' : ''}${i === selected ? '' : ' is-off'}" d="${sectorPath(i, n, Math.max(4, radius(s)))}"/>`).join('');
  return svg(`Profil de jeu de ${player.name}`, `<circle class="rd-bg" cx="${CX}" cy="${CY}" r="${R}"/>${wedges}${ringsSvg()}
    ${labelsSvg(axes, selected, player.scores)}${hitsSvg(axes, selected, (_, i) => `${player.scores[i] ?? 0} sur 100`)}`);
}

export function webSvg({ axes }, a, b, selected) {
  const n = axes.length;
  const spokes = axes.map((_, i) => {
    const [x, y] = point(i, n, R);
    return `<line class="rd-spoke" x1="${CX}" y1="${CY}" x2="${f1(x)}" y2="${f1(y)}"/>`;
  }).join('');
  const shape = (p, side) => `<polygon class="rd-shape is-${side}" points="${p.scores.map((s, i) => point(i, n, radius(s)).map(f1).join()).join(' ')}"/>`;
  const dots = (p, side) => p.scores.map((s, i) => {
    const [x, y] = point(i, n, radius(s));
    return `<circle class="rd-dot is-${side}" cx="${f1(x)}" cy="${f1(y)}" r="${i === selected ? 6.5 : 4.5}"/>`;
  }).join('');
  return svg(`${a.name} face à ${b.name}`, `${ringsSvg()}${spokes}${shape(b, 'b')}${shape(a, 'a')}${dots(b, 'b')}${dots(a, 'a')}
    ${labelsSvg(axes, selected)}${hitsSvg(axes, selected, (axis, i) => `${a.name} ${valueText(axis, a.values[i])}, ${b.name} ${valueText(axis, b.values[i])}`)}`);
}

/* ---------- Onglet « Stats » ---------- */

const stateBox = text => `<div class="fp-state">${text}</div>`;

function cardHtml(radar, title, chart, read) {
  return `<div class="fp-card rd-card">
    <div class="rd-head"><span class="fp-label">${title}</span><span>${radar.players.length} ${GROUP_LABELS[radar.position]} · ${escapeHtml(radar.league)}</span></div>
    ${chart}
    <div class="rd-read" aria-live="polite">${read}</div>
  </div>`;
}

function noteHtml(radar) {
  return `<p class="fpl-note">Valeurs ramenées à 90 minutes · joueurs à ${radar.minMinutes} minutes ou plus · données BSD</p>`;
}

/** @param radar undefined pendant le chargement, null en cas d'échec */
export function radarHtml(radar, playerId, selected = 0) {
  if (radar === undefined) return stateBox('Chargement…');
  if (!radar) return stateBox('Stats indisponibles pour le moment.');
  if (radar.status === 'pending') return stateBox('Calcul des stats du championnat en cours…');
  if (radar.status === 'short') {
    return stateBox(`${radar.minutes ? `${radar.minutes} min jouées` : 'Pas encore de minutes jouées'} en ${escapeHtml(radar.league)} cette saison : il en faut ${radar.minMinutes} pour établir un profil de jeu.`);
  }
  const player = radar.status === 'ready' ? findPlayer(radar, playerId) : null;
  if (!player) return stateBox('Pas de profil de jeu : le championnat de ce joueur n’est pas suivi.');

  const axis = radar.axes[selected];
  const score = player.scores[selected];
  const read = `<span class="fpl-num">${score ?? '–'}</span><div><strong>${escapeHtml(axis.name)} : ${valueText(axis, player.values[selected])}${perMatch(axis)}</strong>${score == null ? 'Pas assez de données' : `Mieux que ${score} % des ${groupText(radar)}`}</div>`;
  const rows = radar.axes.map((a, i) => {
    const s = player.scores[i];
    return `<tr data-rd-row="${i}"${i === selected ? ' class="is-on"' : ''}><th scope="row">${escapeHtml(a.name)}</th><td>${valueText(a, player.values[i])}</td>
      <td><span class="rd-track" aria-hidden="true"><i${(s ?? 0) < 50 ? ' class="is-low"' : ''} style="width:${s ?? 0}%"></i></span></td><td><span class="fpl-num">${s ?? '–'}</span></td></tr>`;
  }).join('');
  return `${cardHtml(radar, 'Profil de jeu', discSvg(radar, player, selected), read)}
    <button type="button" class="rd-cta" data-rd-compare>Comparer avec un autre joueur</button>
    <div class="fp-card"><table class="rd-table">
      <thead><tr><th scope="col">Stat</th><th scope="col">Valeur</th><td></td><th scope="col">Sur 100</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${noteHtml(radar)}`;
}

/* ---------- Face-à-face ---------- */

const plain = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Joueurs du même poste, filtrés sur le nom ou le club, par ordre alphabétique. */
export function comparablePlayers(radar, playerId, query = '') {
  const q = plain(query).trim();
  return radar.players
    .filter(p => p.id !== Number(playerId) && (!q || plain(`${p.name} ${displayTeamName(p.club)} ${p.club}`).includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

export function pickerListHtml(radar, playerId, query) {
  const list = comparablePlayers(radar, playerId, query);
  if (!list.length) return stateBox('Aucun joueur de ce poste ne correspond.');
  return `<div class="fp-card fp-list">${list.map(p => `<button type="button" class="fp-row is-link rd-pick" data-rd-pick="${p.id}">
    <span class="fp-face" data-photo data-initials="${escapeHtml(nameInitials(p.name))}">${playerPhotoImg(p.id)}</span>
    <span class="fp-row-main"><span class="fp-row-title">${escapeHtml(p.name)}</span><span class="fp-row-sub">${escapeHtml(displayTeamName(p.club))} · ${p.minutes} min</span></span>
  </button>`).join('')}</div>`;
}

export function pickerHtml(radar, playerId, query) {
  return `<label class="rd-search"><span class="fp-label">Comparer ${escapeHtml(findPlayer(radar, playerId).name)} avec</span>
      <input type="search" id="rd-query" placeholder="Nom ou club" autocomplete="off" value="${escapeHtml(query)}"></label>
    <p class="rd-hint">Seuls les ${groupText(radar)} à ${radar.minMinutes} minutes ou plus sont proposés.</p>
    <div id="rd-list">${pickerListHtml(radar, playerId, query)}</div>`;
}

export function duelHtml(radar, playerId, otherId, selected = 0) {
  const a = findPlayer(radar, playerId);
  const b = findPlayer(radar, otherId);
  const axis = radar.axes[selected];
  const who = (p, side) => `<div class="fp-card rd-who is-${side}"><i aria-hidden="true"></i><div><strong>${escapeHtml(p.name)}</strong><span>${escapeHtml(displayTeamName(p.club))}</span><span>${p.minutes} min</span></div></div>`;
  const read = `<div><strong>${escapeHtml(axis.name)}</strong>${escapeHtml(familyName(a.name))} ${valueText(axis, a.values[selected])} · ${escapeHtml(familyName(b.name))} ${valueText(axis, b.values[selected])}${perMatch(axis)}</div>`;
  const cell = (p, other, i) => `<td${(p.scores[i] ?? -1) > (other.scores[i] ?? -1) ? ' class="rd-best"' : ''}>${valueText(radar.axes[i], p.values[i])}</td>`;
  return `<div class="rd-vs">${who(a, 'a')}${who(b, 'b')}</div>
    ${cardHtml(radar, 'Comparaison', webSvg(radar, a, b, selected), read)}
    <button type="button" class="rd-cta" data-rd-change>Changer de joueur</button>
    <div class="fp-card"><table class="rd-table is-duel">
      <thead><tr><th scope="col">Stat</th><th scope="col">${escapeHtml(familyName(a.name))}</th><th scope="col">${escapeHtml(familyName(b.name))}</th></tr></thead>
      <tbody>${radar.axes.map((x, i) => `<tr data-rd-row="${i}"${i === selected ? ' class="is-on"' : ''}><th scope="row">${escapeHtml(x.name)}</th>${cell(a, b, i)}${cell(b, a, i)}</tr>`).join('')}</tbody>
    </table></div>
    ${noteHtml(radar)}`;
}

/** Choix d'une stat, sur le graphique (souris, doigt, clavier) ou dans le tableau. */
export function bindRadarAxes(body, onSelect) {
  body.querySelectorAll('[data-rd-axis]').forEach((node) => {
    const pick = () => {
      onSelect(Number(node.dataset.rdAxis));
      body.querySelector(`[data-rd-axis="${node.dataset.rdAxis}"]`)?.focus({ preventScroll: true });
    };
    node.addEventListener('click', pick);
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      pick();
    });
  });
  body.querySelectorAll('[data-rd-row]').forEach((row) => {
    row.addEventListener('click', () => onSelect(Number(row.dataset.rdRow)));
  });
}
