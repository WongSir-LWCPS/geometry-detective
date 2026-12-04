'use strict';
// 簡單而可靠的 JSON 檔案儲存：所有狀態以伺服器為準，
// 每次變更後（合併 200ms 內的變更）以「寫入暫存檔 → 改名」方式原子寫入，
// 伺服器重新啟動後可完整恢復課堂狀態。
const fs = require('fs');
const path = require('path');

class Store {
  constructor(file) {
    this.file = file;
    this.data = { sessions: {}, teacherTokens: {} };
    this.timer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
        this.data.sessions ||= {};
        this.data.teacherTokens ||= {};
      } catch (e) {
        const bad = file + '.corrupt-' + Date.now();
        fs.renameSync(file, bad);
        console.error('[store] 資料檔損壞，已備份至', bad);
      }
    }
  }
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 200);
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store };
