import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.TEST_DB_PATH = 'data/test-live-scores.db';
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = join(root, process.env.TEST_DB_PATH);

let liveEvents = [];
let eventDetails = {};
const server = http.createServer((req, res) => {
  if (req.url?.startsWith('/api/v2/events/live/')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ count: liveEvents.length, events: liveEvents }));
    return;
  }
  const detail = eventDetails[req.url?.match(/^\/api\/v2\/events\/(\d+)\/$/)?.[1]];
  if (detail) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(detail));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ detail: 'not found' }));
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
process.env.BSD_BASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.BSD_API_TOKEN = 'test-token';

const bsd = await import('../server/services/bsd.js');
const { applyVenueOverride } = await import('../server/lib/matchOverrides.js');
const liveScores = await import('../server/services/liveScores.js');

describe('normalisation des champs live BSD', () => {
  it('extrait minute, période et score à la pause', () => {
    const norm = bsd.normalizeEvent({
      id: 1,
      home_team: 'Paris SG',
      away_team: 'Marseille',
      event_date: '2026-12-19T20:00:00Z',
      status: 'inprogress',
      period: '2nd_half',
      current_minute: 67,
      home_score: 2,
      away_score: 1,
      home_score_ht: 1,
      away_score_ht: 1,
    }, 3);
    assert.equal(norm.status, 'live');
    assert.equal(norm.live_minute, 67);
    assert.equal(norm.live_period, '2nd_half');
    assert.equal(norm.home_score_ht, 1);
    assert.equal(norm.away_score_ht, 1);
  });

  it('normalise les statuts live et les valeurs absentes', () => {
    for (const status of ['inprogress', 'live', 'halftime', 'extra_time', 'penalties']) {
      const norm = bsd.normalizeEvent({
        id: 2, home_team: 'Lyon', away_team: 'Lille', event_date: '2026-12-19T20:00:00Z', status,
      }, 3);
      assert.equal(norm.status, 'live');
    }
    assert.deepEqual(bsd.normalizeLiveFields({}), {
      live_minute: null,
      live_period: null,
      home_score_ht: null,
      away_score_ht: null,
    });
    assert.equal(bsd.normalizeLiveFields({ home_score_ht: 0, away_score_ht: 0 }).home_score_ht, 0);
    assert.equal(bsd.normalizeLiveFields({ current_minute: '45' }).live_minute, 45);
  });

  it('permute aussi les scores de mi-temps avec le terrain', () => {
    const out = applyVenueOverride({
      home_team_name: 'Paris SG',
      away_team_name: 'Stade Rennais',
      matchday: 1,
      kickoff_at: '2026-08-23T18:45:00.000Z',
      home_score: 2,
      away_score: 1,
      home_score_ht: 1,
      away_score_ht: 0,
      live_minute: 67,
    });
    assert.equal(out.home_score, 1);
    assert.equal(out.away_score, 2);
    assert.equal(out.home_score_ht, 0);
    assert.equal(out.away_score_ht, 1);
    assert.equal(out.live_minute, 67);
  });
});

