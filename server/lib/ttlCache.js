/**
 * Petit cache mémoire à durée de vie, avec dédoublonnage des requêtes en vol :
 * deux appels simultanés pour la même clé ne déclenchent qu'un seul chargement.
 * Les erreurs ne sont jamais mises en cache.
 */
export function createTtlCache({ maxEntries = 500, now = () => Date.now() } = {}) {
  const store = new Map();

  function prune() {
    const t = now();
    for (const [key, entry] of store) {
      if (entry.expiresAt <= t) store.delete(key);
    }
    while (store.size > maxEntries) {
      store.delete(store.keys().next().value);
    }
  }

  /**
   * @param {string} key
   * @param {number | ((value: unknown) => number)} ttlMs durée fixe, ou calculée depuis la valeur chargée
   * @param {() => Promise<unknown>} load
   */
  async function get(key, ttlMs, load) {
    const hit = store.get(key);
    if (hit && (hit.pending || hit.expiresAt > now())) return hit.promise;

    const promise = Promise.resolve().then(load);
    const entry = { promise, pending: true, expiresAt: Infinity };
    store.set(key, entry);
    try {
      const value = await promise;
      const ttl = typeof ttlMs === 'function' ? ttlMs(value) : ttlMs;
      entry.pending = false;
      entry.expiresAt = now() + Math.max(0, ttl);
      if (store.size > maxEntries) prune();
      return value;
    } catch (err) {
      if (store.get(key) === entry) store.delete(key);
      throw err;
    }
  }

  return { get, clear: () => store.clear(), get size() { return store.size; } };
}
