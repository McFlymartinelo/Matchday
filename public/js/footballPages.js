/**
 * Pages plein écran « Fiche club » (effectif, calendrier, résultats),
 * « Match » (pronos, compos, stats, tête-à-tête) et « Fiche joueur ». Données lues via /api/groups/…
 * qui interroge BSD avec un cache serveur.
 */
import {
  football, matches, escapeHtml, teamCrest, playerPhotoImg, nameInitials, displayTeamName, leagueDotHtml,
  formatKickoffLabel, formatCountdown, kickoffClockParts, parseKickoffDate, showToast,
} from './api.js';
import { playerPageHtml, bindPlayerPage, bindPlayerShelf, updatePlayerSection } from './playerPage.js';
import { pickerHtml, pickerListHtml, duelHtml, bindRadarAxes } from './playerRadar.js';
import { countryNameFr } from './countries.js';
import { SEARCH_MIN_LENGTH, searchHeaderHtml, searchBodyHtml } from './searchPage.js';
import { pitchRows } from './lineupData.js';

const PARIS_TZ = 'Europe/Paris';
const POSITION_LABELS = { G: 'Gardiens', D: 'Défenseurs', M: 'Milieux', F: 'Attaquants' };
const POSITION_FILTERS = [['all', 'Tous'], ['G', 'Gardiens'], ['D', 'Déf.'], ['M', 'Milieux'], ['F', 'Att.']];
const RESULT_CLASS = { V: 'is-win', N: 'is-draw', D: 'is-loss' };

let hooks = {
  /** (groupId, competitionId, teamId, teamName) => Promise<ligne de classement | null> */
  loadStanding: async () => null,
  /** (predictions) => HTML du panneau des pronos du groupe */
  pronosHtml: () => '',
  /** (matchId) => va au match dans la liste pour pronostiquer */
  onPredict: null,
};

export function configureFootballPages(next) {
  hooks = { ...hooks, ...next };
}

/* ---------- Pile de pages et coquille ---------- */

const stack = [];
let renderSeq = 0;
let lastFocus = null;

function overlay() {
  return document.getElementById('fp-overlay');
}

function ensureOverlay() {
  let el = overlay();
  if (el) return el;
  lastFocus = document.activeElement;
  document.body.insertAdjacentHTML('beforeend', `
    <div class="fp-overlay" id="fp-overlay" role="dialog" aria-modal="true" aria-labelledby="fp-title">
      <div class="fp-page" id="fp-page"></div>
    </div>`);
  el = overlay();
  // Sur tablette, la fiche laisse voir la liste : toucher à côté la ferme.
  el.addEventListener('click', (e) => { if (e.target === el) closeFootballPages(); });
  document.body.classList.add('fp-open');
  document.addEventListener('keydown', onKeydown);
  return el;
}

function onKeydown(e) {
  if (e.key === 'Escape') goBack();
}

export function closeFootballPages() {
  stack.length = 0;
  renderSeq += 1;
  overlay()?.remove();
  document.body.classList.remove('fp-open');
  document.removeEventListener('keydown', onKeydown);
  if (lastFocus?.isConnected) lastFocus.focus?.({ preventScroll: true });
  lastFocus = null;
}

/** Nombre de pages empilées (fiche club, match, joueur). */
export function footballPagesDepth() {
  return stack.length;
}

export function goBack() {
  stack.pop();
  if (!stack.length) {
    closeFootballPages();
    return;
  }
  renderTop();
}

function push(page) {
  ensureOverlay();
  stack.push(page);
  renderTop();
}

function renderTop() {
  const page = stack[stack.length - 1];
  if (!page) return;
  const seq = ++renderSeq;
  const root = document.getElementById('fp-page');
  if (!root) return;
  root.scrollTop = 0;
  if (page.type === 'club') renderClub(root, page, seq);
  else if (page.type === 'player') renderPlayer(root, page, seq);
  else if (page.type === 'compare') renderCompare(root, page);
  else if (page.type === 'search') renderSearch(root, page);
  else renderMatch(root, page, seq);
}

function isCurrent(seq) {
  return seq === renderSeq && overlay();
}

function backBarHtml(title) {
  const label = stack.length > 1 ? 'Retour' : 'Fermer';
  return `<div class="fp-bar">
    <button type="button" class="fp-icon-btn" data-fp-back aria-label="${label}">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
    </button>
    <span class="fp-bar-title">${title}</span>
    <span class="fp-bar-spacer" aria-hidden="true"></span>
  </div>`;
}

function tabsHtml(tabs, active, label) {
  return `<div class="fp-tabs" role="tablist" aria-label="${label}">${tabs.map(([id, text]) =>
    `<button type="button" role="tab" class="fp-tab${id === active ? ' is-active' : ''}" data-fp-tab="${id}" aria-selected="${id === active}">${text}</button>`
  ).join('')}</div>`;
}

function bindShell(root, page) {
  root.querySelector('[data-fp-back]')?.addEventListener('click', goBack);
  root.querySelectorAll('[data-fp-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (page.tab === btn.dataset.fpTab) return;
      page.tab = btn.dataset.fpTab;
      // Sur la fiche joueur les onglets sont sous un grand en-tête : on ne remonte pas.
      const scroller = document.getElementById('fp-page');
      const keep = page.type === 'player' ? scroller.scrollTop : 0;
      renderTop();
      scroller.scrollTop = keep;
    });
  });
}

function loadingHtml() {
  return '<div class="fp-state">Chargement…</div>';
}

function emptyHtml(text) {
  return `<div class="fp-state">${text}</div>`;
}

function sectionLabel(text, aside = '') {
  return `<div class="fp-label-row"><span class="fp-label">${text}</span>${aside ? `<span class="fp-label-aside">${aside}</span>` : ''}</div>`;
}

/* ---------- Dates ---------- */

function dateParts(iso) {
  const d = parseKickoffDate(iso);
  if (!d) return null;
  const fmt = (opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS_TZ, ...opts }).format(d);
  return {
    weekday: fmt({ weekday: 'short' }).replace(/\.$/, ''),
    day: fmt({ day: 'numeric' }),
    month: fmt({ month: 'short' }).replace(/\.$/, ''),
    year: fmt({ year: 'numeric' }),
    time: fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  };
}

function shortDate(iso) {
  const p = dateParts(iso);
  return p ? `${p.day} ${p.month}` : '';
}

