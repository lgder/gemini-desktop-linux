// @name Default Task Mode
// @name:zh-CN 新对话默认任务模式
// @name:zh-TW 新對話預設任務模式
// @description Automatically switch new Gemini chats to Task mode instead of Chat mode, and support Ctrl+Alt+O to open a new chat directly in Task mode.
// @description:zh-CN 开启新对话时自动切换到任务模式（而非对话模式），并支持按 Ctrl+Alt+O 快速开启新会话并进入任务模式。
// @description:zh-TW 開啟新對話時自動切換到任務模式（而非對話模式），並支援按 Ctrl+Alt+O 快速開啟新對話並進入任務模式。
// @target main

const APP_ROUTE_RE = /^\/(?:u\/\d+\/)?app(?:\/([\w-]+))?\/?$/;
const COMPOSER_SELECTOR = 'rich-textarea .ql-editor[role="textbox"], div.ql-editor[role="textbox"]';
const MODE_SWITCH_SELECTOR = 'button[data-test-id="bard-mode-menu-button"], button.input-area-switch';
const MODE_MENU_SELECTOR = 'gem-menu[data-test-id="gem-mode-menu"]';
const DIRECT_TOGGLE_SELECTOR = 'button, [role="tab"], [role="radio"], [role="switch"]';
const MENU_ITEM_SELECTOR = 'gem-menu-item, [role="menuitemradio"], [role="menuitem"], button';
const TASK_MODE_LABEL_RE = /^(?:任务|任务模式|任務|任務模式|Task|Tasks|Task mode)$/i;
const NEW_CHAT_LABEL_RE = /^(?:New chat|新对话|新對話|发起新对话|發起新對話)$/i;

const CONTROL_WAIT_TIMEOUT_MS = 4000;
const NEW_CHAT_CLICK_DELAY_MS = 120;

const isTopWindow =
  typeof window.self === 'undefined' || typeof window.top === 'undefined' || window.self === window.top;

let disposed = false;
let switchQueue = Promise.resolve();
let lastRoutePath = window.location?.pathname || '';
let activeRunToken = 0;
const pendingTimers = new Set();
const activeCleanups = new Set();

