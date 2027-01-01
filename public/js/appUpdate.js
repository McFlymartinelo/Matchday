/**
 * Annonce une nouvelle version et ses nouveautés.
 *
 * La page connaît sa version par son adresse (/v/<empreinte>/js/…, voir publicFiles.js) et
 * la compare à /version.json. Elle ne se recharge jamais sans l'accord du joueur.
 * Les nouveautés s'écrivent dans public/whats-new.json, la plus récente en premier.
 */
import { escapeHtml, showToast } from './api.js';

const SEEN_KEY = 'matchday_news_seen';
const RELOADED_KEY = 'matchday_reloaded';
const CHECK_EVERY_MS = 15 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000;
const SAVE_WAIT_MS = 4000;
const CROSS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

export function versionFromUrl(url) {
  return /\/v\/([0-9a-f]{12})\//.exec(url)?.[1] ?? null;
}

/** Nouveautés parues depuis la dernière vue ; si on ne la retrouve pas, seulement la plus récente. */
export function unseenReleases(releases, seenId) {
  const index = releases.findIndex(r => r.id === seenId);
  return releases.slice(0, index === -1 ? 1 : index);
}

/** Ce qu'il faut annoncer : une version à charger, des nouveautés déjà en place, ou rien (null). */
export function pickNotice({ current, latest, releases, seenId, dismissed }) {
  const news = unseenReleases(releases, seenId);
  if (current && latest && latest !== current) {
    return latest === dismissed ? null : { kind: 'update', version: latest, news };
  }
  return news.length ? { kind: 'news', version: latest, news } : null;
}

export function startAppUpdate({ isLoggedIn, hasUnsaved }) {
  const current = versionFromUrl(import.meta.url);
  let lastCheck = 0;
  let dismissed = null;
  let shown = null;
  let bar = null;

  const markSeen = (news) => { if (news.length) localStorage.setItem(SEEN_KEY, news[0].id); };

  function closeBar() {
    bar?.remove();
    bar = null;
    shown = null;
  }

  function dismiss(notice) {
    if (notice.kind === 'update') dismissed = notice.version;
    else markSeen(notice.news);
    closeBar();
  }

  async function reload(notice, btn) {
    btn.disabled = true;
    btn.textContent = 'Chargement…';
    markSeen(notice.news);
    // L'enregistrement automatique d'un prono part 0,7 s après la saisie.
    const limit = Date.now() + SAVE_WAIT_MS;
    while (hasUnsaved() && Date.now() < limit) await new Promise(r => setTimeout(r, 100));
    sessionStorage.setItem(RELOADED_KEY, '1');
    window.location.reload();
  }

  function openNews(notice) {
    const isUpdate = notice.kind === 'update';
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal-sheet upd-sheet" role="dialog" aria-modal="true" aria-labelledby="upd-title">
      <div class="modal-head"><h2 id="upd-title">Quoi de neuf</h2><button type="button" class="modal-close" aria-label="Fermer">✕</button></div>
      <ul class="upd-news" tabindex="0" aria-labelledby="upd-title">${notice.news.flatMap(r => r.items).map(i => `<li><strong>${escapeHtml(i.title)}</strong>${escapeHtml(i.text)}</li>`).join('')}</ul>
      <button type="button" class="btn btn-primary">${isUpdate ? 'Recharger' : 'Compris'}</button>
    </div>`;
    const close = () => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      if (!isUpdate) dismiss(notice);
      else opener?.focus?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      const stops = [...overlay.querySelectorAll('button:not(:disabled), .upd-news')];
      const edge = e.shiftKey ? stops[0] : stops.at(-1);
      if (document.activeElement !== edge) return;
      e.preventDefault();
      (e.shiftKey ? stops.at(-1) : stops[0]).focus();
    };
    const main = overlay.querySelector('.btn-primary');
    overlay.querySelector('.modal-close').onclick = close;
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    main.onclick = isUpdate ? () => reload(notice, main) : close;
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    main.focus();
  }

  function showBar(notice) {
    const key = `${notice.kind}:${notice.version}`;
    if (shown === key) return;
    closeBar();
    shown = key;
    const isUpdate = notice.kind === 'update';
    const title = `<strong>${isUpdate ? 'Nouvelle version' : 'Matchday a du nouveau'}</strong>`;
    bar = document.createElement('div');
    bar.className = 'upd-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `${notice.news.length
      ? `<button type="button" class="upd-text">${title}<span>Voir les nouveautés</span></button>`
      : `<div class="upd-text">${title}<span>Prête à charger</span></div>`}
      ${isUpdate ? '<button type="button" class="btn btn-primary upd-go">Recharger</button>' : ''}
      <button type="button" class="upd-x" aria-label="${isUpdate ? 'Plus tard' : 'Fermer'}">${CROSS}</button>`;
    bar.querySelector('button.upd-text')?.addEventListener('click', () => openNews(notice));
    bar.querySelector('.upd-go')?.addEventListener('click', e => reload(notice, e.currentTarget));
    bar.querySelector('.upd-x').onclick = () => dismiss(notice);
    document.body.appendChild(bar);
  }

  async function check() {
    if (document.hidden || Date.now() - lastCheck < MIN_GAP_MS) return;
    lastCheck = Date.now();
    try {
      const res = await fetch('/version.json', { cache: 'no-store' });
      if (!res.ok) return;
      const { version, releases } = await res.json();
      // Nouveau joueur : pour lui, rien n'est « nouveau ».
      if (!isLoggedIn && !localStorage.getItem(SEEN_KEY)) markSeen(releases);
      const notice = pickNotice({ current, latest: version, releases, seenId: localStorage.getItem(SEEN_KEY), dismissed });
      if (notice) showBar(notice);
    } catch { /* hors ligne : on réessaiera */ }
  }

  if (sessionStorage.getItem(RELOADED_KEY)) {
    sessionStorage.removeItem(RELOADED_KEY);
    showToast('Matchday est à jour', 'success');
  }
  document.addEventListener('visibilitychange', check);
  setInterval(check, CHECK_EVERY_MS);
  check();
}
