export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      // Aucun script inline ni handler `on…=` : une injection HTML ne peut
      // plus exécuter de JS (ni lire le token en localStorage).
      "script-src 'self'",
      "script-src-attr 'none'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com",
      "img-src 'self' data: https://sports.bzzoiro.com https://crests.football-data.org https://api.qrserver.com https://i.ytimg.com",
      "connect-src 'self' https://fcm.googleapis.com https://fcmregistrations.googleapis.com https://android.googleapis.com https://updates.push.services.mozilla.com https://web.push.apple.com https://*.push.apple.com",
      "manifest-src 'self'",
      "worker-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  next();
}