function trackTimeout(fn, delay) {
  const id = setTimeout(() => {
    pendingTimers.delete(id);
    if (!disposed) fn();
  }, delay);
  pendingTimers.add(id);
  return id;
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

function isElementDisabled(el) {
  return Boolean(el && (el.disabled || el.getAttribute?.('aria-disabled') === 'true'));
}

function isMenuItemChecked(item) {
  if (!item) return false;
  if (item.getAttribute?.('aria-checked') === 'true') return true;
  return /(?:^|\s)selected(?:\s|$)/.test(String(item.className ?? ''));
}

function isActiveToggleElement(el) {
  if (!el) return false;
  if (el.getAttribute?.('aria-selected') === 'true') return true;
  if (el.getAttribute?.('aria-pressed') === 'true') return true;
  if (el.getAttribute?.('aria-checked') === 'true') return true;
  return /(?:^|\s)(?:selected|active|is-active|mat-mdc-tab-active)(?:\s|$)/i.test(String(el.className ?? ''));
}

function elementPrimaryLabel(el) {
  if (!el) return '';
  const aria = String(el.getAttribute?.('aria-label') || '').trim();
  const labelEl = el.querySelector?.('.label, .mdc-tab__text-label, span');
  const inner = String(labelEl?.textContent || el.textContent || '')
    .trim()
    .split(/\r?\n/)[0]
    .trim();
  return inner || aria;
}

function menuOptionLabel(item) {
  const labelEl = item?.querySelector?.('.label');
  const raw = String(labelEl?.textContent || item?.textContent || '').trim();
  return raw.split(/\r?\n/)[0].trim();
}

function isInsideExcludedArea(el) {
  let cur = el;
  while (cur) {
    if (typeof cur.id === 'string' && cur.id.startsWith('gdu-')) return true;
    const tag = String(cur.localName || cur.tagName || '').toLowerCase();
    if (tag === 'conversations-list' || tag === 'side-navigation-content' || tag === 'bard-sidenav') {
      return true;
    }
    cur = cur.parentElement || cur.parentNode;
  }
  return false;
}

function currentRouteInfo(pathname = window.location?.pathname || '') {
  const match = APP_ROUTE_RE.exec(String(pathname || ''));
  return {
    inApp: Boolean(match),
    conversationId: match?.[1] || '',
  };
}

function isNewChatRoute(pathname = window.location?.pathname || '') {
  const route = currentRouteInfo(pathname);
  return route.inApp && !route.conversationId;
}

function appRootPath() {
  const pathname = window.location?.pathname || '';
  const m = /^(\/u\/\d+)?\/app/.exec(pathname);
  return `${m?.[1] || ''}/app`;
}

function hasConversationTurns() {
  if (typeof document.querySelector !== 'function') return false;
  return Boolean(document.querySelector('user-query, model-response'));
}

function visibleComposer() {
  if (typeof document.querySelectorAll !== 'function') return null;
  const editors = [...document.querySelectorAll(COMPOSER_SELECTOR)].filter(isVisibleElement);
  return editors.length > 0 ? editors[editors.length - 1] : null;
}

function waitUntil(predicate, timeoutMs = 1500) {
  return new Promise(resolve => {
    if (disposed) {
      resolve(false);
      return;
    }
    try {
      if (predicate()) {
        resolve(true);
        return;
      }
    } catch {}

    let settled = false;
    let observer = null;
    let pollId = null;
    let timerId = null;

    const cleanup = () => {
      if (pollId !== null) {
        clearTimeout(pollId);
        pendingTimers.delete(pollId);
        pollId = null;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        pendingTimers.delete(timerId);
        timerId = null;
      }
      try {
        observer?.disconnect?.();
      } catch {}
      observer = null;
      activeCleanups.delete(abort);
    };

    const finish = ok => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Boolean(ok));
    };

    const abort = () => finish(false);
    activeCleanups.add(abort);

    const check = () => {
      if (disposed) {
        finish(false);
        return;
      }
      try {
        if (predicate()) finish(true);
      } catch {}
    };

    if (typeof MutationObserver === 'function' && document.documentElement) {
      observer = new MutationObserver(check);
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
      });
    }

    const poll = () => {
      if (settled) return;
      check();
      if (!settled) {
        pollId = trackTimeout(poll, 24);
      }
    };
    pollId = trackTimeout(poll, 24);
    timerId = trackTimeout(() => {
      let ok = false;
      try {
        ok = !disposed && Boolean(predicate());
      } catch {
        ok = false;
      }
      finish(ok);
    }, timeoutMs);
  });
}

function findDirectTaskModeToggle() {
  if (typeof document.querySelectorAll !== 'function') return null;
  const candidates = [...document.querySelectorAll(DIRECT_TOGGLE_SELECTOR)];
  for (const el of candidates) {
    if (!isVisibleElement(el) || isInsideExcludedArea(el)) continue;
    const label = elementPrimaryLabel(el);
    const aria = String(el.getAttribute?.('aria-label') || '').trim();
    const testId = String(el.getAttribute?.('data-test-id') || '').toLowerCase();
    if (
      TASK_MODE_LABEL_RE.test(label) ||
      TASK_MODE_LABEL_RE.test(aria) ||
      (testId.includes('task') && testId.includes('mode'))
    ) {
      return el;
    }
  }
  return null;
}

function findModeSwitchButton() {
  if (typeof document.querySelectorAll !== 'function') return null;
  return [...document.querySelectorAll(MODE_SWITCH_SELECTOR)].find(isVisibleElement) || null;
}

function findModeMenu(switchBtn) {
  const ctrlId = switchBtn?.getAttribute?.('aria-controls');
  if (ctrlId && typeof document.getElementById === 'function') {
    const controlled = document.getElementById(ctrlId);
    if (controlled) return controlled;
  }
  return typeof document.querySelector === 'function' ? document.querySelector(MODE_MENU_SELECTOR) : null;
}

