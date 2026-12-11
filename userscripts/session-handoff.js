// @name Session Handoff
// @name:zh-CN 会话交接
// @name:zh-TW 工作階段交接
// @description Summarize the current Gemini conversation into a compact handoff prompt, copy to clipboard, and fill it into a new chat with one click. Entry sits in the input box bottom-left toolbar.
// @description:zh-CN 一键将当前 Gemini 对话浓缩为结构化交接摘要，自动复制并支持打开新会话后一键填入输入框继续任务。入口位于输入框左下角工具栏。
// @description:zh-TW 一鍵將目前 Gemini 對話濃縮為結構化交接摘要，自動複製並支援開啟新對話後一鍵填入輸入框繼續任務。入口位於輸入框左下角工具列。
// @target main

const HANDOFF_STORAGE_KEY = 'gemini-userscript:session-handoff:pending';
const HANDOFF_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_CHARS = 8000;
const WIDGET_ID = 'gdu-handoff-widget';
const POPOVER_ID = 'gdu-handoff-popover';
const TOAST_ID = 'gdu-handoff-toast';

const APP_ROUTE_RE = /^\/(?:u\/\d+\/)?app(?:\/([\w-]+))?\/?$/;
const COMPOSER_SELECTOR = 'rich-textarea .ql-editor[role="textbox"], div.ql-editor[role="textbox"]';

const THOUGHT_SELECTOR = [
  'spark-thinking-steps',
  '.spark-thinking-container',
  'model-thoughts',
  '.thoughts-container',
  '.thoughts-wrapper',
  '.thoughts-content',
  '[data-test-id="thoughts-content"]',
].join(', ');

const NOISE_SELECTOR = [
  'script',
  'style',
  'noscript',
  'button',
  'mat-icon',
  'gem-icon',
  '.cdk-visually-hidden',
  '.sr-only',
  'tts-control',
  'message-actions',
  '.response-container-header',
  '.response-container-footer',
  '.code-block-decoration',
  '.buttons',
  'copy-button',
  THOUGHT_SELECTOR,
  'model-response-disclaimers',
].join(', ');

