/**
 * Liste les utilisateurs Matchday et leurs identifiants de connexion.
 *
 * Les mots de passe ne sont jamais affichés : ils sont stockés hachés (bcrypt).
 * Pour en réinitialiser un, utilise POST /api/admin/users/:id/reset-password.
 *
 * Usage:
 *   npm run admin:users
 *   npm run admin:users -- --search marty
 *   npm run admin:users -- --json
 */
import 'dotenv/config';
import { migrate, all } from '../server/db/connection.js';

function dbLabel() {
  if (process.env.TURSO_DATABASE_URL?.trim()) {
    const host = process.env.TURSO_DATABASE_URL.replace(/^libsql:\/\//, '').split('.')[0];
    return `Turso (${host || 'remote'})`;
  }
  return 'SQLite local (data/matchday.db)';
}

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function printHelp() {
  console.log(`
Utilisateurs Matchday

  npm run admin:users
  npm run admin:users -- --search <pseudo|email|nom>
  npm run admin:users -- --json

Options:
  --search <terme>   Filtre sur le pseudo, l'email ou le nom affiché
  --json             Sortie JSON (pratique pour un export)
  --help             Affiche cette aide

Note: les identifiants de connexion sont le pseudo ou l'email.
      Les mots de passe sont hachés et ne peuvent pas être affichés.
`);
}

async function fetchUsers(search) {
  const params = [];
  let where = '';
  if (search) {
    where = `WHERE u.username LIKE ? COLLATE NOCASE
                OR u.email LIKE ? COLLATE NOCASE
                OR u.display_name LIKE ? COLLATE NOCASE`;
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  return all(
    `SELECT u.id, u.username, u.display_name, u.email, u.email_verified,
            u.is_admin, u.created_at,
            (SELECT COUNT(*) FROM group_members gm WHERE gm.user_id = u.id) AS nb_groups
     FROM users u
     ${where}
     ORDER BY u.id`,
    params
  );
}

function formatDate(value) {
  if (!value) return '—';
  return String(value).slice(0, 10);
}

function printTable(users) {
  console.log(`\n👥 Utilisateurs (${users.length})\n`);
  if (!users.length) {
    console.log('  (aucun)\n');
    return;
  }

  const rows = users.map(u => ({
    id: String(u.id),
    name: u.display_name,
    username: `@${u.username}`,
    email: u.email ? (u.email_verified ? `${u.email} ✓` : u.email) : '—',
    role: u.is_admin ? 'admin app' : 'utilisateur',
    groups: String(u.nb_groups),
    created: formatDate(u.created_at),
  }));

  const headers = {
    id: 'ID',
    name: 'Nom',
    username: 'Pseudo',
    email: 'Email',
    role: 'Rôle',
    groups: 'Groupes',
    created: 'Créé le',
  };

  const columns = Object.keys(headers);
  const widths = {};
  for (const col of columns) {
    widths[col] = Math.max(
      headers[col].length,
      ...rows.map(r => [...r[col]].length)
    );
  }

  // Largeur calculée en caractères (pas en unités UTF-16) pour les accents/emoji.
  const pad = (value, width) => {
    const text = String(value ?? '');
    return text + ' '.repeat(Math.max(0, width - [...text].length));
  };

  console.log('  ' + columns.map(c => pad(headers[c], widths[c])).join('  '));
  console.log('  ' + columns.map(c => '─'.repeat(widths[c])).join('  '));
  for (const row of rows) {
    console.log('  ' + columns.map(c => pad(row[c], widths[c])).join('  '));
  }
  console.log('');
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  printHelp();
  process.exit(0);
}

await migrate();
console.log(`🗄️  Base ciblée : ${dbLabel()}`);

const search = argValue('--search');
const users = await fetchUsers(search);

if (args.includes('--json')) {
  console.log(JSON.stringify(
    users.map(u => ({
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      email: u.email || null,
      emailVerified: !!u.email_verified,
      isAdmin: !!u.is_admin,
      groups: u.nb_groups,
      createdAt: u.created_at,
    })),
    null,
    2
  ));
} else {
  printTable(users);
}
