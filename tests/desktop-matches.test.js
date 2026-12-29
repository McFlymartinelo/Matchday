import test from 'node:test';
import assert from 'node:assert/strict';

// Les modules d'interface lisent ces objets dès leur chargement.
globalThis.window ??= { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} } };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { provisionalPoints, pickWall, limitDays, pickStrip, groupByKickoff, nextToPredict, raceGroups, raceLanes } = await import('../public/js/desktopMatches.js');
const { scorePrediction } = await import('../server/lib/scoring.js');
const { clubColor, inkOn } = await import('../public/js/clubColors.js');

const NOW = Date.parse('2026-12-26T17:00:00Z');
const match = (id, kickoff, extra = {}) => ({
  id, kickoff_at: kickoff, competition_id: 2, season: '2026-2027', matchday: 17, isLocked: false, prediction: null, ...extra,
});

test('la frise garde les matchs récents de la journée, pas un report ancien', () => {
  const list = [
    match(1, '2026-12-26T20:00:00Z'),
    match(2, '2026-12-26T12:30:00Z', { isLocked: true }),
    match(3, '2026-11-01T12:30:00Z', { isLocked: true }),
    match(4, '2026-12-26T12:30:00Z', { isLocked: true, matchday: 16 }),
    match(5, '2027-01-05T20:00:00Z', { matchday: 18 }),
  ];
  const ids = opts => pickStrip(list, new Set([1]), { now: NOW, ...opts }).map(m => m.id);
  assert.deepEqual(ids(), [2, 1]);
  assert.deepEqual(ids({ minSize: 20 }), [2, 1, 5]);
  assert.deepEqual(ids({ keepId: 5 }), [2, 1, 5]);
});

test('sans championnat choisi, la frise se limite aux prochains jours de match', () => {
  const list = [
    match(1, '2026-12-25T20:00:00Z', { isLocked: true }), // hier
    match(2, '2026-12-26T12:30:00Z', { isLocked: true }), // plus tôt aujourd'hui
    match(3, '2026-12-26T20:00:00Z'),
    match(4, '2026-12-26T23:30:00Z'), // le 27 à Paris
    match(5, '2026-12-29T20:00:00Z'),
    match(6, '2027-01-02T20:00:00Z'),
    match(7, '2027-01-03T20:00:00Z'),
  ];
  const ids = opts => limitDays(list, { days: 3, now: NOW, ...opts }).map(m => m.id);
  assert.deepEqual(ids(), [2, 3, 4, 5]);
  assert.deepEqual(ids({ days: 4 }), [2, 3, 4, 5, 6]);
  assert.deepEqual(ids({ minSize: 5 }), [2, 3, 4, 5, 6]);
  assert.deepEqual(ids({ keepId: 7 }), [2, 3, 4, 5, 7]);
  // Coup d'envoi avant minuit : le match en cours reste.
  assert.deepEqual(ids({ now: Date.parse('2026-12-25T23:30:00Z') }), [1, 2, 3, 4, 5]);
});

test('les jours et les heures suivent Paris', () => {
  const days = groupByKickoff([
    match(1, '2026-12-26T15:00:00Z'), match(2, '2026-12-26T15:00:00Z'), match(3, '2026-12-26T23:30:00Z'),
  ]);
  assert.deepEqual(days.map(d => [d.key, d.slots.map(s => [s.time, s.matches.length])]), [
    ['2026-12-26', [['16:00', 2]]],
    ['2026-12-27', [['00:30', 1]]],
  ]);
});

test('le match suivant saute les matchs fermés ou pronostiqués, puis reprend au début', () => {
  const strip = [
    match(1, ''), match(2, '', { prediction: { home_score: 0, away_score: 0 } }), match(3, '', { isLocked: true }), match(4, ''),
  ];
  assert.equal(nextToPredict(strip, 1).id, 4);
  assert.equal(nextToPredict(strip, 4).id, 1);
  assert.equal(nextToPredict(strip, null).id, 1);
  assert.equal(nextToPredict([strip[1], strip[2]], 2), null);
});

