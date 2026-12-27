import * as THREE from 'three';
import { WebGLPathTracer } from 'three-gpu-pathtracer';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LAND } from './land.js';
const { PI: pi, sin, cos, abs, min, max, sqrt } = Math;
let grp, MATS = {}, seedv = 1;
const rnd = () => (seedv = (seedv * 16807) % 2147483647) / 2147483647;
const uni = (a, b) => a + (b - a) * rnd();
const lin = (a, b, n, end = true) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (end ? n - 1 : n));

/* ---- textures procédurales (bruit répétable) ---- */
function noiseField(w, h, sx, sy, oct = 5, seed = 3) {
  const save = seedv; seedv = seed; const out = new Float32Array(w * h); let amp = 1;
  for (let o = 0; o < oct; o++) {
    const nx = sx << o, ny = sy << o, g = Float32Array.from({ length: nx * ny }, rnd);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = x / w * nx, fy = y / h * ny, ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const G = (a, b) => g[(b % ny) * nx + a % nx];
      out[y * w + x] += amp * ((G(ix, iy) * (1 - tx) + G(ix + 1, iy) * tx) * (1 - ty) + (G(ix, iy + 1) * (1 - tx) + G(ix + 1, iy + 1) * tx) * ty - .5);
    }
    amp *= .5;
  }
  seedv = save; return out;
}
function tex(w, h, px, srgb) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const q = px(i, i % w, i / w | 0); im.data.set([q[0], q[1], q[2], 255], i * 4); }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), cl = t => max(0, min(1, t));
function normalTex(sx, sy, k) { const f = noiseField(512, 512, sx, sy, 3); return tex(512, 512, (i, x, y) => { const dx = f[y * 512 + (x + 1) % 512] - f[i], dy = f[((y + 1) % 512) * 512 + x] - f[i]; return [128 - dx * k * 128, 128 + dy * k * 128, 255]; }); }
function mat(name, o) { return MATS[name] ??= new THREE.MeshPhysicalMaterial(typeof o === 'function' ? o() : o); }
const lc = (r, g, b) => new THREE.Color(r, g, b);
const GOLD = () => mat('gold', { color: lc(1, .60, .19), metalness: 1, roughness: .17 });
const GOLDS = () => mat('golds', () => ({ color: lc(1, .58, .17), metalness: 1, roughness: .28, normalMap: normalTex(48, 48, .7) }));
const SILVER = () => mat('silver', { color: lc(.93, .935, .95), metalness: 1, roughness: .12 });
const SILVERS = () => mat('silvers', () => ({ color: lc(.80, .81, .84), metalness: 1, roughness: .3, normalMap: normalTex(32, 32, .7) }));
const stone = (sx, sy, a, b, p = 5) => { const f = noiseField(1024, 512, sx, sy, 6); return tex(1024, 512, i => mix(a, b, cl(Math.pow(1 - min(1, abs(f[i]) * 2.6), p) * .9 + f[i] * .45 + .1)), true); };
const WOOD = () => mat('wood', () => { const f = noiseField(1024, 512, 40, 2, 5); return { map: tex(1024, 512, i => mix([52, 22, 11], [134, 72, 36], cl(.45 + f[i] * 1.1)), true), roughness: .38, clearcoat: .7, clearcoatRoughness: .08 }; });
const GREEN = () => mat('green', () => ({ map: stone(6, 4, [4, 62, 40], [62, 176, 122], 3), roughness: .25, clearcoat: .8, clearcoatRoughness: .05 }));
const BLACK = () => mat('black', () => ({ map: stone(5, 3, [13, 13, 16], [92, 92, 100], 9), roughness: .22, clearcoat: 1, clearcoatRoughness: .04 }));
const YELLOW = () => mat('yellow', () => ({ map: stone(6, 3, [176, 122, 48], [236, 204, 142], 3), roughness: .3, clearcoat: .8, clearcoatRoughness: .06 }));

