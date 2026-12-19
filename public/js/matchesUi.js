import {
  matches, showToast, teamCrest, formatCountdown, formatKickoffLabel,
  initials, buildTeamLogoMap, normTeamName, findCompetition, escapeHtml, displayTeamName,
  standings, kickoffClockParts, leagueDotHtml, parseKickoffDate,
} from './api.js';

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
import { zoneBucket, ldcZoneFromRow, formStripHtml, ZONE_LEGEND_LDC } from './championships.js';

const pendingPredictions = new Map();
const standingsCache = new Map();
const autoSaveTimers = new Map();
let lockRefreshTimer = null;
let clubSheetSeq = 0;
let ui = { setActiveComp: () => {}, renderApp: async () => {} };

const LOCKED_STATUSES = new Set(['live', 'inprogress', 'finished', 'FT', 'ended']);

export function resetMatchesUi() {
  pendingPredictions.clear();
  standingsCache.clear();
  closeClubSheet();
  stopMatchLockRefresh();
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
  const card = document.querySelector(`.match-card[data-match="${matchId}"]`);
  if (!card) return false;
  card.classList.add('match-card-highlight');
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.querySelector('input[data-side="home"]')?.focus({ preventScroll: true });
  setTimeout(() => card.classList.remove('match-card-highlight'), 5000);
  return true;
}

