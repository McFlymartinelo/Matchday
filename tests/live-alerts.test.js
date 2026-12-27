import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.TEST_DB_PATH = 'data/test-live-alerts.db';
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = join(root, process.env.TEST_DB_PATH);

const alerts = await import('../server/services/liveAlerts.js');
const { detectLiveEvents, buildLiveAlertPayload } = alerts;

describe('détection des événements en direct', () => {
  const pre = { status: 'scheduled', home_score: null, away_score: null, live_period: null };

  it('signale le coup d’envoi', () => {
    const events = detectLiveEvents(pre, { status: 'live', home_score: 0, away_score: 0, live_period: '1st_half' });
    assert.deepEqual(events.map(e => e.type), ['kickoff']);
  });

  it('signale un but avec une clé propre au score', () => {
    const events = detectLiveEvents(
      { status: 'live', home_score: 0, away_score: 0, live_period: '1st_half' },
      { status: 'live', home_score: 1, away_score: 0, live_period: '1st_half' }
    );
    assert.deepEqual(events, [{ type: 'goal', key: 'goal_1_0', side: 'home' }]);
  });

  it('ignore un but annulé et une simple minute qui avance', () => {
    assert.deepEqual(detectLiveEvents(
      { status: 'live', home_score: 1, away_score: 0 },
      { status: 'live', home_score: 0, away_score: 0 }
    ), []);
    assert.deepEqual(detectLiveEvents(
      { status: 'live', home_score: 1, away_score: 0, live_minute: 20 },
      { status: 'live', home_score: 1, away_score: 0, live_minute: 21 }
    ), []);
  });

  it('signale la mi-temps une seule fois', () => {
    const live = { status: 'live', home_score: 1, away_score: 0, live_period: '1st_half' };
    const ht = { ...live, live_period: 'halftime' };
    assert.deepEqual(detectLiveEvents(live, ht).map(e => e.type), ['halftime']);
    assert.deepEqual(detectLiveEvents(ht, ht), []);
  });

  it('signale la fin sans doubler le dernier but', () => {
    const events = detectLiveEvents(
      { status: 'live', home_score: 1, away_score: 0 },
      { status: 'finished', home_score: 2, away_score: 0 }
    );
    assert.deepEqual(events.map(e => e.type), ['end']);
  });

  it('ne signale rien pour un match reporté ou déjà terminé', () => {
    assert.deepEqual(detectLiveEvents(pre, { status: 'postponed' }), []);
    assert.deepEqual(detectLiveEvents(
      { status: 'finished', home_score: 1, away_score: 0 },
      { status: 'finished', home_score: 1, away_score: 1 }
    ), []);
  });
});

