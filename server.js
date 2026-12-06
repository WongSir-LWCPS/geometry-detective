'use strict';
// =====================================================================
// 立體圖形星球：神秘寶石失竊案 — 伺服器
// 只使用 Node.js 內建模組（不需要 npm install）
// 即時同步：Server-Sent Events（SSE），iPad Safari 原生支援並會自動重新連線
// =====================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./lib/store');
const S = require('./lib/state');
const L = require('./lib/lesson');

// ---------- 設定 ----------
loadDotEnv(path.join(__dirname, '.env'));
const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
// 只有一節固定課堂（不需要課堂代碼）
const CODE = 'LESSON';
const CLASS_NAME = process.env.CLASS_NAME || '2C';
let TEACHER_PASSWORD = process.env.TEACHER_PASSWORD || '';
// 預設不需要教師密碼。如日後想重新加上密碼，設定 REQUIRE_TEACHER_LOGIN=yes 及 TEACHER_PASSWORD
const REQUIRE_LOGIN = /^(1|yes|true)$/i.test(process.env.REQUIRE_TEACHER_LOGIN || '') && TEACHER_PASSWORD.length >= 6;
const TEACHER_TTL = 12 * 3600 * 1000;
// 登入憑證以 HMAC 簽署（不用儲存在伺服器），伺服器重新啟動後仍然有效
const SIGN_KEY = crypto.createHash('sha256').update('gd-sign:' + (process.env.SIGN_SECRET || TEACHER_PASSWORD || 'geometry-detective')).digest();
const sign = v => crypto.createHmac('sha256', SIGN_KEY).update(v).digest('base64url').slice(0, 32);
const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// 每次伺服器啟動有不同編號，讓瀏覽器知道伺服器曾經重新啟動
const BOOT_ID = crypto.randomBytes(6).toString('hex');
const PUBLIC_DIR = path.join(__dirname, 'public');

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const store = new Store(DATA_FILE);
const db = store.data;

// ---------- 固定課堂 ----------
function freshLesson() {
  const s = S.createSession({}, { className: CLASS_NAME });
  s.code = CODE;
  return s;
}
for (const k of Object.keys(db.sessions)) if (k !== CODE) delete db.sessions[k]; // 舊版本的多課堂資料
if (!db.sessions[CODE]) db.sessions[CODE] = freshLesson();
db.sessions[CODE].className = CLASS_NAME;
store.save();
const lesson = () => db.sessions[CODE];

// ---------- 清除過期的教師登入 ----------
function purgeOld() {
  const now = Date.now();
  db.teacherTokens = {};
  store.save();
}
purgeOld();
setInterval(purgeOld, 3600 * 1000).unref();

// ---------- SSE 連線管理 ----------
// clients: code -> Set of { res, role, group }
const clients = new Map();
function addClient(code, c) {
  if (!clients.has(code)) clients.set(code, new Set());
  clients.get(code).add(c);
}
function removeClient(code, c) {
  const set = clients.get(code);
  if (set) { set.delete(c); if (!set.size) clients.delete(code); }
}
function onlineChecker(code) {
  const set = clients.get(code) || new Set();
  return g => { let n = 0; for (const c of set) if (c.role === 'student' && c.group === g) n++; return n; };
}
function viewFor(s, c) {
  const v = c.role === 'student' ? S.studentView(s, c.group) : c.role === 'projector' ? S.projectorView(s) : S.teacherView(s, onlineChecker(s.code));
  v.boot = BOOT_ID;
  return v;
}
function send(c, event, data) {
  try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (_) { /* 連線已中斷 */ }
}
const pending = new Map();
function broadcast(code, onlyTeachers = false) {
  // 合併 40ms 內的多次變更，減少流量
  const key = code + (onlyTeachers ? ':t' : '');
  if (pending.has(code) || pending.has(key)) return;
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    const s = db.sessions[code];
    const set = clients.get(code);
    if (!set) return;
    for (const c of set) {
      if (!s) { send(c, 'ended', {}); continue; }
      if (onlyTeachers && c.role !== 'teacher') continue;
      send(c, 'state', viewFor(s, c));
    }
  }, 40));
}
setInterval(() => {
  for (const set of clients.values()) for (const c of set) send(c, 'ping', { t: Date.now() });
}, 15000).unref();

