import 'dotenv/config';
import { createClient } from '@libsql/client';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

let client;
let sqliteConfigured = false;

export function getDb() {
  if (client) return client;

  if (process.env.TEST_DB_PATH) {
    const dataDir = join(__dirname, '../../data');
    mkdirSync(dataDir, { recursive: true });
    const dbFile = join(__dirname, '../..', process.env.TEST_DB_PATH);
    client = createClient({ url: `file:${dbFile}` });
  } else if (process.env.TURSO_DATABASE_URL) {
    client = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  } else {
    const dataDir = join(__dirname, '../../data');
    mkdirSync(dataDir, { recursive: true });
    client = createClient({ url: `file:${join(dataDir, 'matchday.db')}` });
  }
  return client;
}

async function configureSqlite() {
  if (sqliteConfigured || (process.env.TURSO_DATABASE_URL && !process.env.TEST_DB_PATH)) return;
  sqliteConfigured = true;
  const db = getDb();
  await db.execute('PRAGMA journal_mode = WAL');
  await db.execute('PRAGMA busy_timeout = 8000');
  await db.execute('PRAGMA synchronous = NORMAL');
}

function isBusyError(err) {
  return err?.code === 'SQLITE_BUSY' || err?.rawCode === 5;
}

export async function run(sql, params = []) {
  await configureSqlite();
  const db = getDb();
  const maxAttempts = 6;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await db.execute({ sql, args: params });
    } catch (err) {
      if (isBusyError(err) && attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, 150 * attempt));
        continue;
      }
      throw err;
    }
  }
}

export async function get(sql, params = []) {
  const result = await run(sql, params);
  return result.rows[0] ?? null;
}

export async function all(sql, params = []) {
  const result = await run(sql, params);
  return result.rows;
}

/**
 * Migrations versionnées, appliquées une seule fois chacune et tracées dans
 * `schema_migrations`. `schema.sql` reste la base idempotente (CREATE … IF NOT
 * EXISTS) ; toute évolution ultérieure du schéma s'ajoute ICI avec un numéro
 * supérieur. Ne jamais modifier une migration déjà déployée : en ajouter une.
 * Les deux premières reprennent l'ancien code « ensure… » (idempotent), ce
 * qui permet de les appliquer sans risque sur une base existante.
 */
export const MIGRATIONS = [
  { version: 1, name: 'match-user-columns', up: () => ensureMatchColumns() },
  { version: 2, name: 'email-otps-nullable-user', up: () => ensureOtpSchema() },
  { version: 3, name: 'user-notification-preferences', up: () => ensureNotificationPreferences() },
  { version: 4, name: 'match-live-fields', up: () => ensureLiveMatchColumns() },
  { version: 5, name: 'live-alert-preferences', up: () => ensureLiveAlertPreferences() },
  { version: 6, name: 'news-sources-preference', up: () => ensureNewsSourcesPreference() },
  { version: 7, name: 'group-reminder-preference', up: () => ensureGroupReminderPreference() },
];

async function applySchemaFile() {
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
  // Découpage simple sur `;` : schema.sql ne doit contenir ni trigger ni `;`
  // dans un commentaire ou une chaîne.
  const statements = schema.split(';').map(s => s.trim()).filter(Boolean);
  for (const stmt of statements) {
    await run(stmt);
  }
}