describe('snapshot live superposé à la liste des matchs', () => {
  it('normalise les événements live et ignore les identifiants absents', () => {
    const snapshot = liveScores.normalizeLiveSnapshot({
      events: [
        {
          id: 215684, home_team: 'FC Barcelona', away_team: 'Real Sociedad',
          event_date: '2026-12-19T20:00:00Z', status: 'inprogress', period: '2nd_half',
          current_minute: 88, home_score: 3, away_score: 0, home_score_ht: 2, away_score_ht: 0,
        },
        { id: 215685, home_team: 'Lyon', away_team: 'Lille', status: 'finished', home_score: 1, away_score: 1 },
        { home_team: 'Sans id' },
      ],
    });
    assert.equal(snapshot.size, 2);
    const live = snapshot.get(215684);
    assert.equal(live.status, 'live');
    assert.equal(live.home_score, 3);
    assert.equal(live.away_score, 0);
    assert.equal(live.live_minute, 88);
    assert.equal(live.live_period, '2nd_half');
    assert.equal(live.home_score_ht, 2);
    assert.equal(live.away_score_ht, 0);
    assert.equal(snapshot.get(215685).status, 'finished');
  });

  it('superpose le direct aux lignes en base sans toucher aux autres matchs', async () => {
    liveEvents = [{
      id: 990001, home_team: 'Paris SG', away_team: 'Marseille',
      event_date: '2026-12-19T20:00:00Z', status: 'inprogress', period: '2nd_half',
      current_minute: 67, home_score: 2, away_score: 1, home_score_ht: 1, away_score_ht: 1,
    }];
    liveScores.clearLiveSnapshotCache();
    const other = { id: 12, bsd_event_id: 123456, status: 'scheduled', home_score: null, away_score: null };
    const rows = [
      { id: 11, bsd_event_id: 990001, status: 'scheduled', home_score: null, away_score: null, live_period: null },
      other,
    ];
    const out = await liveScores.overlayLiveMatches(rows);
    assert.equal(out[0].status, 'live');
    assert.equal(out[0].home_score, 2);
    assert.equal(out[0].away_score, 1);
    assert.equal(out[0].live_minute, 67);
    assert.equal(out[0].live_period, '2nd_half');
    assert.equal(out[1], other);
  });

  it('termine un match resté en direct en base et sorti du flux', async () => {
    liveEvents = [];
    eventDetails = {
      990010: {
        id: 990010, home_team: 'FC Barcelona', away_team: 'Real Sociedad',
        event_date: '2026-12-19T20:00:00Z', status: 'finished', period: 'FT',
        home_score: 3, away_score: 0, home_score_ht: 2, away_score_ht: 0,
      },
    };
    liveScores.clearLiveSnapshotCache();
    const [out] = await liveScores.overlayLiveMatches([{
      id: 20, bsd_event_id: 990010, status: 'live', live_minute: 91,
      home_score: 3, away_score: 0, kickoff_at: '2026-12-19T20:00:00Z',
    }]);
    assert.equal(out.status, 'finished');
    assert.equal(out.live_minute, null);
    assert.equal(out.home_score, 3);
  });
});