/* ---- géométrie ---- */
function geom(verts, faces, m, uvs, flat) {
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs ? uvs.flat() : verts.flatMap(v => [v[0] * .5, v[2] * .5]), 2)); g.setIndex(faces.flat());
  if (flat) g = g.toNonIndexed(); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); grp.add(o); return o;
}
function surf(f, us, n, m, { flat, rep = [2, 1] } = {}) {
  const nu = us.length, verts = [], uvs = [], faces = [];
  for (let v = 0; v < n; v++) for (let i = 0; i <= nu; i++) { verts.push(f(us[i % nu], v, i % nu)); uvs.push([i / nu * rep[0], v / (n - 1) * rep[1]]); }
  const w = nu + 1;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < nu; i++) { const a = j * w + i, b = a + 1, c = a + w + 1, d = a + w; faces.push([a, b, c], [a, c, d]); }
  const o = geom(verts, faces, m, uvs, flat);
  if (!flat) { // couture : mêmes normales au début et à la fin du tour
    const N = o.geometry.attributes.normal;
    for (let j = 0; j < n; j++) { const a = j * w, b = a + nu, t = new THREE.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, t.x, t.y, t.z); N.setXYZ(b, t.x, t.y, t.z); }
  }
  return o;
}
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
function smooth(pts, n = 14) {
  const p = [add(pts[0].map(v => v * 2), pts[1], -1), ...pts, add(pts.at(-1).map(v => v * 2), pts.at(-2), -1)], out = [];
  for (let i = 1; i < p.length - 2; i++) for (let k = 0; k < n; k++) { const t = k / n; out.push(p[i].map((_, d) => .5 * (2 * p[i][d] + (p[i + 1][d] - p[i - 1][d]) * t + (2 * p[i - 1][d] - 5 * p[i][d] + 4 * p[i + 1][d] - p[i + 2][d]) * t * t + (3 * p[i][d] - p[i - 1][d] - 3 * p[i + 1][d] + p[i + 2][d]) * t ** 3))); }
  return [...out, p.at(-2)];
}
// Arêtes adoucies : ce sont elles qui accrochent la lumière.
function fillet(p, r = .025, n = 6) {
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) { const a = p[i - 1], b = p[i], c = p[i + 1], la = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), k = min(r, la * .45, l2 * .45);
    const s = add(b, add(a, b, -1), k / la), e = add(b, add(c, b, -1), k / l2);
    // points serrés de part et d'autre : les faces planes gardent leur normale
    out.push(add(s, add(a, b, -1), .002 / la)); for (const t of lin(0, 1, n)) out.push(s.map((_, d) => (1 - t) ** 2 * s[d] + 2 * t * (1 - t) * b[d] + t * t * e[d])); out.push(add(e, add(c, b, -1), .002 / l2)); }
  return [...out, p.at(-1)];
}
const ring = (r, z, a = .016, b = a) => Object.assign(lin(-pi, pi, 16).map(t => [r + a * cos(t), z + b * sin(t)]), { ring: true });
const down = p => { for (let i = 1; i < p.length; i++) { const d = p[i][1] - p[i - 1][1]; if (abs(d) > 1e-5) return d < 0; } return false; };
const lathe = (p, m, seg = 192, mod) => { if (!p.ring && down(p)) p = [...p].reverse(); return surf((u, v) => { let [r, z] = p[v]; if (mod) r = mod(u, z, r); return [r * cos(u), r * sin(u), z]; }, lin(0, 2 * pi, seg, false), p.length, m); };
function tube(pts, radii, m, { seg = 28, flat = 1, n = 16 } = {}) {
  const c = smooth(pts, n).map(p => new THREE.Vector3(...p)), L = c.length, side = new THREE.Vector3(0, 1, 0);
  const fr = c.map((p, i) => { const t = c[min(i + 1, L - 1)].clone().sub(c[max(i - 1, 0)]).normalize(), nn = side.clone().cross(t).normalize(), q = i / (L - 1) * (radii.length - 1), k = min(radii.length - 2, Math.floor(q)); return [p, nn, t.clone().cross(nn), radii[k] + (radii[k + 1] - radii[k]) * (q - k)]; });
  const rings = [[fr[0], 0], ...fr.map(f => [f, 1]), [fr.at(-1), 0]];
  surf((u, v) => { const [[p, a, b, r], on] = rings[v]; const s = on ? r : 0; return p.clone().addScaledVector(a, cos(u) * s).addScaledVector(b, sin(u) * s * flat).toArray(); }, lin(0, 2 * pi, seg, false), rings.length, m);
}
const handles = (pts, radii, m, flat = 1.3) => [1, -1].forEach(s => tube(pts.map(([x, z]) => [s * x, 0, z]), radii, m, { flat }));
const ball = (r, l, m, disp, seg = 160) => { const vs = lin(.0005, pi - .0005, seg / 2 | 0); return surf((u, v) => { const n = [sin(vs[v]) * cos(u), sin(vs[v]) * sin(u), cos(vs[v])], q = r * (1 + (disp ? disp(n) : 0)); return n.map((c, i) => c * q + l[i]); }, lin(0, -2 * pi, seg, false), vs.length, m); };
function box(w, d, h, loc, m, bev = .015) { const o = new THREE.Mesh(new RoundedBoxGeometry(w, d, h, 3, bev), m); o.position.set(...loc); o.rotation.order = 'ZYX'; grp.add(o); return o; }
function plates(r, z, h, w, count, m, tilt = 0, thick = .03) { for (let k = 0; k < count; k++) { const a = 2 * pi * k / count - pi / 2; const o = box(w, thick, h, [r * cos(a), r * sin(a), z], m, .012); o.rotation.set(tilt, 0, a + pi / 2); } }
function figure(z, s, m) { const P = (x, q) => [x * s, 0, z + q * s], T = (p, r) => tube(p, r.map(v => v * s), m);
  ball(.17 * s, P(0, 1.72), m, null, 40); T([P(0, .78), P(0, 1.1), P(0, 1.5)], [.15, .17, .16]);
  T([P(-.05, .85), P(-.14, .45), P(-.16, 0)], [.12, .1, .07]); T([P(.05, .85), P(.2, .5), P(.12, 0)], [.12, .1, .07]);
  T([P(-.1, 1.42), P(-.38, 1.6), P(-.42, 2.05)], [.08, .07, .05]); T([P(.1, 1.42), P(.38, 1.6), P(.42, 2.05)], [.08, .07, .05]); }
