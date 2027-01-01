/*
 * sw.js —— 离线小管家
 * 第一次打开时，把页面文件存一份在手机里；之后打开都直接用手机里这份，没网、网慢也能马上打开。
 * 每次更新代码，把下面的版本号 +1：手机在后台下好新版以后，页面底部会提示「有新版本了」，点「刷新」才换上。
 */
var VERSION = 'zhangben-v30';
var FILES = [
  './', './index.html', './style.css', './calc.js', './store.js', './check.js', './icons.js', './cicons.js', './stall.js', './board.js', './app.js', './ledger.js', './life.js', './tidy.js', './speech.js', './voice.js', './voice/worker.js', './voice/sherpa.js', './voice/asr.js', './voice/tokens.txt', './ai-core.js', './ai.js', './manifest.json',
  './icons/suitanji-180.png', './icons/suitanji-192.png', './icons/suitanji-512.png',
  './fonts/barlow-500.woff2', './fonts/barlow-600.woff2', './fonts/barlow-700.woff2', './fonts/marker.woff2'
];

// 下载新版：绕开浏览器自己的缓存，保证存进来的每个文件都是同一个版本
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return c.addAll(FILES.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }));
  // 不马上接管：等页面说「可以换了」（用户点了刷新，或者页面本来就是新版）
});

// 换上新版后，删掉自己以前的旧版本。只删自己的（zhangben- 开头）：同一个网址下还有别的小网页，它们的离线文件不能碰
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k.indexOf('zhangben-') === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// 页面发来的话：'skip' = 换上新版；'version' = 问这一份是哪个版本
self.addEventListener('message', function (e) {
  if (e.data === 'skip') self.skipWaiting();
  else if (e.data === 'version' && e.ports && e.ports[0]) e.ports[0].postMessage(VERSION);
});

// 先用手机里存的这份（打开快、没网也行）；存的没有，再上网拿，拿到了顺便存起来
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;   // AI 这类别家的网址不管
  if (/\/voice\/p\d\.bin$/.test(new URL(req.url).pathname)) return;   // 语音包（54 MB）voice/worker.js 自己存在 yanji-ear-1，和砚记共用，这里别再存一份
  e.respondWith(caches.open(VERSION).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') c.put(req, res.clone());
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (old) { return old || Response.error(); });
      });
    });
  }));
});
