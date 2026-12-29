/**
 * Écran Ligues sur grand écran : un club à l'affiche, le classement complet à côté et la course
 * aux points dessous ; la prochaine journée s'ajoute à droite en ultrawide.
 */
import {
  escapeHtml, displayTeamName, normTeamName, parseKickoffDate, kickoffClockParts, matches as matchesApi,
} from './api.js';
import { clubColor, hasWhiteCrest, inkOn } from './clubColors.js';
import { COLON, deskCrestHtml, fitDeskNames } from './desktopMatches.js';
import { currentRound, isOff, isOver, kickoffMs, pointStacks, slotCount } from './leagueData.js';
import { openClubPage, openMatchPage } from './footballPages.js';

const PARIS_TZ = 'Europe/Paris';
const RESULTS = { V: 'victoire', N: 'nul', D: 'défaite' };

/** Club à l'affiche, par championnat : gardé quand on change de ligue ou d'écran. */
const selectedClubs = new Map();

const place = n => `${n}${Number(n) === 1 ? 'er' : 'e'}`;
const points = n => `${n} point${Math.abs(n) > 1 ? 's' : ''}`;

/**
 * @param ctx.data   championnat affiché ({ competition, rows, live }), mis à jour sur place
 * @param ctx.tools  aides de championships.js (zones, légende, forme, bascule Live / Officiel)
 */
