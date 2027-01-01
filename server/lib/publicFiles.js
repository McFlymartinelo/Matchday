/**
 * Fichiers du dossier public, avec des adresses JS et CSS versionnées.
 *
 * Cloudflare remplace notre « no-cache » par 4 h de cache navigateur : après un
 * déploiement, un navigateur pouvait mélanger anciens et nouveaux fichiers. La page
 * charge donc /v/<empreinte>/js/app.js ; les imports relatifs gardent ce préfixe, et
 * l'empreinte change dès qu'un fichier JS ou CSS change.
 */
import crypto from 'crypto';
import express from 'express';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { isPreprod } from '../middleware/preprod.js';

/** Empreinte du contenu de tous les fichiers JS et CSS. */
export function assetVersion(publicDir) {
  const hash = crypto.createHash('sha256');
  for (const dir of ['js', 'css']) {
    const files = readdirSync(join(publicDir, dir), { recursive: true })
      .map(name => String(name).replace(/\\/g, '/'))
      .filter(name => /\.(js|css)$/.test(name))
      .sort();
    for (const name of files) {
      hash.update(`${dir}/${name}\0`).update(readFileSync(join(publicDir, dir, name))).update('\0');
    }
  }
  return hash.digest('hex').slice(0, 12);
}

export function versionedHtml(html, version) {
  return html.replace(/(src|href)="\/(js|css)\//g, `$1="/v/${version}/$2/`);
}

/** Nouveautés à annoncer, la plus récente en premier ([] si le fichier manque). */
function readReleases(publicDir) {
  try {
    return JSON.parse(readFileSync(join(publicDir, 'whats-new.json'), 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('whats-new.json illisible :', err.message);
    return [];
  }
}

export function publicFiles(publicDir, { production = process.env.NODE_ENV === 'production' } = {}) {
  const router = express.Router();
  const readPage = () => {
    const version = assetVersion(publicDir);
    return {
      version,
      html: versionedHtml(readFileSync(join(publicDir, 'index.html'), 'utf8'), version),
      releases: readReleases(publicDir),
    };
  };
  // En production les fichiers ne bougent pas ; en développement on relit à chaque page.
  const fixed = production ? readPage() : null;

  const sendPage = (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send((fixed ?? readPage()).html);
  };

  const versioned = express.static(publicDir, { index: false, redirect: false, cacheControl: false });
  router.use('/v/:version([0-9a-f]{12})', (req, res, next) => {
    if (!/^\/(js|css)\//.test(req.path)) return res.status(404).end();
    // Page ouverte avant un déploiement : elle reçoit les fichiers actuels, qu'il ne
    // faut pas mémoriser sous l'ancienne adresse. En préprod, rien chez Cloudflare :
    // les fichiers restent derrière la porte.
    res.setHeader('Cache-Control', fixed && req.params.version === fixed.version
      ? `${isPreprod() ? 'private' : 'public'}, max-age=31536000, immutable`
      : 'no-store');
    versioned(req, res, (err) => {
      if (err) return next(err);
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).end();
    });
  });

  // Une page ouverte compare cette version à la sienne pour proposer de recharger.
  router.get('/version.json', (_req, res) => {
    const { version, releases } = fixed ?? readPage();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ version, releases });
  });

  router.get('/manifest.json', (_req, res) => {
    res.type('application/manifest+json');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(publicDir, 'manifest.json'));
  });
  router.get(['/', '/index.html'], sendPage);
  // Adresses sans version : gardées pour les pages déjà ouvertes et le service worker.
  router.use(express.static(publicDir, {
    index: false,
    setHeaders(res, filePath) {
      if (/\.(js|css)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  router.get('*', sendPage);
  return router;
}