function monthYear(iso) {
  const p = dateParts(iso);
  return p ? `${p.month} ${p.year}` : '';
}

function formatReturn(iso) {
  const p = dateParts(iso);
  return p ? `retour ~${p.day} ${p.month}` : '';
}

function numberFr(n) {
  return String(n).replace('.', ',');
}

/* ---------- Petits blocs ---------- */

function resultLetter(gf, ga) {
  if (gf > ga) return 'V';
  if (gf < ga) return 'D';
  return 'N';
}

function resultChip(letter) {
  return `<span class="fp-chip ${RESULT_CLASS[letter] ?? ''}" aria-label="${{ V: 'Victoire', N: 'Nul', D: 'Défaite' }[letter] ?? letter}">${letter}</span>`;
}

/** Résultats d'une équipe (du plus récent au plus ancien) vus de son côté. */
function teamResults(events, teamId) {
  return events
    .filter(e => e.home.score != null && e.away.score != null)
    .map((e) => {
      const isHome = Number(e.home.id) === Number(teamId);
      const gf = isHome ? e.home.score : e.away.score;
      const ga = isHome ? e.away.score : e.home.score;
      return { e, isHome, gf, ga, letter: resultLetter(gf, ga), opp: isHome ? e.away : e.home };
    });
}

function crestHtml(name, compCode, teamId, size = 'md') {
  return `<span class="fp-crest fp-crest-${size}">${teamCrest(name, compCode, teamId)}</span>`;
}

/* ---------- Recherche ---------- */

const SEARCH_DELAY_MS = 250;

/**
 * @param {{groupId:number, userId:number, onCompetition:(id:number)=>void, onMember:(id:number)=>void}} opts
 */
export function openSearchPage(opts) {
  if (stack.at(-1)?.type === 'search') return;
  push({ type: 'search', ...opts, q: '', results: null, error: null, request: 0, scroll: 0 });
  // Dans le geste d'ouverture, sinon iOS n'affiche pas le clavier.
  document.getElementById('fps-input')?.focus();
}

