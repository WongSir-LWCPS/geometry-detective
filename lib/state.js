'use strict';
// 課堂狀態、教師操作及不同角色看到的「過濾後」資料
const crypto = require('crypto');
const L = require('./lesson');

const MAX_TEXT = 200;

function newCode(existing) {
  // 避免易混淆字元（0/O、1/I/L）
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 3; i++) c += letters[crypto.randomInt(letters.length)];
    for (let i = 0; i < 3; i++) c += digits[crypto.randomInt(digits.length)];
    if (!existing[c]) return c;
  }
}

function freshQuestions() {
  return Object.fromEntries(L.QUESTIONS.map(q => [q.id, { status: 'idle', revealed: false }]));
}

function createSession(existing, { className, isTest }) {
  const code = newCode(existing);
  return {
    code,
    className: String(className || '2C').slice(0, 20),
    isTest: !!isTest,
    createdAt: Date.now(),
    stage: 'intro',
    step: null,
    story: { scene: 0, playing: false, token: 1 },
    released: {},
    questions: freshQuestions(),
    activeQ: null,
    answers: {},
    elims: {},
    elims2: {}, // 追捕共犯：新案件的特徵簿
    startedQ: {}, // 老師已按「開始作答」的題目
    bookCmd: null, // 老師控制學生打開／收起特徵簿 { open, at }
    case2: false,
    groups: {},
    scanRevealed: [],
    culpritRevealed: false,
    projected: null,
    prompt: null,
    rev: 1,
  };
}

const blankElims = () => L.SUSPECTS.map(() => false);
// 目前案件的特徵簿（追捕共犯時重新開始，原本小偷案件的紀錄保留）
// 完成題目後（公布答案／進入下一步），特徵簿自動把已排除的嫌疑人標示為「沒有嫌疑」
const stepAt = pred => L.STEPS.findIndex(pred);
const AUTO_OUT = {
  1: [ // 小偷案件
    [stepAt(x => x.q === 'q2' && x.reveal), [4, 8]], // 沒有曲面：圓柱、圓錐
    [stepAt(x => x.q === 'q3') + 1, [5, 7]], // 四邊形的面：三角錐、五角錐
    [stepAt(x => x.q === 'q5' && x.reveal), [2, 3]], // 共有5個面：四角柱、五角柱
    [stepAt(x => x.culprit), [6]], // 公布小偷：四角錐
  ],
  2: [ // 共犯案件
    [stepAt(x => x.q === 'qA1' && x.reveal), [2, 3, 4, 8]], // 側面都是三角形
    [stepAt(x => x.q === 'qA' && x.reveal), [5, 6]], // 共有6個面
  ],
};
function autoOut(s) {
  if (s.step == null) return [];
  return AUTO_OUT[s.case2 ? 2 : 1].filter(([at]) => at >= 0 && s.step >= at).flatMap(([, ids]) => ids);
}
function bookFor(s, g) {
  const el = (elimsFor(s)[g] || blankElims()).slice();
  const auto = autoOut(s);
  return el.map((v, i) => v || auto.includes(L.SUSPECTS[i].id));
}
function elimsFor(s) {
  if (!s.case2) return s.elims;
  return s.elims2 || (s.elims2 = {});
}
const FEATURE_FIELDS = ['baseCount', 'baseShape', 'sideCount', 'sideShape', 'totalFaces', 'hasCurvedSurface'];

// 組別名稱：學生自行輸入（不限組數）。純數字顯示為「第N組」
function cleanGroupName(v) {
  return String(v == null ? '' : v).normalize('NFKC').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
}
function groupLabel(name) { return /^\d+$/.test(name) ? `第${name}組` : name; }
// 已加入的組別，數字組先按數字排列，其餘按加入次序
function groupNames(s) {
  return Object.keys(s.groups).sort((a, b) => {
    const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
    if (na && nb) return Number(a) - Number(b);
    if (na !== nb) return na ? -1 : 1;
    return (s.groups[a].joinedAt || 0) - (s.groups[b].joinedAt || 0);
  });
}
const suspectName = id => (L.SUSPECTS.find(s => String(s.id) === String(id)) || {}).name || '';
const stageIndex = id => L.STAGE_IDS.indexOf(id);

function fill(text, s) {
  return text.replace(/\{class\}/g, s.className).replace(/\{culprit\}/g, s.culpritRevealed ? suspectName(L.CULPRIT_ID) : '？？？');
}

