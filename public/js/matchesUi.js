import {
  matches, showToast, teamCrest, formatCountdown, formatKickoffLabel,
  initials, buildTeamLogoMap, normTeamName, findCompetition, escapeHtml, displayTeamName,
  standings, kickoffClockParts, leagueDotHtml, parseKickoffDate, liveFollows, sameCompId,
} from './api.js';

import { checkLive, decorateLiveCards, onLiveUpdate } from './liveWatch.js';
import { drawLivePronos, livePronosHtml, resetLivePronos } from './livePronos.js';

const RESULT_LABELS = { exact: 'Score exact', diff: 'Bon écart', winner: 'Bon vainqueur', miss: 'Raté' };

/** Détail du prono à partir des points quand l'API ne le donne pas (3 exact, 2 écart, 1 vainqueur). */
function resultDetail(pred) {
  if (pred?.points_detail) return pred.points_detail;
  const pts = pred?.points;
  if (pts == null) return null;
  return pts >= 3 ? 'exact' : pts === 2 ? 'diff' : pts === 1 ? 'winner' : 'miss';
}

function resultChipHtml(pred) {
  const detail = resultDetail(pred);
  if (!detail) return '';
  const pts = pred.points ?? 0;
  const ok = detail !== 'miss';
  const icon = ok
    ? '<path d="M5 12.5l4.5 4.5L19 7"/>'
    : '<path d="M6 6l12 12M18 6L6 18"/>';
  return `<span class="result-chip ${ok ? 'is-ok' : 'is-miss'}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>${RESULT_LABELS[detail] ?? detail} · ${ok ? '+' : ''}${pts}</span>`;
}

function scoreColon() {
  return '<span class="score-colon" aria-hidden="true">:</span>';
}

/** Prochain match ouvert (coup d'envoi le plus proche) parmi ceux à pronostiquer. */
function pickNextOpenMatch(list) {
  const now = Date.now();
  return list
    .filter(m => !m.isLocked && !m.calendarClosed && (parseKickoffDate(m.kickoff_at)?.getTime() ?? 0) > now)
    .sort((a, b) => parseKickoffDate(a.kickoff_at) - parseKickoffDate(b.kickoff_at))[0] ?? null;
}

function progressHtml(filled, open) {
  const pending = open - filled;
  const bar = open <= 15
    ? `<div class="pronos-progress-segs" style="--n:${open}">${Array.from({ length: open }, (_, i) =>
        `<span class="${i < filled ? 'on' : ''}"></span>`).join('')}</div>`
    : `<div class="pronos-progress-bar"><span style="width:${Math.round((filled / open) * 100)}%"></span></div>`;
  return `<div class="pronos-progress" role="status">
    <div class="pronos-progress-head">
      <p class="pronos-progress-title">${pending > 0 ? `${pending} prono${pending > 1 ? 's' : ''} à poser` : 'Tous les pronos sont posés'}</p>
      <p class="pronos-progress-count"><strong>${filled}</strong>/${open}<span>pronos posés</span></p>
    </div>
    <div aria-hidden="true">${bar}</div>
  </div>`;
}
import { renderAvatarHtml } from './avatars.js';
import { configureFootballPages, openMatchPage, closeFootballPages } from './footballPages.js';
import { tapClub, closeClubSheet } from './clubSheet.js';
import { createDesk, resetDesk, pickStrip, WIDE_STRIP_SIZE } from './desktopMatches.js';
import { isDesktop, isUltrawide, onDesktopChange } from './layout.js';

const pendingPredictions = new Map();
const standingsCache = new Map();
const autoSaveTimers = new Map();
let lockRefreshTimer = null;
let liveRefreshTimer = null;
let liveRefreshCtx = null;
let liveRefreshBusy = false;
/** Badge « À pronostiquer » du dernier rendu, réaffiché sur l'onglet « Direct ». */
let lastPendingCount = 0;
/** Vue grand écran (affiche et frise) de l'onglet « À pronostiquer », sinon null. */
let desk = null;
let ui = { setActiveComp: () => {}, renderApp: async () => {} };

const LIVE_REFRESH_MS = 30000;
const LIVE_STATUSES = new Set(['live', 'inprogress', 'halftime', 'extra_time', 'penalties']);
const FINISHED_STATUSES = new Set(['finished', 'FT', 'ended']);
const LOCKED_STATUSES = new Set([...LIVE_STATUSES, ...FINISHED_STATUSES]);

/** Un prono saisi n'est pas encore arrivé au serveur. */
export function hasUnsavedPredictions() {
  return pendingPredictions.size > 0 || autoSaveTimers.size > 0;
}

export function resetMatchesUi() {
  pendingPredictions.clear();
  standingsCache.clear();
  closeClubSheet();
  closeFootballPages();
  stopMatchLockRefresh();
  stopLiveRefresh();
  closeDesk();
  resetDesk();
  resetLivePronos();
}

export function closeDesk() {
  desk?.destroy();
  desk = null;
}

function matchdayHeading(compCode, md, sectionMatches) {
  const names = [...new Set(sectionMatches.map(m => m.round_name).filter(Boolean))];
  if (names.length === 1) return names[0];
  const code = String(compCode ?? '').toUpperCase();
  const n = Number(md);
  if (code === 'LDC' && Number.isFinite(n) && n > 8) return 'Phase à élimination';
  return `Journée ${md}`;
}

function pickDisplayDuplicate(a, b) {
  if (a.prediction && !b.prediction) return a;
  if (b.prediction && !a.prediction) return b;
  return a.id < b.id ? a : b;
}

function dedupeMatchesForDisplay(list) {
  const byKey = new Map();
  for (const m of list) {
    const key = `${m.competition_id}|${m.matchday ?? ''}|${normTeamName(m.home_team_name)}|${normTeamName(m.away_team_name)}`;
    const existing = byKey.get(key);
    byKey.set(key, existing ? pickDisplayDuplicate(existing, m) : m);
  }
  return [...byKey.values()];
}

function resolveBsdTeamId(match, side, logoMap) {
  const direct = side === 'home' ? match.home_bsd_team_id : match.away_bsd_team_id;
  if (direct) return Number(direct);
  const name = side === 'home' ? match.home_team_name : match.away_team_name;
  return logoMap.get(normTeamName(name)) ?? null;
}

function scrollToMatchCard(matchId) {
  if (desk?.select(matchId)) return true;
  const card = document.querySelector(`.match-card[data-match="${matchId}"]`);
  if (!card) return false;
  card.classList.add('match-card-highlight');
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.querySelector('input[data-side="home"]')?.focus({ preventScroll: true });
  setTimeout(() => card.classList.remove('match-card-highlight'), 5000);
  return true;
}

/**
 * Passe sur l'onglet et le championnat où le match est affiché (« À pronostiquer » masque
 * ceux qui ont commencé). Faux s'il n'y a rien à changer : un nouveau rendu n'aiderait pas.
 */
async function ensureMatchVisible(state, matchId) {
  if (!matchId || !state.group?.id) return false;

  const all = await matches.list(state.group.id, {});
  const found = all.find(m => m.id === matchId);
  if (!found) return false;

  const tab = isLiveMatch(found) ? 'direct' : 'tous';
  if (state.matchesTab === tab && sameCompId(state.activeComp, found.competition_id)) return false;
  state.matchesTab = tab;
  ui.setActiveComp(found.competition_id);
  return true;
}

async function focusMatchAfterRender(state, matchId, attempt = 0) {
  if (!matchId) return;
  if (scrollToMatchCard(matchId)) return;

  if (attempt >= 4) {
    showToast('Match introuvable — calendrier peut-être expiré', 'error');
    return;
  }

  if (attempt === 1) {
    const ok = await ensureMatchVisible(state, matchId);
    if (ok) {
      state.scrollToMatchId = matchId;
      await ui.renderApp();
      return;
    }
  }

  setTimeout(() => focusMatchAfterRender(state, matchId, attempt + 1), 200);
}

