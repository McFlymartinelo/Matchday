import { standings, teamCrest, leagueDotHtml, compLogoHtml, showToast, buildTeamLogoMap, normTeamName, compId, sameCompId, escapeHtml, displayTeamName } from './api.js';
import { openMatchPage } from './footballPages.js';
import { onLiveUpdate } from './liveWatch.js';
import { createLeagueDesk } from './desktopLeagues.js';
import { isDesktop, onDesktopChange } from './layout.js';

/** Choix de l'utilisateur, gardé d'une ligue à l'autre. */
let showLive = true;
let stopLiveUpdates = null;
let leagueDesk = null;
/** Écran affiché, pour changer de mise en page avec la fenêtre. */
let shownScreen = null;

const ZONE_LEGEND = [
  { id: 'cl', label: 'LDC' },
  { id: 'el', label: 'Ligue Europa' },
  { id: 'ecl', label: 'Conférence' },
  { id: 'relq', label: 'Barrage' },
  { id: 'rel', label: 'Relégation' },
];

export const ZONE_LEGEND_LDC = [
  { id: 'cl', label: '8es de finale' },
  { id: 'po', label: 'Play-offs' },
  { id: 'rel', label: 'Éliminé' },
];

export function zoneBucket(zoneKey, zoneLabel = '') {
  const key = String(zoneKey ?? '').toLowerCase();
  const label = String(zoneLabel ?? '').toLowerCase();
  if (key === 'po' || key === 'kpo') return 'po';
  if (
    (label.includes('play-off') || label.includes('playoff') || label.includes('play offs'))
    && !label.includes('releg')
  ) return 'po';
  if (key === 'cl' || key === 'clq' || key === 'ucl' || label.includes('champions')) return 'cl';
  if (key === 'el' || key === 'elq' || key === 'uel' || (label.includes('europa') && !label.includes('conference'))) return 'el';
  if (key === 'uecl' || key === 'ecl' || key === 'coe' || label.includes('conference') || label.includes('conférence')) return 'ecl';
  if (key === 'relq' || (label.includes('playoff') && label.includes('releg'))) return 'relq';
  if (key === 'rel' || label.includes('relegation') || label.includes('relégation')) return 'rel';
  return null;
}

export function ldcZoneFromRow(row) {
  const p = Number(row.position);
  if (p >= 1 && p <= 8) return 'cl';
  if (p >= 9 && p <= 24) return 'po';
  if (p >= 25) return 'rel';
  return zoneBucket(row.zone_key, row.zone_label);
}

export function formStripHtml(form, { hidden = true, longVenue = false, openable = false } = {}) {
  if (!form?.length) return '';
  const hiddenAttr = hidden ? ' hidden' : '';
  return `<div class="league-form"${hiddenAttr} style="--form-n:${form.length}">${form.map((m) => {
    const title = `${m.venue === 'D' ? 'Domicile' : 'Extérieur'} · ${escapeHtml(m.opponent)} ${m.gf}-${m.ga}`;
    const oppId = m.opponent_id ? ` data-opp-id="${Number(m.opponent_id)}"` : '';
    const open = openable && m.match_id
      ? ` data-open-match="${Number(m.match_id)}" role="button" tabindex="0" aria-label="Ouvrir le match : ${title}"`
      : '';
    return `<div class="league-form-cell"${open}${oppId} data-opp-key="${escapeHtml(normTeamName(m.opponent))}" title="${title}">
      <span class="league-form-dot ${m.result}">${m.result}</span>
      <span class="league-form-score">${m.gf}-${m.ga}</span>
      <span class="league-form-opp">${longVenue ? (m.venue === 'D' ? 'Dom.' : 'Ext.') : m.venue} ${escapeHtml(m.opp)}</span>
    </div>`;
  }).join('')}</div>`;
}

function bindFormOpponentHover(card, cells = card) {
  const clear = () => {
    card.querySelectorAll('.is-form-target').forEach((row) => {
      row.classList.remove('is-form-target');
    });
    card.querySelectorAll('.league-form-cell.is-hot').forEach((cell) => {
      cell.classList.remove('is-hot');
    });
  };

  cells.querySelectorAll('.league-form-cell').forEach((cell) => {
    const highlight = (on) => {
      clear();
      if (!on) return;
      const oppId = cell.dataset.oppId;
      const oppKey = cell.dataset.oppKey;
      cell.classList.add('is-hot');
      card.querySelectorAll('[data-team-key]').forEach((row) => {
        const byId = oppId && row.dataset.teamId
          ? row.dataset.teamId === oppId
          : false;
        const byKey = !row.dataset.teamId || !oppId
          ? Boolean(oppKey && row.dataset.teamKey === oppKey)
          : false;
        if (byId || byKey) row.classList.add('is-form-target');
      });
    };
    cell.addEventListener('pointerenter', () => highlight(true));
    cell.addEventListener('pointerleave', () => highlight(false));
  });
}

