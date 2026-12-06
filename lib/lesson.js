'use strict';
// =====================================================================
// 課堂內容（只在伺服器使用）
// 正確答案、未公布線索及故事文字全部放在這裏，
// 伺服器會按課堂狀態過濾後才傳送到學生 / 投影畫面。
// =====================================================================

// 圖片版本號：圖片更新後，網址會改變，避免 iPad／瀏覽器仍然顯示舊圖片
const _fs = require('fs'), _path = require('path'), _crypto = require('crypto');
const IMG_V = (() => {
  const h = _crypto.createHash('sha1');
  for (const dir of ['suspects', 'scenes']) {
    const d = _path.join(__dirname, '..', 'public', 'assets', dir);
    try { for (const f of _fs.readdirSync(d).sort()) h.update(_fs.readFileSync(_path.join(d, f))); } catch (_) {}
  }
  try { h.update(_fs.readFileSync(_path.join(__dirname, '..', 'public', 'assets', 'detective.svg'))); } catch (_) {}
  return h.digest('hex').slice(0, 8);
})();

// 嫌疑人資料：學生特徵簿需要，屬公開資料（不含小偷身份）
const SUSPECTS = [
  { id: 1, name: '三角柱', image: '/assets/suspects/triangular-prism.svg?v=' + IMG_V, baseCount: 2, baseShape: '三角形', sideCount: 3, sideShape: '四邊形', totalFaces: 5, hasCurvedSurface: false },
  { id: 2, name: '四角柱', image: '/assets/suspects/quadrilateral-prism.svg?v=' + IMG_V, baseCount: 2, baseShape: '四邊形', sideCount: 4, sideShape: '四邊形', totalFaces: 6, hasCurvedSurface: false },
  { id: 3, name: '五角柱', image: '/assets/suspects/pentagonal-prism.svg?v=' + IMG_V, baseCount: 2, baseShape: '五邊形', sideCount: 5, sideShape: '四邊形', totalFaces: 7, hasCurvedSurface: false },
  { id: 4, name: '圓柱', image: '/assets/suspects/cylinder.svg?v=' + IMG_V, baseCount: 2, baseShape: '圓形', sideCount: 1, sideShape: '曲面', totalFaces: 3, hasCurvedSurface: true },
  { id: 5, name: '三角錐', image: '/assets/suspects/triangular-pyramid.svg?v=' + IMG_V, baseCount: 1, baseShape: '三角形', sideCount: 3, sideShape: '三角形', totalFaces: 4, hasCurvedSurface: false },
  { id: 6, name: '四角錐', image: '/assets/suspects/quadrilateral-pyramid.svg?v=' + IMG_V, baseCount: 1, baseShape: '四邊形', sideCount: 4, sideShape: '三角形', totalFaces: 5, hasCurvedSurface: false },
  { id: 7, name: '五角錐', image: '/assets/suspects/pentagonal-pyramid.svg?v=' + IMG_V, baseCount: 1, baseShape: '五邊形', sideCount: 5, sideShape: '三角形', totalFaces: 6, hasCurvedSurface: false },
  { id: 8, name: '圓錐', image: '/assets/suspects/cone.svg?v=' + IMG_V, baseCount: 1, baseShape: '圓形', sideCount: 1, sideShape: '曲面', totalFaces: 2, hasCurvedSurface: true },
];

const CULPRIT_ID = 1; // 三角柱
const ACCOMPLICE_ID = 7; // 共犯：五角錐

// 審問：餘下4位嫌疑人的證詞（四角柱、四角錐說謊）
const TESTIMONY = { 1: '我有2個底，都是三角形。', 2: '我有4個側面，都是三角形。', 3: '我共有7個面。', 6: '我有2個底。' };

// 最後調查：掃描器可查詢的問題
const SCAN_OPTIONS = [
  { id: 'A', text: '小偷有多少個底？', reply: '2個', distinguishes: true },
  { id: 'B', text: '小偷的底是甚麼形狀？', reply: '三角形', distinguishes: true },
  { id: 'C', text: '小偷有多少個側面？', reply: '3個', distinguishes: true },
  { id: 'D', text: '小偷的側面是甚麼形狀？', reply: '四邊形', distinguishes: true },
  { id: 'E', text: '小偷共有多少個面？', reply: '5個', distinguishes: false },
  { id: 'F', text: '小偷有曲面嗎？', reply: '沒有', distinguishes: false },
];

