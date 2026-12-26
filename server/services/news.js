import { createTtlCache } from '../lib/ttlCache.js';
import { foldText } from './search.js';

/**
 * Actualités foot : lit les flux RSS des médias et n'en garde que le titre, l'heure,
 * la source et le lien. Ni photo ni texte d'article : la lecture se fait chez l'éditeur.
 * Les vidéos viennent des flux publics des chaînes YouTube et s'ouvrent sur YouTube.
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CACHE_MS = 10 * MINUTE;
/** Une source manque : on réessaie plus tôt. */
const RETRY_MS = MINUTE;
const TIMEOUT_MS = 8000;
const MAX_AGE_MS = 21 * DAY;
const MAX_FEED_CHARS = 2_000_000;

const RMC = 'https://rmcsport.bfmtv.com/rss/football/';
const MAXIFOOT = 'http://rss.maxifoot.com/football-'; // pas de https côté Maxifoot
const LEQUIPE = 'https://dwh.lequipe.fr/api/edito/rss?path=/Football/';
const SKY = 'https://www.skysports.com/rss/';

const youtube = (name, channelId, { comps, ...options } = {}) => ({
  name,
  section: 'videos',
  parse: parseVideos,
  feeds: [{ url: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, comps }],
  ...options,
});

export const NEWS_SECTIONS = ['france', 'etranger', 'videos'];

/**
 * `host` : seuls les liens vers le site du média sont acceptés. `comps` : championnat de tout le flux.
 * `onlyComps` : chaîne multisport, on ne garde que ce qui cite un championnat suivi.
 */
export const NEWS_SOURCES = [
  {
    name: 'RMC Sport',
    host: 'rmcsport.bfmtv.com',
    skip: /_DN-\d+/, // pages dossier (« Jules Koundé »), pas des articles
    feeds: [
      { url: RMC },
      { url: `${RMC}ligue-1/`, comps: ['L1'] },
      { url: `${RMC}premier-league/`, comps: ['PL'] },
      { url: `${RMC}ligue-des-champions/`, comps: ['LDC'] },
    ],
  },
  {
    name: 'Maxifoot',
    host: 'maxifoot.fr',
    feeds: [
      { url: `${MAXIFOOT}general.xml` },
      { url: `${MAXIFOOT}angleterre.xml`, comps: ['PL'] },
      { url: `${MAXIFOOT}espagne.xml`, comps: ['PD'] },
      { url: `${MAXIFOOT}italie.xml`, comps: ['SA'] },
      { url: `${MAXIFOOT}allemagne.xml`, comps: ['BL1'] },
      { url: `${MAXIFOOT}ligue-champion.xml`, comps: ['LDC'] },
    ],
  },
  {
    name: 'Foot Mercato',
    host: 'footmercato.net',
    feeds: [{ url: 'https://www.footmercato.net/flux-rss' }],
  },
  {
    name: "L'Équipe",
    host: 'lequipe.fr',
    feeds: [{ url: LEQUIPE }, { url: `${LEQUIPE}Ligue-1/`, comps: ['L1'] }],
  },
  {
    name: 'ESPN',
    section: 'etranger',
    host: 'espn.co.uk', // espn.com répond parfois en espagnol
    utc: true, // ses heures sont en UTC, mais étiquetées « EST »
    feeds: [{ url: 'https://www.espn.co.uk/espn/rss/football/news' }],
  },
  {
    name: 'Sky Sports',
    section: 'etranger',
    host: 'skysports.com',
    feeds: [
      { url: `${SKY}11095` },
      { url: `${SKY}11662`, comps: ['PL'] },
      { url: `${SKY}11945`, comps: ['LDC'] },
    ],
  },
  youtube('Ligue 1', 'UCQsH5XtIc9hONE1BQjucM0g', { comps: ['L1'] }),
  youtube('Premier League', 'UCG5qGWdu8nIRZqJ_GgDwQ-w', { comps: ['PL'] }),
  youtube('LaLiga', 'UCTv-XvfzLX3i4IGWAm4sbmA', { comps: ['PD'] }),
  youtube('Serie A', 'UCBJeMCIeLQos7wacox4hmLQ', { comps: ['SA'] }),
  youtube('Bundesliga', 'UC6UL29enLNe4mqwTfAyeNuw', { comps: ['BL1'] }),
  youtube('UEFA', 'UCyGa1YEx9ST66rYrJTGIKOw'),
  youtube('Canal+ Sport', 'UC8ggH3zU61XO0nMskSQwZdA', { onlyComps: true }),
  youtube('beIN Sports', 'UCfj4kQ6_mYO5r4hzX5KloVw', { onlyComps: true }),
  youtube('Sky Sports', 'UCNAf1k0yIjyGu3k9BwAg3lg', { comps: ['PL'] }),
  youtube('ESPN FC', 'UC6c1z7bA__85CIWZ_jpCK-Q'),
  // So Foot ne publie que des Shorts (et son compte Bluesky est à l'arrêt depuis mars 2026).
  youtube('So Foot', 'UCVZIhJDzI2O-xs3999obI4w', { shorts: true }),
];

