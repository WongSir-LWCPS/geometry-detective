'use strict';
// 瀏覽器端到端測試（需要 Playwright）：node test/e2e.js http://localhost:3000 <教師密碼> <截圖資料夾>
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('assert');
const [BASE = 'http://localhost:3100', PW = 'test1234', OUT = '/tmp/shots'] = process.argv.slice(2);
require('fs').mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('✔', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const watch = (p, name) => {
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/401|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  };

  // ---- 教師（Mac 1440×900）----
  const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const T = await tctx.newPage(); watch(T, 'teacher');
  await T.goto(BASE + '/teacher');
  assert.ok(T.url().includes('teacher-login'));
  await T.fill('#pw', 'wrong'); await T.click('button[type=submit]');
  await T.waitForSelector('#err:has-text("密碼不正確")');
  await T.fill('#pw', PW); await T.click('button[type=submit]');
  await T.waitForURL(/\/teacher$/);
  await T.waitForSelector('#conn.online');
  log('教師登入，直接進入控制台');

  const P = await tctx.newPage(); watch(P, 'projector');
  await P.setViewportSize({ width: 1280, height: 720 });
  await P.goto(BASE + '/project');
  await P.waitForSelector('#conn.online');

  // ---- 學生 ----
  const ipad = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
  async function join(ctx, g, name) {
    const pg = await ctx.newPage(); watch(pg, name);
    await pg.goto(BASE + '/?new=1');
    await pg.waitForSelector(`#group option[value="${g}"]`, { state: 'attached' });
    assert.ok(await pg.isDisabled('#enter'));
    await pg.selectOption('#group', String(g));
    await pg.click('#enter');
    await pg.waitForURL(/\/student/);
    await pg.waitForSelector('#conn.online');
    return pg;
  }
  const s1ctx = await browser.newContext(ipad);
  const H = await s1ctx.newPage();
  await H.goto(BASE + '/'); await H.waitForSelector('#group option[value="8"]', { state: 'attached' });
  await sleep(500);
  await H.screenshot({ path: `${OUT}/01-home.png` });
  await H.close();
  const S1 = await join(s1ctx, 1, 'student1');
  log('學生第1組：選組別即可加入（iPad 橫向）');
  const s2ctx = await browser.newContext({ ...ipad, viewport: { width: 820, height: 1180 } });
  const S2 = await join(s2ctx, 2, 'student2');
  log('學生第2組加入（iPad 直向）');
  await sleep(400);
  await S1.screenshot({ path: `${OUT}/02-task-waiting.png` });

  // 特徵簿
  await S1.tap('#openBook');
  await S1.waitForSelector('#bookView:not(.hidden) .card[data-id="8"]');
  await S2.tap('#openBook');
  await S2.waitForSelector('#bookView:not(.hidden) .card');
  const perRow = async pg => pg.$$eval('#grid .card', cs => { const y = cs[0].getBoundingClientRect().top; return cs.filter(c => Math.abs(c.getBoundingClientRect().top - y) < 4).length; });
  assert.equal(await perRow(S1), 4); assert.equal(await perRow(S2), 2);
  const fits = await S1.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 4);
  log('特徵簿：橫向每行4張、直向每行2張；iPad 橫向一頁看到全部8張 =', fits);

  await S1.tap('.card[data-id="4"]');
  await S1.tap('.card[data-id="8"]');
  assert.ok(await S1.$eval('.card[data-id="4"]', c => c.classList.contains('out') && getComputedStyle(c.querySelector('.stamp')).display === 'block' && c.querySelector('.badge').textContent === '沒有嫌疑'));
  assert.equal(await S1.textContent('#count'), '仍有嫌疑：6 / 8');
  await S1.screenshot({ path: `${OUT}/03-book.png` });
  await S1.tap('.card[data-id="8"]');
  assert.ok(!(await S1.$eval('.card[data-id="8"]', c => c.classList.contains('out'))));
  await S1.tap('.card[data-id="8"]');
  log('第一次點擊變灰＋「沒有嫌疑」；再點擊恢復；可重複切換');
  await sleep(300);
  assert.equal(await S2.textContent('#count'), '仍有嫌疑：8 / 8');
  await T.waitForFunction(() => document.querySelector('#groupStatus').textContent.includes('剩下6位'));
  log('第2組不受影響；教師即時看到第1組剩下6位');
  await S1.reload();
  await S1.waitForSelector('#conn.online');
  await S1.waitForFunction(() => document.querySelector('#bookCount').textContent === '仍有嫌疑：6 / 8');
  log('重新整理後排除狀態保留');

  // 故事
  await T.click('.story-ctrls [data-act="play"]');
  await P.waitForSelector('.scene:not(.paused)');
  await sleep(2500);
  await P.screenshot({ path: `${OUT}/04-projector-intro.png` });
  await T.click('.story-ctrls [data-act="nextScene"]');
  await T.click('.story-ctrls [data-act="nextScene"]');
  await T.click('.story-ctrls [data-act="nextScene"]');
  await P.waitForSelector('.scene[data-type="gemGone"]');
  await sleep(2600);
  await P.screenshot({ path: `${OUT}/05-projector-gem.png` });
  await T.click('.story-ctrls [data-act="nextScene"]');
  await sleep(3500);
  await P.screenshot({ path: `${OUT}/06-projector-suspects.png` });
  await T.click('.story-ctrls [data-act="pause"]');
  await P.waitForSelector('.scene.paused');
  log('故事：播放、下一幕、暫停同步到投影');

  // 線索
  await T.click('#stagebar button[data-stage="inv2"]');
  await S1.waitForSelector('#stageTitle:has-text("調查二")');
  assert.ok(await S1.isVisible('text=探長正在搜集證據'));
  assert.ok(await P.$eval('.scene-bg', i => i.classList.contains('hide-clue')), '泥印未公布前要模糊');
  await T.click('#stagebar button[data-stage="inv1"]');
  await T.click('[data-a="clue"]');
  await S1.waitForSelector('#main .evidence-card:has-text("小偷沒有曲面")');
  await S1.waitForSelector('#known li:has-text("沒有曲面")');
  log('線索公布前看不到（泥印圖片模糊），公布後即時出現，並加入「已知線索」');
  await T.click('#stagebar button[data-stage="inv2"]');
  await T.click('[data-a="clue"]');
  await S1.waitForSelector('#known li:has-text("有四邊形的面")');
  assert.ok(!(await P.$eval('.scene-bg', i => i.classList.contains('hide-clue'))));

  // 題目（學生在特徵簿時出現「有新題目」）
  await S1.tap('#openBook');
  await T.click('.q-row.here [data-a="open"][data-q="q3"]');
  await S1.waitForSelector('#newQ:not(.hidden)');
  await S1.tap('#newQ');
  await S1.waitForSelector('#main .q-title:has-text("四邊形泥印")');
  await S1.tap('[data-single="no"]');
  await S1.tap('.helper.frame');
  await S1.fill('textarea.reason-box', '我認為不一定，因為側面也可以是四邊形。');
  await S1.screenshot({ path: `${OUT}/07-question.png` });
  await S1.tap('#submitBtn');
  await S1.waitForSelector('.msg-ok:has-text("答案已成功提交")');
  await T.waitForSelector('#answers .ans:has-text("不一定")');
  log('學生在特徵簿時見到「有新題目」；提交後教師即時收到');
  await sleep(300);
  await S1.screenshot({ path: `${OUT}/08-answered.png` });

  await T.click('#answers [data-a="project"][data-anon="1"]');
  await P.waitForSelector('.pcard.ans:has-text("某一組偵探")');
  await T.click('.story-ctrls [data-act="nextScene"]');
  await sleep(2500);
  await P.screenshot({ path: `${OUT}/09-projector-imprint.png` });

  // 多選題
  await T.click('[data-a="open"][data-q="q4"]');
  await S2.waitForSelector('#newQ:not(.hidden)');
  await S2.tap('#closeBook');
  await S2.tap('[data-multi="1"]'); await S2.tap('[data-multi="6"]');
  await S2.tap('#submitBtn');
  await S2.waitForSelector('.msg-ok');
  await T.click('[data-a="close"][data-q="q4"]');
  await S2.waitForSelector('#main .pill:has-text("作答已關閉")');
  assert.equal(await S2.$('#submitBtn'), null);
  assert.ok(await S2.$eval('#main fieldset', f => f.disabled));
  await T.click('[data-a="reveal"][data-q="q4"]');
  await T.click('.modal [data-v="1"]');
  await S2.waitForSelector('.reveal:has-text("三角柱、四角柱、五角柱、四角錐")');
  await S2.screenshot({ path: `${OUT}/10-portrait-revealed.png` });
  await T.click('[data-a="hideQ"]');
  await S2.waitForSelector('#main .wait-q');
  log('多選題；關閉後不能提交；公布答案；隱藏題目');

  // 網絡中斷
  await S2.tap('#openBook');
  await s2ctx.setOffline(true);
  await S2.tap('.card[data-id="5"]');
  await S2.waitForSelector('#offline:not(.hidden)');
  await S2.screenshot({ path: `${OUT}/15-offline.png` });
  assert.equal(await S2.textContent('#count'), '仍有嫌疑：7 / 8');
  await s2ctx.setOffline(false);
  await S2.waitForSelector('#offline.hidden', { state: 'attached', timeout: 15000 });
  await T.waitForFunction(() => /第2組[\s\S]*剩下7位/.test(document.querySelector('#groupStatus').textContent), null, { timeout: 15000 });
  log('網絡中斷時的操作在重新連線後自動同步');

  // 最後調查及結案
  await T.click('#stagebar button[data-stage="final"]');
  await T.click('[data-a="open"][data-q="q6"]');
  await S1.waitForSelector('[data-single="A"]');
  await S1.tap('[data-single="E"]'); await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await T.waitForSelector('.scan-row:has-text("1 組選擇")');
  await T.click('[data-a="scan"][data-o="A"]');
  await S1.waitForSelector('.scan-list:has-text("2個")');
  await sleep(1500);
  await P.screenshot({ path: `${OUT}/11-projector-scanner.png` });
  log('調查問題及掃描結果');
  await T.click('#stagebar button[data-stage="report"]');
  await T.click('[data-a="open"][data-q="q7"]');
  await S1.waitForSelector('.sub-h:has-text("小偷是誰")');
  assert.ok(!(await S1.content()).includes('真相大白'));
  await S1.tap('.choices [data-single="1"]');
  await S1.tap('[data-ev="e1"]'); await S1.tap('[data-ev="e3"]');
  await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await T.click('[data-a="culprit"]');
  await T.click('.modal [data-v="1"]');
  await S1.waitForSelector('.culprit-banner');
  await P.waitForSelector('.scene[data-type="solved"]');
  await sleep(2500);
  await P.screenshot({ path: `${OUT}/12-projector-solved.png` });
  log('結案報告及公布小偷');

  const S3 = await s1ctx.newPage();
  await S3.goto(BASE + '/teacher');
  assert.ok(S3.url().includes('teacher-login'));
  log('學生裝置不能進入教師控制台');

  await T.click('.g-row[data-g="1"]');
  await T.waitForSelector('#groupModal .card.out');
  await T.screenshot({ path: `${OUT}/13-teacher-group.png` });
  await T.click('#groupModal [data-close]');
  await T.screenshot({ path: `${OUT}/14-teacher.png` });

  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const M = await join(mctx, 3, 'phone');
  await M.tap('#openBook');
  const pr = await perRow(M);
  assert.ok(pr >= 1 && pr <= 2);
  log('手機每行', pr, '張');

  if (errors.length) { console.error('瀏覽器錯誤：\n' + errors.join('\n')); process.exitCode = 1; }
  else log('沒有任何瀏覽器錯誤');
  await browser.close();
})().catch(e => { console.error('✖', e); process.exit(1); });
