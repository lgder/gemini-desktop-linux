// @name Quota Monitor
// @name:zh-CN 额度监控
// @name:zh-TW 額度監控
// @description Monitor Gemini 5-hour and weekly usage quota in real time via batchexecute (jSf9Qc) with event-driven refresh. Pill sits in the input box bottom-left toolbar.
// @description:zh-CN 实时监控 Gemini 5 小时与周用量额度（基于 jSf9Qc 事件驱动刷新，零轮询）。状态胶囊位于输入框左下角工具栏，点击展开进度条与重置倒计时。
// @description:zh-TW 即時監控 Gemini 5 小時與週用量額度（基於 jSf9Qc 事件驅動刷新，零輪詢）。狀態膠囊位於輸入框左下角工具列，點擊展開進度條與重設倒數計時。
// @target all

const QUOTA_RPC_ID = 'jSf9Qc';
const WIDGET_ID = 'gdu-quota-widget';
const POPOVER_ID = 'gdu-quota-popover';

const QUOTA_THROTTLE_MS = 15_000;
const QUOTA_REPLY_DELAY_MS = 1_500;
const QUOTA_RESET_BUFFER_MS = 5_000;
const QUOTA_RESET_RETRY_MS = 30_000;
const QUOTA_WIZ_POLL_MS = 200;
const QUOTA_WIZ_MAX_ATTEMPTS = 25;
const QUOTA_TICK_MS = 30_000;
const QUOTA_MAX_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const QUOTA_WARN_PERCENT = 75;
const QUOTA_DANGER_PERCENT = 90;
const REPLY_SETTLE_MS = 800;
const REPLY_BG_SETTLE_MS = 2_000;

const RESPONSE_SELECTOR = 'chat-window model-response';
const BODY_SELECTOR = 'model-response-content message-content .markdown-main-panel[id][aria-busy]';
const COPY_SELECTOR = 'message-actions copy-button button:not([disabled]):not([aria-disabled="true"])';
const STOP_SELECTOR = 'button[aria-label="Stop response"], button[aria-label^="停止"]';
const RESPONSE_ERROR_SELECTOR = '[role="alert"], response-error, message-error';

const ACCOUNT_PREFIX_RE = /^(\/u\/\d+)(?:\/|$)/;

const TIER_LABELS = {
  1: 'Free',
  2: 'Pro',
  3: 'Ultra',
  4: 'Plus',
  6: 'Ultra',
};

const I18N = {
  panel_title: {
    zh_CN: 'Gemini 额度',
    zh_TW: 'Gemini 額度',
    en: 'Gemini Quota',
  },
  tooltip_head: {
    zh_CN: 'Gemini 额度监控（点击展开详情）',
    zh_TW: 'Gemini 額度監控（點擊展開詳情）',
    en: 'Gemini Quota Monitor (click for details)',
  },
  tooltip_tier: {
    zh_CN: '套餐：$1',
    zh_TW: '方案：$1',
    en: 'Plan: $1',
  },
  tooltip_5h: {
    zh_CN: '5 小时：$1%$2',
    zh_TW: '5 小時：$1%$2',
    en: '5-hour: $1%$2',
  },
  tooltip_weekly: {
    zh_CN: '周用量：$1%$2',
    zh_TW: '週用量：$1%$2',
    en: 'Weekly: $1%$2',
  },
  tooltip_credits: {
    zh_CN: 'AI Credits：$1',
    zh_TW: 'AI Credits：$1',
    en: 'AI Credits: $1',
  },
  tooltip_loading: {
    zh_CN: '正在拉取额度…',
    zh_TW: '正在載入額度…',
    en: 'Loading quota…',
  },
  tooltip_error: {
    zh_CN: '错误：$1',
    zh_TW: '錯誤：$1',
    en: 'Error: $1',
  },
  tooltip_hint: {
    zh_CN: '排查：打开 /usage 在 Network 过滤 batchexecute 核对 rpcids',
    zh_TW: '排查：開啟 /usage 在 Network 過濾 batchexecute 核對 rpcids',
    en: 'Debug: open /usage and filter batchexecute in Network to check rpcids',
  },
  row_5h: {
    zh_CN: '5 小时窗口',
    zh_TW: '5 小時視窗',
    en: '5-hour window',
  },
  row_weekly: {
    zh_CN: '周用量窗口',
    zh_TW: '週用量視窗',
    en: 'Weekly window',
  },
  row_credits: {
    zh_CN: '剩余 AI Credits',
    zh_TW: '剩餘 AI Credits',
    en: 'Remaining AI Credits',
  },
  loading_body: {
    zh_CN: '正在拉取 Gemini 额度…',
    zh_TW: '正在載入 Gemini 額度…',
    en: 'Fetching Gemini quota…',
  },
  empty_body: {
    zh_CN: '尚未获取额度数据，可点击下方刷新。',
    zh_TW: '尚未取得額度資料，可點擊下方重新整理。',
    en: 'No quota data yet. Click Refresh below.',
  },
  error_hint: {
    zh_CN: '可打开 $1 在 Network 面板过滤 batchexecute 核对 rpcids（当前：$2）',
    zh_TW: '可開啟 $1 在 Network 面板過濾 batchexecute 核對 rpcids（目前：$2）',
    en: 'Open $1 and filter batchexecute in Network to verify rpcids (current: $2)',
  },
  updated_prefix: {
    zh_CN: '上次更新：$1',
    zh_TW: '上次更新：$1',
    en: 'Updated $1',
  },
  updating: {
    zh_CN: '更新中…',
    zh_TW: '更新中…',
    en: 'Updating…',
  },
  not_updated: {
    zh_CN: '尚未更新',
    zh_TW: '尚未更新',
    en: 'Not updated yet',
  },
  btn_refresh: {
    zh_CN: '刷新',
    zh_TW: '重新整理',
    en: 'Refresh',
  },
  btn_refreshing: {
    zh_CN: '刷新中…',
    zh_TW: '重新整理中…',
    en: 'Refreshing…',
  },
  btn_open_usage: {
    zh_CN: '打开 /usage',
    zh_TW: '開啟 /usage',
    en: 'Open /usage',
  },
  btn_close: {
    zh_CN: '关闭',
    zh_TW: '關閉',
    en: 'Close',
  },
  reset_soon: {
    zh_CN: '即将重置',
    zh_TW: '即將重設',
    en: 'Resets soon',
  },
  reset_in: {
    zh_CN: '$1 后重置',
    zh_TW: '$1 後重設',
    en: 'Resets in $1',
  },
  rel_just_now: {
    zh_CN: '刚刚',
    zh_TW: '剛剛',
    en: 'just now',
  },
  rel_min_ago: {
    zh_CN: '$1 分钟前',
    zh_TW: '$1 分鐘前',
    en: '$1m ago',
  },
  rel_hour_ago: {
    zh_CN: '$1 小时前',
    zh_TW: '$1 小時前',
    en: '$1h ago',
  },
  rel_day_ago: {
    zh_CN: '$1 天前',
    zh_TW: '$1 天前',
    en: '$1d ago',
  },
  err_empty_response: {
    zh_CN: '接口返回空响应',
    zh_TW: '介面回傳空回應',
    en: 'Empty response from server',
  },
  err_html_response: {
    zh_CN: '返回非 JSON（登录态可能已失效）',
    zh_TW: '回傳非 JSON（登入狀態可能已失效）',
    en: 'Non-JSON response (session may have expired)',
  },
  err_frame_not_found: {
    zh_CN: '未找到 $1 响应帧（rpcid 可能已变更）',
    zh_TW: '找不到 $1 回應幀（rpcid 可能已變更）',
    en: 'Response frame $1 not found (rpcid may have changed)',
  },
  err_empty_payload: {
    zh_CN: '额度载荷为空（登录态可能失效或接口变更）',
    zh_TW: '額度載荷為空（登入狀態可能失效或介面變更）',
    en: 'Empty quota payload (session expired or API changed)',
  },
  err_invalid_json: {
    zh_CN: '额度载荷 JSON 解析失败',
    zh_TW: '額度載荷 JSON 解析失敗',
    en: 'Failed to parse quota payload JSON',
  },
  err_invalid_shape: {
    zh_CN: '额度载荷结构异常',
    zh_TW: '額度載荷結構異常',
    en: 'Unexpected quota payload shape',
  },
  err_empty_rows: {
    zh_CN: '未解析到 5h/周额度窗口',
    zh_TW: '未解析到 5h/週額度視窗',
    en: 'No 5-hour or weekly quota windows found',
  },
  err_missing_wiz: {
    zh_CN: '未读取到 WIZ_global_data.SNlM0e（请确认已登录）',
    zh_TW: '未讀取到 WIZ_global_data.SNlM0e（請確認已登入）',
    en: 'WIZ_global_data.SNlM0e missing (ensure you are signed in)',
  },
  err_network: {
    zh_CN: '请求失败：$1',
    zh_TW: '請求失敗：$1',
    en: 'Request failed: $1',
  },
  err_read: {
    zh_CN: '读取响应失败：$1',
    zh_TW: '讀取回應失敗：$1',
    en: 'Failed to read response: $1',
  },
  err_generic: {
    zh_CN: '获取额度失败',
    zh_TW: '取得額度失敗',
    en: 'Failed to fetch quota',
  },
};

