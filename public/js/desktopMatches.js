/**
 * Écran Matchs sur grand écran : un match à l'affiche, la frise des coups d'envoi dessous,
 * puis la course du groupe. « Tous les matchs » ouvre la frise pour saisir à la chaîne.
 * L'onglet Direct reprend la même mise en page, avec les pronos du groupe sous l'affiche.
 *
 * La carte centrale et celles de la frise ouverte sont des `.match-card` : enregistrement,
 * verrouillage et direct passent par le code commun de matchesUi.js.
 */
import {
  escapeHtml, displayTeamName, teamCrest, parseKickoffDate, kickoffClockParts, formatCountdown,
  leagueDotHtml, standings, matches as matchesApi,
} from './api.js';
import { clubColor, hasWhiteCrest, inkOn } from './clubColors.js';
import { renderChatScreen } from './chatUi.js';
import { isUltrawide } from './layout.js';

const PARIS_TZ = 'Europe/Paris';
export const COLON = '<span class="score-colon" aria-hidden="true">:</span>';
/** Un prono tout juste enregistré prime sur une liste demandée avant lui. */
const LOCAL_PREDICTION_MS = 60_000;
/** Matchs déjà joués de la journée en cours gardés dans la frise. */
const RECENT_MS = 4 * 24 * 3600_000;
/** L'ultrawide a la place pour les journées suivantes. */
export const WIDE_STRIP_SIZE = 20;

/** Tous championnats confondus, la frise avance par paquets de trois jours de match. */
const DAYS_STEP = 3;
/** Un match commencé avant minuit reste dans la frise jusqu'à sa fin. */
const MATCH_MS = 4 * 3600_000;

/** Match affiché, vue ouverte et jours dépliés, conservés d'un rendu à l'autre. */
const pronosMemory = { groupId: null, selectedId: null, open: false, days: DAYS_STEP };
const directMemory = { ...pronosMemory };
const soloMemory = { ...pronosMemory };
let raceCache = { groupId: null, rows: null };

/** En quittant l'écran : au retour, l'affiche repart du prochain match à pronostiquer. */
export function resetDesk() {
  for (const m of [pronosMemory, directMemory, soloMemory]) Object.assign(m, { selectedId: null, open: false, days: DAYS_STEP });
}

const DAY_MS = 24 * 60 * 60_000;
const kickoffMs = m => parseKickoffDate(m.kickoff_at)?.getTime() ?? Infinity;
const byKickoff = (a, b) => kickoffMs(a) - kickoffMs(b) || a.id - b.id;

export function isFilled(m) {
  return m.prediction?.home_score != null && m.prediction?.away_score != null;
}

/**
 * Matchs de la frise : ceux à pronostiquer, les matchs récents de la même journée et, si
 * `minSize` le demande, les prochains matchs ouverts.
 */
export function pickStrip(list, relevantIds, { now = Date.now(), minSize = 0, keepId = null } = {}) {
  const roundOf = m => `${m.competition_id}|${m.season ?? ''}|${m.matchday ?? '?'}`;
  const rounds = new Set(list.filter(m => relevantIds.has(m.id)).map(roundOf));
  const strip = list.filter(m => relevantIds.has(m.id) || m.id === keepId
    || (m.isLocked && rounds.has(roundOf(m)) && kickoffMs(m) > now - RECENT_MS));
  if (strip.length < minSize) {
    const taken = new Set(strip.map(m => m.id));
    const later = list
      .filter(m => !m.isLocked && !taken.has(m.id) && kickoffMs(m) > now && kickoffMs(m) !== Infinity)
      .sort(byKickoff);
    strip.push(...later.slice(0, minSize - strip.length));
  }
  return strip.sort(byKickoff);
}

/**
 * Garde les `days` prochains jours de match à partir d'aujourd'hui (heure de Paris), davantage si
 * `minSize` n'est pas atteint. Le match `keepId` reste toujours visible.
 */
export function limitDays(strip, { days, now = Date.now(), minSize = 0, keepId = null }) {
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: PARIS_TZ });
  const today = dayKey.format(now);
  const seen = new Set();
  let kept = 0;
  return strip.filter((m) => {
    const at = kickoffMs(m);
    if (m.id === keepId) { kept += 1; return true; }
    if (at === Infinity) return false;
    const key = dayKey.format(at);
    if (key < today) return at > now - MATCH_MS;
    if (!seen.has(key) && seen.size >= days && kept >= minSize) return false;
    seen.add(key);
    kept += 1;
    return true;
  });
}

