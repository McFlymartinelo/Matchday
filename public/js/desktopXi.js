/**
 * Page « Mon 11 » sur grand écran : bandeau, terrain couché, et à droite ta sélection
 * ou la liste des joueurs du poste choisi. seasonXi.js garde l'équipe et l'enregistre.
 */
import { escapeHtml } from './api.js';
import { deskCrestHtml } from './desktopMatches.js';
import { hasWhiteCrest } from './clubColors.js';
import { lyingPitchHtml, plural } from './desktopProfile.js';

const ROLE_ONE = { GK: 'un gardien', DEF: 'un défenseur', MID: 'un milieu', FWD: 'un attaquant' };
const ROLE_MANY = { GK: 'Gardiens', DEF: 'Défenseurs', MID: 'Milieux', FWD: 'Attaquants' };
const ROLE_NAME = { GK: 'gardien', DEF: 'défenseur', MID: 'milieu', FWD: 'attaquant' };

const naturalRole = p => p.natural_position || p.position || 'MID';

/**
 * Joueurs proposés pour un poste : ceux du poste d'abord, puis les autres, puis les indisponibles.
 * `taken` dit pourquoi un joueur est refusé ; celui qui occupe le poste sera remplacé et ne bloque rien.
 */
export function xiCandidates(results, draft, slot) {
  const others = Object.entries(draft).filter(([id]) => id !== slot.id).map(([, p]) => p);
  const current = draft[slot.id];
  return results
    .filter(p => p.player_id !== current?.player_id)
    .map(player => ({
      player,
      outOfPosition: (player.position ?? 'MID') !== slot.role,
      taken: others.some(p => p.player_id === player.player_id) ? 'Déjà dans ton 11'
        : others.some(p => p.team_id === player.team_id) ? 'Club déjà pris' : null,
    }))
    .sort((a, b) => !!a.taken - !!b.taken || a.outOfPosition - b.outOfPosition
      || (a.player.player_name ?? '').localeCompare(b.player.player_name ?? '', 'fr'));
}

const crest = p => deskCrestHtml(p.team_name, p.comp_code, p.team_id, hasWhiteCrest(p.team_id));

const playerText = (p, note) => `<span><strong>${escapeHtml(p.player_name)}</strong><small>${escapeHtml(p.team_name ?? '')}${note ? `, ${note}` : ''}</small></span>`;

/** Liste du poste choisi. `results` : null pendant le chargement. */
export function xiResultsHtml(results, draft, slot, error) {
  if (error) return `<p>${escapeHtml(error)}</p>`;
  if (!results) return '<p role="status">Chargement des joueurs…</p>';
  const list = xiCandidates(results, draft, slot);
  if (!list.length) return '<p>Aucun joueur trouvé dans les championnats du groupe.</p>';
  const row = ({ player, outOfPosition, taken }) => `<li><button type="button" data-pick="${player.player_id}" ${taken ? 'disabled' : ''}>
      ${crest(player)}${playerText(player, outOfPosition ? ROLE_NAME[player.position] ?? 'milieu' : '')}${taken ? `<em>${taken}</em>` : ''}</button></li>`;
  const part = (title, rows) => (rows.length ? `<h4>${title}</h4><ul>${rows.map(row).join('')}</ul>` : '');
  return part(ROLE_MANY[slot.role], list.filter(x => !x.taken && !x.outOfPosition))
    + part('Autres postes', list.filter(x => !x.taken && x.outOfPosition))
    + part('Indisponibles', list.filter(x => x.taken));
}

function pickerHtml(slot) {
  const p = slot.player;
  return `<header><h3>${p ? 'Remplace' : 'Choisis'} ${p ? escapeHtml(p.player_name.trim().split(/\s+/).pop()) : ROLE_ONE[slot.role]}</h3>
      <button type="button" class="desk-link" data-close-slot>Fermer</button></header>
    ${p ? `<div class="team-current">${crest(p)}${playerText(p)}<button type="button" class="desk-link" data-remove="${p.player_id}">Retirer</button></div>` : ''}
    <input type="search" id="xi-search" placeholder="Cherche un joueur par son nom" aria-label="Chercher un joueur" autocomplete="off">
    <div class="team-list" id="xi-results"></div>`;
}

function selectionHtml(lineup, notice) {
  const filled = lineup.slots.filter(s => s.player);
  const tag = lineup.locked ? 'div' : 'button';
  return `<header><h3>Ta sélection</h3></header>
    ${notice ? `<p class="team-notice" role="status">${escapeHtml(notice)}</p>` : ''}
    <p>${lineup.locked ? 'Ton équipe est verrouillée pour la saison.'
      : filled.length ? 'Clique sur un joueur pour le remplacer ou le retirer, sur un poste vide pour le remplir.'
        : 'Clique sur un poste du terrain pour choisir ton premier joueur.'}</p>
    <div class="team-list"><ul>${filled.map(s => `<li><${tag} ${lineup.locked ? '' : `type="button" data-slot="${s.id}"`}>
      ${crest(s.player)}${playerText(s.player)}<em>${s.roleLabel}${naturalRole(s.player) !== s.role ? ', hors poste' : ''}</em></${tag}></li>`).join('')}</ul></div>`;
}

/**
 * @param ctx.lineup      voir xiLineup (seasonXi.js)
 * @param ctx.formations  [{ key, label }]
 * @param ctx.activeSlot  identifiant du poste choisi, ou null
 * @param ctx.notice      message à garder sous les yeux (joueurs retirés par un changement de tactique)
 */
export function xiDeskHtml({ lineup, formations, bonus, activeSlot, notice }) {
  const active = lineup.slots.find(s => s.id === activeSlot);
  return `<header class="team-head">
      <div><h2>Mon 11</h2><p><b>${plural(lineup.count, 'joueur')} sur 11, ${plural(bonus, 'point')} de bonus</b>
        Chaque joueur retenu dans le 11 type de sa journée te rapporte 1 point. Un seul joueur par club.</p></div>
      <div class="team-tactics" role="group" aria-label="Tactique">${lineup.locked
        ? `<b>${lineup.formation}</b>`
        : formations.map(f => `<button type="button" data-formation="${f.key}" aria-pressed="${f.label === lineup.formation}">${f.label}</button>`).join('')}</div>
      <button type="button" class="desk-link" data-back>Retour au profil</button>
    </header>
    <section class="team-field" aria-label="Terrain">${lyingPitchHtml(lineup, activeSlot)}</section>
    <aside class="team-side" aria-label="${active ? 'Choix du joueur' : 'Ta sélection'}">${active ? pickerHtml(active) : selectionHtml(lineup, notice)}</aside>`;
}