function tr(key, ...args) {
  const dict = I18N[key];
  let text = geminiUserscript.t(dict, dict ? dict.en : key);
  for (let i = 0; i < args.length; i++) {
    text = text.replace(`$${i + 1}`, String(args[i]));
  }
  return text;
}

const CSS = `
.leading-actions-wrapper:has(> [id^="gdu-"]),
.leading-actions-wrapper :has(> [id^="gdu-"]) {
  flex-wrap: wrap !important;
  align-items: center;
  row-gap: 6px;
  height: auto !important;
  max-height: none !important;
  min-width: 0;
}
.leading-actions-wrapper:has(> [id^="gdu-"]) > *,
.leading-actions-wrapper :has(> [id^="gdu-"]) > * {
  flex-shrink: 0 !important;
}
.gdu-quota-widget {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  min-width: 0;
  max-width: min(260px, 100%);
  height: 36px;
  padding: 0 12px;
  gap: 7px;
  border: none;
  border-radius: var(--gem-sys-shape--corner-full, 9999px);
  background-color: var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--surface-container-high, rgba(0, 0, 0, 0.08)));
  color: var(--lumi-sys-color--on-surface, var(--gem-sys-color--on-surface, #1f1f1f));
  box-shadow: none;
  overflow: hidden;
  box-sizing: border-box;
  font-family: "Google Sans Flex", "Google Sans", "Helvetica Neue", system-ui, sans-serif;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  outline: none;
  user-select: none;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}
.gdu-quota-widget:hover {
  background-color: var(--lumi-sys-color-states--hover-on-surface, color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 12%, transparent));
}
.gdu-quota-widget:focus-visible {
  outline: 2px solid var(--gem-sys-color--primary, #0b57d0);
  outline-offset: -2px;
}
.gdu-quota-widget.gdu-quota-floating {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 9998;
  background-color: var(--lumi-sys-color--surface-bright, var(--gem-sys-color--surface-container, #f0f4f9));
  border: 1px solid var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--outline-variant, #c4c7c5));
  box-shadow: var(--lumi-sys-elevation--level2, 0 3px 12px rgba(0, 0, 0, 0.16));
}
.gdu-quota-dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  flex-shrink: 0;
  background: var(--lumi-sys-color--on-surface-variant, #80868b);
}
.gdu-quota-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.gdu-quota-ok {
  color: #146c2e;
}
body.dark-theme .gdu-quota-ok {
  color: #81c995;
}
.gdu-quota-ok .gdu-quota-dot,
.gdu-quota-fill-ok {
  background: #1e8e3e;
}
body.dark-theme .gdu-quota-ok .gdu-quota-dot,
body.dark-theme .gdu-quota-fill-ok {
  background: #81c995;
}
.gdu-quota-warn {
  color: #9a6700;
}
body.dark-theme .gdu-quota-warn {
  color: #fdd663;
}
.gdu-quota-warn .gdu-quota-dot,
.gdu-quota-fill-warn {
  background: #d97706;
}
body.dark-theme .gdu-quota-warn .gdu-quota-dot,
body.dark-theme .gdu-quota-fill-warn {
  background: #fdd663;
}
.gdu-quota-danger {
  color: #b3261e;
}
body.dark-theme .gdu-quota-danger {
  color: #f2b8b5;
}
.gdu-quota-danger .gdu-quota-dot,
.gdu-quota-fill-danger {
  background: #b3261e;
}
body.dark-theme .gdu-quota-danger .gdu-quota-dot,
body.dark-theme .gdu-quota-fill-danger {
  background: #f2b8b5;
}
.gdu-quota-muted {
  color: var(--lumi-sys-color--on-surface-variant, var(--gem-sys-color--on-surface-variant, #444746));
}
@container (max-width: 380px) {
  .gdu-quota-widget:not(.gdu-quota-floating) {
    max-width: 150px;
    padding: 0 9px;
    font-size: 12px;
  }
}
@keyframes gdu-quota-pop-in {
  from {
    opacity: 0;
    transform: translateY(4px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.gdu-quota-popover {
  position: fixed;
  z-index: 9999;
  width: 332px;
  max-width: calc(100vw - 24px);
  padding: 16px;
  border-radius: var(--gem-sys-shape--corner-large-increased, 20px);
  background: var(--lumi-sys-color--surface-bright, var(--gem-sys-color--surface-container, #ffffff));
  color: var(--lumi-sys-color--on-surface, var(--gem-sys-color--on-surface, #1f1f1f));
  border: 1px solid var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--outline-variant, #e1e3e1));
  box-shadow: var(--lumi-sys-elevation--level2, 0 4px 24px rgba(0, 0, 0, 0.14));
  font-family: "Google Sans Flex", "Google Sans", "Helvetica Neue", system-ui, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  transform-origin: bottom left;
  animation: gdu-quota-pop-in 140ms cubic-bezier(0.2, 0, 0, 1);
}
body.dark-theme .gdu-quota-popover {
  background: var(--gem-sys-color--surface-container, #1e1f20);
  border-color: color-mix(in srgb, var(--gem-sys-color--outline-variant, #444746) 80%, transparent);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}
.gdu-quota-popover * {
  box-sizing: border-box;
}
.gdu-quota-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.gdu-quota-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
}
.gdu-quota-tier {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--gem-sys-color--primary, #0b57d0) 14%, transparent);
  color: var(--gem-sys-color--primary, #0b57d0);
}
body.dark-theme .gdu-quota-tier {
  background: rgba(168, 199, 250, 0.18);
  color: #a8c7fa;
}
.gdu-quota-close {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--lumi-sys-color--on-surface-variant, #444746);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.gdu-quota-close:hover {
  background: color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 8%, transparent);
}
.gdu-quota-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.gdu-quota-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.gdu-quota-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
}
.gdu-quota-pct {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.gdu-quota-bar-track {
  height: 7px;
  border-radius: 9999px;
  overflow: hidden;
  background: color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 10%, transparent);
}
body.dark-theme .gdu-quota-bar-track {
  background: rgba(255, 255, 255, 0.14);
}
.gdu-quota-bar-fill {
  height: 100%;
  border-radius: 9999px;
  transition: width 200ms ease;
}
.gdu-quota-reset {
  font-size: 11.5px;
  color: var(--lumi-sys-color--on-surface-variant, var(--gem-sys-color--on-surface-variant, #444746));
  font-variant-numeric: tabular-nums;
}
.gdu-quota-credits {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 1px solid var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--outline-variant, #e1e3e1));
  font-size: 12.5px;
}
.gdu-quota-meta {
  font-size: 12.5px;
  color: var(--lumi-sys-color--on-surface-variant, var(--gem-sys-color--on-surface-variant, #444746));
}
.gdu-quota-error {
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(179, 38, 30, 0.08);
  color: #b3261e;
  font-size: 11.5px;
  word-break: break-word;
}
body.dark-theme .gdu-quota-error {
  background: rgba(242, 184, 181, 0.12);
  color: #f2b8b5;
}
.gdu-quota-hint {
  margin-top: 4px;
  opacity: 0.85;
  font-size: 11px;
}
.gdu-quota-foot {
  padding-top: 10px;
  border-top: 1px solid var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--outline-variant, #e1e3e1));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.gdu-quota-updated {
  font-size: 11.5px;
  color: var(--lumi-sys-color--on-surface-variant, var(--gem-sys-color--on-surface-variant, #444746));
}
.gdu-quota-foot-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.gdu-quota-btn {
  appearance: none;
  border: 1px solid var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--outline-variant, #c4c7c5));
  background: transparent;
  color: var(--lumi-sys-color--on-surface, var(--gem-sys-color--on-surface, #1f1f1f));
  border-radius: 9999px;
  padding: 5px 12px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  transition: background-color 150ms ease;
}
.gdu-quota-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 8%, transparent);
}
.gdu-quota-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
`;

