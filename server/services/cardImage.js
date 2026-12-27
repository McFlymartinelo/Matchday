/** Dessine les images des notifications de la PWA (PNG 2:1, format des grandes images Android). */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderAsync } from '@resvg/resvg-js';
import { clubCrestUrl } from '../lib/clubCodes.js';

const FONT_DIR = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const FONT_FILES = readdirSync(FONT_DIR).filter(f => f.endsWith('.ttf')).map(f => FONT_DIR + f);
const W = 1350;
const H = 675;
const DISPLAY = 'Matchday Display';
const TEXT = 'Matchday Text';
const COLOR = { night: '#0B1524', box: '#1B2A40', ink: '#EEF2F7', soft: '#B4BECC', coral: '#FF6B85' };
const CREST_WAIT_MS = 4000;
const MAX_CRESTS = 300;
const MAX_SCORER_LINES = 3;

/* ---------- Écussons ---------- */

const crests = new Map();

async function loadCrest(id) {
  const url = clubCrestUrl(id);
  if (!url) return null;
  if (crests.has(id)) return crests.get(id);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(CREST_WAIT_MS) });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !/^image\/(png|jpeg)/.test(type)) return null;
    const uri = `data:${type.split(';')[0]};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
    if (crests.size >= MAX_CRESTS) crests.delete(crests.keys().next().value);
    crests.set(id, uri);
    return uri;
  } catch {
    return null;
  }
}

/* ---------- Briques SVG ---------- */

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escape = value => String(value).replace(/[&<>"]/g, c => ENTITIES[c]);

/** Largeur approchée : le moteur SVG ne sait ni mesurer ni couper un texte. */
const widthOf = (value, size) => value.length * size * 0.53;

function text(value, x, y, size, { color = COLOR.ink, anchor = 'middle', max = Infinity, font = TEXT } = {}) {
  let content = String(value);
  let fitted = size;
  if (widthOf(content, size) > max) {
    fitted = Math.max(size * 0.72, (size * max) / widthOf(content, size));
    const room = Math.floor(max / (fitted * 0.53));
    if (content.length > room) content = `${content.slice(0, room - 1).trimEnd()}…`;
  }
  return `<text x="${x}" y="${y}" font-family="${font}" font-size="${fitted}" fill="${color}" text-anchor="${anchor}">${escape(content)}</text>`;
}

function crest(team, uri, cx, cy, size) {
  if (uri) return `<image href="${uri}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"/>`;
  return `<circle cx="${cx}" cy="${cy}" r="${size / 2}" fill="${COLOR.box}"/>${text(team.code, cx, cy + size * 0.12, size * 0.32)}`;
}

const target = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${COLOR.coral}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.66}" fill="${COLOR.ink}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.32}" fill="${COLOR.coral}"/>`;

