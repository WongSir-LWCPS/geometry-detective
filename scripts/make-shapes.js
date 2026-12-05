'use strict';
// 以精確 3D 幾何繪畫 8 個立體圖形（透視投影、半透明、隱藏邊虛線）
// 顏色（依照素材包說明）：底＝藍綠色，平面側面＝金黃色，曲面＝紫色
// 執行：node scripts/make-shapes.js
const fs = require('fs');
const path = require('path');

const W = 360, H = 300;
const STROKE = '#2b3350';
const COL = {
  base: { light: [120, 236, 240], dark: [16, 178, 196] },
  side: { light: [255, 214, 92], dark: [226, 156, 20] },
  curve: { light: [214, 160, 255], dark: [128, 56, 214] },
};
const deg = d => d * Math.PI / 180;
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const avg = pts => pts.reduce((s, p) => s.map((v, i) => v + p[i] / pts.length), [0, 0, 0]);
const LIGHT = norm([-0.5, 0.8, 0.6]);

function makeView(yaw, pitch, dist = 7) {
  const rot = ([x, y, z]) => {
    const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
    const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
    const y2 = y * Math.cos(pitch) - z1 * Math.sin(pitch);
    const z2 = y * Math.sin(pitch) + z1 * Math.cos(pitch);
    return [x1, y2, z2];
  };
  const proj = ([x, y, z]) => { const k = dist / (dist - z); return [x * k, y * k]; }; // 透視
  return { rot, proj, eye: [0, 0, dist] };
}

function fitter(pts2, pad = 22) {
  const xs = pts2.map(p => p[0]), ys = pts2.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * pad) / (maxX - minX), (H - 2 * pad) / (maxY - minY));
  const ox = (W - s * (maxX - minX)) / 2 - s * minX, oy = (H - s * (maxY - minY)) / 2 + s * maxY;
  return p => [+(ox + s * p[0]).toFixed(2), +(oy - s * p[1]).toFixed(2)];
}

let gid = 0;
function gradient(kind, n) {
  const c = COL[kind];
  const k = 0.55 + 0.45 * Math.max(0, dot(n, LIGHT));
  const mix = (a, b, t) => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
  const top = mix(c.light, c.dark, Math.min(1, k + 0.15)), bot = mix(c.light, c.dark, Math.max(0, k - 0.35));
  const id = 'g' + (++gid);
  return { id, def: `<linearGradient id="${id}" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="rgb(${top})"/><stop offset="1" stop-color="rgb(${bot})"/></linearGradient>` };
}