function openStream(req, res, code, role, group) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  const c = { res, role, group };
  addClient(code, c);
  const s = db.sessions[code];
  send(c, 'state', viewFor(s, c));
  if (role === 'student') broadcast(code, true); // 更新教師端的在線狀態
  req.on('close', () => { removeClient(code, c); if (role === 'student') broadcast(code, true); });
}

// ---------- HTTP 工具 ----------
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
};
function json(res, code, obj, extra = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS, ...extra });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', d => { size += d.length; if (size > 16384) { reject(new Error('too large')); req.destroy(); } else chunks.push(d); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function isHttps(req) { return req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted; }
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch (_) { return false; }
}
function teacherAuthed(req) {
  if (!REQUIRE_LOGIN) return true;
  const t = cookies(req).gd_teacher;
  if (!t) return false;
  const [exp, sig] = t.split('.');
  if (!exp || !sig || !safeEq(sig, sign('t.' + exp))) return false;
  return Number(exp) > Date.now();
}
function studentFromToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [g64, nonce, sig] = token.split('.');
  if (!g64 || !nonce || !sig || !safeEq(sig, sign(`s.${g64}.${nonce}`))) return null;
  let name;
  try { name = Buffer.from(g64, 'base64url').toString('utf8'); } catch (_) { return null; }
  if (!name || S.cleanGroupName(name) !== name) return null;
  return { s: lesson(), group: name };
}

// 登入嘗試限制
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter(t => now - t < 5 * 60000);
  attempts.set(ip, a);
  return a.length >= 10;
}