function bindFormMatchLinks(root, groupId) {
  root.querySelectorAll('[data-open-match]').forEach((cell) => {
    const open = () => openMatchPage({ groupId, matchId: Number(cell.dataset.openMatch) });
    cell.addEventListener('click', open);
    cell.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      open();
    });
  });
}

function bindLeagueFormToggles(root, only = null) {
  (only ? [only] : root.querySelectorAll('.league-table-card')).forEach((card) => {
    bindFormOpponentHover(card);
    card.querySelectorAll('[data-form-toggle]').forEach((row) => {
      const toggle = () => {
        const wrap = row.closest('.league-row-block');
        const strip = wrap?.querySelector('.league-form');
        if (!strip) return;
        const willOpen = strip.hasAttribute('hidden');
        card.querySelectorAll('.league-form').forEach((el) => { el.hidden = true; });
        card.querySelectorAll('.league-row.is-open').forEach((el) => el.classList.remove('is-open'));
        card.querySelectorAll('.league-row.is-form-target').forEach((el) => el.classList.remove('is-form-target'));
        if (willOpen) {
          strip.hidden = false;
          row.classList.add('is-open');
        }
      };
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
    });
  });
}

function liveSwitchHtml(live) {
  const option = (mode, on, label) =>
    `<button type="button" data-table-mode="${mode}" aria-pressed="${on}">${label}</button>`;
  return `<div class="live-switch" role="group" aria-label="Classement affiché">
      ${option('live', showLive, '<span class="live-dot"></span>Live')}${option('official', !showLive, 'Officiel')}
    </div>
    <p class="live-switch-hint">${showLive
      ? `Provisoire : ${live.matches} match${live.matches > 1 ? 's' : ''} en cours pris en compte.`
      : 'Dernier classement officiel, sans les matchs en cours.'}</p>`;
}

function liveMoveHtml(row) {
  const gained = row.official_position - row.position;
  if (!gained) return '<span class="live-move"></span>';
  const places = Math.abs(gained);
  return `<span class="live-move ${gained > 0 ? 'is-up' : 'is-down'}" role="img" aria-label="${gained > 0 ? 'Gagne' : 'Perd'} ${places} place${places > 1 ? 's' : ''}">${gained > 0 ? '▲' : '▼'}${places}</span>`;
}

const isLdcComp = comp => String(comp.code ?? '').toUpperCase() === 'LDC';

function rowZone(comp, row) {
  return isLdcComp(comp) ? ldcZoneFromRow(row) : zoneBucket(row.zone_key, row.zone_label);
}

function legendHtml(comp, rows) {
  const present = new Set(rows.map(r => rowZone(comp, r)).filter(Boolean));
  const legend = (isLdcComp(comp) ? ZONE_LEGEND_LDC : ZONE_LEGEND).filter(z => present.has(z.id));
  return legend.length ? `<div class="league-legend">${legend.map(z =>
    `<span><span class="legend-dot zone-${z.id}"></span> ${z.label}</span>`
  ).join('')}</div>` : '';
}

