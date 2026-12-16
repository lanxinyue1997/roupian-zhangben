// 把网页版的图标画成小程序用的 PNG（小程序的 <image> 放 PNG 最稳）。
// 用法：node tools/miniprogram/make-icons.js     产物在 miniprogram/images/ 里
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const R = path.resolve(__dirname, '../..');
const I = require(R + '/icons.js').Icons;
const CI = require(R + '/cicons.js');
const OUT = R + '/miniprogram/images/';
fs.mkdirSync(OUT + 'cat', { recursive: true }); fs.mkdirSync(OUT + 'ui', { recursive: true }); fs.mkdirSync(OUT + 'tab', { recursive: true });

// 线条图标：[名字, 颜色, 输出文件名]
const RED = '#c8302a', MUTED = '#69584e', WHITE = '#ffffff', DEEP = '#9e211c', INK = '#2b1d16';
const UI = [
  ['undo', DEEP, 'undo'], ['x', MUTED, 'x'], ['gear', MUTED, 'gear'], ['plus', WHITE, 'plus-w'], ['plus', MUTED, 'plus'],
  ['go', WHITE, 'go-w'], ['stop', RED, 'stop'], ['pin', RED, 'pin'], ['clock', MUTED, 'clock'], ['stack', INK, 'stack'],
  ['stack', MUTED, 'stack-m'], ['pen', MUTED, 'pen'], ['save', MUTED, 'save'], ['save', WHITE, 'save-w'], ['down', MUTED, 'down'], ['cart', INK, 'cart'], ['edit', RED, 'edit'],
  // 第二版：时段、没出摊的原因、卡片标题、键盘、加减
  ['sunrise', MUTED, 'sunrise'], ['sun', MUTED, 'sun'], ['moon', MUTED, 'moon'],
  ['umbrella', MUTED, 'r-umbrella'], ['wrench', MUTED, 'r-wrench'], ['med', MUTED, 'r-med'], ['house', MUTED, 'r-house'], ['bed', MUTED, 'r-bed'], ['dots', MUTED, 'r-dots'],
  ['flag', INK, 'flag'], ['cal', MUTED, 'cal'], ['del', INK, 'del'], ['calc', INK, 'calc'], ['store', INK, 'store'], ['chart', INK, 'chart'],
  ['target', INK, 'target'], ['tag', INK, 'tag'], ['egg', INK, 'egg'], ['soup', INK, 'soup'], ['clock', INK, 'clock-i'], ['pin', INK, 'pin-i'],
  ['cal', INK, 'cal-i'], ['umbrella', INK, 'umbrella-i'], ['save', INK, 'save-i'], ['minus', INK, 'minus'], ['plus', INK, 'plus-i'], ['plus', RED, 'plus-r'],
  ['edit', MUTED, 'edit-m'], ['x', WHITE, 'x-w'], ['go', RED, 'go-r']
];
const TAB = [['today', 'today'], ['shop', 'shop'], ['chart', 'chart'], ['book', 'book']];
// 底部中间的「记账」：红圆里一个白色加号（在 custom-tab-bar 里用）

(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  async function shot(svg, size, file) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent('<html><body style="margin:0;background:transparent">' + svg + '</body></html>');
    await p.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }
  for (const k of Object.keys(CI.C)) await shot(CI.cat(k, 96).replace('class="cic"', 'style="display:block"'), 96, OUT + 'cat/' + k + '.png');
  for (const [n, c, f] of UI) await shot(I.svg(n, 48, 2.2).replace('class="ic"', 'style="display:block;color:' + c + '"'), 48, OUT + 'ui/' + f + '.png');
  for (const [n, f] of TAB) {
    await shot(I.svg(n, 81, 1.9).replace('class="ic"', 'style="display:block;color:' + MUTED + '"'), 81, OUT + 'tab/' + f + '.png');
    await shot(I.svg(n, 81, 2.2).replace('class="ic"', 'style="display:block;color:' + RED + '"'), 81, OUT + 'tab/' + f + '-on.png');
  }
  await shot(I.mascot(168).replace('class="mascot"', 'style="display:block"'), 168, OUT + 'mascot.png');
  await b.close();
  console.log('ok', fs.readdirSync(OUT + 'cat').length, 'cat icons');
})();
