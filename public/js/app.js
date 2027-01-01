import { auth, groups, matches, showToast, compId, sameCompId, loadSavedCompId, saveCompId, escapeHtml } from './api.js';
import { renderChatPage } from './chatUi.js';
import { refreshChatBadge, startChatUnread } from './chatUnread.js';
import './theme.js';
import { openAccountMenu, closeAccountMenu, userBadgeHtml } from './accountMenu.js';
import { renderProfile } from './profile.js';
import { renderChampionships } from './championships.js';
import { startLiveWatch } from './liveWatch.js';
import { renderSeasonXi } from './seasonXi.js';
import { renderNews } from './newsPage.js';
import { renderStandingsScreen, compPillsHtml } from './standingsUi.js';
import { renderMatches, resetMatchesUi, configurePages, mountNextMatch, closeDesk, hasUnsavedPredictions } from './matchesUi.js';
import { syncPushIfEnabled, notificationsEnabled, openNotificationPanel, parseNavFromPayload, stashNotificationDeepLinkFromUrl, consumePendingNav, registerPushHandlers, NOTIF_SCREENS, navigateToMatchDeepLink } from './notifications.js';
import { startBackNav } from './backNav.js';
import { startAppUpdate } from './appUpdate.js';
import { isDesktop, isTablet } from './layout.js';
import { footballPagesDepth, goBack as closeTopFootballPage, openMatchPage, openSearchPage } from './footballPages.js';
import { startMatchReminders, stopMatchReminders, handlePushPayload } from './reminders.js';
import { renderAuthScreen, renderPublicGroupOptions, formatMemberCount } from './authUi.js';

const state = {
  user: null,
  group: null,
  myGroups: [],
  competitions: [],
  activeComp: null,
  screen: 'matches',
  matchesTab: 'pronostiquer',
  /** Filtre championnat de l'onglet « Direct » (null = tous les matchs en cours). */
  liveComp: null,
  /** Filtre championnat des actus (null = toutes). */
  newsComp: null,
  newsTab: 'france',
  standingsTab: 'general',
  standingsCompId: null,
  duelUserA: null,
  duelUserB: null,
  scrollToMatchId: null,
};

const app = document.getElementById('app');

export async function init() {
  if (!auth.isLoggedIn()) {
    stashNotificationDeepLinkFromUrl();
    renderAuth();
    return;
  }
  try {
    state.user = await auth.me();
    state.myGroups = await groups.list();
    if (state.myGroups.length === 0) {
      renderOnboarding();
      return;
    }
    const savedGroupId = localStorage.getItem('matchday_group');
    const groupId = savedGroupId && state.myGroups.find(g => g.id == savedGroupId)
      ? savedGroupId : state.myGroups[0].id;
    await loadGroup(groupId);
    await handleInviteDeepLink();
    const pendingNav = consumePendingNav();
    if (pendingNav) await applyPendingNav(pendingNav);
    else await handleNotificationDeepLink();
    await syncPushIfEnabled();
    startMatchReminders(state, openMatchFromNotif);
    renderApp();
  } catch (err) {
    auth.logout();
    renderAuth();
    throw err;
  }
}

async function pickCompetitionWithMatches(groupId, competitions) {
  if (!competitions.length) return null;
  try {
    const list = await matches.list(groupId, {});
    const open = list.filter(m => !m.isLocked);
    if (open.length) {
      open.sort((a, b) => new Date(a.kickoff_at) - new Date(b.kickoff_at));
      return compId(open[0].competition_id);
    }
    if (list.length) return compId(list[0].competition_id);
  } catch { /* ignore */ }
  return compId(competitions[0]?.id);
}

function activeCompStorageKey(groupId) {
  return `matchday_active_comp_${groupId}`;
}

function setActiveComp(competitionId) {
  const id = compId(competitionId);
  if (id == null) return;
  state.activeComp = id;
  if (state.group?.id) saveCompId(activeCompStorageKey(state.group.id), id);
}