describe('message des alertes', () => {
  const match = {
    id: 7, competition_id: 1, home_team_name: 'Paris SG', away_team_name: 'Marseille',
    home_score: 1, away_score: 0, live_minute: 34, home_bsd_team_id: 114, away_bsd_team_id: 98,
  };

  it('annonce le but, la minute et l’état du prono', () => {
    const payload = buildLiveAlertPayload(match, { type: 'goal', side: 'home', scorer: { player: 'Barcola', label: "34'", kind: 'regular' } }, {
      group_id: 3, prono: { home_score: 2, away_score: 1 },
    });
    assert.equal(payload.title, 'PSG 1–0 OM');
    assert.equal(payload.body, "⚽ Barcola 34' · prono 2–1 jouable");
    assert.match(payload.icon, /team\/114\//);
    assert.equal(payload.tag, 'live-7');
    assert.equal(payload.renotify, true);
    assert.match(payload.url, /group=3/);
  });

  it('annonce les points à la fin', () => {
    const payload = buildLiveAlertPayload({ ...match, home_score: 2, away_score: 1 }, { type: 'end' }, {
      group_id: 3, prono: { home_score: 2, away_score: 1, points: 3 },
    });
    assert.equal(payload.title, 'PSG 2–1 OM');
    assert.equal(payload.body, 'Fin · +3 pts · Score exact 🎯');
    assert.deepEqual(payload.actions.map(a => a.title), ['Voir le match', 'Classement']);
    assert.match(payload.actions[1].url, /screen=standings&group=3/);
  });

  it('ne dit plus « encore jouable » une fois le match fini', () => {
    const payload = buildLiveAlertPayload(match, { type: 'end' }, { prono: { home_score: 3, away_score: 1, points: 1 } });
    assert.equal(payload.body, 'Fin · +1 pt');
  });

  it('nomme l’équipe qui marque sans prono ni buteur connu', () => {
    assert.equal(buildLiveAlertPayload(match, { type: 'goal', side: 'home' }).body, "⚽ Paris SG 34'");
  });

  it('ne cite le buteur que si les incidents sont à jour du score', () => {
    const scorer = { side: 'home', player: 'Barcola' };
    assert.deepEqual(alerts.scorersIfComplete([scorer], match), [scorer]);
    assert.equal(alerts.scorersIfComplete([], match), null);
    assert.equal(alerts.scorersIfComplete([scorer], { ...match, home_score: 2 }), null);
    assert.equal(alerts.scorerForGoal([scorer], 'home'), scorer);
    assert.equal(alerts.scorerForGoal([scorer], 'away'), null);
    assert.equal(alerts.scorerForGoal(null, 'home'), null);
  });
});

describe('suivi des matchs', () => {
  let db;
  let user;
  let other;
  let group;
  let matchA;
  let matchB;

  before(async () => {
    mkdirSync(join(root, 'data'), { recursive: true });
    if (existsSync(dbFile)) unlinkSync(dbFile);
    db = await import('../server/db/connection.js');
    await db.migrate();
    const { seedCompetitions } = await import('../server/db/seed.js');
    await seedCompetitions();
    const comp = await db.get("SELECT id FROM competitions WHERE code = 'L1'");

    await db.run(
      `INSERT INTO users (username, password_hash, display_name)
       VALUES ('follow-a', 'x', 'A'), ('follow-b', 'x', 'B')`
    );
    user = await db.get("SELECT id FROM users WHERE username = 'follow-a'");
    other = await db.get("SELECT id FROM users WHERE username = 'follow-b'");
    await db.run("INSERT INTO groups (name, invite_code, admin_id) VALUES ('suivi', 'FOLW01', ?)", [user.id]);
    group = await db.get("SELECT id FROM groups WHERE invite_code = 'FOLW01'");
    await db.run('INSERT INTO group_competitions (group_id, competition_id) VALUES (?, ?)', [group.id, comp.id]);
    await db.run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?), (?, ?)', [group.id, user.id, group.id, other.id]);

    const kickoff = new Date(Date.now() + 3600_000).toISOString();
    await db.run(
      `INSERT INTO matches (bsd_event_id, competition_id, home_team_name, away_team_name, home_bsd_team_id, away_bsd_team_id,
         status, matchday, kickoff_at, season)
       VALUES (-7001, ?, 'Paris SG', 'Marseille', 501, 502, 'scheduled', 17, ?, '2026-2027'),
              (-7002, ?, 'Lens', 'Nice', 777, 778, 'scheduled', 17, ?, '2026-2027')`,
      [comp.id, kickoff, comp.id, kickoff]
    );
    matchA = (await db.get('SELECT id FROM matches WHERE bsd_event_id = -7001')).id;
    matchB = (await db.get('SELECT id FROM matches WHERE bsd_event_id = -7002')).id;
    await db.run(
      'INSERT INTO predictions (user_id, group_id, match_id, home_score, away_score) VALUES (?, ?, ?, 2, 0)',
      [user.id, group.id, matchB]
    );
  });

  after(async () => {
    await db?.closeDb();
  });

  it('aucun match suivi par défaut, même pronostiqué', async () => {
    const followed = await alerts.getFollowedMatchIds(user.id, [matchA, matchB]);
    assert.equal(followed.size, 0);
    assert.deepEqual(await alerts.findLiveAlertTargets(matchB), []);
  });

  it('suit tous les matchs d’une équipe suivie', async () => {
    await alerts.setTeamFollow(user.id, 501, 'Paris SG', true);
    assert.deepEqual(await alerts.listFollowedTeams(user.id), [{ teamId: 501, name: 'Paris SG' }]);
    const followed = await alerts.getFollowedMatchIds(user.id, [matchA, matchB]);
    assert.deepEqual([...followed], [matchA]);
    const targets = await alerts.findLiveAlertTargets(matchA);
    assert.deepEqual(targets.map(t => t.user_id), [user.id]);
    assert.equal(targets[0].group_id, group.id);
    assert.deepEqual(targets[0].events, ['goal', 'halftime', 'end']);
    const listed = await alerts.listFollowedMatches(user.id);
    assert.deepEqual(listed.map(f => [f.matchId, f.viaTeam]), [[matchA, true]]);
  });

  it('décoche un match de l’équipe suivie et coche un autre match', async () => {
    await alerts.setMatchFollow(user.id, matchA, false);
    await alerts.setMatchFollow(user.id, matchB, true);
    const followed = await alerts.getFollowedMatchIds(user.id, [matchA, matchB]);
    assert.deepEqual([...followed], [matchB]);
    assert.equal((await alerts.findLiveAlertTargets(matchB))[0]?.prono?.home_score, 2);
    const listed = await alerts.listFollowedMatches(user.id);
    assert.deepEqual(listed.map(f => [f.matchId, f.viaTeam]), [[matchB, false]]);

    // Retour au suivi par équipe pour la suite.
    await alerts.setMatchFollow(user.id, matchA, true);
  });

  it('ne suit plus l’équipe retirée', async () => {
    await alerts.setTeamFollow(user.id, 777, 'Lens', true);
    await alerts.setTeamFollow(user.id, 777, '', false);
    assert.deepEqual((await alerts.listFollowedTeams(user.id)).map(t => t.teamId), [501]);
  });

  it('n’envoie chaque événement qu’une fois et respecte les événements choisis', async () => {
    const goal = [{ type: 'goal', key: 'goal_1_0' }];
    await db.run("UPDATE matches SET status = 'live', home_score = 1, away_score = 0 WHERE id = ?", [matchA]);

    const first = await alerts.sendLiveAlerts(matchA, goal);
    assert.equal(first.targets, 1);
    assert.equal(first.results.length, 1, 'alerte tentée une fois');
    const second = await alerts.sendLiveAlerts(matchA, goal);
    assert.equal(second.results.length, 0, 'déjà envoyée');

    await db.run("UPDATE users SET notify_live_events = 'end' WHERE id = ?", [user.id]);
    const ht = await alerts.sendLiveAlerts(matchA, [{ type: 'halftime', key: 'halftime' }]);
    assert.equal(ht.results.length, 0, 'mi-temps non choisie');
  });
});