const COMP_BY_CATEGORY = {
  'ligue 1': 'L1',
  'ligue 1 mcdonald s': 'L1',
  'premier league': 'PL',
  liga: 'PD',
  'serie a': 'SA',
  bundesliga: 'BL1',
  'ligue des champions': 'LDC',
};

const COMP_IN_TITLE = [
  ['L1', /\bligue 1\b/i],
  ['PL', /\bpremier league\b/i],
  ['PD', /\bla ?liga\b/i],
  ['SA', /\bserie a\b/i],
  ['BL1', /(?<!2\. ?)\bbundesliga\b(?! 2)/i],
  ['LDC', /(?<!women['’]s )\b(ligue des champions(?! f[ée]minine)|champions league)\b/i],
];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

/** Identifiant enregistré sur les comptes : renommer une source la réactive chez ceux qui l'ont coupée. */
export const NEWS_SOURCE_LIST = NEWS_SOURCES.map(({ name, section = 'france' }) => ({ id: `${section}/${name}`, section, name }));

const SOURCE_IDS = new Set(NEWS_SOURCE_LIST.map(s => s.id));

/** Sources coupées, sans doublon ni source disparue. */
export function cleanSourcesOff(ids) {
  return Array.isArray(ids) ? [...new Set(ids)].filter(id => SOURCE_IDS.has(id)) : [];
}

export function parseSourcesOff(json) {
  try {
    return cleanSourcesOff(JSON.parse(json ?? '[]'));
  } catch {
    return [];
  }
}

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref) => {
    if (ref[0] !== '#') return ENTITIES[ref.toLowerCase()] ?? whole;
    const code = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function tagTexts(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))]
    .map(([, raw]) => decodeEntities(raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/\s+/g, ' ').trim());
}