async function applyMigrations() {
  await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT DEFAULT (datetime('now'))
  )`);
  const applied = new Set(
    (await all('SELECT version FROM schema_migrations')).map(r => Number(r.version))
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    await migration.up();
    await run(
      'INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)',
      [migration.version, migration.name]
    );
  }
}

export async function migrate() {
  await applySchemaFile();
  await applyMigrations();
  // Nettoyage opportuniste : les codes expirés n'ont aucune valeur.
  await run('DELETE FROM email_otps WHERE expires_at <= ?', [new Date().toISOString()]);
}

async function ensureMatchColumns() {
  await addColumnIfMissing('matches', 'home_bsd_team_id', 'INTEGER');
  await addColumnIfMissing('matches', 'away_bsd_team_id', 'INTEGER');
  await addColumnIfMissing('matches', 'round_name', 'TEXT');
  await addColumnIfMissing('season_xi', 'formation', "TEXT DEFAULT '433'");
  await addColumnIfMissing('season_xi_players', 'slot_id', 'TEXT');
  await addColumnIfMissing('season_xi_players', 'natural_position', 'TEXT');
  await addColumnIfMissing('official_standings', 'zone_key', 'TEXT');
  await addColumnIfMissing('official_standings', 'zone_label', 'TEXT');
  await addColumnIfMissing('official_standings', 'zone_type', 'TEXT');
  await addColumnIfMissing('users', 'email', 'TEXT');
  await addColumnIfMissing('users', 'email_verified', 'INTEGER DEFAULT 0');
  try {
    await run('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL');
  } catch { /* index déjà présent ou non supporté */ }

  // Unicité insensible à la casse. L'index peut échouer si d'anciennes données
  // contiennent déjà deux pseudos identiques à la casse près : on ne supprime
  // jamais ces données, la vérification applicative reste le filet de sécurité.
  try {
    await run('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_nocase ON users(username COLLATE NOCASE)');
  } catch { /* doublons historiques : on laisse la base intacte */ }
}

async function ensureOtpSchema() {
  const cols = await all('PRAGMA table_info(email_otps)');
  if (!cols.length) return;

  await addColumnIfMissing('email_otps', 'email', 'TEXT');
  const refreshed = await all('PRAGMA table_info(email_otps)');
  const userIdCol = refreshed.find(c => c.name === 'user_id');
  const notNull = Number(userIdCol?.notnull || 0) === 1;
  if (!notNull) {
    try {
      await run('CREATE INDEX IF NOT EXISTS idx_email_otps_user ON email_otps(user_id, purpose)');
      await run('CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email, purpose)');
    } catch { /* index déjà présent */ }
    return;
  }

  await run('DROP TABLE IF EXISTS email_otps_v2');
  await run(`CREATE TABLE email_otps_v2 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  await run(`INSERT INTO email_otps_v2 (id, user_id, email, purpose, code_hash, expires_at, attempts, created_at)
    SELECT o.id, o.user_id, COALESCE(NULLIF(o.email, ''), u.email, 'unknown@invalid'),
           o.purpose, o.code_hash, o.expires_at, o.attempts, o.created_at
    FROM email_otps o
    LEFT JOIN users u ON u.id = o.user_id`);
  await run('DROP TABLE email_otps');
  await run('ALTER TABLE email_otps_v2 RENAME TO email_otps');
  await run('CREATE INDEX IF NOT EXISTS idx_email_otps_user ON email_otps(user_id, purpose)');
  await run('CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email, purpose)');
}

/** Rappels push choisis par chaque joueur (1 = activé). */
async function ensureNotificationPreferences() {
  await addColumnIfMissing('users', 'notify_morning', 'INTEGER DEFAULT 1');
  await addColumnIfMissing('users', 'notify_before', 'INTEGER DEFAULT 1');
}

/** Champs du direct BSD : minute, période et score à la mi-temps. */
async function ensureLiveMatchColumns() {
  await addColumnIfMissing('matches', 'live_minute', 'INTEGER');
  await addColumnIfMissing('matches', 'live_period', 'TEXT');
  await addColumnIfMissing('matches', 'home_score_ht', 'INTEGER');
  await addColumnIfMissing('matches', 'away_score_ht', 'INTEGER');
}

async function ensureLiveAlertPreferences() {
  await addColumnIfMissing('users', 'notify_live_events', "TEXT DEFAULT 'goal,halftime,end'");
}

/** Sources d'actus coupées par le joueur (liste JSON) ; vide = toutes affichées. */
async function ensureNewsSourcesPreference() {
  await addColumnIfMissing('users', 'news_sources_off', 'TEXT');
}

/** Rappels de pronos par groupe, choisis par chaque membre (1 = activé). */
async function ensureGroupReminderPreference() {
  await addColumnIfMissing('group_members', 'notify_reminders', 'INTEGER DEFAULT 1');
}

async function addColumnIfMissing(table, column, type) {
  const cols = await all(`PRAGMA table_info(${table})`);
  if (cols.some(c => c.name === column)) return;
  try {
    await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } catch (err) {
    if (!/duplicate column/i.test(String(err.message))) throw err;
  }
}

export async function closeDb() {
  if (client) {
    client.close();
    client = null;
  }
}
