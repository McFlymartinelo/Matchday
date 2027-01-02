import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { migrate, run, get, all, closeDb } from '../server/db/connection.js';
import {
  seedTestReminderMatch,
  findPendingReminderTargets,
  findMorningReminderTargets,
  getParisCalendarDay,
  cleanupTestReminderMatch,
  sendPredictionReminders,
  getNotificationPreferences,
  setNotificationPreferences,
  setGroupReminders,
  findUpcomingReminders,
  buildReminderPayload,
  buildMorningReminderPayload,
} from '../server/services/notifications.js';
import { createFixtureDb } from './helpers/fixtureDb.js';

await createFixtureDb('test-notifications');

describe('notifications — rappel pronostic 1h', () => {
  before(async () => {
    await migrate();
    await cleanupTestReminderMatch(-888002);
  });

  after(async () => {
    await cleanupTestReminderMatch(-888002);
    await closeDb();
  });

  it('détecte un match dans 60 min sans pronostic', async () => {
    const fixture = await get(
      `SELECT u.id AS user_id, gm.group_id
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       LIMIT 1`
    );
    assert.ok(fixture, 'utilisateur avec groupe requis');

    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      minutes: 60,
      bsdEventId: -888002,
      home: 'Test FC',
      away: 'Demo United',
    });

    const targets = await findPendingReminderTargets({
      userId: fixture.user_id,
      minutes: 60,
      windowMinutes: 10,
    });

    assert.ok(targets.some(t => t.match_id === seeded.matchId));
    assert.equal(targets.find(t => t.match_id === seeded.matchId)?.home_team_name, 'Test FC');
  });

  it('ignore un match déjà pronostiqué', async () => {
    const fixture = await get(
      `SELECT u.id AS user_id, gm.group_id
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       LIMIT 1`
    );
    assert.ok(fixture, 'utilisateur avec groupe requis');

    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      minutes: 60,
      bsdEventId: -888002,
    });

    await run(
      `INSERT INTO predictions (user_id, group_id, match_id, home_score, away_score)
       VALUES (?, ?, ?, 1, 0)`,
      [fixture.user_id, seeded.groupId, seeded.matchId]
    );

    const targets = await findPendingReminderTargets({
      userId: fixture.user_id,
      groupId: seeded.groupId,
      minutes: 60,
      windowMinutes: 10,
      matchId: seeded.matchId,
    });

    assert.equal(targets.length, 0);
  });

  it('ne marque pas le rappel comme envoyé si le push est ignoré (VAPID absent)', async () => {
    const fixture = await get(
      `SELECT u.id AS user_id, gm.group_id
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       LIMIT 1`
    );
    assert.ok(fixture, 'utilisateur avec groupe requis');

    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      minutes: 60,
      bsdEventId: -888002,
    });

    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    const result = await sendPredictionReminders({
      userId: fixture.user_id,
      matchId: seeded.matchId,
      minutes: 60,
      windowMinutes: 10,
    });

    assert.ok(result.count >= 1);
    assert.ok(result.results.every(row => row.push?.skipped === true));

    const logged = await get(
      `SELECT id FROM notification_log WHERE user_id = ? AND match_id = ? AND type = 'prono_reminder'`,
      [fixture.user_id, seeded.matchId]
    );
    assert.equal(logged, null);
  });
});

describe('notifications — rappel matin', () => {
  before(async () => {
    await migrate();
    await cleanupTestReminderMatch(-888003);
  });

  after(async () => {
    await cleanupTestReminderMatch(-888003);
  });

  it('détecte les matchs du jour sans pronostic', async () => {
    const fixture = await get(
      `SELECT u.id AS user_id, gm.group_id
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       LIMIT 1`
    );
    assert.ok(fixture, 'utilisateur avec groupe requis');

    await cleanupTestReminderMatch(-888003);

    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      minutes: 300,
      bsdEventId: -888003,
      home: 'Matin FC',
      away: 'Aurore United',
    });

    const todayParis = getParisCalendarDay(new Date(seeded.kickoff));
    const targets = await findMorningReminderTargets({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      day: todayParis,
      skipDedup: true,
    });

    assert.ok(targets.some(t => t.match_ids?.includes(seeded.matchId)));
    assert.ok(targets.find(t => t.group_id === fixture.group_id)?.pendingCount >= 1);
  });

  it('n\'envoie qu\'une fois le rappel matin par groupe', async () => {
    const fixture = await get(
      `SELECT u.id AS user_id, gm.group_id
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       LIMIT 1`
    );
    assert.ok(fixture);

    await cleanupTestReminderMatch(-888003);

    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      minutes: 300,
      bsdEventId: -888003,
    });

    // On aligne explicitement l'horodatage sur le jour Paris du match : le
    // test ne doit pas devenir flaky quand « maintenant + 5 h » change de jour.
    await run(
      `INSERT INTO notification_log (user_id, match_id, type, sent_at)
       VALUES (?, ?, 'prono_morning', ?)`,
      [fixture.user_id, seeded.matchId, seeded.kickoff]
    );

    const targets = await findMorningReminderTargets({
      userId: fixture.user_id,
      groupId: fixture.group_id,
      day: getParisCalendarDay(new Date(seeded.kickoff)),
    });

    assert.equal(targets.length, 0);
  });
});