async function ensureMatchVisible(state, matchId) {
  if (!matchId || !state.group?.id) return false;

  let list = await matches.list(state.group.id, state.activeComp ? { competitionId: state.activeComp } : {});
  if (list.some(m => m.id === matchId)) return true;

  const all = await matches.list(state.group.id, {});
  const found = all.find(m => m.id === matchId);
  if (!found) return false;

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

function zoneForRow(row, compCode) {
  const isLdc = String(compCode ?? '').toUpperCase() === 'LDC';
  const key = isLdc ? ldcZoneFromRow(row) : zoneBucket(row.zone_key, row.zone_label);
  const label = isLdc
    ? (ZONE_LEGEND_LDC.find(z => z.id === key)?.label ?? '')
    : (row.zone_label ?? '');
  return { key, label };
}

function clubSheetBodyHtml(row, compCode) {
  if (!row) {
    return '<div class="empty-state">Classement pas encore synchronisé.</div>';
  }
  const { key: zoneKey, label: zoneLabel } = zoneForRow(row, compCode);
  const zoneClass = zoneKey ? ` zone-${zoneKey}` : '';
  const gd = (row.goals_for ?? 0) - (row.goals_against ?? 0);
  const gdStr = gd > 0 ? `+${gd}` : String(gd);
  const gdClass = gd > 0 ? 'positive' : gd < 0 ? 'negative' : '';
  const formHtml = formStripHtml(row.form, { hidden: false });

  return `
    <div class="club-sheet-meta">
      <span class="club-sheet-pos${zoneClass}">${row.position ?? '–'}</span>
      ${zoneLabel ? `<span class="club-sheet-zone${zoneClass}">${escapeHtml(zoneLabel)}</span>` : ''}
    </div>
    <div class="club-sheet-points">
      <span class="duel-score-num">${row.points ?? 0}</span>
      <span class="club-sheet-points-lbl">Points</span>
    </div>
    <div class="club-sheet-stats">
      <div class="club-sheet-stat"><span class="club-sheet-stat-val">${row.played ?? 0}</span><span class="club-sheet-stat-lbl">Joués</span></div>
      <div class="club-sheet-stat"><span class="club-sheet-stat-val">${row.won ?? 0}</span><span class="club-sheet-stat-lbl">V</span></div>
      <div class="club-sheet-stat"><span class="club-sheet-stat-val">${row.drawn ?? 0}</span><span class="club-sheet-stat-lbl">N</span></div>
      <div class="club-sheet-stat"><span class="club-sheet-stat-val">${row.lost ?? 0}</span><span class="club-sheet-stat-lbl">D</span></div>
      <div class="club-sheet-stat"><span class="club-sheet-stat-val">${row.goals_for ?? 0}</span><span class="club-sheet-stat-lbl">Buts pour</span></div>
      <div class="club-sheet-stat"><span class="club-sheet-stat-val">${row.goals_against ?? 0}</span><span class="club-sheet-stat-lbl">Buts contre</span></div>
      <div class="club-sheet-stat"><span class="club-sheet-stat-val ${gdClass}">${gdStr}</span><span class="club-sheet-stat-lbl">Diff.</span></div>
    </div>
    <div class="club-sheet-sep"></div>
    <div class="club-sheet-form-title">5 derniers matchs</div>
    ${formHtml || '<div class="club-sheet-form-empty">Aucun match récent.</div>'}
  `;
}

function onClubSheetKeydown(e) {
  if (e.key === 'Escape') closeClubSheet();
}

function closeClubSheet() {
  clubSheetSeq += 1;
  document.removeEventListener('keydown', onClubSheetKeydown);
  document.getElementById('club-sheet-modal')?.remove();
}

function openClubSheet({ groupId, teamId, teamName, compCode, competitionId }) {
  closeClubSheet();
  const seq = clubSheetSeq;
  const crestId = Number(teamId);
  const crest = teamCrest(teamName, compCode, Number.isFinite(crestId) && crestId > 0 ? crestId : null);

  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="club-sheet-modal">
      <div class="modal-sheet club-sheet" role="dialog" aria-modal="true" aria-labelledby="club-sheet-name">
        <div class="modal-head">
          <div class="club-sheet-title">
            <span class="club-sheet-crest">${crest}</span>
            <span class="jn" id="club-sheet-name">${escapeHtml(teamName)}</span>
          </div>
          <button type="button" class="modal-close" id="club-sheet-close" aria-label="Fermer">✕</button>
        </div>
        <div class="club-sheet-body" id="club-sheet-body">
          <div class="club-sheet-loading">Chargement…</div>
        </div>
      </div>
    </div>
  `);

  const modal = document.getElementById('club-sheet-modal');
  document.getElementById('club-sheet-close').onclick = closeClubSheet;
  modal.addEventListener('click', (e) => { if (e.target === modal) closeClubSheet(); });
  document.addEventListener('keydown', onClubSheetKeydown);

  fillClubSheet(seq, { groupId, teamId, teamName, compCode, competitionId });
}

async function fillClubSheet(seq, { groupId, teamId, teamName, compCode, competitionId }) {
  const body = () => document.getElementById('club-sheet-body');
  try {
    const rows = await getOfficialStandings(groupId, competitionId);
    if (seq !== clubSheetSeq) return;
    const el = body();
    if (!el) return;
    if (!Array.isArray(rows) || !rows.length) {
      el.innerHTML = clubSheetBodyHtml(null, compCode);
      return;
    }
    const row = findStandingRow(rows, teamId, teamName);
    el.innerHTML = clubSheetBodyHtml(row, compCode);
  } catch (err) {
    if (seq !== clubSheetSeq) return;
    showToast(err.message, 'error');
    const el = body();
    if (el) el.innerHTML = clubSheetBodyHtml(null, compCode);
  }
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
      openClubSheet({
        groupId: state.group.id,
        teamId: node.dataset.teamId,
        teamName: node.dataset.teamName,
        compCode: node.dataset.compCode,
        competitionId: node.dataset.competitionId,
      });
    };
    node.addEventListener('click', open);
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      open(e);
    });
  });
}

export async function renderMatches(el, state, hooks = {}) {
  ui = {
    setActiveComp: hooks.setActiveComp ?? ui.setActiveComp,
    renderApp: hooks.renderApp ?? ui.renderApp,
  };
  pendingPredictions.clear();
  standingsCache.clear();
  for (const timer of autoSaveTimers.values()) clearTimeout(timer);
  autoSaveTimers.clear();
  stopMatchLockRefresh();
  el.innerHTML = '<div class="empty-state">Chargement…</div>';
  try {
    const pendingScrollId = state.scrollToMatchId;
    if (pendingScrollId) await ensureMatchVisible(state, pendingScrollId);

    const params = state.activeComp ? { competitionId: state.activeComp } : {};
    const [rawList, logoMap] = await Promise.all([
      matches.list(state.group.id, params),
      // Les matchs ont presque tous leur id BSD : ne pas bloquer l'écran pour les autres.
      buildTeamLogoMap(state.group.id, { maxWaitMs: 1000 }),
    ]);
    const matchList = dedupeMatchesForDisplay(rawList);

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

    const relevantPronoIds = new Set();
    {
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
        for (const m of openByMd[currentMd]) relevantPronoIds.add(m.id);
        if (hasLockedInMd[currentMd] && openMds[1]) {
          for (const m of openByMd[openMds[1]]) relevantPronoIds.add(m.id);
        }
      }
    }

    const currentDayOpen = matchList.filter(m => !m.isLocked && relevantPronoIds.has(m.id));
    const totalOpen = currentDayOpen.length;
    const totalPending = currentDayOpen.filter(m => {
      const h = m.prediction?.home_score ?? '';
      const a = m.prediction?.away_score ?? '';
      return h === '' || a === '';
    }).length;
    const totalFilled = totalOpen - totalPending;

    const tabsHtml = `<div class="matches-tabs">
      <button class="matches-tab${state.matchesTab === 'pronostiquer' ? ' active' : ''}" data-matches-tab="pronostiquer">
        À pronostiquer${totalPending > 0 ? `<span class="matches-tab-badge">${totalPending}</span>` : ''}
      </button>
      <button class="matches-tab${state.matchesTab === 'tous' ? ' active' : ''}" data-matches-tab="tous">
        Tous les matchs
      </button>
    </div>`;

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

    const sectionsHtml = displayedMatchdays.map(([key, ms]) => {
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

      return `<div class="section-card matchday-section ${allLocked ? 'matchday-past' : 'matchday-open'}" data-matchday="${md}" data-season="${escapeHtml(mdSeason)}">
        <div class="section-head">
          <div class="jn-wrap">
            <p class="jn-kicker">${leagueDotHtml(sectionCode)}${escapeHtml(sectionComp.nom ?? sectionCode ?? '')} · ${escapeHtml(mdSeason)}</p>
            <div class="jn">${escapeHtml(matchdayHeading(sectionCode, md, ms))}</div>
          </div>
          ${sectionBadge || (cd ? `<div class="countdown-bubble">${cd}</div>` : allLocked ? `<div class="countdown-bubble locked">${calendarClosed ? 'Fermée' : 'Terminée'}</div>` : '')}
        </div>
        ${ms.map(m => matchCardHtml(m, logoMap)).join('')}
      </div>`;
    }).join('');

    const emptyProno = state.matchesTab === 'pronostiquer' && displayedMatchdays.length === 0 && !heroMatch
      ? `<div class="section-card"><div class="empty-state">Aucun match à pronostiquer pour l'instant.</div></div>`
      : '';

    el.innerHTML = `${tabsHtml}${closedBanner}${bannerHtml}${heroHtml}${sectionsHtml}${emptyProno}`;

    el.querySelectorAll('[data-matches-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.matchesTab = btn.dataset.matchesTab;
        renderMatches(el, state, hooks);
      });
    });

    el.querySelectorAll('.score-pill input').forEach(input => {
      input.addEventListener('input', e => onScoreInput(e, state));
      input.addEventListener('change', e => onScoreInput(e, state));
    });

    el.querySelectorAll('.match-card-locked').forEach(card => bindPronosToggle(card, state));
    bindTeamSheetClicks(el, state);
    fitTeamNames(el);

    startMatchLockRefresh(state);

    if (state.scrollToMatchId) {
      const id = state.scrollToMatchId;
      state.scrollToMatchId = null;
      focusMatchAfterRender(state, id);
    } else {
      const firstOpen = el.querySelector('.matchday-section.matchday-open');
      if (firstOpen && !heroMatch) {
        requestAnimationFrame(() => {
          firstOpen.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    }
  } catch (e) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(e.message)}</div>`;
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
    && ['finished', 'FT', 'ended'].includes(m.status)
    && m.home_score !== null && m.away_score !== null;

  if (isFinished) {
    const pronoLine = pred
      ? `<div class="finished-prono">Mon prono <strong>${pred.home_score}:${pred.away_score}</strong></div>`
      : `<div class="finished-prono finished-no-prono">Pas de pronostic</div>`;

    return `<div class="match-card match-card-locked match-card-finished" ${dataAttrs} data-locked="1">
    <div class="match-card-meta">${kickoffHtml}${pred ? resultChipHtml(pred) : ''}</div>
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

  return `<div class="match-card${hero ? ' match-card-hero' : ''}${m.isLocked ? ' match-card-locked' : ''}" ${dataAttrs} data-locked="${m.isLocked ? '1' : '0'}">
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
  if (!isCardLocked(card)) return;

  const matchId = Number(card.dataset.match);
  clearAutoSaveTimer(matchId);
  pendingPredictions.delete(matchId);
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

  pendingPredictions.set(matchId, {
    home: Number(homeRaw),
    away: Number(awayRaw),
  });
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
    return false;
  }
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
    else bottom.textContent = 'à toi de jouer';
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
        bottom.textContent = 'à toi de jouer';
      }
    }, 1800);
  }
}

function advanceToNextPrediction(currentCard) {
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