function extractAccountPrefix(pathname = '') {
  const m = ACCOUNT_PREFIX_RE.exec(String(pathname || ''));
  return m ? m[1] : '';
}

function getQuotaLevel(percent) {
  const n = Number(percent);
  if (!Number.isFinite(n)) return 'unknown';
  if (n >= QUOTA_DANGER_PERCENT) return 'danger';
  if (n >= QUOTA_WARN_PERCENT) return 'warn';
  return 'ok';
}

function formatCountdown(targetMs, nowMs = Date.now()) {
  const ts = Number(targetMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.floor((ts - nowMs) / 1000);
  if (diffSec <= 0) return tr('reset_soon');
  const totalMin = Math.ceil(diffSec / 60);
  if (totalMin < 60) return tr('reset_in', `${totalMin}m`);
  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) {
    const dur = remMin > 0 ? `${totalHours}h ${remMin}m` : `${totalHours}h`;
    return tr('reset_in', dur);
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  const dur = remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  return tr('reset_in', dur);
}

function formatCompactCountdown(targetMs, nowMs = Date.now()) {
  const ts = Number(targetMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.floor((ts - nowMs) / 1000);
  if (diffSec <= 0) return '0m';
  const totalMin = Math.ceil(diffSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) {
    return remMin > 0 ? `${totalHours}h${remMin}m` : `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d${remHours}h` : `${days}d`;
}

function formatResetClock(targetMs) {
  const ts = Number(targetMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mi}`;
}

function formatLocalResetTime(targetMs) {
  const ts = Number(targetMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

function formatRelativeTime(tsMs, nowMs = Date.now()) {
  const ts = Number(tsMs);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return tr('rel_just_now');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return tr('rel_min_ago', diffMin);
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return tr('rel_hour_ago', diffHour);
  const diffDay = Math.floor(diffHour / 24);
  return tr('rel_day_ago', diffDay);
}

function parseWindowRow(rows, kind) {
  const row = rows.find(item => Array.isArray(item) && item[2] === kind);
  if (!row) return null;
  if (row[1] === null || row[1] === undefined || row[1] === '') return null;
  const rawRatio = Number(row[1]);
  if (!Number.isFinite(rawRatio)) return null;
  const usedRatio = Math.min(1, Math.max(0, rawRatio));
  const usedPercent = Math.min(100, Math.max(0, Math.round(usedRatio * 100)));
  const resetSecRaw = Number(row[3]?.[0]?.[0]);
  const resetSec = Number.isFinite(resetSecRaw) && resetSecRaw > 0 ? resetSecRaw : null;
  const resetAtMs = resetSec !== null ? resetSec * 1000 : null;
  const remainingRaw = row[0];
  const remaining =
    remainingRaw !== null && remainingRaw !== undefined && Number.isFinite(Number(remainingRaw))
      ? Number(remainingRaw)
      : null;
  return {kind, remaining, usedRatio, usedPercent, resetSec, resetAtMs};
}

function findWrbFrame(node, rpcId) {
  if (!Array.isArray(node)) return null;
  if (node[0] === 'wrb.fr' && node[1] === rpcId) return node;
  for (const child of node) {
    if (Array.isArray(child)) {
      const hit = findWrbFrame(child, rpcId);
      if (hit) return hit;
    }
  }
  return null;
}

function parseBatchExecuteResponse(text, rpcId = QUOTA_RPC_ID) {
  const raw = String(text ?? '');
  if (!raw.trim()) {
    return {ok: false, reason: 'empty_response', message: tr('err_empty_response')};
  }
  const stripped = raw.replace(/^\)\]\}'\s*/, '');
  if (/^\s*</.test(stripped)) {
    return {ok: false, reason: 'html_response', message: tr('err_html_response')};
  }

  let frame = null;
  for (const line of stripped.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('[')) continue;
    try {
      const parsed = JSON.parse(trimmed);
      const hit = findWrbFrame(parsed, rpcId);
      if (hit) {
        frame = hit;
        break;
      }
    } catch {}
  }

  if (!frame) {
    return {ok: false, reason: 'frame_not_found', message: tr('err_frame_not_found', rpcId)};
  }
  if (typeof frame[2] !== 'string' || !frame[2].trim()) {
    return {ok: false, reason: 'empty_payload', message: tr('err_empty_payload')};
  }

  let payload;
  try {
    payload = JSON.parse(frame[2]);
  } catch {
    return {ok: false, reason: 'invalid_payload_json', message: tr('err_invalid_json')};
  }
  if (!Array.isArray(payload)) {
    return {ok: false, reason: 'invalid_payload_shape', message: tr('err_invalid_shape')};
  }

  const tierCode = payload[0];
  const tier =
    TIER_LABELS[tierCode] ??
    (tierCode !== undefined && tierCode !== null ? `Unknown(${tierCode})` : 'Unknown');
  const rows = Array.isArray(payload[1]) ? payload[1] : [];
  const fiveHour = parseWindowRow(rows, 1);
  const weekly = parseWindowRow(rows, 2);
  const creditsRow = rows.find(item => Array.isArray(item) && item[2] === 3);
  const creditsRaw = creditsRow?.[0];
  const credits =
    creditsRaw !== undefined && creditsRaw !== null && Number.isFinite(Number(creditsRaw))
      ? Number(creditsRaw)
      : null;

  if (!fiveHour && !weekly) {
    return {ok: false, reason: 'empty_quota_rows', message: tr('err_empty_rows')};
  }

  return {ok: true, data: {tierCode, tier, fiveHour, weekly, credits}};
}

function readWizData() {
  try {
    const wiz = window.WIZ_global_data;
    if (!wiz || typeof wiz !== 'object') return null;
    const snlm0e = typeof wiz.SNlM0e === 'string' ? wiz.SNlM0e : String(wiz.SNlM0e ?? '');
    if (!snlm0e) return null;
    return {
      SNlM0e: snlm0e,
      cfb2h: typeof wiz.cfb2h === 'string' ? wiz.cfb2h : String(wiz.cfb2h ?? ''),
      FdrFJe: typeof wiz.FdrFJe === 'string' ? wiz.FdrFJe : String(wiz.FdrFJe ?? ''),
      TuX5cc: (typeof wiz.TuX5cc === 'string' ? wiz.TuX5cc : String(wiz.TuX5cc ?? '')) || 'zh-CN',
    };
  } catch {
    return null;
  }
}

function formatCompactSummary(data, nowMs = Date.now()) {
  if (!data) return '';
  const parts = [];
  if (data.fiveHour) {
    const fiveParts = [`${data.fiveHour.usedPercent}%`];
    if (data.fiveHour.resetAtMs) {
      const cd = formatCompactCountdown(data.fiveHour.resetAtMs, nowMs);
      const clock = formatResetClock(data.fiveHour.resetAtMs);
      if (cd) fiveParts.push(cd);
      if (clock) fiveParts.push(clock);
    }
    parts.push(fiveParts.join(' '));
  }
  if (data.weekly) parts.push(`W ${data.weekly.usedPercent}%`);
  return parts.join(' · ');
}

function highestPercent(data) {
  if (!data) return NaN;
  const vals = [];
  if (data.fiveHour) vals.push(data.fiveHour.usedPercent);
  if (data.weekly) vals.push(data.weekly.usedPercent);
  return vals.length > 0 ? Math.max(...vals) : NaN;
}

function collectResetCandidates(data) {
  if (!data) return [];
  const out = [];
  if (data.fiveHour?.resetAtMs) out.push(data.fiveHour.resetAtMs);
  if (data.weekly?.resetAtMs) out.push(data.weekly.resetAtMs);
  return out;
}

function isElementConnected(el) {
  if (!el) return false;
  if (typeof el.isConnected === 'boolean') return el.isConnected;
  let cur = el;
  while (cur) {
    if (cur === document.documentElement || cur === document.body) return true;
    cur = cur.parentNode;
  }
  return false;
}

function getNextSibling(el) {
  if (!el) return null;
  if ('nextSibling' in el) return el.nextSibling;
  const parent = el.parentNode;
  if (!parent || !Array.isArray(parent.childNodes)) return null;
  const idx = parent.childNodes.indexOf(el);
  return idx >= 0 && idx + 1 < parent.childNodes.length ? parent.childNodes[idx + 1] : null;
}

const state = {
  status: 'idle',
  loading: false,
  data: null,
  lastError: null,
  lastFetchAt: 0,
  lastSuccessAt: 0,
  accountPrefix: extractAccountPrefix(window.location?.pathname || ''),
  lastPath: window.location?.pathname || '',
  epoch: 0,
  nextResetAtMs: 0,
  pendingResetRefresh: false,
  clockSkewRetried: false,
};

let disposed = false;
let inFlightPromise = null;
let inFlightEpoch = -1;
let pendingFollowUp = null;
let replyTimer = null;
let throttleTimer = null;
let resetTimer = null;
let wizPollTimer = null;
let mountTimer = null;
let scanReplyTimer = null;
let tickInterval = null;
let observer = null;

let activeTurn = null;
const completedTurns = new Set();

let widgetBtn = null;
let widgetLabel = null;
let popoverEl = null;
const popoverCountdownNodes = new Map();
let popoverUpdatedNode = null;

const isTopWindow =
  typeof window.self === 'undefined' || typeof window.top === 'undefined' || window.self === window.top;
const shouldShowWidget = isTopWindow;
const allowFloatingFallback = isTopWindow && geminiUserscript.surface !== 'minichat';

let removeStyles = () => {};
if (shouldShowWidget) {
  if (typeof CSSStyleSheet === 'function' && Array.isArray(document.adoptedStyleSheets)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    removeStyles = () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
    };
  } else {
    const style = document.createElement('style');
    style.setAttribute('data-gemini-userscript', geminiUserscript.filename);
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
    removeStyles = () => {
      style.remove();
    };
  }
}

function clearTimer(id) {
  if (id !== null) clearTimeout(id);
  return null;
}

function buildTooltipText() {
  const lines = [tr('tooltip_head')];
  if (state.data) {
    lines.push(tr('tooltip_tier', state.data.tier));
    if (state.data.fiveHour) {
      const w = state.data.fiveHour;
      const resetPart = w.resetAtMs
        ? ` (${formatCountdown(w.resetAtMs)} · ${formatLocalResetTime(w.resetAtMs)})`
        : '';
      lines.push(tr('tooltip_5h', w.usedPercent, resetPart));
    }
    if (state.data.weekly) {
      const w = state.data.weekly;
      const resetPart = w.resetAtMs
        ? ` (${formatCountdown(w.resetAtMs)} · ${formatLocalResetTime(w.resetAtMs)})`
        : '';
      lines.push(tr('tooltip_weekly', w.usedPercent, resetPart));
    }
    if (state.data.credits !== null) {
      lines.push(tr('tooltip_credits', state.data.credits));
    }
    if (state.lastSuccessAt > 0) {
      lines.push(tr('updated_prefix', formatRelativeTime(state.lastSuccessAt)));
    }
  } else if (state.loading) {
    lines.push(tr('tooltip_loading'));
  }
  if (state.lastError) {
    lines.push(tr('tooltip_error', state.lastError));
    lines.push(tr('tooltip_hint'));
  }
  return lines.join('\n');
}

function updateWidgetUI(now = Date.now()) {
  if (!widgetBtn || !widgetLabel) return;
  const compact = formatCompactSummary(state.data, now);
  let levelClass = 'gdu-quota-muted';
  let label = 'Quota --';

  if (compact) {
    const level = getQuotaLevel(highestPercent(state.data));
    levelClass = `gdu-quota-${level}`;
    label = state.lastError ? `${compact} !` : compact;
  } else if (state.loading) {
    label = 'Quota …';
  }

  widgetBtn.classList.remove('gdu-quota-ok', 'gdu-quota-warn', 'gdu-quota-danger', 'gdu-quota-muted');
  widgetBtn.classList.add(levelClass);
  widgetLabel.textContent = label;
  widgetBtn.title = buildTooltipText();
}

function updatePopoverDynamicText(now = Date.now()) {
  if (!popoverEl) return;
  for (const [kind, el] of popoverCountdownNodes.entries()) {
    if (!el || !isElementConnected(el)) continue;
    const win = kind === 1 ? state.data?.fiveHour : state.data?.weekly;
    if (win?.resetAtMs) {
      el.textContent = formatCountdown(win.resetAtMs, now);
    }
  }
  if (popoverUpdatedNode && isElementConnected(popoverUpdatedNode) && state.lastSuccessAt > 0) {
    popoverUpdatedNode.textContent = tr('updated_prefix', formatRelativeTime(state.lastSuccessAt, now));
  }
}

function closePopover() {
  if (popoverEl) {
    popoverEl.remove();
    popoverEl = null;
  }
  popoverCountdownNodes.clear();
  popoverUpdatedNode = null;
  if (widgetBtn) {
    widgetBtn.setAttribute('aria-expanded', 'false');
  }
}

function positionPopover(pop, anchor) {
  const rect =
    typeof anchor.getBoundingClientRect === 'function'
      ? anchor.getBoundingClientRect()
      : {left: 200, right: 400, top: 650, bottom: 686};
  const popRect = typeof pop.getBoundingClientRect === 'function' ? pop.getBoundingClientRect() : null;
  const popWidth = popRect && popRect.width > 0 ? popRect.width : 332;
  const popHeight = popRect && popRect.height > 0 ? popRect.height : 240;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const isFloating = Boolean(anchor.classList?.contains('gdu-quota-floating'));
  const rawLeft = isFloating ? rect.right - popWidth : rect.left;
  const left = Math.max(12, Math.min(rawLeft, vw - popWidth - 12));
  const topAbove = rect.top - popHeight - 10;
  const topBelow = rect.bottom + 10;
  const rawTop = topAbove >= 12 ? topAbove : topBelow;
  const top = Math.max(12, Math.min(rawTop, vh - popHeight - 12));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function buildWindowRow(label, win) {
  if (!win) return null;
  const level = getQuotaLevel(win.usedPercent);

  const row = document.createElement('div');
  row.className = 'gdu-quota-row';
  row.setAttribute('data-quota-window', String(win.kind));

  const head = document.createElement('div');
  head.className = 'gdu-quota-row-head';
  const lbl = document.createElement('span');
  lbl.textContent = label;
  const pct = document.createElement('span');
  pct.className = `gdu-quota-pct gdu-quota-${level}`;
  pct.textContent = `${win.usedPercent}%`;
  head.appendChild(lbl);
  head.appendChild(pct);
  row.appendChild(head);

  const track = document.createElement('div');
  track.className = 'gdu-quota-bar-track';
  const fill = document.createElement('div');
  fill.className = `gdu-quota-bar-fill gdu-quota-fill-${level}`;
  fill.style.width = `${win.usedPercent}%`;
  fill.setAttribute('data-percent', String(win.usedPercent));
  track.appendChild(fill);
  row.appendChild(track);

  if (win.resetAtMs) {
    const reset = document.createElement('div');
    reset.className = 'gdu-quota-reset';
    const cdSpan = document.createElement('span');
    cdSpan.textContent = formatCountdown(win.resetAtMs);
    popoverCountdownNodes.set(win.kind, cdSpan);
    reset.appendChild(cdSpan);
    const localAbs = formatLocalResetTime(win.resetAtMs);
    if (localAbs) {
      const absSpan = document.createElement('span');
      absSpan.textContent = ` · ${localAbs}`;
      reset.appendChild(absSpan);
    }
    row.appendChild(reset);
  }

  return row;
}

function renderPopoverContent(pop) {
  popoverCountdownNodes.clear();
  popoverUpdatedNode = null;
  pop.textContent = '';

  const usageHref = `${state.accountPrefix}/usage`;

  const head = document.createElement('div');
  head.className = 'gdu-quota-head';
  const titleWrap = document.createElement('span');
  titleWrap.className = 'gdu-quota-title-wrap';
  titleWrap.appendChild(document.createTextNode(tr('panel_title')));
  if (state.data?.tier) {
    const tierBadge = document.createElement('span');
    tierBadge.className = 'gdu-quota-tier';
    tierBadge.textContent = state.data.tier;
    titleWrap.appendChild(tierBadge);
  }
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'gdu-quota-close';
  closeBtn.title = tr('btn_close');
  closeBtn.setAttribute('aria-label', tr('btn_close'));
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    closePopover();
  });
  head.appendChild(titleWrap);
  head.appendChild(closeBtn);
  pop.appendChild(head);

  const body = document.createElement('div');
  body.className = 'gdu-quota-body';

  if (state.data) {
    const fiveRow = buildWindowRow(tr('row_5h'), state.data.fiveHour);
    const weekRow = buildWindowRow(tr('row_weekly'), state.data.weekly);
    if (fiveRow) body.appendChild(fiveRow);
    if (weekRow) body.appendChild(weekRow);
    if (state.data.credits !== null) {
      const creditsRow = document.createElement('div');
      creditsRow.className = 'gdu-quota-credits';
      const cLbl = document.createElement('span');
      cLbl.textContent = tr('row_credits');
      const cVal = document.createElement('strong');
      cVal.textContent = String(state.data.credits);
      creditsRow.appendChild(cLbl);
      creditsRow.appendChild(cVal);
      body.appendChild(creditsRow);
    }
  } else if (state.loading) {
    const meta = document.createElement('div');
    meta.className = 'gdu-quota-meta';
    meta.textContent = tr('loading_body');
    body.appendChild(meta);
  } else if (!state.lastError) {
    const meta = document.createElement('div');
    meta.className = 'gdu-quota-meta';
    meta.textContent = tr('empty_body');
    body.appendChild(meta);
  }

  if (state.lastError) {
    const errBox = document.createElement('div');
    errBox.className = 'gdu-quota-error';
    const errMsg = document.createElement('div');
    errMsg.textContent = state.lastError;
    const errHint = document.createElement('div');
    errHint.className = 'gdu-quota-hint';
    errHint.textContent = tr('error_hint', usageHref, QUOTA_RPC_ID);
    errBox.appendChild(errMsg);
    errBox.appendChild(errHint);
    body.appendChild(errBox);
  }
  pop.appendChild(body);

  const foot = document.createElement('div');
  foot.className = 'gdu-quota-foot';
  const updatedEl = document.createElement('span');
  updatedEl.className = 'gdu-quota-updated';
  updatedEl.textContent =
    state.lastSuccessAt > 0
      ? tr('updated_prefix', formatRelativeTime(state.lastSuccessAt))
      : state.loading
        ? tr('updating')
        : tr('not_updated');
  popoverUpdatedNode = updatedEl;

  const actions = document.createElement('div');
  actions.className = 'gdu-quota-foot-actions';

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'gdu-quota-btn';
  refreshBtn.disabled = state.loading;
  refreshBtn.textContent = state.loading ? tr('btn_refreshing') : tr('btn_refresh');
  refreshBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    refreshQuota({force: true, reason: 'manual'});
  });

  const usageLink = document.createElement('a');
  usageLink.className = 'gdu-quota-btn';
  usageLink.href = usageHref;
  usageLink.setAttribute('target', '_blank');
  usageLink.setAttribute('rel', 'noopener noreferrer');
  usageLink.textContent = tr('btn_open_usage');

  actions.appendChild(refreshBtn);
  actions.appendChild(usageLink);
  foot.appendChild(updatedEl);
  foot.appendChild(actions);
  pop.appendChild(foot);
}

function openPopover() {
  closePopover();
  const root = document.body || document.documentElement;
  if (!root || !widgetBtn) return;

  const pop = document.createElement('div');
  pop.id = POPOVER_ID;
  pop.className = 'gdu-quota-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', tr('panel_title'));

  renderPopoverContent(pop);
  root.appendChild(pop);
  positionPopover(pop, widgetBtn);
  popoverEl = pop;
  widgetBtn.setAttribute('aria-expanded', 'true');
}

function renderAll() {
  updateWidgetUI();
  if (popoverEl && widgetBtn) {
    renderPopoverContent(popoverEl);
    positionPopover(popoverEl, widgetBtn);
  }
}

function scheduleResetRefresh() {
  resetTimer = clearTimer(resetTimer);
  if (disposed || !state.data) return;
  const now = Date.now();
  const candidates = collectResetCandidates(state.data);
  if (candidates.length === 0) {
    state.nextResetAtMs = 0;
    return;
  }

  const expired = candidates.filter(ts => ts <= now);
  const future = candidates.filter(ts => ts > now);
  let target = 0;
  let delay = 0;

  if (expired.length > 0 && !state.clockSkewRetried) {
    state.clockSkewRetried = true;
    target = Math.min(...expired);
    state.nextResetAtMs = target;
    delay = QUOTA_RESET_RETRY_MS;
  } else if (future.length > 0) {
    if (expired.length === 0) state.clockSkewRetried = false;
    target = Math.min(...future);
    state.nextResetAtMs = target;
    delay = Math.min(target - now + QUOTA_RESET_BUFFER_MS, QUOTA_MAX_TIMEOUT_MS);
  } else {
    state.nextResetAtMs = Math.max(...expired);
    return;
  }

  const scheduledEpoch = state.epoch;
  resetTimer = setTimeout(() => {
    resetTimer = null;
    if (disposed || state.epoch !== scheduledEpoch) return;
    if (target > Date.now()) {
      scheduleResetRefresh();
      return;
    }
    if (document.hidden) {
      state.pendingResetRefresh = true;
      return;
    }
    state.pendingResetRefresh = false;
    refreshQuota({force: true, reason: 'reset'});
  }, delay);
}

async function doFetchQuota(reqEpoch) {
  const prefix = state.accountPrefix;
  const wiz = readWizData();
  if (!wiz) {
    return {ok: false, reason: 'missing_wiz_data', message: tr('err_missing_wiz')};
  }
  if (typeof window.fetch !== 'function') {
    return {ok: false, reason: 'fetch_unavailable', message: tr('err_generic')};
  }

  const params = new URLSearchParams({
    rpcids: QUOTA_RPC_ID,
    'source-path': `${prefix}/usage`,
    bl: wiz.cfb2h,
    'f.sid': wiz.FdrFJe,
    hl: wiz.TuX5cc,
    rt: 'c',
  });
  const body = new URLSearchParams({
    'f.req': JSON.stringify([[[QUOTA_RPC_ID, '[]', null, 'generic']]]),
    at: wiz.SNlM0e,
  });

  const url = `${prefix}/_/BardChatUi/data/batchexecute?${params.toString()}`;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const fetchTimeout = controller
    ? setTimeout(() => {
        try {
          controller.abort();
        } catch {}
      }, 15_000)
    : null;
  let res;
  try {
    res = await window.fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {'content-type': 'application/x-www-form-urlencoded;charset=utf-8'},
      body: body.toString(),
      ...(controller ? {signal: controller.signal} : {}),
    });
  } catch (err) {
    return {ok: false, reason: 'network_error', message: tr('err_network', err?.message ?? err)};
  } finally {
    if (fetchTimeout !== null) clearTimeout(fetchTimeout);
  }

  if (disposed || reqEpoch !== state.epoch) {
    return {ok: false, reason: 'stale_epoch', stale: true};
  }
  if (!res || !res.ok) {
    return {ok: false, reason: 'http_error', message: `HTTP ${res?.status ?? 'error'}`};
  }

  let text = '';
  try {
    text = await res.text();
  } catch (err) {
    return {ok: false, reason: 'read_error', message: tr('err_read', err?.message ?? err)};
  }
  return parseBatchExecuteResponse(text, QUOTA_RPC_ID);
}

function refreshQuota({force = false, reason = 'auto'} = {}) {
  if (disposed) return Promise.resolve({ok: false, reason: 'disposed'});

  if (inFlightPromise && inFlightEpoch === state.epoch) {
    if (reason === 'reply_complete' || reason === 'reset' || reason === 'visibility_reset') {
      pendingFollowUp = {force: Boolean(pendingFollowUp?.force || force), reason};
    }
    return inFlightPromise;
  }

  const now = Date.now();
  const elapsed = now - state.lastFetchAt;
  if (!force && state.lastFetchAt > 0 && elapsed < QUOTA_THROTTLE_MS) {
    if (throttleTimer === null) {
      const waitMs = Math.max(50, QUOTA_THROTTLE_MS - elapsed);
      const scheduledEpoch = state.epoch;
      throttleTimer = setTimeout(() => {
        throttleTimer = null;
        if (disposed || state.epoch !== scheduledEpoch) return;
        refreshQuota({force: true, reason: 'trailing_throttle'});
      }, waitMs);
    }
    return Promise.resolve({ok: false, throttled: true, reason});
  }

  throttleTimer = clearTimer(throttleTimer);
  const reqEpoch = state.epoch;
  state.loading = true;
  state.lastFetchAt = now;
  if (state.status === 'idle') state.status = 'loading';
  renderAll();

  const promise = doFetchQuota(reqEpoch)
    .then(result => {
      if (disposed || reqEpoch !== state.epoch || result?.stale) {
        return {ok: false, reason: 'stale_epoch', stale: true};
      }
      state.loading = false;
      if (result.ok) {
        state.status = 'ready';
        state.data = result.data;
        state.lastError = null;
        state.lastSuccessAt = Date.now();
        state.pendingResetRefresh = false;
        scheduleResetRefresh();
      } else {
        state.status = state.data ? 'ready' : 'error';
        state.lastError = result.message || result.reason || tr('err_generic');
      }
      renderAll();
      return result;
    })
    .catch(err => {
      if (disposed || reqEpoch !== state.epoch) {
        return {ok: false, reason: 'stale_epoch', stale: true};
      }
      state.loading = false;
      state.status = state.data ? 'ready' : 'error';
      state.lastError = tr('err_network', err?.message ?? err);
      renderAll();
      return {ok: false, reason: 'unexpected_error', message: state.lastError};
    })
    .finally(() => {
      if (inFlightPromise === promise) {
        inFlightPromise = null;
        inFlightEpoch = -1;
        if (!disposed && reqEpoch === state.epoch && pendingFollowUp) {
          const followUp = pendingFollowUp;
          pendingFollowUp = null;
          refreshQuota(followUp);
        }
      }
    });

  inFlightPromise = promise;
  inFlightEpoch = reqEpoch;
  return promise;
}

function scheduleReplyRefresh() {
  if (disposed) return;
  replyTimer = clearTimer(replyTimer);
  const scheduledEpoch = state.epoch;
  replyTimer = setTimeout(() => {
    replyTimer = null;
    if (disposed || state.epoch !== scheduledEpoch) return;
    refreshQuota({force: false, reason: 'reply_complete'});
  }, QUOTA_REPLY_DELAY_MS);
}

function startInitialFetch() {
  if (disposed) return;
  wizPollTimer = clearTimer(wizPollTimer);
  let attempts = 0;
  const scheduledEpoch = state.epoch;

  const step = () => {
    wizPollTimer = null;
    if (disposed || state.epoch !== scheduledEpoch) return;
    if (readWizData() || attempts >= QUOTA_WIZ_MAX_ATTEMPTS) {
      refreshQuota({force: true, reason: 'init'});
      return;
    }
    attempts += 1;
    wizPollTimer = setTimeout(step, QUOTA_WIZ_POLL_MS);
  };
  step();
}

function checkRouteChange() {
  const pathname = window.location?.pathname || '';
  if (pathname === state.lastPath) return;
  state.lastPath = pathname;
  const nextPrefix = extractAccountPrefix(pathname);
  if (nextPrefix !== state.accountPrefix) {
    state.accountPrefix = nextPrefix;
    state.epoch += 1;
    inFlightPromise = null;
    inFlightEpoch = -1;
    pendingFollowUp = null;
    replyTimer = clearTimer(replyTimer);
    throttleTimer = clearTimer(throttleTimer);
    resetTimer = clearTimer(resetTimer);
    wizPollTimer = clearTimer(wizPollTimer);
    state.status = 'idle';
    state.loading = false;
    state.data = null;
    state.lastError = null;
    state.lastFetchAt = 0;
    state.lastSuccessAt = 0;
    state.nextResetAtMs = 0;
    state.pendingResetRefresh = false;
    state.clockSkewRetried = false;
    renderAll();
    startInitialFetch();
  }
}

function scanReplyCompletion() {
  if (disposed || typeof document.querySelectorAll !== 'function') return;
  checkRouteChange();

  const stopBtns = [...document.querySelectorAll(STOP_SELECTOR)];
  const generating = stopBtns.some(btn => {
    if (typeof btn.getClientRects === 'function') return btn.getClientRects().length > 0;
    return isElementConnected(btn);
  });

  const responses = [...document.querySelectorAll(RESPONSE_SELECTOR)].filter(node => {
    if (typeof node.getClientRects === 'function') return node.getClientRects().length > 0;
    return isElementConnected(node);
  });
  const response = responses.length > 0 ? responses[responses.length - 1] : null;
  const body = response?.querySelector?.(BODY_SELECTOR);
  if (!body) return;

  const turnId = String(body.id || '').replace(/^model-response-message-content/, '');
  if (!turnId || completedTurns.has(turnId)) return;

  if (activeTurn && activeTurn.turnId !== turnId) {
    activeTurn = null;
  }

  const busy = body.getAttribute?.('aria-busy');
  if (busy === 'true' && generating) {
    if (!activeTurn) activeTurn = {turnId, readyAt: 0, text: ''};
  }
  if (!activeTurn) return;
  if (generating) {
    activeTurn.readyAt = 0;
    return;
  }

  const rendered = busy === 'false' && Boolean(response.querySelector?.(COPY_SELECTOR));
  const bgReady = Boolean(document.hidden) && !response.querySelector?.(RESPONSE_ERROR_SELECTOR);
  if (!rendered && !bgReady) return;

  const now = Date.now();
  const text = String(body.textContent || '');
  if (activeTurn.text !== text || !activeTurn.readyAt) {
    activeTurn.text = text;
    activeTurn.readyAt = now;
  }
  const settleMs = rendered ? REPLY_SETTLE_MS : REPLY_BG_SETTLE_MS;
  const remaining = settleMs - (now - activeTurn.readyAt);
  if (remaining > 0) {
    scheduleReplyScan(remaining);
    return;
  }

  completedTurns.add(turnId);
  activeTurn = null;
  scheduleReplyRefresh();
}

function scheduleReplyScan(delay = 120) {
  if (disposed || scanReplyTimer !== null) return;
  scanReplyTimer = setTimeout(() => {
    scanReplyTimer = null;
    scanReplyCompletion();
  }, delay);
}

function findInlineMountTarget() {
  if (typeof document.querySelector !== 'function') return null;
  const autoAllow = document.querySelector('.leading-actions-wrapper #gdu-auto-allow-widget');
  if (autoAllow && autoAllow.parentElement) {
    return {mode: 'after', anchor: autoAllow, container: autoAllow.parentElement};
  }
  const shareBtn =
    document.querySelector('.leading-actions-wrapper share-screen-button') ||
    document.querySelector('share-screen-button');
  if (shareBtn && shareBtn.parentElement) {
    return {mode: 'after', anchor: shareBtn, container: shareBtn.parentElement};
  }
  const folderBtn = document.querySelector('.leading-actions-wrapper connect-folder-button');
  if (folderBtn && folderBtn.parentElement) {
    return {mode: 'after', anchor: folderBtn, container: folderBtn.parentElement};
  }
  const leading = document.querySelector('.leading-actions-wrapper');
  if (leading) {
    return {mode: 'append', container: leading};
  }
  return null;
}

function ensureWidgetElement() {
  if (widgetBtn) return widgetBtn;
  const existing =
    typeof document.getElementById === 'function'
      ? document.getElementById(WIDGET_ID)
      : document.querySelector?.(`#${WIDGET_ID}`);
  if (existing) existing.remove();

  const btn = document.createElement('button');
  btn.id = WIDGET_ID;
  btn.type = 'button';
  btn.className = 'gdu-quota-widget gdu-quota-muted';
  btn.setAttribute('aria-expanded', 'false');

  const dot = document.createElement('span');
  dot.className = 'gdu-quota-dot';
  dot.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.className = 'gdu-quota-label';
  label.textContent = 'Quota --';

  btn.appendChild(dot);
  btn.appendChild(label);

  btn.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    if (popoverEl) closePopover();
    else openPopover();
  });

  widgetBtn = btn;
  widgetLabel = label;
  updateWidgetUI();
  return btn;
}

function ensureWidget() {
  mountTimer = clearTimer(mountTimer);
  if (!shouldShowWidget || disposed || !document.body) return;

  const target = findInlineMountTarget();
  if (target) {
    const el = ensureWidgetElement();
    el.classList.remove('gdu-quota-floating');
    if (target.mode === 'after') {
      const expectedNext = getNextSibling(target.anchor);
      if (el.parentElement !== target.container || expectedNext !== el) {
        if (expectedNext && typeof target.container.insertBefore === 'function') {
          target.container.insertBefore(el, expectedNext);
        } else {
          target.container.appendChild(el);
        }
      }
    } else if (el.parentElement !== target.container) {
      target.container.appendChild(el);
    }
    return;
  }

  if (allowFloatingFallback) {
    const el = ensureWidgetElement();
    el.classList.add('gdu-quota-floating');
    if (el.parentElement !== document.body) {
      document.body.appendChild(el);
    }
  } else if (widgetBtn && isElementConnected(widgetBtn)) {
    closePopover();
    widgetBtn.remove();
  }
}

function scheduleMount() {
  if (!shouldShowWidget || disposed || mountTimer !== null) return;
  mountTimer = setTimeout(() => {
    mountTimer = null;
    ensureWidget();
  }, 150);
}

const onDocClick = ev => {
  if (!popoverEl) return;
  const target = ev && ev.target;
  if (popoverEl.contains?.(target) || widgetBtn?.contains?.(target)) return;
  closePopover();
};

const onDocKeydown = ev => {
  if (ev && ev.key === 'Escape' && popoverEl) {
    ev.preventDefault();
    closePopover();
  }
};

const onWinResize = () => {
  if (popoverEl) closePopover();
};

const onVisibilityChange = () => {
  if (disposed || document.hidden) return;
  const now = Date.now();
  const resetCrossed =
    state.nextResetAtMs > 0 &&
    now >= state.nextResetAtMs + QUOTA_RESET_BUFFER_MS &&
    state.lastSuccessAt < state.nextResetAtMs;
  updateWidgetUI(now);
  updatePopoverDynamicText(now);
  if (state.pendingResetRefresh || resetCrossed) {
    state.pendingResetRefresh = false;
    refreshQuota({force: true, reason: 'visibility_reset'});
  }
};

const onPopState = () => {
  if (disposed) return;
  checkRouteChange();
  scheduleMount();
};

document.addEventListener?.('click', onDocClick, true);
document.addEventListener?.('keydown', onDocKeydown, true);
document.addEventListener?.('visibilitychange', onVisibilityChange);
window.addEventListener?.('resize', onWinResize);
window.addEventListener?.('popstate', onPopState);

function start() {
  if (disposed) return;
  if (!document.body) {
    mountTimer = setTimeout(start, 200);
    return;
  }

  ensureWidget();
  startInitialFetch();

  if (typeof MutationObserver === 'function') {
    observer = new MutationObserver(mutations => {
      if (disposed) return;
      let sawExternal = false;
      let sawBusyStart = false;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        const t = m.target;
        if (t && (widgetBtn?.contains?.(t) || popoverEl?.contains?.(t))) continue;
        sawExternal = true;
        if (
          m.type === 'attributes' &&
          m.attributeName === 'aria-busy' &&
          t?.matches?.(BODY_SELECTOR) &&
          t.getAttribute?.('aria-busy') === 'true'
        ) {
          sawBusyStart = true;
        }
      }
      if (!sawExternal) return;
      if (!widgetBtn || !isElementConnected(widgetBtn) || widgetBtn.classList.contains('gdu-quota-floating')) {
        scheduleMount();
      }
      if (sawBusyStart) {
        scanReplyCompletion();
      } else {
        scheduleReplyScan(150);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-busy'],
    });
  }

  tickInterval = setInterval(() => {
    if (disposed || document.hidden) return;
    const now = Date.now();
    updateWidgetUI(now);
    updatePopoverDynamicText(now);
    ensureWidget();
  }, QUOTA_TICK_MS);

  geminiUserscript.log('started on surface:', geminiUserscript.surface);
}

start();

return () => {
  disposed = true;
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (tickInterval !== null) {
    clearInterval(tickInterval);
    tickInterval = null;
  }
  replyTimer = clearTimer(replyTimer);
  throttleTimer = clearTimer(throttleTimer);
  resetTimer = clearTimer(resetTimer);
  wizPollTimer = clearTimer(wizPollTimer);
  mountTimer = clearTimer(mountTimer);
  scanReplyTimer = clearTimer(scanReplyTimer);
  pendingFollowUp = null;
  activeTurn = null;
  completedTurns.clear();
  document.removeEventListener?.('click', onDocClick, true);
  document.removeEventListener?.('keydown', onDocKeydown, true);
  document.removeEventListener?.('visibilitychange', onVisibilityChange);
  window.removeEventListener?.('resize', onWinResize);
  window.removeEventListener?.('popstate', onPopState);
  closePopover();
  if (widgetBtn) {
    widgetBtn.remove();
    widgetBtn = null;
    widgetLabel = null;
  }
  removeStyles();
};