async function loadGroup(groupId) {
  stopMatchReminders();
  state.group = await groups.get(groupId);
  state.competitions = state.group.competitions ?? [];
  const saved = loadSavedCompId(activeCompStorageKey(groupId), state.competitions);
  state.activeComp = saved ?? await pickCompetitionWithMatches(groupId, state.competitions);
  if (state.activeComp != null) saveCompId(activeCompStorageKey(groupId), state.activeComp);
  localStorage.setItem('matchday_group', groupId);
  if (notificationsEnabled()) {
    startMatchReminders(state, openMatchFromNotif);
  }
}

async function applyPendingNav(nav) {
  if (!nav) return false;

  if (nav.groupId && state.myGroups.some(g => g.id === nav.groupId) && state.group?.id !== nav.groupId) {
    await loadGroup(nav.groupId);
  }
  if (nav.competitionId) setActiveComp(nav.competitionId);
  state.screen = !nav.matchId && nav.screen === 'standings' ? 'standings' : 'matches';
  state.scrollToMatchId = nav.matchId ?? null;
  return true;
}

async function goToMatch(nav) {
  const target = parseNavFromPayload(nav) ?? consumePendingNav();
  if (!target?.matchId && !target?.groupId && !target?.competitionId && target?.screen !== 'standings') {
    state.screen = 'matches';
    state.scrollToMatchId = null;
    await renderApp();
    return;
  }

  await applyPendingNav(target);
  await renderApp();

  if (target.matchId && !document.querySelector(`.match-card[data-match="${target.matchId}"]`)) {
    try {
      const all = await matches.list(state.group.id, {});
      const found = all.find(m => m.id === target.matchId);
      if (found) {
        setActiveComp(found.competition_id);
        state.scrollToMatchId = target.matchId;
        await renderApp();
      }
    } catch { /* ignore */ }
  }
}

function goToMatches() {
  goToMatch(null);
}

async function handleNotificationDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const matchId = params.get('match');
  const screen = params.get('screen');
  if (!matchId && !NOTIF_SCREENS.has(screen)) return;

  history.replaceState(history.state, '', window.location.pathname);
  await applyPendingNav({
    matchId: matchId ? Number(matchId) : null,
    groupId: params.get('group') ? Number(params.get('group')) : null,
    competitionId: params.get('comp') ? Number(params.get('comp')) : null,
    screen,
  });
}

function setAuthPage(on) {
  document.body.classList.toggle('auth-page', on);
}

function renderAuth() {
  renderAuthScreen({
    setAuthPage,
    onLoggedIn: async (data) => {
      auth.setToken(data.token);
      state.user = data.user;
      setAuthPage(false);
      sessionStorage.removeItem('matchday_pending_join');
      await init();
    },
  });
}

function renderOnboarding() {
  setAuthPage(false);
  app.innerHTML = `<div class="app-shell"><div class="section-card">
    <div class="section-head"><div class="jn">Bienvenue sur Matchday !</div></div>
    <p style="color:var(--ink-soft);font-size:14px;margin-bottom:16px">Crée un groupe ou rejoins-en un avec un code.</p>
    <button class="btn btn-primary" id="create-group-btn">Créer un groupe</button>
    <button class="btn btn-secondary" id="join-group-btn">Rejoindre un groupe</button>
  </div></div>`;

  document.getElementById('create-group-btn').onclick = renderCreateGroup;
  document.getElementById('join-group-btn').onclick = renderJoinGroup;
}

