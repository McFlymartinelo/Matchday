import { news, showToast, escapeHtml } from './api.js';

export const NEWS_TABS = [['france', 'France'], ['etranger', 'Étranger'], ['videos', 'Vidéos']];

const icon = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CHECK = icon('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
const PLUS = icon('<path d="M12 6v12M6 12h12"/>');

/** « Toutes », « Aucune » ou « 14 sur 17 » pour la ligne du profil. */
export function sourcesSummary({ sources, off }) {
  if (!off.length) return 'Toutes';
  return off.length === sources.length ? 'Aucune' : `${sources.length - off.length} sur ${sources.length}`;
}

/** Fenêtre « Sources d'actus » : le choix est enregistré sur le compte à la fermeture. */
export async function openNewsSources({ onSaved } = {}) {
  if (document.getElementById('news-sources-modal')) return;
  const opener = document.activeElement;
  let prefs;
  try {
    prefs = await news.sources();
  } catch (err) {
    showToast(err.message);
    return;
  }
  if (document.getElementById('news-sources-modal')) return;

  const off = new Set(prefs.off);
  const before = [...off].sort().join();
  const idsOf = (section) => prefs.sources.filter(s => s.section === section).map(s => s.id);

  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'news-sources-modal';
  modal.innerHTML = `<div class="modal-sheet src-sheet" role="dialog" aria-modal="true" aria-labelledby="src-title">
    <div class="modal-head">
      <div class="jn" id="src-title">Sources d’actus</div>
      <button type="button" class="btn btn-primary perso-done">OK</button>
    </div>
    <p class="src-intro">Choisis les médias qui apparaissent dans tes Actus.</p>
    ${NEWS_TABS.map(([section, label]) => `<section class="src-group">
      <div class="src-group-head"><h3>${label}<span data-src-count="${section}"></span></h3>
        <button type="button" class="src-all" data-src-all="${section}"></button></div>
      <div class="src-chips">${prefs.sources.filter(s => s.section === section).map(s =>
        `<button type="button" class="src-chip" data-src="${escapeHtml(s.id)}"><span class="src-mark"></span>${escapeHtml(s.name)}</button>`).join('')}</div>
    </section>`).join('')}
  </div>`;

  function paint() {
    modal.querySelectorAll('[data-src]').forEach((chip) => {
      const on = !off.has(chip.dataset.src);
      chip.setAttribute('aria-pressed', String(on));
      chip.querySelector('.src-mark').innerHTML = on ? CHECK : PLUS;
    });
    for (const [section, label] of NEWS_TABS) {
      const ids = idsOf(section);
      const on = ids.filter(id => !off.has(id)).length;
      const all = modal.querySelector(`[data-src-all="${section}"]`);
      modal.querySelector(`[data-src-count="${section}"]`).textContent = `${on} sur ${ids.length}`;
      all.textContent = on === ids.length ? 'Tout couper' : 'Tout activer';
      all.setAttribute('aria-label', `${all.textContent} : ${label}`);
    }
  }

  async function close() {
    modal.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    if ([...off].sort().join() === before) return;
    try {
      await news.saveSources([...off]);
      onSaved?.();
    } catch (err) {
      showToast(`Choix non enregistré : ${err.message}`);
    }
  }

  modal.onclick = (e) => {
    if (e.target === modal || e.target.closest('.perso-done')) { close(); return; }
    const id = e.target.closest('[data-src]')?.dataset.src;
    const section = e.target.closest('[data-src-all]')?.dataset.srcAll;
    if (id && !off.delete(id)) off.add(id);
    if (section) {
      const ids = idsOf(section);
      const allOn = ids.every(x => !off.has(x));
      ids.forEach(x => (allOn ? off.add(x) : off.delete(x)));
    }
    if (id || section) paint();
  };
  modal.onkeydown = (e) => { if (e.key === 'Escape') close(); };

  paint();
  document.body.append(modal);
  modal.querySelector('.perso-done').focus();
}