function scenesFor(s) {
  const st = L.STAGE_BY_ID[s.stage];
  const list = st.scenes.slice();
  if (st.solvedScene && s.culpritRevealed) list.push(st.solvedScene);
  return list.map(sc => ({ type: sc.type, lines: sc.lines.map(t => fill(t, s)) }));
}

// ---------- 答案驗證 ----------
function cleanText(t) {
  return String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_TEXT);
}

function validateAnswer(q, body) {
  const optIds = (q.options || []).map(o => o.id);
  const a = body && typeof body.answer === 'object' && body.answer ? body.answer : {};
  const out = {};
  if (q.type === 'oral') return { error: '這題請口頭回答。' };
  if (q.type === 'multi') {
    const choices = Array.isArray(a.choices) ? [...new Set(a.choices.map(String))].filter(c => optIds.includes(c)) : [];
    if (!choices.length) return { error: '請最少選擇一項' };
    out.choices = choices.sort((x, y) => x - y);
  } else {
    if (!optIds.includes(String(a.choice))) return { error: '請先選擇答案' };
    out.choice = String(a.choice);
  }
  return { answer: out, reason: '' };
}

function formatAnswer(q, ans) {
  if (!ans) return '';
  const a = ans.answer || {};
  const opt = id => ((q.options || []).find(o => o.id === id) || {}).text || id;
  switch (q.type) {
    case 'text': return a.text || '';
    case 'multi': return (a.choices || []).map(opt).join('、');
    case 'tf': return opt(a.choice);
    case 'scan': return `${a.choice}. ${opt(a.choice)}`;
    case 'report': return `${q.who || '小偷'}：${opt(a.choice)}`;
  }
  return '';
}

// ---------- 給學生的題目資料（不含正確答案，除非已公布） ----------
// 最快答對的組別（按最後提交時間排列）
function ranking(s, q) {
  const ok = String(q.answer.choice);
  return Object.keys(s.groups)
    .map(g => ({ g, a: (s.answers[g] || {})[q.id] }))
    .filter(x => x.a && x.a.answer.choice === ok)
    .sort((x, y) => x.a.updatedAt - y.a.updatedAt)
    .map(x => groupLabel(x.g));
}

function publicQuestion(s, qid) {
  const q = L.QUESTION_BY_ID[qid];
  if (!q) return null;
  const st = s.questions[qid];
  return {
    id: q.id, no: q.no, label: q.label, type: q.type, prompt: q.prompt,
    options: q.options || null, figure: q.figure || null, testimony: !!q.testimony,
    clue: q.showClue ? { title: '共犯線索', items: knownClues(s) } : null,
    ranking: q.ranking && st.revealed ? ranking(s, q) : null,
    compare: q.compare ? q.compare.map(id => L.SUSPECTS.find(x => x.id === id)) : null,
    status: st.status, revealed: st.revealed,
    correct: st.revealed ? q.answer : null,
  };
}

function publicStage(s) {
  const st = L.STAGE_BY_ID[s.stage];
  const released = !st.clue || !!s.released[s.stage];
  return {
    id: st.id, label: st.label, title: st.title, place: st.place,
    index: stageIndex(st.id), total: L.STAGES.length,
    clue: st.clue && s.released[s.stage] ? st.clue : null,
    hasClue: !!st.clue,
    task: released ? st.task : null,
  };
}

function scanResults(s, group) {
  if (s.autoScan && group != null) {
    // 學生 iPad：只顯示自己小組所選問題的掃描結果
    const mine = s.answers[group] && s.answers[group].q6 && s.answers[group].q6.answer.choice;
    return L.SCAN_OPTIONS.filter(o => o.id === mine || s.scanRevealed.includes(o.id)).map(o => ({ id: o.id, text: o.text, reply: o.reply }));
  }
  if (s.autoScan) {
    const chosen = new Set(Object.values(s.answers).map(a => a.q6 && a.q6.answer.choice).filter(Boolean));
    return L.SCAN_OPTIONS.filter(o => chosen.has(o.id) || s.scanRevealed.includes(o.id)).map(o => ({ id: o.id, text: o.text, reply: o.reply }));
  }
  return L.SCAN_OPTIONS.filter(o => s.scanRevealed.includes(o.id)).map(o => ({ id: o.id, text: o.text, reply: o.reply }));
}

// 已公布的線索（按故事次序），用於學生版面「已知線索」
function knownClues(s) {
  return L.STAGES.filter(st => !!st.case2 === !!s.case2 && st.clue && st.clue.short && s.released[st.id]).map(st => st.clue.short);
}

