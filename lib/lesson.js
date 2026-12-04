'use strict';
// =====================================================================
// 課堂內容（只在伺服器使用）
// 正確答案、未公布線索及故事文字全部放在這裏，
// 伺服器會按課堂狀態過濾後才傳送到學生 / 投影畫面。
// =====================================================================

// 嫌疑人資料：學生特徵簿需要，屬公開資料（不含小偷身份）
const SUSPECTS = [
  { id: 1, name: '三角柱', image: '/assets/suspects/triangular-prism.svg', baseCount: 2, baseShape: '三角形', sideCount: 3, sideShape: '四邊形', totalFaces: 5, hasCurvedSurface: false },
  { id: 2, name: '四角柱', image: '/assets/suspects/quadrilateral-prism.svg', baseCount: 2, baseShape: '四邊形', sideCount: 4, sideShape: '四邊形', totalFaces: 6, hasCurvedSurface: false },
  { id: 3, name: '五角柱', image: '/assets/suspects/pentagonal-prism.svg', baseCount: 2, baseShape: '五邊形', sideCount: 5, sideShape: '四邊形', totalFaces: 7, hasCurvedSurface: false },
  { id: 4, name: '圓柱', image: '/assets/suspects/cylinder.svg', baseCount: 2, baseShape: '圓形', sideCount: 1, sideShape: '曲面', totalFaces: 3, hasCurvedSurface: true },
  { id: 5, name: '三角錐', image: '/assets/suspects/triangular-pyramid.svg', baseCount: 1, baseShape: '三角形', sideCount: 3, sideShape: '三角形', totalFaces: 4, hasCurvedSurface: false },
  { id: 6, name: '四角錐', image: '/assets/suspects/quadrilateral-pyramid.svg', baseCount: 1, baseShape: '四邊形', sideCount: 4, sideShape: '三角形', totalFaces: 5, hasCurvedSurface: false },
  { id: 7, name: '五角錐', image: '/assets/suspects/pentagonal-pyramid.svg', baseCount: 1, baseShape: '五邊形', sideCount: 5, sideShape: '三角形', totalFaces: 6, hasCurvedSurface: false },
  { id: 8, name: '圓錐', image: '/assets/suspects/cone.svg', baseCount: 1, baseShape: '圓形', sideCount: 1, sideShape: '曲面', totalFaces: 2, hasCurvedSurface: true },
];

const CULPRIT_ID = 1; // 三角柱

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

const suspectOptions = () => SUSPECTS.map(s => ({ id: String(s.id), text: s.name, image: s.image }));

