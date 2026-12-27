/**
 * Adresses des images de notification. Le navigateur les charge sans jeton de
 * connexion : tout le contenu est dans l'adresse, signé pour que seul le serveur
 * puisse en créer.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const CARD_PATH = '/api/notifications/card';

function sign(data) {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) return null;
  return createHmac('sha256', secret).update(`notif-card:${data}`).digest('base64url').slice(0, 22);
}

/** Adresse de l'image, ou null sans secret : la notification part alors sans image. */
export function cardUrl(spec) {
  const data = Buffer.from(JSON.stringify(spec)).toString('base64url');
  const signature = sign(data);
  return signature && `${CARD_PATH}/${signature}/${data}.png`;
}

export function readCard(signature, data) {
  const expected = sign(data);
  if (!expected || signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