function isModeMenuOpen(switchBtn, menu = findModeMenu(switchBtn)) {
  return Boolean(
    switchBtn &&
      menu &&
      switchBtn.getAttribute?.('aria-expanded') === 'true' &&
      menu.getAttribute?.('data-visible') !== 'false',
  );
}

function isModeMenuClosed(switchBtn) {
  if (!switchBtn) return true;
  const expanded = switchBtn.getAttribute?.('aria-expanded') === 'true';
  const menu = findModeMenu(switchBtn);
  const menuOpen = Boolean(menu && menu.getAttribute?.('data-visible') !== 'false');
  return !expanded && !menuOpen;
}

function isPeriodicStubOpen(switchBtn) {
  return Boolean(
    switchBtn &&
      switchBtn.getAttribute?.('aria-expanded') === 'true' &&
      !findModeMenu(switchBtn) &&
      document.querySelector?.('.popover-menu.periodic-compact'),
  );
}

async function openModeMenuSafely(switchBtn) {
  const initialMenu = findModeMenu(switchBtn);
  const wasOpen = Boolean(
    switchBtn.getAttribute?.('aria-expanded') === 'true' &&
      initialMenu &&
      initialMenu.getAttribute?.('data-visible') !== 'false',
  );
  const closeIfWeOpened = async () => {
    if (!wasOpen && !isModeMenuClosed(switchBtn)) {
      if (switchBtn.getAttribute?.('aria-expanded') === 'true') {
        switchBtn.click();
      }
      await waitUntil(() => isModeMenuClosed(switchBtn), 800);
    }
  };
  if (wasOpen) return {opened: true, wasOpen, closeIfWeOpened};

  if (switchBtn.getAttribute?.('aria-expanded') === 'true') {
    switchBtn.click();
    await waitUntil(() => isModeMenuClosed(switchBtn), 600);
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (disposed) break;
    switchBtn.click();
    await waitUntil(() => isModeMenuOpen(switchBtn) || isPeriodicStubOpen(switchBtn), 1200);
    if (isModeMenuOpen(switchBtn)) {
      return {opened: true, wasOpen, closeIfWeOpened};
    }
    if (isPeriodicStubOpen(switchBtn)) {
      await waitUntil(() => isModeMenuOpen(switchBtn), 80);
      if (isModeMenuOpen(switchBtn)) {
        return {opened: true, wasOpen, closeIfWeOpened};
      }
      if (switchBtn.getAttribute?.('aria-expanded') === 'true') {
        switchBtn.click();
        await waitUntil(() => isModeMenuClosed(switchBtn), 600);
      }
    }
  }
  await closeIfWeOpened();
  return {opened: false, wasOpen, closeIfWeOpened};
}

function enqueueSwitchTask(fn) {
  const run = () => Promise.resolve().then(fn);
  const next = switchQueue.then(run, run);
  switchQueue = next.catch(() => {});
  return next;
}