// 結案報告可選證據
const EVIDENCE_OPTIONS = [
  { id: 'e1', text: '沒有曲面' },
  { id: 'e2', text: '有四邊形的面' },
  { id: 'e3', text: '共有5個面' },
  { id: 'e4', text: '有2個底' },
  { id: 'e5', text: '底是三角形' },
  { id: 'e6', text: '有3個側面' },
];

// 只列出當時仍有嫌疑的立體圖形（故事中已排除的不再出現）
const suspectOptions = (ids = null) => SUSPECTS.filter(s => !ids || ids.includes(s.id)).map(s => ({ id: String(s.id), text: s.name, image: s.image }));

// 題目
// type: oral（只顯示，學生口頭回答）| multi（多選）| tf（二選一）| scan（選擇調查問題）| report（選出小偷）
// 全部題目不需要學生寫原因：原因以口頭回答。
const QUESTIONS = [
  {
    id: 'q1', no: 1, stage: 'meeting', type: 'oral',
    prompt: '你需要知道小偷的甚麼資料？',
    answer: { text: '可以調查：有沒有曲面？有多少個面？有多少個底？底是甚麼形狀？有多少個側面？側面是甚麼形狀？' },
  },
  {
    id: 'q2', no: 2, stage: 'inv1', type: 'multi',
    prompt: '根據「小偷沒有曲面」的線索，應排除哪些嫌疑人？',
    options: suspectOptions(),
    answer: { choices: ['4', '8'], text: '排除圓柱和圓錐，因為它們都有曲面，但小偷沒有曲面。' },
  },
  {
    id: 'q3', no: 3, stage: 'inv2', type: 'multi', figure: 'mud',
    prompt: '哪個立體圖形有機會留下四邊形的泥印？',
    options: suspectOptions([1, 2, 3, 5, 6, 7]),
    answer: { choices: ['1', '2', '3', '6'], text: '三角柱、四角柱、五角柱、四角錐都有機會（它們都有四邊形的面）。' },
  },
  {
    id: 'q4', no: 4, stage: 'inv2', type: 'oral',
    prompt: '為甚麼所有角柱和四角錐仍然有嫌疑？',
    answer: { text: '所有角柱的側面都是四邊形；四角錐的底是四邊形。四邊形可能是底，也可能是側面。' },
  },
  {
    id: 'qT', no: null, label: '審問', stage: 'interrogate', type: 'multi', testimony: true,
    prompt: '哪些嫌疑人說謊？',
    options: SUSPECTS.filter(x => TESTIMONY[x.id]).map(x => ({ id: String(x.id), text: x.name, image: x.image, say: TESTIMONY[x.id] })),
    answer: { choices: ['2', '6'], text: '四角柱和四角錐說謊：四角柱的側面是四邊形，不是三角形；四角錐只有1個底，不是2個。三角柱和五角柱說的是真話。說謊只是想擾亂調查，不代表就是小偷，我們仍然要靠證據。' },
  },
  {
    id: 'q5', no: 5, stage: 'inv3', type: 'tf',
    prompt: '小偷有5個面，所以一定是三角柱嗎？',
    options: [{ id: 'yes', text: '一定是' }, { id: 'no', text: '不一定' }],
    answer: { choice: 'no', text: '不一定，因為四角錐也有5個面。「可能」不等於「一定」。' },
  },
  {
    id: 'q6', no: 6, stage: 'final', type: 'scan', compare: [1, 6], // 顯示三角柱及四角錐的資料，方便比較
    prompt: '你會查詢甚麼資料來分辨三角柱和四角錐？',
    options: SCAN_OPTIONS.map(o => ({ id: o.id, text: o.text })),
    answer: { text: 'A、B、C、D 都可以分辨三角柱和四角錐；E（面的總數）和 F（有沒有曲面）兩者相同，不能分辨。' },
  },
  {
    id: 'q7', no: 7, stage: 'report', type: 'report',
    prompt: '小偷是誰？',
    options: suspectOptions([1, 6]),
    answer: { choice: String(CULPRIT_ID), text: '小偷是三角柱：沒有曲面、有四邊形的側面、共有5個面，而且有2個三角形的底。' },
  },
  {
    id: 'qA1', no: null, label: '追捕共犯', stage: 'acc1', type: 'multi', showClue: true,
    prompt: '根據線索一，哪些嫌疑人仍然有嫌疑？',
    options: suspectOptions([2, 3, 4, 5, 6, 7, 8]),
    answer: { choices: ['5', '6', '7'], text: '三角錐、四角錐、五角錐的側面都是三角形。圓錐的側面是曲面，角柱的側面是四邊形，所以都沒有嫌疑。' },
  },
  {
    id: 'qA2', no: null, label: '追捕共犯', stage: 'acc2', type: 'tf', showClue: true, compare: [5, 6, 7],
    prompt: '線索二「共犯只有1個底」，可以幫我們排除嫌疑人嗎？',
    options: [{ id: 'yes', text: '可以' }, { id: 'no', text: '不可以' }],
    answer: { choice: 'no', text: '不可以。三角錐、四角錐、五角錐都只有1個底，這條線索不能分辨它們。有用的線索要能排除其中一些嫌疑人。' },
  },
  {
    id: 'qA', no: null, label: '追捕共犯', who: '共犯', stage: 'acc3', type: 'report', ranking: true, showClue: true, compare: [5, 6, 7],
    prompt: '共犯是誰？',
    options: suspectOptions([5, 6, 7]),
    answer: { choice: String(ACCOMPLICE_ID), text: '共犯是五角錐：側面都是三角形的有三角錐、四角錐、五角錐；當中只有五角錐共有6個面（三角錐4個、四角錐5個）。' },
  },
  {
    id: 'q8', no: 8, stage: 'exit', type: 'oral',
    prompt: '一個立體圖形有6個面，所以一定是四角柱。你同意嗎？',
    answer: { text: '不同意，因為五角錐也有6個面。要分辨兩者，可以查詢底的數量或底的形狀。' },
  },
];

