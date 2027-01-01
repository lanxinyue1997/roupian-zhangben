/*
 * voice/worker.js —— 在手机里把声音变成字。声音不出手机。
 * 认字的程序和模型来自 sherpa-onnx（Apache-2.0，见 LICENSE.txt），压成 9 小份（p0…p8）：
 * 边下边存，断在哪儿就从哪儿接；下好的存在 yanji-ear-1，更新网页不会动它；
 * 随摊记和砚记同一个网址，存的名字一样，两边共用一份，下一次就够。
 */
'use strict';
var BOX = 'yanji-ear-1', TMP = 'yanji-ear-tmp', BIT = 200000, STALL = 15000, SHELF = '/yanji-ear-1/', N = 9, PART = 6000000, TOTAL = 53682629, WASM = 16553660, MODEL = 62666860;
var got = [], rec = null, mod = {};

function say(o) { postMessage(o); }
function size(i) { return i === N - 1 ? TOTAL - PART * (N - 1) : PART; }
function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

// ---------- 下载 ----------
// 每收到 0.2 MB 就存一小截（放在 yanji-ear-tmp），一份收齐了再拼起来放进 yanji-ear-1。
// 熄屏、断网、关掉网页都只丢最后这一小截，下次从断的地方接着要。
function shut(e) { return e && e.name === 'QuotaExceededError' ? { full: true, msg: String(e) } : e; }
function part(box, tmp, have, i) {
  var key = 'p' + i + '.bin', all = size(i), tries = 0;
  function bit(k) { return SHELF + 'p' + i + '-' + k; }
  function len(k) { return Math.min(BIT, all - k * BIT); }
  function join() {
    var out = new Uint8Array(all), n = Math.ceil(all / BIT), k = 0;
    return (function next() {
      if (k >= n) return box.put(SHELF + key, new Response(out)).catch(function (e) { throw shut(e); }).then(function () { for (var j = 0; j < n; j++) tmp.delete(bit(j)); });
      return tmp.match(bit(k)).then(function (r) { return r ? r.arrayBuffer() : new ArrayBuffer(0); }).then(function (b) {
        if (b.byteLength !== len(k)) { have[i][k] = false; throw new Error('少一截'); }
        out.set(new Uint8Array(b), k * BIT); k++; return next();
      });
    })();
  }
  function pull() {
    var k = 0; while (have[i][k]) k++;
    var from = Math.min(k * BIT, all); got[i] = from; tick(); if (from >= all) return join();
    var ac = new AbortController(), at = Date.now(), dog = setInterval(function () { if (Date.now() - at > STALL) ac.abort(); }, 1000);   // 熄过屏的连接常常不报错也不动，等一会儿就重连
    var buf = new Uint8Array(len(k)), n = 0, skip = 0;
    function eat(v) {
      if (skip) { var s = Math.min(skip, v.length); skip -= s; v = v.subarray(s); }
      if (!v.length) return null; if (k * BIT >= all) throw new Error('long');
      var t = Math.min(v.length, buf.length - n); buf.set(v.subarray(0, t), n); n += t; got[i] = k * BIT + n; tick();
      if (n < buf.length) return null;
      return tmp.put(bit(k), new Response(buf)).catch(function (e) { throw shut(e); }).then(function () { have[i][k] = true; k++; n = 0; tries = 0; buf = new Uint8Array(Math.max(0, len(k))); return eat(v.subarray(t)); });
    }
    return fetch(key, { cache: 'no-store', signal: ac.signal, headers: from ? { Range: 'bytes=' + from + '-' } : {} }).then(function (r) {
      if (!r.body || r.status !== 200 && r.status !== 206) throw new Error('http ' + r.status);
      if (r.status === 200) skip = from;   // 这台服务器不认「从中间开始」：前面收过的跳过去
      else { var m = /bytes (\d+)-/.exec(r.headers.get('Content-Range') || ''); if (m && +m[1] !== from) throw new Error('range'); }
      var rd = r.body.getReader();
      return (function next() { return rd.read().then(function (x) { at = Date.now(); if (x.done) { if (k * BIT < all) throw new Error('short'); return join(); } return Promise.resolve(eat(x.value)).then(next); }); })();
    }).then(function () { clearInterval(dog); }, function (e) { clearInterval(dog); ac.abort(); throw e; });
  }
  function go() { return pull().catch(function (e) { if (e && e.full || ++tries >= 6) throw e; return sleep(Math.min(8000, 600 * tries * tries)).then(go); }); }
  return go();
}
var last = 0;
function tick(now) { var t = Date.now(); if (!now && t - last < 120) return; last = t; say({ p: got.reduce(function (a, b) { return a + (b || 0); }, 0) / TOTAL }); }
function down() {
  return Promise.all([caches.open(BOX), caches.open(TMP)]).then(function (c) {
    return Promise.all([c[0].keys(), c[1].keys()]).then(function (ks) {
      var have = [], todo = [], i, k; for (i = 0; i < N; i++) { have.push([]); got[i] = 0; }
      ks[1].forEach(function (r) { var m = /p(\d)-(\d+)$/.exec(r.url); if (m && have[m[1]]) have[m[1]][+m[2]] = true; });
      ks[0].forEach(function (r) { var m = /p(\d)\.bin$/.exec(r.url); if (m && have[m[1]]) got[m[1]] = size(+m[1]); });
      for (i = 0; i < N; i++) if (!got[i]) { todo.push(i); k = 0; while (have[i][k]) k++; got[i] = Math.min(k * BIT, size(i)); }
      tick(true); function lane() { return todo.length ? part(c[0], c[1], have, todo.shift()).then(lane) : null; }
      return Promise.all([lane(), lane(), lane()]);
    });
  }).then(function () { return caches.delete(TMP); }).then(function () { tick(true); say({ down: true }); });
}

