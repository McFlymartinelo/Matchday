import express from 'express';

/**
 * Express 4 n'attrape pas les promesses rejetées : une route `async` qui lève
 * laisse la requête pendante et, sous Node 20, une rejection non gérée arrête
 * le processus. Ce Router enveloppe chaque handler pour transmettre l'erreur à
 * `next()`, où le gestionnaire d'erreurs global (server/app.js) répond en 500.
 */
const METHODS = ['all', 'get', 'post', 'put', 'patch', 'delete', 'use'];

function wrap(handler) {
  // Les gestionnaires d'erreurs (4 arguments) et les valeurs non-fonctions
  // (chemins, regex) passent tels quels.
  if (typeof handler !== 'function' || handler.length === 4) return handler;
  return function asyncSafe(req, res, next) {
    try {
      const result = handler(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
      return result;
    } catch (err) {
      return next(err);
    }
  };
}

function wrapArg(arg) {
  return Array.isArray(arg) ? arg.map(wrapArg) : wrap(arg);
}

export function Router(options) {
  const router = express.Router(options);
  for (const method of METHODS) {
    const original = router[method].bind(router);
    router[method] = (...args) => original(...args.map(wrapArg));
  }
  return router;
}