// 課堂階段及故事
// clue: 教師按「公布線索」後才傳到學生 / 投影
const STAGES = [
  {
    id: 'intro', label: '情境引入', title: '神秘寶石失竊案', place: '立體圖形星球博物館', minutes: 5,
    scenes: [
      { type: 'planet', lines: ['在遙遠的立體圖形星球上，有一間收藏珍貴寶石的博物館。'] },
      { type: 'museum', lines: ['博物館裏最珍貴的收藏品，就是閃閃發亮的「智慧寶石」。'] },
      { type: 'blackout', lines: ['某天晚上，博物館突然停電！'] },
      { type: 'gemGone', lines: ['當保安員重新啟動電力後，發現館內最珍貴的智慧寶石不見了！'] },
      { type: 'suspects', lines: ['警方發現，當晚有8位立體圖形居民曾經進入博物館。', '但是，閉路電視受到停電影響，無法拍攝到小偷的樣貌。'] },
      { type: 'detective', lines: ['探長決定邀請{class}班的數學偵探協助調查。'] },
    ],
    clue: null,
    task: '請打開「嫌疑人特徵簿」，觀察8位嫌疑人的特徵。',
    prompts: ['各個立體圖形有甚麼特徵？（底的數量及形狀、側面的數量及形狀、面的總數、有沒有曲面）'],
    teacherNotes: '提示學生留意：底的數量及形狀、側面的數量及形狀、面的總數、有沒有曲面。',
  },
  {
    id: 'meeting', label: '偵探會議', title: '偵探會議：計劃調查', place: '探長辦公室', minutes: 5,
    scenes: [
      { type: 'meeting', lines: ['探長：我們已經掌握8位嫌疑人的特徵，', '但仍然未知道小偷是誰。', '偵探們，我們還需要知道小偷的甚麼資料？'] },
    ],
    clue: { title: '六個調查方向', items: ['有沒有曲面？', '有多少個面？', '有多少個底？', '底是甚麼形狀？', '有多少個側面？', '側面是甚麼形狀？'] },
    task: '先獨立思考，再和組員討論：還需要知道小偷的甚麼資料？',
    prompts: ['我們還需要知道小偷的甚麼資料，才能找出小偷？'],
    teacherNotes: '獨立思考30秒 → 兩人討論1分鐘 → 分享。總結六個調查方向後再按「公布線索」。',
  },
  {
    id: 'inv1', label: '調查一', title: '🔍 調查一：保安紀錄', place: '博物館保安室', minutes: 5,
    scenes: [
      { type: 'security', lines: ['探長收到保安系統的最後紀錄。', '雖然閉路電視已經損壞，但保安系統仍然保留了一項重要資料。'] },
      { type: 'record', lines: ['保安紀錄顯示……'] },
    ],
    clue: { title: '保安紀錄', text: '小偷沒有曲面。', short: '沒有曲面' },
    task: '找出需要排除的嫌疑人，在特徵簿中點擊資料卡，標示「沒有嫌疑」。',
    prompts: ['為甚麼可以排除圓柱和圓錐？'],
    teacherNotes: '預期：排除圓柱、圓錐（餘下6位）。「因為圓柱和圓錐都有曲面，但小偷沒有曲面。」',
  },
  {
    id: 'inv2', label: '調查二', title: '🔍 調查二：神秘泥印', place: '博物館後門', minutes: 6,
    scenes: [
      { type: 'backdoor', lines: ['清潔員在後門發現一個奇怪的泥印。', '調查員發現，泥印是由小偷身體其中一個平面留下的。'] },
      { type: 'mudprint', lines: ['泥印是甚麼形狀呢？'] },
    ],
    clue: { title: '神秘泥印', text: '泥印呈四邊形。小偷有一個四邊形的面。', short: '有四邊形的面' },
    task: '哪些嫌疑人可能留下這個泥印？先和組員討論，再操作特徵簿。',
    prompts: ['泥印一定是由底留下的嗎？', '四邊形泥印是否代表小偷一定是四角柱？', '為甚麼三角柱仍然有嫌疑？', '為甚麼四角錐仍然有嫌疑？'],
    teacherNotes: '保留三角柱、四角柱、五角柱、四角錐（餘下4位）；排除三角錐、五角錐。重點：四邊形可能是底，也可能是側面。',
  },
  {
    id: 'interrogate', label: '審問', title: '🎙️ 審問嫌疑人', place: '警局審問室', minutes: 4,
    scenes: [
      { type: 'interrogate', lines: ['探長把餘下的4位嫌疑人請到警局，逐一審問。', '可是，有些嫌疑人為了擾亂調查，說了假話！', '偵探們，誰在說謊？'] },
    ],
    clue: null,
    task: '用特徵簿核對每位嫌疑人的證詞，找出說謊的嫌疑人。',
    prompts: ['你怎樣知道他說謊？', '說謊的嫌疑人就一定是小偷嗎？'],
    teacherNotes: '四角柱（側面是四邊形，不是三角形）和四角錐（只有1個底）說謊。追問：說謊就一定是小偷嗎？——不一定，仍要靠證據。學生不用因此排除任何嫌疑人。',
  },
  {
    id: 'inv3', label: '調查三', title: '🔍 調查三：掃描器資料', place: '博物館科技研究室', minutes: 5,
    scenes: [
      { type: 'lab', lines: ['技術員成功修復部分掃描器資料。', '掃描器顯示……'] },
    ],
    clue: { title: '掃描器資料', text: '小偷共有5個面。', short: '共有5個面' },
    task: '根據目前剩餘的嫌疑人，找出符合條件的圖形。',
    prompts: ['小偷有5個面，所以一定是三角柱。你同意嗎？'],
    teacherNotes: '保留三角柱、四角錐（餘下2位）。「不同意，因為四角錐也有5個面。」重點：「可能」不等於「一定」。',
  },
  {
    id: 'final', label: '最後調查', title: '🔍 最後調查：神秘掃描器', place: '神秘掃描器', minutes: 4,
    scenes: [
      { type: 'scanner', lines: ['探長：現在只剩下三角柱和四角錐。', '掃描器只能再查詢一項資料。', '請各位偵探決定應該查詢甚麼！'] },
    ],
    clue: { title: '探長的消息', text: '現在只剩下三角柱和四角錐。掃描器只能再查詢一項資料！' },
    task: '比較三角柱和四角錐的特徵，選擇一條最有用的調查問題。',
    prompts: ['這條問題能幫助我們排除其中一位嗎？', '為甚麼你選擇這個問題，而不是再問面的總數？'],
    teacherNotes: 'A、B、C、D 可分辨；E、F 不能分辨。不要直接判斷學生錯誤，追問：「這條問題能幫助我們排除其中一位嗎？」',
  },
  {
    id: 'report', label: '結案報告', title: '📋 結案報告', place: '探長辦公室', minutes: 3,
    scenes: [
      { type: 'report', lines: ['探長：證據已經齊全！', '請各位偵探提交結案報告：小偷是誰？請列出證據。'] },
    ],
    solvedScene: { type: 'solved', lines: ['真相大白！小偷就是——{culprit}！', '{culprit}沒有曲面、有四邊形的側面、共有5個面，而且有2個底。', '智慧寶石終於回到博物館了！多謝{class}班的數學偵探！'] },
    clue: null,
    task: '提交結案報告：小偷是誰？請列出證據。',
    prompts: ['小偷是誰？你有甚麼證據？'],
    teacherNotes: '學生提交後才按「公布小偷身份」，故事會加入「破案」一幕。',
  },
  {
    id: 'acc1', case2: true, label: '追捕共犯', title: '🚨 追捕共犯：線索一', place: '博物館大門', minutes: 3,
    scenes: [
      { type: 'accomplice', lines: ['正當大家慶祝破案的時候，警報再次響起！', '三角柱招認：「我還有一位共犯，在門外接應我！」', '共犯已經逃走了。探長在門口找到第一條線索。'] },
    ],
    clue: { title: '共犯線索一', text: '共犯的側面都是三角形。', short: '側面都是三角形' },
    task: '新案件！特徵簿已重新開始，根據線索排除嫌疑人。',
    prompts: ['為甚麼圓錐沒有嫌疑？'],
    teacherNotes: '側面都是三角形：三角錐、四角錐、五角錐。圓錐的側面是曲面；角柱的側面是四邊形。',
  },
  {
    id: 'acc2', case2: true, label: '追捕共犯', title: '🚨 追捕共犯：線索二', place: '博物館大門', minutes: 3,
    scenes: [
      { type: 'accomplice2', lines: ['一位保安員走過來說：', '「我看見共犯從大門逃走，它只有1個底！」'] },
    ],
    clue: { title: '共犯線索二', text: '共犯只有1個底。', short: '只有1個底' },
    task: '這條線索可以幫你排除嫌疑人嗎？',
    prompts: ['怎樣的線索才是有用的線索？'],
    teacherNotes: '三角錐、四角錐、五角錐都只有1個底，線索二不能排除任何嫌疑人。重點：有用的線索要能分辨餘下的嫌疑人。',
  },
  {
    id: 'acc3', case2: true, label: '追捕共犯', title: '🚨 追捕共犯：線索三', place: '博物館大門', minutes: 4,
    scenes: [
      { type: 'accomplice3', lines: ['技術員翻查大門的感應器紀錄……', '感應器顯示……'] },
      { type: 'caught', lines: ['探長在大門外截住了五角錐！', '兩位犯人都已經落網，多謝{class}班的數學偵探！'] },
    ],
    clue: { title: '共犯線索三', text: '共犯共有6個面。', short: '共有6個面' },
    task: '根據三條線索，找出共犯並在 iPad 提交。比一比哪一組最快！',
    prompts: ['你們怎樣找出共犯？'],
    teacherNotes: '只有五角錐共有6個面（三角錐4個、四角錐5個）。最快答對的組別會在公布答案時顯示。',
  },
  {
    id: 'exit', label: '離堂挑戰', title: '⭐ 離堂挑戰', place: '偵探學院', minutes: 2,
    scenes: [
      { type: 'challenge', lines: ['探長還有一個挑戰：', '一個立體圖形有6個面，所以它一定是四角柱。你同意嗎？'] },
    ],
    clue: null,
    task: '回答離堂挑戰題，並說出原因。',
    prompts: ['如果要分辨四角柱和五角錐，還需要知道甚麼資料？'],
    teacherNotes: '不同意，因為五角錐也有6個面。追問：要分辨四角柱和五角錐，可查詢底的數量（2個 / 1個）。總結：排除法——根據特性逐一把不可能的選項排除，直至找出答案。',
  },
];