// ---------- 装好 ----------
function load() {
  return caches.open(BOX).then(function (box) {
    var i = 0, src = new ReadableStream({ pull: function (c) {
      if (i >= N) { c.close(); return; }
      return box.match(SHELF + 'p' + i++ + '.bin').then(function (r) { if (!r) throw new Error('bad: 少一份'); return r.arrayBuffer(); }).then(function (b) { c.enqueue(new Uint8Array(b)); });
    } });
    var rd = src.pipeThrough(new DecompressionStream('gzip')).getReader(), wasm = new Uint8Array(WASM), at = 0, rest = null, fd = null, put = 0;
    function write(u) { mod.FS.write(fd, u, 0, u.length, put); put += u.length; }
    function head() {   // 前一截是程序，后一截是模型
      return rd.read().then(function (x) {
        if (x.done) throw new Error('bad: 短了');
        var k = Math.min(x.value.length, WASM - at); wasm.set(x.value.subarray(0, k), at); at += k;
        if (at < WASM) return head(); rest = x.value.slice(k);
      });
    }
    function tail() { return rd.read().then(function (x) { if (x.done) { if (put !== MODEL) throw new Error('bad: 大小不对'); return; } write(x.value); return tail(); }); }
    return head().then(function () {
      importScripts('sherpa.js', 'asr.js');
      mod.wasmBinary = wasm.buffer; mod.locateFile = function (f) { return f; }; mod.print = mod.printErr = function () {};
      return Module(mod);
    }).then(function () {
      wasm = mod.wasmBinary = null; fd = mod.FS.open('/m.onnx', 'w+'); mod.FS.truncate('/m.onnx', MODEL); if (rest.length) write(rest); rest = null;
      return tail();
    }).then(function () { mod.FS.close(fd); return fetch('tokens.txt').then(function (r) { if (!r.ok) throw new Error('tokens ' + r.status); return r.arrayBuffer(); }); });
  }).then(function (t) {
    mod.FS.writeFile('/t.txt', new Uint8Array(t));
    rec = new OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { zipformerCtc: { model: '/m.onnx' }, tokens: '/t.txt', numThreads: 1, debug: 0, provider: 'cpu' }, decodingMethod: 'greedy_search' }, mod);
    mod.FS.unlink('/m.onnx'); say({ ready: true });
  });
}
function hear(list) {
  return list.map(function (pcm) { var s = rec.createStream(); s.acceptWaveform(16000, pcm); rec.decode(s); var t = rec.getResult(s).text; s.free(); return t; }).join('');
}

onmessage = function (e) {
  var d = e.data;
  if (d.do === 'down') down().catch(function (x) { say({ err: x && x.full ? 'full' : 'net', msg: String(x && (x.message || x.msg) || x) }); });
  else if (d.do === 'load') load().catch(function (x) { var m = String(x && x.message || x); say({ err: /^bad|gzip|incorrect|compress|decod|invalid|corrupt|unexpected/i.test(m) ? 'bad' : 'load', msg: m }); });
  else if (d.do === 'hear') { try { say({ text: hear(d.pcm), id: d.id }); } catch (x) { say({ err: 'hear', msg: String(x && x.message || x) }); } }
};
