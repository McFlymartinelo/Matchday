import express from 'express';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { get } from './db/connection.js';
import { syncAllCompetitions, syncAllStandings, syncLeagueIds } from './services/sync.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { preprodGate, isPreprod } from './middleware/preprod.js';

import authRoutes from './routes/auth.js';
import groupRoutes from './routes/groups.js';
import matchRoutes from './routes/matches.js';
import standingsRoutes from './routes/standings.js';
import seasonXiRoutes from './routes/seasonXi.js';
import specialBetsRoutes from './routes/specialBets.js';
import chatRoutes from './routes/chat.js';
import adminRoutes from './routes/admin.js';
import notificationRoutes from './routes/notifications.js';
import newsRoutes from './routes/news.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: false, limit: '2kb' }));
  app.use(preprodGate);

  app.get('/api/health', async (_req, res) => {
    try {
      const matchCount = Number((await get('SELECT COUNT(*) as n FROM matches'))?.n ?? 0);
      const upcoming = Number((await get(
        `SELECT COUNT(*) as n FROM matches WHERE kickoff_at >= datetime('now') AND status NOT IN ('finished', 'FT', 'ended')`
      ))?.n ?? 0);
      const lastSync = await get('SELECT sync_type, status, details, created_at FROM sync_log ORDER BY rowid DESC LIMIT 1');
      res.json({
        status: 'ok',
        app: 'Matchday',
        preprod: isPreprod(),
        time: new Date().toISOString(),
        matchCount,
        upcomingMatches: upcoming,
        hasBsdToken: !!process.env.BSD_API_TOKEN?.trim(),
        lastSync: lastSync ?? null,
      });
    } catch {
      res.json({ status: 'ok', app: 'Matchday', time: new Date().toISOString() });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/news', newsRoutes);
  app.use('/api/groups', groupRoutes);
  app.use('/api/groups', matchRoutes);
  app.use('/api/groups', standingsRoutes);
  app.use('/api/groups', seasonXiRoutes);
  app.use('/api/groups', specialBetsRoutes);
  app.use('/api/groups', chatRoutes);
  app.use('/api/admin', adminRoutes);

  app.post('/api/sync/fixtures', async (req, res) => {
    const secret = process.env.SYNC_SECRET?.trim();
    if (!secret || req.headers['x-sync-secret'] !== secret) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!process.env.BSD_API_TOKEN?.trim()) {
      return res.status(400).json({ error: 'BSD_API_TOKEN manquant' });
    }
    try {
      await syncLeagueIds();
      const total = await syncAllCompetitions();
      await syncAllStandings();
      res.json({ ok: true, matchCount: total });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  const publicDir = join(__dirname, '../public');
  app.get('/manifest.json', (_req, res) => {
    res.type('application/manifest+json');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(publicDir, 'manifest.json'));
  });
  app.use(express.static(publicDir, {
    setHeaders(res, filePath) {
      const name = filePath.replace(/\\/g, '/');
      // HTML, manifest, SW, JS et CSS sont toujours revalidés (ETag → 304 si
      // inchangés). Plus besoin de `?v=` manuels : un module importé sous deux
      // URL différentes était instancié deux fois par le navigateur.
      if (/\/(index\.html|manifest\.json|sw\.js)$/.test(name) || /\.(js|css)$/.test(name)) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(publicDir, 'index.html'));
  });

  // Filet global : toute erreur transmise à next() (y compris par les routes
  // async via asyncRouter) produit une réponse JSON au lieu d'un crash.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'JSON invalide' });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Requête trop volumineuse' });
    }
    console.error(`[api] ${req.method} ${req.originalUrl} :`, err?.message || err);
    return res.status(500).json({ error: 'Une erreur est survenue. Réessaie dans un instant.' });
  });

  return app;
}
