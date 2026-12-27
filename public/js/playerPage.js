/**
 * Contenu de la « Fiche joueur » (maquette v2.0) : stats et saison en cours,
 * derniers matchs, carrière et transferts. Navigation gérée par footballPages.js.
 */
import { escapeHtml, displayTeamName, leagueDotHtml, parseKickoffDate, playerPhotoImg, teamCrest } from './api.js';
import { countryNameFr } from './countries.js';
import { radarHtml, bindRadarAxes } from './playerRadar.js';
import { shelfHtml, bindShelf, honoursHtml } from './playerHonours.js';

const POSITIONS = { G: 'Gardien', D: 'Défenseur', M: 'Milieu', F: 'Attaquant' };
const AVAILABILITY = { injured: 'Blessé', suspended: 'Suspendu', doubtful: 'Incertain', unavailable: 'Absent' };
const INJURIES = {
  'Muscle Injury': 'Blessure musculaire', 'Knee Injury': 'Blessure au genou', 'Ankle Injury': 'Blessure à la cheville',
  'Hamstring Injury': 'Blessure aux ischio-jambiers', 'Thigh Injury': 'Blessure à la cuisse', 'Calf Injury': 'Blessure au mollet',
  'Groin Injury': 'Blessure à l’aine', 'Back Injury': 'Blessure au dos', 'Foot Injury': 'Blessure au pied',
  'Shoulder Injury': 'Blessure à l’épaule', Illness: 'Maladie',
};
const RESULT = { V: ['is-win', 'Victoire'], N: ['is-draw', 'Nul'], D: ['is-loss', 'Défaite'] };

const fmtDate = (iso, opts) => {
  const d = parseKickoffDate(iso);
  return d ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...opts }).format(d).replace(/\.$/, '') : '';
};

const decimal = (n, digits = 1) => Number(n).toFixed(digits).replace('.', ',');
const rating = (n) => (n == null ? '–' : decimal(n));

function money(eur) {
  if (eur >= 1e6) return `${String(Math.round(eur / 1e5) / 10).replace('.', ',')} M€`;
  return `${Math.round(eur / 1e3)} k€`;
}

/** Marqueur de ligue ; gris pour les compétitions que l'app ne suit pas. */
const dot = code => (code ? leagueDotHtml(code) : '<span class="league-dot fpl-other"></span>');

/* ---------- En-tête ---------- */

function heroHtml(page, backBar) {
  const { data } = page;
  const p = data.player;
  const since = data.transfers?.find(t => t.toId === p.club?.id);
  const facts = [
    countryNameFr(p.nationality),
    p.age != null ? `${p.age} ans` : null,
    p.heightCm ? `${decimal(p.heightCm / 100, 2)} m` : null,
    p.foot ? (p.foot === 'deux pieds' ? p.foot : `pied ${p.foot}`) : null,
  ].filter(Boolean).map(escapeHtml).join(' · ');
  const extra = [
    p.marketValue ? ['Valeur marchande', money(p.marketValue)] : null,
    since ? ['Au club depuis', fmtDate(since.date, { month: 'long', year: 'numeric' })] : null,
  ].filter(Boolean);

  const photo = playerPhotoImg(p.id, { lazy: false });
  const kicker = `<div class="fpl-kicker"><span class="league-dot fpl-mark"></span>${[POSITIONS[p.position], p.number != null ? `n° ${p.number}` : null, photo ? null : p.club?.name].filter(Boolean).map(escapeHtml).join(' · ')}</div>`;
  // Un mot de plus de 11 lettres (« Kvaratskhelia ») ne tient pas à 46 px.
  const longName = String(p.name).split(/\s+/).some(w => w.length > 11);

  return `<header class="fp-hero fpl-hero"${photo ? ' data-photo' : ''}>
    ${p.number != null ? `<span class="fpl-shirt" aria-hidden="true">${Number(p.number)}</span>` : ''}
    ${backBar}
    <div class="fpl-id">
      ${photo ? `<div class="fpl-top">
        <div class="fpl-portrait">${photo}</div>
        <div class="fpl-top-text">
          ${kicker}
          ${p.club ? `<div class="fpl-club">${teamCrest(p.club.name, null, p.club.id)}<span>${escapeHtml(p.club.name)}</span></div>` : ''}
        </div>
      </div>` : kicker}
      <h2 class="fpl-name${longName ? ' is-long' : ''}" id="fp-title">${escapeHtml(p.name)}</h2>
      ${facts ? `<div class="fpl-facts">${facts}</div>` : ''}
      ${extra.length ? `<div class="fpl-extra">${extra.map(([label, value]) => `<div><span class="fpl-cap">${label}</span><span class="fpl-num">${escapeHtml(value)}</span></div>`).join('')}</div>` : ''}
      <div id="fpl-shelf">${shelfHtml(data.honours, page.cup)}</div>
    </div>
  </header>`;
}