async function onPronosToggleClick(e, state) {
  if (e.target.closest('input, button, .team-clickable')) return;
  const card = e.currentTarget;
  const hint = card.querySelector('.finished-toggle-hint');
  const existing = card.querySelector('.pronos-panel');

  if (existing) {
    existing.remove();
    card.classList.remove('pronos-open');
    if (hint) hint.textContent = 'Voir les pronos du groupe';
    return;
  }

  const matchId = Number(card.dataset.match);
  card.classList.add('pronos-open');
  if (hint) hint.textContent = 'Fermer ▲';

  const panel = document.createElement('div');
  panel.className = 'pronos-panel';
  panel.innerHTML = '<div class="pronos-loading">Chargement…</div>';
  card.appendChild(panel);

  try {
    const { predictions } = await matches.groupPredictions(state.group.id, matchId);
    panel.innerHTML = pronosPanelHtml(predictions);
  } catch (err) {
    panel.remove();
    card.classList.remove('pronos-open');
    if (hint) hint.textContent = 'Voir les pronos du groupe';
    showToast(err.message, 'error');
  }
}

function pronosPanelHtml(predictions) {
  if (!predictions.length) {
    return '<div class="pronos-panel-empty">Aucun pronostic posé</div>';
  }
  const LABELS = { exact: 'Score exact', diff: 'Bon écart', winner: 'Bon vainqueur', miss: 'Raté' };
  const rows = predictions.map(p => {
    const pts = p.points ?? null;
    const avatarContent = (p.avatar && p.avatar.trim())
      ? renderAvatarHtml(p.avatar, p.display_name, p.profile_color, 'sm')
      : initials(p.display_name);
    const ptsHtml = pts !== null
      ? `<span class="prono-pts${pts > 0 ? ' is-scored' : ''}">${pts > 0 ? '+' : ''}${pts} pt${pts !== 1 ? 's' : ''}</span>`
      : '';
    const scoreText = p.home_score !== null
      ? `${p.home_score}–${p.away_score}${p.points_detail ? ` · ${LABELS[p.points_detail] ?? p.points_detail}` : ''}`
      : null;
    return `<div class="prono-row">
      <span class="prono-avatar">${avatarContent}</span>
      <div class="prono-info">
        <span class="prono-name">${escapeHtml(p.display_name)}</span>
        <span class="prono-score${scoreText ? '' : ' prono-none'}">${scoreText ?? 'Pas de prono'}</span>
      </div>
      ${ptsHtml}
    </div>`;
  }).join('');
  return `<div class="pronos-panel-header">Pronos du groupe · ${predictions.length}</div>${rows}`;
}

function getOfficialStandings(groupId, competitionId) {
  const key = `${groupId}:${competitionId}`;
  let pending = standingsCache.get(key);
  if (!pending) {
    pending = standings.official(groupId, competitionId);
    standingsCache.set(key, pending);
    pending.catch(() => {
      if (standingsCache.get(key) === pending) standingsCache.delete(key);
    });
  }
  return pending;
}

function findStandingRow(rows, teamId, teamName) {
  const id = Number(teamId);
  if (Number.isFinite(id) && id > 0) {
    const byId = rows.find(r => Number(r.team_id) === id);
    if (byId) return byId;
  }
  const key = normTeamName(teamName);
  if (!key) return null;
  return rows.find(r => normTeamName(r.team_name) === key) ?? null;
}

function teamClickableHtml(name, teamId, m, side) {
  const idAttr = teamId != null && teamId !== '' ? String(Number(teamId)) : '';
  const classes = side === 'away' ? 'team right team-clickable' : 'team team-clickable';
  const nameHtml = `<span class="team-name" title="${escapeHtml(name)}">${escapeHtml(displayTeamName(name))}</span>`;
  const crest = teamCrest(name, m.comp_code, teamId);
  const inner = side === 'away' ? `${nameHtml}${crest}` : `${crest}${nameHtml}`;
  return `<div class="${classes}" role="button" tabindex="0" data-team-id="${idAttr}" data-team-name="${escapeHtml(name)}" data-comp-code="${escapeHtml(m.comp_code ?? '')}" data-competition-id="${m.competition_id ?? ''}">${inner}</div>`;
}

// Réduit la police d'un nom de club jusqu'à ce qu'aucun mot ne déborde et
// que le nom tienne sur 2 lignes (s'adapte au zoom texte du téléphone).
export function fitTeamNames(root) {
  root.querySelectorAll('.team-name').forEach((node) => {
    node.style.fontSize = '';
    const base = parseFloat(getComputedStyle(node).fontSize);
    const lineH = base * 1.15;
    let size = base;
    const overflows = () => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > lineH * (size / base) * 2 + 2;
    node.classList.remove('team-name--hyphen');
    while (overflows() && size > base * 0.78) {
      size -= 0.5;
      node.style.fontSize = `${size}px`;
    }
    // Dernier recours : césure propre (« Bourne-mouth ») plutôt qu'un débordement.
    if (overflows()) node.classList.add('team-name--hyphen');
  });
}

let fitResizeTimer = null;
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    clearTimeout(fitResizeTimer);
    fitResizeTimer = setTimeout(() => fitTeamNames(document), 150);
  });
}

function bindTeamSheetClicks(el, state) {
  el.querySelectorAll('.team-clickable').forEach((node) => {
    const open = (e) => {
      e.stopPropagation();
      tapClub(node, {
        groupId: state.group.id,
        teamId: node.dataset.teamId,
        teamName: node.dataset.teamName,
        compCode: node.dataset.compCode,
        competitionId: node.dataset.competitionId,
      }, loadStanding);
    };
    node.addEventListener('click', open);
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      open(e);
    });
  });
  el.querySelectorAll('.match-info-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openMatchPage({ groupId: state.group.id, matchId: Number(btn.dataset.match) });
    });
  });
  el.querySelectorAll('.follow-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMatchFollow(btn);
    });
  });
}

const BELL_PATH = '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4" fill="none"/>';

function followChipHtml(on) {
  return `<span class="follow-chip${on ? ' is-on' : ''}"><svg width="13" height="13" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BELL_PATH}</svg><span class="follow-chip-text">${on ? 'Suivi' : 'Suivre'}</span></span>`;
}

function followButtonHtml(m) {
  const on = Boolean(m.followed);
  const teams = `${escapeHtml(m.home_team_name)} – ${escapeHtml(m.away_team_name)}`;
  return `<button type="button" class="follow-btn" data-match="${m.id}" data-teams="${teams}" aria-pressed="${on}" aria-label="${on ? 'Ne plus suivre' : 'Suivre en direct'} : ${teams}">${followChipHtml(on)}</button>`;
}

function setFollowButtonState(btn, on) {
  btn.setAttribute('aria-pressed', String(on));
  const teams = btn.dataset.teams ?? '';
  btn.setAttribute('aria-label', `${on ? 'Ne plus suivre' : 'Suivre en direct'} : ${teams}`);
  btn.innerHTML = followChipHtml(on);
  btn.closest('.match-card')?.classList.toggle('is-followed', on);
}

async function toggleMatchFollow(btn) {
  if (btn.disabled) return;
  const next = btn.getAttribute('aria-pressed') !== 'true';
  btn.disabled = true;
  setFollowButtonState(btn, next);
  try {
    await liveFollows.set(Number(btn.dataset.match), next);
    const pushOff = typeof Notification === 'undefined' || Notification.permission !== 'granted';
    if (next && pushOff) {
      showToast('Match suivi. Active les notifications (cloche en haut) pour recevoir les alertes.');
    } else {
      showToast(next
        ? `Tu suis ${btn.dataset.teams} : alertes en direct activées`
        : `Tu ne suis plus ${btn.dataset.teams}`, 'success');
    }
  } catch (err) {
    setFollowButtonState(btn, !next);
    showToast(err.message || 'Impossible de modifier le suivi', 'error');
  } finally {
    btn.disabled = false;
  }
}

