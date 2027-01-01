/*
 * voice.js —— 按住说话：录音 → 在手机里变成字（voice/worker.js）→ 交给小管家
 * 按住说、松开就发，往上滑不发；轻点一下也行，说完再点一下发。声音不存、不上传。
 */
(function () {
  'use strict';
  var A = window.App, S = window.Store, P = window.Speech, $ = A.$;
  var BOX = 'yanji-ear-1', PARTS = 9, MB = 54, MAX = 60;
  var has = false, W = null, state = '', pct = 0, rest = null, jobs = {}, no = 0;   // state：'' 没开 / down 在下载 / load 在装 / ready 好了
  var R = null;   // 正在录的这一段

  function able() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && window.Worker && window.WebAssembly && window.DecompressionStream && window.ReadableStream && window.caches && (window.OfflineAudioContext || window.webkitOfflineAudioContext)); }
  function check() { if (!window.caches) return Promise.resolve(false); return caches.has(BOX).then(function (h) { return h ? caches.open(BOX).then(function (c) { return c.keys(); }) : []; }).then(function (k) { return (has = k.length >= PARTS); }, function () { return false; }); }
  function log(m) { S.logError({ ts: Date.now(), ver: A.VERSION, msg: '语音：' + m, where: '', page: 'ai' }); }

  // ---------- 认字的那位 ----------
  function off() { clearTimeout(rest); if (W) W.terminate(); W = null; state = ''; Object.keys(jobs).forEach(function (k) { jobs[k].no('off'); }); jobs = {}; }
  function worker() {
    if (W) return W;
    W = new Worker('voice/worker.js');
    W.onmessage = function (e) {
      var d = e.data;
      if (d.p !== undefined) { pct = d.p; paint(); }
      else if (d.down) { has = true; state = ''; paint(); load(); if ($('voD')) { A.closeSheet(); A.toast('好了，按住话筒说'); } else A.toast('语音包下好了'); mark(); }
      else if (d.ready) { state = 'ready'; flush(); idle(); }
      else if (d.text !== undefined) { var j = jobs[d.id]; delete jobs[d.id]; if (j) j.ok(d.text); idle(); }
      else if (d.err) fail(d.err, d.msg);
    };
    W.onerror = function (e) { if (e.preventDefault) e.preventDefault(); fail('load', e.message || '程序没跑起来'); };
    return W;
  }
  function fail(k, msg) {
    var was = state, open = !!$('voD'); log(k + ' ' + msg); off(); mark();
    if (k === 'net' || k === 'full') { if (open) ask(k === 'full' ? '手机存满了，腾出 ' + MB + ' MB 再来' : '网断了。下好的不会丢，接着下就行'); else if (was === 'down') A.toast('语音包没下完，下次接着来'); return; }
    if (k === 'bad') { has = false; caches.delete(BOX); A.toast('语音包坏了，要重新下一次', 4000); return; }
    A.toast('这台手机跑不动，先用键盘上的话筒说', 5000);
  }
  function load() { if (state) return; state = 'load'; worker().postMessage({ do: 'load' }); }
  function idle() { clearTimeout(rest); rest = setTimeout(function () { if (!Object.keys(jobs).length && !R) off(); }, 180000); }   // 三分钟没人说话就歇着，省内存
  function flush() { Object.keys(jobs).forEach(function (k) { var j = jobs[k]; if (!j.sent) { j.sent = true; worker().postMessage({ do: 'hear', id: +k, pcm: j.pcm }); } }); }
  function hear(list) {
    return new Promise(function (ok, bad) {
      var id = ++no, t = setTimeout(function () { if (jobs[id]) { delete jobs[id]; log('认了太久'); off(); bad('slow'); } }, 90000);
      jobs[id] = { pcm: list, ok: function (x) { clearTimeout(t); ok(x); }, no: function (x) { clearTimeout(t); bad(x); } };
      if (state === 'ready') flush(); else load();
    });
  }

  // ---------- 第一次：下载 ----------
  function ask(note) {
    var ing = state === 'down';
    A.openSheet('<div class="vo-s" id="voD">' + A.mascot(76) + '<h3>先让小管家听得懂话</h3><p>语音包约 ' + MB + ' MB，只下这一次<br>最好连着 Wi‑Fi</p><p class="vo-k">' + A.ic('lock', 17) + '声音只在这部手机里变成字，不会传出去</p>' +
      '<div class="vo-p" id="voP"' + (ing ? '' : ' hidden') + '><span class="track"><i></i></span><b></b></div>' + (note ? '<p class="vo-e">' + A.esc(note) + '</p>' : '') +
      '<div class="row2"><button class="btn btn-ghost big" id="voN">' + (ing ? '先停下' : '先不') + '</button><button class="btn btn-red big" id="voY">' + (ing ? '后台下着' : note ? '接着下' : '下载') + '</button></div></div>');
    $('voN').onclick = function () { if (state === 'down') { off(); mark(); } A.closeSheet(); };
    $('voY').onclick = function () { if (state === 'down') { A.closeSheet(); return; } off(); state = 'down'; pct = 0; worker().postMessage({ do: 'down' }); mark(); ask(); };
    paint();
  }
  function paint() {
    var t = Math.floor(pct * 100), p = $('voP'); if (p && state === 'down') { p.querySelector('i').style.width = Math.max(2, t) + '%'; p.querySelector('b').textContent = t + '%'; }
    var g = $('aiSend'); if (g && state === 'down') g.style.setProperty('--p', t + '%');
  }
  function mark() { var g = $('aiSend'); if (g) g.classList.toggle('dl', state === 'down'); paint(); }
  function drop() { off(); has = false; return caches.delete(BOX); }

  // ---------- 录 ----------
  function begin(o) {
    if (R) return; R = o; o.at = Date.now(); o.lv = []; o.live = false;
    try { o.cx = new (window.AudioContext || window.webkitAudioContext)(); if (o.cx.state === 'suspended') o.cx.resume(); } catch (e) { o.cx = null; }
    o.draw('open'); if (state !== 'ready') load();
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (st) {
      if (R !== o) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      o.st = st; var mr = o.mr = new MediaRecorder(st), bits = []; mr.ondataavailable = function (e) { if (e.data && e.data.size) bits.push(e.data); };
      mr.onstop = function () { free(o); if (o.drop) return; done(o, new Blob(bits, { type: mr.mimeType || 'audio/mp4' })); };
      mr.onerror = function () { cancel(); A.toast('录音断了，再说一遍'); };
      mr.start(); o.live = true; o.t0 = Date.now();
      try { o.an = o.cx.createAnalyser(); o.an.fftSize = 1024; o.cx.createMediaStreamSource(st).connect(o.an); } catch (e) { o.an = null; }
      o.draw('on'); beat(o); if (navigator.vibrate) navigator.vibrate(12);
    }, function (e) { if (R === o) { free(o); R = null; o.draw(''); } refused(e); });
  }
  function free(o) { cancelAnimationFrame(o.raf); if (o.st) o.st.getTracks().forEach(function (t) { t.stop(); }); if (o.cx && o.cx.close) { try { o.cx.close(); } catch (e) { /* 已经关了 */ } } o.cx = o.an = o.st = null; }
  function refused(e) {
    if (e && e.name === 'NotFoundError') { A.toast('没找到话筒'); return; }
    A.openSheet('<div class="vo-s">' + A.mascot(64) + '<h3>话筒没打开</h3><p>刚才点了「不允许」，或者以前点过。</p><ol><li><b>苹果</b>：手机设置 → Safari 浏览器 → 麦克风 → 允许</li><li><b>安卓</b>：长按随摊记图标 → 应用信息 → 权限 → 麦克风</li></ol><p>不想开也行：点输入框，用键盘上的话筒说。</p><button class="btn btn-red big wide" id="voK">知道了</button></div>');
    $('voK').onclick = A.closeSheet;
  }
  function beat(o) {
    var buf = o.an ? new Uint8Array(o.an.fftSize) : null, last = -1e9;
    (function f(now) {
      if (R !== o || !o.live) return; var s = (Date.now() - o.t0) / 1000;
      if (s >= MAX) { finish(); return; }
      if (now - last > 70) { last = now; var v = 0; if (buf) { o.an.getByteTimeDomainData(buf); for (var i = 0; i < buf.length; i++) v = Math.max(v, Math.abs(buf[i] - 128)); } o.lv.push(Math.min(1, v / 70)); if (o.lv.length > 26) o.lv.shift(); o.wave(o.lv, s); }
      o.raf = requestAnimationFrame(f);
    })(0);
  }
  function cancel() { var o = R; if (!o) return; o.drop = true; R = null; if (o.mr && o.mr.state !== 'inactive') o.mr.stop(); else free(o); o.live = false; o.draw(''); }
  function finish() {
    var o = R; if (!o) return; if (!o.live || Date.now() - o.t0 < 500) { cancel(); A.toast('太短了，说完再松开'); return; }
    o.live = false; o.sec = Math.max(1, Math.round((Date.now() - o.t0) / 1000)); o.draw('hear'); o.mr.stop();
  }
  function pcm(blob) {
    return blob.arrayBuffer().then(function (b) {
      var X = window.OfflineAudioContext || window.webkitOfflineAudioContext, cx; try { cx = new X(1, 1, 16000); } catch (e) { cx = new X(1, 1, 44100); }
      return new Promise(function (ok, bad) { var p = cx.decodeAudioData(b, ok, bad); if (p && p.then) p.then(ok, bad); });
    }).then(function (a) {
      var x = a.getChannelData(0).slice(), y; if (a.numberOfChannels > 1) { y = a.getChannelData(1); for (var i = 0; i < x.length; i++) x[i] = (x[i] + y[i]) / 2; }
      return P.resample(x, a.sampleRate, 16000);
    });
  }
  function done(o, blob) {
    function end(t) { if (R === o) R = null; o.draw(''); if (t) A.toast(t, 3200); }
    pcm(blob).then(function (x) {
      if (P.loud(x, 16000) < 0.006) { end('没听到声音，离话筒近一点'); return; }
      return hear(P.cuts(x, 16000, 20).map(function (c) { return x.slice(c[0], c[1]); })).then(function (t) {
        if (o.drop || R !== o) return; t = P.clean(t); if (!t) { end('没听清，再说一遍'); return; }
        end(); o.ok(t, o.sec);
      });
    }).then(null, function (e) { if (e !== 'off') log('认字 ' + (e && e.message || e)); end(o.drop ? '' : e === 'off' ? '' : '没听清，再说一遍'); });
  }

  // ---------- 话筒按钮 ----------
  var tap = function () {};   // 替她点一下话筒（首页那个红话筒用）
  /** b：按钮；on()：现在是不是话筒；ui：{ draw(状态), wave(高低, 秒) }；ok(字, 秒) */
  function bind(b, on, ui, ok) {
    var hold = null;
    function start() {
      if (!able()) { A.toast('这个浏览器录不了音。点输入框，用键盘上的话筒说', 5000); return false; }
      if (!has) { ask(); return false; }
      begin({ draw: ui.draw, wave: ui.wave, ok: ok, hold: true }); return true;
    }
    tap = function () { if (!R && start()) { R.hold = false; ui.draw('open'); } };
    b.addEventListener('contextmenu', function (e) { if (on()) e.preventDefault(); });
    b.addEventListener('pointerdown', function (e) {
      if (!on() || e.button) return; e.preventDefault(); hold = { y: e.clientY, t: Date.now(), up: false };
      if (R) { hold.end = true; return; }                       // 点过一下在录了：这一下是说完了
      if (!start()) { hold = null; return; } try { b.setPointerCapture(e.pointerId); } catch (x) { /* 抓不住也能用 */ }
    });
    b.addEventListener('pointermove', function (e) { if (!hold || hold.end || !R) return; var up = hold.y - e.clientY > 70; if (up !== hold.up) { hold.up = up; ui.draw(up ? 'up' : R.live ? 'on' : 'open'); } });
    function up(e) {
      var h = hold; hold = null; if (!h || !R) return;
      if (h.end) { finish(); return; } if (h.up && e.type === 'pointerup') { cancel(); return; }
      if (R.live && Date.now() - R.t0 > 450 && e.type === 'pointerup') { finish(); return; }
      R.hold = false; ui.draw(R.live ? 'on' : 'open');          // 轻点：继续录，再点一下才发
    }
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('click', function (e) { if (on() && e.detail === 0) { if (R) finish(); else tap(); } });   // 键盘、读屏
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden && R && R.live) cancel(); });
  check();
  window.Voice = { able: able, tap: function () { tap(); }, check: check, has: function () { return has; }, bind: bind, cancel: cancel, rest: function () { cancel(); if (state !== 'down') off(); }, drop: drop, ask: ask, MB: MB, busy: function () { return !!R; }, hold: function () { return !!(R && R.hold); }, mark: mark };
})();