function availabilityHtml(p) {
  if (!p.availability || p.availability === 'available') return '';
  const detail = [
    p.injury ? (INJURIES[p.injury] ?? p.injury) : null,
    p.returnDate ? `retour prévu le ${fmtDate(p.returnDate, { day: 'numeric', month: 'long' })}` : null,
  ].filter(Boolean).join(' · ');
  return `<div class="fpl-status">
    <span class="fpl-status-bar" aria-hidden="true"></span>
    <div><strong>${AVAILABILITY[p.availability] ?? 'Absent'}</strong>${detail ? `<span>${escapeHtml(detail)}</span>` : ''}</div>
  </div>`;
}

/* ---------- Saison en cours ---------- */

function seasonHtml(season) {
  if (!season) return '';
  const tiles = [
    [season.matches, 'matchs'],
    [season.goals, 'buts'],
    [season.assists, 'passes déc.'],
    [season.matches ? decimal(season.goals / season.matches, 2) : '–', 'but / match'],
  ];
  const max = Math.max(1, ...season.rows.map(r => r.goals));
  return `<section class="fp-section">
    <div class="fp-label-row"><span class="fp-label">Saison ${escapeHtml(season.label)}</span><span class="fp-label-aside">en club, toutes compétitions</span></div>
    <div class="fp-card fpl-tiles">${tiles.map(([value, label]) => `<div><span class="fpl-num">${value}</span><span>${label}</span></div>`).join('')}</div>
    <div class="fp-card fp-list fpl-comps">${season.rows.map(r => `<div class="fpl-comp">
      ${dot(r.compCode)}
      <div class="fp-row-main">
        <div class="fpl-comp-name">${escapeHtml(r.name)} <span>· ${r.matches} m · note ${rating(r.rating)}</span></div>
        <div class="fpl-track" aria-hidden="true"><span style="width:${Math.round(r.goals / max * 100)}%"></span></div>
      </div>
      <span class="fpl-comp-tot"><strong>${r.goals}</strong> b · ${r.assists} pd</span>
    </div>`).join('')}</div>
  </section>`;
}

/* ---------- Onglets ---------- */

function emptyBox(text) {
  return `<div class="fp-state">${text}</div>`;
}

function recentHtml(matches) {
  if (matches === undefined) return emptyBox('Chargement…');
  if (!matches) return emptyBox('Derniers matchs indisponibles pour le moment.');
  if (!matches.length) return emptyBox('Aucun match suivi pour ce joueur.');
  const rated = matches.filter(m => m.rating != null);
  const average = rated.length ? rated.reduce((sum, m) => sum + m.rating, 0) / rated.length : null;
  const chart = rated.length > 1 ? `<div class="fp-card fpl-chart">
    <div class="fpl-chart-head"><span class="fp-label">Forme · notes</span><span><strong class="fpl-num">${decimal(average)}</strong> de moyenne</span></div>
    <div class="fpl-bars">${[...rated].reverse().map((m) => {
      const tone = m.rating >= 8 ? 'is-high' : m.rating >= 7 ? 'is-mid' : 'is-low';
      const height = Math.round(Math.max(0, Math.min(1, (m.rating - 5) / 5)) * 56 + 6);
      return `<div><span class="fpl-num">${rating(m.rating)}</span><span class="fpl-col ${tone}" style="height:${height}px"></span><small>${fmtDate(m.date, { day: '2-digit', month: '2-digit' })}</small></div>`;
    }).join('')}</div>
  </div>` : '';

  return `${chart}<div class="fp-card fp-list">${matches.map((m) => {
    const contrib = [
      m.goals ? `${m.goals} but${m.goals > 1 ? 's' : ''}` : null,
      m.assists ? `${m.assists} passe${m.assists > 1 ? 's' : ''} déc.` : null,
    ].filter(Boolean).join(', ');
    const [cls, label] = RESULT[m.result] ?? ['', ''];
    return `<div class="fp-row">
      <div class="fp-date">
        <span class="fp-date-wd">${fmtDate(m.date, { weekday: 'short' })}</span>
        <span class="fp-date-day">${fmtDate(m.date, { day: '2-digit' })}</span>
        <span class="fp-date-time">${fmtDate(m.date, { month: 'short' })}</span>
      </div>
      <div class="fp-row-main">
        <div class="fp-row-title">${escapeHtml(displayTeamName(m.opponent))}</div>
        <div class="fp-row-sub">${m.compCode ? leagueDotHtml(m.compCode) : ''}${m.isHome ? 'Domicile' : 'Extérieur'} · ${m.minutes} min</div>
        ${contrib ? `<div class="fpl-contrib">${contrib}</div>` : ''}
      </div>
      <div class="fpl-result">
        <span class="fp-score">${m.homeScore ?? '–'}-${m.awayScore ?? '–'}</span>
        ${m.result ? `<span class="fp-chip ${cls}" aria-label="${label}">${m.result}</span>` : ''}
      </div>
      <span class="fpl-rating${m.rating >= 8 ? ' is-high' : ''}" aria-label="Note ${rating(m.rating)}">${rating(m.rating)}</span>
    </div>`;
  }).join('')}</div>`;
}