/** Frise découpée en jours, puis en heures de coup d'envoi (heure de Paris). */
export function groupByKickoff(strip) {
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: PARIS_TZ });
  const days = [];
  for (const m of strip) {
    const date = parseKickoffDate(m.kickoff_at);
    const key = date ? dayKey.format(date) : '?';
    const clock = kickoffClockParts(m.kickoff_at);
    const time = clock ? `${clock.hour}:${clock.minute}` : '–';
    let day = days.at(-1);
    if (day?.key !== key) days.push(day = { key, date, count: 0, slots: [] });
    let slot = day.slots.at(-1);
    if (slot?.time !== time) day.slots.push(slot = { time, matches: [] });
    slot.matches.push(m);
    day.count += 1;
  }
  return days;
}

/** Points d'un prono si le match s'arrêtait sur ce score : même règle que server/lib/scoring.js. */
export function provisionalPoints(pred, home, away, scoring) {
  const [h, a] = [Number(pred.home_score), Number(pred.away_score)];
  if (h === home && a === away) return scoring.exact ?? 3;
  if (Math.sign(h - a) !== Math.sign(home - away)) return 0;
  return h - a === home - away ? scoring.diff ?? 2 : scoring.winner ?? 1;
}

/** Affiches visibles d'un coup en ultrawide : la choisie remplace la dernière si elle n'y est pas. */
export function pickWall(liveMatches, selected, size = 4) {
  const wall = liveMatches.slice(0, size);
  if (selected && !wall.includes(selected)) wall.splice(wall.length < size ? wall.length : size - 1, 1, selected);
  return wall;
}

/** Prochain match ouvert sans prono après `currentId`, en repartant du début si besoin. */
export function nextToPredict(strip, currentId) {
  const i = strip.findIndex(m => m.id === currentId);
  return [...strip.slice(i + 1), ...strip.slice(0, Math.max(i, 0))]
    .find(m => !m.isLocked && !m.calendarClosed && !isFilled(m)) ?? null;
}

/** Joueurs à égalité regroupés, du premier au dernier : une marque par total de points. */
export function raceGroups(rows, userId) {
  const byPoints = new Map();
  for (const r of [...rows].sort((a, b) => b.totalPoints - a.totalPoints)) {
    if (!byPoints.has(r.totalPoints)) byPoints.set(r.totalPoints, []);
    byPoints.get(r.totalPoints).push(r);
  }
  const max = Math.max(1, ...byPoints.keys());
  return [...byPoints].map(([points, members]) => {
    const mine = members.find(r => Number(r.userId) === Number(userId));
    const lead = mine ?? members[0];
    const names = [lead, ...members.filter(r => r !== lead)].map(r => String(r.displayName).trim().split(/\s+/)[0]);
    const label = names.length > 2 ? `${names[0]} et ${names.length - 1} autres` : names.join(', ');
    return { points, lead, label, mine: Boolean(mine), x: Math.max(0, points) / max, all: members.map(r => r.displayName) };
  });
}

/** Range les étiquettes au-dessus ou en dessous de la ligne sans qu'elles se touchent. */
export function raceLanes(groups, trackWidth) {
  const ends = { up: Infinity, down: Infinity };
  // Son propre nom d'abord : c'est le seul qui ne doit jamais manquer.
  const placed = groups.map(g => {
    const half = (g.label.length * 8 + String(g.points).length * 11 + 14) / 2;
    return { ...g, left: g.x * trackWidth - half, right: g.x * trackWidth + half, lane: null };
  });
  const me = placed.find(g => g.mine);
  if (me) me.lane = 'up';
  for (const g of placed) {
    if (g === me) { ends.up = Math.min(ends.up, g.left); continue; }
    const hitsMe = me && g.left < me.right && g.right > me.left;
    if (g.right < ends.up && !hitsMe) { g.lane = 'up'; ends.up = g.left; } else if (g.right < ends.down) { g.lane = 'down'; ends.down = g.left; }
  }
  return placed;
}

/** Couleur de profil d'un joueur, ou le violet par défaut de l'app. */
export function memberColor(r) {
  return /^#[0-9a-f]{6}$/i.test(r.profileColor ?? '') ? r.profileColor : '#6B3FD6';
}

export function groupRaceHtml(rows, userId, width) {
  return raceLanes(raceGroups(rows, userId), width).map((g) => {
    const color = memberColor(g.lead);
    const initial = String(g.lead.displayName ?? '?').trim().charAt(0).toUpperCase();
    return `<div class="desk-runner${g.mine ? ' is-me' : ''}" style="left:${g.x * 100}%" title="${escapeHtml(`${g.all.join(', ')} : ${g.points} pts`)}">
      <i style="background:${color};color:${inkOn(color)}">${escapeHtml(initial)}</i>
      ${g.lane ? `<span class="is-${g.lane}">${escapeHtml(g.label)} <b>${g.points}</b></span>` : ''}
    </div>`;
  }).join('');
}

export function deskCrestHtml(name, compCode, teamId, isWhite) {
  return `<span class="desk-crest${isWhite ? ' is-white' : ''}">${teamCrest(name, compCode, teamId)}</span>`;
}