function culpritInfo(s) {
  return s.culpritRevealed ? L.SUSPECTS.find(x => x.id === L.CULPRIT_ID) : null;
}

function studentView(s, group) {
  const g = String(group);
  return {
    role: 'student', rev: s.rev,
    code: s.code, className: s.className, group: g, groupLabel: groupLabel(g),
    stage: publicStage(s),
    // 口頭題目只在投影顯示，學生 iPad 不顯示
    question: s.activeQ && L.QUESTION_BY_ID[s.activeQ].type !== 'oral' ? publicQuestion(s, s.activeQ) : null,
    myAnswer: s.activeQ && s.answers[g] ? s.answers[g][s.activeQ] || null : null,
    elims: bookFor(s, g),
    autoOut: autoOut(s),
    case2: !!s.case2,
    bookOpen: !!s.bookOpen,
    bookCmd: s.bookCmd || null,
    summary: s.summary || null,
    showShapes: !!s.showShapes,
    featureBook: !!s.featureBook,
    discuss: s.discuss || null, serverNow: Date.now(),
    prompt: s.showShapes ? s.prompt : null,
    clues: knownClues(s),
    scan: s.case2 ? [] : scanResults(s, g),
    culprit: culpritInfo(s),
  };
}

function projectorView(s) {
  let projected = null;
  if (s.projected) {
    const q = L.QUESTION_BY_ID[s.projected.qid];
    const ans = (s.answers[s.projected.group] || {})[s.projected.qid];
    if (q && ans) {
      projected = {
        label: s.projected.anonymous ? '某一組偵探' : groupLabel(s.projected.group),
        prompt: q.prompt, answer: formatAnswer(q, ans), reason: ans.reason || '',
      };
    }
  }
  const submitted = s.activeQ ? Object.keys(s.groups).filter(g => (s.answers[g] || {})[s.activeQ]).length : 0;
  return {
    role: 'projector', rev: s.rev,
    className: s.className,
    stage: publicStage(s),
    story: { scenes: scenesFor(s), scene: s.story.scene, playing: s.story.playing, token: s.story.token },
    question: s.activeQ ? publicQuestion(s, s.activeQ) : null,
    progress: { submitted, joined: Object.keys(s.groups).length },
    projected, prompt: s.prompt, showShapes: !!s.showShapes,
    summary: s.summary || null,
    compare: s.compare ? s.compare.map(id => L.SUSPECTS.find(x => x.id === id)) : null,
    featureBook: !!s.featureBook, featureRevealed: s.featureRevealed || [],
    discuss: s.discuss || null, serverNow: Date.now(),
    scan: s.case2 ? [] : scanResults(s),
    culprit: culpritInfo(s),
  };
}

function teacherView(s, online) {
  const groups = [];
  for (const k of groupNames(s)) {
    const el = bookFor(s, k);
    groups.push({
      group: k, label: groupLabel(k), joined: true, online: online(k),
      lastSeen: s.groups[k] ? s.groups[k].lastSeen : null,
      elims: el, remaining: el.filter((x, i) => !x && !(s.case2 && L.SUSPECTS[i].id === L.CULPRIT_ID)).length,
      answers: Object.fromEntries(Object.entries(s.answers[k] || {}).map(([qid, a]) => [qid, { ...a, display: formatAnswer(L.QUESTION_BY_ID[qid], a) }])),
    });
  }
  return {
    role: 'teacher', rev: s.rev,
    session: { code: s.code, className: s.className, isTest: s.isTest, createdAt: s.createdAt },
    stage: s.stage, step: s.step, story: { ...s.story, scenes: scenesFor(s) },
    released: s.released, questions: s.questions, activeQ: s.activeQ,
    scanRevealed: s.scanRevealed, culpritRevealed: s.culpritRevealed,
    projected: s.projected, prompt: s.prompt,
    bookOpen: !!s.bookOpen, bookCmd: s.bookCmd || null,
    groups,
    projector: projectorView(s),
  };
}

// 教師端需要的完整課堂定義（含答案），只經已驗證的教師 API 傳送
function lessonForTeacher() {
  return {
    suspects: L.SUSPECTS,
    steps: L.STEPS,
    stages: L.STAGES.map(st => ({ id: st.id, label: st.label, title: st.title, place: st.place, minutes: st.minutes, clue: st.clue, task: st.task, prompts: st.prompts, teacherNotes: st.teacherNotes, questionIds: L.QUESTIONS.filter(q => q.stage === st.id).map(q => q.id) })),
    questions: L.QUESTIONS,
    scanOptions: L.SCAN_OPTIONS,
    culpritId: L.CULPRIT_ID,
  };
}