describe('syncLiveScores', () => {
  const EVENT_LIVE = 990001;
  const EVENT_HALF = 990002;
  const EVENT_FINISH = 990003;
  let comp;
  let syncLiveScores;
  let db;

  before(async () => {
    mkdirSync(join(root, 'data'), { recursive: true });
    if (existsSync(dbFile)) unlinkSync(dbFile);
    db = await import('../server/db/connection.js');
    await db.migrate();
    const { seedCompetitions } = await import('../server/db/seed.js');
    await seedCompetitions();
    comp = await db.get("SELECT id FROM competitions WHERE code = 'L1'");
    ({ syncLiveScores } = await import('../server/services/sync.js'));

    await db.run(
      `INSERT INTO matches (bsd_event_id, competition_id, home_team_name, away_team_name,
         home_score, away_score, status, matchday, kickoff_at, season)
       VALUES (?, ?, 'Paris SG', 'Marseille', NULL, NULL, 'scheduled', 14, '2026-12-19T20:00:00Z', '2026-2027'),
              (?, ?, 'Lyon', 'Lille', NULL, NULL, 'scheduled', 14, '2026-12-19T20:00:00Z', '2026-2027'),
              (?, ?, 'Monaco', 'Rennes', NULL, NULL, 'scheduled', 14, '2026-12-19T17:00:00Z', '2026-2027')`,
      [EVENT_LIVE, comp.id, EVENT_HALF, comp.id, EVENT_FINISH, comp.id]
    );
  });

  after(async () => {
    await db?.closeDb();
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  });

  it('met à jour score, minute, période et mi-temps sans réécrire les lignes inchangées', async () => {
    liveEvents = [
      {
        id: EVENT_LIVE, home_team: 'Paris SG', away_team: 'Marseille',
        event_date: '2026-12-19T20:00:00Z', status: 'inprogress', period: '2nd_half',
        current_minute: 67, home_score: 2, away_score: 1, home_score_ht: 1, away_score_ht: 1,
      },
      {
        id: EVENT_HALF, home_team: 'Lyon', away_team: 'Lille',
        event_date: '2026-12-19T20:00:00Z', status: 'inprogress', period: 'halftime',
        current_minute: 45, home_score: 0, away_score: 0, home_score_ht: 0, away_score_ht: 0,
      },
    ];

    const first = await syncLiveScores();
    assert.equal(first, 2);

    const live = await db.get('SELECT * FROM matches WHERE bsd_event_id = ?', [EVENT_LIVE]);
    assert.equal(live.status, 'live');
    assert.equal(live.home_score, 2);
    assert.equal(live.away_score, 1);
    assert.equal(live.live_minute, 67);
    assert.equal(live.live_period, '2nd_half');
    assert.equal(live.home_score_ht, 1);
    assert.equal(live.away_score_ht, 1);

    const half = await db.get('SELECT * FROM matches WHERE bsd_event_id = ?', [EVENT_HALF]);
    assert.equal(half.live_period, 'halftime');
    assert.equal(half.live_minute, 45);

    assert.equal(await syncLiveScores(), 0);
  });

  it('actualise un score en cours puis recalcule les points à la fin du match', async () => {
    await db.run(
      `INSERT INTO users (username, password_hash, display_name) VALUES ('live-user', 'x', 'Live User')`
    );
    const user = await db.get("SELECT id FROM users WHERE username = 'live-user'");
    await db.run(
      "INSERT INTO groups (name, invite_code, admin_id) VALUES ('live-test', 'LIVE01', ?)",
      [user.id]
    );
    const group = await db.get("SELECT id FROM groups WHERE invite_code = 'LIVE01'");
    await db.run(
      'INSERT INTO group_competitions (group_id, competition_id) VALUES (?, ?)',
      [group.id, comp.id]
    );
    const match = await db.get('SELECT id FROM matches WHERE bsd_event_id = ?', [EVENT_FINISH]);
    await db.run(
      `INSERT INTO predictions (user_id, group_id, match_id, home_score, away_score)
       VALUES (?, ?, ?, 3, 1)`,
      [user.id, group.id, match.id]
    );

    liveEvents = [{
      id: EVENT_FINISH, home_team: 'Monaco', away_team: 'Rennes',
      event_date: '2026-12-19T17:00:00Z', status: 'inprogress', period: '2nd_half',
      current_minute: 88, home_score: 3, away_score: 1, home_score_ht: 2, away_score_ht: 0,
    }];
    assert.equal(await syncLiveScores(), 1);
    let pred = await db.get('SELECT points FROM predictions WHERE match_id = ?', [match.id]);
    assert.equal(pred.points, null);

    liveEvents = [{
      id: EVENT_LIVE, home_team: 'Paris SG', away_team: 'Marseille',
      event_date: '2026-12-19T20:00:00Z', status: 'inprogress', period: '2nd_half',
      current_minute: 68, home_score: 3, away_score: 1, home_score_ht: 1, away_score_ht: 1,
    }, {
      id: EVENT_FINISH, home_team: 'Monaco', away_team: 'Rennes',
      event_date: '2026-12-19T17:00:00Z', status: 'finished', period: 'FT',
      current_minute: null, home_score: 3, away_score: 1, home_score_ht: 2, away_score_ht: 0,
    }];
    assert.equal(await syncLiveScores(), 2);

    const finished = await db.get('SELECT * FROM matches WHERE bsd_event_id = ?', [EVENT_FINISH]);
    assert.equal(finished.status, 'finished');
    assert.equal(finished.live_minute, null);
    assert.equal(finished.live_period, 'FT');
    assert.equal(finished.home_score, 3);
    assert.equal(finished.away_score, 1);

    pred = await db.get('SELECT points, points_detail FROM predictions WHERE match_id = ?', [match.id]);
    assert.equal(pred.points, 3);
    assert.equal(pred.points_detail, 'exact');

    const updatedLive = await db.get('SELECT * FROM matches WHERE bsd_event_id = ?', [EVENT_LIVE]);
    assert.equal(updatedLive.live_minute, 68);
    assert.equal(updatedLive.home_score, 3);
  });

  it('enregistre le score final d’un match disparu du flux live', async () => {
    liveEvents = [];
    eventDetails = {
      [EVENT_LIVE]: {
        id: EVENT_LIVE, home_team: 'Paris SG', away_team: 'Marseille',
        event_date: '2026-12-19T20:00:00Z', status: 'finished', period: 'FT',
        home_score: 4, away_score: 1, home_score_ht: 1, away_score_ht: 1,
      },
    };
    liveScores.clearLiveSnapshotCache();
    assert.equal(await syncLiveScores(), 1);
    const row = await db.get('SELECT * FROM matches WHERE bsd_event_id = ?', [EVENT_LIVE]);
    assert.equal(row.status, 'finished');
    assert.equal(row.home_score, 4);
    assert.equal(row.live_minute, null);
  });
});
