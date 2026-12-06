'use strict';
// 驗收測試（伺服器 + 即時同步）：node --test test/
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gd-')), 'db.json');
const PW = 'teacher-test-pw';
let proc;

function start() {
  return new Promise((resolve, reject) => {
    proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST: '127.0.0.1', DATA_FILE: DATA, TEACHER_PASSWORD: PW } });
    proc.stdout.on('data', d => { if (String(d).includes('已啟動')) resolve(); });
    proc.on('error', reject);
  });
}
function stop() { return new Promise(r => { proc.once('exit', r); proc.kill('SIGTERM'); }); }

async function req(method, p, { body, headers = {}, cookie } = {}) {
  const res = await fetch(BASE + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = Buffer.from(await res.arrayBuffer()).toString("utf8");
  let json = null; try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text, headers: res.headers };
}

// 簡單 SSE 客戶端
function sse(p, cookie) {
  const events = [];
  const waiters = [];
  const r = http.get(BASE + p, { headers: cookie ? { Cookie: cookie } : {} }, res => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (chunk.match(/^event: (.*)$/m) || [])[1];
        const data = (chunk.match(/^data: (.*)$/m) || [])[1];
        if (ev === 'state') {
          const s = JSON.parse(data);
          events.push(s);
          waiters.splice(0).forEach(w => w());
        }
      }
    });
  });
  return {
    events, close: () => r.destroy(),
    latest: () => events[events.length - 1],
    async waitFor(pred, ms = 3000) {
      const t0 = Date.now();
      for (;;) {
        const hit = events.slice().reverse().find(pred);
        if (hit) return hit;
        if (Date.now() - t0 > ms) throw new Error('等待即時更新逾時');
        await new Promise(res => { waiters.push(res); setTimeout(res, 100); });
      }
    },
  };
}

let cookie, code, tok1, tok2;
const act = (type, extra = {}) => req('POST', `/api/teacher/session/${code}/action`, { cookie, body: { type, ...extra } });

before(async () => {
  await start();
  const r = await req('POST', '/api/teacher/login', { body: { password: PW } });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { await stop(); });

test('1. 學生不需課堂代碼，自行輸入組別名稱加入（不限組數）', async () => {
  code = 'LESSON';
  const info = await req('GET', '/api/info');
  assert.equal(info.json.className, '2C');
  const j1 = await req('POST', '/api/join', { body: { group: 1 } });
  const j2 = await req('POST', '/api/join', { body: { group: 2 } });
  assert.equal(j1.status, 200); assert.equal(j2.status, 200);
  tok1 = j1.json.token; tok2 = j2.json.token;
  assert.equal((await req('POST', '/api/join', { body: { group: '   ' } })).status, 400);
  assert.equal((await req('POST', '/api/join', { body: { group: '藍鯨組' } })).status, 400, '只接受號碼');
  assert.equal((await req('POST', '/api/join', { body: { group: '0' } })).status, 400);
  const g12 = await req('POST', '/api/join', { body: { group: '012' } });
  assert.equal(g12.json.label, '第12組', '不限組數；前置0自動去除');
  assert.equal(j1.json.label, '第1組');
  const t = (await req('GET', `/api/teacher/session/LESSON/state`, { cookie })).json;
  assert.deepEqual(t.groups.map(g => g.label), ['第1組', '第2組', '第12組']);
});

test('2. 教師開放題目，學生裝置即時顯示', async () => {
  const s1 = sse('/api/student/stream?t=' + encodeURIComponent(tok1));
  await s1.waitFor(() => true);
  assert.equal(s1.latest().question, null);
  await act('openQuestion', { qid: 'q2' });
  const st = await s1.waitFor(s => s.question && s.question.id === 'q2' && s.question.status === 'open');
  assert.equal(st.question.correct, null, '未公布前不可有答案');
  s1.close();
});

test('4. 學生提交答案，教師即時收到（並避免重複提交）', async () => {
  const t = sse(`/api/teacher/session/${code}/stream`, cookie);
  await t.waitFor(() => true);
  const body = { questionId: 'q2', answer: { choices: ['8', '4'] }, reason: '因為它們都有曲面', clientId: 'abc' };
  const r = await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok1 }, body });
  assert.equal(r.status, 200);
  const st = await t.waitFor(s => s.groups[0].answers.q2);
  assert.deepEqual(st.groups[0].answers.q2.answer.choices, ['4', '8']);
  assert.equal(st.groups[0].answers.q2.display, '圓柱、圓錐');
  const dup = await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok1 }, body });
  assert.equal(dup.json.duplicate, true);
  // 修改答案：同一組同一題只有一份答案
  await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok1 }, body: { ...body, answer: { choices: ['4'] }, clientId: 'def' } });
  const st2 = await t.waitFor(s => s.groups[0].answers.q2 && s.groups[0].answers.q2.edits === 1);
  assert.deepEqual(st2.groups[0].answers.q2.answer.choices, ['4']);
  t.close();
});