/** Ligne de classement officiel d'un club, ou null s'il n'y figure pas. */
async function loadStanding({ groupId, competitionId, teamId, teamName }) {
  if (!competitionId) return null;
  const rows = await getOfficialStandings(groupId, competitionId);
  return Array.isArray(rows) ? findStandingRow(rows, teamId, teamName) : null;
}

/**
 * Branche les pages Club / Match sur le classement, les pronos et la liste de matchs.
 * Hors de l'écran Matchs, `onPredict` doit d'abord y ramener.
 */
export function configurePages(state, onPredict = (matchId) => focusMatchAfterRender(state, matchId)) {
  configureFootballPages({
    loadStanding: (groupId, competitionId, teamId, teamName) =>
      loadStanding({ groupId, competitionId, teamId, teamName }),
    pronosHtml: pronosPanelHtml,
    onPredict,
  });
}

function matchInfoButtonHtml(m) {
  return `<button type="button" class="match-info-btn" data-match="${m.id}" aria-label="Compos, stats et tête-à-tête : ${escapeHtml(m.home_team_name)} – ${escapeHtml(m.away_team_name)}">
    <span class="match-info-chip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>Infos</span>
  </button>`;
}

export async function renderMatches(el, state, hooks = {}, options = {}) {
  ui = {
    setActiveComp: hooks.setActiveComp ?? ui.setActiveComp,
    renderApp: hooks.renderApp ?? ui.renderApp,
  };
  pendingPredictions.clear();
  standingsCache.clear();
  closeClubSheet();
  for (const timer of autoSaveTimers.values()) clearTimeout(timer);
  autoSaveTimers.clear();
  stopMatchLockRefresh();
  stopLiveRefresh();
  closeDesk();
  el.innerHTML = '<div class="empty-state">Chargement…</div>';
  try {
    const pendingScrollId = state.scrollToMatchId;
    if (pendingScrollId) await ensureMatchVisible(state, pendingScrollId);

    const isDirect = state.matchesTab === 'direct';
    const [rawList, logoMap, rawLive] = await Promise.all([
      matches.list(state.group.id, matchesListParams(state)),
      // Les matchs ont presque tous leur id BSD : ne pas bloquer l'écran pour les autres.
      buildTeamLogoMap(state.group.id, { maxWaitMs: 1000 }),
      // Compteur de l'onglet « Direct » : tous championnats confondus.
      isDirect ? null : matches.list(state.group.id, { window: 'live' }).catch(() => []),
    ]);
    const matchList = dedupeMatchesForDisplay(rawList);
    const liveTotal = (isDirect ? matchList : dedupeMatchesForDisplay(rawLive ?? [])).filter(isLiveMatch).length;

    if (isDirect) {
      renderDirectTab(el, state, hooks, matchList, logoMap, liveTotal, options);
      return;
    }

    if (!matchList.length) {
      el.innerHTML = `<div class="section-card"><div class="empty-state">Aucun calendrier disponible pour ce championnat.<br>La sync BSD se fait toutes les 6h.</div></div>`;
      return;
    }

    const comp = findCompetition(state.competitions, state.activeComp) ?? matchList[0];
    const season = matchList[0].season ?? comp.saisonActive ?? comp.saison_active ?? '2025-2026';
    const calendarClosed = matchList.every(m => m.calendarClosed ?? m.isLocked);
    const closedBanner = calendarClosed
      ? `<div class="calendar-closed-banner">
          <strong>Saison ${escapeHtml(season)} — calendrier fermé</strong>
          <span>Le calendrier 2026-2027 n'est pas encore disponible sur BSD. Tu peux consulter la saison passée ci-dessous, mais les pronostics sont terminés.</span>
        </div>`
      : '';

    const byMatchday = {};
    for (const m of matchList) {
      const s = m.season ?? m.saison_active ?? '2025-2026';
      const md = m.matchday ?? '?';
      const key = `${s}|${md}`;
      (byMatchday[key] ??= []).push(m);
    }

    const sortedMatchdays = Object.entries(byMatchday).sort(([a], [b]) => {
      const [seasonA, mdA] = a.split('|');
      const [seasonB, mdB] = b.split('|');
      if (seasonA !== seasonB) return seasonA.localeCompare(seasonB, 'fr');
      const na = Number(mdA);
      const nb = Number(mdB);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return String(mdA).localeCompare(String(mdB), 'fr');
    });

    const relevantPronoIds = relevantMatchIds(matchList);

    const currentDayOpen = matchList.filter(m => !m.isLocked && relevantPronoIds.has(m.id));
    const totalOpen = currentDayOpen.length;
    const totalPending = currentDayOpen.filter(m => {
      const h = m.prediction?.home_score ?? '';
      const a = m.prediction?.away_score ?? '';
      return h === '' || a === '';
    }).length;
    const totalFilled = totalOpen - totalPending;

    lastPendingCount = totalPending;
    const tabsHtml = matchesTabsHtml(state, totalPending, liveTotal);

    if (state.matchesTab === 'pronostiquer' && relevantPronoIds.size > 0 && isDesktop()) {
      renderDesk(el, state, hooks, options, { matchList, relevantIds: relevantPronoIds, logoMap, tabsHtml });
      return;
    }

    let bannerHtml = '';
    if (state.matchesTab === 'pronostiquer' && totalOpen > 0) {
      bannerHtml = progressHtml(totalFilled, totalOpen);
    }

    // Le prochain coup d'envoi est mis en avant en haut de l'onglet « À pronostiquer » (maquette v2.0).
    const heroMatch = state.matchesTab === 'pronostiquer' ? pickNextOpenMatch(currentDayOpen) : null;
    let heroHtml = '';
    if (heroMatch) {
      const heroComp = state.competitions.find(c => c.id === heroMatch.competition_id) ?? heroMatch;
      const heroCode = heroComp.code ?? heroComp.comp_code;
      heroHtml = `<section class="next-kickoff" aria-label="Prochain match à pronostiquer">
        <div class="next-kickoff-head">
          <p class="next-kickoff-kicker">Prochain coup d'envoi</p>
          <span class="next-kickoff-comp">${leagueDotHtml(heroCode)}${escapeHtml(heroComp.nom ?? heroCode ?? '')}</span>
        </div>
        ${matchCardHtml(heroMatch, logoMap, { hero: true })}
      </section>`;
    }

    let displayedMatchdays = sortedMatchdays;
    if (state.matchesTab === 'pronostiquer') {
      displayedMatchdays = sortedMatchdays
        .map(([key, ms]) => [key, ms.filter(m => relevantPronoIds.has(m.id) && m.id !== heroMatch?.id)])
        .filter(([, ms]) => ms.length > 0);
    }

    const sectionsHtml = displayedMatchdays
      .map(([key, ms]) => matchdaySectionHtml(key, ms, state, logoMap, calendarClosed))
      .join('');

    const emptyProno = state.matchesTab === 'pronostiquer' && displayedMatchdays.length === 0 && !heroMatch
      ? `<div class="section-card"><div class="empty-state">Aucun match à pronostiquer pour l'instant.</div></div>`
      : '';

    el.innerHTML = `${tabsHtml}${closedBanner}${bannerHtml}${heroHtml}${sectionsHtml}${emptyProno}`;
    bindMatchesView(el, state, hooks, options, { scrollToFirstOpen: !heroMatch });
  } catch (e) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(e.message)}</div>`;
  }
}

/** Matchs à pronostiquer maintenant : la journée en cours de chaque championnat, et la suivante si elle a commencé. */
function relevantMatchIds(matchList) {
  const ids = new Set();
  const byCompId = {};
  for (const m of matchList) (byCompId[m.competition_id] ??= []).push(m);
  for (const compMatches of Object.values(byCompId)) {
    const openByMd = {}, hasLockedInMd = {};
    for (const m of compMatches) {
      const md = m.matchday ?? '?';
      if (!m.isLocked) (openByMd[md] ??= []).push(m);
      else hasLockedInMd[md] = true;
    }
    const openMds = Object.keys(openByMd).sort((a, b) => Number(a) - Number(b));
    if (!openMds.length) continue;
    const currentMd = openMds[0];
    for (const m of openByMd[currentMd]) ids.add(m.id);
    if (hasLockedInMd[currentMd] && openMds[1]) {
      for (const m of openByMd[openMds[1]]) ids.add(m.id);
    }
  }
  return ids;
}

/** Grand écran : l'affiche et la frise remplacent la liste de cartes. */
function renderDesk(el, state, hooks, options, { matchList, relevantIds, logoMap, tabsHtml }) {
  const list = pickStrip(matchList, relevantIds, {
    minSize: isUltrawide() ? WIDE_STRIP_SIZE : 0,
    keepId: state.scrollToMatchId,
  });
  desk = createDesk({
    el, state, list, limited: !state.activeComp, relevantIds, logoMap, tabsHtml,
    tools: deskTools(state),
  });
  bindMatchesView(el, state, hooks, options, { scrollToFirstOpen: false });
}

/**
 * L'affiche seule, à côté du chat : le prochain match à pronostiquer, tous championnats confondus.
 * Faux s'il n'y a aucun match à montrer.
 */
export async function mountNextMatch(el, appState) {
  // L'onglet et le championnat choisis dans Matchs ne comptent pas ici.
  const state = { ...appState, matchesTab: 'pronostiquer', activeComp: null };
  const [raw, logoMap] = await Promise.all([
    matches.list(state.group.id, {}),
    buildTeamLogoMap(state.group.id, { maxWaitMs: 1000 }),
  ]);
  if (!el.isConnected) return true;
  const matchList = dedupeMatchesForDisplay(raw);
  const relevantIds = relevantMatchIds(matchList);
  const list = pickStrip(matchList, relevantIds);
  if (!list.length) return false;
  closeDesk();
  desk = createDesk({
    el, state, list, relevantIds, logoMap, solo: true,
    tools: { ...deskTools(state), onPending: () => {} },
  });
  startMatchLockRefresh(state);
  startLiveRefresh(el, state, {});
  liveRefreshCtx.solo = true;
  return true;
}

/** Ce que l'affiche emprunte aux cartes de match. */
function deskTools(state) {
  return {
    teamId: resolveBsdTeamId,
    isLive: isLiveMatch,
    isFinished: isFinishedMatch,
    minute: m => livePeriodInfo(m).minuteLabel,
    liveStatusHtml: deskLiveStatusHtml,
    liveCenterHtml: deskLiveHtml,
    patchLive: patchLiveCard,
    resultChip: resultChipHtml,
    followButton: followButtonHtml,
    infoButton: matchInfoButtonHtml,
    loadStanding,
    openPronos: matchId => openMatchPage({ groupId: state.group.id, matchId, tab: 'pronos' }),
    onPending: (n) => { lastPendingCount = n; },
    bind: (root) => {
      bindScoreInputs(root, state);
      bindTeamSheetClicks(root, state);
      decorateLiveCards(root);
    },
  };
}

function deskLiveStatusHtml(m) {
  const info = livePeriodInfo(m);
  return `<div class="live-status">
      <span class="live-pill${info.isBreak ? ' is-break' : ''}" data-live-pill><span class="live-dot"></span><span data-live-pill-text>${info.isBreak ? 'Mi-temps' : 'En direct'}</span></span>
      <span class="live-clock" data-live-clock${info.minuteLabel ? '' : ' hidden'}>${escapeHtml(info.minuteLabel)}</span>
    </div>`;
}

function deskLiveHtml(m) {
  return `<div class="desk-score" data-live-score aria-label="${escapeHtml(liveScoreAria(m))}">${liveScoreHtml(m)}</div>
    <div class="live-scorers" data-live-scorers hidden></div>
    <span class="live-now" data-live-now hidden></span>`;
}

function bindScoreInputs(root, state) {
  root.querySelectorAll('.score-pill input').forEach(input => {
    input.addEventListener('input', e => onScoreInput(e, state));
    input.addEventListener('change', e => onScoreInput(e, state));
  });
}

/** Sur ordinateur, les onglets rejoignent la barre du haut : tout tient sur une ligne. */
function placeMatchesTabs(el) {
  const bar = document.querySelector('.app-top');
  const tabs = el.querySelector('.matches-tabs');
  if (!bar || !tabs) return;
  bar.querySelector('.matches-tabs')?.remove();
  if (isDesktop()) bar.append(tabs);
}

function matchesListParams(state) {
  if (state.matchesTab === 'direct') return { window: 'live' };
  return state.activeComp ? { competitionId: state.activeComp } : {};
}

function matchesTabsHtml(state, totalPending, liveTotal) {
  const tab = state.matchesTab;
  return `<div class="matches-tabs">
      <button class="matches-tab${tab === 'pronostiquer' ? ' active' : ''}" data-matches-tab="pronostiquer">
        À pronostiquer${totalPending > 0 ? `<span class="matches-tab-badge">${totalPending}</span>` : ''}
      </button>
      <button class="matches-tab${tab === 'tous' ? ' active' : ''}" data-matches-tab="tous" aria-label="Tous les matchs">
        Tous<span class="matches-tab-long"> les matchs</span>
      </button>
      <button class="matches-tab matches-tab-live${tab === 'direct' ? ' active' : ''}${liveTotal > 0 ? '' : ' is-idle'}" data-matches-tab="direct"
        aria-label="En direct${liveTotal > 0 ? ` : ${liveTotal} match${liveTotal > 1 ? 's' : ''}` : ''}">
        <span class="live-dot" aria-hidden="true"></span>Direct${liveTotal > 0 ? `<span class="matches-tab-badge">${liveTotal}</span>` : ''}
      </button>
    </div>`;
}

/**
 * Onglet « Direct » : les matchs en cours de tous les championnats du groupe, puis ceux qui
 * viennent de finir ou qui commencent bientôt. Mêmes sections et cartes que les autres onglets.
 */
/** Matchs affichés par l'onglet « Direct » : en cours, du championnat filtré s'il y en a un. */
function directTabMatches(state, list) {
  return list.filter(m => isLiveMatch(m)
    && (state.liveComp == null || sameCompId(m.competition_id, state.liveComp)));
}

/** Grand écran : les matchs en cours, puis ceux qui viennent de finir. */
function directDeskMatches(state, list) {
  return list.filter(m => (isLiveMatch(m) || isFinishedMatch(m))
    && (state.liveComp == null || sameCompId(m.competition_id, state.liveComp)));
}

/** Change quand un match commence, finit ou disparaît, tous championnats confondus. */
function directKey(state, list) {
  return [directDeskMatches(state, list), list.filter(isLiveMatch)]
    .map(ms => ms.map(m => Number(m.id)).sort((a, b) => a - b).join(',')).join('|');
}

function renderDirectDesk(el, state, hooks, matchList, logoMap, liveTotal, options) {
  const comp = state.liveComp == null ? null : findCompetition(state.competitions, state.liveComp);
  const next = matchList.find(m => !m.isLocked && (comp == null || sameCompId(m.competition_id, state.liveComp)));
  const clock = next && formatKickoffLabel(next.kickoff_at);
  desk = createDesk({
    el, state, logoMap, direct: true,
    list: directDeskMatches(state, matchList),
    tabsHtml: matchesTabsHtml(state, lastPendingCount, liveTotal),
    emptyHtml: `<h2>Aucun match en direct${comp ? ` en ${escapeHtml(comp.nom ?? comp.code ?? '')}` : ''}</h2>
      <p>${clock ? `Prochain coup d'envoi : ${escapeHtml(displayTeamName(next.home_team_name))} – ${escapeHtml(displayTeamName(next.away_team_name))}, ${clock}` : "Les matchs apparaissent ici dès le coup d'envoi."}</p>`,
    tools: deskTools(state),
  });
  bindMatchesView(el, state, hooks, options, { scrollToFirstOpen: false });
  liveRefreshCtx.deskKey = directKey(state, matchList);
}

function renderDirectTab(el, state, hooks, matchList, logoMap, liveTotal, options) {
  const bySection = {};
  for (const m of directTabMatches(state, matchList)) {
    const s = m.season ?? m.saison_active ?? '';
    const key = `${s}|${m.matchday ?? '?'}|${m.competition_id}`;
    (bySection[key] ??= []).push(m);
  }
  if (isDesktop()) {
    renderDirectDesk(el, state, hooks, matchList, logoMap, liveTotal, options);
    return;
  }

  const compOrder = new Map(state.competitions.map((c, i) => [Number(c.id), i]));
  const firstKickoff = ms => Math.min(...ms.map(m => parseKickoffDate(m.kickoff_at)?.getTime() ?? Infinity));
  const sections = Object.entries(bySection).sort(([, a], [, b]) => {
    const oa = compOrder.get(Number(a[0].competition_id)) ?? 99;
    const ob = compOrder.get(Number(b[0].competition_id)) ?? 99;
    if (oa !== ob) return oa - ob;
    return firstKickoff(a) - firstKickoff(b);
  });

  // Matchs suivis en tête de leur section.
  for (const [, ms] of sections) {
    ms.sort((a, b) => Boolean(b.followed) - Boolean(a.followed));
  }

  const filterComp = state.liveComp == null ? null : findCompetition(state.competitions, state.liveComp);
  const emptyHtml = sections.length === 0
    ? `<div class="section-card"><div class="empty-state">${filterComp
      ? `Aucun match en direct en ${escapeHtml(filterComp.nom ?? filterComp.code ?? '')} pour l'instant.<br>Touche à nouveau le championnat pour voir tous les matchs en direct.`
      : `Aucun match en direct pour l'instant.<br>Les matchs apparaissent ici dès le coup d'envoi, tous championnats confondus.`}</div></div>`
    : '';
  const sectionsHtml = sections
    .map(([key, ms]) => matchdaySectionHtml(key, ms, state, logoMap, false))
    .join('');

  el.innerHTML = `${matchesTabsHtml(state, lastPendingCount, liveTotal)}${emptyHtml}${sectionsHtml}`;
  bindMatchesView(el, state, hooks, options, { scrollToFirstOpen: false });
}

function bindMatchesView(el, state, hooks, options, { scrollToFirstOpen }) {
  decorateLiveCards(el);
  if (el.querySelector('.match-card-live [data-live-scorers][hidden]')) checkLive();
  // Sur « Direct », les pastilles de championnat filtrent les matchs en cours (aucune = tous).
  const selectedComp = state.matchesTab === 'direct' ? state.liveComp : state.activeComp;
  document.querySelectorAll('.comp-grid .comp-pill[data-comp]').forEach(pill => {
    const on = selectedComp != null && sameCompId(pill.dataset.comp, selectedComp);
    pill.classList.toggle('active', on);
    pill.setAttribute('aria-pressed', on ? 'true' : 'false');
  });

  el.querySelectorAll('[data-matches-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.matchesTab;
      // En arrivant sur « Direct », on montre tous les matchs en cours.
      if (next === 'direct' && state.matchesTab !== 'direct') state.liveComp = null;
      state.matchesTab = next;
      renderMatches(el, state, hooks);
    });
  });

  placeMatchesTabs(el);

  // Sur grand écran, l'affiche et la frise branchent elles-mêmes leurs cartes à chaque dessin.
  if (!desk) {
    bindScoreInputs(el, state);
    el.querySelectorAll('.match-card-locked').forEach(card => bindPronosToggle(card, state));
    bindTeamSheetClicks(el, state);
    fitTeamNames(el);
    drawLivePronos(el, state);
  }
  configurePages(state);

  startMatchLockRefresh(state);
  startLiveRefresh(el, state, hooks);

  if (state.scrollToMatchId) {
    const id = state.scrollToMatchId;
    state.scrollToMatchId = null;
    focusMatchAfterRender(state, id);
  } else if (!options.background && scrollToFirstOpen) {
    const firstOpen = el.querySelector('.matchday-section.matchday-open');
    if (firstOpen) {
      requestAnimationFrame(() => {
        firstOpen.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }
}

function matchdaySectionHtml(key, ms, state, logoMap, calendarClosed) {
  const [mdSeason, md] = key.split('|');
  const sectionComp = state.competitions.find(c => c.id === ms[0].competition_id) ?? ms[0];
  const openMatches = ms.filter(m => !m.isLocked);
  const countdown = openMatches.find(m => formatCountdown(m.kickoff_at));
  const cd = countdown ? formatCountdown(countdown.kickoff_at) : '';
  const allLocked = openMatches.length === 0;
  const pendingInSection = openMatches.filter(m => {
    const h = m.prediction?.home_score ?? '';
    const a = m.prediction?.away_score ?? '';
    return h === '' || a === '';
  }).length;
  const sectionBadge = state.matchesTab === 'pronostiquer' && pendingInSection > 0
    ? `<span class="matches-section-badge">${pendingInSection} à faire</span>`
    : '';
  const sectionCode = sectionComp.code ?? sectionComp.comp_code;
  const liveCount = ms.filter(isLiveMatch).length;

  return `<div class="section-card matchday-section ${allLocked && liveCount === 0 ? 'matchday-past' : 'matchday-open'}" data-matchday="${md}" data-season="${escapeHtml(mdSeason)}">
    <div class="section-head">
      <div class="jn-wrap">
        <p class="jn-kicker">${leagueDotHtml(sectionCode)}${escapeHtml(sectionComp.nom ?? sectionCode ?? '')} · ${escapeHtml(mdSeason)}</p>
        <div class="jn">${escapeHtml(matchdayHeading(sectionCode, md, ms))}</div>
      </div>
      ${liveCount > 0
        ? `<div class="countdown-bubble live-count"><span class="live-dot"></span>${liveCount} en direct</div>`
        : sectionBadge || (cd ? `<div class="countdown-bubble">${cd}</div>` : allLocked ? `<div class="countdown-bubble locked">${calendarClosed ? 'Fermée' : 'Terminée'}</div>` : '')}
    </div>
    ${ms.map(m => matchCardHtml(m, logoMap)).join('')}
  </div>`;
}

function isFinishedMatch(m) {
  return Boolean(m.isLocked)
    && FINISHED_STATUSES.has(m.status)
    && m.home_score != null && m.away_score != null;
}

function isLiveMatch(m) {
  if (FINISHED_STATUSES.has(m.status)) return false;
  if (['postponed', 'cancelled', 'canceled'].includes(m.status)) return false;
  if (LIVE_STATUSES.has(m.status)) return true;
  // Repli si la base est en retard mais qu'un score est déjà présent après le coup d'envoi.
  if (!m.isLocked || m.home_score == null || m.away_score == null) return false;
  const kickoff = parseKickoffDate(m.kickoff_at)?.getTime();
  return Number.isFinite(kickoff) && kickoff <= Date.now();
}

function livePeriodInfo(m) {
  const periodRaw = String(m.live_period ?? '').trim().toLowerCase();
  const isBreak = ['halftime', 'half_time', 'ht', 'pause'].includes(periodRaw);
  const minuteRaw = m.live_minute == null || m.live_minute === '' ? NaN : Number(m.live_minute);
  const hasMinute = Number.isFinite(minuteRaw) && minuteRaw >= 0;
  let period = '';
  if (isBreak) period = 'Score à la pause';
  else if (['extra_time', 'extra-time', 'et', 'overtime'].includes(periodRaw)) period = 'Prolongations';
  else if (['penalties', 'penalty_shootout', 'pso', 'pen'].includes(periodRaw)) period = 'Tirs au but';
  else if (['1st_half', 'first_half', '1h', 'h1', '1st'].includes(periodRaw)) period = '1re mi-temps';
  else if (['2nd_half', 'second_half', '2h', 'h2', '2nd'].includes(periodRaw)) period = '2e mi-temps';
  else if (hasMinute) period = minuteRaw <= 45 ? '1re mi-temps' : '2e mi-temps';
  const minuteLabel = hasMinute ? `${Math.round(minuteRaw)}'` : (isBreak ? "45'" : '');
  const progressMinute = hasMinute ? minuteRaw : (isBreak ? 45 : null);
  const progress = progressMinute == null
    ? 0
    : Math.max(0, Math.min(100, Math.round((progressMinute / 90) * 100)));
  return { isBreak, period, minuteLabel, progress };
}