/** Réduit le nom d'un club jusqu'à ce qu'aucun mot ne déborde, sur deux lignes au plus. */
export function fitDeskNames(root) {
  root.querySelectorAll('.desk-name').forEach((node) => {
    node.style.fontSize = '';
    let size = parseFloat(getComputedStyle(node).fontSize);
    while (size > 26 && (node.scrollWidth > node.clientWidth + 1 || node.offsetHeight > size * 2.2)) {
      size -= 2;
      node.style.fontSize = `${size}px`;
    }
  });
}

function dayLabel(date, short) {
  if (!date) return 'Date à venir';
  const s = new Intl.DateTimeFormat('fr-FR', {
    timeZone: PARIS_TZ, weekday: short ? 'short' : 'long', day: 'numeric', month: short ? 'short' : 'long',
  }).format(date);
  return s[0].toUpperCase() + s.slice(1);
}

function clockHtml(time) {
  return escapeHtml(time).replace(':', COLON);
}

function progress(ms) {
  return Math.round(ms.filter(m => m.isLocked || isFilled(m)).length / ms.length * 100);
}

/**
 * @param ctx.el       conteneur de l'écran
 * @param ctx.list     matchs de l'écran (voir pickStrip)
 * @param ctx.limited  frise limitée aux prochains jours, à déplier par paquets
 * @param ctx.direct   onglet Direct : matchs en cours ou tout juste finis, rien à saisir
 * @param ctx.solo     l'affiche seule, sans frise ni course (écran Chat)
 * @param ctx.emptyHtml  message de l'onglet Direct quand rien ne se joue
 * @param ctx.relevantIds  matchs comptés dans « pronos à poser »
 * @param ctx.tools    aides de matchesUi.js (état d'un match, boutons, branchements)
 */