async function renderCreateGroup() {
  const allComps = await groups.competitions();
  app.innerHTML = `<div class="app-shell"><div class="section-card">
    <div class="section-head"><div class="jn">Nouveau groupe</div></div>
    <div class="form-group"><label>Nom du groupe</label><input id="group-name"></div>
    <label style="font-size:12px;font-weight:700;color:var(--ink-soft)">Championnats à suivre</label>
    <div class="comp-check" id="comp-checks">
      ${allComps.map(c => `<label><input type="checkbox" value="${c.id}"><span>${c.emoji} ${c.nom}</span></label>`).join('')}
    </div>
    <label class="comp-check" style="margin-top:12px">
      <input type="checkbox" id="group-public" checked>
      <span>Groupe public (visible à l'inscription)</span>
    </label>
    <button class="btn btn-primary" id="submit-group">Créer</button>
    <div class="error-msg hidden" id="group-error"></div>
  </div></div>`;

  document.getElementById('submit-group').onclick = async () => {
    const name = document.getElementById('group-name').value.trim();
    const competitionIds = [...document.querySelectorAll('#comp-checks input:checked')].map(i => Number(i.value));
    if (!name || !competitionIds.length) {
      document.getElementById('group-error').textContent = 'Nom et au moins 1 championnat requis';
      document.getElementById('group-error').classList.remove('hidden');
      return;
    }
    try {
      const g = await groups.create({
        name,
        competitionIds,
        isPublic: document.getElementById('group-public').checked,
      });
      state.myGroups = await groups.list();
      await loadGroup(g.id);
      renderApp();
    } catch (e) {
      document.getElementById('group-error').textContent = e.message;
      document.getElementById('group-error').classList.remove('hidden');
    }
  };
}

async function renderJoinGroup() {
  setAuthPage(false);
  let publicGroups = [];
  try {
    publicGroups = await groups.publicList();
  } catch { /* ignore */ }

  const joinUi = { mode: publicGroups.length ? 'pick' : 'code' };

  app.innerHTML = `<div class="app-shell"><div class="section-card">
    <div class="section-head"><div class="jn">Rejoindre un groupe</div></div>
    ${publicGroups.length ? `
      <div class="auth-subtabs" style="margin-bottom:12px">
        <button type="button" class="auth-subtab ${joinUi.mode === 'pick' ? 'active' : ''}" data-join="pick">Choisir un groupe</button>
        <button type="button" class="auth-subtab ${joinUi.mode === 'code' ? 'active' : ''}" data-join="code">Code d'accès</button>
      </div>
      <div id="join-pick" class="${joinUi.mode === 'pick' ? '' : 'hidden'}">
        ${renderPublicGroupOptions(publicGroups)}
      </div>
    ` : ''}
    <div id="join-code" class="${joinUi.mode === 'code' ? '' : 'hidden'}">
      <div class="form-group"><label>Code d'invitation</label><input id="invite-code" style="text-transform:uppercase"></div>
    </div>
    <button class="btn btn-primary" id="join-submit">Rejoindre</button>
    <div class="error-msg hidden" id="join-error"></div>
  </div></div>`;

  document.querySelectorAll('[data-join]').forEach(btn => {
    btn.onclick = () => {
      joinUi.mode = btn.dataset.join;
      document.querySelectorAll('[data-join]').forEach(b => b.classList.toggle('active', b.dataset.join === joinUi.mode));
      document.getElementById('join-pick')?.classList.toggle('hidden', joinUi.mode !== 'pick');
      document.getElementById('join-code')?.classList.toggle('hidden', joinUi.mode !== 'code');
    };
  });

  document.getElementById('join-submit').onclick = async () => {
    try {
      let g;
      if (joinUi.mode === 'pick') {
        const groupId = document.getElementById('public-group')?.value;
        if (!groupId) throw new Error('Choisis un groupe');
        g = await groups.join({ groupId: Number(groupId) });
      } else {
        const code = document.getElementById('invite-code').value.trim();
        if (!code) throw new Error('Entre un code d\'accès');
        g = await groups.join({ inviteCode: code });
      }
      state.myGroups = await groups.list();
      await loadGroup(g.id);
      renderApp();
    } catch (e) {
      document.getElementById('join-error').textContent = e.message;
      document.getElementById('join-error').classList.remove('hidden');
    }
  };
}