function liveHtText(m) {
  if (m.home_score_ht == null || m.away_score_ht == null) return '';
  return `Mi-temps ${m.home_score_ht}–${m.away_score_ht}`;
}

function liveScoreAria(m) {
  return `Score en direct ${m.home_score ?? '?'} à ${m.away_score ?? '?'}`;
}

function liveScoreHtml(m) {
  return `${escapeHtml(String(m.home_score ?? '–'))}${scoreColon()}${escapeHtml(String(m.away_score ?? '–'))}`;
}

function liveMatchCardHtml(m, logoMap, dataAttrs) {
  const pred = m.prediction;
  const info = livePeriodInfo(m);
  const homeTeamId = resolveBsdTeamId(m, 'home', logoMap);
  const awayTeamId = resolveBsdTeamId(m, 'away', logoMap);
  const pronoLine = pred
    ? `<div class="finished-prono">Mon prono <strong>${escapeHtml(String(pred.home_score))}:${escapeHtml(String(pred.away_score))}</strong></div>`
    : '<div class="finished-prono finished-no-prono">Pas de pronostic</div>';
  const htText = liveHtText(m);

  return `<div class="match-card match-card-live${info.isBreak ? ' is-break' : ''}${m.followed ? ' is-followed' : ''}" ${dataAttrs} data-locked="1">
    <div class="match-card-meta">
      <div class="live-status">
        <span class="live-pill${info.isBreak ? ' is-break' : ''}" data-live-pill><span class="live-dot"></span><span data-live-pill-text>${info.isBreak ? 'Mi-temps' : 'En direct'}</span></span>
        <span class="live-clock" data-live-clock${info.minuteLabel ? '' : ' hidden'}>${escapeHtml(info.minuteLabel)}</span>
        <span class="live-period" data-live-period${info.period ? '' : ' hidden'}>${escapeHtml(info.period)}</span>
      </div>
      <span class="match-card-meta-end">${followButtonHtml(m)}${matchInfoButtonHtml(m)}</span>
    </div>
    <div class="match-top">
      ${teamClickableHtml(m.home_team_name, homeTeamId, m, 'home')}
      <div class="score-mid">
        <div class="finished-result live-result" data-live-score aria-label="${escapeHtml(liveScoreAria(m))}">${liveScoreHtml(m)}</div>
      </div>
      ${teamClickableHtml(m.away_team_name, awayTeamId, m, 'away')}
    </div>
    <div class="live-scorers" data-live-scorers hidden></div>
    <div class="live-progress" data-live-progress aria-hidden="true"><span style="width:${info.progress}%"></span></div>
    <div class="match-card-foot">
      ${pronoLine}
      <span class="live-now" data-live-now hidden></span>
      <span class="live-ht" data-live-ht${htText ? '' : ' hidden'}>${escapeHtml(htText)}</span>
    </div>
    ${livePronosHtml(m.id)}
  </div>`;
}