export function createDesk({ el, state, list, limited = false, direct = false, solo = false, emptyHtml = '', relevantIds = new Set(), logoMap, tabsHtml, tools }) {
  const memory = solo ? soloMemory : direct ? directMemory : pronosMemory;
  const groupId = state.group.id;
  if (memory.groupId !== groupId) Object.assign(memory, { groupId, selectedId: null, open: false, days: DAYS_STEP });

  const find = id => list.find(m => m.id === Number(id)) ?? null;
  const teamId = (m, side) => tools.teamId(m, side, logoMap);
  const compName = (m) => {
    const c = state.competitions.find(x => Number(x.id) === Number(m.competition_id));
    return c?.nom ?? m.comp_nom ?? m.comp_code ?? '';
  };
  const severalComps = new Set(list.map(m => m.competition_id)).size > 1;
  const toPredict = m => relevantIds.has(m.id) && !m.isLocked && !isFilled(m);
  const pending = () => list.filter(toPredict).length;

  /** Matchs visibles dans la frise ; `list` garde tous les autres. */
  let strip = [];
  function refreshStrip() {
    strip = limited
      ? limitDays(list, { days: memory.days, minSize: isUltrawide() ? WIDE_STRIP_SIZE : 0, keepId: memory.selectedId })
      : list;
  }
  /** Déplie la frise jusqu'au match voulu. */
  function extendTo(m) {
    while (m && !strip.includes(m) && strip.length < list.length && memory.days < 400) {
      memory.days += DAYS_STEP;
      refreshStrip();
    }
  }
  /** Prochain match à pronostiquer : dans la frise d'abord, puis dans les jours suivants. */
  const nextMatch = currentId => nextToPredict(strip, currentId) ?? nextToPredict(list, currentId);
  refreshStrip();

  if (!find(memory.selectedId)) {
    const first = nextMatch(null) ?? (direct ? list.find(m => m.followed && tools.isLive(m)) : null)
      ?? list.find(tools.isLive) ?? list.find(m => !m.isLocked) ?? list.at(-1);
    extendTo(first);
    memory.selectedId = first?.id ?? null;
    refreshStrip();
  }
  const selected = () => find(memory.selectedId);

  function phase(m) {
    if (tools.isFinished(m)) return 'finished';
    if (tools.isLive(m)) return 'live';
    return m.isLocked || m.calendarClosed ? 'locked' : 'open';
  }

  function colorVars(m) {
    const home = clubColor(teamId(m, 'home'), 'home');
    const away = clubColor(teamId(m, 'away'), 'away');
    return `--home:${home};--home-ink:${inkOn(home)};--away:${away};--away-ink:${inkOn(away)}`;
  }

  function crest(m, side) {
    const id = teamId(m, side);
    const name = side === 'home' ? m.home_team_name : m.away_team_name;
    return deskCrestHtml(name, m.comp_code, id, hasWhiteCrest(id));
  }

  const pairLabel = m => `${displayTeamName(m.home_team_name)} – ${displayTeamName(m.away_team_name)}`;

  function cardAttrs(m) {
    return `data-match="${m.id}" data-kickoff="${escapeHtml(m.kickoff_at ?? '')}" data-status="${escapeHtml(m.status ?? '')}" data-locked="${phase(m) === 'open' ? '0' : '1'}"
      data-home-score="${m.prediction?.home_score ?? ''}" data-away-score="${m.prediction?.away_score ?? ''}"`;
  }

  function pill(m, side) {
    const value = m.prediction?.[`${side}_score`] ?? '';
    const team = side === 'home' ? m.home_team_name : m.away_team_name;
    return `<div class="score-pill${isFilled(m) ? ' filled' : ''}"><input type="number" inputmode="numeric" min="0" max="20"
      data-side="${side}" data-match="${m.id}" value="${value}" placeholder="–" aria-label="Buts ${escapeHtml(team)}"></div>`;
  }

  /* ---------- L'affiche ---------- */

  function halfHtml(m, side) {
    const name = side === 'home' ? m.home_team_name : m.away_team_name;
    const id = teamId(m, side);
    return `<button type="button" class="desk-half is-${side} team-clickable" data-team-id="${id ?? ''}" data-team-name="${escapeHtml(name)}"
      data-comp-code="${escapeHtml(m.comp_code ?? '')}" data-competition-id="${m.competition_id ?? ''}" aria-label="Fiche de ${escapeHtml(name)}">
      ${crest(m, side)}<span class="desk-name">${escapeHtml(displayTeamName(name))}</span><span class="desk-place" data-place="${side}"></span>
    </button>`;
  }

  function pronoLine(m) {
    return `<p class="desk-prono">${isFilled(m)
      ? `Ton prono <strong>${Number(m.prediction.home_score)}:${Number(m.prediction.away_score)}</strong>`
      : 'Pas de prono'}</p>`;
  }

  function centerHtml(m) {
    const p = phase(m);
    const clock = kickoffClockParts(m.kickoff_at);
    const time = clock ? clockHtml(`${clock.hour}:${clock.minute}`) : '';
    const head = `<div class="desk-head">
      ${m.calendarClosed || p === 'finished' ? '<span></span>' : tools.followButton(m)}
      ${p === 'live' ? tools.liveStatusHtml(m) : `<p class="desk-day">${direct ? 'Terminé' : dayLabel(parseKickoffDate(m.kickoff_at), false)}</p>`}
      ${tools.infoButton(m)}
    </div>`;
    // Direct : les pronos, le tien d'abord, sont juste dessous.
    if (direct) {
      const comp = `<p class="desk-day">${escapeHtml(compName(m))}</p>`;
      return p === 'live' ? head + tools.liveCenterHtml(m) + comp
        : `${head}<div class="desk-score" aria-label="Score final ${m.home_score} à ${m.away_score}">${Number(m.home_score)}${COLON}${Number(m.away_score)}</div>${comp}`;
    }
    if (p === 'live') return head + tools.liveCenterHtml(m) + pronoLine(m);
    if (p === 'finished') {
      return `${head}<div class="desk-score" aria-label="Score final ${m.home_score} à ${m.away_score}">${Number(m.home_score)}${COLON}${Number(m.away_score)}</div>
        ${pronoLine(m)}${m.prediction ? tools.resultChip(m.prediction) : ''}`;
    }
    if (p === 'locked') return `${head}<div class="desk-clock">${time}</div><p class="desk-close">Pronos fermés</p>${pronoLine(m)}`;
    // Le délai n'aide que le jour même : avant, la date suffit.
    const countdown = kickoffMs(m) - Date.now() < DAY_MS ? formatCountdown(m.kickoff_at) : '';
    return `${head}<div class="desk-clock">${time}</div>
      ${countdown ? `<p class="desk-close">Pronos fermés ${countdown}</p>` : ''}
      <div class="score-mid">${pill(m, 'home')}${COLON}${pill(m, 'away')}</div>
      <div class="match-bottom open" role="status">${isFilled(m) ? 'enregistré ✓' : ''}</div>`;
  }

  function posterHtml(m) {
    const p = phase(m);
    return `<section class="desk-poster" style="${colorVars(m)}" aria-label="${escapeHtml(pairLabel(m))}">
      ${halfHtml(m, 'home')}
      <div class="match-card desk-slab${p === 'live' ? ' match-card-live' : ''}${p === 'open' ? '' : ' match-card-locked'}" ${cardAttrs(m)}>
        ${centerHtml(m)}
        ${direct ? '' : `<div class="desk-actions">
          <p class="desk-left"${pending() ? ' hidden' : ''}>Tous les pronos sont posés</p>
          <button type="button" class="desk-next" data-desk-next${nextMatch(m.id) ? '' : ' hidden'}>Match suivant</button>
          <div class="desk-links">
            ${p === 'open' ? '' : '<button type="button" class="desk-link" data-desk-pronos>Pronos du groupe</button>'}
            ${solo ? '' : '<button type="button" class="desk-link" data-desk-open>Tous les matchs</button>'}
          </div>
        </div>`}
      </div>
      ${halfHtml(m, 'away')}
    </section>`;
  }

  /* ---------- Direct : pronos du groupe ---------- */

  /** Pronos par match ; ils ne changent plus après le coup d'envoi. */
  const groupPronos = new Map();

  /** Matchs à l'affiche : plusieurs à la fois en ultrawide quand ils se jouent en même temps. */
  function onStage() {
    const m = selected();
    if (!m) return [];
    if (!direct || !isUltrawide()) return [m];
    const live = list.filter(tools.isLive);
    return live.length > 1 ? pickWall(live, m) : [m];
  }

  function directHtml() {
    const shown = onStage();
    if (!shown.length) return `<div class="desk-empty">${emptyHtml}</div>`;
    return `<div class="desk-wall" style="--cols:${shown.length === 4 ? 2 : shown.length}">${shown.map(m => `<article class="desk-direct">
      ${posterHtml(m)}<div class="desk-pronos" data-desk-pronos-of="${m.id}" tabindex="0" role="group" aria-label="Pronos du groupe, ${escapeHtml(pairLabel(m))}"></div>
    </article>`).join('')}</div>`;
  }

  function drawPronos(m) {
    const box = el.querySelector(`[data-desk-pronos-of="${m.id}"]`);
    const data = groupPronos.get(m.id);
    if (!box || !data?.predictions) return;
    const me = Number(state.user?.id);
    const rows = data.predictions
      .filter(p => p.home_score != null)
      .map(p => ({ ...p, mine: Number(p.user_id) === me, pts: provisionalPoints(p, Number(m.home_score), Number(m.away_score), data.scoring) }))
      .sort((a, b) => b.mine - a.mine || b.pts - a.pts || a.display_name.localeCompare(b.display_name, 'fr'));
    const cell = (name, score, pts, cls = '') => `<div class="${cls}"><span>${escapeHtml(name)}</span><b>${score}</b><em${pts > 0 ? ' class="is-scored"' : ''}>${pts == null ? 'Pas de prono' : pts > 0 ? `+${pts} pt${pts > 1 ? 's' : ''}` : '0 pt'}</em></div>`;
    box.innerHTML = (rows[0]?.mine ? '' : cell('Toi', '–', null, 'is-me'))
      + rows.map(p => cell(p.mine ? 'Toi' : p.display_name, `${Number(p.home_score)}${COLON}${Number(p.away_score)}`, p.pts, p.mine ? 'is-me' : '')).join('');
  }

  async function loadPronos(m) {
    if (groupPronos.has(m.id)) { drawPronos(m); return; }
    const request = matchesApi.groupPredictions(groupId, m.id);
    groupPronos.set(m.id, request);
    try {
      groupPronos.set(m.id, await request);
      drawPronos(m);
    } catch {
      groupPronos.delete(m.id); // nouvel essai au prochain relevé
      const box = el.querySelector(`[data-desk-pronos-of="${m.id}"]`);
      if (box) box.innerHTML = '<p>Pronos du groupe indisponibles pour le moment.</p>';
    }
  }

  const fitNames = () => fitDeskNames(el);

  async function fillPlaces(m) {
    await Promise.all(['home', 'away'].map(async (side) => {
      const row = await tools.loadStanding({
        groupId, competitionId: m.competition_id, teamId: teamId(m, side),
        teamName: side === 'home' ? m.home_team_name : m.away_team_name,
      }).catch(() => null);
      const node = el.querySelector(`.desk-slab[data-match="${m.id}"]`)?.parentElement.querySelector(`[data-place="${side}"]`);
      if (!row?.position || !node) return;
      node.textContent = `${row.position}${Number(row.position) === 1 ? 'er' : 'e'} de ${compName(m)}`;
    }));
  }

  /* ---------- La frise ---------- */

  function thumbHtml(m) {
    const p = phase(m);
    const score = (a, b) => `<b>${a ?? '–'}${COLON}${b ?? '–'}</b>`;
    let foot = score(m.prediction?.home_score, m.prediction?.away_score);
    let note = '';
    if (p === 'live') { note = tools.minute(m) || 'Direct'; foot = score(m.home_score, m.away_score); }
    if (p === 'finished') { note = 'Fini'; foot = score(m.home_score, m.away_score); }
    const isSelected = direct ? onStage().includes(m) : m.id === memory.selectedId;
    const said = p === 'open' || p === 'locked' ? (isFilled(m) ? `prono ${m.prediction.home_score} à ${m.prediction.away_score}` : 'sans prono') : `${note} ${m.home_score} à ${m.away_score}`;
    return `<button type="button" class="desk-thumb is-${p}" style="${colorVars(m)}" data-desk-select="${m.id}" aria-pressed="${isSelected}"
      aria-label="${escapeHtml(`${pairLabel(m)}, ${said}`)}" title="${escapeHtml(pairLabel(m))}">
      ${crest(m, 'home')}${crest(m, 'away')}
      <span class="desk-thumb-foot">${severalComps ? leagueDotHtml(m.comp_code) : ''}${note ? `<small>${escapeHtml(note)}</small>` : ''}${foot}</span>
    </button>`;
  }

  function dayComps(day) {
    const names = [...new Set(day.slots.flatMap(s => s.matches).map(compName))];
    return names.length > 2 ? `${names.length} championnats` : names.join(', ');
  }

  function stripHtml() {
    return groupByKickoff(strip).map(day => `<section class="desk-day-group" style="--n:${day.count}">
      <h3><b>${dayLabel(day.date, day.count < 3)}</b>${day.count < 2 ? '' : escapeHtml(dayComps(day))}</h3>
      <div class="desk-slots">${day.slots.map(s => `<div class="desk-slot" style="--n:${s.matches.length}">
        <div class="desk-time">${clockHtml(s.time)}</div>
        <div class="desk-rail"><i style="width:${progress(s.matches)}%"></i></div>
        <div class="desk-film">${s.matches.map(thumbHtml).join('')}</div>
      </div>`).join('')}</div>
    </section>`).join('') + moreHtml();
  }

  /** Fin de la frise limitée : ce qu'il reste après, à déplier. */
  function moreHtml() {
    const after = list.filter(m => !m.isLocked && !strip.includes(m));
    if (!after.length) return '';
    const n = after.filter(toPredict).length;
    return `<button type="button" class="desk-more" data-desk-more><b>Jours suivants</b>${n ? `<span>${n} prono${n > 1 ? 's' : ''} à poser</span>` : ''}</button>`;
  }

  function showMore() {
    const known = new Set(strip.map(m => m.id));
    const scroller = () => el.querySelector(memory.open ? '.desk-open' : '.desk-strip');
    const left = scroller().scrollLeft;
    memory.days += DAYS_STEP;
    refreshStrip();
    if (memory.open) drawStage(); else drawStrip();
    scroller().scrollLeft = left;
    const first = strip.find(m => !known.has(m.id));
    if (!first) return;
    const target = memory.open
      ? el.querySelector(`.desk-row[data-match="${first.id}"] input`)
      : el.querySelector(`[data-desk-select="${first.id}"]`);
    target?.focus();
  }

  function drawStrip({ reveal = false } = {}) {
    const box = el.querySelector('.desk-strip');
    if (!box) return;
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.deskSelect : null;
    const left = box.scrollLeft;
    box.innerHTML = stripHtml();
    box.scrollLeft = left;
    if (focused) box.querySelector(`[data-desk-select="${focused}"]`)?.focus({ preventScroll: true });
    if (!reveal) return;
    const thumb = box.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (thumb && (thumb.left < view.left || thumb.right > view.right)) {
      box.scrollLeft += thumb.left - view.left - (view.width - thumb.width) / 2;
    }
  }

  /* ---------- La frise ouverte ---------- */

  function rowCardHtml(m) {
    const p = phase(m);
    const side = (key) => {
      const name = key === 'home' ? m.home_team_name : m.away_team_name;
      const value = p === 'live' || p === 'finished' ? m[`${key}_score`] : m.prediction?.[`${key}_score`];
      return `<div class="desk-line">
        <button type="button" class="desk-line-team" data-desk-poster="${m.id}"${key === 'away' ? ' tabindex="-1"' : ''} title="Voir l'affiche ${escapeHtml(pairLabel(m))}">
          ${crest(m, key)}<span>${escapeHtml(displayTeamName(name))}</span>
        </button>
        ${p === 'open' ? pill(m, key) : `<div class="score-pill is-fixed">${value ?? '–'}</div>`}
      </div>`;
    };
    const status = { live: `En direct ${tools.minute(m)}`, finished: 'Terminé', locked: 'Pronos fermés' }[p];
    const note = p === 'open' ? '' : `<p class="desk-line-note${p === 'live' ? ' is-live' : ''}">${escapeHtml(status)}${isFilled(m) && p !== 'locked' ? `, ton prono ${Number(m.prediction.home_score)}:${Number(m.prediction.away_score)}` : ''}</p>`;
    return `<div class="match-card desk-row is-${p}${m.id === memory.selectedId ? ' is-current' : ''}" ${cardAttrs(m)}>${side('home')}${side('away')}${note}</div>`;
  }

  function openHtml() {
    const rows = Math.max(3, Math.floor((el.clientHeight - 420) / (isUltrawide() ? 150 : 112)));
    return `<section class="desk-open" aria-label="Tous les matchs">
      <div class="desk-open-days">${groupByKickoff(strip).map((day) => {
        const columns = s => Math.ceil(s.matches.length / rows);
        return `<section class="desk-open-day" style="--n:${day.slots.reduce((n, s) => n + columns(s), 0)}">
          <h3>${dayLabel(day.date, day.count < 3)}<small>${escapeHtml(dayComps(day))}</small></h3>
          <div class="desk-open-slots">${day.slots.map(s => `<div class="desk-open-slot" style="--n:${columns(s)};--rows:${Math.min(rows, s.matches.length)}">
            <div class="desk-time">${clockHtml(s.time)}</div>
            <div class="desk-rail"><i style="width:${progress(s.matches)}%"></i></div>
            <div class="desk-rows">${s.matches.map(rowCardHtml).join('')}</div>
          </div>`).join('')}</div>
        </section>`;
      }).join('')}${moreHtml()}</div>
    </section>`;
  }

  function updateOpenRails() {
    const rails = [...el.querySelectorAll('.desk-open .desk-rail i')];
    groupByKickoff(strip).flatMap(d => d.slots).forEach((s, i) => {
      if (rails[i]) rails[i].style.width = `${progress(s.matches)}%`;
    });
  }

  function redrawRow(m) {
    const node = el.querySelector(`.desk-row[data-match="${m.id}"]`);
    if (!node) return;
    node.outerHTML = rowCardHtml(m);
    tools.bind(el.querySelector(`.desk-row[data-match="${m.id}"]`));
  }

  /* ---------- La course du groupe ---------- */

  function drawRace() {
    const track = el.querySelector('.desk-track');
    const rows = raceCache.groupId === groupId ? raceCache.rows : null;
    if (!track || !rows?.length) return;
    track.innerHTML = groupRaceHtml(rows, state.user?.id, track.clientWidth);
  }

  async function loadRace() {
    if (solo) return;
    try {
      const rows = await standings.general(groupId);
      raceCache = { groupId, rows };
      drawRace();
    } catch { /* la course reste vide : le reste de l'écran fonctionne */ }
  }

  /* ---------- Rendu et gestes ---------- */

  function drawStage({ focus = false } = {}) {
    const stage = el.querySelector('.desk-stage');
    stage.innerHTML = memory.open ? openHtml() : direct ? directHtml() : posterHtml(selected());
    el.classList.toggle('is-open', memory.open);
    // Tout est déjà à l'affiche : la frise n'apprendrait rien de plus.
    el.classList.toggle('is-single', direct && onStage().length === list.length);
    tools.bind(stage);
    if (memory.open) {
      stage.querySelector('.desk-row.is-current')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    } else {
      // Boutons réduits à leur icône : leur nom s'affiche au survol.
      stage.querySelector('.desk-head .follow-btn')?.setAttribute('title', 'Suivre ce match');
      stage.querySelector('.desk-head .match-info-btn')?.setAttribute('title', 'Infos du match');
      fitNames();
      onStage().forEach(fillPlaces);
      if (direct) onStage().forEach(loadPronos);
      drawStrip({ reveal: true });
    }
    if (!focus) return;
    const input = stage.querySelector('.is-current input') ?? stage.querySelector('input');
    (input ?? el.querySelector(memory.open ? '[data-desk-close]' : '[data-desk-next]:not([hidden]), [data-desk-open]'))
      ?.focus({ preventScroll: true });
  }

  function select(id, { focus = true } = {}) {
    if (!find(id)) return false;
    memory.selectedId = Number(id);
    memory.open = false;
    if (!strip.includes(find(id))) refreshStrip();
    drawStage({ focus });
    return true;
  }

  function setOpen(open) {
    memory.open = open;
    drawStage({ focus: true });
  }

  function updateCounts() {
    if (direct) return;
    const n = pending();
    const left = el.querySelector('.desk-left');
    if (left) left.hidden = n > 0;
    const next = el.querySelector('[data-desk-next]');
    if (next) next.hidden = !nextMatch(memory.selectedId);
    const tab = document.querySelector('[data-matches-tab="pronostiquer"]');
    let badge = tab?.querySelector('.matches-tab-badge');
    if (!n) badge?.remove();
    else if (tab) {
      if (!badge) tab.append(badge = Object.assign(document.createElement('span'), { className: 'matches-tab-badge' }));
      badge.textContent = n;
    }
    tools.onPending(n);
  }

  function goNext() {
    const next = nextMatch(memory.selectedId);
    extendTo(next);
    if (next) select(next.id);
  }

  function onClick(e) {
    const hit = name => e.target.closest(`[data-desk-${name}]`);
    const thumb = hit('select');
    if (thumb) { select(thumb.dataset.deskSelect); return; }
    const poster = hit('poster');
    if (poster) { select(poster.dataset.deskPoster); return; }
    if (hit('more')) { showMore(); return; }
    if (hit('next')) goNext();
    else if (hit('open')) setOpen(true);
    else if (hit('close')) setOpen(false);
    else if (hit('pronos')) tools.openPronos(memory.selectedId);
  }

  function onKeydown(e) {
    if (e.key === 'Enter' && !memory.open && e.target.matches?.('.desk-slab input')) { e.preventDefault(); goNext(); return; }
    if (e.key !== 'Escape' || !memory.open || e.defaultPrevented) return;
    if (document.querySelector('.modal-overlay:not(.hidden), .fp-overlay, #account-menu')) return;
    setOpen(false);
  }

  const onFocus = (e) => { if (e.target.matches?.('.score-pill input')) e.target.select(); };

  // Noms et étiquettes se mesurent : à refaire dès que la place change, premier affichage compris.
  let resizeFrame = 0;
  const resizeObserver = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (!el.isConnected) return;
      // Le Direct passe d'une à plusieurs affiches quand la fenêtre devient ultrawide.
      if (direct && el.querySelectorAll('.desk-poster').length !== onStage().length) drawStage();
      if (!memory.open) fitNames();
      drawRace();
      ensureChat();
    });
  });

  function ensureChat() {
    const side = el.querySelector('.desk-side');
    if (!side || side.childElementCount || !isUltrawide()) return;
    renderChatScreen(side, state).catch(() => { side.innerHTML = '<div class="empty-state">Chat indisponible pour le moment.</div>'; });
  }

  el.classList.add('desk');
  el.classList.toggle('is-direct', direct);
  el.innerHTML = solo ? '<div class="desk-stage"></div>' : `${tabsHtml}<div class="desk-bar"><button type="button" class="desk-back" data-desk-close>Revenir à l'affiche</button></div>
    <div class="desk-stage"></div>
    <aside class="desk-side" aria-label="Chat du groupe"></aside>
    <div class="desk-strip"></div>
    <section class="desk-race"><h3>La course du groupe</h3><div class="desk-track"></div></section>`;
  el.addEventListener('click', onClick);
  el.addEventListener('focusin', onFocus);
  document.addEventListener('keydown', onKeydown);
  drawStage();
  updateCounts();
  drawRace();
  loadRace();
  ensureChat();
  resizeObserver.observe(el);
  // La largeur des noms change quand la police de titre arrive.
  document.fonts?.ready.then(() => { if (el.isConnected && !memory.open) fitNames(); });

  return {
    has: id => Boolean(find(id)),
    select,

    /** Prono saisi (ou `null` s'il est effacé ou refusé) : la frise et les compteurs suivent. */
    setPrediction(id, scores) {
      const m = find(id);
      if (!m) return;
      m.prediction = scores ? { ...m.prediction, home_score: scores.home, away_score: scores.away } : null;
      m.savedAt = Date.now();
      if (memory.open) updateOpenRails();
      else drawStrip();
      updateCounts();
    },

    prediction: id => find(id)?.prediction ?? null,

    /** Coup d'envoi passé : les champs de score laissent place au prono. */
    lock(id) {
      const m = find(id);
      if (!m || m.isLocked) return;
      m.isLocked = true;
      if (memory.open) redrawRow(m);
      else if (m.id === memory.selectedId) drawStage();
      else drawStrip();
      updateCounts();
    },

    needsPolling() {
      const now = Date.now();
      return list.some(m => phase(m) !== 'finished' && !['postponed', 'cancelled', 'canceled'].includes(m.status)
        && kickoffMs(m) - now <= 10 * 60_000);
    },

    /** Applique une liste fraîche sans toucher à une saisie en cours. Vrai si un match vient de finir. */
    sync(fresh, isSaving) {
      const byId = new Map(fresh.map(m => [m.id, m]));
      let ended = false;
      let scored = false;
      const shown = onStage();
      for (const m of list) {
        const next = byId.get(m.id);
        if (!next) continue;
        const before = phase(m);
        const score = `${m.home_score}:${m.away_score}`;
        const keep = isSaving(m.id) || (m.savedAt && Date.now() - m.savedAt < LOCAL_PREDICTION_MS);
        Object.assign(m, next, keep ? { prediction: m.prediction } : null);
        const after = phase(m);
        if (after === 'finished' && before !== 'finished') ended = true;
        if (score !== `${m.home_score}:${m.away_score}`) scored = true;
        if (memory.open) {
          if (after !== 'open') redrawRow(m);
        } else if (shown.includes(m)) {
          if (before !== after) drawStage();
          else if (after === 'live') tools.patchLive(el.querySelector(`.desk-slab[data-match="${m.id}"]`), m);
          if (direct) loadPronos(m);
        }
      }
      if (memory.open) updateOpenRails();
      else drawStrip();
      if (scored) loadRace();
      updateCounts();
      return ended;
    },

    destroy() {
      el.classList.remove('desk', 'is-open', 'is-direct', 'is-single');
      el.removeEventListener('click', onClick);
      el.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKeydown);
      resizeObserver.disconnect();
      cancelAnimationFrame(resizeFrame);
    },
  };
}
