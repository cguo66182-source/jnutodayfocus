/**
 * pomodoro.js —— 番茄钟核心模块
 * 状态机：idle / focusing / shortBreak / longBreak
 * 对外接口：start() pause() resume() reset() getState()
 *          setConfig() startTask() getCurrentTask()
 * 说明：倒计时全部基于时间戳计算，不使用 setInterval 累加计数
 */

// ==================== 一、配置与状态定义 ====================

// 默认配置（分钟），可被 setConfig 覆盖
const DEFAULT_CONFIG = {
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  autoNext: true,     // 休息结束后是否自动进入下一组专注
  // 秒级覆盖项：用于调试和自动切换测试（如 focusSec: 5）
  focusSec: null,
  shortSec: null,
  longSec: null
};

const STORAGE_KEY_CONFIG = 'pomo.config';        // 设置持久化 key
const STORAGE_KEY_TASK   = 'pomo.currentTask';   // 与开发B对接的当前任务 key

// 统一状态变量，禁止在别处直接赋值，必须通过 transitionTo() 改状态
let state = 'idle';
let endTime = null;       // 当前阶段的结束时间戳（毫秒）
let remaining = 0;        // 暂停时保存的剩余毫秒
let completedCount = 0;   // 已完成的专注轮数（进 longBreak 后清零）
let currentTask = null;   // 当前任务对象 { title }

// 配置从 localStorage 读取，没有则用默认值
let config = loadConfig();

// ==================== 二、状态机：统一转移函数 ====================

/**
 * 统一的状态转移函数：所有状态变化只允许在这里发生
 * @param {string} next 目标状态
 */
function transitionTo(next) {
  state = next;
  if (next === 'idle') {
    endTime = null;
    remaining = 0;
  }
  notifyStateChange(); // 内部钩子：可在这里更新页面显示
}

/**
 * 计算各阶段总时长（毫秒），优先使用秒级覆盖项
 */
function durationMs(phase) {
  if (phase === 'focusing') {
    return (config.focusSec ?? config.focusMin * 60) * 1000;
  }
  if (phase === 'shortBreak') {
    return (config.shortSec ?? config.shortMin * 60) * 1000;
  }
  if (phase === 'longBreak') {
    return (config.longSec ?? config.longMin * 60) * 1000;
  }
  return 0;
}

/**
 * 启动/进入某个计时阶段：计算结束时间戳并开始 tick
 */
function enterPhase(phase) {
  remaining = durationMs(phase);
  endTime = Date.now() + remaining;
  transitionTo(phase);
  ensureTicker(); // 只保证有一个低频心跳，不做计数
}

// ==================== 三、对外接口 ====================

/** 开始（idle 下才可调用，进入 focusing） */
function start() {
  if (state !== 'idle') return;
  enterPhase('focusing');
}

/** 暂停 */
function pause() {
  // 边界：idle 下调用 pause 直接忽略，不报错
  if (state === 'idle') return;
  remaining = getRemaining(); // 记录当前剩余
  endTime = null;             // 停止计时
}

/** 继续（暂停状态下重算 endTime） */
function resume() {
  // 只有处于计时阶段且确实暂停过（endTime 为空）时才生效
  if (state === 'idle' || endTime !== null) return;
  endTime = Date.now() + remaining;
  ensureTicker();
}

/** 重置：回 idle，完成数清零 */
function reset() {
  completedCount = 0;
  transitionTo('idle');
}

/**
 * 对外暴露状态
 * @returns {{status: string, remaining: number, completedCount: number}}
 */
function getState() {
  return {
    status: state,
    remaining: getRemaining(),
    completedCount
  };
}

/**
 * 修改配置：合并传入项 → 保存到 localStorage → 若处于计时中则提示（不强制打断）
 * @param {{focusMin?, shortMin?, longMin?, autoNext?, focusSec?, shortSec?, longSec?}} cfg
 */
function setConfig(cfg) {
  config = Object.assign({}, config, cfg);
  saveConfig();
  // 边界：计时中打开设置面板并修改时长——只改配置，
  // 当前轮次按旧时长走完，下一轮生效（也可在这里强制 reset，看产品需要）
}

/** 绑定当前任务（开发B的 storage.js 也会写 pomo.currentTask，这里兼容读） */
function startTask(title) {
  currentTask = { title };
  try {
    localStorage.setItem(STORAGE_KEY_TASK, JSON.stringify(currentTask));
  } catch (e) { /* localStorage 不可用时静默降级 */ }
}

/** 读取当前任务：优先内存，其次 localStorage（开发B写入的场景） */
function getCurrentTask() {
  if (currentTask) return currentTask;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TASK);
    if (raw) currentTask = JSON.parse(raw);
  } catch (e) { /* 解析失败返回 null */ }
  return currentTask;
}

// ==================== 四、内部：倒计时与完成处理 ====================

// 低频心跳：仅负责检测是否到点，不累计计数（计数全由时间戳相减得出）
let tickerId = null;

function ensureTicker() {
  if (tickerId !== null) return;
  tickerId = setInterval(tick, 250);
}

function stopTickerIfIdle() {
  if (state === 'idle' && tickerId !== null) {
    clearInterval(tickerId);
    tickerId = null;
  }
}

