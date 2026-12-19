import { Router } from '../lib/asyncRouter.js';
import { authRequired } from '../middleware/auth.js';
import {
  configureWebPush,
  getVapidPublicKey,
  savePushSubscription,
  removePushSubscription,
  removeAllPushSubscriptions,
  sendPredictionReminders,
  sendMorningReminders,
  sendTestPush,
  getNotificationPreferences,
  setNotificationPreferences,
  findUpcomingReminders,
  resolveUserGroupId,
} from '../services/notifications.js';

const router = Router();

router.get('/vapid-public-key', (_req, res) => {
  const cfg = configureWebPush();
  if (!cfg.ok) {
    return res.status(503).json({ error: cfg.error, configured: false });
  }
  res.json({ publicKey: getVapidPublicKey(), configured: true });
});

router.post('/subscribe', authRequired, async (req, res) => {
  const cfg = configureWebPush();
  if (!cfg.ok) return res.status(503).json({ error: cfg.error });

  try {
    await savePushSubscription(req.user.id, req.body);
    if (req.body?.quiet === true) {
      return res.json({ ok: true, quiet: true });
    }
    const test = await sendTestPush(req.user.id);
    res.json({ ok: true, test });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/** Envoie une notification test immédiate (auth requis). */
router.post('/test', authRequired, async (req, res) => {
  const cfg = configureWebPush();
  if (!cfg.ok) return res.status(503).json({ error: cfg.error });

  const result = await sendTestPush(req.user.id);
  if (result.skipped) return res.status(400).json({ error: result.reason, result });
  if (result.sent === 0) {
    return res.status(502).json({
      error: 'Push non délivré — réactive la cloche 🔔 dans l\'app',
      result,
    });
  }
  res.json({ ok: true, result });
});

router.post('/unsubscribe', authRequired, async (req, res) => {
  const { endpoint } = req.body;
  if (endpoint) {
    await removePushSubscription(req.user.id, endpoint);
  } else {
    await removeAllPushSubscriptions(req.user.id);
  }
  res.json({ ok: true });
});

/** Rappels choisis par le joueur : matin et/ou 1 h avant le match. */
router.get('/preferences', authRequired, async (req, res) => {
  res.json(await getNotificationPreferences(req.user.id));
});

router.put('/preferences', authRequired, async (req, res) => {
  const { morning, before } = req.body ?? {};
  if ((morning !== undefined && typeof morning !== 'boolean') || (before !== undefined && typeof before !== 'boolean')) {
    return res.status(400).json({ error: 'Préférences invalides' });
  }
  res.json(await setNotificationPreferences(req.user.id, { morning, before }));
});

/** Prochains rappels prévus pour le joueur dans un groupe. */
router.get('/upcoming', authRequired, async (req, res) => {
  const groupId = Number(req.query.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'groupId requis' });
  }
  try {
    await resolveUserGroupId(req.user.id, groupId);
  } catch {
    return res.status(403).json({ error: 'Groupe inaccessible' });
  }
  res.json(await findUpcomingReminders(req.user.id, groupId));
});

/** Déclenche manuellement la vérification des rappels (dev / test). */
router.post('/trigger-reminders', authRequired, async (req, res) => {
  const dryRun = req.body?.dryRun === true;
  const kind = req.body?.kind === 'morning' ? 'morning' : 'hour';
  const common = {
    dryRun,
    userId: req.user.id,
    matchId: req.body?.matchId,
    groupId: req.body?.groupId,
    skipDedup: req.body?.skipDedup === true,
    day: req.body?.day,
  };

  const result = kind === 'morning'
    ? await sendMorningReminders(common)
    : await sendPredictionReminders({
      ...common,
      minutes: req.body?.minutes,
      windowMinutes: req.body?.windowMinutes,
    });

  res.json({ kind, ...result });
});

export default router;