function renderSearch(root, page) {
  root.innerHTML = `${searchHeaderHtml(backBarHtml('Recherche'), page.q)}<div class="fp-body" id="fps-results" aria-live="polite"></div>`;
  bindShell(root, page);
  const input = root.querySelector('#fps-input');
  const clear = root.querySelector('#fps-clear');
  input.addEventListener('input', () => {
    page.q = input.value;
    clear.hidden = !page.q;
    scheduleSearch(page);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  clear.addEventListener('click', () => {
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.focus();
  });
  drawSearchResults(page);
  root.scrollTop = page.scroll;
}

function scheduleSearch(page) {
  clearTimeout(page.timer);
  // Toute frappe périme la réponse en route.
  const request = ++page.request;
  page.error = null;
  const query = page.q.trim();
  if (query.length < SEARCH_MIN_LENGTH) {
    page.results = null;
    drawSearchResults(page);
    return;
  }
  if (page.results) document.getElementById('fps-results')?.classList.add('is-stale');
  else drawSearchResults(page);
  page.timer = setTimeout(() => runSearch(page, query, request), SEARCH_DELAY_MS);
}

/** Les joueurs (BSD, parfois lent) complètent la liste sans retenir le reste. */
async function runSearch(page, query, request) {
  const playersPromise = football.searchPlayers(page.groupId, query).then(r => r.players, () => null);
  let results = null;
  let error = null;
  try {
    results = await football.search(page.groupId, query);
    for (const u of results.members) u.isMe = Number(u.id) === Number(page.userId);
  } catch (err) {
    error = err.message;
  }
  if (request !== page.request) return;
  Object.assign(page, { results: results && { ...results, playersPending: true }, error, scroll: 0 });
  drawSearchResults(page);
  if (!results) return;

  const players = await playersPromise;
  if (request !== page.request) return;
  page.results = { ...results, players: players ?? [], playersUnavailable: players === null };
  drawSearchResults(page);
}

function drawSearchResults(page) {
  // Une fiche ouverte entre-temps recouvre la recherche : le retour la redessinera.
  const body = stack.at(-1) === page ? document.getElementById('fps-results') : null;
  if (!body) return;
  body.classList.remove('is-stale');
  body.innerHTML = searchBodyHtml(page);
  bindActivate(body, '[data-fps]', node => openSearchResult(page, node.dataset.fps, page.results?.[node.dataset.fps]?.[Number(node.dataset.index)]));
}

function openSearchResult(page, kind, item) {
  if (!item) return;
  const { groupId } = page;
  page.scroll = document.getElementById('fp-page')?.scrollTop ?? 0;
  if (kind === 'clubs') {
    openClubPage({ groupId, teamId: item.id, teamName: item.name, compCode: item.compCode, competitionId: item.competitionId });
  } else if (kind === 'players') openPlayerPage({ groupId, playerId: item.id, playerName: item.name });
  else if (kind === 'matches') openMatchPage({ groupId, matchId: item.id });
  else {
    closeFootballPages();
    if (kind === 'competitions') page.onCompetition(item.id);
    else page.onMember(item.id);
  }
}

/* ---------- Fiche joueur ---------- */

/** @param {{groupId:number, playerId:number|string, playerName?:string}} opts */
export function openPlayerPage({ groupId, playerId, playerName }) {
  const id = Number(playerId);
  if (!Number.isFinite(id) || id <= 0) return;
  const page = { type: 'player', groupId, playerId: id, playerName, tab: 'stats', axis: 0, season: null, cup: null, data: null };
  page.onCompare = () => push({ type: 'compare', playerId: id, radar: page.data.radar, otherId: null, query: '', axis: page.axis });
  push(page);
}

async function renderPlayer(root, page, seq) {
  const draw = (body) => {
    root.innerHTML = body;
    bindShell(root, page);
    if (!page.data) return;
    bindPlayerPage(root, page);
    bindPlayerShelf(root, page);
  };
  if (page.data) {
    draw(playerPageHtml(page, backBarHtml('Fiche joueur')));
    return;
  }
  const shell = (state) => `<header class="fp-hero">${backBarHtml('Fiche joueur')}<h2 class="fp-club-head fp-club-name" id="fp-title">${escapeHtml(page.playerName ?? 'Joueur')}</h2></header><div class="fp-body">${state}</div>`;
  draw(shell(loadingHtml()));
  // Toutes les parties partent ensemble : l'en-tête s'affiche sans attendre les plus lentes.
  const sections = {};
  const showSection = (part, value) => {
    sections[part] = value;
    if (!page.data) return;
    page.data[part] = value;
    if (stack.at(-1) === page && overlay()) updatePlayerSection(root, page, part);
  };
  const loadSection = async (part) => {
    const data = await football.player(page.groupId, page.playerId, part).catch(() => null);
    showSection(part, data?.[part] ?? null);
  };
  loadSection('career');
  loadSection('recent');
  loadSection('honours');
  loadRadar(page, value => showSection('radar', value));
  try {
    const profile = await football.player(page.groupId, page.playerId, 'profile');
    if (!isCurrent(seq)) return;
    page.data = { ...profile, ...sections };
    renderTop();
  } catch (err) {
    if (!isCurrent(seq)) return;
    draw(shell(emptyHtml(escapeHtml(err.message))));
  }
}

const RADAR_RETRY_MS = 4000;
const RADAR_TRIES = 20;

/** Le tout premier calcul d'un championnat dépasse une requête : on redemande tant que la fiche est ouverte. */
async function loadRadar(page, show) {
  for (let i = 0; i < RADAR_TRIES; i += 1) {
    const radar = (await football.playerRadar(page.groupId, page.playerId).catch(() => null))?.radar ?? null;
    if (radar?.status !== 'pending') {
      show(radar);
      return;
    }
    if (i === 0) show(radar);
    await new Promise(resolve => setTimeout(resolve, RADAR_RETRY_MS));
    if (!stack.includes(page)) return;
  }
  show(null);
}

/** Face-à-face : choix de l'autre joueur, puis les deux profils superposés. */
function renderCompare(root, page) {
  root.innerHTML = `<header class="fp-hero">${backBarHtml('Comparer')}<h2 class="fp-visually-hidden" id="fp-title">Comparer deux joueurs</h2></header><div class="fp-body" id="fp-body"></div>`;
  bindShell(root, page);
  const body = root.querySelector('#fp-body');
  if (page.otherId) {
    const draw = () => {
      body.innerHTML = duelHtml(page.radar, page.playerId, page.otherId, page.axis);
      bindRadarAxes(body, (axis) => { page.axis = axis; draw(); });
      body.querySelector('[data-rd-change]').addEventListener('click', () => { page.otherId = null; renderTop(); });
    };
    draw();
    return;
  }
  body.innerHTML = pickerHtml(page.radar, page.playerId, page.query);
  const list = body.querySelector('#rd-list');
  const bindList = () => bindActivate(list, '[data-rd-pick]', (node) => { page.otherId = Number(node.dataset.rdPick); renderTop(); });
  body.querySelector('#rd-query').addEventListener('input', (e) => {
    page.query = e.target.value;
    list.innerHTML = pickerListHtml(page.radar, page.playerId, page.query);
    bindList();
  });
  bindList();
}

function bindPlayerLinks(root, groupId) {
  bindActivate(root, '[data-fp-player]', (node) => openPlayerPage({
    groupId, playerId: node.dataset.fpPlayer, playerName: node.dataset.name,
  }));
}

function playerLinkAttrs(p) {
  return p.id ? ` data-fp-player="${Number(p.id)}" data-name="${escapeHtml(p.fullName ?? p.name)}" role="button" tabindex="0"` : '';
}

/* ---------- Fiche club ---------- */

/**
 * @param {{groupId:number, teamId:number|string, teamName:string, compCode?:string, competitionId?:number|string}} opts
 */
export function openClubPage(opts) {
  const teamId = Number(opts.teamId);
  if (!Number.isFinite(teamId) || teamId <= 0) {
    showToast('Fiche indisponible pour ce club', 'error');
    return;
  }
  push({ type: 'club', ...opts, teamId, tab: 'squad', filter: 'all', data: null, standing: undefined });
}

async function renderClub(root, page, seq) {
  root.innerHTML = clubShellHtml(page);
  bindShell(root, page);
  bindClubBody(root, page);

  if (!page.data) {
    const standingPromise = page.standing === undefined && page.competitionId
      ? hooks.loadStanding(page.groupId, page.competitionId, page.teamId, page.teamName).catch(() => null)
      : Promise.resolve(page.standing ?? null);
    // Le classement complète l'en-tête quand il arrive, sans retenir la fiche.
    standingPromise.then((standing) => {
      page.standing = standing;
      if (stack.at(-1) !== page || !overlay()) return;
      const meta = root.querySelector('[data-fp-club-meta]');
      if (meta) meta.innerHTML = clubMetaHtml(page);
    });
    try {
      const data = await football.club(page.groupId, page.teamId);
      if (!isCurrent(seq)) return;
      page.data = data;
      renderTop();
    } catch (err) {
      if (!isCurrent(seq)) return;
      // Sans BSD : on garde l'en-tête avec le classement, et on explique le reste.
      root.querySelector('#fp-body').innerHTML = emptyHtml(escapeHtml(err?.message ?? 'Erreur'));
    }
  }
}

function clubMetaHtml({ data, standing }) {
  const metaParts = [];
  if (standing?.position) metaParts.push(`<strong>${Number(standing.position) === 1 ? '1er' : `${standing.position}e`}</strong>`);
  if (standing?.points != null) metaParts.push(`${standing.points} pts`);
  if (data?.team?.coach) metaParts.push(`Entr. ${escapeHtml(data.team.coach)}`);
  return metaParts.join(' · ') || '&nbsp;';
}

function clubShellHtml(page) {
  const { data } = page;
  const name = data?.team?.name || page.teamName || 'Club';
  const compCode = page.compCode || null;
  const form = data ? teamResults(data.results, page.teamId).slice(0, 5).reverse() : [];

  return `
    <header class="fp-hero">
      ${backBarHtml('Fiche club')}
      <div class="fp-club-head">
        ${crestHtml(name, compCode, page.teamId, 'lg')}
        <div class="fp-club-id">
          <h2 class="fp-club-name" id="fp-title">${escapeHtml(name)}</h2>
          <div class="fp-club-meta">${compCode ? leagueDotHtml(compCode) : ''}<span data-fp-club-meta>${clubMetaHtml(page)}</span></div>
        </div>
      </div>
      ${form.length ? `<div class="fp-club-form" aria-label="5 derniers matchs">${form.map(r => resultChip(r.letter)).join('')}</div>` : ''}
    </header>
    ${tabsHtml([['squad', 'Effectif'], ['fixtures', 'Calendrier'], ['results', 'Résultats']], page.tab, 'Sections du club')}
    <div class="fp-body" id="fp-body">${data ? clubBodyHtml(page) : loadingHtml()}</div>`;
}

function clubBodyHtml(page) {
  if (page.tab === 'fixtures') return clubFixturesHtml(page);
  if (page.tab === 'results') return clubResultsHtml(page);
  return clubSquadHtml(page);
}

function clubSquadHtml(page) {
  const squad = page.data.squad ?? [];
  if (!squad.length) return emptyHtml('Effectif pas encore disponible.');
  const ages = squad.map(p => p.age).filter(a => a != null);
  const avgAge = ages.length ? numberFr((ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1)) : null;
  const absents = squad.filter(p => p.availability && p.availability !== 'available').length;
  const shown = page.filter === 'all' ? squad : squad.filter(p => p.position === page.filter);

  const groups = ['G', 'D', 'M', 'F']
    .map(pos => [pos, shown.filter(p => p.position === pos)])
    .filter(([, list]) => list.length);

  return `
    <div class="fp-filters" role="group" aria-label="Filtrer par poste">
      ${POSITION_FILTERS.map(([id, text]) => `<button type="button" class="fp-filter${page.filter === id ? ' is-active' : ''}" data-fp-filter="${id}" aria-pressed="${page.filter === id}">${text}</button>`).join('')}
    </div>
    <div class="fp-summary">
      <span>${squad.length} joueurs${avgAge ? ` · âge moyen ${avgAge}` : ''}</span>
      ${absents ? `<span class="fp-summary-alert">${absents} absent${absents > 1 ? 's' : ''}</span>` : ''}
    </div>
    ${groups.map(([pos, list]) => `
      <section class="fp-section">
        ${sectionLabel(`${POSITION_LABELS[pos]} · ${list.length}`)}
        <div class="fp-card fp-list">${list.map(playerRowHtml).join('')}</div>
      </section>`).join('')}`;
}

function playerRowHtml(p) {
  const meta = [countryNameFr(p.nationality),p.age != null ? `${p.age} ans` : null].filter(Boolean).map(escapeHtml).join(' · ');
  const out = p.availability && p.availability !== 'available';
  const reason = { injured: 'Blessé', suspended: 'Suspendu', doubtful: 'Incertain' }[p.availability] ?? 'Absent';
  const ret = p.returnDate ? ` · ${formatReturn(p.returnDate)}` : '';
  const photo = playerPhotoImg(p.id);
  const pill = out ? `<span class="fp-pill-alert" title="${escapeHtml(p.injury ?? '')}">${reason}${ret}</span>` : '';
  // Avec le portrait, la ligne n'a plus la place d'une pastille à droite : elle passe sous le nom.
  return `<div class="fp-row${p.id ? ' is-link' : ''}"${playerLinkAttrs(p)}>
    ${photo
      ? `<span class="fp-row-num">${p.number ?? '–'}</span>
    <span class="fp-face" data-photo data-initials="${escapeHtml(nameInitials(p.fullName ?? p.name))}">${photo}</span>`
      : `<span class="fp-num">${p.number ?? '–'}</span>`}
    <div class="fp-row-main">
      <div class="fp-row-title">${escapeHtml(p.name)}</div>
      ${meta ? `<div class="fp-row-sub">${meta}</div>` : ''}
      ${photo ? pill : ''}
    </div>
    ${photo ? '' : pill}
  </div>`;
}

function clubEventCompHtml(e) {
  // BSD donne des libellés anglais (« Regular season · Matchday 16 ») : « J16 » suffit.
  const label = e.round ? `J${e.round}` : (e.roundLabel || '');
  return `${e.compCode ? leagueDotHtml(e.compCode) : ''}${escapeHtml(label)}`;
}

function clubFixturesHtml(page) {
  const list = page.data.upcoming ?? [];
  if (!list.length) return emptyHtml('Aucun match programmé pour le moment.');
  return `<section class="fp-section">
    ${sectionLabel('Prochains matchs')}
    <div class="fp-stack">${list.map((e) => {
      const isHome = Number(e.home.id) === page.teamId;
      const opp = isHome ? e.away : e.home;
      const p = dateParts(e.date);
      const g = e.group;
      let action = '';
      if (g?.prediction) {
        action = `<span class="fp-tag is-done">Mon prono ${g.prediction.home}-${g.prediction.away}</span>`;
      } else if (g && !g.locked) {
        action = `<button type="button" class="fp-tag is-todo" data-fp-predict="${g.matchId}">Pronostiquer</button>`;
      } else if (g?.locked) {
        action = '<span class="fp-tag">Verrouillé</span>';
      }
      const openAttrs = g ? ` data-fp-match="${g.matchId}" role="button" tabindex="0"` : '';
      return `<div class="fp-card fp-fixture${g ? ' is-link' : ''}"${openAttrs}>
        <div class="fp-date">
          <span class="fp-date-wd">${p?.weekday ?? ''}</span>
          <span class="fp-date-day">${p?.day ?? ''}</span>
          <span class="fp-date-time">${p?.time ?? ''}</span>
        </div>
        ${crestHtml(opp.name, e.compCode, opp.id, 'sm')}
        <div class="fp-row-main">
          <div class="fp-row-title">${escapeHtml(displayTeamName(opp.name))}</div>
          <div class="fp-row-sub">${clubEventCompHtml(e)}${e.roundLabel || e.round ? ' · ' : ''}${isHome ? 'Domicile' : 'Extérieur'}</div>
        </div>
        ${action}
      </div>`;
    }).join('')}</div>
  </section>`;
}

function clubResultsHtml(page) {
  const rows = teamResults(page.data.results ?? [], page.teamId);
  const rec = page.data.record;
  const recCard = (label, r) => `<div class="fp-card fp-record">
      <div class="fp-row-sub">${label}</div>
      <div class="fp-record-main">${r.w}V · ${r.d}N · ${r.l}D</div>
      <div class="fp-row-sub">${r.gf} buts pour · ${r.ga} contre</div>
    </div>`;
  return `
    <section class="fp-section">
      ${sectionLabel('Derniers résultats')}
      ${rows.length ? `<div class="fp-card fp-list">${rows.map(({ e, isHome, letter, opp }) => {
        const g = e.group;
        const pred = g?.prediction ? `Mon prono ${g.prediction.home}-${g.prediction.away}${g.prediction.points != null ? ` · ${g.prediction.points > 0 ? '+' : ''}${g.prediction.points}` : ''}` : '';
        const openAttrs = g ? ` data-fp-match="${g.matchId}" role="button" tabindex="0"` : '';
        return `<div class="fp-row${g ? ' is-link' : ''}"${openAttrs}>
          ${resultChip(letter)}
          <div class="fp-row-main">
            <div class="fp-row-title">${escapeHtml(displayTeamName(opp.name))}</div>
            <div class="fp-row-sub">${clubEventCompHtml(e)}${e.roundLabel || e.round ? ' · ' : ''}${isHome ? 'Dom.' : 'Ext.'} · ${shortDate(e.date)}${pred ? ` · ${pred}` : ''}</div>
          </div>
          <span class="fp-score">${e.home.score}–${e.away.score}</span>
        </div>`;
      }).join('')}</div>` : emptyHtml('Aucun résultat cette saison.')}
    </section>
    ${rec ? `<section class="fp-section">
      ${sectionLabel('Bilan de la saison')}
      <div class="fp-grid-2">${recCard('Domicile', rec.home)}${recCard('Extérieur', rec.away)}</div>
    </section>` : ''}`;
}

function bindClubBody(root, page) {
  root.querySelectorAll('[data-fp-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      page.filter = btn.dataset.fpFilter;
      renderTop();
    });
  });
  root.querySelectorAll('[data-fp-predict]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.fpPredict);
      closeFootballPages();
      hooks.onPredict?.(id);
    });
  });
  bindPlayerLinks(root, page.groupId);
  bindActivate(root, '[data-fp-match]', (node) => openMatchPage({ groupId: page.groupId, matchId: Number(node.dataset.fpMatch) }));
}