function patchLiveCard(card, m) {
  const info = livePeriodInfo(m);
  card.dataset.status = m.status;
  card.classList.toggle('is-break', info.isBreak);

  const pill = card.querySelector('[data-live-pill]');
  if (pill) {
    pill.classList.toggle('is-break', info.isBreak);
    const label = pill.querySelector('[data-live-pill-text]');
    if (label) label.textContent = info.isBreak ? 'Mi-temps' : 'En direct';
  }

  const clock = card.querySelector('[data-live-clock]');
  if (clock) {
    clock.textContent = info.minuteLabel;
    clock.hidden = !info.minuteLabel;
  }

  const period = card.querySelector('[data-live-period]');
  if (period) {
    period.textContent = info.period;
    period.hidden = !info.period;
  }

  const score = card.querySelector('[data-live-score]');
  // Score inchangé : ne pas toucher au chiffre qu'un but est en train d'animer.
  if (score && score.textContent !== `${m.home_score ?? '–'}:${m.away_score ?? '–'}`) {
    score.innerHTML = liveScoreHtml(m);
    score.setAttribute('aria-label', liveScoreAria(m));
  }

  const progress = card.querySelector('[data-live-progress] span');
  if (progress) progress.style.width = `${info.progress}%`;

  const ht = card.querySelector('[data-live-ht]');
  if (ht) {
    const text = liveHtText(m);
    ht.textContent = text;
    ht.hidden = !text;
  }
}

