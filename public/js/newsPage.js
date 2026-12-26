import { news, compColors, escapeHtml, sameCompId } from './api.js';
import { NEWS_TABS, openNewsSources } from './newsSources.js';

const PAGE_SIZE = 40;
const TUNE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
const ARROW = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>';

const timeOf = (item) => new Date(item.publishedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function dayLabel(iso) {
  const date = new Date(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === new Date().toDateString()) return 'Aujourd’hui';
  if (date.toDateString() === yesterday.toDateString()) return 'Hier';
  return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Espace insécable avant la ponctuation : pas de « ! » seul en début de ligne. */
const titleHtml = (item) => escapeHtml(item.title.replace(/ ([!?:;»])/g, '\u00a0$1'));

function metaHtml(item, comp) {
  const color = comp ? compColors(comp.code).color : 'var(--ink-soft)';
  const label = [...new Set([comp?.nom ?? 'Football', item.source])].map(escapeHtml).join(' · ');
  return `<div class="news-meta"><span class="league-dot" style="--league:${color}" aria-hidden="true"></span><span>${label}</span></div>`;
}

const linkAttrs = (item) => `href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer"`;

function leadHtml(item, comp) {
  return `<a class="news-lead" ${linkAttrs(item)}>
    ${metaHtml(item, comp)}
    <h3>${titleHtml(item)}</h3>
    <div class="news-lead-foot"><span class="news-lead-time">${dayLabel(item.publishedAt)}, ${timeOf(item)}</span><span class="news-lead-cta">Lire sur ${escapeHtml(item.source)} ${ARROW}</span></div>
  </a>`;
}

function rowHtml(item, comp) {
  return `<a class="news-row" ${linkAttrs(item)}>
    <span class="news-time">${timeOf(item)}</span>
    <div><h3>${titleHtml(item)}</h3>${metaHtml(item, comp)}</div>
    ${ARROW}
  </a>`;
}

function videoHtml(item, comp) {
  return `<a class="news-video" ${linkAttrs(item)}>
    <img src="${escapeHtml(item.thumbnail)}" alt="" width="320" height="180" loading="lazy">
    <div><h3>${titleHtml(item)}</h3>${metaHtml(item, comp)}</div>
  </a>`;
}

function skeletonHtml() {
  const ghost = (width, height, top = 0) => `<span class="news-ghost" style="width:${width}%;height:${height}px;margin-top:${top}px"></span>`;
  return `<div role="status" aria-label="Chargement des actus">
    <div class="section-card">${ghost(45, 12)}${ghost(95, 26, 14)}${ghost(70, 26, 8)}${ghost(35, 12, 18)}</div>
    <div class="section-card">${[0, 24, 24, 24].map(top => ghost(90, 14, top) + ghost(50, 11, 8)).join('')}</div>
  </div>`;
}

/** Actus générales, et celles des championnats suivis par le groupe. */
function visibleItems(items, competitions, selected) {
  const followed = new Set(competitions.map(c => c.code));
  if (selected) return items.filter(item => item.comps.includes(selected.code));
  return items.filter(item => !item.comps.length || item.comps.some(code => followed.has(code)));
}

export async function renderNews(el, state) {
  const selected = state.competitions.find(c => sameCompId(c.id, state.newsComp)) ?? null;
  const compOf = (item) => selected ?? state.competitions.find(c => item.comps.includes(c.code));
  const section = state.newsTab;
  const isVideos = section === 'videos';
  const head = `<h2 class="news-title">Actualité</h2>
    <div class="news-bar"><div class="matches-tabs news-switch" role="group" aria-label="Rubrique">${NEWS_TABS.map(([id, label]) =>
      `<button type="button" class="matches-tab${id === section ? ' active' : ''}" data-news-tab="${id}" aria-pressed="${id === section}">${label}</button>`).join('')}</div>
      <button type="button" class="src-shortcut" data-open-sources aria-label="Choisir mes sources" title="Choisir mes sources">${TUNE}</button></div>`;
  el.onclick = (e) => {
    if (e.target.closest('[data-open-sources]')) {
      openNewsSources({ onSaved: () => { if (el.isConnected) renderNews(el, state); } });
      return;
    }
    const tab = e.target.closest('[data-news-tab]')?.dataset.newsTab;
    if (!tab || tab === state.newsTab) return;
    state.newsTab = tab;
    renderNews(el, state);
    el.querySelector(`[data-news-tab="${tab}"]`)?.focus({ preventScroll: true });
  };
  el.innerHTML = head + skeletonHtml();

  let data;
  let off;
  try {
    [data, off] = await Promise.all([
      news.list(section),
      // Préférences illisibles : on montre tout plutôt que rien.
      news.sources().then(prefs => new Set(prefs.off), () => new Set()),
    ]);
    if (state.newsTab !== section) return; // autre rubrique ouverte entre-temps
  } catch (err) {
    if (state.newsTab !== section) return;
    el.innerHTML = `${head}<div class="section-card"><div class="empty-state">${escapeHtml(err.message)}
      <div class="news-retry"><button type="button" class="matches-tab">Réessayer</button></div></div></div>`;
    el.querySelector('.news-retry button').onclick = () => renderNews(el, state);
    return;
  }

  const isOn = (name) => !off.has(`${section}/${name}`);
  const sources = data.sources.filter(s => isOn(s.name));
  if (!sources.length) {
    const label = NEWS_TABS.find(([id]) => id === section)[1];
    el.innerHTML = `${head}<div class="section-card"><div class="empty-state">Toutes les sources « ${label} » sont coupées.
      <div class="news-retry"><button type="button" class="matches-tab" data-open-sources>Choisir mes sources</button></div></div></div>`;
    return;
  }

  const items = visibleItems(data.items.filter(i => isOn(i.source)), state.competitions, selected);
  const missing = sources.filter(s => !s.available).map(s => escapeHtml(s.name));
  const notice = missing.length
    ? `<p class="news-notice"><strong>${missing.join(', ')} ${missing.length > 1 ? 'ne répondent' : 'ne répond'} pas.</strong> Les autres sources restent affichées.</p>`
    : '';

  if (!items.length) {
    el.innerHTML = `${head}${notice}<div class="section-card"><div class="empty-state">${isVideos ? 'Pas de vidéo récente' : 'Pas d’actu récente'}${selected ? ` pour ${escapeHtml(selected.nom)}` : ''}.</div></div>`;
    return;
  }

  let shown = PAGE_SIZE;
  const draw = () => {
    const page = items.slice(0, shown);
    // Les vidéos ont leur miniature : pas besoin d'en détacher une.
    const lead = isVideos ? null : page[0];
    const rest = isVideos ? page : page.slice(1);
    const itemHtml = isVideos ? videoHtml : rowHtml;
    const days = new Map();
    for (const item of rest) {
      const day = dayLabel(item.publishedAt);
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(item);
    }
    el.innerHTML = `${head}${notice}${lead ? leadHtml(lead, compOf(lead)) : ''}
      ${[...days].map(([day, list]) => `<section class="section-card news-day">
        <div class="section-head"><h2 class="jn">${day}</h2></div>
        ${list.map(item => itemHtml(item, compOf(item))).join('')}
      </section>`).join('')}
      ${items.length > shown ? `<button type="button" class="matches-tab news-more">Voir plus ${isVideos ? 'de vidéos' : 'd’actus'}</button>` : ''}
      <p class="news-foot">Sources : ${sources.map(s => escapeHtml(s.name)).join(', ')}.<br>Mis à jour à ${timeOf({ publishedAt: data.updatedAt })}.</p>`;
    const more = el.querySelector('.news-more');
    if (more) {
      more.onclick = () => {
        const firstNew = shown - (isVideos ? 0 : 1);
        shown += PAGE_SIZE;
        draw();
        el.querySelectorAll('.news-row, .news-video')[firstNew]?.focus({ preventScroll: true });
      };
    }
  };
  draw();
}