function switchToTaskMode() {
  return enqueueSwitchTask(async () => {
    if (disposed) return {ok: false, reason: 'disposed'};

    const directToggle = findDirectTaskModeToggle();
    if (directToggle) {
      if (isActiveToggleElement(directToggle)) {
        return {ok: true, alreadyTask: true, via: 'direct'};
      }
      if (isElementDisabled(directToggle)) {
        return {ok: false, reason: 'task_mode_disabled', via: 'direct'};
      }
      directToggle.click();
      await waitUntil(() => isActiveToggleElement(directToggle), 1000);
      return {ok: true, switched: true, via: 'direct'};
    }

    const switchBtn = findModeSwitchButton();
    if (!switchBtn) return {ok: false, reason: 'no_mode_switch'};
    const switchAria = String(switchBtn.getAttribute?.('aria-label') || '').trim();
    if (TASK_MODE_LABEL_RE.test(elementPrimaryLabel(switchBtn)) || TASK_MODE_LABEL_RE.test(switchAria)) {
      return {ok: true, alreadyTask: true, via: 'mode_button'};
    }
    if (isElementDisabled(switchBtn)) {
      return {ok: false, reason: 'mode_switch_disabled'};
    }

    const prevActive = document.activeElement;
    const {opened, closeIfWeOpened} = await openModeMenuSafely(switchBtn);
    if (!opened) return {ok: false, reason: 'menu_open_timeout'};

    try {
      const menu = findModeMenu(switchBtn);
      const items = [...(menu?.querySelectorAll?.(MENU_ITEM_SELECTOR) || [])];
      const taskItem = items.find(item => {
        const val = String(item.getAttribute?.('value') || '').toLowerCase();
        const testId = String(item.getAttribute?.('data-test-id') || '').toLowerCase();
        const label = menuOptionLabel(item);
        const aria = String(item.getAttribute?.('aria-label') || '').trim();
        return (
          val === 'task' ||
          val === 'tasks' ||
          val === 'task_mode' ||
          testId.includes('task-mode') ||
          testId.includes('task_mode') ||
          TASK_MODE_LABEL_RE.test(label) ||
          TASK_MODE_LABEL_RE.test(aria)
        );
      });
      if (!taskItem) {
        await closeIfWeOpened();
        return {ok: false, reason: 'task_mode_not_found'};
      }
      if (isMenuItemChecked(taskItem)) {
        await closeIfWeOpened();
        return {ok: true, alreadyTask: true, via: 'mode_menu'};
      }
      if (isElementDisabled(taskItem)) {
        await closeIfWeOpened();
        return {ok: false, reason: 'task_mode_disabled', via: 'mode_menu'};
      }
      taskItem.click();
      await waitUntil(() => isModeMenuClosed(switchBtn), 1000);
      return {ok: true, switched: true, via: 'mode_menu'};
    } finally {
      if (
        prevActive &&
        prevActive !== document.activeElement &&
        isElementConnected(prevActive) &&
        typeof prevActive.focus === 'function'
      ) {
        try {
          prevActive.focus({preventScroll: true});
        } catch {}
      }
    }
  });
}

function isNewChatTriggerElement(el) {
  if (!el || !isVisibleElement(el)) return false;
  const tag = String(el.tagName || '').toLowerCase();
  if (tag === 'a') {
    const href = el.getAttribute?.('href') || el.href || '';
    if (!href) return false;
    try {
      return new URL(href, window.location.origin).pathname === appRootPath();
    } catch {
      return false;
    }
  }
  const aria = String(el.getAttribute?.('aria-label') || '').trim();
  const txt = String(el.textContent || '').trim();
  return NEW_CHAT_LABEL_RE.test(aria) || NEW_CHAT_LABEL_RE.test(txt);
}

function openNewGeminiChat() {
  const appPath = appRootPath();
  const candidates =
    typeof document.querySelectorAll === 'function'
      ? [...document.querySelectorAll(`a[href="${appPath}"], a[href$="/app"], button`)]
      : [];
  const newChatEl = candidates.find(isNewChatTriggerElement);
  if (newChatEl) {
    newChatEl.click();
    return true;
  }
  try {
    window.location.assign(new URL(appPath, window.location.origin).href);
    return true;
  } catch {
    return false;
  }
}

async function ensureTaskModeOnNewChat(reason, {focusComposer = false} = {}) {
  const token = ++activeRunToken;
  const ready = await waitUntil(
    () =>
      disposed ||
      token !== activeRunToken ||
      !isNewChatRoute() ||
      Boolean(findDirectTaskModeToggle() || findModeSwitchButton()),
    CONTROL_WAIT_TIMEOUT_MS,
  );
  if (!ready || disposed || token !== activeRunToken || !isNewChatRoute()) return;

  const res = await switchToTaskMode();
  if (disposed || token !== activeRunToken) return;
  if (res.switched) {
    geminiUserscript.log(`switched to Task mode (${reason}, via ${res.via})`);
  }
  if (focusComposer) {
    await waitUntil(() => Boolean(visibleComposer()), 1000);
    const editor = visibleComposer();
    if (editor && typeof editor.focus === 'function') {
      try {
        editor.focus();
      } catch {}
    }
  }
}

