'use strict';
// 模擬免費雲端服務在課堂中重新啟動（資料清空），檢查自動恢復
// node test/restart-e2e.js
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const PORT = 3300, BASE = `http://127.0.0.1:${PORT}`, PW = 'restart-pw';
const DATA = path.join(fs.mkdtempSync('/tmp/gdr-'), 'db.json');
let proc;
const start = () => new Promise(r => { proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, HOST: '127.0.0.1', DATA_FILE: DATA, TEACHER_PASSWORD: PW } }); proc.stdout.on('data', d => { if (String(d).includes('已啟動')) r(); }); });
const stop = () => new Promise(r => { proc.once('exit', r); proc.kill('SIGKILL'); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stepIs = (T, n) => T.waitForFunction(k => document.querySelector('#where').textContent.includes(`第 ${k} /`), n, { timeout: 30000 });

(async () => {
  await start();
  const b = await chromium.launch();
  const T = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await T.goto(BASE + '/teacher-login.html'); await T.fill('#pw', PW); await T.click('button[type=submit]');
  await T.waitForSelector('#nextLabel:has-text("開始上課")');
  const S = await (await b.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })).newPage();
  await S.goto(BASE + '/'); await S.fill('#group', '3'); await S.click('#enter'); await S.waitForSelector('#conn.online');
  // 跳到第12步（公布證據一），學生排除兩位
  await T.click('#more'); await T.selectOption('#jump', '11'); await stepIs(T, 12);
  await S.tap('#openBook'); await S.tap('.card[data-id="4"]'); await S.tap('.card[data-id="8"]');
  await T.waitForFunction(() => /第3組\s*6/.test(document.querySelector('#ansBody').textContent));
  await sleep(500);
  // 伺服器重新啟動並清空資料
  await stop(); fs.rmSync(DATA, { force: true }); await sleep(1500); await start();
  await T.waitForSelector('#next:has-text("回到第 12 步")', { timeout: 30000 });
  await T.screenshot({ path: '/tmp/shots/23-teacher-recover.png' });
  console.log('✔ 教師版面顯示「回到第 12 步」（不用重新登入）');
  await T.click('#next'); await stepIs(T, 12);
  await T.waitForFunction(() => /第3組\s*6/.test(document.querySelector('#ansBody').textContent), null, { timeout: 30000 });
  console.log('✔ 學生特徵簿自動補回（第3組仍有6位嫌疑），學生不用重新加入');
  if (await S.isVisible('#closeBook')) await S.tap('#closeBook');
  await S.waitForSelector('#main .evidence-card:has-text("小偷沒有曲面")');
  console.log('✔ 一按即回到原本步驟，學生 iPad 再次顯示證據');
  await b.close(); await stop();
})().catch(async e => { console.error('✖', e); try { await stop(); } catch (_) {} process.exit(1); });
