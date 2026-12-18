import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@libsql/client';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
const sourceFile = join(dataDir, 'test-preprod-source.db');
const targetFile = join(dataDir, 'test-preprod-target.db');

function removeDb(base) {
  for (const suffix of ['', '-wal', '-shm', '.new', '.new-wal', '.new-shm']) {
    try {
      unlinkSync(`${base}${suffix}`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
}

function rowsBy(client, sql) {
  return client.execute(sql).then((res) => res.rows);
}

describe('Préproduction — clonage de la base', () => {
  it('copie les tables communes dans une base SQLite locale et ignore email_otps', async () => {
    mkdirSync(dataDir, { recursive: true });
    removeDb(sourceFile);
    removeDb(targetFile);

    const source = createClient({ url: `file:${sourceFile}` });
    try {
      await source.execute(`CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        email TEXT,
        email_verified INTEGER DEFAULT 0,
        avatar TEXT,
        profile_color TEXT,
        is_admin INTEGER DEFAULT 0,
        created_at TEXT
      )`);
      await source.execute(`CREATE TABLE competitions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        nom TEXT NOT NULL,
        pays TEXT NOT NULL,
        couleur TEXT NOT NULL,
        couleur_bg TEXT NOT NULL,
        emoji TEXT
      )`);
      await source.execute(`CREATE TABLE email_otps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        email TEXT NOT NULL,
        purpose TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER DEFAULT 0,
        created_at TEXT
      )`);
      await source.execute({
        sql: 'INSERT INTO users (username, password_hash, display_name, email, email_verified) VALUES (?, ?, ?, ?, ?)',
        args: ['clone_alice', 'hash', 'Alice', 'alice@example.test', 1],
      });
      await source.execute({
        sql: "INSERT INTO competitions (code, nom, pays, couleur, couleur_bg) VALUES ('L1', 'Ligue 1', 'France', '#2D8B57', '#E2F5EA')",
      });
      await source.execute({
        sql: "INSERT INTO email_otps (user_id, email, purpose, code_hash, expires_at) VALUES (1, 'alice@example.test', 'login', 'x', '2099-01-01T00:00:00Z')",
      });
    } finally {
      source.close();
    }

    const env = {
      ...process.env,
      NODE_ENV: 'test',
      TURSO_DATABASE_URL: '',
      TURSO_AUTH_TOKEN: '',
      TEST_DB_PATH: '',
      PREPROD_SOURCE_URL: `file:${sourceFile}`,
      PREPROD_SOURCE_TOKEN: '',
      PREPROD_TARGET_REL: 'data/test-preprod-target.db',
    };
    const output = execFileSync(process.execPath, ['scripts/clone-preprod-db.js'], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    assert.match(output, /Clone préprod terminé/);

    const target = createClient({ url: `file:${targetFile}` });
    try {
      const users = await rowsBy(target, 'SELECT username, email FROM users');
      assert.equal(users.length, 1);
      assert.equal(users[0].username, 'clone_alice');
      assert.equal(users[0].email, 'alice@example.test');

      const comps = await rowsBy(target, 'SELECT code, nom FROM competitions');
      assert.equal(comps.length, 1);
      assert.equal(comps[0].code, 'L1');

      const otps = await rowsBy(target, 'SELECT COUNT(*) AS n FROM email_otps');
      assert.equal(Number(otps[0].n), 0);

      const migrations = await rowsBy(target, 'SELECT COUNT(*) AS n FROM schema_migrations');
      assert.ok(Number(migrations[0].n) >= 1);
    } finally {
      target.close();
    }

    // Sur Windows, libsql garde le handle quelques instants après close() :
    // le nettoyage est opportuniste (data/ est ignoré par git).
    for (const base of [targetFile, `${targetFile}.cloning`, sourceFile]) {
      try {
        removeDb(base);
      } catch { /* handle encore ouvert sur Windows */ }
    }
  });
});