function headerHtml() {
  const notifOn = notificationsEnabled();
  const name = state.user?.displayName ?? 'Joueur';

  return `<div class="header">
    <div class="header-left">
      <div class="header-brand">
        <h1 class="title"><img src="/icons/matchday-logo-dark.svg?v=7" alt="Matchday" class="header-wordmark" width="98" height="19"></h1>
        <button type="button" class="group-tag" id="switch-group" aria-label="Changer de groupe (groupe actuel : ${escapeHtml(state.group?.name ?? 'Groupe')})">
          ${escapeHtml(state.group?.name ?? 'Groupe')}
        </button>
      </div>
    </div>
    <div class="header-right">
      <button type="button" class="header-round-btn" id="header-search" aria-label="Rechercher un joueur, un club, une ligue" title="Rechercher">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      </button>
      <button type="button" class="header-round-btn bell ${notifOn ? 'active' : ''}" id="header-notifications" aria-label="Rappels de match${notifOn ? ' (activés)' : ''}" title="Rappels de match">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/></svg>
      </button>
      <button type="button" class="header-account ${state.screen === 'profile' ? 'active' : ''}" id="header-account" aria-haspopup="menu" aria-expanded="false" aria-label="Compte de ${escapeHtml(name)}">
        ${userBadgeHtml(state.user, 'user-badge-header')}
      </button>
    </div>
  </div>`;
}

/** Depuis un autre écran que Matchs, « pronostiquer » doit d'abord y ramener. */
function predictFromElsewhere(matchId) {
  state.matchesTab = 'tous';
  goToMatch({ matchId });
}

function openSearch() {
  closeGroupSwitcher();
  closeAccountMenu();
  if (state.screen !== 'matches') configurePages(state, predictFromElsewhere);
  openSearchPage({
    groupId: state.group.id,
    userId: state.user?.id,
    onCompetition: (id) => {
      resetMatchesUi();
      setActiveComp(id);
      state.screen = 'championships';
      renderApp();
    },
    onMember: (id) => {
      resetMatchesUi();
      if (Number(id) === Number(state.user?.id)) {
        state.screen = 'profile';
      } else {
        state.screen = 'standings';
        state.standingsTab = 'duel';
        state.duelUserA = state.user.id;
        state.duelUserB = id;
      }
      renderApp();
    },
  });
}

function attachHeaderEvents() {
  document.getElementById('header-search')?.addEventListener('click', openSearch);

  document.getElementById('header-account')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeGroupSwitcher();
    openAccountMenu(e.currentTarget, {
      user: state.user,
      groupName: state.group?.name,
      onProfile: () => { state.screen = 'profile'; renderApp(); },
      onLogout: () => { auth.logout(); window.location.reload(); },
    });
  });

  document.getElementById('header-notifications')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeGroupSwitcher();
    closeAccountMenu();
    const btn = document.getElementById('header-notifications');
    openNotificationPanel(btn, {
      groupId: state.group?.id,
      onEnabled: () => {
        btn.classList.add('active');
        startMatchReminders(state, openMatchFromNotif);
        renderApp();
      },
      onDisabled: () => {
        btn.classList.remove('active');
        stopMatchReminders();
        document.querySelectorAll('.reminder-banner').forEach(el => el.remove());
        renderApp();
      },
      // Suivi modifié depuis la feuille : les cloches des cartes doivent suivre.
      onFollowChange: () => renderApp(),
    });
  });

  document.getElementById('switch-group')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openGroupSwitcher();
  });
}

function getInviteCode(group) {
  return (group?.inviteCode || group?.invite_code || '').toUpperCase();
}

function buildInviteLink(code) {
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('join', code);
  return url.toString();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copié !');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast('Copié !');
  }
}

async function handleInviteDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const code = (params.get('join') || params.get('invite') || '').trim().toUpperCase();
  if (!code) return;

  history.replaceState(history.state, '', window.location.pathname);
  try {
    const g = await groups.join({ inviteCode: code });
    state.myGroups = await groups.list();
    await loadGroup(g.id);
    showToast(`Bienvenue dans « ${g.name} » !`);
    renderApp();
  } catch (e) {
    showToast(e.message || 'Code invalide');
    openGroupSwitcher(code);
  }
}

