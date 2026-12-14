// @name KoeBridge TTS
// @name:zh-CN KoeBridge 朗读
// @name:zh-TW KoeBridge 朗讀
// @description Send completed Gemini replies directly to local KoeBridge (events.sock) for background TTS playback without relay. Toggle sits in the input box bottom-left toolbar.
// @description:zh-CN 将已完成的 Gemini 回复直接投递到本机 KoeBridge（events.sock）进行后台朗读，无需 relay 服务。开关位于输入框左下角工具栏。
// @description:zh-TW 將已完成的 Gemini 回覆直接投遞至本機 KoeBridge（events.sock）進行背景朗讀，無需 relay 服務。開關位於輸入框左下角工具列。
// @target all

const KOEBRIDGE_ENABLED_KEY = 'gemini-userscript:koebridge:enabled';
const WIDGET_ID = 'gdu-koebridge-widget';
const TOAST_ID = 'gdu-koebridge-toast';
const STYLE_ID = 'gdu-koebridge-style';

const SETTLE_MS = 800;
const BACKGROUND_SETTLE_MS = 2_000;

const APP_ROUTE_RE = /^\/(?:u\/\d+\/)?(?:app|mini)(?:\/([\w-]+))?\/?$/;
const RESPONSE_SELECTOR = 'chat-window model-response';
const BODY_SELECTOR = 'model-response-content message-content .markdown-main-panel[id][aria-busy]';
const COPY_SELECTOR = 'message-actions copy-button button:not([disabled]):not([aria-disabled="true"])';
const STOP_SELECTOR = 'button[aria-label="Stop response"], button[aria-label^="停止"]';
const RESPONSE_ERROR_SELECTOR = '[role="alert"], response-error, message-error';
const SKIP_SELECTOR =
  'button, [role="button"], [hidden], [aria-hidden="true"], source-inline-chip, source-footnote, .code-block-decoration';

const I18N = {
  label_on: {
    zh_CN: 'KoeBridge 开',
    zh_TW: 'KoeBridge 開',
    en: 'KoeBridge On',
  },
  label_always: {
    zh_CN: 'KoeBridge 始终',
    zh_TW: 'KoeBridge 始終',
    en: 'KoeBridge Always',
  },
  label_off: {
    zh_CN: 'KoeBridge 关',
    zh_TW: 'KoeBridge 關',
    en: 'KoeBridge Off',
  },
  toast_on: {
    zh_CN: '已开启 KoeBridge 朗读（仅非聚焦）',
    zh_TW: '已開啟 KoeBridge 朗讀（僅未聚焦）',
    en: 'KoeBridge TTS enabled (unfocused only)',
  },
  toast_always: {
    zh_CN: '已切换 KoeBridge 为始终朗读',
    zh_TW: '已切換 KoeBridge 為始終朗讀',
    en: 'KoeBridge TTS set to Always',
  },
  toast_off: {
    zh_CN: '已关闭 KoeBridge 朗读',
    zh_TW: '已關閉 KoeBridge 朗讀',
    en: 'KoeBridge TTS disabled',
  },
  tooltip_on: {
    zh_CN: 'KoeBridge 后台朗读已开启（窗口非聚焦时自动发送回复，点击切换为始终发送）',
    zh_TW: 'KoeBridge 背景朗讀已開啟（視窗未聚焦時自動傳送回覆，點擊切換為始終傳送）',
    en: 'KoeBridge background TTS enabled (sends when unfocused; click to switch to Always)',
  },
  tooltip_always: {
    zh_CN: 'KoeBridge 始终朗读已开启（无论窗口是否聚焦，回复完成即发送，点击关闭）',
    zh_TW: 'KoeBridge 始終朗讀已開啟（無論視窗是否聚焦，回覆完成即傳送，點擊關閉）',
    en: 'KoeBridge TTS Always enabled (sends every completed reply; click to disable)',
  },
  tooltip_off: {
    zh_CN: 'KoeBridge 后台朗读已关闭（点击开启）',
    zh_TW: 'KoeBridge 背景朗讀已關閉（點擊開啟）',
    en: 'KoeBridge background TTS disabled (click to enable)',
  },
  tooltip_no_bridge: {
    zh_CN: '未检测到本机 KoeBridge IPC 桥接（请重启更新后的 Gemini Desktop）',
    zh_TW: '未偵測到本機 KoeBridge IPC 橋接（請重新啟動更新後的 Gemini Desktop）',
    en: 'Local KoeBridge IPC bridge unavailable (restart updated Gemini Desktop)',
  },
  status_delivered: {
    zh_CN: '上次投递：已送达（$1）',
    zh_TW: '上次投遞：已送達（$1）',
    en: 'Last delivery: delivered ($1)',
  },
  status_silent: {
    zh_CN: '上次投递：当前窗口聚焦，已静默跳过',
    zh_TW: '上次投遞：目前視窗聚焦，已靜默略過',
    en: 'Last delivery: skipped (window focused)',
  },
  status_failed: {
    zh_CN: '上次投递失败：$1',
    zh_TW: '上次投遞失敗：$1',
    en: 'Last delivery failed: $1',
  },
};