function renderLeagueTable(comp, officialRows, logoMap, live = null) {
  const isLive = Boolean(live) && showLive;
  const rows = isLive ? live.rows : officialRows;

  if (!rows.length) {
    return `<div class="section-card">
      <div class="section-head">
        <div class="jn">${leagueDotHtml(comp.code)}${compLogoHtml(comp, 'comp-head-logo')} ${comp.nom}</div>
      </div>
      <div class="empty-state">Classement pas encore synchronisé.<br>La mise à jour se fait chaque heure via BSD.</div>
    </div>`;
  }

  const isLdc = isLdcComp(comp);

  // Deux moitiés à la suite sur téléphone, côte à côte sur tablette couchée.
  const middle = Math.ceil(rows.length / 2);
  const halves = [rows.slice(0, middle), rows.slice(middle)].filter(half => half.length);

  return `<div class="section-card league-table-card${isLive ? ' is-live' : ''}" data-league-card="${Number(comp.id)}">
    <div class="section-head">
      <div class="jn">${leagueDotHtml(comp.code)}${compLogoHtml(comp, 'comp-head-logo')} ${comp.nom}</div>
      <div class="countdown-bubble">${rows.length} équipes</div>
    </div>
    ${live ? liveSwitchHtml(live) : ''}
    <div class="league-cols">${halves.map(half => `<div class="league-half">
    <div class="league-table-head">
      <span>#</span><span>Club</span>${isLive ? '<span>Score</span>' : ''}<span>J</span><span>Diff</span><span>Pts</span>
    </div>
    ${half.map(r => {
      const gd = (r.goals_for ?? 0) - (r.goals_against ?? 0);
      const gdStr = gd > 0 ? `+${gd}` : String(gd);
      const zone = rowZone(comp, r);
      const teamId = r.team_id ?? logoMap.get(normTeamName(r.team_name));
      const zoneLabel = isLdc
        ? (ZONE_LEGEND_LDC.find(z => z.id === zone)?.label ?? '')
        : (r.zone_label ?? '');
      const zoneTitle = zoneLabel ? ` title="${escapeHtml(zoneLabel)}"` : '';
      const hasForm = Array.isArray(r.form) && r.form.length > 0;
      const rowClass = [
        'league-row',
        zone ? `zone-${zone}` : '',
        hasForm ? 'league-row-clickable' : '',
      ].filter(Boolean).join(' ');
      const teamKey = escapeHtml(normTeamName(r.team_name));
      const teamAttr = ` data-team-key="${teamKey}"${teamId ? ` data-team-id="${Number(teamId)}"` : ''}`;
      const toggleAttrs = hasForm ? ' data-form-toggle role="button" tabindex="0"' : '';
      return `<div class="league-row-block">
        <div class="${rowClass}"${teamAttr}${toggleAttrs}${zoneTitle}>
        ${isLive ? `<span class="live-rank"><span class="league-pos">${r.position}</span>${liveMoveHtml(r)}</span>` : `<span class="league-pos">${r.position}</span>`}
        <span class="league-team">
          ${teamCrest(r.team_name, comp.code, teamId)}
          <span class="league-team-name" title="${escapeHtml(r.team_name)}">${escapeHtml(isLive ? displayTeamName(r.team_name) : r.team_name)}</span>
        </span>
        ${isLive
          ? (r.live ? `<span class="live-chip is-${r.live.result}">${r.live.home}–${r.live.away}</span>` : '<span></span>')
          : ''}
        <span class="league-stat">${r.played ?? 0}</span>
        <span class="league-stat ${gd > 0 ? 'positive' : gd < 0 ? 'negative' : ''}">${gdStr}</span>
        <span class="league-pts">${r.points ?? 0}</span>
      </div>
      ${formStripHtml(r.form, { openable: true })}
      </div>`;
    }).join('')}
    </div>`).join('')}</div>
    ${legendHtml(comp, rows)}
  </div>`;
}

/** Redessine des lignes en les faisant glisser de leur ancienne place vers la nouvelle. */
function glide(root, selector, draw) {
  const boxes = () => new Map([...root.querySelectorAll(selector)].map(n => [n.dataset.teamKey, [n, n.getBoundingClientRect()]]));
  const before = boxes();
  draw();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const [key, [node, box]] of boxes()) {
    const old = before.get(key)?.[1];
    const [dx, dy] = old ? [old.left - box.left, old.top - box.top] : [0, 0];
    if (!dx && !dy) continue;
    node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2,.9,.3,1)' });
  }
}

/** Redessine un tableau en faisant glisser les clubs vers leur nouvelle place. */
function redrawCard(card, html, groupId, { animate }) {
  const rowKey = row => row.dataset.teamKey;
  const before = new Map([...card.querySelectorAll('.league-row')].map(row => [rowKey(row), row.getBoundingClientRect()]));
  const openKey = card.querySelector('.league-row.is-open')?.dataset.teamKey;
  const focusMode = document.activeElement?.closest?.('[data-table-mode]')?.dataset.tableMode;

  const holder = document.createElement('div');
  holder.innerHTML = html;
  const next = holder.firstElementChild;
  card.replaceWith(next);
  bindLeagueFormToggles(next.parentElement, next);
  bindFormMatchLinks(next, groupId);
  if (focusMode) next.querySelector(`[data-table-mode="${focusMode}"]`)?.focus({ preventScroll: true });

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const row of next.querySelectorAll('.league-row')) {
    if (openKey && rowKey(row) === openKey) {
      row.classList.add('is-open');
      const strip = row.closest('.league-row-block')?.querySelector('.league-form');
      if (strip) strip.hidden = false;
    }
    const old = before.get(rowKey(row));
    if (!animate || reduced || !old) continue;
    const box = row.getBoundingClientRect();
    const dx = old.left - box.left;
    const dy = old.top - box.top;
    if (!dx && !dy) continue;
    row.closest('.league-row-block').animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
      { duration: 700, easing: 'cubic-bezier(.2,.9,.3,1)' }
    );
  }
}