function matchCardHtml(m, logoMap, { hero = false } = {}) {
  const pred = m.prediction;
  const h = pred?.home_score ?? '';
  const a = pred?.away_score ?? '';
  const filled = h !== '' && a !== '';
  const homeTeamId = resolveBsdTeamId(m, 'home', logoMap);
  const awayTeamId = resolveBsdTeamId(m, 'away', logoMap);
  const kickoffLabel = formatKickoffLabel(m.kickoff_at);
  const kickoffHtml = kickoffLabel ? `<div class="match-kickoff">${kickoffLabel}</div>` : '';
  const dataAttrs = `data-match="${m.id}" data-kickoff="${m.kickoff_at}" data-status="${m.status}" data-home-score="${h}" data-away-score="${a}"`;

  const isFinished = m.isLocked
    && FINISHED_STATUSES.has(m.status)
    && m.home_score !== null && m.away_score !== null;

  if (isFinished) {
    const pronoLine = pred
      ? `<div class="finished-prono">Mon prono <strong>${pred.home_score}:${pred.away_score}</strong></div>`
      : `<div class="finished-prono finished-no-prono">Pas de pronostic</div>`;

    return `<div class="match-card match-card-locked match-card-finished" ${dataAttrs} data-locked="1">
    <div class="match-card-meta">${kickoffHtml}<span class="match-card-meta-end">${pred ? resultChipHtml(pred) : ''}${matchInfoButtonHtml(m)}</span></div>
    <div class="match-top">
      ${teamClickableHtml(m.home_team_name, homeTeamId, m, 'home')}
      <div class="score-mid score-finished">
        <div class="finished-result" aria-label="Score réel ${m.home_score} à ${m.away_score}">${m.home_score}${scoreColon()}${m.away_score}</div>
      </div>
      ${teamClickableHtml(m.away_team_name, awayTeamId, m, 'away')}
    </div>
    <div class="match-card-foot">${pronoLine}<span class="finished-toggle-hint">Voir les pronos du groupe</span></div>
  </div>`;
  }

  if (isLiveMatch(m)) {
    return liveMatchCardHtml(m, logoMap, dataAttrs);
  }

  let bottom = 'à toi de jouer';
  let bottomClass = 'open';
  let resultChip = '';
  if (m.calendarClosed || (m.isLocked && !pred)) {
    bottom = m.calendarClosed ? 'saison fermée' : 'verrouillé';
    bottomClass = 'locked-closed';
  } else if (m.isLocked && pred?.points != null) {
    resultChip = resultChipHtml(pred);
    bottom = '';
    bottomClass = 'points';
  } else if (m.isLocked) {
    bottom = 'verrouillé';
    bottomClass = '';
  }

  const pronosHint = m.isLocked
    ? '<div class="finished-toggle-hint">Voir les pronos du groupe</div>'
    : '';

  const scoreCell = (side, val, team) => (m.isLocked
    ? (val !== '' ? val : '–')
    : `<input type="number" inputmode="numeric" min="0" max="20" data-side="${side}" data-match="${m.id}" value="${val}" placeholder="–" aria-label="Buts ${escapeHtml(team)}">`);

  const clock = hero ? kickoffClockParts(m.kickoff_at) : null;
  const countdown = hero ? formatCountdown(m.kickoff_at) : null;
  const heroHead = hero && clock
    ? `<div class="hero-clock" aria-label="Coup d'envoi ${clock.hour} h ${clock.minute}">${clock.hour}${scoreColon()}${clock.minute}</div>
       <p class="hero-when">${kickoffLabel}${countdown ? ` · pronos fermés ${countdown}` : ''}</p>`
    : kickoffHtml;

  const canFollow = !m.calendarClosed;
  return `<div class="match-card has-info-btn${canFollow ? ' has-follow-btn' : ''}${hero ? ' match-card-hero' : ''}${m.isLocked ? ' match-card-locked' : ''}${canFollow && m.followed ? ' is-followed' : ''}" ${dataAttrs} data-locked="${m.isLocked ? '1' : '0'}">
    ${canFollow ? followButtonHtml(m) : ''}
    ${matchInfoButtonHtml(m)}
    ${heroHead}
    <div class="match-top">
      ${teamClickableHtml(m.home_team_name, homeTeamId, m, 'home')}
      <div class="score-mid">
        <div class="score-pill ${filled ? 'filled' : ''}">${scoreCell('home', h, m.home_team_name)}</div>
        ${scoreColon()}
        <div class="score-pill ${filled ? 'filled' : ''}">${scoreCell('away', a, m.away_team_name)}</div>
      </div>
      ${teamClickableHtml(m.away_team_name, awayTeamId, m, 'away')}
    </div>
    <div class="match-bottom ${bottomClass}">${resultChip || bottom}</div>
    ${pronosHint}
  </div>`;
}