// =====================================================================
// 課堂流程（依照教案）：教師只需按「下一步」
//   stage/scene：故事位置；clue：公布此階段線索；q + qMode：題目（open 學生作答 / show 只顯示）
//   prompt：投影的提問；culprit：公布小偷；say：教師提示；expect：預期答案
// =====================================================================
const STEPS = [
  // 1. 情境引入（5分鐘）
  { stage: 'intro', scene: 0, title: '故事：立體圖形星球', say: '播放故事，介紹博物館。' },
  { stage: 'intro', scene: 1, title: '故事：智慧寶石', say: '介紹博物館最珍貴的智慧寶石。' },
  { stage: 'intro', scene: 2, title: '故事：突然停電', say: '「某天晚上，博物館突然停電！」' },
  { stage: 'intro', scene: 3, title: '故事：寶石不見了', say: '「寶石不見了！」' },
  { stage: 'intro', scene: 4, title: '故事：8位嫌疑人', say: '展示8位嫌疑人：閉路電視拍不到小偷。' },
  { stage: 'intro', scene: 5, title: '故事：探長求助', say: '探長邀請全班做數學偵探。' },
  { stage: 'intro', scene: 5, shapes: true, prompt: '各個立體圖形有甚麼特徵？', title: '重温：各個立體圖形有甚麼特徵？', say: '投影及學生 iPad 同時顯示8個立體圖形。請學生口頭說出各立體圖形有甚麼特徵。', expect: '底的數量及形狀、側面的數量及形狀、面的總數、有沒有曲面。' },
  { stage: 'intro', scene: 5, book: true, title: '重温：完成嫌疑人特徵簿', say: '大螢幕顯示8位嫌疑人的特徵簿，答案暫時隱藏。逐項提問，學生答對後，點一下該格（？）便會顯示答案；點立體圖形的名稱可一次顯示整張卡。完成後按「下一步」，學生才可以打開自己的特徵簿。', expect: '' },
  // 2. 偵探會議（5分鐘）
  { stage: 'meeting', scene: 0, title: '故事：偵探會議', say: '學生的 iPad 現在可以打開「嫌疑人特徵簿」。探長：「我們已掌握8位嫌疑人的特徵，但仍未知道小偷是誰。」' },
  { stage: 'meeting', scene: 0, q: 'q1', qMode: 'show', title: '題目1（口頭）：你需要知道小偷的甚麼資料？', say: '投影顯示題目。學生先獨立思考30秒。', expect: '有沒有曲面？多少個面？多少個底？底的形狀？多少個側面？側面的形狀？' },
  { stage: 'meeting', scene: 0, discuss: { text: '你需要知道小偷的甚麼資料？' }, title: '小組討論', say: '學生小組討論，之後邀請學生口頭分享。', expect: '有沒有曲面？多少個面？多少個底？底的形狀？多少個側面？側面的形狀？' },
  { stage: 'meeting', scene: 0, clue: true, title: '公布：六個調查方向', say: '總結我們有6個調查方向。' },
  // 3. 調查一
  { stage: 'inv1', scene: 0, title: '故事：保安室', say: '探長收到保安系統的最後紀錄。' },
  { stage: 'inv1', scene: 1, clue: true, title: '公布證據一：小偷沒有曲面', say: '請學生在特徵簿標示「沒有嫌疑」的嫌疑人。' },
  { stage: 'inv1', scene: 1, q: 'q2', qMode: 'open', title: '題目2（iPad）：應排除哪些嫌疑人？', say: '學生在 iPad 作答。下面會即時顯示各組答案。', expect: '圓柱、圓錐（餘下6位）' },
  { stage: 'inv1', scene: 1, q: 'q2', qMode: 'show', reveal: true, title: '公布答案及解說：題目2', say: '作答已停止。先請學生口頭說出原因，再一起看答案及解說。', expect: '因為圓柱和圓錐都有曲面，但小偷沒有曲面。' },
  // 4. 調查二
  { stage: 'inv2', scene: 0, title: '故事：後門的泥印', say: '清潔員在後門發現一個奇怪的泥印。' },
  { stage: 'inv2', scene: 1, clue: true, title: '公布證據二：四邊形泥印', say: '泥印由小偷其中一個平面留下，呈四邊形。' },
  { stage: 'inv2', scene: 1, q: 'q3', qMode: 'open', title: '題目3（iPad）：哪個立體圖形有機會留下四邊形的泥印？', say: '學生先與組員討論，用特徵簿排除沒有四邊形面的嫌疑人，然後在 iPad 揀選所有可能的立體圖形。', expect: '三角柱、四角柱、五角柱、四角錐（排除三角錐、五角錐，餘下4位）。' },
  { stage: 'inv2', scene: 1, q: 'q4', qMode: 'show', title: '題目4（口頭）：為甚麼所有角柱和四角錐仍然有嫌疑？', say: '投影顯示題目，學生口頭解釋。重點：四邊形可能是底，也可能是側面。', expect: '所有角柱的側面都是四邊形；四角錐的底是四邊形。' },
  // 4b. 審問嫌疑人（加插活動）
  { stage: 'interrogate', scene: 0, title: '故事：審問嫌疑人', say: '探長審問餘下4位嫌疑人，有人說了假話。' },
  { stage: 'interrogate', scene: 0, q: 'qT', qMode: 'open', title: '審問（iPad）：哪些嫌疑人說謊？', say: '大螢幕及 iPad 顯示4位嫌疑人的證詞。各組用特徵簿核對，揀選所有說謊的嫌疑人。', expect: '四角柱、四角錐' },
  { stage: 'interrogate', scene: 0, q: 'qT', qMode: 'show', reveal: true, prompt: '說謊的嫌疑人就一定是小偷嗎？', title: '公布答案及解說：誰說謊？', say: '先請學生說出怎樣知道對方說謊，再看答案。追問：說謊就一定是小偷嗎？', expect: '四角柱的側面是四邊形；四角錐只有1個底。說謊不代表是小偷，要靠證據。' },
  // 5. 調查三
  { stage: 'inv3', scene: 0, clue: true, title: '故事＋公布證據三：共有5個面', say: '獨立思考30秒，再與組員討論1分鐘，在特徵簿排除嫌疑人。', expect: '保留三角柱及四角錐（餘下2位）' },
  { stage: 'inv3', scene: 0, q: 'q5', qMode: 'open', title: '題目5（iPad）：有5個面就一定是三角柱嗎？', say: '學生在 iPad 選擇，之後口頭說原因。', expect: '不一定，因為四角錐也有5個面。' },
  { stage: 'inv3', scene: 0, q: 'q5', qMode: 'show', reveal: true, title: '公布答案及解說：題目5', say: '作答已停止。先請學生口頭解釋，再一起看答案及解說：「可能」不等於「一定」。', expect: '不一定，因為四角錐也有5個面。' },
  // 6. 最後調查
  { stage: 'final', scene: 0, clue: true, title: '故事：神秘掃描器', say: '「現在只剩下三角柱和四角錐，掃描器只能再查詢一項資料！」' },
  { stage: 'final', scene: 0, q: 'q6', qMode: 'open', title: '題目6（iPad）：查詢甚麼資料？', say: '各組比較兩者的特徵，選擇一條調查問題。', expect: 'A、B、C、D 能分辨；E、F 不能分辨。' },
  { stage: 'final', scene: 0, q: 'q6', qMode: 'show', scan: true, prompt: '這條問題能幫助我們排除其中一位嗎？', title: '公布掃描結果', say: '每組 iPad 只顯示自己所選問題的掃描結果；投影顯示各組所選問題的結果，方便全班比較。如學生選 E 或 F，追問：「這條問題能幫助我們排除其中一位嗎？」', expect: '例如查詢底的數量：2個 → 四角錐只有1個底，可以排除。' },
  // 7. 結案報告
  { stage: 'report', scene: 0, q: 'q7', qMode: 'open', title: '題目7（iPad）：小偷是誰？', say: '學生在 iPad 選出小偷，然後口頭說出證據。', expect: '三角柱：沒有曲面、有四邊形的側面、共有5個面、有2個底。' },
  { stage: 'report', scene: 1, culprit: true, title: '公布：小偷是三角柱！', say: '播放破案一幕，請學生說出證據。', expect: '沒有曲面、有四邊形的側面、共有5個面、有2個底。' },
  { stage: 'report', scene: 1, summary: { title: '小總結：我們用了「排除法」', text: '根據線索，逐一把不可能的嫌疑人排除，直至找出小偷。', steps: ['沒有曲面 → 排除圓柱、圓錐', '有四邊形的面 → 排除三角錐、五角錐', '共有5個面 → 排除四角柱、五角柱', '掃描器：有2個底 → 排除四角錐', '只剩下三角柱，所以小偷是三角柱！'] }, title: '小總結：排除法', say: '請學生說說剛才怎樣找出小偷，帶出「排除法」。之後追捕共犯時再用排除法。', expect: '根據線索逐一排除不可能的嫌疑人，直至只剩下一個答案。' },
  // 7b. 追捕共犯（加插活動）
  { stage: 'acc1', scene: 0, title: '故事：還有共犯！', say: '警報再響，三角柱招認還有共犯。之後學生的特徵簿會重新開始（三角柱標示為小偷，其餘7位都有嫌疑）。' },
  { stage: 'acc1', scene: 0, clue: true, title: '公布共犯線索一：側面都是三角形', say: '學生的特徵簿已重新開始。請各組根據線索排除嫌疑人。' },
  { stage: 'acc1', scene: 0, q: 'qA1', qMode: 'open', title: '追捕共犯（iPad）：誰仍然有嫌疑？', say: '各組在 iPad 揀選仍然有嫌疑的立體圖形。', expect: '三角錐、四角錐、五角錐' },
  { stage: 'acc1', scene: 0, q: 'qA1', qMode: 'show', reveal: true, title: '公布答案及解說：線索一', say: '可以口頭追問：為甚麼圓錐沒有嫌疑？', expect: '圓錐的側面是曲面，不是三角形。' },
  { stage: 'acc2', scene: 0, clue: true, title: '故事＋公布共犯線索二：只有1個底', say: '保安員提供第二條線索。請學生想想：這條線索有用嗎？' },
  { stage: 'acc2', scene: 0, q: 'qA2', qMode: 'open', title: '追捕共犯（iPad）：線索二有用嗎？', say: '各組在 iPad 選擇「可以」或「不可以」，之後口頭說原因。', expect: '不可以，三個角錐都只有1個底。' },
  { stage: 'acc2', scene: 0, q: 'qA2', qMode: 'show', reveal: true, prompt: '怎樣的線索才是有用的線索？', title: '公布答案及解說：線索二', say: '追問：怎樣的線索才是有用的線索？', expect: '能夠分辨餘下嫌疑人的線索（例如面的總數、底的形狀、側面的數量）。' },
  { stage: 'acc3', scene: 0, clue: true, title: '故事＋公布共犯線索三：共有6個面', say: '感應器顯示共犯共有6個面。' },
  { stage: 'acc3', scene: 0, q: 'qA', qMode: 'open', title: '追捕共犯（iPad）：共犯是誰？', say: '各組在 iPad 選出共犯。比一比哪一組最快答對！', expect: '五角錐' },
  { stage: 'acc3', scene: 0, q: 'qA', qMode: 'show', reveal: true, title: '公布共犯及最快破案組別', say: '請最快答對的組別說出推理過程。', expect: '側面都是三角形：三角錐、四角錐、五角錐；共有6個面：五角錐。' },
  { stage: 'acc3', scene: 1, title: '故事：成功捉拿共犯', say: '播放捉拿共犯一幕。' },
  // 8. 離堂挑戰
  { stage: 'exit', scene: 0, q: 'q8', qMode: 'show', title: '題目8（口頭）：6個面一定是四角柱嗎？', say: '投影顯示題目，學生口頭說明原因。', expect: '不同意，因為五角錐也有6個面。' },
  { stage: 'exit', scene: 0, prompt: '如果要分辨四角柱和五角錐，還需要知道甚麼資料？', compare: [2, 7], title: '追問：如何分辨四角柱和五角錐？', say: '投影顯示追問及兩者的資料，學生口頭回答。', expect: '可以查詢底的數量（四角柱有2個底，五角錐有1個底），或底的形狀、側面的數量、側面的形狀。面的總數（同樣6個）和曲面（同樣沒有）不能分辨。' },
  { stage: 'exit', scene: 0, summary: { title: '排除法', text: '根據特性逐一把不可能的選項排除，直至找出答案。' }, title: '總結：排除法', say: '總結：排除法——根據特性逐一把不可能的選項排除，直至找出答案。' },
];

const STAGE_IDS = STAGES.map(s => s.id);
const QUESTION_BY_ID = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));
const STAGE_BY_ID = Object.fromEntries(STAGES.map(s => [s.id, s]));

for (const q of QUESTIONS) q.label = q.label || `題目${q.no}`;

module.exports = {
  SUSPECTS, CULPRIT_ID, ACCOMPLICE_ID, SCAN_OPTIONS, EVIDENCE_OPTIONS, QUESTIONS, STAGES, STEPS,
  STAGE_IDS, QUESTION_BY_ID, STAGE_BY_ID, IMG_V,
};