const I18N = {
  btn_handoff: {
    zh_CN: '交接',
    zh_TW: '交接',
    en: 'Handoff',
  },
  btn_handoff_title: {
    zh_CN: '汇总当前对话生成新会话交接摘要',
    zh_TW: '彙整目前對話產生新工作階段交接摘要',
    en: 'Summarize current chat into a handoff prompt for a new session',
  },
  btn_apply: {
    zh_CN: '填入交接',
    zh_TW: '填入交接',
    en: 'Fill handoff',
  },
  btn_apply_title: {
    zh_CN: '填入来自会话 $1 的交接摘要',
    zh_TW: '填入來自工作階段 $1 的交接摘要',
    en: 'Fill pending handoff summary from chat $1',
  },
  btn_clear_pending: {
    zh_CN: '清除待填入的交接摘要',
    zh_TW: '清除待填入的交接摘要',
    en: 'Clear pending handoff summary',
  },
  card_title: {
    zh_CN: '会话交接摘要已就绪',
    zh_TW: '工作階段交接摘要已就緒',
    en: 'Session handoff summary ready',
  },
  card_meta: {
    zh_CN: '包含 $1/$2 轮对话 · $3 字$4',
    zh_TW: '包含 $1/$2 輪對話 · $3 字$4',
    en: 'Included $1/$2 turns · $3 chars$4',
  },
  meta_copied: {
    zh_CN: '（已复制）',
    zh_TW: '（已複製）',
    en: ' (copied)',
  },
  meta_not_copied: {
    zh_CN: '（未自动复制，请点「复制摘要」）',
    zh_TW: '（未自動複製，請點「複製摘要」）',
    en: ' (not copied, click Copy)',
  },
  btn_new_chat: {
    zh_CN: '打开新会话',
    zh_TW: '開啟新對話',
    en: 'Open new chat',
  },
  btn_copy: {
    zh_CN: '复制摘要',
    zh_TW: '複製摘要',
    en: 'Copy summary',
  },
  btn_copied: {
    zh_CN: '已复制 ✓',
    zh_TW: '已複製 ✓',
    en: 'Copied ✓',
  },
  btn_fill_current: {
    zh_CN: '填入当前框',
    zh_TW: '填入目前框',
    en: 'Fill current box',
  },
  btn_preview: {
    zh_CN: '预览',
    zh_TW: '預覽',
    en: 'Preview',
  },
  btn_collapse: {
    zh_CN: '收起',
    zh_TW: '收合',
    en: 'Hide',
  },
  btn_close: {
    zh_CN: '关闭',
    zh_TW: '關閉',
    en: 'Close',
  },
  toast_empty: {
    zh_CN: '当前会话暂无可交接的对话记录',
    zh_TW: '目前對話尚無可交接的記錄',
    en: 'No conversation turns found to hand off',
  },
  toast_no_pending: {
    zh_CN: '没有待填入的交接摘要',
    zh_TW: '沒有待填入的交接摘要',
    en: 'No pending handoff summary',
  },
  toast_filled: {
    zh_CN: '已填入交接摘要，可补充说明后发送',
    zh_TW: '已填入交接摘要，可補充說明後傳送',
    en: 'Handoff summary inserted. Review and send when ready.',
  },
  toast_filled_current: {
    zh_CN: '已填入当前输入框',
    zh_TW: '已填入目前輸入框',
    en: 'Inserted into current composer',
  },
  toast_fallback_copied: {
    zh_CN: '未找到输入框，已将交接摘要复制到剪贴板',
    zh_TW: '找不到輸入框，已將交接摘要複製至剪貼簿',
    en: 'Composer not found; copied handoff summary to clipboard',
  },
  toast_fill_failed: {
    zh_CN: '填入失败：$1',
    zh_TW: '填入失敗：$1',
    en: 'Insert failed: $1',
  },
  toast_copy_failed: {
    zh_CN: '剪贴板复制失败，请展开预览手动复制',
    zh_TW: '剪貼簿複製失敗，請展開預覽手動複製',
    en: 'Clipboard copy failed. Open Preview to copy manually.',
  },
  prompt_header: {
    zh_CN: '[会话交接摘要]',
    zh_TW: '[工作階段交接摘要]',
    en: '[Session Handoff Summary]',
  },
  prompt_source_id: {
    zh_CN: '原会话 ID：$1',
    zh_TW: '原工作階段 ID：$1',
    en: 'Source Chat ID: $1',
  },
  prompt_title: {
    zh_CN: '标题：$1',
    zh_TW: '標題：$1',
    en: 'Title: $1',
  },
  prompt_url: {
    zh_CN: '原会话链接：$1',
    zh_TW: '原對話連結：$1',
    en: 'Source URL: $1',
  },
  prompt_stats: {
    zh_CN: '统计：共 $1 轮对话（附最近 $2 轮）',
    zh_TW: '統計：共 $1 輪對話（附最近 $2 輪）',
    en: 'Stats: $1 total turns (showing latest $2)',
  },
  prompt_initial_goal: {
    zh_CN: '[初始目标]',
    zh_TW: '[初始目標]',
    en: '[Initial Goal]',
  },
  prompt_recent_turns: {
    zh_CN: '[最近对话要点]',
    zh_TW: '[最近對話要點]',
    en: '[Recent Conversation]',
  },
  prompt_user_turn: {
    zh_CN: '- 用户 #$1：$2',
    zh_TW: '- 使用者 #$1：$2',
    en: '- User #$1: $2',
  },
  prompt_model_turn: {
    zh_CN: '- Gemini #$1：$2',
    zh_TW: '- Gemini #$1：$2',
    en: '- Gemini #$1: $2',
  },
  prompt_footer_head: {
    zh_CN: '[继续任务说明]',
    zh_TW: '[繼續任務說明]',
    en: '[Next Steps]',
  },
  prompt_footer_body: {
    zh_CN: '请基于以上上下文继续未完成的任务，先简述当前理解与下一步计划。',
    zh_TW: '請基於以上上下文繼續未完成的任務，先簡述目前理解與下一步計畫。',
    en: 'Please continue the unfinished work based on the context above. Start by briefly summarizing your understanding and next step.',
  },
  omitted_marker: {
    zh_CN: '...(略 $1 字符)...',
    zh_TW: '...(略 $1 字元)...',
    en: '...(omitted $1 chars)...',
  },
  truncated_suffix: {
    zh_CN: '\n...(交接摘要已按 max_chars 截断)',
    zh_TW: '\n...(交接摘要已按 max_chars 截斷)',
    en: '\n...(handoff summary truncated to max_chars)',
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
.gdu-handoff-widget {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  max-width: 100%;
  gap: 6px;
  font-family: "Google Sans Flex", "Google Sans", "Helvetica Neue", system-ui, sans-serif;
  user-select: none;
}
.gdu-handoff-widget.gdu-handoff-floating {
  position: fixed;
  right: 18px;
  bottom: 62px;
  z-index: 9998;
}
.gdu-handoff-pill {
  display: inline-flex;
  align-items: center;
  height: 36px;
  border-radius: var(--gem-sys-shape--corner-full, 9999px);
  background-color: var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--surface-container-high, rgba(0, 0, 0, 0.08)));
  color: var(--lumi-sys-color--on-surface, var(--gem-sys-color--on-surface, #1f1f1f));
  overflow: hidden;
  box-sizing: border-box;
  transition: background-color 150ms ease, color 150ms ease;
}
.gdu-handoff-pill.gdu-handoff-pill-pending {
  background-color: var(--lumi-sys-color-acc-color--accent-container, var(--gem-sys-color--primary-container, #d3e3fd));
  color: var(--gem-sys-color--on-primary-container, #0842a0);
}
body.dark-theme .gdu-handoff-pill.gdu-handoff-pill-pending {
  background-color: rgba(168, 199, 250, 0.2);
  color: #a8c7fa;
}
.gdu-handoff-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 0 12px;
  border: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
  transition: background-color 150ms ease;
}
.gdu-handoff-btn:hover:not(:disabled) {
  background-color: var(--lumi-sys-color-states--hover-on-surface, color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 8%, transparent));
}
.gdu-handoff-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.gdu-handoff-clear-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 100%;
  padding: 0 4px 0 0;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.72;
}
.gdu-handoff-clear-btn:hover {
  opacity: 1;
  background-color: var(--lumi-sys-color-states--hover-on-surface, color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 8%, transparent));
}
@keyframes gdu-handoff-pop-in {
  from {
    opacity: 0;
    transform: translateY(4px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.gdu-handoff-popover {
  position: fixed;
  z-index: 9999;
  width: 400px;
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
  gap: 10px;
  transform-origin: bottom left;
  animation: gdu-handoff-pop-in 140ms cubic-bezier(0.2, 0, 0, 1);
}
body.dark-theme .gdu-handoff-popover {
  background: var(--gem-sys-color--surface-container, #1e1f20);
  border-color: color-mix(in srgb, var(--gem-sys-color--outline-variant, #444746) 80%, transparent);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}
.gdu-handoff-popover * {
  box-sizing: border-box;
}
.gdu-handoff-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
}
.gdu-handoff-close {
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
.gdu-handoff-close:hover {
  background: color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 8%, transparent);
}
.gdu-handoff-meta {
  font-size: 12px;
  color: var(--lumi-sys-color--on-surface-variant, var(--gem-sys-color--on-surface-variant, #444746));
  word-break: break-word;
}
.gdu-handoff-pre {
  margin: 0;
  padding: 10px;
  max-height: 220px;
  overflow: auto;
  border-radius: 10px;
  background: color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 5%, transparent);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
}
body.dark-theme .gdu-handoff-pre {
  background: rgba(255, 255, 255, 0.07);
}
.gdu-handoff-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.gdu-handoff-act-btn {
  appearance: none;
  border: 1px solid var(--lumi-sys-color--on-surface-low, var(--gem-sys-color--outline-variant, #c4c7c5));
  background: transparent;
  color: var(--lumi-sys-color--on-surface, var(--gem-sys-color--on-surface, #1f1f1f));
  border-radius: 9999px;
  padding: 6px 12px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms ease, filter 150ms ease;
}
.gdu-handoff-act-btn:hover {
  background: color-mix(in srgb, var(--gem-sys-color--on-surface, #1f1f1f) 8%, transparent);
}
.gdu-handoff-act-btn.gdu-handoff-primary {
  background: var(--gem-sys-color--primary, #0b57d0);
  border-color: var(--gem-sys-color--primary, #0b57d0);
  color: var(--gem-sys-color--on-primary, #ffffff);
}
body.dark-theme .gdu-handoff-act-btn.gdu-handoff-primary {
  background: #a8c7fa;
  border-color: #a8c7fa;
  color: #062e6f;
  font-weight: 600;
}
.gdu-handoff-act-btn.gdu-handoff-primary:hover {
  filter: brightness(0.94);
}
.gdu-handoff-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 10001;
  padding: 9px 16px;
  border-radius: 9999px;
  background: var(--gem-sys-color--on-surface, #1f1f1f);
  color: var(--gem-sys-color--surface, #ffffff);
  font-family: "Google Sans Flex", "Google Sans", "Helvetica Neue", system-ui, sans-serif;
  font-size: 13px;
  font-weight: 500;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
  pointer-events: none;
  max-width: calc(100vw - 32px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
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

function isVisibleElement(el) {
  if (!el || !isElementConnected(el)) return false;
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
  if (typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  return true;
}

function getNextSibling(el) {
  if (!el) return null;
  if ('nextSibling' in el) return el.nextSibling;
  const parent = el.parentNode;
  if (!parent || !Array.isArray(parent.childNodes)) return null;
  const idx = parent.childNodes.indexOf(el);
  return idx >= 0 && idx + 1 < parent.childNodes.length ? parent.childNodes[idx + 1] : null;
}

function currentRouteInfo() {
  const pathname = window.location?.pathname || '';
  const match = APP_ROUTE_RE.exec(pathname);
  return {
    inApp: Boolean(match),
    conversationId: match?.[1] || '',
  };
}

function appRootPath() {
  const pathname = window.location?.pathname || '';
  const m = /^(\/u\/\d+)?\/app/.exec(pathname);
  return `${m?.[1] || ''}/app`;
}

function loadPendingHandoff() {
  try {
    const raw = window.localStorage?.getItem(HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (!item?.prompt || Date.now() - Number(item.createdAt || 0) > HANDOFF_TTL_MS) {
      window.localStorage?.removeItem(HANDOFF_STORAGE_KEY);
      return null;
    }
    return item;
  } catch {
    return null;
  }
}

function savePendingHandoff(item) {
  try {
    window.localStorage?.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(item));
  } catch {}
}

function clearPendingHandoff() {
  try {
    window.localStorage?.removeItem(HANDOFF_STORAGE_KEY);
  } catch {}
}

async function copyText(text) {
  const str = String(text ?? '');
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    (document.body || document.documentElement).appendChild(ta);
    ta.select?.();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function matchesSelector(el, selector) {
  return Boolean(el && el.nodeType === 1 && typeof el.matches === 'function' && el.matches(selector));
}

function closestSelector(el, selector) {
  if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return null;
  return el.closest(selector);
}

function getCleanText(node) {
  if (!node) return '';
  return String(node.textContent || '').replace(/\u00a0/g, ' ');
}

function computeFence(text, minLen = 3) {
  let maxRun = 0;
  const matches = String(text || '').match(/`+/g);
  if (matches) {
    for (const m of matches) {
      if (m.length > maxRun) maxRun = m.length;
    }
  }
  return '`'.repeat(Math.max(minLen, maxRun + 1));
}

function extractCodeBlock(el) {
  let lang = '';
  const deco = el.querySelector?.('.code-block-decoration span, .code-block-decoration');
  if (deco) {
    const rawLang = getCleanText(deco).trim().split(/\s+/)[0] || '';
    if (rawLang && !/^(copy|复制|複製)$/i.test(rawLang)) lang = rawLang.toLowerCase();
  }
  const codeEl = el.querySelector?.('pre code, code');
  if (!lang && codeEl && typeof codeEl.className === 'string') {
    const m = /language-([A-Za-z0-9_+-]+)/.exec(codeEl.className);
    if (m) lang = m[1].toLowerCase();
  }
  const sourceEl = codeEl || el.querySelector?.('pre') || el;
  let code = getCleanText(sourceEl).replace(/\r\n/g, '\n');
  if (code.endsWith('\n')) code = code.slice(0, -1);
  return {lang, code};
}

function childrenToMarkdown(el) {
  let out = '';
  for (const child of el.childNodes || []) {
    out += nodeToMarkdown(child);
  }
  return out;
}

function nodeToMarkdown(node) {
  if (!node) return '';
  if (node.nodeType === 3) {
    return String(node.nodeValue ?? node.textContent ?? '').replace(/\u00a0/g, ' ');
  }
  if (node.nodeType !== 1) return '';
  if (matchesSelector(node, NOISE_SELECTOR)) return '';

  const tag = String(node.tagName || '').toLowerCase();
  if (tag === 'code-block' || (tag === 'pre' && !closestSelector(node, 'code-block'))) {
    const {lang, code} = extractCodeBlock(node);
    const fence = computeFence(code, 3);
    return `\n\n${fence}${lang}\n${code}\n${fence}\n\n`;
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));
    const inner = childrenToMarkdown(node).trim().replace(/\n+/g, ' ');
    return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
  }
  if (tag === 'p') {
    const inner = childrenToMarkdown(node).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }
  if (tag === 'br') return '\n';
  if (tag === 'li') {
    const inner = childrenToMarkdown(node).trim();
    return inner ? `\n- ${inner}` : '';
  }
  if (tag === 'ul' || tag === 'ol') {
    const inner = childrenToMarkdown(node).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }
  if (tag === 'code') {
    const text = getCleanText(node);
    if (!text) return '';
    const fence = computeFence(text, 1);
    return `${fence}${text}${fence}`;
  }
  return childrenToMarkdown(node);
}

function normalizeMarkdown(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractUserMessage(el) {
  const lines = typeof el.querySelectorAll === 'function' ? [...el.querySelectorAll('.query-text-line')] : [];
  let text = '';
  if (lines.length > 0) {
    text = lines.map(l => getCleanText(l).trimEnd()).join('\n').trim();
  } else {
    const qt = el.querySelector?.('.query-text');
    text = normalizeMarkdown(nodeToMarkdown(qt || el));
  }
  text = text.replace(/^(You said|你说|你說)\s*[:：]?\s*\n?/i, '').trim();
  return {role: 'user', text};
}

function collectNonNested(root, selector, excludeSelector) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const all = [...root.querySelectorAll(selector)];
  return all.filter(el => {
    if (excludeSelector && closestSelector(el, excludeSelector)) return false;
    let p = el.parentElement;
    while (p && p !== root) {
      if (matchesSelector(p, selector)) return false;
      p = p.parentElement;
    }
    return true;
  });
}

function extractModelMessage(el) {
  let bodyEls = collectNonNested(el, 'message-content .markdown', THOUGHT_SELECTOR);
  if (bodyEls.length === 0) bodyEls = collectNonNested(el, 'message-content', THOUGHT_SELECTOR);
  if (bodyEls.length === 0) bodyEls = collectNonNested(el, '.response-container-content .markdown', THOUGHT_SELECTOR);

  const parts = [];
  for (const b of bodyEls) {
    const md = normalizeMarkdown(nodeToMarkdown(b));
    if (md) parts.push(md);
  }
  return {role: 'model', text: parts.join('\n\n').trim()};
}

function extractTurnsFromDom(doc = document) {
  const messages = [];
  const containers =
    typeof doc.querySelectorAll === 'function' ? [...doc.querySelectorAll('.conversation-container')] : [];

  const pushNode = node => {
    const tag = String(node.tagName || '').toLowerCase();
    const msg = tag === 'user-query' ? extractUserMessage(node) : extractModelMessage(node);
    if (msg.text) messages.push(msg);
  };

  if (containers.length > 0) {
    for (const c of containers) {
      if (matchesSelector(c, 'pending-request') || closestSelector(c, 'pending-request')) continue;
      const nodes = [...(c.querySelectorAll?.('user-query, model-response') || [])];
      for (const n of nodes) pushNode(n);
    }
  }
  if (messages.length === 0 && typeof doc.querySelectorAll === 'function') {
    for (const n of [...doc.querySelectorAll('user-query, model-response')]) pushNode(n);
  }

  const turns = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      turns.push({user: msg.text, model: ''});
    } else if (turns.length > 0 && !turns[turns.length - 1].model) {
      turns[turns.length - 1].model = msg.text;
    } else {
      turns.push({user: '', model: msg.text});
    }
  }
  return turns;
}

function extractTitle(doc = document) {
  const selectors = [
    '.conversation-title-container .conversation-title',
    '[data-test-id="conversation-title"]',
    'conversations-list .selected .conversation-title',
    '.conversation.selected .conversation-title',
  ];
  for (const sel of selectors) {
    const el = doc.querySelector?.(sel);
    if (el) {
      const t = getCleanText(el).trim();
      if (t) return t;
    }
  }
  const rawTitle = String(doc.title || '').trim();
  if (rawTitle && !/^(Google\s+)?Gemini$/i.test(rawTitle)) {
    return rawTitle.replace(/\s*[-–|]\s*(Google\s+)?Gemini$/i, '').trim() || rawTitle;
  }
  return '';
}

function compactText(text, maxLen) {
  const str = String(text ?? '').replace(/\n+$/, '').trim();
  if (!str) return '';
  if (str.length <= maxLen) return str;
  if (maxLen < 60) return `${str.slice(0, Math.max(1, maxLen - 1))}…`;
  const markerReserve = 28;
  const keep = maxLen - markerReserve;
  const headLen = Math.floor(keep * 0.45);
  const tailLen = keep - headLen;
  const omitted = str.length - headLen - tailLen;
  return `${str.slice(0, headLen)}\n${tr('omitted_marker', omitted)}\n${str.slice(-tailLen)}`;
}

function buildHandoffSummary({
  conversationId,
  title = '',
  url = '',
  turns = [],
  turnLimit = 5,
  maxChars = DEFAULT_MAX_CHARS,
}) {
  const totalTurns = turns.length;
  const selected = turns.slice(-turnLimit);
  const firstUserGoal = totalTurns > selected.length ? turns.find(t => t.user)?.user || '' : '';

  const renderPrompt = (userMax, modelMax, slice, goalMax) => {
    const lines = [tr('prompt_header')];
    const idPart = conversationId ? tr('prompt_source_id', conversationId) : '';
    const titlePart = title ? tr('prompt_title', title) : '';
    if (idPart || titlePart) {
      lines.push([idPart, titlePart].filter(Boolean).join(' | '));
    }
    if (url) lines.push(tr('prompt_url', url));
    lines.push(tr('prompt_stats', totalTurns, slice.length));

    if (firstUserGoal && goalMax > 0) {
      lines.push('', tr('prompt_initial_goal'), compactText(firstUserGoal, goalMax));
    }

    if (slice.length > 0) {
      lines.push('', tr('prompt_recent_turns'));
      slice.forEach((turn, idx) => {
        const turnNo = totalTurns - slice.length + idx + 1;
        if (turn.user) {
          lines.push(tr('prompt_user_turn', turnNo, compactText(turn.user, userMax)));
        }
        if (turn.model) {
          lines.push(tr('prompt_model_turn', turnNo, compactText(turn.model, modelMax)));
        }
      });
    }

    lines.push('', tr('prompt_footer_head'), tr('prompt_footer_body'));
    return lines.join('\n');
  };

  let usedTurns = selected;
  let prompt = renderPrompt(420, 700, usedTurns, 320);

  if (prompt.length > maxChars) {
    prompt = renderPrompt(240, 360, usedTurns, 200);
  }
  if (prompt.length > maxChars && usedTurns.length > 2) {
    usedTurns = usedTurns.slice(-Math.max(2, Math.ceil(usedTurns.length / 2)));
    prompt = renderPrompt(180, 260, usedTurns, 160);
  }
  if (prompt.length > maxChars && usedTurns.length > 1) {
    usedTurns = usedTurns.slice(-1);
    prompt = renderPrompt(180, 240, usedTurns, 0);
  }
  if (prompt.length > maxChars) {
    const suffix = tr('truncated_suffix');
    prompt =
      maxChars <= suffix.length
        ? suffix.slice(0, maxChars)
        : `${prompt.slice(0, maxChars - suffix.length)}${suffix}`;
  }

  return {
    conversationId,
    title,
    url,
    turnTotal: totalTurns,
    turnIncluded: usedTurns.length,
    prompt,
  };
}

function visibleComposer() {
  if (typeof document.querySelectorAll !== 'function') return null;
  const editors = [...document.querySelectorAll(COMPOSER_SELECTOR)].filter(isVisibleElement);
  return editors.length > 0 ? editors[editors.length - 1] : null;
}

function placeCaretAtEnd(editor) {
  try {
    const sel = window.getSelection?.();
    if (!sel || typeof document.createRange !== 'function') return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {}
}

function pasteIntoComposer(editor, text) {
  editor.focus?.();
  if (typeof DataTransfer === 'function' && typeof ClipboardEvent === 'function') {
    try {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      const ev = new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      });
      try {
        const carried = ev.clipboardData && ev.clipboardData.getData('text/plain');
        if (carried !== text) {
          Object.defineProperty(ev, 'clipboardData', {value: data, configurable: true});
        }
      } catch {}
      editor.dispatchEvent(ev);
      return;
    } catch {}
  }
  try {
    if (typeof document.execCommand === 'function') {
      document.execCommand('insertText', false, text);
      return;
    }
  } catch {}
  editor.textContent = `${editor.textContent || ''}${text}`;
  editor.dispatchEvent?.(new Event('input', {bubbles: true}));
}

async function insertIntoComposer(text, {append = true} = {}) {
  const editor = visibleComposer();
  if (!editor) return {ok: false, error: 'no_composer'};

  const existing = String(editor.innerText ?? editor.textContent ?? '').trim();
  const appending = append && Boolean(existing);
  if (appending) {
    placeCaretAtEnd(editor);
    pasteIntoComposer(editor, `\n${text}`);
  } else {
    pasteIntoComposer(editor, text);
  }

  const accepted = () => {
    const cur = String(editor.innerText ?? editor.textContent ?? '').trim();
    return appending ? cur.length > existing.length : Boolean(cur);
  };

  for (let i = 0; i < 10; i++) {
    if (accepted()) return {ok: true};
    await sleep(30);
  }
  return accepted() ? {ok: true} : {ok: false, error: 'paste_failed'};
}

function openNewGeminiChat() {
  const appPath = appRootPath();
  const candidates =
    typeof document.querySelectorAll === 'function'
      ? [...document.querySelectorAll(`a[href="${appPath}"], a[href$="/app"], button`)]
      : [];
  const newChatEl = candidates.find(el => {
    if (!isVisibleElement(el)) return false;
    if (String(el.tagName || '').toLowerCase() === 'a') {
      const href = el.getAttribute?.('href') || el.href || '';
      if (!href) return false;
      try {
        return new URL(href, window.location.origin).pathname === appPath;
      } catch {
        return false;
      }
    }
    const aria = (el.getAttribute?.('aria-label') || '').trim();
    const txt = (el.textContent || '').trim();
    const re = /^(?:New chat|新对话|新對話|发起新对话|發起新對話)$/i;
    return re.test(aria) || re.test(txt);
  });
  if (newChatEl) {
    newChatEl.click();
    return;
  }
  try {
    window.location.assign(new URL(appPath, window.location.origin).href);
  } catch {}
}

let disposed = false;
let handoffCard = null;
let mountTimer = null;
let toastTimer = null;
let observer = null;

let widgetRoot = null;
let popoverEl = null;
let toastEl = null;

const isTopWindow =
  typeof window.self === 'undefined' || typeof window.top === 'undefined' || window.self === window.top;

let removeStyles = () => {};
if (isTopWindow) {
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

function showToast(text, durationMs = 2600) {
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (toastEl) {
    toastEl.remove();
    toastEl = null;
  }
  const root = document.body || document.documentElement;
  if (!root || disposed) return;
  const el = document.createElement('div');
  el.id = TOAST_ID;
  el.className = 'gdu-handoff-toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.textContent = text;
  root.appendChild(el);
  toastEl = el;
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
  }, durationMs);
}

function closePopover() {
  if (popoverEl) {
    popoverEl.remove();
    popoverEl = null;
  }
  handoffCard = null;
}

function positionPopover(pop, anchor) {
  const rect =
    typeof anchor.getBoundingClientRect === 'function'
      ? anchor.getBoundingClientRect()
      : {left: 200, right: 400, top: 650, bottom: 686};
  const popRect = typeof pop.getBoundingClientRect === 'function' ? pop.getBoundingClientRect() : null;
  const popWidth = popRect && popRect.width > 0 ? popRect.width : 400;
  const popHeight = popRect && popRect.height > 0 ? popRect.height : 180;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const isFloating = Boolean(anchor.classList?.contains('gdu-handoff-floating'));
  const rawLeft = isFloating ? rect.right - popWidth : rect.left;
  const left = Math.max(12, Math.min(rawLeft, vw - popWidth - 12));
  const topAbove = rect.top - popHeight - 10;
  const topBelow = rect.bottom + 10;
  const rawTop = topAbove >= 12 ? topAbove : topBelow;
  const top = Math.max(12, Math.min(rawTop, vh - popHeight - 12));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function renderHandoffPopover() {
  if (!handoffCard || !widgetRoot) {
    closePopover();
    return;
  }
  const root = document.body || document.documentElement;
  if (!root) return;

  if (!popoverEl) {
    popoverEl = document.createElement('div');
    popoverEl.id = POPOVER_ID;
    popoverEl.className = 'gdu-handoff-popover';
    popoverEl.setAttribute('role', 'dialog');
    popoverEl.setAttribute('aria-label', tr('card_title'));
    root.appendChild(popoverEl);
  }

  popoverEl.textContent = '';

  const head = document.createElement('div');
  head.className = 'gdu-handoff-head';
  const titleSpan = document.createElement('span');
  titleSpan.textContent = tr('card_title');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'gdu-handoff-close';
  closeBtn.title = tr('btn_close');
  closeBtn.setAttribute('aria-label', tr('btn_close'));
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    closePopover();
  });
  head.appendChild(titleSpan);
  head.appendChild(closeBtn);
  popoverEl.appendChild(head);

  const meta = document.createElement('div');
  meta.className = 'gdu-handoff-meta';
  meta.textContent = tr(
    'card_meta',
    handoffCard.turnIncluded,
    handoffCard.turnTotal,
    handoffCard.prompt.length,
    handoffCard.copied ? tr('meta_copied') : tr('meta_not_copied')
  );
  popoverEl.appendChild(meta);

  if (handoffCard.expanded) {
    const pre = document.createElement('pre');
    pre.className = 'gdu-handoff-pre';
    pre.textContent = handoffCard.prompt;
    popoverEl.appendChild(pre);
  }

  const actions = document.createElement('div');
  actions.className = 'gdu-handoff-actions';

  const newChatBtn = document.createElement('button');
  newChatBtn.type = 'button';
  newChatBtn.className = 'gdu-handoff-act-btn gdu-handoff-primary';
  newChatBtn.textContent = tr('btn_new_chat');
  newChatBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    closePopover();
    openNewGeminiChat();
  });

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'gdu-handoff-act-btn';
  copyBtn.textContent = handoffCard.copied ? tr('btn_copied') : tr('btn_copy');
  copyBtn.addEventListener('click', async ev => {
    ev.stopPropagation();
    const ok = await copyText(handoffCard.prompt);
    if (ok) {
      handoffCard.copied = true;
      renderHandoffPopover();
    } else {
      showToast(tr('toast_copy_failed'));
    }
  });

  const fillBtn = document.createElement('button');
  fillBtn.type = 'button';
  fillBtn.className = 'gdu-handoff-act-btn';
  fillBtn.textContent = tr('btn_fill_current');
  fillBtn.addEventListener('click', async ev => {
    ev.stopPropagation();
    const prompt = handoffCard.prompt;
    const res = await insertIntoComposer(prompt, {append: true});
    if (res.ok) {
      closePopover();
      showToast(tr('toast_filled_current'));
    } else {
      showToast(tr('toast_fill_failed', res.error));
    }
  });

  const previewBtn = document.createElement('button');
  previewBtn.type = 'button';
  previewBtn.className = 'gdu-handoff-act-btn';
  previewBtn.textContent = handoffCard.expanded ? tr('btn_collapse') : tr('btn_preview');
  previewBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    handoffCard.expanded = !handoffCard.expanded;
    renderHandoffPopover();
  });

  actions.appendChild(newChatBtn);
  actions.appendChild(copyBtn);
  actions.appendChild(fillBtn);
  actions.appendChild(previewBtn);
  popoverEl.appendChild(actions);

  positionPopover(popoverEl, widgetRoot);
}

async function generateHandoff() {
  const {conversationId} = currentRouteInfo();
  const turns = extractTurnsFromDom(document);
  if (turns.length === 0) {
    showToast(tr('toast_empty'));
    return;
  }

  const title = extractTitle(document);
  const url = String(window.location?.href || '');
  const summary = buildHandoffSummary({
    conversationId: conversationId || `local-${Date.now()}`,
    title,
    url,
    turns,
  });

  const copied = await copyText(summary.prompt);
  savePendingHandoff({
    prompt: summary.prompt,
    sourceConversationId: summary.conversationId,
    title: summary.title,
    turnTotal: summary.turnTotal,
    createdAt: Date.now(),
  });

  handoffCard = {
    ...summary,
    copied,
    expanded: false,
  };
  renderWidgetButtons();
  renderHandoffPopover();
}

async function applyPendingHandoff() {
  const pending = loadPendingHandoff();
  if (!pending) {
    showToast(tr('toast_no_pending'));
    renderWidgetButtons();
    return;
  }
  const res = await insertIntoComposer(pending.prompt, {append: true});
  if (res.ok) {
    clearPendingHandoff();
    closePopover();
    showToast(tr('toast_filled'));
    renderWidgetButtons();
  } else {
    const copied = await copyText(pending.prompt);
    showToast(copied ? tr('toast_fallback_copied') : tr('toast_fill_failed', res.error));
  }
}

function renderWidgetButtons() {
  if (!widgetRoot) return;
  const route = currentRouteInfo();
  const pending = loadPendingHandoff();
  const showHandoff = Boolean(route.conversationId || extractTurnsFromDom(document).length > 0);
  const showApply = Boolean(pending && pending.sourceConversationId !== route.conversationId);

  const key = `${showHandoff ? '1' : '0'}:${showApply ? pending.sourceConversationId : ''}`;
  if (widgetRoot.getAttribute('data-render-key') === key) return;
  widgetRoot.setAttribute('data-render-key', key);
  widgetRoot.textContent = '';

  if (showHandoff) {
    const pill = document.createElement('div');
    pill.className = 'gdu-handoff-pill';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gdu-handoff-btn';
    btn.title = tr('btn_handoff_title');
    btn.textContent = tr('btn_handoff');
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      generateHandoff();
    });
    pill.appendChild(btn);
    widgetRoot.appendChild(pill);
  }

  if (showApply) {
    const pill = document.createElement('div');
    pill.className = 'gdu-handoff-pill gdu-handoff-pill-pending';

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'gdu-handoff-btn';
    applyBtn.title = tr('btn_apply_title', String(pending.sourceConversationId || '').slice(0, 10));
    applyBtn.textContent = tr('btn_apply');
    applyBtn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      applyPendingHandoff();
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'gdu-handoff-clear-btn';
    clearBtn.title = tr('btn_clear_pending');
    clearBtn.setAttribute('aria-label', tr('btn_clear_pending'));
    clearBtn.textContent = '×';
    clearBtn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      clearPendingHandoff();
      renderWidgetButtons();
    });

    pill.appendChild(applyBtn);
    pill.appendChild(clearBtn);
    widgetRoot.appendChild(pill);
  }
}

function findInlineMountTarget() {
  if (typeof document.querySelector !== 'function') return null;
  const quotaWidget = document.querySelector('.leading-actions-wrapper #gdu-quota-widget');
  if (quotaWidget && quotaWidget.parentElement) {
    return {mode: 'after', anchor: quotaWidget, container: quotaWidget.parentElement};
  }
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
  if (widgetRoot) return widgetRoot;
  const existing =
    typeof document.getElementById === 'function'
      ? document.getElementById(WIDGET_ID)
      : document.querySelector?.(`#${WIDGET_ID}`);
  if (existing) existing.remove();

  const root = document.createElement('div');
  root.id = WIDGET_ID;
  root.className = 'gdu-handoff-widget';
  widgetRoot = root;
  renderWidgetButtons();
  return root;
}

function ensureWidget() {
  if (mountTimer !== null) {
    clearTimeout(mountTimer);
    mountTimer = null;
  }
  if (!isTopWindow || disposed || !document.body) return;

  const target = findInlineMountTarget();
  const root = ensureWidgetElement();
  if (target) {
    root.classList.remove('gdu-handoff-floating');
    if (target.mode === 'after') {
      const expectedNext = getNextSibling(target.anchor);
      if (root.parentElement !== target.container || expectedNext !== root) {
        if (expectedNext && typeof target.container.insertBefore === 'function') {
          target.container.insertBefore(root, expectedNext);
        } else {
          target.container.appendChild(root);
        }
      }
    } else if (root.parentElement !== target.container) {
      target.container.appendChild(root);
    }
  } else {
    root.classList.add('gdu-handoff-floating');
    if (root.parentElement !== document.body) {
      document.body.appendChild(root);
    }
  }
  renderWidgetButtons();
}

function scheduleMount() {
  if (!isTopWindow || disposed || mountTimer !== null) return;
  mountTimer = setTimeout(() => {
    mountTimer = null;
    ensureWidget();
  }, 150);
}

const onDocClick = ev => {
  if (!popoverEl) return;
  const target = ev && ev.target;
  if (popoverEl.contains?.(target) || widgetRoot?.contains?.(target)) return;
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

const onStorage = ev => {
  if (ev && ev.key === HANDOFF_STORAGE_KEY) {
    renderWidgetButtons();
  }
};

const onPopState = () => {
  if (disposed) return;
  closePopover();
  scheduleMount();
};

document.addEventListener?.('click', onDocClick, true);
document.addEventListener?.('keydown', onDocKeydown, true);
window.addEventListener?.('resize', onWinResize);
window.addEventListener?.('storage', onStorage);
window.addEventListener?.('popstate', onPopState);

function start() {
  if (disposed) return;
  if (!document.body) {
    mountTimer = setTimeout(start, 200);
    return;
  }

  ensureWidget();

  if (typeof MutationObserver === 'function') {
    observer = new MutationObserver(mutations => {
      if (disposed) return;
      if (widgetRoot && isElementConnected(widgetRoot)) return;
      for (let i = 0; i < mutations.length; i++) {
        const t = mutations[i].target;
        if (t && (widgetRoot?.contains?.(t) || popoverEl?.contains?.(t) || toastEl?.contains?.(t))) {
          continue;
        }
        scheduleMount();
        break;
      }
    });
    observer.observe(document.body, {childList: true, subtree: true});
  }

  geminiUserscript.log('started on surface:', geminiUserscript.surface);
}

start();

return () => {
  disposed = true;
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (mountTimer !== null) {
    clearTimeout(mountTimer);
    mountTimer = null;
  }
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  document.removeEventListener?.('click', onDocClick, true);
  document.removeEventListener?.('keydown', onDocKeydown, true);
  window.removeEventListener?.('resize', onWinResize);
  window.removeEventListener?.('storage', onStorage);
  window.removeEventListener?.('popstate', onPopState);
  closePopover();
  if (toastEl) {
    toastEl.remove();
    toastEl = null;
  }
  if (widgetRoot) {
    widgetRoot.remove();
    widgetRoot = null;
  }
  removeStyles();
};
