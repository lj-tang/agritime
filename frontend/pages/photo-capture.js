/**
 * 拍照识别与人工确认组件（含确认弹层）
 * 流程：拍照/上传 → 识别请求（≤25s，覆盖后端 20s 桥接超时）→ 候选 + 置信度 → 人工确认 → 回填品种
 * 双通道：拍照（capture=environment）与上传/选图（无 capture）复用同一识别流程。
 * 识别只缩小范围不做决定：未点确认不进入时间线生成；失败/超时回落搜索框，流程不中断。
 */
(function () {
  // 后端桥接超时默认 20s；这里必须比它长，否则每次都会先 abort 成"服务不可用"。
  var FALLBACK_TIMEOUT_MS = 25000;


  var state = { onConfirm: null, controller: null, seq: 0 };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function injectStyle() {
    if (document.getElementById('pc-style')) return;
    var style = document.createElement('style');
    style.id = 'pc-style';
    style.textContent = [
      '.pc-mask{position:fixed;inset:0;z-index:1000;display:flex;align-items:flex-end;background:rgba(28,38,26,.42);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);animation:pc-fade .2s ease}',
      '.pc-panel{width:100%;max-width:460px;margin:0 auto;padding:12px 18px calc(22px + env(safe-area-inset-bottom));background:var(--card,#fffdf7);border-radius:24px 24px 0 0;box-shadow:0 -14px 40px rgba(28,38,26,.28);animation:pc-rise .28s cubic-bezier(.2,.8,.3,1)}',
      '.pc-grip{width:40px;height:4px;border-radius:999px;background:var(--line,#e4ddcb);margin:0 auto 14px}',
      '.pc-title{font-size:19px;font-weight:800;letter-spacing:1px;color:var(--ink,#23301f);margin-bottom:4px}',
      '.pc-status{font-size:13.5px;color:var(--muted,#8b9382);margin-bottom:14px;line-height:1.5;display:flex;align-items:center;gap:8px}',
      '.pc-candidate{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:14px;margin-bottom:10px;background:#f7f3e8;border:1.5px solid var(--line,#e4ddcb);border-radius:14px;font-family:inherit;text-align:left}',
      '.pc-candidate:active{background:var(--leaf-soft,#e6f0e3);border-color:var(--leaf-2,#3f8f56)}',
      '.pc-cand-main{flex:1;min-width:0}',
      '.pc-cand-name{display:block;font-size:17px;font-weight:700;color:var(--ink,#23301f);margin-bottom:6px}',
      '.pc-bar{height:5px;border-radius:999px;background:rgba(63,143,86,.16);overflow:hidden}',
      '.pc-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--leaf-2,#3f8f56),var(--sun,#d99b2b))}',
      '.pc-conf{flex:none;font-size:15px;font-weight:800;color:var(--leaf,#2f6b40);font-variant-numeric:tabular-nums}',
      '.pc-input{width:100%;font-family:inherit;font-size:16px;padding:13px;color:var(--ink,#23301f);background:#fbf8f0;border:1.5px solid var(--line,#e4ddcb);border-radius:12px;margin:8px 0 12px}',
      '.pc-input:focus{outline:none;border-color:var(--leaf-2,#3f8f56);box-shadow:0 0 0 4px rgba(63,143,86,.14)}',
      '.pc-actions{display:flex;gap:10px;margin-top:6px}',
      '.pc-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;font-family:inherit;font-size:16px;font-weight:700;letter-spacing:.5px;padding:14px;border-radius:13px;border:none}',
      '.pc-btn.primary{color:#fff;background:linear-gradient(155deg,var(--leaf-2,#3f8f56),var(--leaf,#2f6b40));box-shadow:0 12px 22px -12px rgba(47,107,64,.8)}',
      '.pc-btn.ghost{color:var(--ink-soft,#55634e);background:transparent;border:1.5px solid var(--line,#e4ddcb)}',
      '.pc-btn:disabled{opacity:.55}',
      '.pc-hidden{display:none}',
      '.pc-spinner{width:16px;height:16px;flex:none;border:2.5px solid rgba(63,143,86,.25);border-top-color:var(--leaf-2,#3f8f56);border-radius:50%;animation:pc-spin .7s linear infinite}',
      '@keyframes pc-spin{to{transform:rotate(360deg)}}',
      '@keyframes pc-fade{from{opacity:0}to{opacity:1}}',
      '@keyframes pc-rise{from{transform:translateY(24px)}to{transform:none}}'
    ].join('');
    document.head.appendChild(style);
  }

  function close() {
    if (state.controller) state.controller.abort();
    state.controller = null;
    var mask = document.getElementById('pc-mask');
    if (mask) mask.remove();
  }

  function buildOverlay() {
    injectStyle();
    var mask = el('div', 'pc-mask');
    mask.id = 'pc-mask';
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

    var panel = el('div', 'pc-panel');
    panel.appendChild(el('div', 'pc-grip'));
    panel.appendChild(el('div', 'pc-title', '拍照识别作物'));

    // 通道一：拍照（含 capture）
    var captureInput = el('input');
    captureInput.type = 'file';
    captureInput.accept = 'image/*';
    captureInput.setAttribute('capture', 'environment');
    captureInput.className = 'pc-hidden';
    panel.appendChild(captureInput);

    // 通道二：上传/选图（不含 capture）
    var uploadInput = el('input');
    uploadInput.type = 'file';
    uploadInput.accept = 'image/*';
    uploadInput.className = 'pc-hidden';
    panel.appendChild(uploadInput);

    var status = el('div', 'pc-status', '拍照或选图，识别只给候选，需你点一下确认');
    panel.appendChild(status);

    var candidatesBox = el('div');
    panel.appendChild(candidatesBox);

    var fallbackBox = el('div', 'pc-hidden');
    panel.appendChild(fallbackBox);

    var actions = el('div', 'pc-actions');
    var captureBtn = el('button', 'pc-btn primary', '拍照');
    var uploadBtn = el('button', 'pc-btn primary', '上传 / 选图');
    var cancelBtn = el('button', 'pc-btn ghost', '取消');
    actions.appendChild(captureBtn);
    actions.appendChild(uploadBtn);
    actions.appendChild(cancelBtn);
    panel.appendChild(actions);

    mask.appendChild(panel);
    document.body.appendChild(mask);

    var actionBtns = [captureBtn, uploadBtn];
    cancelBtn.addEventListener('click', close);
    captureBtn.addEventListener('click', function () { captureInput.click(); });
    uploadBtn.addEventListener('click', function () { uploadInput.click(); });

    function shrinkDataUrl(dataUrl, maxEdge, quality, cb) {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var out = canvas.toDataURL('image/jpeg', quality);
        // JPEG 仍可能偏大时逐级再压，保证 JSON body 不撞后端的 512KB 上限。
        while (out.length > 360000 && quality > 0.35) {
          quality = Math.max(0.35, quality - 0.15);
          out = canvas.toDataURL('image/jpeg', quality);
        }
        cb(out, true);
      };
      img.onerror = function () { cb(dataUrl, false); };
      img.src = dataUrl;
    }

    function handleFile(input) {
      var file = input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        // 后端 body 上限 512KB，base64 会膨胀 1/3；手机原图必须先压到上限内。
        shrinkDataUrl(reader.result, 1024, 0.72, function (small, decoded) {
          if (!decoded && String(small).length > 500000) {
            status.textContent = '图片格式不支持或超过 512KB，请换一张 JPG/PNG';
            showFallback('也可手动搜索作物品种', fallbackBox, state.onConfirm);
            return;
          }
          runRecognition(small, status, candidatesBox, fallbackBox, actionBtns);
        });
      };
      reader.readAsDataURL(file);
    }
    captureInput.addEventListener('change', function () { handleFile(captureInput); });
    uploadInput.addEventListener('change', function () { handleFile(uploadInput); });

    return { status: status, candidatesBox: candidatesBox, fallbackBox: fallbackBox, captureInput: captureInput, uploadInput: uploadInput, actionBtns: actionBtns };
  }

  function renderCandidates(list, candidatesBox, onConfirm) {
    candidatesBox.innerHTML = '';
    list.forEach(function (c) {
      var btn = el('button', 'pc-candidate');
      var main = el('div', 'pc-cand-main');
      main.appendChild(el('span', 'pc-cand-name', c.crop));
      var bar = el('div', 'pc-bar');
      var fill = el('i');
      fill.style.width = Math.round(c.confidence * 100) + '%';
      bar.appendChild(fill);
      main.appendChild(bar);
      var conf = el('span', 'pc-conf', Math.round(c.confidence * 100) + '%');
      btn.appendChild(main);
      btn.appendChild(conf);
      btn.addEventListener('click', function () {
        var crop = c.crop;
        close();
        if (onConfirm) onConfirm(crop, c.confidence);
      });
      candidatesBox.appendChild(btn);
    });
  }

  function showFallback(message, fallbackBox, onConfirm) {
    fallbackBox.className = '';
    fallbackBox.innerHTML = '';
    fallbackBox.appendChild(el('div', 'pc-status', message));
    var input = el('input', 'pc-input');
    input.placeholder = '手动输入或搜索作物品种';
    var confirmBtn = el('button', 'pc-btn primary', '确认');
    var row = el('div', 'pc-actions');
    row.appendChild(confirmBtn);
    fallbackBox.appendChild(input);
    fallbackBox.appendChild(row);
    confirmBtn.addEventListener('click', function () {
      var value = input.value.trim();
      if (!value) return;
      close();
      if (onConfirm) onConfirm(value, null);
    });
    input.focus();
  }

  function setStatusSpinner(status, text) {
    status.innerHTML = '';
    status.appendChild(el('span', 'pc-spinner'));
    status.appendChild(el('span', null, text));
  }

  function setDisabled(btns, disabled) {
    (btns || []).forEach(function (b) { b.disabled = disabled; });
  }

  function runRecognition(image, status, candidatesBox, fallbackBox, actionBtns) {
    candidatesBox.innerHTML = '';
    fallbackBox.className = 'pc-hidden';
    setStatusSpinner(status, '正在识别…');
    setDisabled(actionBtns, true);

    if (state.controller) state.controller.abort();  // 新识别开始，旧候选不能再渲染
    var seq = ++state.seq;
    var controller = new AbortController();
    state.controller = controller;
    var timer = setTimeout(function () { controller.abort(); }, FALLBACK_TIMEOUT_MS);

    fetch('/api/recognition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: image }),
      signal: controller.signal
    })
      .then(function (res) { if (!res.ok) throw new Error('识别服务返回 ' + res.status); return res.json(); })
      .then(function (data) {
        clearTimeout(timer);
        if (seq !== state.seq) return;
        setDisabled(actionBtns, false);
        if (!data.candidates || data.candidates.length === 0) {
          status.textContent = data.message || '未识别出品种，请手动搜索';
          showFallback('未识别出品种，请手动搜索', fallbackBox, state.onConfirm);
          return;
        }
        if (data.degraded) {
          status.textContent = '本地兜底候选，非真实识别；请务必人工确认';
        } else {
          status.textContent = '请点一下确认品种（识别只缩小范围，替你做的决定不做数）';
        }
        renderCandidates(data.candidates, candidatesBox, state.onConfirm);
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (seq !== state.seq) return;
        setDisabled(actionBtns, false);
        var aborted = err && err.name === 'AbortError';
        status.textContent = aborted ? '识别超时，请重试或手动搜索' : '该功能需要后端服务支持，暂不可用';
        showFallback('也可手动搜索作物品种', fallbackBox, state.onConfirm);
      });
  }

  function open(onConfirm, prefer) {
    state.onConfirm = onConfirm;
    var refs = buildOverlay();
    if (prefer === 'capture' && refs.captureInput) refs.captureInput.click();
    else if (prefer === 'upload' && refs.uploadInput) refs.uploadInput.click();
  }

  window.PhotoCapture = { open: open };
})();