// ---------- 課堂流程：按步驟設定整個課堂狀態（上一步／下一步都一致） ----------
function applyStep(s, n) {
  const st = L.STEPS[n];
  const done = L.STEPS.slice(0, n + 1);
  const prevStage = s.stage, prevScene = s.story.scene, prevStep = s.step;
  s.step = n;
  s.stage = st.stage;
  s.culpritRevealed = done.some(x => x.culprit);
  s.released = {};
  done.forEach(x => { if (x.clue) s.released[x.stage] = true; });
  for (const q of L.QUESTIONS) {
    let last = -1;
    done.forEach((x, i) => { if (x.q === q.id) last = i; });
    const qs = s.questions[q.id];
    if (last < 0) { qs.status = 'idle'; qs.revealed = false; continue; }
    // 題目先顯示（等待），老師按「開始作答」後學生才可以揀選
    if (last === n && st.qMode === 'open' && q.type !== 'oral') qs.status = (s.startedQ || {})[q.id] ? 'open' : 'ready';
    else qs.status = 'closed';
    // 「公布答案及解說」一步才顯示答案
    qs.revealed = done.some(x => x.q === q.id && x.reveal);
  }
  if (s.activeQ !== (st.q || null)) s.projected = null;
  s.activeQ = st.q || null;
  s.prompt = st.prompt || null;
  s.compare = st.compare || null; // 追問時顯示比較資料
  s.summary = st.summary || null; // 總結卡
  // 「各個立體圖形有甚麼特徵？」一步：顯示8個立體圖形；完成這一步後才開放嫌疑人特徵簿
  // 完成「重温：嫌疑人特徵簿」一步後，才開放學生的特徵簿
  const review = Math.max(L.STEPS.findIndex(x => x.shapes), L.STEPS.findIndex(x => x.book));
  s.showShapes = !!st.shapes;
  s.featureBook = !!st.book;
  s.bookOpen = n > review;
  // 小組討論計時
  if (st.discuss) {
    if (!s.discuss || prevStep !== n) s.discuss = { text: st.discuss.text, seconds: st.discuss.seconds || 0, startedAt: Date.now() };
  } else s.discuss = null;
  const firstScan = L.STEPS.findIndex(x => x.scan);
  if (n < firstScan) s.scanRevealed = [];
  s.autoScan = n >= firstScan;
  s.case2 = n >= L.STEPS.findIndex(x => x.stage === 'acc1'); // 到「公布掃描結果」一步，自動顯示各組所選問題的掃描結果
  const scene = Math.min(st.scene, scenesFor(s).length - 1);
  if (prevStep == null || prevStage !== st.stage || prevScene !== scene) s.story = { scene, playing: true, token: s.story.token + 1 };
}