describe('notifications — préférences et textes', () => {
  let fixture;
  let saved;

  before(async () => {
    await migrate();
    await cleanupTestReminderMatch(-888004);
    fixture = await get(
      `SELECT u.id AS user_id, gm.group_id
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       LIMIT 1`
    );
    saved = await getNotificationPreferences(fixture.user_id);
  });

  after(async () => {
    await setNotificationPreferences(fixture.user_id, saved);
    await cleanupTestReminderMatch(-888004);
  });

  it('active les deux rappels par défaut et enregistre un choix partiel', async () => {
    await setNotificationPreferences(fixture.user_id, { morning: true, before: true });
    const next = await setNotificationPreferences(fixture.user_id, { morning: false });
    assert.equal(next.morning, false);
    assert.equal(next.before, true);
    const stored = await getNotificationPreferences(fixture.user_id);
    assert.equal(stored.morning, false);
    assert.equal(stored.before, true);
  });

  it('alertes en direct : buts, mi-temps et fin par défaut', async () => {
    await run(
      'UPDATE users SET notify_live_events = ? WHERE id = ?',
      ['goal,halftime,end', fixture.user_id]
    );
    const prefs = await getNotificationPreferences(fixture.user_id);
    assert.deepEqual(prefs.liveEvents, ['goal', 'halftime', 'end']);

    const next = await setNotificationPreferences(fixture.user_id, { liveEvents: ['end', 'kickoff'] });
    assert.deepEqual(next.liveEvents, ['kickoff', 'end']);

    // Une liste invalide est ignorée : la valeur précédente reste.
    const kept = await setNotificationPreferences(fixture.user_id, { liveEvents: ['carton'] });
    assert.deepEqual(kept.liveEvents, ['kickoff', 'end']);
  });

  it('n\'envoie pas le rappel 1 h quand il est désactivé', async () => {
    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id, groupId: fixture.group_id, minutes: 60, bsdEventId: -888004,
    });
    const query = { userId: fixture.user_id, matchId: seeded.matchId, minutes: 60, windowMinutes: 10 };

    await setNotificationPreferences(fixture.user_id, { before: true });
    assert.ok((await findPendingReminderTargets(query)).some(t => t.match_id === seeded.matchId));

    await setNotificationPreferences(fixture.user_id, { before: false });
    assert.equal((await findPendingReminderTargets(query)).length, 0);
  });

  it('n\'envoie pas le rappel du matin quand il est désactivé', async () => {
    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id, groupId: fixture.group_id, minutes: 300, bsdEventId: -888004,
    });
    const query = {
      userId: fixture.user_id, groupId: fixture.group_id, skipDedup: true,
      day: getParisCalendarDay(new Date(seeded.kickoff)),
    };

    await setNotificationPreferences(fixture.user_id, { morning: false });
    assert.equal((await findMorningReminderTargets(query)).length, 0);

    await setNotificationPreferences(fixture.user_id, { morning: true });
    assert.ok((await findMorningReminderTargets(query)).some(t => t.match_ids.includes(seeded.matchId)));
  });

  it('liste le prochain rappel avant-match et le retire quand c\'est en pause', async () => {
    const seeded = await seedTestReminderMatch({
      userId: fixture.user_id, groupId: fixture.group_id, minutes: 180, bsdEventId: -888004,
    });

    await setNotificationPreferences(fixture.user_id, { before: true, morning: false });
    const items = await findUpcomingReminders(fixture.user_id, seeded.groupId, { limit: 50 });
    assert.ok(items.some(i => i.kind === 'before' && i.matchIds.includes(seeded.matchId)));

    await setNotificationPreferences(fixture.user_id, { before: false, morning: false });
    assert.deepEqual(await findUpcomingReminders(fixture.user_id, seeded.groupId), []);
  });

  it('met le temps restant et l\'heure du coup d\'envoi dans le push', () => {
    const payload = buildReminderPayload({
      kickoff_at: new Date(Date.now() + 60 * 60000).toISOString(),
      home_team_name: 'PSG', away_team_name: 'OM', group_name: 'Les potes',
      match_id: 1, group_id: 2, competition_id: 3,
    });
    assert.equal(payload.title, 'PSG – OM');
    assert.equal(payload.body, 'Dans 1 h · prono manquant · Les potes');
    assert.deepEqual(payload.actions.map(a => a.title), ['Pronostiquer']);

    const morning = buildMorningReminderPayload({
      pendingCount: 3, kickoff_at: new Date().toISOString(),
      home_team_name: 'Lens', away_team_name: 'Lille', group_name: 'Les potes', group_id: 2,
    });
    assert.equal(morning.title, '3 pronos à faire');
    assert.match(morning.body, /^Premier à \d{2}:\d{2} : Lens – Lille\. Les potes$/);
  });
});

