/**
 * Rate limiter mémoire (une instance Node). Derrière un reverse proxy,
 * activer `trust proxy` pour lire la vraie IP.
 *
 * Le plafond est volontairement simple : fenêtre glissante par IP. Un nettoyage
 * paresseux évite que la Map grossisse indéfiniment sur un serveur long-running.
 */
export function rateLimit({ windowMs = 15 * 60 * 1000, max = 20, skip = false } = {}) {
  const hits = new Map();
  let lastSweep = Date.now();

  function sweep(now) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [ip, timestamps] of hits) {
      const recent = timestamps.filter(t => now - t < windowMs);
      if (recent.length) hits.set(ip, recent);
      else hits.delete(ip);
    }
  }

  return function rateLimitMiddleware(req, res, next) {
    if (skip) return next();

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    sweep(now);

    const recent = (hits.get(ip) ?? []).filter(t => now - t < windowMs);
    if (recent.length >= max) {
      const retryAfter = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: 'Trop de tentatives, réessaie plus tard',
        retryAfter,
      });
    }

    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}