test('3. 教師關閉題目，學生不能繼續提交', async () => {
  await act('closeQuestion', { qid: 'q2' });
  const r = await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok2 }, body: { questionId: 'q2', answer: { choices: ['4'] } } });
  assert.equal(r.status, 409);
  // 未開放的題目亦不能提交
  const r2 = await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok2 }, body: { questionId: 'q7', answer: { choice: '1' } } });
  assert.equal(r2.status, 409);
});

test('5. 第1組排除圓柱，第2組不受影響', async () => {
  const s2 = sse('/api/student/stream?t=' + encodeURIComponent(tok2));
  await s2.waitFor(() => true);
  const r = await req('POST', '/api/student/eliminate', { headers: { 'X-Group-Token': tok1 }, body: { suspectId: 4, eliminated: true } });
  assert.equal(r.status, 200);
  assert.equal(r.json.elims[3], true);
  const g2 = await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok2 } });
  assert.equal(g2.json.elims[3], false);
  // 學生不能指定其他小組（伺服器只按代幣辨認小組）
  await req('POST', '/api/student/eliminate', { headers: { 'X-Group-Token': tok1 }, body: { suspectId: 8, eliminated: true, group: 2 } });
  const g2b = await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok2 } });
  assert.equal(g2b.json.elims[7], false);
  s2.close();
});

test('6+7. 排除可無限次切換（設定式操作，重送安全）', async () => {
  for (let i = 0; i < 5; i++) {
    const v = i % 2 === 0;
    const r = await req('POST', '/api/student/eliminate', { headers: { 'X-Group-Token': tok2 }, body: { suspectId: 1, eliminated: v } });
    assert.equal(r.json.elims[0], v);
  }
});

test('9. 教師切換故事場景／階段，不會重設學生答案或排除狀態', async () => {
  await act('setStage', { stage: 'inv2' });
  await act('nextScene'); await act('prevScene'); await act('replay'); await act('pause');
  await act('setStage', { stage: 'intro' });
  const g1 = await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } });
  assert.equal(g1.json.elims[3], true);
  const t = await req('GET', `/api/teacher/session/${code}/state`, { cookie });
  assert.ok(t.json.groups[0].answers.q2);
});

test('10. 教師控制台不需要密碼；跨站操作及偽造學生憑證仍被拒', async () => {
  assert.equal((await req('GET', '/teacher')).status, 200, '不用登入即可打開');
  assert.equal((await req('GET', '/teacher-login.html')).status, 302);
  assert.equal((await req('GET', `/api/teacher/session/${code}/state`)).status, 200);
  assert.equal((await req('GET', `/api/teacher/lesson`)).status, 200);
  // 學生主頁不再有「教師登入」連結
  assert.ok(!(await req('GET', '/')).text.includes('teacher-login'));
  // 跨站 POST 被拒
  assert.equal((await req('POST', `/api/teacher/session/${code}/action`, { headers: { Origin: 'http://evil.example' }, body: { type: 'pause' } })).status, 403);
  // 假代幣
  assert.equal((await req('GET', '/api/student/state', { headers: { 'X-Group-Token': code + '.fake' } })).status, 401);
});

test('11. 多部 iPad 同時連線（8組同時排除及提交）', async () => {
  const toks = [];
  for (let g = 1; g <= 8; g++) toks.push((await req('POST', '/api/join', { body: { group: g } })).json.token);
  const streams = toks.map(t => sse('/api/student/stream?t=' + encodeURIComponent(t)));
  await Promise.all(streams.map(s => s.waitFor(() => true)));
  await act('openQuestion', { qid: 'q5' });
  await Promise.all(streams.map(s => s.waitFor(x => x.question && x.question.id === 'q5' && x.question.status === 'open')));
  await Promise.all(toks.map((t, i) => Promise.all([
    req('POST', '/api/student/answer', { headers: { 'X-Group-Token': t }, body: { questionId: 'q5', answer: { choice: i % 2 ? 'yes' : 'no' } } }),
    req('POST', '/api/student/eliminate', { headers: { 'X-Group-Token': t }, body: { suspectId: (i % 8) + 1, eliminated: true } }),
  ])));
  const t = await req('GET', `/api/teacher/session/${code}/state`, { cookie });
  assert.equal(t.json.groups.filter(g => g.answers.q5).length, 8);
  assert.ok(t.json.groups.filter(g => g.online > 0).length >= 8);
  streams.forEach(s => s.close());
});