/** Lien https du média, sans marqueur de suivi ; null pour tout le reste. */
function articleUrl(raw, host) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.port) return null;
    if (url.hostname !== host && !url.hostname.endsWith(`.${host}`)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function compsFromCategories(categories) {
  return categories.flatMap(c => c.split(',')).map(c => COMP_BY_CATEGORY[foldText(c)]).filter(Boolean);
}

const compsFromTitle = (title) => COMP_IN_TITLE.filter(([, name]) => name.test(title)).map(([code]) => code);

/** « BST » (heure d'été anglaise, chez Sky) n'est pas compris par Date.parse. */
const parseDate = (text, utc) => Date.parse(String(text ?? '').replace(/ BST$/, ' +0100').replace(/ [A-Z]{3}$/, zone => (utc ? ' GMT' : zone)));

export function parseFeed(xml, { source, host, comps = [], skip, utc }) {
  const items = [];
  for (const [, body] of String(xml).matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
    const title = tagTexts(body, 'title')[0]?.replace(/<\/?[a-z][^>]*>/gi, '').slice(0, 300);
    const url = articleUrl(tagTexts(body, 'link')[0], host);
    const time = parseDate(tagTexts(body, 'pubDate')[0], utc);
    if (!title || !url || Number.isNaN(time) || skip?.test(url)) continue;
    items.push({
      title,
      url,
      source,
      publishedAt: new Date(time).toISOString(),
      comps: [...new Set([...comps, ...compsFromCategories(tagTexts(body, 'category')), ...compsFromTitle(title)])],
    });
  }
  return items;
}

/** Flux Atom d'une chaîne YouTube. Lien et miniature sont reconstruits depuis l'identifiant de la vidéo. */
export function parseVideos(xml, { source, comps = [], shorts = false }) {
  const items = [];
  for (const [, body] of String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = tagTexts(body, 'yt:videoId')[0];
    const title = tagTexts(body, 'title')[0]?.slice(0, 300);
    const time = Date.parse(tagTexts(body, 'published')[0]);
    const isShort = /<link[^>]+\/shorts\//.test(body);
    if (!title || !/^[\w-]{11}$/.test(id ?? '') || Number.isNaN(time) || (isShort && !shorts)) continue;
    items.push({
      title,
      url: `https://www.youtube.com/${isShort ? 'shorts/' : 'watch?v='}${id}`,
      thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      source,
      publishedAt: new Date(time).toISOString(),
      comps: [...new Set([...comps, ...compsFromTitle(title)])],
    });
  }
  return items;
}

/** Un même article vient souvent de plusieurs flux : une seule ligne, championnats réunis. */
export function mergeNews(items, now = Date.now()) {
  const byUrl = new Map();
  for (const item of items) {
    const age = now - Date.parse(item.publishedAt);
    if (age > MAX_AGE_MS || age < -DAY) continue;
    const known = byUrl.get(item.url);
    if (known) known.comps = [...new Set([...known.comps, ...item.comps])];
    // Une heure légèrement en avance (horloge du média) ne doit pas s'afficher dans le futur.
    else byUrl.set(item.url, { ...item, publishedAt: age < 0 ? new Date(now).toISOString() : item.publishedAt });
  }
  const seen = new Set();
  return [...byUrl.values()]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    // Republié sous le même titre par le même média : seul le plus récent reste.
    .filter(({ source, title }) => {
      const key = `${source}|${title}`;
      return !seen.has(key) && seen.add(key);
    });
}

async function fetchFeed(url) {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
      'User-Agent': 'Mozilla/5.0 (compatible; RSS reader)',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.text()).slice(0, MAX_FEED_CHARS);
}

export function createNewsService({ sources = NEWS_SOURCES, load = fetchFeed, now = () => Date.now() } = {}) {
  const cache = createTtlCache({ now });
  /** Dernière lecture réussie de chaque flux : elle prend le relais pendant une panne. */
  const lastGood = new Map();

  async function readFeed(source, feed) {
    try {
      const xml = await load(feed.url);
      if (!/<(item|entry)[\s>]/.test(xml)) throw new Error('flux vide ou illisible');
      const { parse = parseFeed, name, host, skip, utc, shorts, onlyComps } = source;
      const items = parse(xml, { source: name, host, skip, utc, shorts, comps: feed.comps })
        .filter(item => !onlyComps || item.comps.length);
      lastGood.set(feed.url, items);
      return { items, ok: true };
    } catch (err) {
      console.warn(`[news] ${source.name} (${feed.url}) : ${err?.message || err}`);
      return { items: lastGood.get(feed.url) ?? [], ok: false, missing: !lastGood.has(feed.url) };
    }
  }

  async function loadSection(section) {
    const wanted = sources.filter(source => (source.section ?? 'france') === section);
    const results = await Promise.all(wanted.map(async (source) => {
      const feeds = await Promise.all(source.feeds.map(feed => readFeed(source, feed)));
      return { name: source.name, items: feeds.flatMap(f => f.items), ok: feeds.every(f => f.ok), available: !feeds.every(f => f.missing) };
    }));
    return {
      items: mergeNews(results.flatMap(r => r.items), now()),
      sources: results.map(r => ({ name: r.name, available: r.available })),
      updatedAt: new Date(now()).toISOString(),
      complete: results.every(r => r.ok),
    };
  }

  return {
    async list(section = 'france') {
      const { complete, ...news } = await cache.get(section, v => (v.complete ? CACHE_MS : RETRY_MS), () => loadSection(section));
      return news;
    },
  };
}

export const newsService = createNewsService();