/** Ce qui oblige à recalculer un tableau : scores, débuts et fins de match. */
function liveSignature(list, competitionId) {
  return list.filter(m => sameCompId(m.competitionId, competitionId))
    .map(m => `${m.id}:${m.live ? 1 : 0}:${m.home.score}-${m.away.score}`).sort().join('|');
}

export async function renderChampionships(el, state) {
  stopLiveUpdates?.();
  stopLiveUpdates = null;
  leagueDesk?.destroy();
  leagueDesk = null;
  const screen = shownScreen = { el, state };
  el.innerHTML = '<div class="empty-state">Chargement des classements…</div>';

  try {
    const [data, logoMap] = await Promise.all([
      standings.allOfficial(state.group.id),
      buildTeamLogoMap(state.group.id),
    ]);
    if (shownScreen !== screen) return; // un rendu plus récent a pris la suite
    const activeId = compId(state.activeComp) ?? compId(state.competitions[0]?.id);
    const filtered = activeId
      ? data.filter(d => sameCompId(d.competition.id, activeId))
      : data;

    const groupId = state.group.id;
    const shown = new Map((filtered.length ? filtered : data).map(d => [Number(d.competition.id), d]));
    const cardHtml = d => renderLeagueTable(d.competition, d.rows, logoMap, d.live);

    if (!data.length) {
      el.innerHTML = `<div class="section-card"><div class="empty-state">Aucun championnat suivi par ce groupe.</div></div>`;
      return;
    }

    const single = shown.size === 1 ? [...shown.values()][0] : null;
    const onDesk = isDesktop() && Boolean(single?.rows.length);
    if (onDesk) {
      leagueDesk = createLeagueDesk({
        el, groupId, data: single, logoMap,
        tools: {
          showLive: () => showLive,
          zone: rowZone,
          legendHtml,
          switchHtml: liveSwitchHtml,
          moveHtml: liveMoveHtml,
          formHtml: form => formStripHtml(form, { hidden: false, openable: true }),
          bindForm: (cells, root) => { bindFormOpponentHover(root, cells); bindFormMatchLinks(cells, groupId); },
          glide,
        },
      });
    } else {
      el.innerHTML = `
      <div class="section-card league-intro" style="padding-bottom:12px">
        <div class="section-head" style="margin-bottom:0">
          <div class="jn">Classements</div>
        </div>
        <p class="profile-desc" style="margin-top:8px;margin-bottom:0">Les championnats suivis par ton groupe, en live pendant les matchs.</p>
      </div>
      ${[...shown.values()].map(cardHtml).join('')}
    `;
      bindLeagueFormToggles(el);
      bindFormMatchLinks(el, groupId);
    }

    const redraw = (d, options) => {
      if (onDesk) { leagueDesk?.redraw(options); return; }
      const card = el.querySelector(`[data-league-card="${Number(d.competition.id)}"]`);
      if (card) redrawCard(card, cardHtml(d), groupId, options);
    };
    el.onclick = (e) => {
      const button = e.target.closest('[data-table-mode]');
      if (!button) return;
      showLive = button.dataset.tableMode === 'live';
      for (const d of shown.values()) if (d.live) redraw(d, { animate: true });
    };

    const marker = el.firstElementChild;
    const signatures = new Map();
    const stop = onLiveUpdate((list) => {
      // Écran quitté ou redessiné : cet abonnement n'a plus rien à mettre à jour.
      if (!marker?.isConnected) { stop(); return; }
      for (const [id, d] of shown) {
        const signature = liveSignature(list, id);
        const known = signatures.get(id) ?? (d.live ? null : '');
        if (signature === known) continue;
        signatures.set(id, signature);
        standings.allOfficial(groupId, id).then(([fresh]) => {
          if (!fresh || !marker.isConnected || signatures.get(id) !== signature) return;
          Object.assign(d, fresh);
          redraw(d, { animate: true, fresh: true });
        }).catch(() => signatures.delete(id)); // nouvel essai au prochain relevé
      }
    });
    stopLiveUpdates = stop;
  } catch (err) {
    el.innerHTML = `<div class="section-card"><div class="empty-state">${escapeHtml(err.message)}</div></div>`;
    showToast(err.message);
  }
}

// Fenêtre élargie ou réduite : on passe d'une mise en page à l'autre.
onDesktopChange(() => {
  if (shownScreen?.el.isConnected) renderChampionships(shownScreen.el, shownScreen.state);
});