export function createLeagueDesk({ el, groupId, data, logoMap, tools }) {
  const comp = data.competition;
  const compKey = Number(comp.id);
  let fixtures = [];

  const isLive = () => Boolean(data.live) && tools.showLive();
  const rows = () => (isLive() ? data.live.rows : data.rows);
  const keyOf = r => normTeamName(r.team_name);
  const idOf = r => r.team_id ?? logoMap.get(keyOf(r)) ?? null;
  const selected = () => rows().find(r => keyOf(r) === selectedClubs.get(compKey)) ?? rows()[0];

  const sideId = (m, side) => m[`${side}_bsd_team_id`] ?? logoMap.get(normTeamName(m[`${side}_team_name`])) ?? null;
  const plays = (m, r) => ['home', 'away'].find((side) => {
    const [a, b] = [sideId(m, side), idOf(r)];
    return a && b ? Number(a) === Number(b) : normTeamName(m[`${side}_team_name`]) === keyOf(r);
  });

  function clubVars(id) {
    const color = clubColor(id);
    return `--home:${color};--home-ink:${inkOn(color)}`;
  }
  const crest = r => deskCrestHtml(r.team_name, comp.code, idOf(r), hasWhiteCrest(idOf(r)));

  /* ---------- Le club à l'affiche ---------- */

  function nextMatchHtml(r) {
    const m = fixtures.find(f => !isOver(f) && !isOff(f) && plays(f, r) && (f.isLocked || kickoffMs(f) > Date.now()));
    if (!m) return '';
    const side = plays(m, r);
    const rival = displayTeamName(side === 'home' ? m.away_team_name : m.home_team_name);
    const when = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS_TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      .format(parseKickoffDate(m.kickoff_at));
    return `<p>${m.isLocked ? 'Match du moment' : 'Prochain match'} : ${escapeHtml(rival)}, ${side === 'home' ? 'à domicile' : "à l'extérieur"}<br>${escapeHtml(when)}</p>
      <button type="button" class="league-hero-go" data-hero-match="${m.id}">Voir le match</button>`;
  }

  function drawHero() {
    const r = selected();
    const hero = el.querySelector('.league-hero');
    hero.setAttribute('style', clubVars(idOf(r)));
    hero.innerHTML = `${crest(r)}
      <h2 class="desk-name">${escapeHtml(displayTeamName(r.team_name))}</h2>
      <p class="league-hero-place">${place(r.position)} de ${escapeHtml(comp.nom)} avec ${points(r.points ?? 0)}</p>
      ${tools.formHtml(r.form)}
      <div class="league-hero-next"></div>
      ${idOf(r) ? '<button type="button" class="league-hero-club" data-hero-club>Fiche du club</button>' : ''}`;
    tools.bindForm(hero, el);
    drawNext();
    fitDeskNames(el);
  }

  function drawNext() {
    el.querySelector('.league-hero-next').innerHTML = nextMatchHtml(selected());
  }

  /* ---------- Le classement ---------- */

  function rowHtml(r) {
    const live = isLive();
    const gd = (r.goals_for ?? 0) - (r.goals_against ?? 0);
    const zone = tools.zone(comp, r);
    const score = live
      ? (r.live ? `<span class="live-chip is-${r.live.result}">${r.live.home}–${r.live.away}</span>` : '<span></span>')
      : '';
    const form = (r.form ?? []).map(m => RESULTS[m.result]).filter(Boolean).join(', ');
    return `<button type="button" class="league-line" data-team-key="${escapeHtml(keyOf(r))}"${idOf(r) ? ` data-team-id="${Number(idOf(r))}"` : ''}
      aria-pressed="${r === selected()}" title="${escapeHtml(r.team_name)}"
      aria-label="${escapeHtml(`${place(r.position)}, ${r.team_name}, ${points(r.points ?? 0)}, ${r.played ?? 0} match${(r.played ?? 0) > 1 ? 's' : ''} joué${(r.played ?? 0) > 1 ? 's' : ''}, différence ${gd}${form ? `, forme : ${form}` : ''}`)}">
      <i class="league-zone${zone ? ` zone-${zone}` : ''}"></i>
      <b>${r.position}</b>
      ${live ? tools.moveHtml(r) : ''}
      <span class="league-line-crest" style="${clubVars(idOf(r))}">${crest(r)}</span>
      <span class="league-line-name">${escapeHtml(displayTeamName(r.team_name))}</span>
      ${score}
      <span class="league-line-stat is-played">${r.played ?? 0}</span>
      <span class="league-line-stat is-diff">${gd > 0 ? '+' : ''}${gd}</span>
      <b class="league-line-pts">${r.points ?? 0}</b>
      <span class="league-line-form">${(r.form ?? []).map(m => `<i class="${m.result}">${m.result}</i>`).join('')}</span>
    </button>`;
  }

  function drawTable() {
    const list = rows();
    const perCol = list.length > 24 ? Math.ceil(list.length / 3) : Math.ceil(list.length / 2);
    const cols = [];
    for (let i = 0; i < list.length; i += perCol) cols.push(list.slice(i, i + perCol));
    const table = el.querySelector('.league-board');
    const focusMode = document.activeElement?.closest?.('[data-table-mode]')?.dataset.tableMode;
    const focusClub = document.activeElement?.closest?.('.league-line')?.dataset.teamKey;
    table.classList.toggle('is-live', isLive());
    table.innerHTML = `${data.live ? `<div class="league-board-live">${tools.switchHtml(data.live)}</div>` : ''}
      <div class="league-board-cols is-${cols.length}">${cols.map(col => `<div class="league-board-col" style="--rows:${perCol}">
        <div class="league-line is-head" aria-hidden="true"><i></i><span></span>${isLive() ? '<span></span>' : ''}<span></span><span class="league-line-name">Club</span>${isLive() ? '<span class="league-line-stat">Score</span>' : ''}<span class="league-line-stat is-played">J</span><span class="league-line-stat is-diff">Diff</span><span class="league-line-pts">Pts</span><span class="league-line-form">Forme</span></div>
        ${col.map(rowHtml).join('')}</div>`).join('')}</div>
      ${tools.legendHtml(comp, list)}`;
    if (focusMode) table.querySelector(`[data-table-mode="${focusMode}"]`)?.focus({ preventScroll: true });
    if (focusClub) table.querySelector(`.league-line[data-team-key="${CSS.escape(focusClub)}"]`)?.focus({ preventScroll: true });
  }

  /* ---------- La course aux points ---------- */

  function drawRace() {
    const stacks = pointStacks(rows());
    const levels = Math.max(...stacks.flatMap(s => s.clubs.map(c => c.level))) + 1;
    const track = el.querySelector('.league-track');
    track.setAttribute('style', `--levels:${levels};--slots:${slotCount(stacks)}`);
    track.innerHTML = stacks.map(s => `<b style="--x:${s.x * 100}%">${s.points}</b>${s.clubs.map(({ row, level, shift }) => {
      const label = escapeHtml(`${displayTeamName(row.team_name)}, ${points(s.points)}`);
      return `<button type="button" data-race-key="${escapeHtml(keyOf(row))}" aria-pressed="${row === selected()}" title="${label}" aria-label="${label}"
        style="${clubVars(idOf(row))};--x:${s.x * 100}%;--level:${level};--shift:${shift}">${deskCrestHtml(row.team_name, comp.code, idOf(row), hasWhiteCrest(idOf(row)))}</button>`;
    }).join('')}`).join('');
  }

  /* ---------- La prochaine journée (ultrawide) ---------- */

  function fixtureHtml(m) {
    const [home, away] = [sideId(m, 'home'), sideId(m, 'away')];
    const [homeColor, awayColor] = [clubColor(home, 'home'), clubColor(away, 'away')];
    const label = escapeHtml(`${displayTeamName(m.home_team_name)} – ${displayTeamName(m.away_team_name)}`);
    const date = parseKickoffDate(m.kickoff_at);
    const clock = kickoffClockParts(m.kickoff_at);
    const day = date ? new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS_TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(date) : 'À venir';
    const scored = m.isLocked && !isOff(m) && m.home_score != null && m.away_score != null;
    const foot = isOff(m) ? '<small>Reporté</small>'
      : scored ? `<small>${isOver(m) ? 'Fini' : 'Direct'}</small><b>${Number(m.home_score)}${COLON}${Number(m.away_score)}</b>`
        : `<small>${escapeHtml(day)}</small>${clock ? `<b>${clock.hour}${COLON}${clock.minute}</b>` : ''}`;
    return `<button type="button" class="desk-thumb${scored && !isOver(m) ? ' is-live' : ''}" data-hero-match="${m.id}" title="${label}" aria-label="${label}"
      style="--home:${homeColor};--home-ink:${inkOn(homeColor)};--away:${awayColor};--away-ink:${inkOn(awayColor)}">
      ${deskCrestHtml(m.home_team_name, comp.code, home, hasWhiteCrest(home))}${deskCrestHtml(m.away_team_name, comp.code, away, hasWhiteCrest(away))}
      <span class="desk-thumb-foot">${foot}</span></button>`;
  }

  function drawRound() {
    const round = currentRound(fixtures);
    el.querySelector('.league-round').innerHTML = round.matches.length
      ? `<h3>${round.matchday ? `Journée ${Number(round.matchday)}` : 'Prochain match'}</h3><div class="league-round-list">${round.matches.map(fixtureHtml).join('')}</div>`
      : '<p>Aucun match à venir.</p>';
  }

  async function loadFixtures() {
    try {
      const list = await matchesApi.list(groupId, { competitionId: compKey });
      if (!el.isConnected || !el.querySelector('.league-round')) return;
      fixtures = [...list].sort((a, b) => kickoffMs(a) - kickoffMs(b));
      drawNext();
      drawRound();
    } catch {
      const box = el.querySelector('.league-round');
      if (box && !fixtures.length) box.innerHTML = '<p>Matchs indisponibles pour le moment.</p>';
    }
  }

  /* ---------- Branchements ---------- */

  function select(key) {
    selectedClubs.set(compKey, key);
    drawHero();
    el.querySelectorAll('.league-line[data-team-key]').forEach(n => n.setAttribute('aria-pressed', n.dataset.teamKey === key));
    el.querySelectorAll('[data-race-key]').forEach(n => n.setAttribute('aria-pressed', n.dataset.raceKey === key));
  }

  function onClick(e) {
    const club = e.target.closest('[data-race-key], .league-line[data-team-key]');
    if (club) { select(club.dataset.raceKey ?? club.dataset.teamKey); return; }
    const match = e.target.closest('[data-hero-match]');
    if (match) { openMatchPage({ groupId, matchId: Number(match.dataset.heroMatch) }); return; }
    if (e.target.closest('[data-hero-club]')) {
      const r = selected();
      openClubPage({ groupId, teamId: idOf(r), teamName: r.team_name, compCode: comp.code, competitionId: comp.id });
    }
  }

  function draw() {
    drawTable();
    drawRace();
    drawHero();
  }

  el.classList.add('desk', 'is-league');
  el.innerHTML = `<section class="league-hero" aria-label="Club à l'affiche"></section>
    <section class="league-board" aria-label="Classement de ${escapeHtml(comp.nom)}"></section>
    <aside class="league-round" aria-label="Prochaine journée"></aside>
    <section class="league-race"><h3>La course aux points</h3><div class="league-track"></div></section>`;
  el.addEventListener('click', onClick);
  draw();
  loadFixtures();
  const resizeObserver = new ResizeObserver(() => requestAnimationFrame(() => { if (el.isConnected) fitDeskNames(el); }));
  resizeObserver.observe(el);
  document.fonts?.ready.then(() => { if (el.isConnected) fitDeskNames(el); });

  return {
    /** Nouveau relevé ou bascule Live / Officiel : les clubs glissent vers leur nouvelle place. */
    redraw({ fresh = false } = {}) {
      tools.glide(el, '.league-line[data-team-key]', draw);
      if (fresh) loadFixtures();
    },
    destroy() {
      el.classList.remove('desk', 'is-league');
      el.removeEventListener('click', onClick);
      resizeObserver.disconnect();
    },
  };
}