test('14 + 19. 正確答案及未公布線索不會提前傳到學生瀏覽器', async () => {
  await act('setStage', { stage: 'inv1' });
  await act('openQuestion', { qid: 'q7' });
  let s = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).text;
  for (const secret of ['小偷沒有曲面', '小偷是三角柱', '"correct":{', '真相大白', 'culpritId', '泥印呈四邊形', '5個面。', 'distinguishes']) {
    assert.ok(!s.includes(secret), '學生資料洩露：' + secret);
  }
  assert.ok(/"culprit":null/.test(s));
  // 靜態檔案不含答案
  for (const f of ['/js/student.js', '/js/common.js', '/js/scenes.js', '/js/teacher.js', '/js/project.js', '/student.html', '/index.html']) {
    const t = (await req('GET', f)).text;
    for (const secret of ['小偷沒有曲面', '泥印呈四邊形', '小偷共有5個面', 'CULPRIT']) assert.ok(!t.includes(secret), `${f} 含有 ${secret}`);
  }
  // 公布線索後才出現
  await act('releaseClue');
  s = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  assert.equal(s.stage.clue.text, '小偷沒有曲面。');
  // 公布答案後才出現
  await act('revealAnswer', { qid: 'q7' });
  s = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  assert.equal(s.question.correct.choice, '1');
  assert.equal(s.question.status, 'closed');
  assert.equal(s.culprit, null, '公布題目答案不等於公布小偷（故事）');
  await act('revealCulprit');
  s = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  assert.equal(s.culprit.name, '三角柱');
});

test('投影模式不含教師管理資料', async () => {
  const p = sse(`/api/project/${code}/stream`, cookie);
  const v = await p.waitFor(() => true);
  const txt = JSON.stringify(v);
  for (const k of ['teacherNotes', 'tokens', '"answers"', 'distinguishes']) assert.ok(!txt.includes(k), '投影資料含 ' + k);
  await act('project', { group: 1, qid: 'q2', anonymous: true });
  const v2 = await p.waitFor(x => x.projected);
  assert.equal(v2.projected.label, '某一組偵探');
  assert.equal(v2.projected.answer, '圓柱');
  p.close();
});

test('13. 教師可以匯出所有答案（CSV，Excel 可讀中文）', async () => {
  const r = await req('GET', `/api/teacher/session/${code}/export.csv`, { cookie });
  assert.equal(r.status, 200);
  assert.ok(r.text.startsWith('\uFEFF班別'));
  assert.ok(r.text.includes('2C,第1組,題目2'));
  assert.ok(r.text.includes('嫌疑人特徵簿狀態'));
});

test('8 + 12. 重新整理／伺服器重新啟動後，狀態完整恢復', async () => {
  const before = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  await new Promise(r => setTimeout(r, 400)); // 等待寫入
  await stop();
  await start();
  const after = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  assert.deepEqual(after.elims, before.elims);
  assert.equal(after.stage.id, before.stage.id);
  const r = await req('GET', `/api/teacher/session/${code}/state`, { cookie });
  assert.equal(r.status, 200, '教師登入亦應保留');
  assert.ok(r.json.groups[0].answers.q2);
});

