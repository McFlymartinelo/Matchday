/**
 * Palmarès de la fiche joueur : la vitrine de l'en-tête et la liste complète de
 * l'onglet Carrière. Trophées rendus en 3D pour l'app (public/img/trophies).
 */
import { escapeHtml, displayTeamName } from './api.js';

/** clé → [libellé sous le trophée, nom complet], dans l'ordre de la vitrine. */
const CUPS = {
  cdm: ['Mondial', 'Coupe du monde'],
  euro: ['Euro', 'Euro'],
  copa: ['Copa América', 'Copa América'],
  can: ['CAN', 'Coupe d’Afrique des nations'],
  ldc: ['LDC', 'Ligue des champions'],
  lib: ['Liberta', 'Copa Libertadores'],
  ballon: ['Ballon d’Or', 'Ballon d’Or'],
  europa: ['Europa', 'Ligue Europa'],
  ligue: ['Champion', 'Championnat'],
  coupe: ['Coupe', 'Coupe nationale'],
};
/** Au-delà, les trophées ne tiennent plus sur la largeur d'un téléphone. */
const SHELF_MAX = 6;

const cupImg = key => `<img class="tr-cup" src="/img/trophies/${key}.webp" width="48" height="60" alt="">`;
const count = list => list.reduce((n, x) => n + x.years.length, 0);
const plural = n => `${n} titre${n > 1 ? 's' : ''}`;
const teamLabel = team => (team ? escapeHtml(displayTeamName(team)) : '');

/** Trophées à exposer : [clé, lignes du palmarès]. */
export function shelfCups(honours) {
  const rows = [...(honours?.major ?? []), ...(honours?.awards ?? [])];
  return Object.keys(CUPS)
    .map(key => [key, rows.filter(r => r.key === key)])
    .filter(([, list]) => list.length)
    .slice(0, SHELF_MAX);
}

/** Vitrine de l'en-tête ; vide tant que le palmarès charge ou sans grand titre. */
export function shelfHtml(honours, selected) {
  const cups = shelfCups(honours);
  if (!cups.length) return '';
  const [current, rows] = cups.find(([key]) => key === selected) ?? cups[0];
  return `<div class="tr-case">
    <div class="tr-head">
      <span class="fpl-cap">Palmarès</span>
      <button type="button" class="tr-all" data-tr-all>${honours.total ? plural(honours.total) : 'Tout voir'} <span aria-hidden="true">›</span></button>
    </div>
    <div class="tr-shelf">${cups.map(([key, list]) => {
      const n = count(list);
      return `<button type="button" class="tr-item" data-tr-cup="${key}" aria-pressed="${key === current}" aria-label="${CUPS[key][1]} : ${n}">
        <span class="tr-stand">${cupImg(key)}<span class="tr-n">${n}</span></span>${CUPS[key][0]}
      </button>`;
    }).join('')}</div>
    <div class="tr-read" aria-live="polite">${rows.map(r =>
      `<div><strong>${escapeHtml(r.name)}</strong> ${r.years.map(escapeHtml).join(', ')}${r.team ? ` · ${teamLabel(r.team)}` : ''}</div>`).join('')}</div>
  </div>`;
}

/** @param {{onSelect:(key:string)=>void, onAll:()=>void}} actions */
export function bindShelf(root, { onSelect, onAll }) {
  root.querySelectorAll('[data-tr-cup]').forEach(btn => btn.addEventListener('click', () => onSelect(btn.dataset.trCup)));
  root.querySelector('[data-tr-all]')?.addEventListener('click', onAll);
}

function rowHtml(r) {
  const years = r.years.map(escapeHtml).join(', ');
  const known = r.key && Object.hasOwn(CUPS, r.key);
  return `<div class="tr-row${known ? '' : ' is-small'}">
    ${known ? cupImg(r.key) : ''}
    <div><strong>${escapeHtml(r.name)}</strong>${years}${r.team ? `${known ? '<br>' : ' · '}${teamLabel(r.team)}` : ''}</div>
    <span class="fpl-num">${r.years.length}</span>
  </div>`;
}

function sectionHtml(title, aside, rows) {
  if (!rows) return '';
  return `<section class="fp-section">
    <div class="fp-label-row"><span class="fp-label">${title}</span><span class="fp-label-aside">${aside}</span></div>
    <div class="fp-card">${rows}</div>
  </section>`;
}

/** Palmarès complet, en haut de l'onglet Carrière ; vide quand il est inconnu. */
export function honoursHtml(honours) {
  if (!honours) return '';
  const { major, other, awards, finals, total } = honours;
  const link = `https://en.wikipedia.org/wiki/${encodeURIComponent(String(honours.page ?? '').replace(/ /g, '_'))}`;
  return `${sectionHtml('Grands titres', `${count(major)} sur ${plural(total)}`, major.map(rowHtml).join(''))}
    ${sectionHtml('Autres titres', String(count(other)), other.map(rowHtml).join(''))}
    ${sectionHtml('Distinctions', 'les principales', awards.map(rowHtml).join(''))}
    ${sectionHtml('Finales perdues', '', finals.length ? `<div class="tr-row"><div>${finals.map(f => `${escapeHtml(f.name)} ${f.years.map(escapeHtml).join(', ')}`).join(' · ')}</div></div>` : '')}
    <p class="fpl-note">Palmarès : <a href="${link}" target="_blank" rel="noopener noreferrer">Wikipédia</a>, CC BY-SA</p>`;
}