// 多面體：faces = [{ idx, kind }]
function polyhedron(verts, faces, view, opts = {}) {
  const rv = verts.map(view.rot);
  const P0 = rv.map(view.proj);
  const map = fitter(P0);
  const P = P0.map(map);
  const center = avg(rv);
  const fd = faces.map(f => {
    const pts = f.idx.map(i => rv[i]);
    let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const c = avg(pts);
    if (dot(n, sub(c, center)) < 0) n = n.map(v => -v);
    const visible = dot(n, sub(view.eye, c)) > 1e-6;
    return { ...f, n, c, visible };
  });
  const edges = new Map();
  fd.forEach(f => f.idx.forEach((v, i) => {
    const w = f.idx[(i + 1) % f.idx.length];
    const key = v < w ? `${v}-${w}` : `${w}-${v}`;
    const e = edges.get(key) || { a: v, b: w, vis: false };
    if (f.visible) e.vis = true;
    edges.set(key, e);
  }));
  let defs = '', body = '';
  if (opts.pyramid) return solidStyle(fd, edges, P);
  // 先畫背面（較淡），再畫正面（半透明），令學生隱約看到後面的底
  // 次序：後面的側面 → 前面的側面 → 底（底最後畫，令學生清楚看到藍綠色的底，包括被遮住的底）
  const rank = f => (f.kind === 'base' ? 2 : 0) + (f.visible ? 1 : 0);
  const order = fd.slice().sort((a, b) => rank(a) - rank(b) || a.c[2] - b.c[2]);
  for (const f of order) {
    const g = gradient(f.kind, f.n);
    defs += g.def;
    const op = f.kind === 'base' ? (f.visible ? 0.92 : 0.62) : (f.visible ? 0.82 : 0.9);
    body += `<polygon points="${f.idx.map(i => P[i].join(',')).join(' ')}" fill="url(#${g.id})" fill-opacity="${op}" stroke="none"/>`;
  }
  for (const e of edges.values()) if (!e.vis) body += line(P[e.a], P[e.b], true);
  for (const e of edges.values()) if (e.vis) body += line(P[e.a], P[e.b], false);
  return { defs, body };
}
// 角錐專用畫法：每個看得見的側面用不同深淺的金黃色、清楚的邊線及頂點，
// 看不見的側棱及底邊用粗虛線，令學生可以數出側面數目
function solidStyle(fd, edges, P) {
  let defs = '', body = '';
  const pts = f => f.idx.map(i => P[i].join(',')).join(' ');
  const bases = fd.filter(f => f.kind === 'base');

  // 看不見的側面：很淡
  for (const f of fd.filter(f => f.kind === 'side' && !f.visible)) body += `<polygon points="${pts(f)}" fill="rgb(255,214,92)" fill-opacity="0.18" stroke="none"/>`;
  // 看得見的側面：按左至右，深淺交替
  const vis = fd.filter(f => f.kind === 'side' && f.visible).sort((a, b) => avg2(a, P) - avg2(b, P));
  const shades = [[255, 222, 120], [236, 170, 40], [255, 205, 80], [222, 150, 22]];
  vis.forEach((f, i) => {
    const c = shades[i % shades.length];
    const id = 'pg' + (++gid);
    defs += `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(${c.map(v => Math.min(255, v + 18))})"/><stop offset="1" stop-color="rgb(${c})"/></linearGradient>`;
    body += `<polygon points="${pts(f)}" fill="url(#${id})" fill-opacity="0.93" stroke="none"/>`;
  });
  // 底：藍綠色。看得見的底不透明；被遮住的底以半透明畫在側面上面，令學生看到底的形狀
  for (const b of bases.filter(b => !b.visible)) body += `<polygon points="${pts(b)}" fill="rgb(40,200,215)" fill-opacity="0.5" stroke="none"/>`;
  for (const b of bases.filter(b => b.visible)) {
    const id = 'bg' + (++gid);
    defs += `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(140,240,245)"/><stop offset="1" stop-color="rgb(40,200,215)"/></linearGradient>`;
    body += `<polygon points="${pts(b)}" fill="url(#${id})" fill-opacity="0.95" stroke="none"/>`;
  }
  for (const e of edges.values()) if (!e.vis) body += `<line x1="${P[e.a][0]}" y1="${P[e.a][1]}" x2="${P[e.b][0]}" y2="${P[e.b][1]}" stroke="${STROKE}" stroke-width="3" stroke-dasharray="9 7" stroke-linecap="round"/>`;
  for (const e of edges.values()) if (e.vis) body += `<line x1="${P[e.a][0]}" y1="${P[e.a][1]}" x2="${P[e.b][0]}" y2="${P[e.b][1]}" stroke="${STROKE}" stroke-width="4" stroke-linecap="round"/>`;
  // 頂點
  const used = new Set(); fd.forEach(f => f.idx.forEach(i => used.add(i)));
  for (const i of used) body += `<circle cx="${P[i][0]}" cy="${P[i][1]}" r="5" fill="${STROKE}"/>`;
  return { defs, body };
}
const avg2 = (f, P) => f.idx.reduce((s, i) => s + P[i][0], 0) / f.idx.length;

