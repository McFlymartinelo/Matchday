/** Page « Recherche » : rendu des résultats. Ouverture et navigation dans footballPages.js. */
import { escapeHtml, displayTeamName, leagueDotHtml, compLogoHtml, nameInitials, playerPhotoImg, teamCrest, formatKickoffLabel } from './api.js';
import { userBadgeHtml } from './accountMenu.js';

export const SEARCH_MIN_LENGTH = 2;
const POSITIONS = { G: 'Gardien', D: 'Défenseur', M: 'Milieu', F: 'Attaquant' };

export function searchHeaderHtml(backBar, query) {
  return `<header class="fp-hero fps-head">
    ${backBar}
    <h2 class="fp-visually-hidden" id="fp-title">Recherche</h2>
    <div class="fps-field">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input type="search" id="fps-input" value="${escapeHtml(query)}" placeholder="Joueur, club, ligue, membre…" aria-label="Rechercher un joueur, un club, une ligue ou un membre du groupe" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="60">
      <button type="button" class="fps-clear" id="fps-clear" aria-label="Effacer"${query ? '' : ' hidden'}>✕</button>
    </div>
  </header>`;
}

function rowHtml(kind, index, visual, title, sub) {
  return `<div class="fp-row is-link" data-fps="${kind}" data-index="${index}" role="button" tabindex="0">
    ${visual}
    <div class="fp-row-main">
      <div class="fp-row-title">${title}</div>
      ${sub ? `<div class="fp-row-sub">${sub}</div>` : ''}
    </div>
  </div>`;
}

function crest(name, compCode, teamId, size = 'md') {
  return `<span class="fp-crest fp-crest-${size}">${teamCrest(name, compCode, teamId)}</span>`;
}

const ROWS = {
  clubs: (c, i) => rowHtml('clubs', i, crest(c.name, c.compCode, c.id), escapeHtml(c.name),
    `${leagueDotHtml(c.compCode)}${escapeHtml(c.compName)}`),
  players: (p, i) => rowHtml('players', i,
    `<span class="fp-face" data-photo data-initials="${escapeHtml(nameInitials(p.name))}">${playerPhotoImg(p.id)}</span>`,
    escapeHtml(p.name),
    `${p.compCode ? leagueDotHtml(p.compCode) : ''}${escapeHtml([p.club, POSITIONS[p.position]].filter(Boolean).join(' · '))}`),
  matches: (m, i) => rowHtml('matches', i,
    `<span class="fps-duo">${crest(m.home_team_name, m.comp_code, m.home_bsd_team_id, 'sm')}${crest(m.away_team_name, m.comp_code, m.away_bsd_team_id, 'sm')}</span>`,
    `${escapeHtml(displayTeamName(m.home_team_name))} – ${escapeHtml(displayTeamName(m.away_team_name))}`,
    `${leagueDotHtml(m.comp_code)}${escapeHtml(formatKickoffLabel(m.kickoff_at))}`),
  competitions: (c, i) => rowHtml('competitions', i, `<span class="fps-logo">${compLogoHtml(c)}</span>`, escapeHtml(c.nom), 'Voir le classement'),
  members: (u, i) => rowHtml('members', i,
    userBadgeHtml({ avatar: u.avatar, displayName: u.display_name, profileColor: u.profile_color }, 'user-badge-md'),
    escapeHtml(u.display_name), u.isMe ? 'Mon profil' : 'Lancer un duel'),
};

const SECTIONS = [
  ['clubs', 'Clubs'],
  ['matches', 'Prochains matchs'],
  ['competitions', 'Ligues'],
  ['members', 'Dans mon groupe'],
  ['players', 'Joueurs'],
];

function stateHtml(text) {
  return `<div class="fp-state">${text}</div>`;
}

/** @param {{q: string, results: object|null, error: string|null}} page */
export function searchBodyHtml({ q, results, error }) {
  if (q.trim().length < SEARCH_MIN_LENGTH) {
    return stateHtml('Tape au moins deux lettres : un joueur, un club, une ligue ou un membre de ton groupe.');
  }
  if (error) return stateHtml(escapeHtml(error));
  if (!results) return stateHtml('Recherche…');

  const sections = SECTIONS.filter(([key]) => results[key]?.length).map(([key, label]) => `
    <section class="fp-section">
      <div class="fp-label-row"><span class="fp-label">${label}</span></div>
      <div class="fp-card fp-list">${results[key].map(ROWS[key]).join('')}</div>
    </section>`);
  if (results.playersPending) sections.push(stateHtml('Recherche des joueurs…'));
  if (results.playersUnavailable) sections.push(stateHtml('La recherche de joueurs est indisponible pour le moment.'));
  return sections.join('') || stateHtml(`Aucun résultat pour « ${escapeHtml(q.trim())} ».`);
}