function isCardLocked(card) {
  if (card.dataset.locked === '1') return true;
  const kickoff = card.dataset.kickoff;
  if (!kickoff) return false;
  return new Date(kickoff) <= new Date() || LOCKED_STATUSES.has(card.dataset.status ?? '');
}

function lockMatchCard(card, state) {
  if (card.classList.contains('match-card-live')) return;
  if (!isCardLocked(card)) return;

  const matchId = Number(card.dataset.match);
  clearAutoSaveTimer(matchId);
  pendingPredictions.delete(matchId);
  if (desk?.has(matchId)) {
    desk.lock(matchId);
    return;
  }
  card.dataset.locked = '1';
  card.classList.add('match-card-locked');
  card.classList.remove('match-card-dirty');

  const homeIn = card.querySelector('[data-side="home"]');
  const awayIn = card.querySelector('[data-side="away"]');
  const h = homeIn?.value || card.dataset.homeScore || '';
  const a = awayIn?.value || card.dataset.awayScore || '';
  card.dataset.homeScore = h;
  card.dataset.awayScore = a;

  card.querySelectorAll('.score-pill').forEach((pill, i) => {
    pill.classList.remove('pending');
    const val = i === 0 ? h : a;
    pill.innerHTML = val !== '' ? val : '–';
  });

  const bottom = card.querySelector('.match-bottom');
  if (bottom) {
    bottom.textContent = 'verrouillé';
    bottom.className = 'match-bottom locked-closed';
  }

  ensurePronosHint(card);
  bindPronosToggle(card, state);
}

function ensurePronosHint(card) {
  if (card.querySelector('.finished-toggle-hint')) return;
  const hint = document.createElement('div');
  hint.className = 'finished-toggle-hint';
  hint.textContent = 'Voir les pronos du groupe';
  card.appendChild(hint);
}

function bindPronosToggle(card, state) {
  if (card.dataset.pronosBound === '1') return;
  card.dataset.pronosBound = '1';
  card.addEventListener('click', e => onPronosToggleClick(e, state));
}

function startMatchLockRefresh(state) {
  stopMatchLockRefresh();
  const tick = () => document.querySelectorAll('.match-card[data-kickoff]').forEach(card => lockMatchCard(card, state));
  tick();
  lockRefreshTimer = setInterval(tick, 10000);
}

function stopMatchLockRefresh() {
  if (lockRefreshTimer) clearInterval(lockRefreshTimer);
  lockRefreshTimer = null;
}

function needsLivePolling(el) {
  if (el.querySelector('.match-card-live')) return true;
  const now = Date.now();
  return [...el.querySelectorAll('.match-card[data-kickoff]')].some(card => {
    const status = card.dataset.status ?? '';
    if (FINISHED_STATUSES.has(status) || ['postponed', 'cancelled', 'canceled'].includes(status)) return false;
    const kickoff = parseKickoffDate(card.dataset.kickoff);
    const kickoffMs = kickoff?.getTime();
    return Number.isFinite(kickoffMs) && kickoffMs - now <= 10 * 60 * 1000;
  });
}

function canRerenderMatches(el) {
  if (hasUnsavedPredictions()) return false;
  if (el.querySelector('.pronos-panel, .team-clickable.is-open')) return false;
  const active = document.activeElement;
  if (active && el.contains(active) && active.matches?.('input, textarea, select')) return false;
  return ![...el.querySelectorAll('.score-pill input')].some(input => {
    const card = input.closest('.match-card');
    const saved = card?.dataset[input.dataset.side === 'home' ? 'homeScore' : 'awayScore'] ?? '';
    return String(input.value) !== String(saved);
  });
}

function startLiveRefresh(el, state, hooks) {
  stopLiveRefresh();
  liveRefreshCtx = { el, state, hooks };
  liveRefreshTimer = setInterval(() => {
    refreshLiveScores().catch(() => {});
  }, LIVE_REFRESH_MS);
}

function stopLiveRefresh() {
  if (liveRefreshTimer) clearInterval(liveRefreshTimer);
  liveRefreshTimer = null;
  liveRefreshCtx = null;
}

