import { auth, groups, news, seasonXi, standings, specialBets, showToast, compLogoHtml, escapeHtml } from './api.js';
import { getTheme, setTheme } from './theme.js';
import { notificationsEnabled } from './notifications.js';
import { openNewsSources, sourcesSummary } from './newsSources.js';
import { menuIcon, userBadgeHtml } from './accountMenu.js';
import { profileDeskHtml } from './desktopProfile.js';
import { fitDeskNames } from './desktopMatches.js';
import { xiLineup } from './seasonXi.js';
import { isDesktop, onDesktopChange } from './layout.js';

import { computeBadges, formatRankingExport } from './badges.js';

import {

  AVATAR_GROUPS,

  formatClubAvatar,

  isClubAvatar,

  renderAvatarHtml,

  renderClubCrestHtml,

} from './avatars.js';



export { AVATAR_GROUPS };

const svg = (d, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PENCIL_ICON = svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 15);
const CHEVRON_ICON = `<span class="settings-chevron">${svg('<path d="M9 6l6 6-6 6"/>')}</span>`;
const BELL_ICON = svg('<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>', 18);
const NEWS_ICON = svg('<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2h-1M7.5 9h6M7.5 12.5h6M7.5 16h3.5"/>', 18);
const PITCH_ICON = svg('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 12h18"/><circle cx="12" cy="12" r="3"/>', 18);
const LOCK_ICON = `<span class="champion-bet-lock" role="img" aria-label="Verrouillé">${svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')}</span>`;
// Garde le sélecteur de thème du profil aligné quand le thème change ailleurs (menu du compte).
window.addEventListener('matchday:theme', (e) => {
  document.querySelectorAll('.settings-card .seg-option[data-theme]').forEach(b => {
    const on = b.dataset.theme === e.detail;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
});

const SHARE_ICON = svg('<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>', 18);



export const PROFILE_COLORS = [

  '#6B3FD6', '#2D8B57', '#E0532E', '#1C6FD0', '#C9701F',

  '#E91E63', '#009688', '#FF9800', '#795548', '#607D8B',

];



function renderEmojiGrid(emojis, currentAvatar) {

  return emojis.map(e => `

    <button type="button" class="avatar-choice ${currentAvatar === e ? 'active' : ''}" data-avatar="${e}" data-kind="emoji">${e}</button>

  `).join('');

}



function renderClubGrid(teams, currentAvatar, filterCompId = null) {

  const list = filterCompId ? teams.filter(t => t.competition_id === filterCompId) : teams;

  if (!list.length) {

    return '<div class="avatar-clubs-empty">Aucun club pour ce championnat</div>';

  }

  return list.map(team => {

    const value = formatClubAvatar(team);

    const crest = renderClubCrestHtml(

      {
        teamId: team.team_id,
        logoUrl: team.logo_url,
        compCode: team.comp_code,
        label: team.short_name,
        teamName: team.team_name,
      },

      { title: team.team_name }

    );

    return `<button type="button" class="avatar-club-choice ${currentAvatar === value ? 'active' : ''}"

      data-avatar="${value}" data-kind="club" title="${team.team_name}">

      ${crest}

      <span class="avatar-club-name">${team.short_name || team.team_name}</span>

      <span class="avatar-club-comp">${team.comp_nom}</span>

    </button>`;

  }).join('');

}



function detectInitialTab(currentAvatar) {

  if (isClubAvatar(currentAvatar)) return 'clubs';

  for (const group of AVATAR_GROUPS) {

    if (group.emojis?.includes(currentAvatar)) return group.id;

  }

  return 'football';

}



/** Dernier affichage demandé : un chargement plus ancien s'efface devant lui. */
let shownScreen = null;

onDesktopChange(() => {
  const { el, args } = shownScreen ?? {};
  // Fenêtre « Avatar & couleur » ouverte : on ne la ferme pas sous les doigts.
  if (el?.isConnected && !document.querySelector('#perso-modal:not(.hidden)')) renderProfile(...args);
});
// Le nom, en très grand sur ordinateur, se mesure : à refaire quand la place change.
window.addEventListener('resize', () => {
  if (shownScreen?.el.isConnected) fitDeskNames(shownScreen.el);
});

export async function renderProfile(el, state, renderApp, { onSeasonXi } = {}) {
  const screen = shownScreen = { el, args: [el, state, renderApp, { onSeasonXi }] };
  const desktop = isDesktop();
  el.classList.toggle('desk', desktop);
  el.classList.toggle('is-profile', desktop);

  el.innerHTML = desktop ? '<div class="desk-empty" role="status"><p>Chargement du profil…</p></div>' : '<div class="empty-state">Chargement…</div>';
  // Sur ordinateur, le terrain de Mon 11 est à l'écran.
  const xiRequest = desktop ? seasonXi.get(state.group.id).catch(() => null) : null;



  let bilan = {

    rank: 1, memberCount: 1, totalPoints: 0, xiPoints: 0, avgPerMatch: '0.00',

    exactCount: 0, diffCount: 0, winnerCount: 0, missCount: 0,

    scoredCount: 0, finishedMatches: 0, precision: 0,

  };

  let ranking = [];
  let failed = false;

  // Clubs des avatars : chargés à part, le profil ne les attend pas (BSD peut être lent).
  // null = en cours, [] = indisponible.
  let clubTeams = null;
  let onClubsLoaded = () => {};
  const loadClubs = () => {
    clubTeams = null;
    groups.clubs(state.group.id)
      .catch(() => [])
      .then((teams) => { clubTeams = teams; onClubsLoaded(); });
  };
  loadClubs();

  let championBets = [];



  try {

    [bilan, ranking, championBets] = await Promise.all([

      standings.profile(state.group.id),

      standings.general(state.group.id),

      specialBets.list(state.group.id).catch(() => []),

    ]);

  } catch (err) {

    console.error('Profil:', err);
    failed = true;

    showToast('Bilan indisponible — affichage partiel');

    try { ranking = await standings.general(state.group.id); } catch { /* ignore */ }

    try { championBets = await specialBets.list(state.group.id); } catch { /* ignore */ }

  }



  const xi = await xiRequest;
  if (shownScreen !== screen || !el.isConnected) return;

  const badges = computeBadges({ ...bilan, rank: bilan.rank, memberCount: bilan.memberCount, xiPoints: bilan.xiPoints });
  const observer = !!bilan.excludeFromStandings;
  const segments = [
    { key: 'exact', label: 'Exact', n: bilan.exactCount },
    { key: 'diff', label: 'Écart', n: bilan.diffCount },
    { key: 'winner', label: '1N2', n: bilan.winnerCount },
    { key: 'miss', label: 'Raté', n: bilan.missCount },
  ];
  const segTotal = segments.reduce((s, x) => s + (x.n || 0), 0);
  const avg = String(bilan.avgPerMatch ?? '0.00').replace('.', ',');

  let selectedAvatar = state.user.avatar || '⚽';
  let selectedColor = state.user.profileColor || '#6B3FD6';
  let activeAvatarTab = detectInitialTab(selectedAvatar);
  let clubCompFilter = null;

  const settingsHtml = `<button type="button" class="settings-row" data-open-perso>
        <span class="settings-icon" id="settings-avatar">${userBadgeHtml(state.user)}</span>
        <span class="settings-label">Avatar &amp; couleur</span>
        ${CHEVRON_ICON}
      </button>
      <button type="button" class="settings-row" id="settings-notifications">
        <span class="settings-icon">${BELL_ICON}</span>
        <span class="settings-label">Rappels de match</span>
        <span class="settings-value">${notificationsEnabled() ? 'Activés' : 'Désactivés'}</span>
        ${CHEVRON_ICON}
      </button>
      <button type="button" class="settings-row" id="settings-news-sources">
        <span class="settings-icon">${NEWS_ICON}</span>
        <span class="settings-label">Sources d’actus</span>
        <span class="settings-value" id="news-sources-value"></span>
        ${CHEVRON_ICON}
      </button>
      <div class="settings-row is-static">
        <span class="settings-icon">${menuIcon('theme')}</span>
        <span class="settings-label">Thème</span>
        <span class="seg" role="group" aria-label="Thème">
          ${['light', 'dark'].map(v => `<button type="button" class="seg-option ${getTheme() === v ? 'active' : ''}" data-theme="${v}" aria-pressed="${getTheme() === v}">${v === 'light' ? 'Clair' : 'Sombre'}</button>`).join('')}
        </span>
      </div>
      <button type="button" class="settings-row" id="copy-ranking">
        <span class="settings-icon">${SHARE_ICON}</span>
        <span class="settings-label">Copier le classement</span>
        ${CHEVRON_ICON}
      </button>
      <button type="button" class="settings-row danger" id="settings-logout">
        <span class="settings-icon">${menuIcon('logout')}</span>
        <span class="settings-label">Se déconnecter</span>
      </button>`;

  el.innerHTML = desktop ? profileDeskHtml({
    user: state.user, group: state.group, bilan, segments, badges, avg, observer, failed, settingsHtml,
    lineup: xi && xiLineup(xi),
    avatarHtml: `<div class="profile-avatar-lg ${isClubAvatar(selectedAvatar) ? 'profile-avatar-club' : ''}" id="profile-avatar-preview" style="background:${selectedColor}">
      ${renderAvatarHtml(selectedAvatar, state.user.displayName, selectedColor)}</div>`,
  }) : `
    <section class="profile-hero" aria-label="Mon profil">
      <div class="profile-hero-row">
        <div class="profile-avatar-wrap">
          <div class="profile-avatar-lg ${isClubAvatar(selectedAvatar) ? 'profile-avatar-club' : ''}" id="profile-avatar-preview" style="background:${selectedColor}">
            ${renderAvatarHtml(selectedAvatar, state.user.displayName, selectedColor)}
          </div>
          <button type="button" class="profile-avatar-edit" data-open-perso aria-label="Changer l'avatar et la couleur">${PENCIL_ICON}</button>
        </div>
        <div class="profile-hero-info">
          <button type="button" class="profile-name-edit" id="profile-name-display" aria-label="Modifier le pseudo">
            <span id="profile-name-text">${escapeHtml(state.user.displayName)}</span>${PENCIL_ICON}
          </button>
          <input class="profile-name-input hidden" id="profile-name-input" aria-label="Pseudo" value="${escapeHtml(state.user.displayName)}">
          <div class="profile-pills">
            <span class="profile-role-pill ${observer ? '' : 'is-player'}">${observer ? 'Observateur' : 'Joueur'}</span>
            <span class="profile-group-pill">${escapeHtml(state.group?.name ?? '')}</span>
          </div>
        </div>
      </div>
      <div class="profile-kpis">
        <div class="profile-kpi">
          <span class="profile-kpi-value">${observer ? '—' : `#${bilan.rank}<small> / ${bilan.memberCount}</small>`}</span>
          <span class="profile-kpi-label">${observer ? 'Hors classement' : 'Classement'}</span>
        </div>
        <div class="profile-kpi is-accent">
          <span class="profile-kpi-value">${bilan.totalPoints}</span>
          <span class="profile-kpi-label">Points</span>
          ${bilan.xiPoints ? `<span class="profile-kpi-note">dont +${bilan.xiPoints} Mon 11</span>` : ''}
        </div>
        <div class="profile-kpi">
          <span class="profile-kpi-value">${avg}</span>
          <span class="profile-kpi-label">Pts / match</span>
          <span class="profile-kpi-note">sur ${bilan.scoredCount} pronos</span>
        </div>
      </div>
    </section>

    <div class="section-card">
      <div class="section-head">
        <div class="jn">Ma saison</div>
        <span class="season-precision">Précision <b>${bilan.precision} %</b></span>
      </div>
      <div class="season-bar" role="img" aria-label="${segments.map(s => `${s.n} ${s.label}`).join(', ')}">
        ${segTotal > 0
          ? segments.filter(s => s.n > 0).map(s => `<span class="season-seg ${s.key}" style="width:${(s.n / segTotal) * 100}%"></span>`).join('')
          : ''}
      </div>
      <div class="season-legend">
        ${segments.map(s => `
          <div class="season-legend-item">
            <span class="season-legend-n">${s.n}</span>
            <span class="season-legend-l"><i class="season-dot ${s.key}" aria-hidden="true"></i>${s.label}</span>
          </div>`).join('')}
      </div>
      <p class="season-foot">${bilan.scoredCount} pronos notés sur ${bilan.finishedMatches} matchs terminés</p>
    </div>

    ${badges.length ? `
    <div class="section-card">
      <div class="section-head"><div class="jn">Badges</div></div>
      <div class="badges-row">
        ${badges.map(b => `<div class="badge-pill">${b.emoji} ${b.label}</div>`).join('')}
      </div>
    </div>` : ''}

    <div class="section-card xi-link-card">
      <button type="button" class="settings-row" id="open-season-xi">
        <span class="settings-icon">${PITCH_ICON}</span>
        <span class="settings-label">Mon 11</span>
        <span class="settings-value">${bilan.xiPoints ? `+${bilan.xiPoints} pts` : 'Mon équipe de la saison'}</span>
        ${CHEVRON_ICON}
      </button>
    </div>

    <div class="section-card champions-card">
      <div class="section-head"><div class="jn">Vainqueurs de saison</div><span class="champion-bets-bonus">+5 pts</span></div>
      <p class="profile-desc" id="champion-bets-desc"></p>
      <div id="champion-bets" class="champion-bets"></div>
    </div>

    <div class="section-card settings-card">
      ${settingsHtml}
    </div>
  `;

  const paintNewsSources = () => news.sources()
    .then((prefs) => { el.querySelector('#news-sources-value').textContent = sourcesSummary(prefs); })
    .catch(() => {}); // la ligne reste utilisable sans son résumé
  paintNewsSources();
  el.querySelector('#settings-news-sources').onclick = () => openNewsSources({ onSaved: paintNewsSources });

  el.querySelectorAll('#open-season-xi, [data-open-xi]').forEach(btn => { btn.onclick = () => onSeasonXi?.(); });
  fitDeskNames(el);
  document.fonts?.ready.then(() => { if (el.isConnected) fitDeskNames(el); });

  // Feuille « Avatar & couleur » (une seule instance, attachée au body)
  document.getElementById('perso-modal')?.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay hidden" id="perso-modal">
      <div class="modal-sheet perso-sheet" role="dialog" aria-modal="true" aria-labelledby="perso-title">
        <div class="modal-head">
          <div class="jn" id="perso-title">Avatar &amp; couleur</div>
          <button type="button" class="btn btn-primary perso-done" id="perso-done">OK</button>
        </div>
        <div class="perso-preview">
          <div class="profile-avatar-lg perso-avatar ${isClubAvatar(selectedAvatar) ? 'profile-avatar-club' : ''}" id="perso-avatar-preview" style="background:${selectedColor}">
            ${renderAvatarHtml(selectedAvatar, state.user.displayName, selectedColor)}
          </div>
          <div class="perso-preview-text">
            <strong>${escapeHtml(state.user.displayName)}</strong>
            <span>Aperçu en direct</span>
          </div>
        </div>
        <div class="perso-label">Couleur</div>
        <div class="color-picker" id="color-picker">
          ${PROFILE_COLORS.map(c => `
            <button type="button" class="color-swatch ${c === selectedColor ? 'active' : ''}" data-color="${c}" style="background:${c}" aria-label="Couleur ${c}"></button>
          `).join('')}
          <label class="color-swatch color-custom" title="Couleur personnalisée">
            <span class="sr-only">Couleur personnalisée</span>
            <input type="color" id="custom-color" value="${selectedColor}">
          </label>
        </div>
        <div class="perso-label">Avatar</div>
        <div class="avatar-tabs" id="avatar-tabs">
          ${AVATAR_GROUPS.map(g => `
            <button type="button" class="avatar-tab ${activeAvatarTab === g.id ? 'active' : ''}" data-tab="${g.id}">
              ${g.icon} ${g.label}
            </button>
          `).join('')}
        </div>
        <div id="avatar-panel"></div>
      </div>
    </div>
  `);

  const persoModal = document.getElementById('perso-modal');
  const nameDisplay = document.getElementById('profile-name-display');
  const nameText = document.getElementById('profile-name-text');
  const nameInput = document.getElementById('profile-name-input');
  const avatarPanel = document.getElementById('avatar-panel');
  let persoDirty = false;

  function paintPreviews() {
    const club = isClubAvatar(selectedAvatar);
    for (const id of ['profile-avatar-preview', 'perso-avatar-preview']) {
      const node = document.getElementById(id);
      if (!node) continue;
      node.classList.toggle('profile-avatar-club', club);
      node.style.background = club ? '' : selectedColor;
      node.innerHTML = renderAvatarHtml(selectedAvatar, state.user.displayName, selectedColor);
    }
    const settingsAvatar = document.getElementById('settings-avatar');
    if (settingsAvatar) settingsAvatar.innerHTML = userBadgeHtml(state.user);
  }

  function openPerso() {
    persoModal.classList.remove('hidden');
    document.getElementById('perso-done').focus();
  }

  function closePerso() {
    persoModal.classList.add('hidden');
    if (persoDirty) { persoDirty = false; renderApp(); }
  }

  document.querySelectorAll('[data-open-perso]').forEach(btn => { btn.onclick = openPerso; });
  document.getElementById('perso-done').onclick = closePerso;
  persoModal.addEventListener('click', (e) => { if (e.target === persoModal) closePerso(); });
  persoModal.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePerso(); });

  function paintAvatarPanel() {

    const group = AVATAR_GROUPS.find(g => g.id === activeAvatarTab) ?? AVATAR_GROUPS[0];



    if (group.type === 'clubs') {

      const compFilters = state.competitions.length > 1 ? `

        <div class="avatar-club-filters">

          <button type="button" class="avatar-club-filter ${!clubCompFilter ? 'active' : ''}" data-comp="">Tous</button>

          ${state.competitions.map(c => `

            <button type="button" class="avatar-club-filter ${clubCompFilter === c.id ? 'active' : ''}" data-comp="${c.id}"

              style="${clubCompFilter === c.id ? `background:${c.couleur};color:white;border-color:${c.couleur}` : ''}">

              ${c.emoji ?? ''} ${c.nom}

            </button>

          `).join('')}

        </div>

        <input type="search" class="avatar-club-search" id="avatar-club-search" placeholder="Filtrer un club…">

      ` : `<input type="search" class="avatar-club-search" id="avatar-club-search" placeholder="Filtrer un club…">`;



      avatarPanel.innerHTML = `

        <p class="profile-desc">Écussons des clubs de ton groupe — couleur selon le championnat.</p>

        ${compFilters}

        <div class="avatar-club-grid" id="avatar-club-grid">

          ${clubTeams === null
            ? '<div class="avatar-clubs-empty">Chargement des clubs…</div>'
            : clubTeams.length
              ? renderClubGrid(clubTeams, selectedAvatar, clubCompFilter)
              : `<div class="avatar-clubs-empty">Clubs indisponibles pour le moment.
                  <button type="button" class="avatar-club-filter" id="avatar-clubs-retry">Réessayer</button></div>`}

        </div>

      `;

      document.getElementById('avatar-clubs-retry')?.addEventListener('click', () => {
        loadClubs();
        paintAvatarPanel();
        bindAvatarChoices();
      });



      avatarPanel.querySelectorAll('.avatar-club-filter').forEach(btn => {

        btn.onclick = () => {

          clubCompFilter = btn.dataset.comp ? Number(btn.dataset.comp) : null;

          paintAvatarPanel();

          bindAvatarChoices();

        };

      });



      const searchInput = document.getElementById('avatar-club-search');

      searchInput?.addEventListener('input', () => {

        const q = searchInput.value.trim().toLowerCase();

        document.querySelectorAll('#avatar-club-grid .avatar-club-choice').forEach(btn => {

          const name = btn.title.toLowerCase();

          const short = btn.querySelector('.avatar-club-name')?.textContent.toLowerCase() ?? '';

          btn.classList.toggle('hidden', q.length > 0 && !name.includes(q) && !short.includes(q));

        });

      });

    } else {

      avatarPanel.innerHTML = `

        <div class="avatar-grid" id="avatar-emoji-grid">

          ${renderEmojiGrid(group.emojis, selectedAvatar)}

        </div>

      `;

    }

  }



  async function selectAvatar(value) {
    selectedAvatar = value;
    document.querySelectorAll('#perso-modal .avatar-choice, #perso-modal .avatar-club-choice').forEach(b => {
      b.classList.toggle('active', b.dataset.avatar === value);
    });
    try {
      await auth.updateProfile({ avatar: value });
      state.user = await auth.me();
      persoDirty = true;
      paintPreviews();
      showToast('Avatar mis à jour ✓');
    } catch (err) {
      showToast(err.message || 'Avatar non enregistré');
    }
  }

  function bindAvatarChoices() {
    avatarPanel.querySelectorAll('[data-avatar]').forEach(btn => {
      btn.onclick = () => selectAvatar(btn.dataset.avatar);
    });
  }

  paintAvatarPanel();
  bindAvatarChoices();

  onClubsLoaded = () => {
    if (activeAvatarTab !== 'clubs' || !avatarPanel.isConnected) return;
    paintAvatarPanel();
    bindAvatarChoices();
  };
  if (clubTeams !== null) onClubsLoaded();

  document.querySelectorAll('#avatar-tabs .avatar-tab').forEach(tab => {
    tab.onclick = () => {
      activeAvatarTab = tab.dataset.tab;
      document.querySelectorAll('#avatar-tabs .avatar-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === activeAvatarTab));
      paintAvatarPanel();
      bindAvatarChoices();
    };
  });

  nameDisplay.onclick = () => {
    nameDisplay.classList.add('hidden');
    nameInput.classList.remove('hidden');
    nameInput.focus();
    nameInput.select();
  };

  const saveName = async () => {
    const val = nameInput.value.trim();
    if (val && val !== state.user.displayName) {
      try {
        await auth.updateProfile({ displayName: val });
        state.user = await auth.me();
        showToast('Pseudo mis à jour ✓');
      } catch (err) {
        showToast(err.message || 'Pseudo non enregistré');
      }
    }
    nameInput.value = state.user.displayName;
    nameInput.classList.add('hidden');
    nameDisplay.classList.remove('hidden');
    nameText.textContent = state.user.displayName;
    fitDeskNames(el);
  };

  nameInput.onblur = saveName;
  nameInput.onkeydown = (e) => {
    if (e.key === 'Enter') nameInput.blur();
    if (e.key === 'Escape') { nameInput.value = state.user.displayName; nameInput.blur(); }
  };

  async function saveColor(value) {
    selectedColor = value;
    document.querySelectorAll('#color-picker .color-swatch[data-color]').forEach(x => x.classList.toggle('active', x.dataset.color === value));
    document.getElementById('custom-color').value = value;
    try {
      await auth.updateProfile({ profileColor: value });
      state.user = await auth.me();
      persoDirty = true;
      paintPreviews();
      showToast('Couleur mise à jour ✓');
    } catch (err) {
      showToast(err.message || 'Couleur non enregistrée');
    }
  }

  document.querySelectorAll('#color-picker .color-swatch[data-color]').forEach(s => {
    s.onclick = () => saveColor(s.dataset.color);
  });
  document.getElementById('custom-color').onchange = (e) => saveColor(e.target.value);

  document.querySelectorAll('.settings-card .seg-option[data-theme]').forEach(btn => {
    btn.onclick = () => {
      setTheme(btn.dataset.theme);
      document.querySelectorAll('.settings-card .seg-option[data-theme]').forEach(b => {
        const on = b.dataset.theme === btn.dataset.theme;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
    };
  });

  document.getElementById('settings-notifications').onclick = () => {
    // Le panneau des rappels est ancré sur la cloche du header : on remonte d'abord.
    window.scrollTo({ top: 0 });
    document.getElementById('header-notifications')?.click();
  };

  document.getElementById('copy-ranking').onclick = async () => {
    const text = formatRankingExport(state.group.name, ranking);
    try {
      await navigator.clipboard.writeText(text);
      showToast('Classement copié ! 📋');
    } catch {
      showToast('Impossible de copier');
    }
  };

  const logoutRow = document.getElementById('settings-logout');
  logoutRow.onclick = () => {
    if (logoutRow.dataset.confirm === '1') {
      auth.logout();
      window.location.reload();
      return;
    }
    logoutRow.dataset.confirm = '1';
    logoutRow.classList.add('confirm');
    logoutRow.querySelector('.settings-label').textContent = 'Confirmer la déconnexion';
  };

  await mountChampionBets(state, championBets, renderApp);
}

const CHAMPION_BETS_DEADLINE = new Date('2026-09-04T00:00:00');
const LDC_CHAMPION_BETS_DEADLINE = new Date('2026-09-20T23:59:00');

function isCompChampionBetLocked(comp) {
  const deadline = String(comp?.code ?? '').toUpperCase() === 'LDC'
    ? LDC_CHAMPION_BETS_DEADLINE
    : CHAMPION_BETS_DEADLINE;
  return new Date() >= deadline;
}

function championBetLabel(comp) {
  return String(comp?.code ?? '').toUpperCase() === 'LDC'
    ? 'Vainqueur de la Ligue des champions'
    : comp.nom;
}

async function mountChampionBets(state, bets, renderApp) {
  const container = document.getElementById('champion-bets');
  if (!container) return;

  const comps = state.competitions ?? [];
  const anyOpen = comps.some(c => !isCompChampionBetLocked(c));
  const ldcOpen = comps.some(c => c.code === 'LDC' && !isCompChampionBetLocked(c));
  const desc = document.getElementById('champion-bets-desc');
  if (desc) {
    if (!anyOpen) {
      desc.textContent = 'Choix verrouillés pour la saison. Bon vainqueur = +5 pts en fin de saison.';
    } else if (ldcOpen) {
      desc.innerHTML = 'Choisis le futur champion et le <strong>vainqueur de LDC</strong>. <span class="champion-bet-deadline">LDC ouverte jusqu’au dimanche 20 septembre au soir.</span>';
    } else {
      desc.textContent = 'Choisis le futur champion de chaque compétition suivie. Bon vainqueur = +5 pts en fin de saison.';
    }
  }

  if (!comps.length) {
    container.innerHTML = '<div class="empty-state">Aucun championnat suivi</div>';
    return;
  }

  const findBet = (c) => bets.find(b =>
    b.betType === 'champion'
    && b.competitionId === c.id
    && (b.season == null || b.season === (c.saisonActive ?? c.saison_active))
  );

  container.innerHTML = comps.map(c => {
    const bet = findBet(c);
    const pts = bet?.points ? `<span class="champion-bet-pts">+${bet.points} pts</span>` : '';
    const locked = isCompChampionBetLocked(c);
    const choice = locked
      ? `<span class="champion-bet-value ${bet?.betValue ? '' : 'is-empty'}">${escapeHtml(bet?.betValue ?? 'Aucun choix')}</span>${LOCK_ICON}`
      : `<select class="champion-bet-select" data-comp="${c.id}" aria-label="Vainqueur ${escapeHtml(championBetLabel(c))}">
          <option value="">Choisir…</option>
        </select>`;
    return `<div class="champion-bet-row" data-comp="${c.id}">
      <span class="champion-bet-logo">${compLogoHtml(c, 'comp-head-logo')}</span>
      <span class="champion-bet-label">${escapeHtml(championBetLabel(c))} ${pts}</span>
      ${choice}
    </div>`;
  }).join('');

  for (const c of comps) {
    if (isCompChampionBetLocked(c)) continue;
    const select = container.querySelector(`select[data-comp="${c.id}"]`);
    const bet = findBet(c);

    try {
      const teams = await specialBets.teams(state.group.id, c.id);
      for (const team of teams) {
        const opt = document.createElement('option');
        opt.value = team;
        opt.textContent = team;
        if (bet?.betValue === team) opt.selected = true;
        select.appendChild(opt);
      }
    } catch {
      select.innerHTML = '<option value="">Équipes indisponibles</option>';
    }

    select.onchange = async () => {
      if (!select.value) return;
      try {
        const res = await specialBets.save(state.group.id, {
          competitionId: c.id,
          betType: 'champion',
          betValue: select.value,
        });
        const pts = res.bet?.points ? ` (+${res.bet.points} pts)` : '';
        showToast(`Vainqueur ${c.nom} enregistré${pts}`);
        renderApp();
      } catch (err) {
        showToast(err.message || 'Erreur');
      }
    };
  }
}