let gm; function landMap() { if (gm) return gm; const c = document.createElement('canvas'); c.width = 1440; c.height = 720; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillRect(0, 0, 1440, 720); x.filter = 'blur(4px)'; x.fillStyle = '#fff'; for (const p of LAND) { x.beginPath(); p.forEach(([a, b]) => x.lineTo((a + 180) * 4, (90 - b) * 4)); x.fill(); } const d = x.getImageData(0, 0, 1440, 720).data; gm = (a, b) => d[(min(719, max(0, b | 0)) * 1440 + (a | 0) % 1440) * 4] / 255; return gm; }
const earth = (k, turn) => n => { const g = landMap(), lon = (Math.atan2(n[1], n[0]) * 180 / pi + 270 + turn + 360) % 360, lat = Math.asin(max(-1, min(1, n[2]))) * 180 / pi; return k * g(lon * 4, (90 - lat) * 4); };

/* ---- trophées ---- */
const T = {
  cdm() {
    const R = .60, zc = 2.72; ball(R, [0, 0, zc], GOLD(), earth(.075, 14), 480);
    const prof = smooth([[.40, .52], [.335, .85], [.33, 1.15], [.40, 1.5], [.51, 1.85], [.60, 2.2], [.655, 2.5], [.63, 2.8], [.55, 3.02]], 22);
    lathe(prof, GOLD(), 480, (u, z, r) => { const t = (z - .52) / 2.5, tw = u + 2.5 * t + .5, lobe = .5 + .5 * cos(2 * tw), folds = .045 * sin(6 * tw + 5 * t) + .022 * sin(13 * tw - 9 * t), up = max(0, (z - 1.95) / 1.05);
      r *= 1 + (.20 * lobe - .13) * (1 - .4 * up) + folds * (1 - .35 * up);
      if (up > 0) { const inner = min(r, max(sqrt(max(0, R * R - (z - zc) ** 2)) - .05, r * .85 * (1 - up))), e = cl(up / .45), se = e * e * (3 - 2 * e); r = inner + (r - inner) * (1 - se * (1 - min(1, lobe ** (1 + 5 * up) * 1.5))); } return r; });
    lathe(fillet([[0, .56], [.42, .56], [.455, .45]], .03), GOLD()); lathe(fillet([[.44, .45], [.475, .45], [.51, .34], [.48, .335]], .012), GREEN());
    lathe(fillet([[.48, .34], [.525, .335], [.55, .23], [.5, .225]], .012), GOLD()); lathe(fillet([[.5, .23], [.55, .225], [.585, .10], [.54, .095]], .012), GREEN()); lathe(fillet([[.5, .10], [.61, .095], [.625, 0], [0, 0]], .02), GOLD());
  },
  ldc() {
    const S = SILVER();
    lathe([...smooth([[.23, .62], [.36, .70], [.56, .95], [.70, 1.35], [.775, 1.8], [.80, 2.25], [.805, 2.6], [.83, 2.82], [.90, 2.95]]), ...smooth([[.905, 2.96], [.915, 2.985], [.885, 3.0], [.80, 2.85], [.76, 2.4], [.70, 1.6], [.4, .9], [0, .8]])], S, 256);
    for (const [z, r] of [[2.62, .807], [2.55, .806], [1.02, .60]]) lathe(ring(r, z), S);
    lathe(smooth([[.26, .64], [.17, .56], [.15, .47], [.19, .40], [.30, .30], [.44, .20]]), S); lathe(fillet([[.42, .21], [.49, .20], [.50, .10], [.54, .09], [.55, 0], [0, 0]], .02), S); lathe(ring(.19, .52, .035, .03), S);
    handles([[.76, 2.50], [.92, 2.82], [1.20, 3.0], [1.47, 2.82], [1.50, 2.40], [1.33, 1.96], [1.08, 1.60], [.86, 1.34], [.60, 1.18]], [.09, .11, .125, .135, .13, .115, .10, .085, .07], S, 1.5);
  },
  euro() {
    const S = SILVER();
    lathe([...smooth([[.27, .60], [.40, .72], [.56, 1.1], [.63, 1.55], [.62, 2.0], [.50, 2.38], [.37, 2.60], [.335, 2.78], [.37, 2.95], [.47, 3.09]]), ...smooth([[.475, 3.1], [.485, 3.12], [.46, 3.135], [.33, 2.95], [.28, 2.75], [0, 2.6]])], S, 256);
    for (const [z, r] of [[2.62, .362], [2.56, .392], [1.30, .605], [.98, .513]]) lathe(ring(r, z, .017), S);
    lathe(smooth([[.30, .62], [.21, .54], [.20, .46], [.27, .38], [.37, .33]]), S); lathe(fillet([[.35, .34], [.41, .335], [.43, .20], [.47, .19], [.49, .06], [.52, .05], [.53, 0], [0, 0]], .018), S);
    for (let k = 0; k < 46; k++) { const a = 2 * pi * k / 46; box(.045, .014, .19, [.572 * cos(a), .572 * sin(a), 1.14], SILVERS(), .006).rotation.set(-.24, 0, a + pi / 2); }
    handles([[.34, 2.86], [.50, 2.98], [.66, 2.94], [.73, 2.74], [.68, 2.48], [.58, 2.28], [.50, 2.24]], [.035, .042, .045, .045, .042, .038, .03], S, 1.4);
  },
  copa() {
    const S = SILVER();
    lathe(fillet([[.80, 0], [.82, .06], [.80, .10], [.77, .12], [.77, .62], [.80, .64], [.80, .70], [0, .70]], .02), WOOD()); lathe(fillet([[.62, .70], [.62, 1.18], [.65, 1.20], [.65, 1.25], [0, 1.25]], .02), WOOD());
    plates(.775, .37, .34, .26, 14, SILVERS()); plates(.625, .94, .32, .22, 13, SILVERS());
    lathe(fillet([[.40, 1.25], [.40, 1.29], [.30, 1.32], [.15, 1.42], [.11, 1.56], [.16, 1.62], [.10, 1.68], [.12, 1.72]], .03), S); bowl(1.70, 1.12, S, .66);
    for (const [z, r] of [[2.62, .655], [2.20, .60]]) lathe(ring(r, z), S);
    handles([[.60, 2.62], [.78, 2.80], [.98, 2.76], [1.05, 2.52], [.95, 2.24], [.76, 2.08], [.70, 2.18], [.60, 2.06], [.50, 1.96]], [.03, .045, .05, .05, .047, .04, .035, .04, .035], S);
  },
  lib() {
    const S = SILVER();
    lathe(fillet([[.62, 0], [.63, .08], [.59, .11], [.545, .12], [.44, 1.62], [.47, 1.64], [.47, 1.70], [0, 1.70]], .02), WOOD());
    [.32, .62, .92, 1.21, 1.47].forEach((z, i) => plates(.55 - (z - .12) * .07, z, .22 - i * .008, .20 - i * .006, 13, i % 2 ? GOLDS() : SILVERS(), .07));
    lathe(fillet([[.34, 1.70], [.34, 1.74], [.2, 1.77], [.11, 1.86], [.10, 1.94], [.15, 1.98], [.1, 2.02]], .025), S); bowl(2.0, .72, S, .60); lathe(ring(.415, 2.52, .014), S);
    lathe([...smooth([[.45, 2.79], [.42, 2.86], [.26, 2.94], [.12, 2.99], [.08, 3.05]]), [0, 3.05]], S); figure(3.04, .22, GOLD());
    handles([[.40, 2.62], [.55, 2.72], [.67, 2.62], [.66, 2.42], [.52, 2.26], [.34, 2.18]], [.022, .03, .034, .034, .03, .022], S);
  },
  ballon() {
    const ph = (1 + sqrt(5)) / 2, nz = a => { const l = Math.hypot(...a); return a.map(v => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], V = [];
    for (const a of [1, -1]) for (const b of [ph, -ph]) V.push([0, a, b], [a, b, 0], [b, 0, a]); const U = V.map(nz), F = [];
    for (let i = 0; i < 12; i++) for (let j = 0; j < i; j++) for (let k = 0; k < j; k++) if (dot(U[i], U[j]) > .4 && dot(U[j], U[k]) > .4 && dot(U[i], U[k]) > .4) F.push(nz(add(add(U[i], U[j]), U[k])));
    const N = [...U, ...F].map(([x, y, z], i) => { const a = .35, b = .22, y1 = y * cos(a) - z * sin(a), z1 = y * sin(a) + z * cos(a), d = i < 12 ? .9393 : .9149; return [(x * cos(b) - y1 * sin(b)) / d, (x * sin(b) + y1 * cos(b)) / d, z1 / d]; });
    ball(.93, [0, 0, 2.12], GOLD(), n => { let a = -9, b = -9; for (const f of N) { const d = dot(f, n); if (d > a) { b = a; a = d; } else if (d > b) b = d; } const e = a - b; return -.034 * Math.exp(-((e / .017) ** 2)) + .012 * min(1, e / .09); }, 720);
    seedv = 77; const prof = [[.0, 1.33], [.50, 1.33], [.47, 1.20], [.52, .95], [.60, .65], [.68, .35], [.74, .12], [.74, 0]].reverse(), J = prof.map(() => lin(0, 1, 22).map(() => uni(.86, 1.12)));
    surf((u, v, i) => { const [r, z] = prof[v], j = J[v][i]; return [r * j * cos(u), r * j * sin(u), z + (v > 1 && v < 6 ? (j - 1) * .35 : 0)]; }, lin(0, 2 * pi, 22, false), prof.length, GOLDS(), { flat: true });
    for (let k = 0; k < 70; k++) { const a = uni(0, 2 * pi), z = uni(.12, 1.05), r = .60 - z * .17, s = uni(.12, .26); box(s, s, s, [r * cos(a), r * sin(a), z], GOLD(), .008).rotation.set(uni(0, 3), uni(0, 3), uni(0, 3)); }
  },
  ligue() {
    const S = SILVER(), G = GOLD();
    lathe(fillet([[.60, 0], [.60, .10], [.55, .13], [.52, .15], [.50, .58], [.53, .60], [.53, .66], [0, .66]], .02), BLACK()); box(.42, .03, .24, [0, -.52, .36], G, .012);
    lathe(fillet([[.40, .66], [.40, .71], [.28, .75], [.13, .88], [.11, 1.0], [.17, 1.05], [.17, 1.09], [.11, 1.14], [.14, 1.2]], .03), G);
    lathe(smooth([[.12, 1.16], [.28, 1.24], [.44, 1.46], [.53, 1.8], [.55, 2.15], [.58, 2.42]]), S, 256);
    lathe(smooth([[.13, 1.165], [.30, 1.24], [.445, 1.44], [.50, 1.60]]), G, 480, (u, z, r) => r + .012 + .035 * abs(sin(9 * u)) * min(1, (1.62 - z) * 5));
    lathe(fillet([[.55, 2.36], [.615, 2.38], [.635, 2.48], [.60, 2.50]], .02), G); lathe(smooth([[.60, 2.49], [.55, 2.58], [.40, 2.70], [.20, 2.78], [.10, 2.86]]), S);
    lathe([...smooth([[.11, 2.85], [.07, 2.90], [.08, 2.94]]), [0, 2.95]], G); ball(.115, [0, 0, 3.03], G, null, 60);
    const v = lin(0, 10, 10, false).map(k => { const a = pi / 2 + k * pi / 5, q = k % 2 ? .09 : .215; return [q * cos(a), -.55, 2.0 + q * sin(a)]; }); geom([...v, [0, -.64, 2.0]], lin(0, 10, 10, false).map(i => [(i + 1) % 10, i, 10].reverse()), G, null, true).material = Object.assign(G.clone(), { side: 2 });
    handles([[.54, 2.30], [.72, 2.46], [.94, 2.42], [1.02, 2.16], [.95, 1.82], [.78, 1.56], [.62, 1.44], [.44, 1.50]], [.035, .05, .056, .056, .052, .045, .04, .03], G, 1.4);
  },
  coupe() {
    const S = SILVER();
    lathe(fillet([[.62, 0], [.62, .09], [.57, .12], [.54, .14], [.54, .56], [.57, .58], [.57, .64], [0, .64]], .02), WOOD()); lathe(fillet([[.53, .22], [.555, .22], [.555, .48], [.53, .48]], .006), SILVERS());
    lathe(fillet([[.44, .64], [.44, .69], [.32, .73], [.14, .92], [.10, 1.12], [.11, 1.22], [.19, 1.27], [.19, 1.32], [.11, 1.37], [.12, 1.44]], .035), S);
    lathe([...smooth([[.10, 1.40], [.34, 1.46], [.64, 1.68], [.82, 2.02], [.875, 2.35], [.90, 2.52], [.96, 2.60]]), ...smooth([[.965, 2.61], [.97, 2.625], [.93, 2.64], [.84, 2.45], [.78, 2.1], [.5, 1.7], [0, 1.55]])], S, 256);
    lathe(smooth([[.11, 1.395], [.35, 1.455], [.645, 1.67], [.755, 1.85]]), S, 640, (u, z, r) => r + .008 + .045 * abs(sin(12 * u)) * min(1, (1.87 - z) * 5));
    for (const [z, r] of [[2.28, .872], [1.93, .795]]) lathe(ring(r, z, .018), S);
    handles([[.86, 2.46], [1.02, 2.66], [1.20, 2.66], [1.29, 2.44], [1.22, 2.14], [1.04, 1.92], [.86, 1.86], [.72, 1.90]], [.035, .05, .055, .055, .05, .045, .04, .03], S, 1.4);
  },
  can() {
    const G = GOLD(); lathe(fillet([[.66, 0], [.66, .10], [.60, .13], [.50, .16], [.44, .24], [.36, .28]], .025), G);
    lathe(smooth([[.36, .26], [.27, .45], [.235, .75], [.27, 1.1], [.37, 1.5], [.52, 1.9], [.68, 2.25], [.78, 2.45]], 22), G, 480, (u, z, r) => r * (1 + .08 * abs(sin(4 * u + 2.4 * (z - .26) / 2.2)) ** .7 - .03));
    lathe(fillet([[.74, 2.42], [.82, 2.44], [.83, 2.53], [.77, 2.55], [.62, 2.40], [0, 2.3]], .02), G); ball(.60, [0, 0, 2.74], G, earth(.06, 18), 480);
  },
  europa() {
    const S = SILVER(); lathe(fillet([[.62, 0], [.63, .05], [.60, .40], [.56, .44], [0, .44]], .03), YELLOW());
    const p = [...smooth([[.42, .44], [.40, .60], [.34, .95], [.37, 1.35], [.47, 1.85], [.60, 2.4], [.72, 2.85], [.80, 3.05]], 20), [.805, 3.06], [.79, 3.075], [.74, 3.06], [.6, 2.6], [.4, 1.8], [0, 1.5]];
    lathe(p, S, 512, (u, z, r) => { const q = pi / 4, a = ((u + q / 2) % q + q) % q - q / 2; return r / Math.pow(cos(a) ** 60 + (abs(sin(a)) / Math.tan(q / 2)) ** 60, 1 / 60) * .96; });
    for (let k = 0; k < 12; k++) { const a = 2 * pi * k / 12 + .1, c = cos(a), s = sin(a), h = 1.02 + .1 * sin(k * 2.1), P = (r, o, z) => [r * c - o * s, r * s + o * c, z], o = { seg: 14 };
      tube([P(.47, -.05, .44), P(.46, -.02, .68), P(.43, .02, .85), P(.42, .03, h)], [.045, .055, .07, .055], SILVERS(), o); tube([P(.49, .09, .44), P(.47, .06, .66), P(.43, .02, .85)], [.04, .05, .06], SILVERS(), o);
      tube([P(.43, .02, h - .04), P(.46, .16, h + .02), P(.46, .22, h + .17)], [.03, .028, .022], SILVERS(), o); ball(.062, P(.43, .03, h + .1), SILVERS(), null, 28); }
  },
};
function bowl(z, s, S, lip) { const f = a => a.map(([x, y]) => [x * s, z + y * s]); lathe([...smooth(f([[.10, 0], [.24, .06], [.44, .24], [.55, .52], [.575, .82], [.60, 1.0], [lip + .04, 1.08]])), ...smooth(f([[lip + .042, 1.085], [lip + .045, 1.10], [lip, 1.11], [.54, .95], [.5, .6], [.3, .25], [0, .15]]))], S, 256); }

/* ---- studio : boîtes à lumière peintes dans l'environnement ---- */
function studio() {
  const w = 1024, h = 512, d = new Float32Array(w * h * 4);
  // [azimut°, hauteur°, demi-largeur, demi-hauteur, intensité, teinte] ; azimut 0 = face, + = droite
  const L = [[-58, 14, 17, 44, 7.5, [1, .985, .96]], [66, 10, 8, 46, 7, [.92, .96, 1]], [0, 72, 60, 13, 6, [1, 1, 1]], [14, 4, 3, 26, 1.8, [1, 1, 1]], [-135, 12, 12, 45, 6, [1, 1, 1]], [140, 12, 12, 45, 6, [1, 1, 1]]];
  const st = (e, x) => { const t = cl((e - x) / 3.5 + .5); return t * t * (3 - 2 * t); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const el = (y + .5) / h * 180 - 90, az = x / w * 360 - 180; // voir l'orientation dans shoot()
    let c = el > 0 ? mix([.20, .21, .235], [.7, .73, .8], el / 90) : mix([.06, .06, .068], [.26, .25, .24], cl(-el / 60));
    { const g = Math.exp(-(((az + 22) / 30) ** 2)) * Math.exp(-(((el - 18) / 42) ** 2)); c = c.map(v => v + 1.15 * g); }
    for (const [a, e, ha, he, I, t] of L) { const da = abs(((az - a + 540) % 360) - 180), k = st(ha, da) * st(he, abs(el - e)); if (k) c = mix(c, t.map(v => v * I), k); }
    d.set([...c, 1], (y * w + x) * 4);
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
const tone = x => { x *= .92; return cl((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)); };
const enc = x => x <= .0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - .055;

window.shoot = async (name, W = 320, SS = 2, spp = 200) => {
  MATS = {}; seedv = 1; const scene = new THREE.Scene(); grp = new THREE.Group(); grp.rotation.x = -pi / 2; scene.add(grp); T[name](); if (name === 'ldc') grp.scale.z = 1.32; scene.updateMatrixWorld(true);
  scene.environment = studio(); scene.background = null; scene.environmentRotation.y = 0;
  const H = W * 5 / 4, renderer = new THREE.WebGLRenderer({ alpha: true, premultipliedAlpha: false }); renderer.setPixelRatio(1); renderer.setSize(W * SS, H * SS); renderer.setClearAlpha(0);
  const bb = new THREE.Box3().setFromObject(grp, true), hh = bb.max.y - bb.min.y, mid = (bb.max.y + bb.min.y) / 2, tall = max(hh * 1.2, 2 * bb.max.x * 1.25 * 1.12), fov = 24, dist = tall / 2 / Math.tan(fov * pi / 360);
  const cam = new THREE.PerspectiveCamera(fov, W / H, .1, 100); cam.position.set(0, mid + dist * sin(.12), dist * cos(.12)); cam.lookAt(0, mid, 0); cam.updateMatrixWorld();
  const pt = new WebGLPathTracer(renderer); pt.tiles.set(1, 1); pt.bounces = 7; pt.filterGlossyFactor = .3; pt.renderToCanvas = false; pt.dynamicLowRes = false; pt.minSamples = 0; pt.rasterizeScene = false; pt.renderDelay = 0; pt.fadeDuration = 0;
  pt.setScene(scene, cam);
  const t0 = performance.now(); while (pt.samples < spp) { pt.renderSample(); if (Math.floor(pt.samples) % 4 === 0) await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); if (performance.now() - t0 > 60000) break; }
  const buf = new Float32Array(W * SS * H * SS * 4); renderer.readRenderTargetPixels(pt.target, 0, 0, W * SS, H * SS, buf);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), im = x.createImageData(W, H);
  let low = 0, seen = false;
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { const q = [0, 0, 0, 0];
    for (let a = 0; a < SS; a++) for (let b = 0; b < SS; b++) { const p = (((H - 1 - y) * SS + a) * W * SS + i * SS + b) * 4, al = buf[p + 3]; for (let k = 0; k < 3; k++) q[k] += enc(tone(buf[p + k])) * al; q[3] += al; }
    const al = q[3]; im.data.set([0, 1, 2].map(k => al ? q[k] / al * 255 : 0).concat(al / SS / SS * 255), (y * W + i) * 4); if (al > 0) low = y; }
  x.putImageData(im, 0, 0); document.querySelector('#o').append(c); const blob = await new Promise(r => c.toBlob(r)); await fetch('/' + name + '.png', { method: 'POST', body: blob });
  renderer.dispose(); renderer.forceContextLoss(); return [name, pt.samples | 0, performance.now() - t0 | 0, low];
};
window.names = Object.keys(T); document.title = 'prêt';