async function refreshLiveScores() {
  const ctx = liveRefreshCtx;
  if (!ctx || liveRefreshBusy) return;
  if (document.hidden) return;
  if (!ctx.el.isConnected) {
    stopLiveRefresh();
    return;
  }
  // « Direct » interroge toujours : un match qui commence doit apparaître même si la liste est vide.
  const isDirect = ctx.state.matchesTab === 'direct';
  if (!isDirect && !(desk ? desk.needsPolling() : needsLivePolling(ctx.el))) return;

  liveRefreshBusy = true;
  try {
    const raw = await matches.list(ctx.state.group.id, matchesListParams(ctx.state));
    // Avant de changer les scores affichés : c'est la veille qui anime un nouveau but.
    if (ctx.el.querySelector('.match-card-live')) await checkLive();
    if (liveRefreshCtx !== ctx) return;
    const fresh = dedupeMatchesForDisplay(raw);
    if (desk) {
      // Direct : un match commence, finit ou sort de la liste.
      const directChanged = isDirect && (ctx.deskKey !== directKey(ctx.state, fresh));
      const ended = desk.sync(fresh, id => pendingPredictions.has(id) || autoSaveTimers.has(id));
      decorateLiveCards(ctx.el);
      // Un match fini change les points et, parfois, la journée à pronostiquer.
      if ((isDirect ? directChanged : ended) && canRerenderMatches(ctx.el)) {
        if (ctx.solo) { await mountNextMatch(ctx.el, ctx.state); return; }
        stopLiveRefresh();
        await renderMatches(ctx.el, ctx.state, ctx.hooks, { background: true });
      }
      return;
    }
    const freshById = new Map(fresh.map(m => [m.id, m]));
    const cards = [...ctx.el.querySelectorAll('.match-card[data-match]')];
    let needsRerender = false;

    if (isDirect) {
      // Rafraîchir dès que l'ensemble des matchs en cours change (début ou fin de match).
      const shownIds = cards.map(c => Number(c.dataset.match)).sort((a, b) => a - b).join(',');
      const liveIds = directTabMatches(ctx.state, fresh).map(m => Number(m.id)).sort((a, b) => a - b).join(',');
      const liveTotalShown = Number(document.querySelector('.matches-tab-live .matches-tab-badge')?.textContent ?? 0);
      if (shownIds !== liveIds || liveTotalShown !== fresh.filter(isLiveMatch).length) needsRerender = true;
    }

    for (const card of cards) {
      const m = freshById.get(Number(card.dataset.match));
      if (!m) continue;
      const wasLive = card.classList.contains('match-card-live');
      const wasFinished = card.classList.contains('match-card-finished');
      if (wasLive !== isLiveMatch(m) || (!wasFinished && isFinishedMatch(m))) {
        needsRerender = true;
        break;
      }
    }

    const patchLiveCards = () => {
      for (const card of cards) {
        if (!card.classList.contains('match-card-live')) continue;
        const m = freshById.get(Number(card.dataset.match));
        if (m && isLiveMatch(m)) patchLiveCard(card, m);
      }
      decorateLiveCards(ctx.el);
      drawLivePronos(ctx.el, ctx.state);
    };

    if (!needsRerender) {
      patchLiveCards();
      return;
    }
    if (!canRerenderMatches(ctx.el)) {
      patchLiveCards();
      return;
    }

    stopLiveRefresh();
    await renderMatches(ctx.el, ctx.state, ctx.hooks, { background: true });
  } catch { /* silencieux : prochain tick */ }
  finally { liveRefreshBusy = false; }
}

if (typeof document !== 'undefined') {
  // Fenêtre élargie ou réduite : on passe d'une mise en page à l'autre, sauf saisie en cours.
  onDesktopChange(() => {
    const ctx = liveRefreshCtx;
    if (ctx?.el.isConnected && !ctx.solo && canRerenderMatches(ctx.el)) {
      renderMatches(ctx.el, ctx.state, ctx.hooks, { background: true });
    }
  });
  // La veille peut afficher un but avant le relevé des cartes : les points suivent aussitôt.
  onLiveUpdate(() => {
    if (!desk && liveRefreshCtx?.el.isConnected) drawLivePronos(liveRefreshCtx.el, liveRefreshCtx.state);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshLiveScores().catch(() => {});
  });
}

function clearAutoSaveTimer(matchId) {
  const timer = autoSaveTimers.get(matchId);
  if (timer) clearTimeout(timer);
  autoSaveTimers.delete(matchId);
}

function onScoreInput(e, state) {
  const matchId = Number(e.target.dataset.match);
  const card = e.target.closest('.match-card');
  if (isCardLocked(card)) return;
  const homeRaw = card.querySelector('[data-side="home"]').value;
  const awayRaw = card.querySelector('[data-side="away"]').value;

  if (homeRaw === '' || awayRaw === '') {
    clearAutoSaveTimer(matchId);
    pendingPredictions.delete(matchId);
    card.classList.remove('match-card-dirty');
    refreshCardScoreStyle(card);
    return;
  }

  // « change » suit « input » à la sortie du champ : rien de neuf à enregistrer.
  if (desk && !pendingPredictions.has(matchId)
    && homeRaw === card.dataset.homeScore && awayRaw === card.dataset.awayScore) return;

  pendingPredictions.set(matchId, {
    home: Number(homeRaw),
    away: Number(awayRaw),
  });
  desk?.setPrediction(matchId, { home: Number(homeRaw), away: Number(awayRaw) });
  card.classList.add('match-card-dirty');
  refreshCardScoreStyle(card);
  scheduleAutoSave(matchId, card, state);
}

function scheduleAutoSave(matchId, card, state) {
  clearAutoSaveTimer(matchId);
  autoSaveTimers.set(matchId, setTimeout(() => {
    autoSaveTimers.delete(matchId);
    saveMatchPrediction(matchId, card, state, { quiet: true });
  }, 700));
}

async function saveMatchPrediction(matchId, card, state, { quiet = false } = {}) {
  const scores = pendingPredictions.get(matchId);
  if (!scores) return true;

  try {
    await matches.predict(state.group.id, {
      matchId,
      homeScore: scores.home,
      awayScore: scores.away,
    });
    markCardSaved(card, scores);
    if (!quiet) showToast('Pronostic enregistré ✓', 'success');
    advanceToNextPrediction(card);
    return true;
  } catch (err) {
    showToast(err.message, 'error');
    // La frise ne doit pas annoncer un prono que le serveur a refusé.
    if (desk?.has(matchId)) {
      const { homeScore, awayScore } = card.dataset;
      desk.setPrediction(matchId, homeScore !== '' && awayScore !== '' ? { home: Number(homeScore), away: Number(awayScore) } : null);
    }
    return false;
  }
}

/** Texte au repos sous le score ; l'affiche se passe de l'invitation à jouer. */
function idleBottomText(card) {
  if (!card.matches('.desk-slab')) return 'à toi de jouer';
  return card.dataset.homeScore !== '' && card.dataset.awayScore !== '' ? 'enregistré ✓' : '';
}

function refreshCardScoreStyle(card) {
  const matchId = Number(card.dataset.match);
  const pending = pendingPredictions.get(matchId);
  const hasSaved = card.dataset.homeScore !== '' && card.dataset.awayScore !== '';
  const filled = pending != null || hasSaved;

  card.querySelectorAll('.score-pill').forEach(pill => {
    pill.classList.toggle('filled', filled);
    pill.classList.toggle('pending', pending != null);
  });

  const bottom = card.querySelector('.match-bottom');
  if (bottom && bottom.classList.contains('open')) {
    if (pending != null) bottom.textContent = 'enregistrement…';
    else if (hasSaved) bottom.textContent = 'enregistré ✓';
    else bottom.textContent = idleBottomText(card);
  }
}

function markCardSaved(card, scores = null) {
  const matchId = Number(card.dataset.match);
  const saved = scores ?? pendingPredictions.get(matchId);
  pendingPredictions.delete(matchId);
  card.classList.remove('match-card-dirty');
  if (saved) {
    card.dataset.homeScore = String(saved.home);
    card.dataset.awayScore = String(saved.away);
  }
  refreshCardScoreStyle(card);
  const bottom = card.querySelector('.match-bottom');
  if (bottom?.classList.contains('open')) {
    bottom.textContent = 'enregistré ✓';
    setTimeout(() => {
      if (!pendingPredictions.has(matchId) && bottom.classList.contains('open') && !isCardLocked(card)) {
        bottom.textContent = idleBottomText(card);
      }
    }, 1800);
  }
}

function advanceToNextPrediction(currentCard) {
  // Au clavier, on est souvent déjà sur le match suivant quand l'enregistrement aboutit.
  if (desk && !currentCard.contains(document.activeElement)) return;
  const allCards = [...document.querySelectorAll('.match-card:not(.match-card-locked)')];
  const idx = allCards.indexOf(currentCard);
  if (idx === -1) return;

  for (let i = idx + 1; i < allCards.length; i++) {
    const card = allCards[i];
    const homeInput = card.querySelector('[data-side="home"]');
    const awayInput = card.querySelector('[data-side="away"]');
    if (!homeInput && !awayInput) continue;
    const target = !homeInput?.value ? homeInput : (!awayInput?.value ? awayInput : null);
    if (!target) continue;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => target.focus(), 350);
    return;
  }
}
