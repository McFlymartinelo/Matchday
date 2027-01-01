const CACHE = 'matchday-v30';

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(['/index.html', '/manifest.json'])).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const isNavigate = e.request.mode === 'navigate'
    || (e.request.method === 'GET' && e.request.headers.get('accept')?.includes('text/html'));

  if (isNavigate) {
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put('/index.html', copy));
        return res;
      }).catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Cloudflare remplace notre « no-cache » par 4 h de cache navigateur : sans ça, un
  // déploiement mélange ancien style et nouveau code. On revalide toujours (304 si inchangé).
  if (/\.(js|css)$/.test(url.pathname)) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }));
    return;
  }

  e.respondWith(fetch(e.request));
});

function parsePushPayload(event) {
  const fallback = { title: 'Matchday', body: 'Nouvelle notification', url: '/?screen=matches' };
  if (!event.data) return fallback;
  try {
    return { ...fallback, ...JSON.parse(event.data.text()) };
  } catch {
    return { ...fallback, body: event.data.text() || fallback.body };
  }
}

function scopeOrigin() {
  return new URL(self.registration.scope).origin;
}

function sameAppClient(client) {
  try {
    return new URL(client.url).origin === scopeOrigin();
  } catch {
    return false;
  }
}

async function notifyClients(payload) {
  const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of allClients) {
    if (sameAppClient(client)) {
      client.postMessage({ type: 'MATCHDAY_PUSH', payload });
    }
  }
}

async function showMatchdayNotification(data) {
  const path = data.url ?? '/?screen=matches';
  // Android n'affiche que deux boutons ; iOS ignore l'image et les boutons.
  const actions = (data.actions ?? []).slice(0, 2);
  await self.registration.showNotification(data.title, {
    body: data.body,
    // Sans image, Android affiche un rond gris avec l'initiale du site.
    icon: data.icon ?? '/icons/icon-192.png',
    ...(data.image ? { image: data.image } : {}),
    ...(actions.length ? { actions: actions.map(({ action, title }) => ({ action, title })) } : {}),
    tag: data.tag ?? `matchday-${Date.now()}`,
    // Alertes en direct : même tag par match, mais chaque but doit sonner.
    renotify: Boolean(data.renotify && data.tag),
    data: {
      url: path,
      matchId: data.matchId ?? null,
      groupId: data.groupId ?? null,
      competitionId: data.competitionId ?? null,
      actionUrls: Object.fromEntries(actions.filter(a => a.url).map(a => [a.action, a.url])),
    },
  });
}

self.addEventListener('push', (e) => {
  const data = parsePushPayload(e);
  e.waitUntil(
    (async () => {
      try {
        await showMatchdayNotification(data);
      } catch {
        await self.registration.showNotification(data.title || 'Matchday', {
          body: data.body,
          data: { url: data.url ?? '/?screen=matches' },
        });
      }
      await notifyClients(data);
    })()
  );
});

/** Aperçu demandé par la page (préprod) : même affichage qu'un vrai push, sans clé VAPID. */
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'MATCHDAY_PREVIEW' || !e.data.payload) return;
  e.waitUntil(showMatchdayNotification(e.data.payload));
});

self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if (sameAppClient(client)) {
          client.postMessage({ type: 'MATCHDAY_PUSH_RESUBSCRIBE' });
        }
      }
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { actionUrls, ...data } = e.notification.data ?? {};
  const actionUrl = e.action ? actionUrls?.[e.action] : null;
  const path = actionUrl ?? data.url ?? '/?screen=matches';
  // Un bouton avec sa propre adresse ne doit pas ramener au match.
  const payload = actionUrl ? { url: path } : { ...data, url: path };

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const appClients = list.filter(sameAppClient);

      if (appClients.length > 0) {
        const client = appClients[0];
        await client.focus();
        client.postMessage({ type: 'MATCHDAY_NAV', payload });
        return;
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(path);
      }
    })
  );
});