function bindActivate(root, selector, fn) {
  root.querySelectorAll(selector).forEach((node) => {
    node.addEventListener('click', () => fn(node));
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      fn(node);
    });
  });
}

/* ---------- Page match ---------- */

/** @param {{groupId:number, matchId:number}} opts */
export function openMatchPage({ groupId, matchId, tab = null }) {
  if (!matchId) return;
  push({ type: 'match', groupId, matchId, tab, detail: null, tabs: {} });
}

function matchPhase(m) {
  if (['finished', 'FT', 'ended'].includes(m.status)) return 'finished';
  if (['live', 'inprogress'].includes(m.status)) return 'live';
  const d = parseKickoffDate(m.kickoff_at);
  return d && d <= new Date() ? 'live' : 'upcoming';
}

async function renderMatch(root, page, seq) {
  if (!page.detail) {
    root.innerHTML = `<header class="fp-hero">${backBarHtml('Match')}<h2 class="fp-visually-hidden" id="fp-title">Match</h2></header><div class="fp-body">${loadingHtml()}</div>`;
    bindShell(root, page);
    try {
      page.detail = await matches.detail(page.groupId, page.matchId);
    } catch (err) {
      if (!isCurrent(seq)) return;
      root.querySelector('.fp-body').innerHTML = emptyHtml(escapeHtml(err.message));
      return;
    }
    if (!isCurrent(seq)) return;
    const phase = matchPhase(page.detail.match);
    page.tab = page.tab ?? (phase === 'upcoming' ? 'h2h' : 'stats');
  }

  const m = page.detail.match;
  root.innerHTML = `${matchHeroHtml(page)}<div class="fp-body" id="fp-body">${loadingHtml()}</div>`;
  bindShell(root, page);
  bindActivate(root, '[data-fp-club]', (node) => openClubPage({
    groupId: page.groupId,
    teamId: node.dataset.fpClub,
    teamName: node.dataset.name,
    compCode: m.comp_code,
    competitionId: m.competition_id,
  }));

  const body = root.querySelector('#fp-body');
  try {
    const html = await matchTabHtml(page);
    if (!isCurrent(seq)) return;
    body.innerHTML = html;
    bindMatchBody(body);
    bindPlayerLinks(body, page.groupId);
  } catch (err) {
    if (!isCurrent(seq)) return;
    body.innerHTML = emptyHtml(escapeHtml(err.message));
  }
}

