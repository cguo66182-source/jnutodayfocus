/**
 * storage.js —— 全项目统一的 localStorage 读写层
 * 规则：所有模块都通过这里的函数读写 localStorage，
 *       页面代码不直接调用 localStorage，方便维护和防错。
 */

/** 通用：读 JSON，读不到或数据损坏时返回默认值，绝不让页面崩溃 */
function readJSON(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : defaultValue;
  } catch (e) {
    return defaultValue; // JSON 损坏等情况兜底
  }
}

/** 通用：写 JSON */
function writeJSON(key, obj) {
  try {
    localStorage.setItem(key, JSON.stringify(obj));
  } catch (e) { /* 存储失败时静默，不影响页面 */ }
}

/** 通用：删除某个 key */
function removeKey(key) {
  try { localStorage.removeItem(key); } catch (e) { /* 静默 */ }
}

// ===== 以下是对接番茄钟的专用函数 =====

/** 设置当前任务（格式已由番茄钟约定：{"title": "..."}） */
function setCurrentTask(title) {
  writeJSON('pomo.currentTask', { title: title });
}

/** 清除当前任务 */
function clearCurrentTask() {
  removeKey('pomo.currentTask');
}

/** 读当前任务（备用，番茄钟自己会读，一般用不上） */
function getCurrentTaskRaw() {
  return readJSON('pomo.currentTask', null);
}

// ===== 备忘录回收箱 =====
// 规则：备忘超过 7 天自动移入回收箱（key: memo.trash），回收箱可还原/彻底删除/清空

var MEMO_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 天（毫秒）

/** 读取有效备忘（自动归档过期项；老数据自动补 id） */
function readMemos() {
  var memos = readJSON('memo.notes', []);
  memos.forEach(function (m, i) {
    if (!m.id) m.id = m.time + '_' + i;
  });
  var now = Date.now();
  var fresh = [], expired = [];
  memos.forEach(function (m) {
    (now - m.time > MEMO_MAX_AGE ? expired : fresh).push(m);
  });
  if (expired.length) {
    var trash = readJSON('memo.trash', []);
    writeJSON('memo.trash', trash.concat(expired));
    writeJSON('memo.notes', fresh);
  }
  return fresh;
}

function readTrash() { return readJSON('memo.trash', []); }

function restoreMemo(id) {
  var trash = readJSON('memo.trash', []);
  var idx = trash.findIndex(function (m) { return m.id === id; });
  if (idx === -1) return;
  var m = trash.splice(idx, 1)[0];
  m.time = Date.now(); // 还原视为新备忘，重新计 7 天
  writeJSON('memo.trash', trash);
  var memos = readJSON('memo.notes', []);
  memos.unshift(m);
  writeJSON('memo.notes', memos);
}

function deleteForever(id) {
  writeJSON('memo.trash', readTrash().filter(function (m) { return m.id !== id; }));
}

function emptyTrash() { removeKey('memo.trash'); }

// ===== 备忘录回收箱 =====
var MEMO_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 天（毫秒）

function readMemos() {
  var memos = readJSON('memo.notes', []);
  memos.forEach(function (m, i) {
    if (!m.id) m.id = m.time + '_' + i;
  });
  var now = Date.now();
  var fresh = [], expired = [];
  memos.forEach(function (m) {
    (now - m.time > MEMO_MAX_AGE ? expired : fresh).push(m);
  });
  if (expired.length) {
    var trash = readJSON('memo.trash', []);
    writeJSON('memo.trash', trash.concat(expired));
    writeJSON('memo.notes', fresh);
  }
  return fresh;
}

function readTrash() { return readJSON('memo.trash', []); }

function restoreMemo(id) {
  var trash = readJSON('memo.trash', []);
  var idx = trash.findIndex(function (m) { return m.id === id; });
  if (idx === -1) return;
  var m = trash.splice(idx, 1)[0];
  m.time = Date.now();
  writeJSON('memo.trash', trash);
  var memos = readJSON('memo.notes', []);
  memos.unshift(m);
  writeJSON('memo.notes', memos);
}

function deleteForever(id) {
  writeJSON('memo.trash', readTrash().filter(function (m) { return m.id !== id; }));
}

function emptyTrash() { removeKey('memo.trash'); }