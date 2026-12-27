/**
 * Écran Actus sur grand écran : une actu à l'affiche, aux couleurs des clubs cités dans son titre,
 * et la frise des dernières actus dessous, par pages. Un clic dans la frise change l'affiche ;
 * l'article, lui, se lit toujours chez le média.
 */
import { escapeHtml, compLogoHtml } from './api.js';
import { clubColor, hasWhiteCrest, inkOn } from './clubColors.js';
import { COLON, deskCrestHtml } from './desktopMatches.js';
import { isUltrawide } from './layout.js';
import { clubLabel, clubsInTitle } from './newsClubs.js';

const NIGHT = '#16233A';

/** Colonnes et lignes de la frise selon la place : 6 × 2 sur un écran de PC, une ligne si la fenêtre est basse. */
export function newsGrid(width, height, wide) {
  const cols = Math.max(4, Math.min(12, Math.floor(width / 270)));
  return { cols, rows: !wide && height >= 800 ? 2 : 1 };
}

/**
 * @param ctx.items    actus visibles, de la plus récente à la plus ancienne (au moins une)
 * @param ctx.french   presse française : certains noms de clubs sont des mots courants en anglais
 * @param ctx.compOf   (item) => championnat de l'actu, ou undefined
 * @param ctx.tools    { dayLabel, timeOf, titleHtml, linkAttrs }
 * @param ctx.footHtml sources et heure de mise à jour
 */
export function createNewsDesk({ el, items, isVideos, french, compOf, tools, footHtml }) {
  let grid = newsGrid(el.clientWidth, window.innerHeight, isUltrawide());
  let selected = 0;
  const size = () => grid.cols * grid.rows;
  const pageStart = () => Math.floor(selected / size()) * size();
  const clubsOf = item => clubsInTitle(item.title, { french });
  const clock = item => escapeHtml(tools.timeOf(item)).replace(':', COLON);
  const crest = id => deskCrestHtml(clubLabel(id), '', id, hasWhiteCrest(id));

  function posterHtml(item) {
    const comp = compOf(item);
    const [a, b] = clubsOf(item);
    const main = a ? clubColor(a) : NIGHT;
    // Un seul club : son écusson reste sur sa couleur, un peu assombrie, pour rester lisible.
    const side = b ? clubColor(b) : a ? `color-mix(in srgb, ${main} 86%, #0B1524)` : '#2A3850';
    const day = tools.dayLabel(item.publishedAt);
    const meta = [comp?.nom ?? 'Football', `${/^(Auj|Hier)/.test(day) ? day.toLowerCase() : day} à ${tools.timeOf(item)}`].join(', ');
    const visual = isVideos ? `<img class="une-thumb" src="${escapeHtml(item.thumbnail)}" alt="">`
      : a ? crest(b ?? a) : comp ? compLogoHtml(comp, 'une-comp') : '';
    return `<article class="une${isVideos ? ' is-video' : ''}" style="--home:${main};--home-ink:${inkOn(main)};--away:${side};--away-ink:${inkOn(b ? clubColor(b) : main)}">
      <div class="une-text">
        <p>${b && !isVideos ? crest(a) : ''}<span>${escapeHtml(meta)}</span></p>
        <h2 lang="${french ? 'fr' : 'en'}">${tools.titleHtml(item)}</h2>
        <a ${tools.linkAttrs(item)}>${isVideos ? 'Voir la vidéo de' : 'Lire sur'} ${escapeHtml(item.source)}</a>
      </div>
      <div class="une-side">${visual}</div>
    </article>`;
  }

  function tileHtml(item, index, showDay) {
    const [a] = clubsOf(item);
    const color = a ? clubColor(a) : NIGHT;
    const day = tools.dayLabel(item.publishedAt);
    return `<li>
      <p class="desk-time">${clock(item)}${showDay ? `<small>${escapeHtml(day)}</small>` : ''}</p>
      <div class="desk-rail"></div>
      <button type="button" data-news-pick="${index}" aria-pressed="${index === selected}" style="--c:${color};--c-ink:${inkOn(color)}">
        ${isVideos ? `<img src="${escapeHtml(item.thumbnail)}" alt="" loading="lazy">` : ''}<span>${tools.titleHtml(item)}</span>
      </button>
    </li>`;
  }

  /** Réduit le titre jusqu'à ce qu'il tienne dans l'affiche. */
  function fitTitle() {
    const box = root.querySelector('.une-text');
    const title = box?.querySelector('h2');
    if (!title) return;
    title.style.fontSize = '';
    let px = parseFloat(getComputedStyle(title).fontSize);
    while (px > 24 && (box.scrollHeight > box.clientHeight + 1 || title.scrollWidth > title.clientWidth + 1)) {
      px -= 2;
      title.style.fontSize = `${px}px`;
    }
  }

  function drawPoster() {
    root.querySelector('.news-poster').innerHTML = posterHtml(items[selected]);
    fitTitle();
  }

  function drawStrip() {
    const start = pageStart();
    const page = items.slice(start, start + size());
    const list = root.querySelector('.news-strip');
    list.style.setProperty('--cols', grid.cols);
    list.innerHTML = page.map((item, i) => {
      const day = tools.dayLabel(item.publishedAt);
      return tileHtml(item, start + i, i % grid.cols === 0 || day !== tools.dayLabel(page[i - 1].publishedAt));
    }).join('');
    root.querySelector('[data-news-page="-1"]').disabled = start === 0;
    root.querySelector('[data-news-page="1"]').disabled = start + size() >= items.length;
  }

  const root = document.createElement('div');
  root.className = 'news-desk';
  root.innerHTML = `<div class="news-poster" aria-live="polite"></div>
    <ol class="news-strip" aria-label="${isVideos ? 'Dernières vidéos' : 'Dernières actus'}"></ol>
    <div class="news-pager"><p>${footHtml}</p>
      <button type="button" class="desk-link" data-news-page="-1">Plus récentes</button>
      <button type="button" class="desk-link" data-news-page="1">Plus anciennes</button></div>`;
  root.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-news-pick]');
    const pager = e.target.closest('[data-news-page]');
    if (pick) {
      selected = Number(pick.dataset.newsPick);
      root.querySelectorAll('[data-news-pick]').forEach(n => n.setAttribute('aria-pressed', n === pick));
      drawPoster();
    } else if (pager) {
      selected = Math.max(0, Math.min(items.length - 1, pageStart() + Number(pager.dataset.newsPage) * size()));
      drawStrip();
      drawPoster();
      // Bout de la liste : le bouton se désactive, le focus passe à l'autre.
      if (pager.disabled) root.querySelector('[data-news-page]:not(:disabled)')?.focus();
    }
  });
  el.replaceChildren(root);
  drawStrip();
  drawPoster();

  const observer = new ResizeObserver(() => requestAnimationFrame(() => {
    if (!root.isConnected) { observer.disconnect(); return; }
    const next = newsGrid(el.clientWidth, window.innerHeight, isUltrawide());
    if (next.cols !== grid.cols || next.rows !== grid.rows) {
      grid = next;
      drawStrip();
    }
    fitTitle();
  }));
  observer.observe(root);
  document.fonts?.ready.then(() => { if (root.isConnected) fitTitle(); });
}