test('la course regroupe les égalités et montre toujours le joueur connecté', () => {
  const rows = [['Karim', 82], ['Hugo', 82], ['Léa', 80], ['Tom', 0]]
    .map(([displayName, totalPoints], i) => ({ userId: i + 1, displayName, totalPoints }));
  const groups = raceGroups(rows, 2);
  assert.deepEqual(groups.map(g => [g.label, g.points, g.mine]), [['Hugo, Karim', 82, true], ['Léa', 80, false], ['Tom', 0, false]]);
  const lanes = raceLanes(groups, 400);
  assert.equal(lanes[0].lane, 'up');
  assert.equal(lanes[1].lane, 'down');
  assert.equal(raceGroups([{ userId: 1, displayName: 'A', totalPoints: 0 }], 1)[0].x, 0);
});

test('les points provisoires du Direct suivent le barème du serveur', () => {
  const scoring = { exact: 5, diff: 3, winner: 1 };
  for (let n = 0; n < 256; n++) {
    const [h, a, home, away] = [n & 3, (n >> 2) & 3, (n >> 4) & 3, n >> 6];
    assert.equal(
      provisionalPoints({ home_score: h, away_score: a }, home, away, scoring),
      scorePrediction(h, a, home, away, scoring).points,
      `${h}-${a} pour ${home}-${away}`,
    );
  }
});

test('en ultrawide, le match choisi est toujours parmi les affiches', () => {
  const live = [1, 2, 3, 4, 5, 6].map(id => match(id, ''));
  const ids = (list, selected) => pickWall(list, selected).map(m => m.id);
  assert.deepEqual(ids(live, live[1]), [1, 2, 3, 4]);
  assert.deepEqual(ids(live, live[5]), [1, 2, 3, 6]);
  const finished = match(9, '');
  assert.deepEqual(ids(live.slice(0, 2), finished), [1, 2, 9]);
});

