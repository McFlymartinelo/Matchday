import { Router } from '../lib/asyncRouter.js';
import { get, run } from '../db/connection.js';
import { authRequired } from '../middleware/auth.js';
import { NEWS_SECTIONS, NEWS_SOURCE_LIST, cleanSourcesOff, newsService, parseSourcesOff } from '../services/news.js';

const router = Router();

router.get('/', authRequired, async (req, res) => {
  const section = req.query.section ?? 'france';
  if (!NEWS_SECTIONS.includes(section)) return res.status(400).json({ error: 'Rubrique inconnue' });
  const news = await newsService.list(section);
  if (!news.items.length) {
    return res.status(503).json({ error: 'Les actus ne sont pas disponibles pour le moment.' });
  }
  res.json(news);
});

/** Sources proposées, et celles que le joueur a coupées. */
router.get('/sources', authRequired, async (req, res) => {
  const user = await get('SELECT news_sources_off FROM users WHERE id = ?', [req.user.id]);
  res.json({ sources: NEWS_SOURCE_LIST, off: parseSourcesOff(user?.news_sources_off) });
});

router.put('/sources', authRequired, async (req, res) => {
  if (!Array.isArray(req.body?.off)) return res.status(400).json({ error: 'Liste de sources invalide' });
  const off = cleanSourcesOff(req.body.off);
  await run('UPDATE users SET news_sources_off = ? WHERE id = ?', [JSON.stringify(off), req.user.id]);
  res.json({ off });
});

export default router;
