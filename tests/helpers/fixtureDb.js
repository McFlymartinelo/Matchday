import { existsSync, mkdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { migrate, run } from '../../server/db/connection.js';
import { seedCompetitions } from '../../server/db/seed.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Base SQLite neuve dans data/, avec un joueur dans un groupe qui suit tous les
 * championnats. À appeler avant tout accès à la base : TEST_DB_PATH est prioritaire
 * sur TURSO_DATABASE_URL, les tests n'atteignent donc jamais la base distante.
 */
export async function createFixtureDb(name) {
  process.env.TEST_DB_PATH = `data/${name}.db`;
  mkdirSync(join(root, 'data'), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    const file = join(root, `${process.env.TEST_DB_PATH}${suffix}`);
    if (existsSync(file)) unlinkSync(file);
  }

  await migrate();
  await seedCompetitions();
  const user = await run("INSERT INTO users (username, password_hash, display_name) VALUES ('test-user', 'x', 'Test')");
  const userId = Number(user.lastInsertRowid);
  const group = await run("INSERT INTO groups (name, invite_code, admin_id) VALUES ('Groupe test', 'TEST01', ?)", [userId]);
  const groupId = Number(group.lastInsertRowid);
  await run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [groupId, userId]);
  await run('INSERT INTO group_competitions (group_id, competition_id) SELECT ?, id FROM competitions', [groupId]);
}