describe('notifications — groupes à notifier', () => {
  const EVENT_ID = -888005;
  let userId;
  let groupId;
  let otherGroupId;

  before(async () => {
    await migrate();
    await cleanupTestReminderMatch(EVENT_ID);
    ({ user_id: userId, group_id: groupId } = await get('SELECT user_id, group_id FROM group_members LIMIT 1'));
    const other = await run(
      "INSERT INTO groups (name, invite_code, admin_id) VALUES ('Autre groupe', 'TEST02', ?)",
      [userId]
    );
    otherGroupId = Number(other.lastInsertRowid);
    await run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [otherGroupId, userId]);
    await run('INSERT INTO group_competitions (group_id, competition_id) SELECT ?, id FROM competitions', [otherGroupId]);
    await setNotificationPreferences(userId, { morning: true, before: true });
  });

  after(async () => {
    await cleanupTestReminderMatch(EVENT_ID);
    await run('DELETE FROM group_competitions WHERE group_id = ?', [otherGroupId]);
    await run('DELETE FROM group_members WHERE group_id = ?', [otherGroupId]);
    await run('DELETE FROM groups WHERE id = ?', [otherGroupId]);
  });

  it('active tous les groupes par défaut', async () => {
    const { groups } = await getNotificationPreferences(userId);
    assert.deepEqual(groups, [
      { id: otherGroupId, name: 'Autre groupe', enabled: true },
      { id: groupId, name: 'Groupe test', enabled: true },
    ]);
  });

  it('ne rappelle plus rien pour un groupe coupé, mais continue pour les autres', async () => {
    const seeded = await seedTestReminderMatch({ userId, groupId, minutes: 60, bsdEventId: EVENT_ID });
    const hour = async () => (await findPendingReminderTargets({
      userId, matchId: seeded.matchId, minutes: 60, windowMinutes: 10,
    })).map(t => t.group_id).sort((a, b) => a - b);
    const morning = async () => (await findMorningReminderTargets({
      userId, skipDedup: true, day: getParisCalendarDay(new Date(seeded.kickoff)),
    })).filter(t => t.match_ids.includes(seeded.matchId)).map(t => t.group_id).sort((a, b) => a - b);

    assert.deepEqual(await hour(), [groupId, otherGroupId]);
    assert.deepEqual(await morning(), [groupId, otherGroupId]);

    await setGroupReminders(userId, groupId, false);
    assert.deepEqual(await hour(), [otherGroupId]);
    assert.deepEqual(await morning(), [otherGroupId]);

    await setGroupReminders(userId, groupId, true);
    assert.deepEqual(await hour(), [groupId, otherGroupId]);
  });

  it('n\'annonce aucun prochain rappel pour un groupe coupé', async () => {
    await seedTestReminderMatch({ userId, groupId, minutes: 180, bsdEventId: EVENT_ID });
    await setGroupReminders(userId, groupId, false);
    assert.deepEqual(await findUpcomingReminders(userId, groupId), []);
    assert.ok((await findUpcomingReminders(userId, otherGroupId)).length > 0);
    await setGroupReminders(userId, groupId, true);
  });

  it('ne touche ni aux autres joueurs, ni aux groupes dont on n\'est pas membre', async () => {
    const other = await run("INSERT INTO users (username, password_hash, display_name) VALUES ('autre-joueur', 'x', 'Autre')");
    const otherUserId = Number(other.lastInsertRowid);
    await run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [groupId, otherUserId]);

    assert.equal(await setGroupReminders(userId, groupId, false), true);
    assert.equal((await getNotificationPreferences(otherUserId)).groups[0].enabled, true);
    assert.equal(await setGroupReminders(otherUserId, otherGroupId, false), false);
    assert.equal((await all('SELECT 1 FROM group_members WHERE group_id = ?', [otherGroupId])).length, 1);

    await setGroupReminders(userId, groupId, true);
    await run('DELETE FROM group_members WHERE user_id = ?', [otherUserId]);
    await run('DELETE FROM users WHERE id = ?', [otherUserId]);
  });
});