const line = (a, b, hidden) => hidden
  ? `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${STROKE}" stroke-width="2.2" stroke-dasharray="7 6" stroke-linecap="round" opacity=".85"/>`
  : `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${STROKE}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

// 角柱：直立，底向下
function prism(n, view, r = 1.1, h = 1.9, phase = 0) {
  // 直立：底在下面及上面
  const ring = y => Array.from({ length: n }, (_, i) => { const a = phase + i * 2 * Math.PI / n; return [r * Math.cos(a), y, r * Math.sin(a)]; });
  const bot = ring(-h / 2), top = ring(h / 2);
  const verts = [...bot, ...top];
  const faces = [
    { idx: bot.map((_, i) => i), kind: 'base' },
    { idx: top.map((_, i) => n + i), kind: 'base' },
    ...bot.map((_, i) => ({ idx: [i, (i + 1) % n, n + (i + 1) % n, n + i], kind: 'side' })),
  ];
  return polyhedron(verts, faces, typeof view === 'function' ? view(n) : view, { pyramid: true });
}

// 角錐：直立，底在下面
function pyramid(n, view, r = 1.25, h = 2.1, phase = 0) {
  const base = Array.from({ length: n }, (_, i) => { const a = phase + i * 2 * Math.PI / n; return [r * Math.cos(a), -h / 2, r * Math.sin(a)]; });
  const verts = [...base, [0, h / 2, 0]];
  const faces = [{ idx: base.map((_, i) => i), kind: 'base' }, ...base.map((_, i) => ({ idx: [i, (i + 1) % n, n], kind: 'side' }))];
  return polyhedron(verts, faces, typeof view === 'function' ? view(n) : view, { pyramid: true });
}

// 圓柱及圓錐（直立）
const arc = (cx, cy, a, b, t0, t1, steps = 64) => Array.from({ length: steps + 1 }, (_, i) => { const t = t0 + (t1 - t0) * i / steps; return [+(cx + a * Math.cos(t)).toFixed(2), +(cy + b * Math.sin(t)).toFixed(2)]; });
const pth = pts => 'M' + pts.map(p => p.join(',')).join(' L');
const grads = () => `<linearGradient id="cv" x1="0" x2="1"><stop offset="0" stop-color="rgb(150,80,225)"/><stop offset=".4" stop-color="rgb(214,160,255)"/><stop offset="1" stop-color="rgb(110,40,200)"/></linearGradient>
  <linearGradient id="bs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgb(120,236,240)"/><stop offset="1" stop-color="rgb(16,178,196)"/></linearGradient>`;

function cylinder() {
  const cx = W / 2, a = 105, b = 30, top = 52, bot = 246;
  const front = arc(cx, bot, a, b, 0, Math.PI), back = arc(cx, bot, a, b, Math.PI, 2 * Math.PI);
  const sideP = `M${cx - a},${top} L${cx - a},${bot} ` + pth(front.slice().reverse()).replace('M', 'L') + ` L${cx + a},${top} ` + pth(arc(cx, top, a, b, 0, Math.PI)).replace('M', 'L') + ' Z';
  return { defs: grads(), body:
    `<path d="${sideP}" fill="url(#cv)" fill-opacity=".88"/>` +
    `<ellipse cx="${cx}" cy="${bot}" rx="${a}" ry="${b}" fill="url(#bs)" fill-opacity=".62"/>` +
    `<path d="${pth(back)}" fill="none" stroke="${STROKE}" stroke-width="2.2" stroke-dasharray="7 6" opacity=".85"/>` +
    `<ellipse cx="${cx}" cy="${top}" rx="${a}" ry="${b}" fill="url(#bs)" stroke="${STROKE}" stroke-width="3"/>` +
    `<path d="${pth(front)}" fill="none" stroke="${STROKE}" stroke-width="3"/>` +
    line([cx - a, top], [cx - a, bot], false) + line([cx + a, top], [cx + a, bot], false) };
}

function cone() {
  const cx = W / 2, a = 120, b = 34, bot = 244, apex = [cx, 26];
  const tang = []; let prev = null;
  for (let i = 0; i <= 3600; i++) {
    const t = i / 3600 * 2 * Math.PI;
    const Px = cx + a * Math.cos(t), Py = bot + b * Math.sin(t);
    const v = (Px - apex[0]) * (b * Math.cos(t)) - (Py - apex[1]) * (-a * Math.sin(t));
    if (prev !== null && Math.sign(v) !== Math.sign(prev)) tang.push(t);
    prev = v;
  }
  const [tA, tB] = [Math.min(...tang), Math.max(...tang)];
  const front = arc(cx, bot, a, b, tB, tA + 2 * Math.PI), back = arc(cx, bot, a, b, tA, tB);
  const p1 = front[0], p2 = front[front.length - 1];
  const body = `M${apex.join(',')} L${p1.join(',')} ` + pth(front).replace('M', 'L') + ' Z';
  return { defs: grads(), body:
    `<path d="${body}" fill="url(#cv)" fill-opacity=".88"/>` +
    `<ellipse cx="${cx}" cy="${bot}" rx="${a}" ry="${b}" fill="url(#bs)" fill-opacity=".62"/>` +
    `<path d="${pth(back)}" fill="none" stroke="${STROKE}" stroke-width="2.2" stroke-dasharray="7 6" opacity=".85"/>` +
    `<path d="${pth(front)}" fill="none" stroke="${STROKE}" stroke-width="3"/>` +
    line(apex, p1, false) + line(apex, p2, false) };
}

const prismView = n => makeView(deg({3: 12, 4: 22, 5: 36}[n]), deg(20), 14);
const pyrView = n => makeView(deg({3: 12, 4: 22, 5: 36}[n]), deg(17), 14);
const shapes = {
  'triangular-prism': ['三角柱', prism(3, prismView, 1.2, 1.8, deg(90))],
  'quadrilateral-prism': ['四角柱', prism(4, prismView, 1.15, 1.9, deg(45))],
  'pentagonal-prism': ['五角柱', prism(5, prismView, 1.15, 1.7, deg(90))],
  cylinder: ['圓柱', cylinder()],
  'triangular-pyramid': ['三角錐', pyramid(3, pyrView, 1.5, 2.0, deg(90))],
  'quadrilateral-pyramid': ['四角錐', pyramid(4, pyrView, 1.45, 2.0, deg(45))],
  'pentagonal-pyramid': ['五角錐', pyramid(5, pyrView, 1.45, 2.0, deg(90))],
  cone: ['圓錐', cone()],
};
const out = path.join(__dirname, '..', 'public', 'assets', 'suspects');
fs.mkdirSync(out, { recursive: true });
for (const [file, [title, g]] of Object.entries(shapes)) {
  fs.writeFileSync(path.join(out, file + '.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}"><title>${title}</title><defs>${g.defs}</defs>${g.body}</svg>\n`);
}
console.log('已產生', Object.keys(shapes).length, '個精確立體圖形 →', out);