const svg = (width, height, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;

/* ---------- Images ---------- */

/** Une ligne par buteur ; au-delà de trois, plusieurs par ligne. Le dernier but reste visible. */
export function layoutScorers(value) {
  const names = String(value ?? '').split(/\n| · /).filter(Boolean);
  if (names.length <= MAX_SCORER_LINES) return names;
  const perLine = Math.min(2, Math.ceil(names.length / MAX_SCORER_LINES));
  const kept = names.slice(-perLine * MAX_SCORER_LINES);
  const lines = [];
  for (let i = 0; i < kept.length; i += perLine) lines.push(kept.slice(i, i + perLine).join(' · '));
  return lines;
}

function scorerColumn(lines, cx, top, step, size) {
  return lines.map((line, i) => {
    const latest = line.includes('⚽');
    return text(line.replace('⚽ ', ''), cx, top + step * i + size * 0.85, size, {
      color: latest ? COLOR.ink : COLOR.soft, max: 590,
    });
  }).join('');
}

function pronoBar({ prono, right, hit }, top) {
  const y = top + 72;
  let content;
  if (!right) {
    content = text(prono, W / 2, y, 54, { max: 1160 });
  } else {
    const label = right.replace('🎯', '').replace(/\s+/g, ' ').trim();
    content = text(prono, 100, y, 54, { anchor: 'start', max: 560 })
      + text(label, W - 100 - (right.includes('🎯') ? 66 : 0), y, 54, {
        anchor: 'end', max: 540, color: hit ? COLOR.coral : COLOR.ink,
      })
      + (right.includes('🎯') ? target(W - 124, y - 19, 25) : '');
  }
  return `<rect x="46" y="${top}" width="${W - 92}" height="108" rx="34" fill="${COLOR.box}"/>${content}`;
}

function matchSvg(card, [homeCrest, awayCrest]) {
  const columns = card.scorers ? card.scorers.map(layoutScorers) : [[], []];
  const rows = Math.max(columns[0].length, columns[1].length);
  const size = rows > 2 ? 44 : 50;
  const step = size * 1.26;
  const crestSize = rows > 2 ? 160 : rows ? 182 : Array.isArray(card.middle) ? 236 : 200;
  const board = crestSize + 76;
  const scorers = rows * step;
  const bar = card.prono ? 108 : 0;
  const blocks = [board, scorers, bar].filter(Boolean);
  const gap = (H - blocks.reduce((sum, b) => sum + b, 0)) / (blocks.length + 1);

  const score = Array.isArray(card.middle)
    ? `<tspan${card.hot === 'home' ? ` fill="${COLOR.coral}"` : ''}>${card.middle[0]}</tspan>–<tspan${card.hot === 'away' ? ` fill="${COLOR.coral}"` : ''}>${card.middle[1]}</tspan>`
    : escape(card.middle);
  const mid = gap + board / 2;
  let body = [
    crest(card.home, homeCrest, 288, gap + crestSize / 2, crestSize),
    crest(card.away, awayCrest, W - 288, gap + crestSize / 2, crestSize),
    text(card.home.name, 288, gap + crestSize + 62, 54, { max: 440 }),
    text(card.away.name, W - 288, gap + crestSize + 62, 54, { max: 440 }),
    `<text x="${W / 2}" y="${mid + 38}" font-family="${DISPLAY}" font-size="214" fill="${COLOR.ink}" text-anchor="middle">${score}</text>`,
    text(card.label, W / 2, mid + 118, 54, { color: COLOR.coral, max: 330 }),
  ].join('');
  let top = gap + board + gap;
  if (rows) {
    body += scorerColumn(columns[0], 350, top, step, size) + scorerColumn(columns[1], W - 350, top, step, size);
    top += scorers + gap;
  }
  if (card.prono) body += pronoBar(card, top);
  return svg(W, H, `<rect width="${W}" height="${H}" fill="${COLOR.night}"/>${body}`);
}

function morningSvg({ matches }, uris) {
  const step = Math.min(185, (H - 60) / matches.length);
  const top = (H - step * matches.length) / 2;
  const body = matches.map((m, i) => {
    const y = top + step * (i + 0.5);
    return [
      text(m.home.name, 435, y + 21, 60, { anchor: 'end', max: 390 }),
      crest(m.home, uris[i * 2], 505, y, 96),
      text(m.time, W / 2, y + 21, 60, { color: COLOR.coral }),
      crest(m.away, uris[i * 2 + 1], W - 505, y, 96),
      text(m.away.name, W - 435, y + 21, 60, { anchor: 'start', max: 390 }),
    ].join('');
  }).join('');
  return svg(W, H, `<rect width="${W}" height="${H}" fill="${COLOR.night}"/>${body}`);
}

function duoSvg({ home, away }, [homeCrest, awayCrest]) {
  return svg(192, 192, crest(home, homeCrest, 64, 64, 126) + crest(away, awayCrest, 128, 128, 126));
}

/** Image PNG d'une carte signée (voir cardLink.js). */
export async function renderCard(card) {
  const teams = card.kind === 'morning' ? card.matches.flatMap(m => [m.home, m.away]) : [card.home, card.away];
  const uris = await Promise.all(teams.map(t => loadCrest(t.id)));
  const draw = { morning: morningSvg, duo: duoSvg, match: matchSvg }[card.kind];
  const image = await renderAsync(draw(card, uris), {
    font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: TEXT },
  });
  return image.asPng();
}
