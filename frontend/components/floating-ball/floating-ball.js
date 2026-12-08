/* 可拖动、可关闭的农事问答入口。回答来自后端规则接口，不伪装为大模型。 */
(function () {
  var CHAT_API_URL = '/api/chat';
  var COLLAPSE_KEY = 'agritime.chatcollapsed';
  var POSITION_KEY = 'agritime.chatposition';

  function chatIcon() {
    return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  }

  function readCollapsed() {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { return false; }
  }
  function saveCollapsed(v) {
    try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0'); } catch (e) { /* 忽略 */ }
  }
  function readPosition() {
    try { return JSON.parse(localStorage.getItem(POSITION_KEY) || 'null'); } catch (e) { return null; }
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function applyPosition(dock, pos) {
    if (!pos || !isFinite(pos.left) || !isFinite(pos.top)) return;
    var rect = dock.getBoundingClientRect();
    var left = clamp(Number(pos.left), 8, Math.max(8, window.innerWidth - rect.width - 8));
    var top = clamp(Number(pos.top), 8, Math.max(8, window.innerHeight - rect.height - 8));
    dock.style.left = left + 'px';
    dock.style.top = top + 'px';
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  }

  function enableDragging(dock, ball) {
    ball.addEventListener('pointerdown', function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      var rect = dock.getBoundingClientRect();
      var startX = ev.clientX, startY = ev.clientY;
      var offsetX = ev.clientX - rect.left, offsetY = ev.clientY - rect.top;
      var moved = false;
      ball.setPointerCapture(ev.pointerId);
      function move(e) {
        if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 5) moved = true;
        if (!moved) return;
        ball._dragMoved = true;
        dock.style.left = clamp(e.clientX - offsetX, 8, window.innerWidth - rect.width - 8) + 'px';
        dock.style.top = clamp(e.clientY - offsetY, 8, window.innerHeight - rect.height - 8) + 'px';
        dock.style.right = 'auto';
        dock.style.bottom = 'auto';
      }
      function up() {
        ball.removeEventListener('pointermove', move);
        ball.removeEventListener('pointerup', up);
        ball.removeEventListener('pointercancel', up);
        if (moved) {
          try { localStorage.setItem(POSITION_KEY, JSON.stringify({ left: parseFloat(dock.style.left), top: parseFloat(dock.style.top) })); } catch (e) { /* 忽略 */ }
        }
      }
      ball.addEventListener('pointermove', move);
      ball.addEventListener('pointerup', up);
      ball.addEventListener('pointercancel', up);
    });
  }

  function positionPanel() {
    var dock = document.querySelector('.floating-ball-dock');
    var panel = document.getElementById('chat-panel');
    if (!dock || !panel || !panel.classList.contains('chat-panel--open')) return;
    var rect = dock.getBoundingClientRect();
    var width = Math.min(360, window.innerWidth - 24);
    var height = Math.min(500, window.innerHeight - 24);
    var left = rect.left + rect.width + 12 + width < window.innerWidth ? rect.right + 12 : rect.left - width - 12;
    left = clamp(left, 12, Math.max(12, window.innerWidth - width - 12));
    var top = clamp(rect.top + rect.height / 2 - height / 2, 12, Math.max(12, window.innerHeight - height - 12));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  }

  function init() {
    var dock = document.createElement('div');
    dock.className = 'floating-ball-dock';
    var ball = document.createElement('div');
    ball.className = 'floating-ball';
    ball.setAttribute('role', 'button');
    ball.setAttribute('tabindex', '0');
    ball.setAttribute('aria-label', '农事智能问答，可拖动');
    ball.innerHTML = chatIcon();
    ball.addEventListener('click', function () {
      if (ball._dragMoved) { ball._dragMoved = false; return; }
      toggleChat();
    });
    ball.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleChat(); }
    });
    dock.appendChild(ball);
    enableDragging(dock, ball);

    var hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'floating-ball-hide';
    hideBtn.setAttribute('aria-label', '收起客服按钮');
    hideBtn.title = '收起（可在设置中彻底关闭）';
    hideBtn.textContent = '×';
    hideBtn.addEventListener('click', function (e) { e.stopPropagation(); setCollapsed(true); });
    dock.appendChild(hideBtn);
    document.body.appendChild(dock);
    applyPosition(dock, readPosition());

    var tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'chat-tab';
    tab.setAttribute('aria-label', '展开农事问答');
    tab.title = '农事问答';
    tab.innerHTML = chatIcon();
    tab.addEventListener('click', function () { setCollapsed(false); });
    document.body.appendChild(tab);

    var panel = document.createElement('div');
    panel.className = 'chat-panel';
    panel.id = 'chat-panel';
    // K16：可访问性——抽屉语义化，读屏能识别为对话框
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', '农事问答');
    panel.innerHTML = '<div class="chat-header"><span>农事问答</span><button type="button" class="chat-close" id="chat-close" aria-label="关闭问答">×</button></div><div class="chat-messages" id="chat-messages"></div><div class="chat-input-area"><input type="text" id="chat-input" placeholder="询问功能或农事问题…" /><button type="button" id="chat-send">发送</button></div>';
    document.body.appendChild(panel);
    document.getElementById('chat-close').addEventListener('click', closeChat);
    document.getElementById('chat-send').addEventListener('click', sendMessage);
    document.getElementById('chat-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') sendMessage(); });
    window.addEventListener('resize', function () { applyPosition(dock, readPosition()); positionPanel(); });
    document.addEventListener('agritime:assistant-changed', function (e) { setEnabled(!e.detail || e.detail.enabled !== false); });
    setEnabled(!window.Prefs || window.Prefs.get('assistant') !== false);
    setCollapsed(readCollapsed());
  }

  var lastChatFocus = null;
  function onChatKey(e) {
    var panel = document.getElementById('chat-panel');
    if (!panel || !panel.classList.contains('chat-panel--open')) return;
    if (e.key === 'Escape') { closeChat(); return; }
    if (e.key !== 'Tab') return;
    var focusables = panel.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function closeChat() {
    var panel = document.getElementById('chat-panel');
    if (panel) panel.classList.remove('chat-panel--open');
    document.removeEventListener('keydown', onChatKey);
    if (lastChatFocus && typeof lastChatFocus.focus === 'function') lastChatFocus.focus();
    lastChatFocus = null;
  }

  function setEnabled(enabled) {
    document.body.classList.toggle('assistant-disabled', !enabled);
    if (!enabled) closeChat();
  }

  function setCollapsed(collapsed) {
    var dock = document.querySelector('.floating-ball-dock');
    var tab = document.querySelector('.chat-tab');
    if (dock) dock.classList.toggle('is-hidden', collapsed);
    if (tab) tab.classList.toggle('is-shown', collapsed);
    if (collapsed) closeChat();
    saveCollapsed(collapsed);
  }

  function toggleChat() {
    var panel = document.getElementById('chat-panel');
    if (!panel) return;
    var opening = !panel.classList.contains('chat-panel--open');
    panel.classList.toggle('chat-panel--open');
    positionPanel();
    if (opening) {
      lastChatFocus = document.activeElement;
      document.addEventListener('keydown', onChatKey);
      var input = document.getElementById('chat-input');
      if (input) input.focus();
    } else {
      closeChat();
    }
  }

  function addMessage(role, text) {
    var msgs = document.getElementById('chat-messages');
    if (!msgs) return;
    var div = document.createElement('div');
    div.className = 'chat-msg chat-msg--' + role;
    div.textContent = text;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function sendMessage() {
    var input = document.getElementById('chat-input');
    if (!input) return;
    var text = input.value.trim();
    if (!text) return;
    addMessage('user', text);
    input.value = '';
    addMessage('bot', '正在查询…');
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 10000);
    fetch(CHAT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: text }),
      signal: controller ? controller.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('API error');
      return r.json();
    }).then(function (data) {
      clearTimeout(timer);
      var msgs = document.getElementById('chat-messages');
      if (msgs && msgs.lastChild) msgs.removeChild(msgs.lastChild);
      var body = data && data.data ? data.data : data;
      addMessage('bot', body.answer || body.reply || body.message || '暂时没有可提供的答案');
    }).catch(function (e) {
      clearTimeout(timer);
      var msgs = document.getElementById('chat-messages');
      if (msgs && msgs.lastChild) msgs.removeChild(msgs.lastChild);
      var timedOut = e && e.name === 'AbortError';
      addMessage('bot', timedOut
        ? '这次回答有点慢，我已经停止等待。请再问一次，或直接用下面的功能入口。'
        : '刚才没连上问答服务，请稍后重试；农事日历、种植推荐、病害检查和我的地块仍可正常使用。');
    });
  }

  if (typeof window !== 'undefined') {
    window.FloatingBall = { init: init, setCollapsed: setCollapsed, setEnabled: setEnabled, isCollapsed: readCollapsed };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();