// ---------- 靜態檔案 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('找不到頁面'); }
    const ext = path.extname(file);
    // 有版本號的圖片可長期快取；其他檔案每次都向伺服器確認是否有更新
    const versioned = /[?&]v=/.test(req.url);
    const lastMod = st.mtime.toUTCString();
    if (!versioned && req.headers['if-modified-since'] === lastMod) { res.writeHead(304); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache', 'Last-Modified': lastMod, ...SEC_HEADERS });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- CSV ----------
function csvCell(v) { const t = String(v == null ? '' : v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
function fmtTime(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', hour12: false });
}
function exportCsv(s) {
  const rows = [['班別', '小組', '題目編號', '題目', '答案', '原因', '首次提交時間', '最後修改時間']];
  const names = S.groupNames(s);
  for (const g of names) {
    for (const q of L.QUESTIONS) {
      const a = (s.answers[g] || {})[q.id];
      if (!a) continue;
      rows.push([s.className, S.groupLabel(g), q.label, q.prompt, S.formatAnswer(q, a), a.reason, fmtTime(a.firstAt), fmtTime(a.updatedAt)]);
    }
  }
  rows.push([]);
  rows.push(['嫌疑人特徵簿狀態（小偷案件）', '小組', '仍有嫌疑', '保留', '已排除']);
  for (const g of names) {
    const el = s.elims[g] || S.blankElims();
    const keep = L.SUSPECTS.filter((x, i) => !el[i]).map(x => x.name).join('、');
    const out = L.SUSPECTS.filter((x, i) => el[i]).map(x => x.name).join('、');
    rows.push(['', S.groupLabel(g), `${el.filter(x => !x).length} / 8`, keep, out]);
  }
  return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

// ---------- 路由 ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const method = req.method;

  if (method === 'POST' && !sameOrigin(req)) return json(res, 403, { error: '來源不正確' });

  // ===== 公開 =====
  if (p === '/api/health') return json(res, 200, { ok: true, time: Date.now() });

  if (p === '/api/suspects' && method === 'GET') return json(res, 200, { suspects: L.SUSPECTS });

  let m;
  if (p === '/api/info' && method === 'GET') {
    const s = lesson();
    return json(res, 200, { className: s.className });
  }

  if (p === '/api/join' && method === 'POST') {
    const b = await readBody(req);
    const s = lesson();
    // 組別只需輸入號碼（不限組數）
    const raw = String(b.group == null ? '' : b.group).normalize('NFKC').trim();
    if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1) return json(res, 400, { error: '請輸入組別號碼，例如 1' });
    const name = String(Number(raw));
    if (!s.groups[name] && Object.keys(s.groups).length >= 999) return json(res, 400, { error: '組別太多，請問老師' });
    const g64 = Buffer.from(name, 'utf8').toString('base64url');
    const nonce = crypto.randomBytes(12).toString('base64url');
    const token = `${g64}.${nonce}.${sign(`s.${g64}.${nonce}`)}`;
    s.groups[name] ||= { joinedAt: Date.now(), lastSeen: Date.now() };
    s.rev++;
    store.save();
    broadcast(CODE);
    return json(res, 200, { token, group: name, label: S.groupLabel(name), className: s.className });
  }

  // ===== 學生 =====
  if (p.startsWith('/api/student/')) {
    const token = req.headers['x-group-token'] || url.searchParams.get('t');
    const who = studentFromToken(token);
    if (!who) return json(res, 401, { error: '請重新輸入課堂代碼' });
    const { s, group } = who;
    if (!s.groups[group]) { s.groups[group] = { joinedAt: Date.now() }; broadcast(CODE, true); }
    s.groups[group].lastSeen = Date.now();

    if (p === '/api/student/stream' && method === 'GET') return openStream(req, res, s.code, 'student', group);
    if (p === '/api/student/state' && method === 'GET') return json(res, 200, { ...S.studentView(s, group), boot: BOOT_ID });

    if (p === '/api/student/eliminate' && method === 'POST') {
      const b = await readBody(req);
      const idx = L.SUSPECTS.findIndex(x => x.id === Number(b.suspectId));
      if (idx < 0 || typeof b.eliminated !== 'boolean') return json(res, 400, { error: '資料不正確' });
      const book = S.elimsFor(s);
      const el = book[group] || (book[group] = S.blankElims());
      el[idx] = b.eliminated; // 直接設定狀態（重送也安全）
      s.rev++;
      store.save();
      broadcast(s.code);
      return json(res, 200, { ok: true, elims: el });
    }

    if (p === '/api/student/answer' && method === 'POST') {
      const b = await readBody(req);
      const q = L.QUESTION_BY_ID[b.questionId];
      if (!q) return json(res, 400, { error: '題目不正確' });
      if (s.questions[q.id].status !== 'open') return json(res, 409, { error: '這條題目已關閉，不能再提交。' });
      const v = S.validateAnswer(q, b);
      if (v.error) return json(res, 400, { error: v.error });
      const ga = s.answers[group] || (s.answers[group] = {});
      const prev = ga[q.id];
      const clientId = String(b.clientId || '').slice(0, 64);
      if (prev && clientId && prev.clientId === clientId) return json(res, 200, { ok: true, duplicate: true, answer: prev });
      const now = Date.now();
      ga[q.id] = { answer: v.answer, reason: v.reason, firstAt: prev ? prev.firstAt : now, updatedAt: now, clientId, edits: prev ? (prev.edits || 0) + 1 : 0 };
      s.rev++;
      store.save();
      broadcast(s.code);
      return json(res, 200, { ok: true, answer: ga[q.id] });
    }
    return json(res, 404, { error: 'not found' });
  }

  // ===== 教師登入 =====
  if (p === '/api/teacher/login' && method === 'POST') {
    const ip = req.socket.remoteAddress;
    if (tooManyAttempts(ip)) return json(res, 429, { error: '嘗試次數太多，請5分鐘後再試。' });
    const b = await readBody(req);
    const given = Buffer.from(String(b.password || ''));
    const real = Buffer.from(TEACHER_PASSWORD);
    const ok = given.length === real.length && crypto.timingSafeEqual(given, real);
    if (!ok) { attempts.get(ip).push(Date.now()); return json(res, 401, { error: '密碼不正確' }); }
    const exp = String(Date.now() + TEACHER_TTL);
    const t = `${exp}.${sign('t.' + exp)}`;
    const cookie = `gd_teacher=${t}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${TEACHER_TTL / 1000}${isHttps(req) ? '; Secure' : ''}`;
    return json(res, 200, { ok: true }, { 'Set-Cookie': cookie });
  }
  if (p === '/api/teacher/logout' && method === 'POST') {
    return json(res, 200, { ok: true }, { 'Set-Cookie': 'gd_teacher=; HttpOnly; Path=/; Max-Age=0' });
  }

  // ===== 教師（以下全部需要權限，由伺服器驗證） =====
  if (p.startsWith('/api/teacher/') || p.startsWith('/api/project/')) {
    if (!teacherAuthed(req)) return json(res, 401, { error: '請先登入教師帳戶' });

    if (p === '/api/teacher/me') return json(res, 200, { ok: true });
    if (p === '/api/teacher/lesson') return json(res, 200, S.lessonForTeacher());


    if ((m = p.match(/^\/api\/project\/([A-Z0-9]{6})\/stream$/))) {
      if (!db.sessions[m[1]]) return json(res, 404, { error: '找不到課堂' });
      return openStream(req, res, m[1], 'projector');
    }

    if ((m = p.match(/^\/api\/teacher\/session\/([A-Z0-9]{6})(\/[a-z.]+)?$/))) {
      const code = m[1];
      const sub = m[2] || '';
      const s = db.sessions[code];
      if (!s) return json(res, 404, { error: '找不到課堂' });

      if (sub === '' && method === 'DELETE') {
        // 清除所有學生資料：課堂回到起點，各組需要重新選擇組別
        db.sessions[CODE] = freshLesson();
        store.save();
        for (const c of clients.get(CODE) || []) {
          if (c.role === 'student') { send(c, 'ended', {}); try { c.res.end(); } catch (_) {} }
        }
        broadcast(CODE);
        return json(res, 200, { ok: true });
      }
      if (sub === '/stream') return openStream(req, res, code, 'teacher');
      if (sub === '/state') return json(res, 200, { ...S.teacherView(s, onlineChecker(code)), boot: BOOT_ID });
      if (sub === '/action' && method === 'POST') {
        const b = await readBody(req);
        const err = S.applyTeacherAction(s, b);
        if (err) return json(res, 400, { error: err });
        store.save();
        broadcast(code);
        return json(res, 200, { ok: true, rev: s.rev });
      }
      if (sub === '/export.csv') {
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="answers-${s.className}-${new Date().toISOString().slice(0, 10)}.csv"`,
          'Cache-Control': 'no-store', ...SEC_HEADERS,
        });
        return res.end(exportCsv(s));
      }
    }
    return json(res, 404, { error: 'not found' });
  }

  // ===== 頁面 =====
  if (method !== 'GET' && method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (p === '/teacher-login.html' && !REQUIRE_LOGIN) { res.writeHead(302, { Location: '/teacher' }); return res.end(); }
  if (p === '/teacher' || p === '/project') {
    if (!teacherAuthed(req)) { res.writeHead(302, { Location: '/teacher-login.html' }); return res.end(); }
    return serveStatic(req, res, p + '.html');
  }
  if (p === '/teacher.html' || p === '/project.html') { res.writeHead(302, { Location: p.replace('.html', '') }); return res.end(); }
  if (p === '/student') return serveStatic(req, res, '/student.html');
  return serveStatic(req, res, p);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    console.error(err);
    if (!res.headersSent) json(res, 400, { error: '要求格式不正確' });
    else res.end();
  });
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 0; // SSE 長連線

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    const os = require('os');
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    console.log('\n🔍 立體圖形星球：神秘寶石失竊案 已啟動');
    console.log(`   本機：      http://localhost:${PORT}`);
    ips.forEach(ip => console.log(`   iPad 連線： http://${ip}:${PORT}`));
    console.log(`   教師控制台：http://localhost:${PORT}/teacher\n`);
  });
  const shutdown = () => { store.flush(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { server, db, store, setPassword: p => { TEACHER_PASSWORD = p; } };
