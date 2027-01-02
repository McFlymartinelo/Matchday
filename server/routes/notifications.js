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
  saveAndroidDevice,
  removeAndroidDevice,
  getNotificationPreferences,
  setNotificationPreferences,
  setGroupReminders,
  findUpcomingReminders,
  resolveUserGroupId,
  normalizeLiveEvents,
} from '../services/notifications.js';
import {
  setMatchFollow, listFollowedMatches, listFollowedTeams, setTeamFollow,
} from '../services/liveAlerts.js';
import { readCard } from '../lib/cardLink.js';
import { renderCard } from '../services/cardImage.js';
import { buildPreview } from '../services/notificationPreview.js';
import { isPreprod } from '../middleware/preprod.js';
import { get } from '../db/connection.js';
import { isFcmConfigured } from '../services/fcm.js';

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

/** Image d'une notification : chargée par le navigateur sans connexion, protégée par sa signature. */
router.get('/card/:signature/:data.png', async (req, res) => {
  const card = readCard(req.params.signature, req.params.data);
  if (!card) return res.status(404).json({ error: 'Image introuvable' });
  const png = await renderCard(card);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.type('png').send(png);
});

/** Contenu d'une notification d'exemple (préprod et local seulement). */
router.get('/preview/:type', authRequired, (req, res) => {
  const allowed = isPreprod() || process.env.NODE_ENV !== 'production';
  const payload = allowed ? buildPreview(req.params.type) : null;
  if (!payload) return res.status(404).json({ error: 'Aperçu introuvable' });
  res.json(payload);
});

/** Envoie une notification test immédiate (auth requis). */
router.post('/test', authRequired, async (req, res) => {
  const cfg = configureWebPush();
  if (!cfg.ok && !isFcmConfigured()) return res.status(503).json({ error: cfg.error });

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

/** Jeton Firebase : opaque, on vérifie seulement qu'il a une forme plausible. */
function androidToken(req) {
  const token = req.body?.token;
  return typeof token === 'string' && /^[\w:.-]{20,4096}$/.test(token) ? token : null;
}

/** L'app Android enregistre (ou retire) le téléphone du joueur connecté. */
router.post('/android', authRequired, async (req, res) => {
  const token = androidToken(req);
  if (!token) return res.status(400).json({ error: 'Jeton invalide' });
  if (!isFcmConfigured()) return res.status(503).json({ error: 'Envoi Android non configuré sur le serveur' });
  await saveAndroidDevice(req.user.id, token);
  res.json({ ok: true });
});

router.delete('/android', authRequired, async (req, res) => {
  const token = androidToken(req);
  if (!token) return res.status(400).json({ error: 'Jeton invalide' });
  await removeAndroidDevice(req.user.id, token);
  res.json({ ok: true });
});

/** Rappels choisis par le joueur : matin et/ou 1 h avant le match. */
router.get('/preferences', authRequired, async (req, res) => {
  res.json(await getNotificationPreferences(req.user.id));
});

router.put('/preferences', authRequired, async (req, res) => {
  const { morning, before, liveEvents } = req.body ?? {};
  const badBool = [morning, before].some(v => v !== undefined && typeof v !== 'boolean');
  if (badBool || (liveEvents !== undefined && !normalizeLiveEvents(liveEvents))) {
    return res.status(400).json({ error: 'Préférences invalides' });
  }
  res.json(await setNotificationPreferences(req.user.id, { morning, before, liveEvents }));
});

/** Active ou coupe les rappels de pronos d'un groupe du joueur. */
router.put('/groups/:groupId', authRequired, async (req, res) => {
  const groupId = Number(req.params.groupId);
  const enabled = req.body?.enabled;
  if (!Number.isSafeInteger(groupId) || groupId <= 0 || typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'Requête invalide' });
  }
  if (!await setGroupReminders(req.user.id, groupId, enabled)) {
    return res.status(403).json({ error: 'Groupe inaccessible' });
  }
  res.json(await getNotificationPreferences(req.user.id));
});

/** Matchs suivis en direct (à venir sur 7 jours ou en cours). */
router.get('/follows', authRequired, async (req, res) => {
  res.json(await listFollowedMatches(req.user.id));
});

/** Suivre (followed: true) ou ne plus suivre (false) un match. */
router.put('/follows/:matchId', authRequired, async (req, res) => {
  const matchId = Number(req.params.matchId);
  const followed = req.body?.followed;
  if (!Number.isSafeInteger(matchId) || matchId <= 0 || typeof followed !== 'boolean') {
    return res.status(400).json({ error: 'Requête invalide' });
  }
  const match = await get('SELECT id FROM matches WHERE id = ?', [matchId]);
  if (!match) return res.status(404).json({ error: 'Match introuvable' });
  await setMatchFollow(req.user.id, matchId, followed);
  res.json({ matchId, followed });
});

/** Équipes suivies : tous leurs matchs sont suivis en direct par défaut. */
router.get('/teams', authRequired, async (req, res) => {
  res.json(await listFollowedTeams(req.user.id));
});

router.put('/teams/:teamId', authRequired, async (req, res) => {
  const teamId = Number(req.params.teamId);
  const { followed } = req.body ?? {};
  if (!Number.isSafeInteger(teamId) || teamId <= 0 || typeof followed !== 'boolean') {
    return res.status(400).json({ error: 'Requête invalide' });
  }
  // Le nom vient des matchs en base, pas du client.
  const team = await get(
    `SELECT CASE WHEN home_bsd_team_id = ? THEN home_team_name ELSE away_team_name END AS name
     FROM matches WHERE home_bsd_team_id = ? OR away_bsd_team_id = ?
     ORDER BY kickoff_at DESC LIMIT 1`,
    [teamId, teamId, teamId]
  );
  if (followed && !team) return res.status(404).json({ error: 'Équipe introuvable' });
  await setTeamFollow(req.user.id, teamId, team?.name ?? '', followed);
  res.json(await listFollowedTeams(req.user.id));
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