test('課堂流程：按步驟前進及後退，狀態一致', async () => {
  const lesson = (await req('GET', '/api/teacher/lesson', { cookie })).json;
  const n = lesson.steps.length;
  const st = async () => (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  // 找出題目2開放的步驟
  const i2 = lesson.steps.findIndex(x => x.q === 'q2' && x.qMode === 'open');
  await act('goStep', { step: i2 });
  let v = await st();
  // 題目先顯示，等老師按「開始作答」
  assert.equal(v.question.id, 'q2'); assert.equal(v.question.status, 'ready');
  const g0 = (await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok1 }, body: { questionId: 'q2', answer: { choices: ['4'] } } })).status;
  assert.equal(g0, 409, '未開始前不能提交');
  assert.equal((await act('startAnswer')).status, 200);
  v = await st();
  assert.equal(v.question.status, 'open');
  // 老師控制學生打開特徵簿
  assert.equal((await act('bookCmd', { open: true })).status, 200);
  v = await st();
  assert.equal(v.bookCmd.open, true);
  assert.equal(v.stage.clue.text, '小偷沒有曲面。');
  assert.deepEqual(v.clues, ['沒有曲面']);
  // 下一步：作答關閉
  await act('goStep', { step: i2 + 1 });
  v = await st();
  assert.equal(v.question.status, 'closed');
  // 退回第1步：線索收回
  await act('goStep', { step: 0 });
  v = await st();
  assert.equal(v.stage.clue, null); assert.deepEqual(v.clues, []); assert.equal(v.question, null);
  // 最後一步之前不會公布小偷
  const ic = lesson.steps.findIndex(x => x.culprit);
  await act('goStep', { step: ic - 1 });
  assert.equal((await st()).culprit, null);
  await act('goStep', { step: ic });
  assert.equal((await st()).culprit.name, '三角柱');
  assert.equal((await act('goStep', { step: n })).status, 400);
  // 重温一步：顯示8個立體圖形；完成後才開放特徵簿
  const ir = lesson.steps.findIndex(x => x.shapes);
  await act('goStep', { step: ir - 1 });
  assert.equal((await st()).bookOpen, false);
  await act('goStep', { step: ir });
  v = await st();
  assert.equal(v.showShapes, true); assert.equal(v.bookOpen, false); assert.equal(v.prompt, '各個立體圖形有甚麼特徵？');
  await act('goStep', { step: ir + 1 });
  v = await st();
  assert.equal(v.showShapes, false); assert.equal(v.bookOpen, false, '下一步是重温特徵簿，仍未開放');
  // 重温特徵簿：老師逐項顯示
  const ib = lesson.steps.findIndex(x => x.book);
  await act('goStep', { step: ib });
  assert.equal((await st()).bookOpen, false);
  assert.equal((await act('revealFeature', { key: '1:baseCount' })).status, 200);
  assert.equal((await act('revealFeature', { key: '9:baseCount' })).status, 400);
  const pvb = sse(`/api/project/${code}/stream`, cookie);
  const pb = await pvb.waitFor(() => true);
  assert.equal(pb.featureBook, true); assert.deepEqual(pb.featureRevealed, ['1:baseCount']);
  pvb.close();
  await act('goStep', { step: ib + 1 });
  assert.equal((await st()).bookOpen, true);
  // 題目1後的小組討論頁
  const id = lesson.steps.findIndex(x => x.discuss);
  assert.equal(lesson.steps[id - 1].q, 'q1');
  assert.ok(lesson.steps[id + 1].clue);
  await act('goStep', { step: id });
  const dv = await st();
  assert.equal(dv.discuss.seconds, 0, '不用計時'); assert.equal(dv.question, null);
  // 題目5的「公布答案及解說」
  const i5 = lesson.steps.findIndex(x => x.q === 'q5' && x.reveal);
  await act('goStep', { step: i5 - 1 });
  await act('goStep', { step: i5 });
  const r5 = await st();
  assert.equal(r5.question.revealed, true); assert.match(r5.question.correct.text, /四角錐也有5個面/);
  // 公布掃描結果一步：自動顯示各組所選問題的結果
  const i6 = lesson.steps.findIndex(x => x.q === 'q6' && x.qMode === 'open');
  await act('goStep', { step: i6 });
  await act('startAnswer');
  await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok1 }, body: { questionId: 'q6', answer: { choice: 'A' } } });
  assert.deepEqual((await st()).scan, [], '未到公布一步前不顯示');
  await act('goStep', { step: i6 + 1 });
  assert.deepEqual((await st()).scan.map(x => x.reply), ['2個']);
  // 題目6：每組只看到自己所選問題的掃描結果；投影顯示各組所選
  await act('goStep', { step: i6 });
  await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok2 }, body: { questionId: 'q6', answer: { choice: 'E' } } });
  await act('goStep', { step: i6 + 1 });
  assert.deepEqual((await st()).scan.map(x => x.id), ['A']);
  assert.deepEqual((await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok2 } })).json.scan.map(x => x.id), ['E']);
  const pv = sse(`/api/project/${code}/stream`, cookie);
  assert.deepEqual((await pv.waitFor(() => true)).scan.map(x => x.id), ['A', 'E']);
  pv.close();
  // 追捕共犯：掃描結果不再顯示
  await act('goStep', { step: lesson.steps.findIndex(x => x.stage === 'acc1') });
  assert.deepEqual((await st()).scan, [], '追捕共犯時不顯示掃描結果');
});

