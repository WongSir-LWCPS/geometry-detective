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

  // ---- 教師 ----
  const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // 測試瀏覽器沒有真正的語音：以替身記錄會讀出的內容
  await tctx.addInitScript(() => {
    window.__spoken = [];
    window.__sfxLog = [];
    const voice = { name: 'Sinji', lang: 'zh-HK', localService: true };
    const fake = { speaking: false, paused: false, getVoices: () => [voice], cancel() { window.__spoken.push('<cancel>'); }, pause() {}, resume() {},
      speak(u) { window.__spoken.push(`${u.lang}|${u.voice && u.voice.name}|${u.text}`); }, addEventListener() {} };
    Object.defineProperty(window, 'speechSynthesis', { value: fake });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  });
  const T = await tctx.newPage(); watch(T, 'teacher');
  await T.goto(BASE + '/teacher');
  assert.ok(T.url().endsWith('/teacher'), '不需要密碼');
  await T.waitForSelector('#nextLabel:has-text("開始上課")');
  log('教師控制台不需要密碼');
  const P = await tctx.newPage(); watch(P, 'projector');
  await P.setViewportSize({ width: 1280, height: 720 });
  await P.goto(BASE + '/project');
  await P.waitForSelector('#conn.online');

  // ---- 學生：自行輸入組號 ----
  const ipad = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
  async function join(ctx, g, name) {
    const pg = await ctx.newPage(); watch(pg, name);
    await pg.goto(BASE + '/?new=1');
    assert.ok(await pg.isDisabled('#enter'));
    await pg.fill('#group', String(g));
    await pg.click('#enter');
    await pg.waitForURL(/\/student/);
    await pg.waitForSelector('#conn.online');
    return pg;
  }
  const s1ctx = await browser.newContext(ipad);
  const H = await s1ctx.newPage();
  await H.goto(BASE + '/?new=1');
  await H.type('#group', '第一組');
  assert.equal(await H.inputValue('#group'), '', '只可輸入號碼');
  assert.ok(await H.isDisabled('#enter'));
  await H.type('#group', '3');
  await sleep(400);
  await H.screenshot({ path: `${OUT}/01-home.png` });
  await H.close();
  log('組別：只可輸入號碼');
  const S1 = await join(s1ctx, 1, 'student1');
  const s2ctx = await browser.newContext({ ...ipad, viewport: { width: 820, height: 1180 } });
  const S2 = await join(s2ctx, 2, 'student2');
  log('學生輸入組別號碼加入（iPad 橫向及直向）');
  await T.waitForSelector('#where:has-text("已加入 2 組")');
  assert.ok(await S1.isDisabled('#openBook'), '未完成重温前不能打開特徵簿');

  // ===== 教師只按「下一步」 =====
  const at = () => T.textContent('#where');
  // 題目等待中時，按鈕變成「開始作答」：自動按一下（除非 manual）
  const startIfReady = async () => {
    if (await T.$('#next.start')) { await T.click('#next'); await T.waitForSelector('#next:not(.start)'); await sleep(320); }
  };
  const next = async (manual = false) => { const c = await at(); await T.click('#next'); await T.waitForFunction(x => document.querySelector('#where').textContent !== x, c); await sleep(320); if (!manual) await startIfReady(); };
  // ⋯ 選單 → 章節 → 步驟
  const jumpTo = async (chapter, text) => {
    await T.click('#more');
    await T.click(`.chapters .ch:has-text("${chapter}")`);
    const btn = T.locator('.jump-steps .st', { hasText: text }).first();
    const n = Number(await btn.locator('b').textContent());
    await btn.click();
    return n - 1;
  };
  const stepIs = n => T.waitForFunction(k => document.querySelector('#where').textContent.includes(`第 ${k} /`), n);
  await T.screenshot({ path: `${OUT}/20-teacher-start.png` });
  await next(); await stepIs(1);
  await P.waitForSelector('.scene[data-type="planet"]:not(.paused)');
  await sleep(2000); await P.screenshot({ path: `${OUT}/04-projector-intro.png` });
  const spoken = () => T.evaluate(() => window.__spoken.join('\n'));
  assert.ok((await spoken()).includes('zh-HK|Sinji|在遙遠的立體圖形星球上'), '故事以粵語讀出');
  log('開始上課：故事自動播放，並以廣東話讀出旁白');
  for (let i = 0; i < 6; i++) await next();
  await stepIs(7);
  await S1.waitForSelector('#main .shapes-grid figure:nth-child(8)');
  await T.waitForSelector('#stage .st-shapes figure:nth-child(8)');
  assert.ok(await S1.isDisabled('#openBook'));
  await sleep(500);
  await S1.screenshot({ path: `${OUT}/05-student-shapes.png` });
  await T.screenshot({ path: `${OUT}/06-teacher-shapes.png` });
  log('重温：學生及老師畫面同時顯示8個立體圖形；特徵簿仍未開放');
  // 第8步：老師逐項顯示特徵簿答案
  await next(); await stepIs(8);
  await T.waitForSelector('#stage .fbook .fcard:nth-child(8)');
  assert.equal(await T.$$eval('#stage .fval.on', b => b.length), 0, '答案暫時隱藏');
  assert.equal(await T.$$eval('#stage .fval', b => b.filter(x => x.textContent === '？').length), 48);
  await T.click('#stage .fval[data-feat="1:baseCount"]');
  await T.waitForSelector('#stage .fval.on[data-feat="1:baseCount"]:has-text("2")');
  await P.waitForSelector('#stage .fval.on[data-feat="1:baseCount"]');
  assert.equal(await T.$$eval('#stage .fall', b => b.length), 8, '每張卡都有「顯示全部特徵」按鈕');
  assert.equal(await P.$$eval('#stage .fall', b => b.filter(x => x.offsetParent).length), 0, '投影畫面不顯示按鈕');
  await T.click('#stage .fname[data-feat="4:*"] .fall');
  await T.waitForFunction(() => document.querySelectorAll('#stage .fval.on[data-feat^="4:"]').length === 6);
  await T.waitForFunction(() => !document.querySelector('#stage .fname[data-feat="4:*"] .fall'));
  assert.ok(await S1.isDisabled('#openBook'));
  await S1.waitForSelector('#main .shapes-title:has-text("一起完成嫌疑人特徵簿")');
  await T.screenshot({ path: `${OUT}/08-teacher-featurebook.png` });
  log('重温特徵簿：答案暫時隱藏，老師點一下逐項顯示（亦可整張卡）；投影同步');
  await next(); await stepIs(9);
  await S1.waitForSelector('#openBook:not([disabled])');
  log('完成重温特徵簿後，學生特徵簿開放');

  // 特徵簿
  await S1.tap('#openBook'); await S1.waitForSelector('#bookView:not(.hidden) .card[data-id="8"]');
  await S2.tap('#openBook'); await S2.waitForSelector('#bookView:not(.hidden) .card');
  const perRow = async pg => pg.$$eval('#grid .card', cs => { const y = cs[0].getBoundingClientRect().top; return cs.filter(c => Math.abs(c.getBoundingClientRect().top - y) < 4).length; });
  assert.equal(await perRow(S1), 4); assert.equal(await perRow(S2), 2);
  await S1.tap('.card[data-id="4"]'); await S1.tap('.card[data-id="8"]');
  await sleep(200);
  assert.ok(await S1.$eval('.card[data-id="4"]', c => c.classList.contains('out') && c.querySelector('.badge').textContent === '沒有嫌疑'));
  assert.equal(await S1.textContent('#count'), '仍有嫌疑：6 / 8');
  await S1.tap('.card[data-id="8"]'); await sleep(150);
  assert.ok(!(await S1.$eval('.card[data-id="8"]', c => c.classList.contains('out'))));
  await S1.tap('.card[data-id="8"]');
  await sleep(300);
  assert.equal(await S2.textContent('#count'), '仍有嫌疑：8 / 8');
  log('特徵簿：排除、恢復；各組獨立');
  await S1.reload(); await S1.waitForSelector('#conn.online');
  await S1.waitForFunction(() => document.querySelector('#bookCount').textContent === '仍有嫌疑：6 / 8');
  log('重新整理後保留');

  await T.waitForSelector('#ansBody:has-text("各組仍有嫌疑人數")', { state: 'attached' });
  await next();
  await stepIs(10);
  await P.waitForSelector('#stage .focus-card:has-text("你需要知道小偷的甚麼資料")');
  await sleep(300);
  assert.equal(await S1.$('#main .q-title'), null, 'iPad 不應顯示題目1');
  await T.screenshot({ path: `${OUT}/21-teacher-oral.png` });
  await T.waitForSelector('#stage .focus-card:has-text("你需要知道小偷的甚麼資料")');
  await T.waitForFunction(() => window.__spoken.some(x => x.includes('題目1：你需要知道小偷的甚麼資料？')));
  assert.ok(!(await spoken()).includes('請口頭回答') && !(await spoken()).includes('請在 iPad 作答'), '旁白不提醒回答方式');
  log('題目1：在教師主畫面及投影以大字顯示，iPad 不顯示；廣東話讀出題目');

  // 第11步：小組討論頁（倒數計時）
  await next(); await stepIs(11);
  await T.waitForSelector('#stage .discuss-card:has-text("小組討論")');
  await S1.waitForSelector('#main .discuss:has-text("小組討論")');
  assert.equal(await T.$('#stage .timer'), null, '不用計時');
  assert.equal(await S1.$('#dTimer'), null);
  await T.screenshot({ path: `${OUT}/09-teacher-discuss.png` });
  log('題目1之後：小組討論頁（不計時）');
  await next(); await stepIs(12);
  await T.waitForSelector('#stage .clue-banner:has-text("六個調查方向")');
  log('討論後才顯示六個調查方向');

  await next(); await next(); await stepIs(14);
  await S1.waitForSelector('#main .evidence-card:has-text("小偷沒有曲面")');
  await next(true); await stepIs(15);
  await S1.waitForSelector('#main .q-title:has-text("應排除哪些嫌疑人")');
  // 老師未按「開始作答」：學生不能揀選
  await S1.waitForSelector('#main .q-status:has-text("等老師說「開始」")');
  assert.ok(await S1.$eval('#main fieldset', f => f.disabled), '未開始時不能揀選');
  assert.equal(await S1.$('#submitBtn'), null);
  await T.waitForSelector('#stage .tag.wait');
  await T.waitForSelector('#next.start #nextLabel:has-text("開始作答")');
  await T.screenshot({ path: `${OUT}/15-teacher-ready.png` });
  await S1.screenshot({ path: `${OUT}/15-student-ready.png` });
  await T.click('#next');
  await S1.waitForSelector('#main .q-status:has-text("正在作答")');
  await T.waitForSelector('#stage .tag.ipad');
  await T.waitForSelector('#next:not(.start) #nextLabel:has-text("下一步")');
  assert.ok(await T.evaluate(() => window.__sfxLog.includes('bell')), '開始作答有鐘聲');
  log('題目先顯示；老師按「開始作答」後學生才可以揀選');
  await sleep(320);
  assert.equal(await S1.$('textarea'), null);
  assert.equal(await S1.$$eval('#main .choice img', i => i.length), 8, '答案旁顯示立體圖形');
  await T.evaluate(() => { window.__card = document.querySelector('#stage .focus-card'); });
  await S1.tap('[data-multi="4"]'); await S1.tap('[data-multi="8"]');
  await S1.screenshot({ path: `${OUT}/07-question.png` });
  await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await T.waitForSelector('#ansBody .ans:has-text("圓柱、圓錐")', { state: 'attached' });
  assert.equal(await T.$$eval('#ansBody .ans-img', i => i.length), 2, '老師答案旁亦顯示立體圖形');
  await T.click('#ansBtn');
  await T.waitForSelector('#ansBtn:has-text("已提交 1/")');
  assert.ok(await T.evaluate(() => window.__card === document.querySelector('#stage .focus-card')), '題目卡沒有重新繪畫（不會閃動）');
  assert.ok((await T.textContent('#stage .prog')).startsWith('1 /'));
  await T.screenshot({ path: `${OUT}/22-teacher-answers.png` });
  await T.click('#ansBtn');
  log('題目2：學生選擇；教師即時看到答案；畫面不會閃動');
  // 老師控制所有學生打開／收起特徵簿
  await T.click('#bookBtn');
  await S1.waitForSelector('#bookView:not(.hidden)'); await S2.waitForSelector('#bookView:not(.hidden)');
  await T.waitForSelector('#bookLabel:has-text("收起特徵簿")');
  await T.click('#bookBtn');
  await S1.waitForSelector('#taskView:not(.hidden)'); await S2.waitForSelector('#taskView:not(.hidden)');
  log('老師一按：所有學生 iPad 打開／收起特徵簿');

  await next(); await stepIs(16);
  if (await S2.isVisible('#closeBook')) await S2.tap('#closeBook');
  // 公布題目2答案後，特徵簿自動標示圓柱、圓錐沒有嫌疑
  await S2.waitForFunction(() => document.querySelector('#bookCount').textContent === '仍有嫌疑：6 / 8');
  await S2.waitForSelector('#main .pill:has-text("作答已結束")');
  await T.waitForSelector('#stage .q-answer:has-text("答案及解說")');
  await T.waitForSelector('#stage .ans-pics figure:nth-child(2)');
  await S2.waitForSelector('#main .reveal:has-text("圓柱和圓錐")');
  log('下一步自動停止作答，並顯示答案及解說（附立體圖形）');

  await next(); await next(); await next(); await stepIs(19);
  await P.waitForSelector('#stage .focus-card:has-text("哪個立體圖形有機會留下四邊形的泥印")');
  await S2.waitForSelector('#main .q-title:has-text("哪個立體圖形有機會留下四邊形的泥印")');
  await S2.waitForSelector('#main .mud');
  for (const id of ['1', '2', '3', '6']) await S2.tap(`[data-multi="${id}"]`);
  await S2.tap('#submitBtn'); await S2.waitForSelector('.msg-ok');
  await T.waitForSelector('#ansBody .ans:has-text("三角柱、四角柱、五角柱、四角錐")', { state: 'attached' });
  await S2.screenshot({ path: `${OUT}/09-q3-portrait.png` });
  log('題目3：學生在 iPad 揀選立體圖形；教師即時收到');

  // 關閉旁白後不再讀出
  await T.click('#ttsBtn');
  await T.waitForSelector('#ttsLabel:has-text("旁白已關")');
  const before = (await T.evaluate(() => window.__spoken.length));

  await next(); await stepIs(20);
  await P.waitForSelector('#stage .focus-card:has-text("為甚麼所有角柱和四角錐仍然有嫌疑")');
  await sleep(300);
  assert.equal(await S2.$('#main .q-title'), null, 'iPad 不應顯示題目4');
  await T.screenshot({ path: `${OUT}/10-teacher-q4.png` });
  await sleep(400);
  const after = await T.evaluate(() => window.__spoken.slice().filter(x => x !== '<cancel>'));
  assert.ok(!after.slice(before).some(x => x.includes('題目4')), '關閉旁白後不應讀出');
  await T.click('#ttsBtn');
  await T.waitForSelector('#ttsLabel:has-text("粵語旁白")');
  await T.waitForFunction(() => window.__spoken.some(x => x.includes('題目4：為甚麼所有角柱')));
  log('題目4：口頭回答，只在投影顯示；旁白可以開關');

  await S2.tap('#openBook');
  await s2ctx.setOffline(true);
  await S2.tap('.card[data-id="2"]');
  await S2.waitForSelector('#offline:not(.hidden)');
  await s2ctx.setOffline(false);
  await S2.waitForSelector('#offline.hidden', { state: 'attached', timeout: 15000 });
  await S2.waitForSelector('.card.out[data-id="2"]');
  await sleep(1500);
  await S2.reload(); await S2.waitForSelector('#conn.online');
  await S2.waitForFunction(() => document.querySelector('#bookCount').textContent === '仍有嫌疑：3 / 8');
  log('網絡中斷時的操作在重新連線後自動同步');

  // 加插：審問嫌疑人
  if (await S2.isVisible('#closeBook')) await S2.tap('#closeBook');
  await next(); await stepIs(21);
  await P.waitForSelector('.scene[data-type="interrogate"]');
  await next(); await stepIs(22);
  await T.waitForSelector('#stage .q-say q:has-text("我有4個側面，都是三角形")');
  await S1.waitForSelector('.say-choice:has-text("我有2個底")');
  await S1.tap('[data-multi="2"]'); await S1.tap('[data-multi="6"]'); await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await S1.screenshot({ path: `${OUT}/25-testimony-student.png` });
  await T.screenshot({ path: `${OUT}/25-testimony-teacher.png` });
  await next(); await stepIs(23);
  await T.waitForSelector('#stage .q-answer:has-text("四角柱和四角錐說謊")');
  await T.waitForSelector('#stage .prompt-big:has-text("說謊的嫌疑人就一定是小偷嗎")');
  await S1.waitForSelector('.reveal:has-text("不代表就是小偷")');
  log('審問嫌疑人：大螢幕及 iPad 顯示證詞，學生揀選說謊者，之後公布答案');

  // 第23步：題目5 答案及解說
  await T.click('#more');
  assert.equal(await T.$$eval('.chapters .ch', b => b.length), 11, '分成11個章節');
  await T.waitForSelector('.chapters .ch.on:has-text("審問")'); // 打開時顯示目前章節
  await T.screenshot({ path: `${OUT}/29-teacher-jump.png` });
  await T.click('.modal [data-m="close"]');
  const i5 = await jumpTo('調查三', '公布答案及解說：題目5');
  await stepIs(i5 + 1); await sleep(320);
  assert.equal(i5 + 1, 26);
  await T.waitForSelector('#stage .q-answer:has-text("四角錐也有5個面")');
  await T.waitForFunction(() => window.__spoken.some(x => x.includes('答案及解說：不一定')));
  await T.screenshot({ path: `${OUT}/23-teacher-q5-answer.png` });
  log('第26步：顯示題目5的答案及解說（不再只重複題目），並讀出解說');

  // ⋯ 選單跳到題目6
  const i6 = await jumpTo('最後調查', '題目6');
  await stepIs(i6 + 1); await sleep(320); await startIfReady();
  await S1.waitForSelector('[data-single="A"]');
  await S1.waitForSelector('#main .compare th:has-text("三角柱") + th:has-text("四角錐")');
  await T.waitForSelector('#stage .compare th:has-text("四角錐")');
  await S1.screenshot({ path: `${OUT}/24-q6-student.png` });
  await T.screenshot({ path: `${OUT}/24-q6-teacher.png` });
  await S1.tap('[data-single="E"]'); await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await next();
  await S1.waitForSelector('.scan-list:has-text("5個")');
  await sleep(1200);
  await P.screenshot({ path: `${OUT}/11-projector-scanner.png` });
  log('題目6：學生及老師畫面顯示三角柱與四角錐的比較資料；掃描結果自動顯示');

  await next();
  await S1.waitForSelector('.q-title:has-text("小偷是誰")');
  assert.equal(await S1.$$eval('.choices [data-single]', b => b.length), 2, '小偷是誰只餘三角柱及四角錐');
  await S1.tap('.choices [data-single="1"]'); await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await next();
  await S1.waitForSelector('.culprit-banner');
  await P.waitForSelector('.scene[data-type="solved"]');
  await sleep(2500); await P.screenshot({ path: `${OUT}/12-projector-solved.png` });
  log('結案報告及公布小偷');
  // 小總結：排除法（追捕共犯前）
  await next();
  await T.waitForSelector('#stage .summary-card .sum-title:has-text("排除法")');
  await T.waitForSelector('#stage .summary-card .sum-text:has-text("直至找出小偷")');
  assert.equal(await T.$$eval('#stage .summary-card .sum-steps li', l => l.length), 5);
  await S1.waitForSelector('#main .summary-s:has-text("排除法")');
  await T.waitForFunction(() => window.__spoken.some(x => x.includes('小總結：我們用了排除法')));
  await T.screenshot({ path: `${OUT}/28-mini-summary.png` });
  log('找出小偷後、追捕共犯前：小總結（排除法）');

  // 加插：追捕共犯（三條線索）
  await next();
  await P.waitForSelector('.scene[data-type="accomplice"]');
  await next();
  await T.waitForSelector('#stage .clue-banner:has-text("共犯的側面都是三角形")');
  await S1.tap('#openBook');
  await S1.waitForSelector('#case2Banner:not(.hidden)');
  await S1.waitForSelector('#count:has-text("7 / 7")');
  await S1.waitForSelector('.card.caught[data-id="1"] .badge:has-text("已落網")');
  await S1.tap('.card[data-id="1"]', { force: true }); await sleep(200);
  await S1.waitForSelector('#count:has-text("7 / 7")');
  await S1.tap('.card[data-id="4"]'); await S1.waitForSelector('#count:has-text("6 / 7")');
  await S1.screenshot({ path: `${OUT}/26-accomplice-book.png` });
  await S1.tap('#closeBook');
  await S1.waitForSelector('#known:has-text("側面都是三角形")');
  assert.equal(await S1.$('.culprit-banner'), null, '出現共犯後不顯示「真相大白」');
  assert.ok(!(await S1.textContent('#known')).includes('沒有曲面'), '新案件只顯示共犯線索');
  await next();
  await S1.waitForSelector('.q-title:has-text("哪些嫌疑人仍然有嫌疑")');
  assert.equal(await S1.$('[data-multi="1"]'), null, '已落網的三角柱不是選項');
  await T.waitForSelector('#stage .q-clues:has-text("側面都是三角形")');
  for (const id of ['5', '6', '7']) await S1.tap(`[data-multi="${id}"]`);
  await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await next();
  await T.waitForSelector('#stage .q-answer:has-text("圓錐的側面是曲面")');
  // 公布線索一答案後，特徵簿自動標示沒有嫌疑的立體圖形
  await S1.waitForFunction(() => document.querySelector('#bookCount').textContent === '仍有嫌疑：3 / 7');
  await S1.tap('#openBook');
  for (const id of ['2', '3', '4', '8']) await S1.waitForSelector(`.card.out[data-id="${id}"]`);
  await S1.tap('.card[data-id="4"]'); await sleep(400);
  await S1.waitForSelector('.card.out[data-id="4"]');
  await S1.tap('#closeBook');
  assert.equal(await T.$('#stage .prompt-big'), null, '線索一答案不顯示追問');
  await next();
  await P.waitForSelector('.scene[data-type="accomplice2"]');
  await T.waitForFunction(() => window.__spoken.some(x => x.includes('共犯線索二：共犯只有1個底')));
  await next();
  await S1.waitForSelector('.q-title:has-text("可以幫我們排除嫌疑人嗎")');
  await S1.waitForSelector('#main .compare th:has-text("三角錐") + th:has-text("四角錐") + th:has-text("五角錐")');
  await T.waitForSelector('#stage .compare th:has-text("五角錐")');
  await T.screenshot({ path: `${OUT}/27-accomplice-q2-teacher.png` });
  await S1.screenshot({ path: `${OUT}/27-accomplice-q2-student.png` });
  await S1.tap('[data-single="no"]'); await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await next();
  await T.waitForSelector('#stage .q-answer:has-text("有用的線索要能排除")');
  await next();
  await P.waitForSelector('.scene[data-type="accomplice3"]');
  await next();
  await S1.waitForSelector('.q-title:has-text("共犯是誰")');
  assert.deepEqual(await S1.$$eval('.choices [data-single]', b => b.map(x => x.dataset.single)), ['5', '6', '7'], '共犯是誰只餘三款錐體');
  await T.waitForSelector('#stage .q-clues:has-text("共有6個面")');
  await T.waitForSelector('#stage .compare th:has-text("三角錐") + th:has-text("四角錐") + th:has-text("五角錐")');
  await S1.waitForSelector('#main .compare th:has-text("五角錐")');
  await T.screenshot({ path: `${OUT}/27-accomplice-q3-teacher.png` });
  await S1.screenshot({ path: `${OUT}/27-accomplice-q3-student.png` });
  await S2.waitForSelector('.q-title:has-text("共犯是誰")');
  await S2.tap('.choices [data-single="7"]'); await S2.tap('#submitBtn'); await S2.waitForSelector('.msg-ok');
  await sleep(200);
  await S1.tap('.choices [data-single="7"]'); await S1.tap('#submitBtn'); await S1.waitForSelector('.msg-ok');
  await next();
  await T.waitForSelector('#stage .q-rank:has-text("🥇 第2組")');
  await T.waitForSelector('#stage .q-rank:has-text("🥈 第1組")');
  await S1.waitForSelector('.rank-box:has-text("你們是第 2 個答對的組別")');
  await S1.waitForFunction(() => document.querySelector('#bookCount').textContent === '仍有嫌疑：1 / 7');
  await T.screenshot({ path: `${OUT}/27-accomplice-rank.png` });
  await next();
  await P.waitForSelector('.scene[data-type="caught"]');
  await sleep(1500); await P.screenshot({ path: `${OUT}/28-caught.png` });
  log('追捕共犯：三條線索（含一條沒有用的線索）、特徵簿重新開始、最快破案組別、捉拿共犯');

  await next();
  await P.waitForSelector('#stage .focus-card:has-text("6個面")');
  const here = await at();
  await T.click('#prev');
  await T.waitForFunction(c => document.querySelector('#where').textContent !== c, here);
  await sleep(320);
  await T.keyboard.press('ArrowRight');
  await T.waitForFunction(c => document.querySelector('#where').textContent === c, here);
  log('題目8口頭；上一步及鍵盤翻頁');
  // 追問：如何分辨四角柱和五角錐
  await sleep(400); await next();
  await T.waitForSelector('#stage .prompt-big:has-text("如果要分辨四角柱和五角錐")');
  await T.waitForSelector('#stage .compare th:has-text("四角柱") + th:has-text("五角錐")');
  await P.waitForSelector('#stage .compare th:has-text("五角錐")');
  await T.screenshot({ path: `${OUT}/30-teacher-followup.png` });
  log('總結前追問：如何分辨四角柱和五角錐（顯示兩者資料）');
  await sleep(400); await next();
  await T.waitForSelector('#stage .summary-card .sum-title:has-text("排除法")');
  await T.waitForSelector('#stage .summary-card .sum-text:has-text("根據特性逐一把不可能的選項排除，直至找出答案")');
  await S1.waitForSelector('#main .summary-s:has-text("直至找出答案")');
  await T.screenshot({ path: `${OUT}/31-final-summary.png` });
  log('最後總結：排除法');
  await T.click('#prev'); await sleep(400);
  // 音效與旁白分開：關閉旁白後音效仍然播放；關閉音效後不再播放
  await T.click('#ttsBtn'); await T.waitForSelector('#ttsLabel:has-text("旁白已關")');
  const n0 = await T.evaluate(() => window.__sfxLog.length);
  await T.click('#prev'); await sleep(500);
  assert.ok((await T.evaluate(() => window.__sfxLog.length)) > n0, '旁白關閉時仍有音效');
  await T.click('#sfxBtn'); await T.waitForSelector('#sfxLabel:has-text("音效已關")');
  const n1 = await T.evaluate(() => window.__sfxLog.length);
  await sleep(320); await T.click('#next'); await sleep(500);
  assert.equal(await T.evaluate(() => window.__sfxLog.length), n1, '關閉音效後不播放');
  await T.click('#sfxBtn'); await T.click('#ttsBtn');
  log('音效與旁白分開開關');
  const sfx = await T.evaluate(() => window.__sfxLog);
  for (const n of ['sparkle', 'powerDown', 'alarm', 'suspense', 'discover', 'chime', 'answer', 'pop', 'tick', 'fanfare']) assert.ok(sfx.includes(n), '音效 ' + n);
  await T.evaluate(() => document.dispatchEvent(new CustomEvent('gd-timer-end')));
  assert.ok((await T.evaluate(() => window.__sfxLog)).includes('bell'));
  log('音效：每幕故事（閃光、停電、警報、懸疑等）、發現線索、題目、答案、顯示特徵、提交、破案');

  const home = await (await s1ctx.newPage());
  await home.goto(BASE + '/?new=1');
  assert.equal(await home.$('a[href*="teacher"]'), null, '學生主頁沒有教師連結');
  log('學生主頁沒有教師入口');

  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const M = await join(mctx, '12', 'phone');
  assert.equal(await M.textContent('#groupBox'), '第12組');
  await M.tap('#openBook');
  assert.ok((await perRow(M)) <= 2);
  log('手機版面');

  if (errors.length) { console.error('瀏覽器錯誤：\n' + errors.join('\n')); process.exitCode = 1; }
  else log('沒有任何瀏覽器錯誤');
  await browser.close();
})().catch(e => { console.error('✖', e); process.exit(1); });
