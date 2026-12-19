import { escapeHtml } from './api.js';
import { getTheme, setTheme } from './theme.js';
import { renderAvatarHtml, isClubAvatar } from './avatars.js';

const ICONS = {
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  theme: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
};

export function menuIcon(name) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** Pastille ronde de l'utilisateur (header, menu, réglages). */
export function userBadgeHtml(user, extraClass = '') {
  const color = user?.profileColor || '#6B3FD6';
  const club = isClubAvatar(user?.avatar);
  return `<span class="user-badge ${club ? 'is-club' : ''} ${extraClass}" style="background:${club ? '#fff' : color}">${renderAvatarHtml(user?.avatar, user?.displayName, color, 'sm')}</span>`;
}

export function closeAccountMenu() {
  const menu = document.getElementById('account-menu');
  if (!menu) return;
  menu.remove();
  document.getElementById('header-account')?.setAttribute('aria-expanded', 'false');
}

function themeSegmentHtml() {
  const t = getTheme();
  return ['light', 'dark'].map(v => `<button type="button" class="seg-option ${t === v ? 'active' : ''}" data-theme-set="${v}" aria-pressed="${t === v}">${v === 'light' ? 'Clair' : 'Sombre'}</button>`).join('');
}

/**
 * Menu du compte ancré sous l'avatar du header : profil, thème, déconnexion
 * (confirmée en deux temps pour éviter les sorties accidentelles).
 */
export function openAccountMenu(anchorEl, { user, groupName, onProfile, onLogout }) {
  if (document.getElementById('account-menu')) { closeAccountMenu(); return; }
  document.getElementById('notif-panel')?.remove();

  const menu = document.createElement('div');
  menu.id = 'account-menu';
  menu.className = 'account-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    <div class="account-menu-head">
      ${userBadgeHtml(user, 'user-badge-md')}
      <div class="account-menu-id">
        <div class="account-menu-name">${escapeHtml(user?.displayName ?? 'Joueur')}</div>
        <div class="account-menu-sub">${escapeHtml(groupName ?? '')}</div>
      </div>
    </div>
    <button type="button" class="account-menu-item" role="menuitem" id="account-profile">${menuIcon('profile')}Mon profil</button>
    <div class="account-menu-item account-menu-theme">
      <span class="account-menu-label">${menuIcon('theme')}Thème</span>
      <span class="seg" role="group" aria-label="Thème">${themeSegmentHtml()}</span>
    </div>
    <button type="button" class="account-menu-item danger" role="menuitem" id="account-logout">${menuIcon('logout')}Se déconnecter…</button>
  `;

  const rect = anchorEl.getBoundingClientRect();
  menu.style.top = `${rect.bottom + 8}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
  document.body.appendChild(menu);
  // Les clics internes re-rendent parfois leur cible : on ne les laisse pas fermer le menu.
  menu.addEventListener('click', (e) => e.stopPropagation());
  anchorEl.setAttribute('aria-expanded', 'true');

  menu.querySelector('#account-profile').onclick = () => { closeAccountMenu(); onProfile?.(); };

  function bindTheme() {
    menu.querySelectorAll('[data-theme-set]').forEach(b => {
      b.onclick = () => {
        setTheme(b.dataset.themeSet);
        menu.querySelector('.seg').innerHTML = themeSegmentHtml();
        bindTheme();
      };
    });
  }
  bindTheme();

  const logoutBtn = menu.querySelector('#account-logout');
  logoutBtn.onclick = () => {
    if (logoutBtn.dataset.confirm === '1') { closeAccountMenu(); onLogout?.(); return; }
    logoutBtn.dataset.confirm = '1';
    logoutBtn.classList.add('confirm');
    logoutBtn.innerHTML = `${menuIcon('logout')}Confirmer la déconnexion`;
  };

  setTimeout(() => {
    document.addEventListener('click', function onOutside(ev) {
      if (!document.getElementById('account-menu')) {
        document.removeEventListener('click', onOutside);
        return;
      }
      if (!menu.contains(ev.target) && !anchorEl.contains(ev.target)) {
        closeAccountMenu();
        document.removeEventListener('click', onOutside);
      }
    });
    document.addEventListener('keydown', function onEsc(ev) {
      if (ev.key === 'Escape') { closeAccountMenu(); anchorEl.focus({ preventScroll: true }); }
      if (!document.getElementById('account-menu')) document.removeEventListener('keydown', onEsc);
    });
  }, 0);
}