function matchHeroHtml(page) {
  const m = page.detail.match;
  const phase = matchPhase(m);
  const hasScore = m.home_score != null && m.away_score != null && phase !== 'upcoming';
  const label = [m.comp_nom, m.matchday ? `J${m.matchday}` : (m.round_name || null)].filter(Boolean).map(escapeHtml).join(' · ');
  const clock = kickoffClockParts(m.kickoff_at);
  const countdown = formatCountdown(m.kickoff_at);
  const team = (side) => {
    const name = side === 'home' ? m.home_team_name : m.away_team_name;
    const id = side === 'home' ? m.home_bsd_team_id : m.away_bsd_team_id;
    const attrs = id ? ` data-fp-club="${Number(id)}" data-name="${escapeHtml(name)}" role="button" tabindex="0" aria-label="Fiche club ${escapeHtml(name)}"` : '';
    return `<div class="fp-team${id ? ' is-link' : ''}"${attrs}>
      ${crestHtml(name, m.comp_code, id, 'lg')}
      <span class="fp-team-name">${escapeHtml(displayTeamName(name))}</span>
    </div>`;
  };
  const center = hasScore
    ? `<div class="fp-scoreline" aria-label="Score ${m.home_score} à ${m.away_score}">${m.home_score}<span class="fp-colon">:</span>${m.away_score}</div>
       <div class="fp-when">${phase === 'live' ? '<span class="fp-live">En direct</span>' : 'Terminé'}</div>`
    : `<div class="fp-scoreline fp-clock">${clock ? `${clock.hour}<span class="fp-colon">:</span>${clock.minute}` : '–'}</div>
       <div class="fp-when">${escapeHtml(formatKickoffLabel(m.kickoff_at).split(' · ')[0] ?? '')}</div>
       ${countdown ? `<span class="fp-countdown">${countdown}</span>` : ''}`;

  return `<header class="fp-hero">
    ${backBarHtml(`${m.comp_code ? leagueDotHtml(m.comp_code) : ''}${label}`)}
    <h2 class="fp-visually-hidden" id="fp-title">${escapeHtml(m.home_team_name)} – ${escapeHtml(m.away_team_name)}</h2>
    <div class="fp-match-head">${team('home')}<div class="fp-match-center">${center}</div>${team('away')}</div>
  </header>
  ${tabsHtml([['pronos', 'Pronos'], ['lineups', 'Compos'], ['stats', 'Stats'], ['h2h', 'Tête-à-tête']], page.tab, 'Sections du match')}`;
}