test('口頭題目（題目1、4、8）只在投影顯示，學生 iPad 不顯示亦不能作答；所有題目不需寫原因', async () => {
  const lesson = (await req('GET', '/api/teacher/lesson', { cookie })).json;
  for (const qid of ['q1', 'q4', 'q8']) {
    const q = lesson.questions.find(x => x.id === qid);
    assert.equal(q.type, 'oral');
    await act('openQuestion', { qid });
    const v = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
    assert.equal(v.question, null, 'iPad 不顯示口頭題目');
    const p = sse(`/api/project/${code}/stream`, cookie);
    const pv = await p.waitFor(() => true);
    assert.equal(pv.question.id, qid, '投影顯示口頭題目');
    p.close();
    const r = await req('POST', '/api/student/answer', { headers: { 'X-Group-Token': tok1 }, body: { questionId: qid, answer: { text: 'x' } } });
    assert.equal(r.status, 409);
  }
  assert.ok(lesson.questions.every(q => !q.withReason && !q.frames));
});

test('免費雲端服務重新啟動並清空資料後：學生不用重新加入', async () => {
  const b1 = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json.boot;
  await stop();
  require('node:fs').rmSync(DATA, { force: true }); // 模擬資料被清空
  await start();
  const v = await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } });
  assert.equal(v.status, 200, '學生不用重新加入');
  assert.notEqual(v.json.boot, b1, '瀏覽器可偵測伺服器已重新啟動');
  const t = await req('GET', `/api/teacher/session/${code}/state`, { cookie });
  assert.equal(t.status, 200, '教師不用重新登入');
  assert.equal(t.json.step, null);
  // 偽造或竄改的憑證無效
  const bad = Buffer.from('2').toString('base64url') + tok1.slice(tok1.indexOf('.'));
  assert.equal((await req('GET', '/api/student/state', { headers: { 'X-Group-Token': bad } })).status, 401);
});

test('15. 立體圖形資料符合數學定義', async () => {
  const { suspects } = (await req('GET', '/api/suspects')).json;
  const n = { 三角形: 3, 四邊形: 4, 五邊形: 5 };
  for (const s of suspects) {
    assert.equal(s.totalFaces, s.baseCount + s.sideCount, s.name + ' 面的總數');
    if (s.name.endsWith('角柱')) { assert.equal(s.baseCount, 2); assert.equal(s.sideCount, n[s.baseShape]); assert.equal(s.sideShape, '四邊形'); assert.equal(s.hasCurvedSurface, false); }
    if (s.name.endsWith('角錐')) { assert.equal(s.baseCount, 1); assert.equal(s.sideCount, n[s.baseShape]); assert.equal(s.sideShape, '三角形'); }
    if (s.name.startsWith('圓')) { assert.equal(s.baseShape, '圓形'); assert.equal(s.hasCurvedSurface, true); assert.equal(s.sideShape, '曲面'); }
  }
  // 故事推理鏈：沒有曲面 → 有四邊形的面 → 5個面 → 只剩三角柱及四角錐
  const r1 = suspects.filter(s => !s.hasCurvedSurface);
  const r2 = r1.filter(s => s.baseShape === '四邊形' || s.sideShape === '四邊形');
  const r3 = r2.filter(s => s.totalFaces === 5);
  assert.equal(r1.length, 6);
  assert.deepEqual(r2.map(s => s.name), ['三角柱', '四角柱', '五角柱', '四角錐']);
  assert.deepEqual(r3.map(s => s.name), ['三角柱', '四角錐']);
  // 6個面：四角柱及五角錐
  assert.deepEqual(suspects.filter(s => s.totalFaces === 6).map(s => s.name), ['四角柱', '五角錐']);
});

test('重設及清除資料', async () => {
  await act('resetEliminations');
  const s = (await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).json;
  assert.ok(s.elims.every(x => x === false));
  await act('resetAll');
  const t = (await req('GET', `/api/teacher/session/${code}/state`, { cookie })).json;
  assert.equal(t.stage, 'intro');
  assert.equal(Object.keys(t.groups[0].answers).length, 0);
  assert.equal((await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } })).status, 200, '重設後學生不用重新加入');
  const d = await req('DELETE', `/api/teacher/session/${code}`, { cookie });
  assert.equal(d.status, 200);
  const after = await req('GET', '/api/student/state', { headers: { 'X-Group-Token': tok1 } });
  assert.ok(after.json.elims.every(x => !x), '清除後資料歸零');
  assert.equal((await req('GET', `/api/teacher/session/${code}/state`, { cookie })).status, 200, '清除後課堂仍然存在');
  assert.equal((await req('POST', '/api/join', { body: { group: 1 } })).status, 200);
});
