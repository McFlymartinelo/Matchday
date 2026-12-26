import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

process.env.NODE_ENV = 'test';
process.env.TEST_DB_PATH = 'data/test-migrations.db';
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

const { migrate, all, closeDb, MIGRATIONS } = await import('../server/db/connection.js');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = join(root, process.env.TEST_DB_PATH);

describe('migrations versionnées', () => {
  before(() => {
    mkdirSync(join(root, 'data'), { recursive: true });
    if (existsSync(dbFile)) unlinkSync(dbFile);
  });

  after(async () => {
    await closeDb();
  });

  it('trace chaque migration une seule fois, même après plusieurs démarrages', async () => {
    await migrate();
    await migrate();
    const rows = await all('SELECT version, name FROM schema_migrations ORDER BY version');
    assert.deepEqual(
      rows.map(r => Number(r.version)),
      MIGRATIONS.map(m => m.version)
    );
  });

  it('numérote les migrations de façon unique et croissante', () => {
    const versions = MIGRATIONS.map(m => m.version);
    assert.deepEqual(versions, [...versions].sort((a, b) => a - b));
    assert.equal(new Set(versions).size, versions.length);
  });

  it('applique les colonnes ajoutées par les migrations', async () => {
    const userCols = (await all('PRAGMA table_info(users)')).map(c => c.name);
    assert.ok(userCols.includes('email'));
    assert.ok(userCols.includes('email_verified'));
    assert.ok(userCols.includes('news_sources_off'));
    const matchCols = (await all('PRAGMA table_info(matches)')).map(c => c.name);
    assert.ok(matchCols.includes('round_name'));
    assert.ok(matchCols.includes('live_minute'));
    assert.ok(matchCols.includes('live_period'));
    assert.ok(matchCols.includes('home_score_ht'));
    assert.ok(matchCols.includes('away_score_ht'));
  });
});
