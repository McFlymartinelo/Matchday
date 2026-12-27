/**
 * Écran Profil sur grand écran : ton nom et tes réglages, ton 11 de saison sur le terrain,
 * tes pronos en une barre, puis tes vainqueurs de saison. Seule la mise en page change :
 * les identifiants sont ceux de profile.js, qui branche les boutons.
 */
import { escapeHtml } from './api.js';
import { clubColor, hasWhiteCrest, inkOn } from './clubColors.js';
import { deskCrestHtml } from './desktopMatches.js';

/**
 * Place d'un poste sur le terrain couché (but à gauche), depuis le terrain debout de Mon 11.
 * Le gardien est reculé et les ailes resserrées : les noms, sous les joueurs, ne se touchent pas.
 */
export function lyingSlot({ x, y }) {
  const round = n => Math.round(n * 10) / 10;
  return { left: y >= 90 ? 5.5 : round(9 + (90 - y) * 0.92), top: round(49 + (x - 50) * 0.93) };
}

export const plural = (n, one, many = `${one}s`) => `${n} ${Math.abs(n) > 1 ? many : one}`;
const lastName = name => String(name ?? '').trim().split(/\s+/).pop();

/** Sur la page Mon 11, `pick` rend chaque poste cliquable ; sur le Profil, seuls les postes vides y mènent. */
function slotHtml(slot, editable, pick, activeSlot) {
  const { left, top } = lyingSlot(slot);
  const at = `left:${left}%;top:${top}%`;
  const p = slot.player;
  const on = slot.id === activeSlot;
  const action = pick ? `data-slot="${slot.id}" aria-pressed="${on}"` : 'data-open-xi';
  if (p) {
    const color = clubColor(p.team_id);
    const oop = pick && p.natural_position && p.natural_position !== slot.role;
    const tag = pick && editable ? 'button' : 'div';
    return `<${tag} ${tag === 'button' ? `type="button" ${action}` : ''} class="xi-man${on ? ' is-on' : ''}" style="${at};--c:${color};--c-ink:${inkOn(color)}" title="${escapeHtml(`${p.player_name} (${p.team_name})${oop ? ', hors poste' : ''}`)}">
      <i>${deskCrestHtml(p.team_name, p.comp_code, p.team_id, hasWhiteCrest(p.team_id))}${oop ? '<span class="xi-oop-mark" aria-hidden="true">!</span>' : ''}</i>${escapeHtml(lastName(p.player_name))}</${tag}>`;
  }
  return editable
    ? `<button type="button" class="xi-man is-empty${on ? ' is-on' : ''}" style="${at}" ${action} aria-label="Ajouter un ${slot.roleLabel.toLowerCase()}"><i><span>+</span></i>${slot.roleLabel}</button>`
    : `<div class="xi-man is-empty" style="${at}"><i></i>${slot.roleLabel}</div>`;
}

/** Terrain couché. Avec `activeSlot` (null compris), les postes se choisissent sur place. */
export function lyingPitchHtml(lineup, activeSlot) {
  const pick = activeSlot !== undefined;
  return `<div class="moi-pitch">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <path vector-effect="non-scaling-stroke" d="M1.5 3H98.5V97H1.5ZM50 3V97M1.5 26H14V74H1.5M98.5 26H86V74H98.5"/>
      <ellipse vector-effect="non-scaling-stroke" cx="50" cy="50" rx="8" ry="16"/>
    </svg>
    ${lineup ? lineup.slots.map(s => slotHtml(s, !lineup.locked, pick, activeSlot)).join('') : ''}
  </div>`;
}

function lineupHtml(lineup, xiPoints) {
  const note = lineup
    ? `${plural(lineup.count, 'joueur')} sur 11, en ${lineup.formation}${xiPoints ? `, +${xiPoints} pts` : ''}`
    : 'Indisponible pour le moment';
  return `<section class="moi-xi" aria-labelledby="moi-xi-title">
    <header><h3 id="moi-xi-title">Mon 11 de saison</h3><span>${note}</span>
      <button type="button" class="desk-link" id="open-season-xi">${lineup && !lineup.locked ? 'Composer mon 11' : 'Voir mon 11'}</button></header>
    ${lyingPitchHtml(lineup)}
  </section>`;
}

function pronosHtml(bilan, segments, badges, avg, failed) {
  const total = segments.reduce((n, s) => n + (s.n || 0), 0);
  const labels = {
    exact: ['Score exact', 'Scores exacts'], diff: ['Bon écart', 'Bons écarts'],
    winner: ['Bon vainqueur', 'Bons vainqueurs'], miss: ['Raté', 'Ratés'],
  };
  return `<section class="moi-pronos">
    <header><h3>${total ? `Tes ${plural(total, 'prono')}` : 'Tes pronos'}</h3>
      <p>${total
        ? `${avg} ${parseFloat(avg) >= 2 ? 'pts' : 'pt'} par match, ${bilan.precision} % de bons résultats<span class="moi-played">, sur ${plural(bilan.finishedMatches, 'match terminé', 'matchs terminés')}</span>`
        : failed ? 'Bilan indisponible. Recharge la page pour réessayer.' : 'Tes résultats arrivent dès ton premier match noté.'}</p>
      ${badges.length ? `<ul aria-label="Badges">${badges.map(b => `<li>${b.emoji} ${escapeHtml(b.label)}</li>`).join('')}</ul>` : ''}</header>
    ${total ? `<div class="moi-bar">${segments.map(s => `<div class="is-${s.key}${s.n ? '' : ' is-none'}" style="--v:${s.n}"><i></i><b>${s.n}</b>${labels[s.key][s.n > 1 ? 1 : 0]}</div>`).join('')}</div>` : ''}
  </section>`;
}

/**
 * @param ctx.failed        le bilan n'a pas pu être lu : ses chiffres ne veulent rien dire
 * @param ctx.avatarHtml    avatar du joueur, avec l'identifiant attendu par profile.js
 * @param ctx.settingsHtml  lignes de réglages, communes à toutes les mises en page
 * @param ctx.lineup        voir xiLineup (seasonXi.js), ou null si Mon 11 n'a pas pu être lu
 */
export function profileDeskHtml({ user, group, bilan, segments, badges, avg, observer, failed, avatarHtml, settingsHtml, lineup }) {
  const name = escapeHtml(user.displayName);
  const place = failed ? 'Classement indisponible pour le moment' : observer
    ? `Observateur de ${escapeHtml(group?.name ?? 'ton groupe')}, hors classement`
    : `${bilan.rank}${Number(bilan.rank) === 1 ? 'er' : 'e'} sur ${bilan.memberCount} dans ${escapeHtml(group?.name ?? 'ton groupe')}, ${plural(bilan.totalPoints, 'point')}`;
  return `<section class="moi" aria-label="Mon profil">
      <button type="button" class="moi-name" id="profile-name-display" title="Modifier le pseudo" aria-label="Modifier le pseudo, ${name}"><span class="desk-name" id="profile-name-text">${name}</span></button>
      <input class="profile-name-input hidden" id="profile-name-input" aria-label="Pseudo" value="${name}">
      <div class="moi-who">${avatarHtml}<p>${place}</p></div>
      <div class="settings-card">${settingsHtml}</div>
    </section>
    ${lineupHtml(lineup, bilan.xiPoints)}
    ${pronosHtml(bilan, segments, badges, avg, failed)}
    <section class="moi-champions">
      <div><h3>Vainqueurs de saison</h3><p id="champion-bets-desc"></p></div>
      <div id="champion-bets"></div>
    </section>`;
}