function openInviteShareModal(group) {
  document.getElementById('invite-share-modal')?.remove();
  const code = getInviteCode(group);
  if (!code) return;
  const link = buildInviteLink(code);
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(link)}`;

  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="invite-share-modal">
      <div class="modal-sheet invite-share-sheet">
        <div class="modal-head">
          <span class="jn">Inviter — ${escapeHtml(group.name)}</span>
          <button type="button" class="modal-close" id="close-invite-share" aria-label="Fermer">✕</button>
        </div>
        <p class="invite-share-code">Code : <strong>${code}</strong></p>
        <img src="${qrUrl}" alt="" class="invite-qr" width="180" height="180">
        <p class="invite-share-link">${escapeHtml(link)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" id="copy-invite-link">Copier le lien</button>
          <button type="button" class="btn btn-primary" id="native-share-invite">Partager</button>
        </div>
      </div>
    </div>
  `);

  const modal = document.getElementById('invite-share-modal');
  const close = () => modal.remove();
  document.getElementById('close-invite-share').onclick = close;
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.getElementById('copy-invite-link').onclick = () => copyText(link);
  document.getElementById('native-share-invite').onclick = async () => {
    const shareData = {
      title: 'Matchday',
      text: `Rejoins mon groupe « ${group.name} » sur Matchday ! Code : ${code}`,
      url: link,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch { /* annulé */ }
    } else {
      await copyText(link);
    }
  };
}

function renderGroupCard(g) {
  const isActive = g.id === state.group?.id;
  const code = getInviteCode(g);
  const shareBlock = code ? `
      <div class="group-share">
        <span class="group-code">Code : ${code}</span>
        <div class="group-share-actions">
          <button type="button" class="group-share-btn" data-copy-code="${code}">📋 Copier</button>
          <button type="button" class="group-share-btn" data-share-group="${g.id}">🔗 Lien + QR</button>
        </div>
        ${g.isPublic ? '<span class="group-public-hint">Groupe public — aussi visible à l\'inscription</span>' : ''}
      </div>
    ` : '';

  return `
    <div class="group-card ${isActive ? 'active' : ''}">
      <button type="button" class="group-card-select" data-group-id="${g.id}">
        <div class="group-card-header">
          <span class="group-list-name">${escapeHtml(g.name)}</span>
          ${isActive ? '<span class="group-list-badge">Actif</span>' : ''}
        </div>
        <span class="group-card-meta">${formatMemberCount(g.memberCount)}</span>
      </button>
      ${shareBlock}
    </div>
  `;
}

function groupSwitcherHtml() {
  return `<div class="modal-overlay hidden" id="group-modal">
    <div class="modal-sheet">
      <div class="modal-head">
        <span class="jn">Mes groupes</span>
        <button type="button" class="modal-close" id="close-group-modal" aria-label="Fermer">✕</button>
      </div>
      <div class="group-list" id="group-list"></div>
      <div class="modal-section">
        <span class="modal-section-label">Rejoindre avec un code</span>
        <div class="modal-inline-form">
          <input id="modal-join-code" placeholder="EX. CDM7X2K" autocomplete="off">
          <button type="button" class="btn btn-primary" id="modal-join-submit">Rejoindre</button>
        </div>
        <div class="error-msg hidden" id="modal-join-error"></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" id="modal-create-group">Créer un groupe</button>
      </div>
    </div>
  </div>`;
}