const LIVE_INSIGHT_MAX_AGE_MS = 60_000;

async function insight(page, kind) {
  // En direct (buts, notes), on relit l'onglet s'il a plus d'une minute.
  const cached = page.tabs[kind];
  const stale = cached && matchPhase(page.detail.match) === 'live'
    && Date.now() - cached.at > LIVE_INSIGHT_MAX_AGE_MS;
  if (!cached || stale) {
    const promise = football.insights(page.groupId, page.matchId, kind)
      .catch((err) => { delete page.tabs[kind]; throw err; });
    page.tabs[kind] = { promise, at: Date.now() };
  }
  return page.tabs[kind].promise;
}

async function matchTabHtml(page) {
  const m = page.detail.match;
  if (page.tab === 'pronos') return pronosTabHtml(page);
  if (page.tab === 'lineups') return lineupsTabHtml(await insight(page, 'lineups'), m);
  if (page.tab === 'stats') {
    if (matchPhase(m) === 'upcoming') return emptyHtml('Les statistiques arriveront au coup d’envoi.');
    return statsTabHtml(await insight(page, 'stats'), m);
  }
  const [data, homeRow, awayRow] = await Promise.all([
    insight(page, 'h2h'),
    hooks.loadStanding(page.groupId, m.competition_id, m.home_bsd_team_id, m.home_team_name).catch(() => null),
    hooks.loadStanding(page.groupId, m.competition_id, m.away_bsd_team_id, m.away_team_name).catch(() => null),
  ]);
  return h2hTabHtml(data, m, homeRow, awayRow);
}

function pronosTabHtml(page) {
  const { match: m, predictions = [], myPrediction } = page.detail;
  const mine = myPrediction
    ? `<div class="fp-card fp-callout"><span class="fp-callout-main">Mon prono ${myPrediction.home_score}-${myPrediction.away_score}</span>${myPrediction.points != null ? `<span class="fp-row-sub">${myPrediction.points > 0 ? '+' : ''}${myPrediction.points} pt${Math.abs(myPrediction.points) > 1 ? 's' : ''}</span>` : ''}</div>`
    : '';
  if (!m.isLocked) {
    return `${mine}
      <div class="fp-card fp-callout">
        <span class="fp-row-sub">Les pronos du groupe seront visibles au coup d’envoi.</span>
        ${hooks.onPredict ? `<button type="button" class="fp-tag is-todo" data-fp-predict="${m.id}">${myPrediction ? 'Modifier mon prono' : 'Pronostiquer'}</button>` : ''}
      </div>`;
  }
  return `${mine}<div class="fp-card fp-pronos">${hooks.pronosHtml(predictions)}</div>`;
}

const BALL_SVG = '<svg class="fp-ico-ball" viewBox="0 0 16 16" aria-hidden="true"><circle class="ball-bg" cx="8" cy="8" r="7.2"/><path class="ball-mark" d="M8 4.6l2.6 1.9-1 3.1H6.4l-1-3.1zM8 .8a7.2 7.2 0 0 1 3.4.85L10.1 3 8 2.2 5.9 3 4.6 1.65A7.2 7.2 0 0 1 8 .8zM14.9 6.4a7.2 7.2 0 0 1-.6 5.2l-1.4-.6-.2-2.3 1.2-1.9zM1.1 6.4l1 .4 1.2 1.9-.2 2.3-1.4.6a7.2 7.2 0 0 1-.6-5.2zM5.3 14.7l.5-1.7 2.2-.9 2.2.9.5 1.7a7.2 7.2 0 0 1-5.4 0z"/></svg>';
const BOOT_SVG = '<svg class="fp-ico-boot" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.2 4.2h3.6l.4 3.2c1.6.9 3.6 1.4 5.8 1.6 1.4.1 2.2 1 2.2 2.2v.9c0 .5-.4.9-.9.9H3.4c-.5 0-.9-.4-.9-.9V5c0-.4.3-.8.7-.8zM4 13.6h1.3v1.4H4zM7.4 13.6h1.3v1.4H7.4zM10.8 13.6h1.3v1.4h-1.3zM14 13.6h1.3v1.4H14z"/></svg>';
const STAR_SVG = '<svg class="fp-ico-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z"/></svg>';

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const formatRating = r => r.toFixed(1).replace('.', ',');
function ratingClass(r) {
  if (r >= 8) return 'r-top';
  if (r >= 7) return 'r-good';
  if (r >= 6) return 'r-mid';
  return 'r-low';
}

const OWN_BALL_SVG = BALL_SVG.replace('fp-ico-ball', 'fp-ico-ball is-own');
const goalIcons = (p, countHtml) => [[p.goals, BALL_SVG], [p.ownGoals, OWN_BALL_SVG]]
  .filter(([count]) => count > 0)
  .map(([count, icon]) => `${icon}${count > 1 ? countHtml(count) : ''}`).join('');

/** Ballon (droite, rouge pour un CSC), chaussure (gauche), note (haut gauche) et étoile autour de la pastille. */
function playerStatBadges(p, isMvp) {
  let html = '';
  const balls = goalIcons(p, count => `<span class="fp-badge-count">×${count}</span>`);
  if (balls) html += `<span class="fp-goals">${balls}</span>`;
  if (p.assists > 0) {
    html += `<span class="fp-assists">${BOOT_SVG}${p.assists > 1 ? `<span class="fp-badge-count">×${p.assists}</span>` : ''}</span>`;
  }
  if (p.rating != null) html += `<span class="fp-pnote ${ratingClass(p.rating)}">${formatRating(p.rating)}</span>`;
  if (isMvp) html += `<span class="fp-mvp-star">${STAR_SVG}</span>`;
  return html;
}

