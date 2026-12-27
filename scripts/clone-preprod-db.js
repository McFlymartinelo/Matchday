/**
 * Clone la base Turso de production vers la base SQLite locale de préprod.
 *
 * À lancer via scripts/preprod-refresh.sh (qui arrête la préprod, exécute ce
 * script dans le conteneur, puis redémarre). Le script écrit d'abord dans un
 * fichier temporaire puis remplace la base de préprod : en cas d'échec, la
 * base précédente reste intacte.
 *
 * Variables attendues :
 *   PREPROD_SOURCE_URL   URL libsql:// de la base de prod (Turso)
 *   PREPROD_SOURCE_TOKEN token Turso de la base de prod
 *
 * Sécurité : refuse de tourner si TURSO_DATABASE_URL est défini dans
 * l'environnement (la préprod ne doit jamais écrire dans la base distante).
 */
import { createClient } from '@libsql/client';
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targetRel = (process.env.PREPROD_TARGET_REL || 'data/matchday.db').trim();
const tempRel = `${targetRel}.cloning`;
const targetFile = join(root, targetRel);
const tempFile = join(root, tempRel);
const dataDir = dirname(targetFile);

const sourceUrl = process.env.PREPROD_SOURCE_URL?.trim();
const sourceToken = process.env.PREPROD_SOURCE_TOKEN?.trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!sourceUrl) fail('PREPROD_SOURCE_URL manquant.');
if (process.env.TURSO_DATABASE_URL?.trim()) {
  fail('TURSO_DATABASE_URL doit être vide dans .env.preprod (la préprod utilise SQLite local).');
}
if (targetRel.startsWith('/') || targetRel.startsWith('\\') || targetRel.split(/[\\/]/).includes('..')) {
  fail('PREPROD_TARGET_REL doit rester un chemin relatif au projet.');
}

// Tables non copiées : OTP éphémères et journal de sync (80k+ lignes inutiles
// pour l'aperçu et trop volumineux pour un fetch Turso en une requête).
const SKIP_TABLES = new Set(['email_otps', 'sync_log']);
const PREFERRED_ORDER = [
  'users',
  'competitions',
  'teams',
  'groups',
  'group_competitions',
  'group_members',
  'matches',
  'predictions',
  'special_bets',
  'season_xi',
  'season_xi_players',
  'matchday_xi',
  'season_xi_points',
  'chat_messages',
  'chat_reactions',
  'prediction_reactions',
  'push_subscriptions',
  'android_devices',
  'notification_log',
  'sync_log',
  'official_standings',
  'schema_migrations',
];

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function removeFile(path) {
  try {
    unlinkSync(path);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

function removeDbFiles(base) {
  removeFile(base);
  removeFile(`${base}-wal`);
  removeFile(`${base}-shm`);
}

function normalizeArg(value) {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return value;
}

function sortTables(tables) {
  const present = new Set(tables);
  const ordered = PREFERRED_ORDER.filter((t) => present.has(t));
  const rest = tables.filter((t) => !PREFERRED_ORDER.includes(t)).sort();
  return [...ordered, ...rest];
}

mkdirSync(dataDir, { recursive: true });
removeDbFiles(tempFile);
process.env.TEST_DB_PATH = tempRel;

const source = createClient({ url: sourceUrl, authToken: sourceToken || undefined });
let migrate;
let getDb;
let closeDb;
let ok = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Turso est distant : on retente les requêtes réseau transitoires ("fetch failed").
async function sourceExecute(sql) {
  const maxAttempts = 5;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await source.execute(sql);
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) await sleep(500 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

try {
  ({ migrate, getDb, closeDb } = await import('../server/db/connection.js'));
  await migrate();
  const target = getDb();

  const sourceTables = (
    await sourceExecute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
  ).rows.map((row) => String(row.name));
  const targetTables = new Set(
    (
      await target.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
      )
    ).rows.map((row) => String(row.name))
  );

  const tables = sortTables(
    sourceTables.filter((name) => targetTables.has(name) && !SKIP_TABLES.has(name))
  );
  if (!tables.length) throw new Error('Aucune table source à copier.');

  let totalRows = 0;
  for (const table of tables) {
    const sourceColumns = (
      await sourceExecute(`PRAGMA table_info(${quoteIdent(table)})`)
    ).rows.map((row) => String(row.name));
    const targetColumns = new Set(
      (await target.execute(`PRAGMA table_info(${quoteIdent(table)})`)).rows.map((row) =>
        String(row.name)
      )
    );
    const columns = sourceColumns.filter((name) => targetColumns.has(name));
    if (!columns.length) continue;

    const selectColumns = columns.map(quoteIdent).join(', ');
    const result = await sourceExecute(
      `SELECT ${selectColumns} FROM ${quoteIdent(table)}`
    );
    const rows = result.rows;

    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const statements = chunk.map((row) => ({
        sql: `INSERT OR REPLACE INTO ${quoteIdent(table)} (${selectColumns}) VALUES (${columns
          .map(() => '?')
          .join(', ')})`,
        args: columns.map((column) => normalizeArg(row[column])),
      }));
      if (statements.length) await target.batch(statements, 'write');
    }

    totalRows += rows.length;
    console.log(`  ${table}: ${rows.length} ligne(s)`);
  }

  const skipped = sourceTables.filter((name) => !tables.includes(name));
  if (skipped.length) console.log(`Tables ignorées : ${skipped.join(', ')}`);

  // Force le checkpoint WAL avant fermeture ; on déplace aussi les fichiers
  // -wal/-shm résiduels par précaution pour ne perdre aucune écriture.
  try {
    await target.execute('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch { /* best effort */ }
  await closeDb();
  closeDb = null;

  // Le checkpoint a vidé le WAL ; on copie le fichier principal vers un
  // nouveau fichier puis on le renomme (l'ancienne base reste intacte tant
  // que la copie n'a pas réussi). Le WAL n'est copié que s'il reste des
  // pages dedans (checkpoint partiel).
  const newFile = `${targetFile}.new`;
  removeDbFiles(newFile);
  copyFileSync(tempFile, newFile);
  let walSize = 0;
  try {
    walSize = statSync(`${tempFile}-wal`).size;
  } catch { /* pas de WAL */ }
  if (walSize > 0 && existsSync(`${tempFile}-wal`)) {
    copyFileSync(`${tempFile}-wal`, `${newFile}-wal`);
  }
  removeFile(`${targetFile}-wal`);
  removeFile(`${targetFile}-shm`);
  renameSync(newFile, targetFile);
  if (walSize > 0 && existsSync(`${newFile}-wal`)) renameSync(`${newFile}-wal`, `${targetFile}-wal`);
  try { removeDbFiles(tempFile); } catch { /* handles Windows encore ouverts, nettoyés au prochain passage */ }

  ok = true;
  console.log(
    `Clone préprod terminé : ${tables.length} table(s), ${totalRows} ligne(s) -> ${targetFile}`
  );
} catch (err) {
  console.error('Échec du clone préprod :', err?.message || err);
  try {
    if (closeDb) await closeDb();
  } catch { /* ignore */ }
  try { removeDbFiles(tempFile); } catch { /* ignore */ }
  try { removeDbFiles(`${targetFile}.new`); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  try {
    source.close();
  } catch { /* ignore */ }
  if (!ok && process.exitCode === undefined) process.exitCode = 1;
}