// 題目
// type: text | multi | tf | scan | report
const QUESTIONS = [
  {
    id: 'q1', no: 1, stage: 'meeting', type: 'text',
    prompt: '你想知道小偷的甚麼資料？',
    frames: ['我想知道小偷有沒有______。', '我想知道小偷有多少個______。', '我想知道小偷的______是甚麼形狀。'],
    words: ['曲面', '底', '側面', '面', '形狀', '多少個'],
    answer: { text: '可以調查：有沒有曲面？有多少個面？有多少個底？底是甚麼形狀？有多少個側面？側面是甚麼形狀？' },
  },
  {
    id: 'q2', no: 2, stage: 'inv1', type: 'multi',
    prompt: '根據「小偷沒有曲面」的線索，應排除哪些嫌疑人？',
    options: suspectOptions(), withReason: true,
    frames: ['我排除______，因為______。'],
    words: ['曲面', '沒有', '有', '圓柱', '圓錐'],
    answer: { choices: ['4', '8'], text: '排除圓柱和圓錐，因為它們都有曲面，但小偷沒有曲面。' },
  },
  {
    id: 'q3', no: 3, stage: 'inv2', type: 'tf', figure: 'mud',
    prompt: '四邊形泥印一定是由底留下的嗎？',
    options: [{ id: 'yes', text: '一定是' }, { id: 'no', text: '不一定' }], withReason: true,
    frames: ['我認為______，因為______。'],
    words: ['底', '側面', '四邊形', '也可能'],
    answer: { choice: 'no', text: '不一定。四邊形可能是底，也可能是側面（例如三角柱的側面是四邊形）。' },
  },
  {
    id: 'q4', no: 4, stage: 'inv2', type: 'multi', figure: 'mud',
    prompt: '哪些嫌疑人可能留下四邊形泥印？',
    options: suspectOptions(), withReason: true,
    frames: ['我保留______，因為它的______是四邊形。'],
    words: ['底', '側面', '四邊形', '三角柱', '四角錐'],
    answer: { choices: ['1', '2', '3', '6'], text: '三角柱、四角柱、五角柱、四角錐。三角柱的側面是四邊形；四角錐的底是四邊形。' },
  },
  {
    id: 'q5', no: 5, stage: 'inv3', type: 'tf',
    prompt: '小偷有5個面，所以一定是三角柱嗎？',
    options: [{ id: 'yes', text: '一定是' }, { id: 'no', text: '不一定' }], withReason: true,
    frames: ['我認為______，因為______也有5個面。'],
    words: ['5個面', '四角錐', '三角柱', '可能'],
    answer: { choice: 'no', text: '不一定，因為四角錐也有5個面。「可能」不等於「一定」。' },
  },
  {
    id: 'q6', no: 6, stage: 'final', type: 'scan',
    prompt: '你會查詢甚麼資料來分辨三角柱和四角錐？',
    options: SCAN_OPTIONS.map(o => ({ id: o.id, text: o.text })), withReason: true,
    frames: ['我選擇______，因為三角柱______，四角錐______。'],
    words: ['底', '側面', '2個', '1個', '三角形', '四邊形'],
    answer: { text: 'A、B、C、D 都可以分辨三角柱和四角錐；E（面的總數）和 F（有沒有曲面）兩者相同，不能分辨。' },
  },
  {
    id: 'q7', no: 7, stage: 'report', type: 'report',
    prompt: '小偷是誰？請列出證據。',
    options: suspectOptions(), evidence: EVIDENCE_OPTIONS, withReason: true,
    frames: ['小偷是______，因為______。'],
    words: ['沒有曲面', '四邊形', '5個面', '2個底', '三角形'],
    answer: { choice: String(CULPRIT_ID), evidence: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'], text: '小偷是三角柱：沒有曲面、有四邊形的側面、共有5個面，而且有2個三角形的底。' },
  },
  {
    id: 'q8', no: 8, stage: 'exit', type: 'tf',
    prompt: '一個立體圖形有6個面，所以一定是四角柱。你同意嗎？',
    options: [{ id: 'yes', text: '同意' }, { id: 'no', text: '不同意' }], withReason: true,
    frames: ['我______，因為______也有6個面。'],
    words: ['6個面', '五角錐', '四角柱', '底'],
    answer: { choice: 'no', text: '不同意，因為五角錐也有6個面。要分辨兩者，可以查詢底的數量或底的形狀。' },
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
    id: 'exit', label: '離堂挑戰', title: '⭐ 離堂挑戰', place: '偵探學院', minutes: 2,
    scenes: [
      { type: 'challenge', lines: ['探長還有一個挑戰：', '一個立體圖形有6個面，所以它一定是四角柱。你同意嗎？'] },
    ],
    clue: null,
    task: '回答離堂挑戰題，並說出原因。',
    prompts: ['如果要分辨四角柱和五角錐，還需要知道甚麼資料？'],
    teacherNotes: '不同意，因為五角錐也有6個面。追問：要分辨四角柱和五角錐，可查詢底的數量（2個 / 1個）。總結：找出所有可能 → 綜合證據排除 → 提出有用的問題。',
  },
];

const STAGE_IDS = STAGES.map(s => s.id);
const QUESTION_BY_ID = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));
const STAGE_BY_ID = Object.fromEntries(STAGES.map(s => [s.id, s]));

module.exports = {
  SUSPECTS, CULPRIT_ID, SCAN_OPTIONS, EVIDENCE_OPTIONS, QUESTIONS, STAGES,
  STAGE_IDS, QUESTION_BY_ID, STAGE_BY_ID,
};
