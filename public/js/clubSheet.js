/**
 * Vignette club : aperçu en bas d'écran (classement, bilan, forme) au premier appui
 * sur un club de la liste des matchs. Un deuxième appui sur le même club, dans la
 * liste ou en haut de la vignette, ouvre la fiche complète.
 */
import { escapeHtml, normTeamName, teamCrest } from './api.js';
import { formStripHtml, ldcZoneFromRow, zoneBucket, ZONE_LEGEND_LDC } from './championships.js';
import { openClubPage } from './footballPages.js';

const ZONE_LABELS = {
  cl: 'Ligue des champions', el: 'Ligue Europa', ecl: 'Conférence',
  po: 'Play-offs', relq: 'Barrage', rel: 'Relégation',
};

/** Vignette ouverte : { key, club, node } ; null si fermée. */
let current = null;

function clubKey(club) {
  const id = Number(club.teamId);
  return id > 0 ? `id:${id}` : `nom:${normTeamName(club.teamName)}`;
}

function sheetEl() {
  return document.getElementById('club-sheet-modal');
}

function rankLabel(position) {
  return Number(position) === 1 ? '1er' : `${Number(position)}e`;
}

function zoneOf(row, compCode) {
  if (String(compCode ?? '').toUpperCase() === 'LDC') {
    const id = ldcZoneFromRow(row);
    return { id, label: ZONE_LEGEND_LDC.find(z => z.id === id)?.label ?? '' };
  }
  const id = zoneBucket(row.zone_key, row.zone_label);
  return { id, label: ZONE_LABELS[id] ?? '' };
}

function sheetBodyHtml(row, compCode) {
  if (!row) return '<div class="club-sheet-state">Classement pas encore disponible.</div>';
  const zone = zoneOf(row, compCode);
  const diff = (row.goals_for ?? 0) - (row.goals_against ?? 0);
  const stats = [
    ['J', 'Joués', row.played], ['V', 'Victoires', row.won], ['N', 'Nuls', row.drawn], ['D', 'Défaites', row.lost],
    ['BP', 'Buts pour', row.goals_for], ['BC', 'Buts contre', row.goals_against],
    ['Diff.', 'Différence de buts', diff > 0 ? `+${diff}` : diff],
  ];
  const points = Number(row.points ?? 0);
  return `
    <div class="club-sheet-rank">
      ${row.position ? `<b>${rankLabel(row.position)}</b>` : ''}<b>${points} pt${points > 1 ? 's' : ''}</b>
      ${zone.label ? `<span class="club-sheet-zone zone-${zone.id}">${zone.label}</span>` : ''}
    </div>
    <dl class="club-sheet-stats">${stats.map(([short, full, value]) =>
      `<div><dt><abbr title="${full}">${short}</abbr></dt><dd>${value ?? 0}</dd></div>`).join('')}</dl>
    <p class="club-sheet-form-title">5 derniers matchs</p>
    ${formStripHtml(row.form, { hidden: false, longVenue: true }) || '<div class="club-sheet-state">Aucun match récent.</div>'}`;
}

function onKeydown(e) {
  if (e.key === 'Escape') closeClubSheet();
}

export function closeClubSheet() {
  if (!current) return;
  const { node } = current;
  current = null;
  document.removeEventListener('keydown', onKeydown);
  sheetEl()?.remove();
  document.querySelectorAll('.team-clickable.is-open').forEach(n => n.classList.remove('is-open'));
  if (node.isConnected) node.focus({ preventScroll: true });
}

function openFullPage(club) {
  closeClubSheet();
  openClubPage(club);
}

/** Appui sur un club de la liste : vignette d'abord, fiche complète au deuxième appui. */
export function tapClub(node, club, loadStanding) {
  if (current?.key === clubKey(club)) openFullPage(club);
  else openClubSheet(node, club, loadStanding);
}

function openClubSheet(node, club, loadStanding) {
  closeClubSheet();
  const session = { key: clubKey(club), node };
  current = session;
  node.classList.add('is-open');

  const id = Number(club.teamId);
  const hasPage = id > 0;
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay club-sheet-overlay" id="club-sheet-modal">
      <div class="modal-sheet club-sheet" role="dialog" aria-modal="true" aria-labelledby="club-sheet-name">
        <div class="club-sheet-head">
          <button type="button" class="club-sheet-open"${hasPage ? '' : ' disabled'}>
            <span class="fp-crest fp-crest-md">${teamCrest(club.teamName, club.compCode, hasPage ? id : null)}</span>
            <span class="club-sheet-id">
              <span class="club-sheet-name" id="club-sheet-name">${escapeHtml(club.teamName)}</span>
              ${hasPage ? '<span class="club-sheet-cta">Voir la fiche complète ›</span>' : ''}
            </span>
          </button>
          <button type="button" class="modal-close" aria-label="Fermer">✕</button>
        </div>
        <div class="club-sheet-body"><div class="club-sheet-state">Chargement…</div></div>
      </div>
    </div>`);

  const modal = sheetEl();
  modal.querySelector('.club-sheet-open').addEventListener('click', () => openFullPage(club));
  modal.querySelector('.modal-close').addEventListener('click', closeClubSheet);
  modal.addEventListener('click', (e) => {
    if (e.target !== modal) return;
    // Les clubs de la liste restent touchables à travers le voile.
    const under = document.elementsFromPoint(e.clientX, e.clientY)
      .map(n => n.closest('.team-clickable')).find(Boolean);
    if (under) under.click();
    else closeClubSheet();
  });
  document.addEventListener('keydown', onKeydown);
  modal.querySelector(hasPage ? '.club-sheet-open' : '.modal-close').focus({ preventScroll: true });

  fillSheet(session, modal, club, loadStanding);
}

async function fillSheet(session, modal, club, loadStanding) {
  let html;
  try {
    html = sheetBodyHtml(await loadStanding(club), club.compCode);
  } catch {
    html = '<div class="club-sheet-state">Classement indisponible pour le moment.</div>';
  }
  if (current !== session) return;
  modal.querySelector('.club-sheet-body').innerHTML = html;
  revealClub(session.node, modal);
}

/** Remonte la liste si la vignette recouvre le club touché. */
function revealClub(node, modal) {
  if (!node.isConnected) return;
  // offsetTop : position finale, sans le décalage de l'animation d'ouverture.
  const hidden = node.getBoundingClientRect().bottom + 16 - modal.querySelector('.club-sheet').offsetTop;
  if (hidden <= 0) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollBy({ top: hidden, behavior: reduced ? 'auto' : 'smooth' });
}