function mvpCardHtml(mvp, m, phase) {
  const team = mvp.side === 'home' ? m.home_team_name : m.away_team_name;
  const parts = [displayTeamName(team)];
  if (mvp.goals > 0) parts.push(plural(mvp.goals, 'but'));
  if (mvp.assists > 0) parts.push(`${mvp.assists} passe${mvp.assists > 1 ? 's' : ''} déc.`);
  return `<div class="fp-card fp-mvp is-link"${playerLinkAttrs(mvp)}>
    <span class="fp-mvp-badge">${STAR_SVG}</span>
    <div class="fp-mvp-main">
      <div class="fp-mvp-kicker">${phase === 'live' ? 'Meilleur joueur pour l’instant' : 'Homme du match'}</div>
      <div class="fp-mvp-name">${escapeHtml(mvp.name)}</div>
      <div class="fp-mvp-sub">${parts.map(escapeHtml).join(' · ')}</div>
    </div>
    <span class="fp-mvp-rating ${ratingClass(mvp.rating)}">${formatRating(mvp.rating)}</span>
  </div>`;
}

function lineupsTabHtml(data, m) {
  if (!data?.available) {
    return emptyHtml('Compos pas encore disponibles. Elles arrivent en général une heure avant le coup d’envoi.');
  }
  const badge = data.status === 'confirmed'
    ? '<span class="fp-tag is-done">Compos officielles</span>'
    : '<span class="fp-tag">Compos probables</span>';
  const mvpId = data.mvp ? Number(data.mvp.id) : null;
  const everyone = [data.home, data.away].filter(Boolean).flatMap(s => [...s.rows.flat(), ...s.subs]);
  const hasGoals = everyone.some(p => p.goals > 0);
  const hasOwnGoals = everyone.some(p => p.ownGoals > 0);
  const hasAssists = everyone.some(p => p.assists > 0);
  const half = (side, cls) => {
    const s = data[side];
    if (!s) return `<div class="fp-half ${cls}"></div>`;
    const rows = pitchRows(s.rows, side);
    return `<div class="fp-half ${cls}">${rows.map(row => `<div class="fp-line">${row.map(p => {
      const isMvp = mvpId != null && Number(p.id) === mvpId;
      return `
      <div class="fp-player is-link${isMvp ? ' is-mvp' : ''}"${playerLinkAttrs(p)}>
        <span class="fp-player-dot">${p.number ?? ''}${p.captain ? '<span class="fp-captain" aria-label="Capitaine">C</span>' : ''}${playerStatBadges(p, isMvp)}</span>
        <span class="fp-player-name">${escapeHtml(p.name)}</span>
      </div>`;
    }).join('')}</div>`).join('')}</div>`;
  };
  const subStats = (p) => `${p.goals > 0 || p.ownGoals > 0 ? `<span class="fp-sub-stat">${goalIcons(p, count => `×${count}`)}</span>` : ''}${
    p.assists > 0 ? `<span class="fp-sub-stat">${BOOT_SVG}${p.assists > 1 ? `×${p.assists}` : ''}</span>` : ''}${
    p.rating != null ? `<span class="fp-pnote fp-sub-note ${ratingClass(p.rating)}">${formatRating(p.rating)}</span>` : ''}`;
  const subs = (side, name) => {
    const s = data[side];
    if (!s?.subs?.length) return '';
    return `<div class="fp-card fp-subs">
      <div class="fp-label">Remplaçants ${escapeHtml(displayTeamName(name))}</div>
      <ul>${s.subs.map(p => `<li class="is-link"${playerLinkAttrs(p)}><span class="fp-sub-num">${p.number ?? '–'}</span><span class="fp-sub-name">${escapeHtml(p.name)}</span>${subStats(p)}</li>`).join('')}</ul>
    </div>`;
  };
  const legend = [
    hasGoals ? `<span>${BALL_SVG}But</span>` : '',
    hasOwnGoals ? `<span>${OWN_BALL_SVG}Contre son camp</span>` : '',
    hasAssists ? `<span>${BOOT_SVG}Passe déc.</span>` : '',
    data.mvp ? `<span>${STAR_SVG}${data.phase === 'live' ? 'Meilleur joueur' : 'Homme du match'}</span>` : '',
  ].join('');
  return `
    <div class="fp-summary">${badge}<span>${data.status === 'confirmed' ? '' : 'Officielles ~1 h avant'}</span></div>
    ${data.mvp ? mvpCardHtml(data.mvp, m, data.phase) : ''}
    ${legend ? `<div class="fp-legend">${legend}</div>` : ''}
    <div class="fp-pitch" role="img" aria-label="Compositions des deux équipes">
      <span class="fp-pitch-tag is-top">${escapeHtml(displayTeamName(m.away_team_name))}${data.away?.formation ? ` · ${escapeHtml(data.away.formation)}` : ''}</span>
      ${half('away', 'is-away')}
      <div class="fp-midline" aria-hidden="true"></div>
      ${half('home', 'is-home')}
      <span class="fp-pitch-tag is-bottom">${escapeHtml(displayTeamName(m.home_team_name))}${data.home?.formation ? ` · ${escapeHtml(data.home.formation)}` : ''}</span>
    </div>
    <div class="fp-grid-2">${subs('home', m.home_team_name)}${subs('away', m.away_team_name)}</div>`;
}

function statsTabHtml(data, m) {
  if (!data?.available) return emptyHtml('Statistiques pas encore disponibles.');
  const scorer = list => list.map(s => `${escapeHtml(s.name)}${s.own ? ' (csc)' : ''}${s.goals > 1 ? ` ×${s.goals}` : ''}`).join(', ');
  const hasScorers = data.scorers?.home?.length || data.scorers?.away?.length;
  const rows = data.rows.map((r) => {
    const max = Math.max(r.home, r.away) || 1;
    const fmt = v => `${numberFr(v)}${r.unit}`;
    const lead = r.home === r.away ? 'none' : (r.home > r.away ? 'home' : 'away');
    return `<div class="fp-stat">
      <div class="fp-stat-head">
        <span class="fp-stat-val${lead === 'home' ? ' is-lead' : ''}">${fmt(r.home)}</span>
        <span class="fp-stat-label">${escapeHtml(r.label)}</span>
        <span class="fp-stat-val${lead === 'away' ? ' is-lead' : ''}">${fmt(r.away)}</span>
      </div>
      <div class="fp-stat-bars" aria-hidden="true">
        <span class="fp-bar is-home"><span class="${lead === 'home' ? 'is-lead' : ''}" style="width:${Math.round(r.home / max * 100)}%"></span></span>
        <span class="fp-bar"><span class="${lead === 'away' ? 'is-lead' : ''}" style="width:${Math.round(r.away / max * 100)}%"></span></span>
      </div>
    </div>`;
  }).join('');
  const top = (data.top ?? []).map((t, i) => {
    const side = t.side === 'home' ? m.home_team_name : t.side === 'away' ? m.away_team_name : '';
    const bits = [
      t.goals ? `${t.goals} but${t.goals > 1 ? 's' : ''}` : null,
      t.assists ? `${t.assists} passe${t.assists > 1 ? 's' : ''} déc.` : null,
      t.saves ? `${t.saves} arrêt${t.saves > 1 ? 's' : ''}` : null,
    ].filter(Boolean).join(', ');
    return `<div class="fp-row">
      <span class="fp-rating${i === 0 ? ' is-best' : ''}">${numberFr(Number(t.rating).toFixed(1))}</span>
      <div class="fp-row-main">
        <div class="fp-row-title">${escapeHtml(t.name)}</div>
        <div class="fp-row-sub">${escapeHtml(displayTeamName(side))}${bits ? ` · ${bits}` : ''}</div>
      </div>
    </div>`;
  }).join('');
  return `
    ${hasScorers ? `<div class="fp-card fp-scorers">
      <div>${scorer(data.scorers.home) || '—'}</div>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7l4 3-1.5 5h-5L8 10z"/></svg>
      <div>${scorer(data.scorers.away) || '—'}</div>
    </div>` : ''}
    <section class="fp-card fp-stats">
      <div class="fp-label fp-center">Statistiques du match</div>
      ${rows}
    </section>
    ${top ? `<section class="fp-section">${sectionLabel('Meilleures notes')}<div class="fp-card fp-list">${top}</div></section>` : ''}`;
}

