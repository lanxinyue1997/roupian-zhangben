/*
 * sw.js —— 离线小管家
 * 第一次打开时，把页面文件存一份在手机里；之后没网也能从手机里直接打开。
 * 每次更新代码，把下面的版本号 +1，手机才会换成新版本。
 */
var VERSION = 'zhangben-v21';
var FILES = [
  './', './index.html', './style.css', './calc.js', './store.js', './icons.js', './cicons.js', './stall.js', './board.js', './app.js', './ledger.js', './life.js', './ai-core.js', './ai.js', './manifest.json',
  './icons/suitanji-180.png', './icons/suitanji-192.png', './icons/suitanji-512.png',
  './fonts/barlow-500.woff2', './fonts/barlow-600.woff2', './fonts/barlow-700.woff2'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }));
  self.clients.claim();
});

// 有网：用最新的，顺便更新手机里的那份；没网：用手机里存的那份
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(VERSION).then(function (c) { c.put(e.request, copy); });
      return res;
    }).catch(function () {
      return caches.match(e.request, { ignoreSearch: true });
    })
  );
});