function careerHtml(page) {
  const { career, player } = page.data;
  if (career === undefined) return emptyBox('Chargement…');
  if (!career) return emptyBox('Carrière indisponible pour le moment.');
  if (!career.seasons.length) return emptyBox('Pas encore de saison en club suivie pour ce joueur.');
  const seasons = career.seasons;
  const sel = seasons.find(s => s.label === page.season) ?? seasons[seasons.length - 1];
  // Les buts d'un gardien ne racontent rien : on trace ses matchs joués.
  const [key, title] = player.position === 'G' ? ['matches', 'Matchs par saison'] : ['goals', 'Buts par saison'];
  const max = Math.max(1, ...seasons.map(s => s[key]));
  const short = label => (label.includes('/') ? label.slice(2) : label);

  return `<div class="fp-card fpl-chart">
      <div class="fpl-chart-head"><span class="fp-label">${title}</span><span>touchez une saison</span></div>
      <div class="fpl-bars fpl-seasons">${seasons.map(s => `<button type="button" data-fpl-season="${s.label}" aria-pressed="${s === sel}" aria-label="Saison ${s.label}">
        <span class="fpl-num">${s[key]}</span>
        <span class="fpl-col" style="height:${Math.round(s[key] / max * 78)}px"></span>
        <small>${short(s.label)}</small>
      </button>`).join('')}</div>
    </div>
    <div class="fp-card">
      <div class="fpl-sel-head">
        <div class="fp-row-main"><span class="fpl-num">${escapeHtml(sel.label)}</span><div class="fp-row-sub">${escapeHtml(sel.club)}</div></div>
      </div>
      <table class="fpl-table">
        <thead><tr><th scope="col">Compétition</th><th scope="col">M</th><th scope="col">B</th><th scope="col">PD</th><th scope="col">Note</th></tr></thead>
        <tbody>${sel.rows.map(r => `<tr><th scope="row">${dot(r.compCode)}${escapeHtml(r.name)}</th><td>${r.matches}</td><td><strong>${r.goals}</strong></td><td>${r.assists}</td><td>${rating(r.rating)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>${sel.matches}</td><td>${sel.goals}</td><td>${sel.assists}</td><td></td></tr></tfoot>
      </table>
    </div>
    <p class="fpl-note">${career.totalMatches} matchs suivis, sélection comprise · les totaux par saison ne comptent que le club · données BSD</p>`;
}

function transfersHtml(moves) {
  if (!moves) return emptyBox('Transferts indisponibles pour le moment.');
  if (!moves.length) return emptyBox('Aucun transfert connu pour ce joueur.');
  const LABELS = { loan: 'Prêt', youth: 'Formé au club', free: 'Libre', unknown: 'Montant inconnu' };
  return `<div class="fpl-timeline">${moves.map(t => `<div class="fpl-move">
    <div class="fpl-move-date"><span class="fpl-num">${fmtDate(t.date, { year: 'numeric' })}</span><span>${fmtDate(t.date, { month: 'short' })}</span></div>
    <div class="fpl-move-rail" aria-hidden="true"><span></span></div>
    <div class="fp-card fpl-move-card">
      <div class="fp-row-main"><span>${escapeHtml(t.from)}</span><strong>→ ${escapeHtml(t.to)}</strong></div>
      <span class="fpl-tag${t.kind === 'fee' ? ' is-fee' : ''}">${t.kind === 'fee' ? money(t.fee) : LABELS[t.kind]}</span>
    </div>
  </div>`).join('')}</div>`;
}

function statsHtml(page) {
  const { radar, career } = page.data;
  return radarHtml(radar, page.playerId, page.axis) + seasonHtml(career?.seasons.at(-1));
}

function bodyHtml(page) {
  if (page.tab === 'career') return `${honoursHtml(page.data.honours)}<div class="fpl-career" id="fpl-career">${careerHtml(page)}</div>`;
  if (page.tab === 'transfers') return transfersHtml(page.data.transfers);
  if (page.tab === 'recent') return recentHtml(page.data.recent);
  return statsHtml(page);
}

/** Vitrine des trophées, redessinée seule quand elle arrive ou qu'on touche un trophée. */
function drawShelf(root, page) {
  const shelf = root.querySelector('#fpl-shelf');
  if (!shelf) return;
  shelf.innerHTML = shelfHtml(page.data.honours, page.cup);
  bindPlayerShelf(root, page);
}

export function bindPlayerShelf(root, page) {
  const shelf = root.querySelector('#fpl-shelf');
  if (!shelf) return;
  bindShelf(shelf, {
    onSelect: (key) => {
      page.cup = key;
      drawShelf(root, page);
      shelf.querySelector(`[data-tr-cup="${key}"]`)?.focus({ preventScroll: true });
    },
    onAll: () => {
      root.querySelector('[data-fp-tab="career"]')?.click();
      document.querySelector('#fp-page .fpl-tabs')?.scrollIntoView({ block: 'start' });
    },
  });
}

/**
 * Affiche une section arrivée après l'en-tête, sans redessiner le reste de la page.
 * `career`, `recent` et `radar` valent `undefined` pendant le chargement, `null` en cas d'échec.
 */
export function updatePlayerSection(root, page, part) {
  const body = root.querySelector('#fp-body');
  if (part === 'honours') drawShelf(root, page);
  // L'onglet Stats réunit le radar et la saison en cours.
  const shown = { stats: ['radar', 'career'], career: ['career', 'honours'] }[page.tab] ?? [page.tab];
  if (!body || !shown.includes(part)) return;
  body.innerHTML = bodyHtml(page);
  bindPlayerPage(root, page);
}

export function playerPageHtml(page, backBar) {
  const { data } = page;
  const tabs = [['stats', 'Stats'], ['recent', 'Matchs'], ['career', 'Carrière'], ['transfers', 'Transferts']];

  return `${heroHtml(page, backBar)}
    ${availabilityHtml(data.player)}
    <div class="fp-tabs fpl-tabs" role="tablist" aria-label="Sections du joueur">${tabs.map(([id, text]) =>
      `<button type="button" role="tab" class="fp-tab${id === page.tab ? ' is-active' : ''}" data-fp-tab="${id}" aria-selected="${id === page.tab}">${text}</button>`).join('')}</div>
    <div class="fp-body" id="fp-body">${bodyHtml(page)}</div>`;
}

/** Choix d'une stat ou d'une saison : redessine l'onglet sur place, sans remonter en haut de page. */
export function bindPlayerPage(root, page) {
  const body = root.querySelector('#fp-body');
  if (!body) return;
  if (page.tab === 'stats') {
    bindRadarAxes(body, (axis) => {
      page.axis = axis;
      body.innerHTML = bodyHtml(page);
      bindPlayerPage(root, page);
    });
    body.querySelector('[data-rd-compare]')?.addEventListener('click', () => page.onCompare());
  }
  if (page.tab !== 'career') return;
  const career = body.querySelector('#fpl-career');
  const bind = () => {
    const bars = body.querySelector('.fpl-seasons');
    if (bars) bars.scrollLeft = page.barsScroll ?? bars.scrollWidth;
    body.querySelectorAll('[data-fpl-season]').forEach((btn) => {
      btn.addEventListener('click', () => {
        page.season = btn.dataset.fplSeason;
        page.barsScroll = bars.scrollLeft;
        career.innerHTML = careerHtml(page);
        bind();
        body.querySelector(`[data-fpl-season="${page.season}"]`)?.focus({ preventScroll: true });
      });
    });
  };
  bind();
}
