/*
 * voice/worker.js —— 在手机里把声音变成字。声音不出手机。
 * 认字的程序和模型来自 sherpa-onnx（Apache-2.0，见 LICENSE.txt），压成 9 小份（p0…p8）：
 * 下载断了，下次从断的那份接着来；下好的存在 yanji-ear-1，更新网页不会动它；
 * 随摊记和砚记同一个网址，存的名字一样，两边共用一份，下一次就够。
 */
'use strict';
var BOX = 'yanji-ear-1', SHELF = '/yanji-ear-1/', N = 9, PART = 6000000, TOTAL = 53682629, WASM = 16553660, MODEL = 62666860;
var got = [], rec = null, mod = {};

function say(o) { postMessage(o); }
function size(i) { return i === N - 1 ? TOTAL - PART * (N - 1) : PART; }
function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

// ---------- 下载 ----------
function part(box, i) {
  var key = 'p' + i + '.bin', slot = SHELF + key, tries = 0;
  function go() {
    got[i] = 0;
    return fetch(key, { cache: 'no-store' }).then(function (r) {
      if (!r.ok || !r.body) throw new Error('http ' + r.status);
      var all = new Uint8Array(size(i)), rd = r.body.getReader();
      return (function next() {
        return rd.read().then(function (x) {
          if (x.done) { if (got[i] !== all.length) throw new Error('short'); return box.put(slot, new Response(all)).catch(function (e) { throw { full: true, msg: String(e) }; }); }
          if (got[i] + x.value.length > all.length) throw new Error('long');
          all.set(x.value, got[i]); got[i] += x.value.length; tick(); return next();
        });
      })();
    }).catch(function (e) { if (e && e.full || ++tries >= 4) throw e; return sleep(800 * tries * tries).then(go); });
  }
  return box.match(slot).then(function (hit) { if (hit) { got[i] = size(i); tick(); return; } return go(); });
}
var last = 0;
function tick(now) { var t = Date.now(); if (!now && t - last < 120) return; last = t; say({ p: got.reduce(function (a, b) { return a + (b || 0); }, 0) / TOTAL }); }
function down() {
  return caches.open(BOX).then(function (box) {
    var i = 0; function lane() { return i < N ? part(box, i++).then(lane) : null; }
    return Promise.all([lane(), lane(), lane()]);
  }).then(function () { tick(true); say({ down: true }); });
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