function tr(key, ...args) {
  const dict = I18N[key];
  let text = geminiUserscript.t(dict, dict ? dict.en : key);
  for (let i = 0; i < args.length; i += 1) {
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
.gdu-koebridge-widget {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  max-width: 100%;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border-radius: 9999px;
  border: 1px solid rgba(128, 134, 139, 0.28);
  background: transparent;
  color: inherit;
  font-family: "Google Sans Flex", "Google Sans", "Helvetica Neue", system-ui, sans-serif;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
}
.gdu-koebridge-widget:hover {
  background: rgba(128, 134, 139, 0.12);
}
.gdu-koebridge-widget.is-on {
  border-color: rgba(30, 164, 70, 0.42);
}
.gdu-koebridge-widget.is-always {
  border-color: rgba(26, 115, 232, 0.48);
}
.gdu-koebridge-widget.is-off {
  opacity: 0.72;
}
.gdu-koebridge-widget.is-error {
  border-color: rgba(217, 48, 37, 0.55);
}
.gdu-koebridge-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #80868b;
  transition: background-color 0.15s ease, box-shadow 0.15s ease;
}
.gdu-koebridge-widget.is-on .gdu-koebridge-dot {
  background: #1ea446;
  box-shadow: 0 0 0 2px rgba(30, 164, 70, 0.22);
}
.gdu-koebridge-widget.is-always .gdu-koebridge-dot {
  background: #1a73e8;
  box-shadow: 0 0 0 2px rgba(26, 115, 232, 0.22);
}
.gdu-koebridge-widget.is-error .gdu-koebridge-dot {
  background: #d93025;
  box-shadow: 0 0 0 2px rgba(217, 48, 37, 0.22);
}
.gdu-koebridge-toast {
  position: fixed;
  right: 20px;
  bottom: 24px;
  z-index: 2147483000;
  padding: 8px 14px;
  border-radius: 10px;
  background: rgba(32, 33, 36, 0.92);
  color: #f1f3f4;
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
  pointer-events: none;
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.gdu-koebridge-toast.is-visible {
  opacity: 1;
  transform: translateY(0);
}
@media (prefers-color-scheme: dark) {
  .gdu-koebridge-widget.is-on .gdu-koebridge-dot {
    background: #81c995;
    box-shadow: 0 0 0 2px rgba(129, 201, 149, 0.22);
  }
  .gdu-koebridge-widget.is-always {
    border-color: rgba(138, 180, 248, 0.48);
  }
  .gdu-koebridge-widget.is-always .gdu-koebridge-dot {
    background: #8ab4f8;
    box-shadow: 0 0 0 2px rgba(138, 180, 248, 0.22);
  }
  .gdu-koebridge-widget.is-error .gdu-koebridge-dot {
    background: #f28b82;
    box-shadow: 0 0 0 2px rgba(242, 139, 130, 0.22);
  }
}
`;

const MODE_ORDER = ['on', 'always', 'off'];

let disposed = false;
let mode = 'on';
let lastStatusText = '';
let lastDeliveryError = false;
let widgetBtn = null;
let widgetLabel = null;
let toastEl = null;
let styleEl = null;
let toastTimer = null;
let scanTimer = null;
let mountTimer = null;
let observer = null;

let activeTurn = null;
let lastRoutePath = '';
const sentTurns = new Set();
const cancelledTurns = new Set();

function isEnabled() {
  return mode !== 'off';
}

function normalizeMode(raw) {
  if (raw === '0' || raw === 'off') return 'off';
  if (raw === 'always' || raw === '2') return 'always';
  return 'on';
}

function serializeMode(next) {
  if (next === 'off') return '0';
  if (next === 'always') return 'always';
  return '1';
}

function loadMode() {
  try {
    return normalizeMode(window.localStorage?.getItem(KOEBRIDGE_ENABLED_KEY));
  } catch {
    return 'on';
  }
}

function saveMode(next) {
  mode = normalizeMode(next);
  try {
    window.localStorage?.setItem(KOEBRIDGE_ENABLED_KEY, serializeMode(mode));
  } catch {}
}

function clearTimer(id) {
  if (id !== null) clearTimeout(id);
  return null;
}

function isElementConnected(el) {
  return Boolean(el && (el.isConnected === true || el.parentElement));
}

function getNextSibling(el) {
  if (!el) return null;
  if ('nextSibling' in el) return el.nextSibling;
  const parent = el.parentElement;
  if (!parent || !Array.isArray(parent.children)) return null;
  const idx = parent.children.indexOf(el);
  return idx >= 0 && idx + 1 < parent.children.length ? parent.children[idx + 1] : null;
}

function ensureStyle() {
  if (styleEl && isElementConnected(styleEl)) return;
  const existing = document.getElementById?.(STYLE_ID);
  if (existing) existing.remove();
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CSS;
  (document.head || document.documentElement)?.appendChild(el);
  styleEl = el;
}

function showToast(text, durationMs = 2000) {
  if (disposed || !document.body) return;
  if (!toastEl || !isElementConnected(toastEl)) {
    const existing = document.getElementById?.(TOAST_ID);
    if (existing) existing.remove();
    toastEl = document.createElement('div');
    toastEl.id = TOAST_ID;
    toastEl.className = 'gdu-koebridge-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = String(text || '');
  toastEl.classList.add('is-visible');
  toastTimer = clearTimer(toastTimer);
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (toastEl) toastEl.classList.remove('is-visible');
  }, durationMs);
}

function hasNativeBridge() {
  return Boolean(window.geminiLinuxBridge && typeof window.geminiLinuxBridge.sendKoeBridge === 'function');
}

function updateWidgetUI() {
  if (!widgetBtn || !widgetLabel) return;
  const bridgeReady = hasNativeBridge();
  const active = isEnabled();
  widgetBtn.setAttribute('data-mode', mode);
  widgetBtn.classList.toggle('is-on', mode === 'on');
  widgetBtn.classList.toggle('is-always', mode === 'always');
  widgetBtn.classList.toggle('is-off', mode === 'off');
  widgetBtn.classList.toggle('is-error', active && (lastDeliveryError || !bridgeReady));
  const labelKey = mode === 'always' ? 'label_always' : mode === 'on' ? 'label_on' : 'label_off';
  const tooltipKey = mode === 'always' ? 'tooltip_always' : mode === 'on' ? 'tooltip_on' : 'tooltip_off';
  widgetLabel.textContent = tr(labelKey);

  const lines = [tr(tooltipKey)];
  if (!bridgeReady) {
    lines.push(tr('tooltip_no_bridge'));
  } else if (lastStatusText) {
    lines.push(lastStatusText);
  }
  widgetBtn.title = lines.join('\n');
}

function markExistingTurnsSent() {
  const nodes = document.querySelectorAll?.(BODY_SELECTOR) || [];
  for (let i = 0; i < nodes.length; i += 1) {
    const id = String(nodes[i]?.id || '').replace(/^model-response-message-content/, '');
    if (id && nodes[i]?.getAttribute?.('aria-busy') === 'false') {
      sentTurns.add(id);
    }
  }
}

function cycleMode() {
  const wasOff = !isEnabled();
  const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
  saveMode(next);
  if (!isEnabled()) {
    lastDeliveryError = false;
    scanTimer = clearTimer(scanTimer);
    activeTurn = null;
  } else if (wasOff) {
    markExistingTurnsSent();
  }
  updateWidgetUI();
  const toastKey = mode === 'always' ? 'toast_always' : mode === 'on' ? 'toast_on' : 'toast_off';
  showToast(tr(toastKey));
}

function findInlineMountTarget() {
  if (typeof document.querySelector !== 'function') return null;
  const selectors = [
    '.leading-actions-wrapper #gdu-handoff-widget',
    '.leading-actions-wrapper #gdu-quota-widget',
    '.leading-actions-wrapper #gdu-auto-allow-widget',
    '.leading-actions-wrapper share-screen-button',
    'share-screen-button',
    '.leading-actions-wrapper connect-folder-button',
  ];
  for (const sel of selectors) {
    const anchor = document.querySelector(sel);
    if (anchor && anchor.parentElement) {
      return {mode: 'after', anchor, container: anchor.parentElement};
    }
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
  btn.className = 'gdu-koebridge-widget';

  const dot = document.createElement('span');
  dot.className = 'gdu-koebridge-dot';
  dot.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.className = 'gdu-koebridge-label';

  btn.appendChild(dot);
  btn.appendChild(label);

  btn.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    cycleMode();
  });

  widgetBtn = btn;
  widgetLabel = label;
  updateWidgetUI();
  return btn;
}

function ensureWidget() {
  mountTimer = clearTimer(mountTimer);
  if (disposed || !document.body) return;

  const target = findInlineMountTarget();
  if (!target) {
    if (widgetBtn && isElementConnected(widgetBtn)) {
      widgetBtn.remove();
    }
    return;
  }

  const el = ensureWidgetElement();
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
}

function scheduleMount() {
  if (disposed || mountTimer !== null) return;
  mountTimer = setTimeout(() => {
    mountTimer = null;
    ensureWidget();
  }, 150);
}

function markdownOf(body) {
  const TEXT_NODE = typeof Node !== 'undefined' ? Node.TEXT_NODE : 3;
  const ELEMENT_NODE = typeof Node !== 'undefined' ? Node.ELEMENT_NODE : 1;

  const render = node => {
    if (!node) return '';
    if (node.nodeType === TEXT_NODE) return String(node.nodeValue || '').replace(/\s+/g, ' ');
    if (node.nodeType !== ELEMENT_NODE) return '';
    if (typeof node.matches === 'function' && node.matches(SKIP_SELECTOR)) return '';

    const children = () => [...(node.childNodes || [])].map(render).join('');
    const tag = String(node.localName || node.tagName || '').toLowerCase();
    switch (tag) {
      case 'code-block':
        return [...(node.querySelectorAll?.('pre') || [])].map(render).join('');
      case 'pre': {
        const code = node.querySelector?.('code') ?? node;
        const text = String(code.textContent || '').replace(/\n$/, '');
        const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map(s => s.length + 1)));
        const lang =
          node
            .closest?.('code-block')
            ?.querySelector?.('.code-block-decoration')
            ?.firstElementChild?.textContent?.trim() ?? '';
        return `\n\n${fence}${/^[\w+#.-]{1,30}$/.test(lang) ? lang.toLowerCase() : ''}\n${text}\n${fence}\n\n`;
      }
      case 'code': {
        const text = String(node.textContent || '');
        const fence = '`'.repeat(Math.max(1, ...(text.match(/`+/g) ?? []).map(s => s.length + 1)));
        const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
        return `${fence}${pad}${text}${pad}${fence}`;
      }
      case 'a': {
        const text = children() || String(node.textContent || '');
        return /^https?:$/.test(String(node.protocol || ''))
          ? `[${text}](${String(node.href || '').replaceAll('(', '%28').replaceAll(')', '%29')})`
          : text;
      }
      case 'strong':
      case 'b':
        return `**${children().trim()}**`;
      case 'em':
      case 'i':
        return `*${children().trim()}*`;
      case 'br':
        return '\n';
      case 'hr':
        return '\n\n---\n\n';
      case 'ul':
      case 'ol': {
        const ordered = tag === 'ol';
        const start = Number.isFinite(node.start) && node.start > 0 ? node.start : 1;
        const lines = [...(node.children || [])]
          .filter(item => String(item.localName || item.tagName || '').toLowerCase() === 'li')
          .map((item, i) => {
            const prefix = ordered ? `${start + i}. ` : '- ';
            return prefix + render(item).trim().replaceAll('\n', `\n${' '.repeat(prefix.length)}`);
          });
        return `\n\n${lines.join('\n')}\n\n`;
      }
      case 'blockquote':
        return `\n\n${children()
          .trim()
          .split('\n')
          .map(line => `> ${line}`)
          .join('\n')}\n\n`;
      case 'table': {
        const rows = [...(node.rows || [])].map(row =>
          [...(row.cells || [])].map(cell =>
            render(cell).trim().replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' '),
          ),
        );
        if (!rows.length) return '';
        const width = Math.max(...rows.map(row => row.length));
        rows.splice(1, 0, Array(width).fill('---'));
        return `\n\n${rows
          .map(row => `| ${Array.from({length: width}, (_, i) => row[i] ?? '').join(' | ')} |`)
          .join('\n')}\n\n`;
      }
      case 'div':
      case 'p':
      case 'section':
        return `\n\n${children().trim()}\n\n`;
      default: {
        const heading = /^h([1-6])$/.exec(tag);
        return heading ? `\n\n${'#'.repeat(Number(heading[1]))} ${children().trim()}\n\n` : children();
      }
    }
  };

  return render(body)
    .split(/(\n`{3,}[^\n]*\n[\s\S]*?\n`{3,}(?=\n|$))/)
    .map((part, i) => (i % 2 ? part : part.replace(/\n{3,}/g, '\n\n')))
    .join('')
    .trim();
}

async function deliverToKoeBridge(payload) {
  if (!isEnabled()) return;
  if (!hasNativeBridge()) {
    lastDeliveryError = true;
    lastStatusText = tr('tooltip_no_bridge');
    updateWidgetUI();
    return;
  }
  try {
    const res = await window.geminiLinuxBridge.sendKoeBridge(payload);
    if (disposed) return;
    if (res && res.ok && res.ack === 'silent') {
      lastDeliveryError = false;
      lastStatusText = tr('status_silent');
    } else if (res && res.ok && res.delivered) {
      lastDeliveryError = false;
      lastStatusText = tr('status_delivered', res.ack || 'accepted');
    } else {
      lastDeliveryError = true;
      const reason = res?.detail || res?.message || res?.code || res?.error || 'unknown';
      lastStatusText = tr('status_failed', reason);
      geminiUserscript.warn('delivery failed:', res);
    }
  } catch (err) {
    if (disposed) return;
    lastDeliveryError = true;
    lastStatusText = tr('status_failed', err?.message || String(err));
    geminiUserscript.warn('delivery error:', err);
  }
  updateWidgetUI();
}

function scanReplyCompletion() {
  if (disposed || typeof document.querySelectorAll !== 'function') return;

  const pathname = window.location?.pathname || '';
  if (pathname !== lastRoutePath) {
    lastRoutePath = pathname;
    scheduleMount();
  }

  const route = APP_ROUTE_RE.exec(pathname);
  if (!route) {
    activeTurn = null;
    return;
  }
  const conversationId = route[1] || '';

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
  if (!turnId || sentTurns.has(turnId) || cancelledTurns.has(turnId)) return;

  if (
    activeTurn &&
    (activeTurn.turnId !== turnId ||
      (conversationId && activeTurn.conversationId && conversationId !== activeTurn.conversationId))
  ) {
    activeTurn = null;
  }

  // Only process turns observed while actively generating (ignore loaded history and SPA switches).
  const busy = body.getAttribute?.('aria-busy');
  if (busy === 'true' && generating) {
    if (!activeTurn) {
      activeTurn = {
        turnId,
        conversationId,
        cancelled: false,
        readyAt: 0,
        text: '',
      };
    }
  }
  if (!activeTurn || activeTurn.cancelled) return;
  if (generating) {
    activeTurn.readyAt = 0;
    return;
  }

  const rendered = busy === 'false' && Boolean(response.querySelector?.(COPY_SELECTOR));
  const bgReady = Boolean(document.hidden) && !response.querySelector?.(RESPONSE_ERROR_SELECTOR);
  if (!rendered && !bgReady) return;

  if (conversationId) {
    activeTurn.conversationId = conversationId;
  }

  const now = Date.now();
  const text = String(body.textContent || '');
  if (activeTurn.text !== text || !activeTurn.readyAt) {
    activeTurn.text = text;
    activeTurn.readyAt = now;
  }

  const remaining = (rendered ? SETTLE_MS : BACKGROUND_SETTLE_MS) - (now - activeTurn.readyAt);
  if (remaining > 0) {
    scheduleScan(remaining);
    return;
  }

  const markdown = markdownOf(body);
  if (!markdown) {
    activeTurn = null;
    return;
  }

  const pageVisible = document.visibilityState === 'visible';
  const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : false;
  const payload = {
    sessionId: activeTurn.conversationId || `local:${turnId}`,
    turnId,
    text: markdown,
    silent: mode !== 'always' && pageVisible && hasFocus,
  };

  sentTurns.add(turnId);
  activeTurn = null;

  if (isEnabled()) {
    deliverToKoeBridge(payload);
  }
}

function scheduleScan(delay = 120) {
  if (disposed || scanTimer !== null) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    scanReplyCompletion();
  }, delay);
}

const onDocClick = ev => {
  if (!ev?.target?.closest?.(STOP_SELECTOR)) return;
  if (activeTurn) {
    activeTurn.cancelled = true;
    if (activeTurn.turnId) cancelledTurns.add(activeTurn.turnId);
  }
  const responses = [...(document.querySelectorAll?.(RESPONSE_SELECTOR) || [])].filter(node => {
    if (typeof node.getClientRects === 'function') return node.getClientRects().length > 0;
    return isElementConnected(node);
  });
  const latest = responses.length > 0 ? responses[responses.length - 1] : null;
  const latestTurnId = String(latest?.querySelector?.(BODY_SELECTOR)?.id || '').replace(
    /^model-response-message-content/,
    '',
  );
  if (latestTurnId) cancelledTurns.add(latestTurnId);
};

const onVisibilityChange = () => {
  if (!disposed) scheduleScan(100);
};

const onPopState = () => {
  if (disposed) return;
  lastRoutePath = window.location?.pathname || '';
  scheduleMount();
  scheduleScan(100);
};

const onStorage = ev => {
  if (!ev || ev.key !== KOEBRIDGE_ENABLED_KEY) return;
  const wasOff = !isEnabled();
  mode = normalizeMode(ev.newValue);
  if (!isEnabled()) {
    lastDeliveryError = false;
    scanTimer = clearTimer(scanTimer);
    activeTurn = null;
  } else if (wasOff) {
    markExistingTurnsSent();
  }
  updateWidgetUI();
};

mode = loadMode();
ensureStyle();
ensureWidget();

document.addEventListener?.('click', onDocClick, true);
document.addEventListener?.('visibilitychange', onVisibilityChange);
window.addEventListener?.('popstate', onPopState);
window.addEventListener?.('storage', onStorage);

if (typeof MutationObserver === 'function' && (document.body || document.documentElement)) {
  observer = new MutationObserver(records => {
    if (disposed) return;
    let sawExternal = false;
    let sawBusyStart = false;
    for (let i = 0; i < records.length; i += 1) {
      const {attributeName, target} = records[i];
      if (target && (widgetBtn?.contains?.(target) || toastEl?.contains?.(target))) {
        continue;
      }
      sawExternal = true;
      if (
        attributeName === 'aria-busy' &&
        typeof target?.matches === 'function' &&
        target.matches(BODY_SELECTOR) &&
        target.getAttribute('aria-busy') === 'true'
      ) {
        sawBusyStart = true;
      }
    }
    if (!sawExternal) return;
    if (!widgetBtn || !isElementConnected(widgetBtn)) {
      scheduleMount();
    }
    if (!isEnabled()) return;
    if (sawBusyStart) {
      scanReplyCompletion();
    } else {
      scheduleScan(120);
    }
  });
  observer.observe(document.body || document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-busy'],
  });
}

geminiUserscript.onCleanup(() => {
  disposed = true;
  toastTimer = clearTimer(toastTimer);
  scanTimer = clearTimer(scanTimer);
  mountTimer = clearTimer(mountTimer);
  if (observer) {
    try {
      observer.disconnect();
    } catch {}
    observer = null;
  }
  document.removeEventListener?.('click', onDocClick, true);
  document.removeEventListener?.('visibilitychange', onVisibilityChange);
  window.removeEventListener?.('popstate', onPopState);
  window.removeEventListener?.('storage', onStorage);
  if (widgetBtn) {
    widgetBtn.remove();
    widgetBtn = null;
    widgetLabel = null;
  }
  if (toastEl) {
    toastEl.remove();
    toastEl = null;
  }
  if (styleEl) {
    styleEl.remove();
    styleEl = null;
  }
});