// ---------- 教師操作 ----------
function applyTeacherAction(s, act) {
  const t = act && act.type;
  const nScenes = () => scenesFor(s).length;
  switch (t) {
    case 'startAnswer': {
      const q = s.activeQ && s.questions[s.activeQ];
      if (!q || q.status !== 'ready') return '現在沒有等待開始的題目';
      q.status = 'open';
      (s.startedQ || (s.startedQ = {}))[s.activeQ] = true;
      break;
    }
    case 'bookCmd': {
      if (!s.bookOpen) return '學生的特徵簿未開放';
      s.bookCmd = { open: !!act.open, at: Date.now() };
      break;
    }
    case 'goStep': {
      const n = parseInt(act.step, 10);
      if (!(n >= 0 && n < L.STEPS.length)) return '未知步驟';
      applyStep(s, n);
      break;
    }
    case 'revealFeature': {
      // key: '<嫌疑人id>:<欄位>' 或 '<嫌疑人id>:*'（整張卡）
      const m = /^(\d):(baseCount|baseShape|sideCount|sideShape|totalFaces|hasCurvedSurface|\*)$/.exec(String(act.key || ''));
      if (!m || !L.SUSPECTS.some(x => String(x.id) === m[1])) return '資料不正確';
      const set = new Set(s.featureRevealed || []);
      const fields = m[2] === '*' ? FEATURE_FIELDS : [m[2]];
      const allOn = fields.every(f => set.has(`${m[1]}:${f}`));
      fields.forEach(f => (allOn && m[2] !== '*' ? set.delete(`${m[1]}:${f}`) : set.add(`${m[1]}:${f}`)));
      s.featureRevealed = [...set];
      break;
    }
    case 'setStage': {
      if (!L.STAGE_BY_ID[act.stage]) return '未知階段';
      s.stage = act.stage;
      s.story = { scene: 0, playing: false, token: s.story.token + 1 };
      s.prompt = null;
      s.projected = null;
      break;
    }
    case 'play': s.story.playing = true; break;
    case 'pause': s.story.playing = false; break;
    case 'replay': s.story.playing = true; s.story.token++; break;
    case 'nextScene':
      if (s.story.scene < nScenes() - 1) { s.story.scene++; s.story.playing = true; s.story.token++; }
      break;
    case 'prevScene':
      if (s.story.scene > 0) { s.story.scene--; s.story.playing = true; s.story.token++; }
      break;
    case 'gotoScene': {
      const i = parseInt(act.scene, 10);
      if (!(i >= 0 && i < nScenes())) return '未知場景';
      s.story.scene = i; s.story.playing = true; s.story.token++;
      break;
    }
    case 'releaseClue':
      if (!L.STAGE_BY_ID[s.stage].clue) return '此階段沒有線索';
      s.released[s.stage] = true; break;
    case 'hideClue': delete s.released[s.stage]; break;
    case 'openQuestion': {
      const q = L.QUESTION_BY_ID[act.qid];
      if (!q) return '未知題目';
      if (q.type === 'oral') { s.activeQ = q.id; s.questions[q.id].status = 'closed'; break; }
      // 同一時間只開放一條題目
      for (const [id, st] of Object.entries(s.questions)) if (st.status === 'open' && id !== q.id) st.status = 'closed';
      s.questions[q.id].status = 'open';
      s.activeQ = q.id;
      break;
    }
    case 'closeQuestion': {
      const st = s.questions[act.qid];
      if (!st) return '未知題目';
      if (st.status === 'open') st.status = 'closed';
      break;
    }
    case 'showQuestion': { // 只顯示（不開放作答）
      if (!s.questions[act.qid]) return '未知題目';
      s.activeQ = act.qid; break;
    }
    case 'hideQuestion':
      if (s.activeQ && s.questions[s.activeQ].status === 'open') s.questions[s.activeQ].status = 'closed';
      s.activeQ = null; break;
    case 'revealAnswer': {
      const st = s.questions[act.qid];
      if (!st) return '未知題目';
      if (st.status === 'open') st.status = 'closed';
      st.revealed = true; break;
    }
    case 'hideAnswer': {
      const st = s.questions[act.qid];
      if (!st) return '未知題目';
      st.revealed = false; break;
    }
    case 'revealScan': {
      if (!L.SCAN_OPTIONS.some(o => o.id === act.option)) return '未知選項';
      if (!s.scanRevealed.includes(act.option)) s.scanRevealed.push(act.option);
      break;
    }
    case 'hideScan': s.scanRevealed = s.scanRevealed.filter(x => x !== act.option); break;
    case 'revealCulprit':
      s.culpritRevealed = true;
      if (s.stage === 'report') { s.story.scene = nScenes() - 1; s.story.playing = true; s.story.token++; }
      break;
    case 'hideCulprit':
      s.culpritRevealed = false;
      s.story.scene = Math.min(s.story.scene, nScenes() - 1);
      break;
    case 'project': {
      const g = String(act.group);
      if (!s.answers[g] || !s.answers[g][act.qid]) return '這組未有答案';
      s.projected = { group: g, qid: act.qid, anonymous: !!act.anonymous };
      break;
    }
    case 'clearProject': s.projected = null; break;
    case 'setPrompt': s.prompt = act.text ? cleanText(act.text) : null; break;
    case 'resetEliminations': s.elims = {}; s.elims2 = {}; break;
    case 'resetQuestions':
      s.questions = freshQuestions(); s.activeQ = null; s.answers = {}; s.projected = null; s.scanRevealed = []; break;
    case 'resetAll': {
      const keep = { code: s.code, className: s.className, isTest: s.isTest, createdAt: s.createdAt, groups: s.groups, rev: s.rev };
      const fresh = createSession({}, keep);
      Object.keys(s).forEach(k => delete s[k]);
      Object.assign(s, fresh, keep);
      break;
    }
    default: return '未知操作';
  }
  s.rev++;
  return null;
}

module.exports = {
  cleanGroupName, groupLabel, groupNames, elimsFor,
  createSession, applyTeacherAction, validateAnswer, formatAnswer,
  studentView, projectorView, teacherView, lessonForTeacher, blankElims,
};