function formChipsFromStanding(row) {
  if (!row?.form?.length) return '';
  return row.form.map(f => resultChip(f.result)).join('');
}

function h2hTabHtml(data, m, homeRow, awayRow) {
  const h = data?.h2h;
  const home = displayTeamName(m.home_team_name);
  const away = displayTeamName(m.away_team_name);
  const blocks = [];

  if (h && h.total) {
    const total = Math.max(1, h.homeWins + h.draws + h.awayWins);
    blocks.push(`<section class="fp-card fp-h2h">
      <div class="fp-label">${h.total} confrontation${h.total > 1 ? 's' : ''}</div>
      <div class="fp-h2h-nums">
        <div><span class="fp-big">${h.homeWins}</span><span class="fp-row-sub">Victoires ${escapeHtml(home)}</span></div>
        <div><span class="fp-big">${h.draws}</span><span class="fp-row-sub">Nuls</span></div>
        <div><span class="fp-big">${h.awayWins}</span><span class="fp-row-sub">Victoires ${escapeHtml(away)}</span></div>
      </div>
      <div class="fp-h2h-bar" aria-hidden="true">
        <span class="is-home" style="flex:${h.homeWins / total}"></span>
        <span class="is-draw" style="flex:${h.draws / total}"></span>
        <span class="is-away" style="flex:${h.awayWins / total}"></span>
      </div>
      <div class="fp-h2h-foot">
        ${h.avgGoals != null ? `<span>${numberFr(Number(h.avgGoals).toFixed(1))} buts par match</span>` : '<span></span>'}
        <span>${escapeHtml(home)} ${h.homeGoals} · ${escapeHtml(away)} ${h.awayGoals}</span>
      </div>
    </section>`);
    if (h.recent?.length) {
      blocks.push(`<section class="fp-section">${sectionLabel('Dernières rencontres')}<div class="fp-card fp-list">${h.recent.map((r) => {
        const hw = r.home.score > r.away.score;
        const aw = r.away.score > r.home.score;
        return `<div class="fp-meeting">
          <span class="fp-row-sub">${monthYear(r.date)}</span>
          <span class="fp-meeting-team${hw ? ' is-win' : ''}">${escapeHtml(displayTeamName(r.home.name))}</span>
          <span class="fp-score fp-score-box">${r.home.score ?? '–'}–${r.away.score ?? '–'}</span>
          <span class="fp-meeting-team is-right${aw ? ' is-win' : ''}">${escapeHtml(displayTeamName(r.away.name))}</span>
        </div>`;
      }).join('')}</div></section>`);
    }
  } else {
    blocks.push(emptyHtml('Première confrontation récente entre ces deux équipes.'));
  }

  const homeForm = formChipsFromStanding(homeRow);
  const awayForm = formChipsFromStanding(awayRow);
  if (homeForm || awayForm) {
    blocks.push(`<section class="fp-card fp-form">
      <div class="fp-label">Forme · 5 derniers matchs</div>
      <div class="fp-form-row"><span>${escapeHtml(home)}</span><span class="fp-chips">${homeForm || '—'}</span></div>
      <div class="fp-form-row"><span>${escapeHtml(away)}</span><span class="fp-chips">${awayForm || '—'}</span></div>
    </section>`);
  }

  const c = data?.coaches;
  if (c?.home || c?.away) {
    const coach = (x, right) => x ? `<div${right ? ' class="is-right"' : ''}>
        <div class="fp-big-sm">${escapeHtml(x.formation ?? '—')}</div>
        <div class="fp-row-sub">${escapeHtml(x.name ?? '')}${x.style ? ` · ${escapeHtml(x.style)}` : ''}</div>
      </div>` : '<div></div>';
    blocks.push(`<section class="fp-card fp-coaches">
      <div class="fp-label">Duel des entraîneurs</div>
      <div class="fp-grid-2 fp-grid-flat">${coach(c.home, false)}${coach(c.away, true)}</div>
    </section>`);
  }

  const absents = [
    ...(data?.absents?.home ?? []).map(a => ({ ...a, team: home })),
    ...(data?.absents?.away ?? []).map(a => ({ ...a, team: away })),
  ];
  blocks.push(`<section class="fp-card fp-absents">
    <div class="fp-label">Absents</div>
    ${absents.length ? absents.map(a => `<div class="fp-absent">
      <span><strong>${escapeHtml(a.name)}</strong> <span class="fp-row-sub">· ${escapeHtml(a.team)}</span></span>
      <span class="fp-absent-why">${escapeHtml(a.reason)}${a.returnDate ? ` · ${formatReturn(a.returnDate)}` : ''}</span>
    </div>`).join('') : '<div class="fp-row-sub">Aucun absent signalé.</div>'}
  </section>`);

  return blocks.join('');
}

function bindMatchBody(body) {
  body.querySelectorAll('[data-fp-predict]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.fpPredict);
      closeFootballPages();
      hooks.onPredict?.(id);
    });
  });
}