/** 计算剩余毫秒：暂停时读 remaining，计时时用时间戳相减 */
function getRemaining() {
  if (endTime === null) return remaining; // 暂停中或 idle
  return Math.max(0, endTime - Date.now());
}

/** 每次心跳：到点就触发阶段切换 */
function tick() {
  if (endTime === null) return; // 暂停中无需处理
  if (getRemaining() <= 0) onPhaseEnd();
}

/** 当前阶段归零后的统一处理 */
function onPhaseEnd() {
   if (state === 'focusing') {
    completedCount++;
    recordDailyComplete();   // 新增：记入"今日已完成"
    if (completedCount % 4 === 0) {
      alertUser('一组4轮专注完成，进入长休息');
      enterPhase('longBreak');
    } else {
      alertUser('专注完成，进入短休息');
      enterPhase('shortBreak');
    }
  } else if (state === 'shortBreak' || state === 'longBreak') {
    // 长休息结束后，完成数清零，开始新一轮循环
    if (state === 'longBreak') completedCount = 0;
    if (config.autoNext) {
      alertUser('休息结束，自动开始下一轮专注');
      enterPhase('focusing');
    } else {
      alertUser('休息结束');
      transitionTo('idle');
    }
    stopTickerIfIdle();
  }
}

/**
 * 每日完成统计：按天记录，存到 pomo.daily
 * 格式：{"date": "2026-12-01", "count": 3}
 * 读到的不属于今天就重置——保证"今日"永远准。
 */
function recordDailyComplete() {
  try {
    const today = new Date().toDateString();   // 如 "Mon Dec 01 2026"
    const raw = localStorage.getItem('pomo.daily');
    let data = raw ? JSON.parse(raw) : null;
    if (!data || data.date !== today) {
      data = { date: today, count: 0 };
    }
    data.count++;
    localStorage.setItem('pomo.daily', JSON.stringify(data));
    // 追加到历史（热力图数据源）：按 ISO 日期累计
    const iso = new Date().toISOString().slice(0, 10);   // "2026-12-01"
    const hist = JSON.parse(localStorage.getItem('pomo.history') || '[]');
    const entry = hist.find(function (h) { return h.date === iso; });
    if (entry) { entry.count++; } else { hist.push({ date: iso, count: 1 }); }
    localStorage.setItem('pomo.history', JSON.stringify(hist));
  } catch (e) { /* 静默，不影响主流程 */ }
}

/** 对外：读今日完成数（读不到返回 0） */
function getDailyCount() {
  try {
    const raw = localStorage.getItem('pomo.daily');
    const data = raw ? JSON.parse(raw) : null;
    return (data && data.date === new Date().toDateString()) ? data.count : 0;
  } catch (e) { return 0; }
}

/**
 * 切回前台（或任何时刻）时强制重算：监听 visibilitychange，
 * 防止浏览器后台节流导致显示漂移。因为剩余时间本身就是
 * Date.now() 算出来的，这里只需触发一次界面刷新。
 */
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) notifyStateChange();
});
window.addEventListener('focus', notifyStateChange);

// ==================== 五、提示音与通知 ====================

/** WebAudio 蜂鸣：两声短促振荡器提示音，无需音频文件 */
function beep(times = 2) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.4);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.4 + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.4);
      osc.stop(ctx.currentTime + i * 0.4 + 0.3);
    }
  } catch (e) { /* 浏览器不支持时静默 */ }
}

let notifPermissionAsked = false;

/** 统一提醒：蜂鸣 + 通知（无权限或被拒则降级为标题闪烁） */
function alertUser(message) {
  beep();
  if (!('Notification' in window)) { flashTitle(message); return; }
  if (Notification.permission === 'granted') {
    new Notification('番茄钟', { body: message });
  } else if (Notification.permission !== 'denied' && !notifPermissionAsked) {
    notifPermissionAsked = true;
    Notification.requestPermission().then(p => {
      if (p === 'granted') new Notification('番茄钟', { body: message });
      else flashTitle(message);
    });
  } else {
    flashTitle(message);
  }
}

let flashTimer = null;
/** 降级方案：标题闪烁提醒 */
function flashTitle(message, durationMsTotal = 5000) {
  const original = document.title;
  let on = false;
  clearInterval(flashTimer);
  flashTimer = setInterval(() => {
    document.title = (on = !on) ? '【提醒】' + message : original;
  }, 500);
  setTimeout(() => {
    clearInterval(flashTimer);
    document.title = original;
  }, durationMsTotal);
}

// ==================== 六、持久化 ====================

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
    return raw ? Object.assign({}, DEFAULT_CONFIG, JSON.parse(raw)) : { ...DEFAULT_CONFIG };
  } catch (e) {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig() {
  try {
    localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(config));
  } catch (e) { /* 静默 */ }
}

// ==================== 七、界面刷新钩子（页面侧可覆写 renderPomodoro） ====================

function notifyStateChange() {
  if (typeof window.renderPomodoro === 'function') {
    window.renderPomodoro(getState());
  }
}

// 周期性刷新显示（ paused 时 remaining 不变，显示也不变；计时时每秒变化）
setInterval(() => { if (endTime !== null) notifyStateChange(); }, 500);