async function openGroupSwitcher(prefillCode = '') {
  let modal = document.getElementById('group-modal');
  if (!modal) {
    document.body.insertAdjacentHTML('beforeend', groupSwitcherHtml());
    modal = document.getElementById('group-modal');
    document.getElementById('close-group-modal').onclick = closeGroupSwitcher;
    modal.addEventListener('click', (e) => { if (e.target === modal) closeGroupSwitcher(); });
    document.getElementById('modal-create-group').onclick = () => { closeGroupSwitcher(); renderCreateGroup(); };
    document.getElementById('modal-join-submit').onclick = async () => {
      const errEl = document.getElementById('modal-join-error');
      const code = document.getElementById('modal-join-code').value.trim();
      errEl.classList.add('hidden');
      if (!code) {
        errEl.textContent = 'Entre un code d\'invitation';
        errEl.classList.remove('hidden');
        return;
      }
      try {
        const g = await groups.join({ inviteCode: code });
        state.myGroups = await groups.list();
        await loadGroup(g.id);
        closeGroupSwitcher();
        showToast(`Groupe « ${g.name} » rejoint !`);
        renderApp();
      } catch (e) {
        errEl.textContent = e.message || 'Code invalide';
        errEl.classList.remove('hidden');
      }
    };
  }

  try {
    state.myGroups = await groups.list();
  } catch { /* garde la liste en cache */ }

  const list = document.getElementById('group-list');
  list.innerHTML = state.myGroups.map(renderGroupCard).join('');

  list.querySelectorAll('[data-group-id]').forEach(btn => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.groupId);
      if (id === state.group?.id) { closeGroupSwitcher(); return; }
      await loadGroup(id);
      closeGroupSwitcher();
      showToast(`Groupe « ${state.group.name} »`);
      renderApp();
    };
  });

  list.querySelectorAll('[data-copy-code]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      copyText(btn.dataset.copyCode);
    };
  });

  list.querySelectorAll('[data-share-group]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const group = state.myGroups.find(g => g.id === Number(btn.dataset.shareGroup));
      if (group) openInviteShareModal(group);
    };
  });

  const joinInput = document.getElementById('modal-join-code');
  if (joinInput) joinInput.value = prefillCode;
  document.getElementById('modal-join-error')?.classList.add('hidden');

  modal.classList.remove('hidden');
}

function closeGroupSwitcher() {
  document.getElementById('group-modal')?.classList.add('hidden');
}