test('club inconnu : teinte neutre, texte toujours lisible', () => {
  assert.match(clubColor(999999), /^#[0-9A-F]{6}$/i);
  assert.equal(inkOn('#FFCD00'), '#0B1524');
  assert.equal(inkOn('#132257'), '#FFFFFF');
});

const { pointStacks, slotCount, currentRound } = await import('../public/js/leagueData.js');

test('la course aux points empile les clubs à égalité par quatre', () => {
  const rows = [...Array.from({ length: 5 }, (_, i) => ({ team_name: `Club ${i}`, points: 10 })), { team_name: 'Dernier', points: 0 }];
  const [last, tied] = pointStacks(rows);
  assert.deepEqual([last.points, last.x, tied.points, tied.x], [0, 0, 10, 1]);
  assert.deepEqual(tied.clubs.map(c => [c.level, c.shift]), [[0, -0.5], [1, -0.5], [2, -0.5], [3, -0.5], [0, 0.5]]);
  // 10 points d'écart, une pile face à deux : un écusson et demi de large, sur 1 intervalle.
  assert.equal(slotCount([last, tied]), 1.5);
  assert.equal(slotCount([tied]), 1);
  // Début de saison : tout le monde à zéro, au milieu.
  assert.equal(pointStacks([{ points: 0 }, { points: 0 }])[0].x, 0.5);
});

test('la journée affichée est celle en cours, sans se laisser tromper par un report', () => {
  const list = [
    match(1, '2026-12-26T12:30:00Z', { status: 'finished', isLocked: true }),
    match(2, '2026-12-26T20:00:00Z'),
    match(3, '2026-12-26T18:00:00Z', { matchday: 9, status: 'postponed' }),
    match(4, '2027-01-05T20:00:00Z', { matchday: 18 }),
  ];
  const round = currentRound(list, NOW);
  assert.equal(round.matchday, 17);
  assert.deepEqual(round.matches.map(m => m.id), [1, 2]);
  assert.deepEqual(currentRound([list[0]], NOW).matches, []);
});

const { pickRival, placeSteps } = await import('../public/js/rankingData.js');

test("l'adversaire à l'affiche est celui choisi, sinon le joueur juste devant", () => {
  const rows = [1, 2, 3].map(userId => ({ userId }));
  assert.equal(pickRival(rows, rows[2]).userId, 2);
  assert.equal(pickRival(rows, rows[0]).userId, 2);
  assert.equal(pickRival(rows, rows[2], 1).userId, 1);
  // Soi-même, ou un joueur parti du groupe : retour au choix par défaut.
  assert.equal(pickRival(rows, rows[2], 3).userId, 2);
  assert.equal(pickRival(rows, rows[2], 99).userId, 2);
});

test('la place au fil des journées garde les huit dernières', () => {
  const rounds = Array.from({ length: 10 }, (_, i) => ({ label: `J${i + 1}`, rankings: [{ userId: 1, rank: 2 }] }));
  const steps = placeSteps({ rounds }, 1);
  assert.deepEqual([steps.length, steps[0]], [8, { label: 'J3', rank: 2 }]);
  assert.deepEqual(placeSteps({ rounds }, 9), []);
  assert.deepEqual(placeSteps(null, 1), []);
});

const { chatDate, chatDays } = await import('../public/js/chatData.js');

test('les messages du chat se rangent par jour', () => {
  const now = new Date(2026, 11, 27, 12);
  const at = (...d) => new Date(...d).toISOString();
  const days = chatDays([
    { id: 1, created_at: at(2025, 11, 27, 10) }, { id: 2, created_at: at(2026, 11, 26, 9) },
    { id: 3, created_at: at(2026, 11, 26, 18) }, { id: 4, created_at: null }, { id: 5, created_at: at(2026, 11, 27, 8) },
  ], now);
  assert.deepEqual(days.map(d => [d.label, d.messages.map(m => m.id)]),
    [['Samedi 27 décembre 2025', [1]], ['Hier', [2, 3, 4]], ["Aujourd'hui", [5]]]);
  assert.equal(chatDate('2026-12-27 08:00:00').toISOString(), '2026-12-27T08:00:00.000Z');
  assert.equal(chatDate('?'), null);
});

const { clubsInTitle } = await import('../public/js/newsClubs.js');
const { newsGrid } = await import('../public/js/desktopNews.js');

test('les clubs cités dans un titre donnent les couleurs de l\'affiche', () => {
  assert.deepEqual(clubsInTitle("Newcastle-Manchester City : l'OM attend"), [4, 12]);
  assert.deepEqual(clubsInTitle('Barça : Laporta'), [44]);
  assert.deepEqual(clubsInTitle('Paris FC : un renfort'), [108]);
  assert.deepEqual(clubsInTitle('Real Sociedad - Real : le résumé'), [48, 57]);
  assert.deepEqual(clubsInTitle('Inter Miami : Messi, une affaire internationale'), []);
  assert.deepEqual(clubsInTitle('Mercato Inter : le PSG à l’affût'), [77, 114]);
  assert.deepEqual(clubsInTitle('Nice goal for ROMA', { french: false }), [65]);
});

test('la frise des actus suit la taille de la fenêtre', () => {
  assert.deepEqual(newsGrid(1836, 950, false), { cols: 6, rows: 2 });
  assert.deepEqual(newsGrid(1116, 640, false), { cols: 4, rows: 1 });
  assert.deepEqual(newsGrid(3356, 1310, true), { cols: 12, rows: 1 });
});

const { lyingSlot } = await import('../public/js/desktopProfile.js');
const { xiLineup } = await import('../public/js/seasonXi.js');

test('Mon 11 se montre couché sur le Profil, postes vides compris', () => {
  const player = (id, slot, position) => ({ player_id: id, player_name: `Joueur ${id}`, team_id: id, position, slot_id: slot });
  const xi = xiLineup({ formation: '442', isLocked: 0, players: [player(1, 'gk', 'GK'), player(2, 'st1', 'FWD')] });
  assert.deepEqual([xi.formation, xi.count, xi.slots.length, xi.locked], ['4-4-2', 2, 11, false]);
  assert.equal(xi.slots.find(s => s.id === 'st1').player.player_id, 2);
  assert.equal(xi.slots.find(s => s.id === 'st2').player, null);
  // Anciennes équipes sans poste enregistré, ou tactique inconnue.
  const old = xiLineup({ formation: '999', players: [player(3, null, 'GK')] });
  assert.deepEqual([old.formation, old.slots[0].player.player_id], ['4-3-3', 3]);
  assert.deepEqual(lyingSlot({ x: 50, y: 90 }), { left: 5.5, top: 49 });
  assert.ok(xi.slots.slice(1).every(s => lyingSlot(s).left >= 17 && lyingSlot(s).left <= 84));
});

const { xiCandidates } = await import('../public/js/desktopXi.js');

test('Mon 11 propose d\'abord les joueurs libres du poste et bloque un club déjà pris', () => {
  const p = (id, team, position) => ({ player_id: id, player_name: `Joueur ${id}`, team_id: team, position });
  const draft = { gk: p(1, 10, 'GK'), st: p(2, 20, 'FWD') };
  const list = xiCandidates([p(3, 30, 'DEF'), p(4, 10, 'FWD'), p(5, 20, 'FWD'), p(2, 20, 'FWD'), p(1, 10, 'GK')], draft, { id: 'st', role: 'FWD' });
  // Le joueur en place (2) est remplacé : absent de la liste, son club (20) reste libre.
  assert.deepEqual(list.map(x => [x.player.player_id, x.outOfPosition, x.taken]), [
    [5, false, null], [3, true, null], [4, false, 'Club déjà pris'], [1, true, 'Déjà dans ton 11'],
  ]);
});

const { chatSignature, newFromOthers, pollDelay } = await import('../public/js/chatLive.js');

test('le chat se redessine seulement quand la conversation change', () => {
  const m = (id, user, extra = {}) => ({ id, user_id: user, display_name: 'A', content: 'x', reactions: [], myReactions: [], ...extra });
  const before = [m(1, 1), m(2, 2, { reactions: [{ emoji: '🔥', count: 1 }, { emoji: '👍', count: 2 }] })];
  const reordered = [m(1, 1), m(2, 2, { reactions: [{ emoji: '👍', count: 2 }, { emoji: '🔥', count: 1 }] })];
  assert.equal(chatSignature(before), chatSignature(reordered));
  assert.notEqual(chatSignature(before), chatSignature([m(1, 1), m(2, 2)]));
  assert.notEqual(chatSignature(before), chatSignature([...before, m(3, 1)]));
  // Mes propres messages, envoyés d'un autre appareil, ne comptent pas comme nouveaux.
  assert.deepEqual(newFromOthers(before, [...before, m(3, 1), m(4, 2)], '1').map(x => x.id), [4]);
  assert.deepEqual(newFromOthers([], [m(1, 2)], 1).map(x => x.id), [1]);
  assert.ok(pollDelay(0) < pollDelay(10 * 60_000));
});

const { badgeText, readUnread } = await import('../public/js/chatUnread.js');

test('la pastille du chat part du premier passage, sans compter l\'historique', () => {
  assert.deepEqual(readUnread(undefined, { count: 0, lastId: 40 }), { count: 0, seen: 40 });
  assert.deepEqual(readUnread(40, { count: 3, lastId: 44 }), { count: 3, seen: null });
  // Base restaurée : le repère de l'appareil est en avance.
  assert.deepEqual(readUnread(90, { count: 0, lastId: 44 }), { count: 0, seen: 44 });
  assert.deepEqual([badgeText(9), badgeText(10)], ['9', '9+']);
});

const { pitchRows } = await import('../public/js/lineupData.js');

test('compos : latéral droit à droite pour l’équipe du bas, à gauche pour celle du haut', () => {
  const rows = [['G'], ['DD', 'DCD', 'DCG', 'DG'], ['AD', 'BU', 'AG']];
  assert.deepEqual(pitchRows(rows, 'home'), [['AG', 'BU', 'AD'], ['DG', 'DCG', 'DCD', 'DD'], ['G']]);
  assert.deepEqual(pitchRows(rows, 'away'), rows);
  assert.deepEqual(rows[1], ['DD', 'DCD', 'DCG', 'DG']);
});