function handleRouteChange(reason) {
  if (disposed) return;
  const curPath = window.location?.pathname || '';
  if (curPath === lastRoutePath) return;
  lastRoutePath = curPath;
  if (isNewChatRoute(curPath)) {
    void ensureTaskModeOnNewChat(reason);
  }
}

function openNewChatInTaskMode() {
  if (disposed) return;
  if (!isNewChatRoute() || hasConversationTurns()) {
    openNewGeminiChat();
  }
  const token = ++activeRunToken;
  void (async () => {
    const onNewChat = await waitUntil(
      () => disposed || token !== activeRunToken || isNewChatRoute(),
      CONTROL_WAIT_TIMEOUT_MS,
    );
    if (!onNewChat || disposed || token !== activeRunToken || !isNewChatRoute()) return;
    lastRoutePath = window.location?.pathname || '';
    await ensureTaskModeOnNewChat('shortcut', {focusComposer: true});
  })();
}

function onDocKeydown(e) {
  if (disposed || !e || e.repeat) return;
  const key = String(e.key || '').toLowerCase();
  const isO = e.code === 'KeyO' || key === 'o';
  if (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && isO) {
    e.preventDefault?.();
    e.stopPropagation?.();
    openNewChatInTaskMode();
    return;
  }
  // Native Gemini new chat shortcut (Ctrl+Shift+O)
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && isO) {
    trackTimeout(() => {
      if (isNewChatRoute()) {
        lastRoutePath = window.location?.pathname || '';
        void ensureTaskModeOnNewChat('native_shortcut');
      }
    }, NEW_CHAT_CLICK_DELAY_MS);
  }
}

function onDocClick(e) {
  if (disposed || !e?.target || typeof e.target.closest !== 'function') return;
  const trigger = e.target.closest('a, button');
  if (!trigger || !isNewChatTriggerElement(trigger)) return;
  trackTimeout(() => {
    if (isNewChatRoute()) {
      lastRoutePath = window.location?.pathname || '';
      void ensureTaskModeOnNewChat('new_chat_click');
    }
  }, NEW_CHAT_CLICK_DELAY_MS);
}

function onPopstate() {
  handleRouteChange('popstate');
}

let origPushState = null;
let origReplaceState = null;
let wrappedPushState = null;
let wrappedReplaceState = null;

if (isTopWindow) {
  if (window.history && typeof window.history.pushState === 'function') {
    origPushState = window.history.pushState;
    wrappedPushState = function (...args) {
      const ret = origPushState.apply(this, args);
      handleRouteChange('pushState');
      return ret;
    };
    window.history.pushState = wrappedPushState;
  }
  if (window.history && typeof window.history.replaceState === 'function') {
    origReplaceState = window.history.replaceState;
    wrappedReplaceState = function (...args) {
      const ret = origReplaceState.apply(this, args);
      handleRouteChange('replaceState');
      return ret;
    };
    window.history.replaceState = wrappedReplaceState;
  }

  window.addEventListener?.('popstate', onPopstate);
  document.addEventListener?.('keydown', onDocKeydown, true);
  document.addEventListener?.('click', onDocClick, true);

  if (isNewChatRoute() && !hasConversationTurns()) {
    void ensureTaskModeOnNewChat('init');
  }
}

return () => {
  disposed = true;
  activeRunToken += 1;
  for (const id of pendingTimers) {
    clearTimeout(id);
  }
  pendingTimers.clear();
  for (const abort of [...activeCleanups]) {
    try {
      abort();
    } catch {}
  }
  activeCleanups.clear();

  window.removeEventListener?.('popstate', onPopstate);
  document.removeEventListener?.('keydown', onDocKeydown, true);
  document.removeEventListener?.('click', onDocClick, true);

  if (window.history && wrappedPushState && window.history.pushState === wrappedPushState) {
    window.history.pushState = origPushState;
  }
  if (window.history && wrappedReplaceState && window.history.replaceState === wrappedReplaceState) {
    window.history.replaceState = origReplaceState;
  }
};