function navHtml() {
  // Icônes au trait (currentColor) : elles suivent la couleur active et le thème.
  const items = [
    { id: 'matches', label: 'Matchs', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 8l3.8 2.8-1.45 4.4h-4.7L8.2 10.8zM12 8V3M15.8 10.8l4.8-1.5M14.35 15.2l2.95 4.1M9.65 15.2L6.7 19.3M8.2 10.8L3.4 9.3"/>' },
    { id: 'championships', label: 'Ligues', icon: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1a3 3 0 0 0 3.2 3M17 6h3v1a3 3 0 0 1-3.2 3M12 14v3M8 20h8M9.5 17h5v3h-5z"/>' },
    { id: 'standings', label: 'Classement', icon: '<path d="M9 20V9h6v11M3 20v-7h6M15 15h6v5M2 20h20"/><path d="M12 3v3"/>' },
    { id: 'chat', label: 'Chat', icon: '<path d="M4 5h16v11H9l-5 4z"/>' },
    { id: 'news', label: 'Actus', icon: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2h-1M7.5 9h6M7.5 12.5h6M7.5 16h3.5"/>' },
    { id: 'profile', label: 'Profil', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>' },
  ];
  return `<nav class="bottom-nav" aria-label="Navigation principale">${items.map(i => {
    // « Mon 11 » s'ouvre depuis le profil : son onglet reste allumé.
    const active = (state.screen === 'seasonxi' ? 'profile' : state.screen) === i.id;
    return `<button type="button" class="nav-item ${active ? 'active' : ''}" data-nav="${i.id}"${active ? ' aria-current="page"' : ''}>
      <div><svg class="nav-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i.icon}</svg>${i.id === 'chat' ? '<b class="nav-badge" data-chat-badge hidden><span aria-hidden="true"></span><span class="sr-only"></span></b>' : ''}</div><span class="nav-label">${i.label}</span>
    </button>`;
  }).join('')}</nav>`;
}

// Barre du bas façon pilule : elle se replie sur l'onglet actif quand on
// descend, et ne se redéploie que si on remonte ou qu'on appuie dessus
// (elle reste repliée quand le défilement s'arrête).
const NAV_COLLAPSE_MIN_Y = 80;   // pas de repli tout en haut de page
const NAV_SCROLL_DELTA = 8;      // ignore les micro-mouvements
let navLastY = 0;

function setNavCollapsed(collapsed) {
  document.querySelector('.bottom-nav')?.classList.toggle('is-collapsed', collapsed);
}

function onNavScroll() {
  const y = window.scrollY;
  const dy = y - navLastY;
  if (Math.abs(dy) < NAV_SCROLL_DELTA) return;
  navLastY = y;
  // Sur tablette, la barre est un rail à gauche : elle ne se replie jamais.
  setNavCollapsed(!isTablet() && dy > 0 && y > NAV_COLLAPSE_MIN_Y);
}

window.addEventListener('scroll', onNavScroll, { passive: true });
// La hauteur de la barre bouge après le rendu (polices, logos, onglets) : on la suit.
const appTopObserver = new ResizeObserver(syncAppTopOffset);

function syncAppTopOffset() {
  const bar = document.querySelector('.app-top');
  const h = bar ? Math.round(bar.getBoundingClientRect().height) : 0;
  document.documentElement.style.setProperty('--app-sticky-offset', `${h}px`);
}

function openProfile() {
  state.screen = 'profile';
  window.scrollTo({ top: 0 });
  renderApp();
}

function openSeasonXi() {
  state.screen = 'seasonxi';
  window.scrollTo({ top: 0 });
  renderApp();
}

async function renderApp() {
  setAuthPage(false);
  closeAccountMenu();
  app.innerHTML = `<div class="app-shell">
    <div class="app-top">
      ${headerHtml()}
      ${['matches', 'championships', 'news'].includes(state.screen) ? compPillsHtml(state) : ''}
    </div>
    ${state.screen === 'seasonxi' ? `<button type="button" class="screen-back" id="back-to-profile">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Profil
    </button>` : ''}
    <div id="screen-content" class="screen-${state.screen}"></div>
  </div>${navHtml()}`;
  appTopObserver.disconnect();
  appTopObserver.observe(document.querySelector('.app-top'));
  syncAppTopOffset();
  refreshChatBadge();

  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.onclick = () => {
      // Barre repliée : le premier appui la redéploie, sans naviguer.
      const nav = btn.closest('.bottom-nav');
      if (nav?.classList.contains('is-collapsed') && !isTablet()) {
        nav.classList.remove('is-collapsed');
        return;
      }
      resetMatchesUi();
      // Retoucher « Matchs » depuis cette page revient à « À pronostiquer », en haut.
      if (btn.dataset.nav === 'matches' && state.screen === 'matches') {
        state.matchesTab = 'pronostiquer';
        window.scrollTo({ top: 0 });
      }
      state.screen = btn.dataset.nav;
      renderApp();
    };
  });
  document.getElementById('back-to-profile')?.addEventListener('click', openProfile);
  document.querySelectorAll('[data-comp]').forEach(btn => {
    btn.onclick = () => {
      if (state.screen === 'news') {
        state.newsComp = sameCompId(state.newsComp, btn.dataset.comp) ? null : compId(btn.dataset.comp);
        window.scrollTo({ top: 0 });
        renderApp();
        return;
      }
      // Sur « Direct », un championnat filtre les matchs en cours ; le retoucher les montre tous.
      if (state.screen === 'matches' && state.matchesTab === 'direct') {
        state.liveComp = state.liveComp != null && sameCompId(state.liveComp, btn.dataset.comp)
          ? null
          : compId(btn.dataset.comp);
        renderApp();
        return;
      }
      // Ligues, sur ordinateur, montre toujours un championnat : le retoucher ne change rien.
      if (state.screen === 'championships' && isDesktop() && sameCompId(state.activeComp, btn.dataset.comp)) return;
      if (state.activeComp != null && sameCompId(state.activeComp, btn.dataset.comp)) {
        state.activeComp = null;
      } else {
        setActiveComp(btn.dataset.comp);
      }
      renderApp();
    };
  });

  requestAnimationFrame(() => {
    syncAppTopOffset();
    const pill = document.querySelector('.comp-pill.active');
    const grid = pill?.closest('.comp-grid');
    if (!pill || !grid) return;
    const left = pill.offsetLeft - (grid.clientWidth - pill.offsetWidth) / 2;
    grid.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
  });

  attachHeaderEvents();

  const content = document.getElementById('screen-content');
  switch (state.screen) {
    case 'matches': await renderMatches(content, state, { setActiveComp, renderApp }); break;
    case 'championships':
      // Les pages Match et Club s'ouvrent aussi d'ici : pronostiquer ramène à la liste des matchs.
      configurePages(state, predictFromElsewhere);
      await renderChampionships(content, state);
      break;
    case 'standings': await renderStandingsScreen(content, state); break;
    case 'chat':
      configurePages(state, predictFromElsewhere);
      await renderChatPage(content, state, { mount: mountNextMatch, close: closeDesk });
      break;
    case 'news': await renderNews(content, state); break;
    case 'seasonxi': await renderSeasonXi(content, state); break;
    case 'profile': await renderProfile(content, state, renderApp, { onSeasonXi: openSeasonXi }); break;
  }
}


function openMatchFromNotif(nav) {
  if (parseNavFromPayload(nav)?.matchId) {
    navigateToMatchDeepLink(nav);
    return;
  }
  goToMatch(nav);
}

/** Ce que le retour du téléphone peut fermer, du fond vers le dessus. */
function backLayers() {
  const layers = [];
  if (state.group && state.screen !== 'matches') {
    layers.push(() => { resetMatchesUi(); state.screen = 'matches'; renderApp(); });
  }
  if (state.group && state.screen === 'seasonxi') layers.push(openProfile);
  // Formulaires plein écran « Nouveau groupe » / « Rejoindre un groupe ».
  if (document.querySelector('#submit-group, #join-submit')) {
    layers.push(() => (state.group ? renderApp() : renderOnboarding()));
  }
  const otpBack = document.getElementById('otp-back');
  if (otpBack) layers.push(() => otpBack.click());
  for (let i = 0; i < footballPagesDepth(); i += 1) layers.push(closeTopFootballPage);
  document.querySelectorAll('.modal-overlay:not(.hidden)').forEach((modal) => {
    layers.push(() => modal.querySelector('.modal-close, .perso-done')?.click());
  });
  if (document.getElementById('account-menu')) layers.push(closeAccountMenu);
  return layers;
}

startLiveWatch({
  getGroupId: () => (document.querySelector('.app-shell') ? state.group?.id : null),
  onOpen: (matchId) => {
    if (state.screen !== 'matches') configurePages(state, predictFromElsewhere);
    openMatchPage({ groupId: state.group.id, matchId });
  },
});

startChatUnread({
  getUserId: () => state.user?.id,
  getGroupId: () => (document.querySelector('.app-shell') ? state.group?.id : null),
  isChatOpen: () => state.screen === 'chat',
});

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
startBackNav({
  layers: backLayers,
  // App installée sur Android : le retour depuis l'accueil la ferme, on demande confirmation.
  confirmExit: !isIos && window.matchMedia('(display-mode: standalone)').matches,
  onExitAttempt: () => showToast('Encore un retour pour quitter'),
});

startAppUpdate({ isLoggedIn: auth.isLoggedIn(), hasUnsaved: hasUnsavedPredictions });

registerPushHandlers({
  onNav: openMatchFromNotif,
  onPush: (payload) => {
    if (state.user && state.group) handlePushPayload(payload, state, openMatchFromNotif);
  },
});

init();