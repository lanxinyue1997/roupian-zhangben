// 小程序第一版：在 node 里用官方 miniprogram-simulate 把页面跑起来（WXML 用官方编译器编译，写错了会报错）
require('global-jsdom/register');
global.CustomEvent = window.CustomEvent; global.Event = window.Event; // node 自带的同名类会挡住 jsdom 的
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const ROOT = require('path').join(__dirname, '..', '..');
const MP = ROOT + '/miniprogram'; // 依赖: npm i miniprogram-simulate jsdom global-jsdom
// 页面里的 30 秒刷新计时器不让测试进程卡住退不出去
const _si = global.setInterval;
global.setInterval = (...a) => { const t = _si(...a); if (t && t.unref) t.unref(); return t; };

// ---------- 假的 wx ----------
const storage = {}, files = {}, calls = [];
let modalAnswer = { confirm: true, cancel: false }, sheetIndex = 0, chosenFile = null;
global.wx = {
  getStorageSync: k => storage[k] === undefined ? '' : storage[k],
  setStorageSync: (k, v) => { storage[k] = v; },
  vibrateShort: () => calls.push('vibrate'),
  showToast: o => calls.push('toast:' + o.title),
  showModal: o => { calls.push('modal:' + o.title + '|' + (o.content || '')); setTimeout(() => o.success && o.success(modalAnswer), 0); },
  showActionSheet: o => { calls.push('sheet:' + o.itemList.join(',')); setTimeout(() => o.success && o.success({ tapIndex: sheetIndex }), 0); },
  getFileSystemManager: () => ({
    writeFileSync: (p, t) => { files[p] = t; },
    readFileSync: p => { if (!(p in files)) throw new Error('no file'); return files[p]; }
  }),
  shareFileMessage: o => { calls.push('share:' + o.fileName); setTimeout(() => o.success && o.success(), 0); },
  chooseMessageFile: o => setTimeout(() => o.success({ tempFiles: [{ path: chosenFile }] }), 0),
  env: { USER_DATA_PATH: 'wxfile://usr' }
};
const simulate = require('miniprogram-simulate');
const S = require(MP + '/lib/store.js').Store;
const B = require(MP + '/lib/biz.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms || 10));

S.load();

function page(name) {
  const id = simulate.load(path.join(MP, 'pages', name, name), { rootPath: MP });
  const comp = simulate.render(id);
  comp.attach(document.createElement('parent-wrapper'));
  if (comp.instance.onLoad) comp.instance.onLoad({});
  comp.instance.onShow();
  return comp;
}
const text = c => c.dom.textContent.replace(/\s+/g, ' ');
const recs = () => S.get().records.filter(r => !r.deleted);

test('项目文件齐全，app.json 里的页面和图标都在', () => {
  const app = JSON.parse(fs.readFileSync(MP + '/app.json', 'utf8'));
  for (const p of app.pages) for (const ext of ['.js', '.wxml', '.wxss', '.json']) assert.ok(fs.existsSync(MP + '/' + p + ext), p + ext);
  for (const t of app.tabBar.list) { assert.ok(fs.existsSync(MP + '/' + t.iconPath)); assert.ok(fs.existsSync(MP + '/' + t.selectedIconPath)); }
  const cfg = JSON.parse(fs.readFileSync(MP + '/project.config.json', 'utf8'));
  assert.match(cfg.appid, /^wx[0-9a-f]{16}$/);
  // 页面里用到的图片都存在
  for (const p of app.pages) {
    const w = fs.readFileSync(MP + '/' + p + '.wxml', 'utf8');
    for (const m of w.matchAll(/src="(\/images\/[^"{]+)"/g)) assert.ok(fs.existsSync(MP + m[1]), m[1]);
  }
  // 所有商品图标、采购图标、自己加分类用的图标都有 PNG
  for (const k of ['small', 'medium', 'large', 'bun', 'egg', 'cup', 'cake', 'tag', 'meat', 'noodles', 'gas', 'spice', 'box', 'more'])
    assert.ok(fs.existsSync(MP + '/images/cat/' + k + '.png'), k);
  for (const k of require(ROOT + '/cicons.js').POOL) assert.ok(fs.existsSync(MP + '/images/cat/' + k + '.png'), k);
});

test('lib 里的 calc.js、store.js 和网页版是同一份', () => {
  for (const f of ['calc.js', 'store.js'])
    assert.equal(fs.readFileSync(MP + '/lib/' + f, 'utf8'), fs.readFileSync('' + require('path').join(__dirname, '..', '..') + '/' + f, 'utf8'), f);
});

test('今日页：第一次打开，默认三种碗，没出摊', async () => {
  const c = page('today');
  await wait();
  assert.equal(c.querySelectorAll('.sku-tile').length, 3);
  assert.match(text(c), /开始出摊/);
  assert.match(text(c), /小碗.*\+1.*¥10.*已卖 0/);
  assert.match(text(c), /还没开张/);
  assert.match(text(c), /今天赚了/);
  assert.equal(c.querySelectorAll('.cat').length, 6);
  assert.equal(c.querySelector('.just'), undefined);
});

test('今日页：点 +1 → 自动出摊、记一笔、刚记的能撤销和找回来', async () => {
  const c = page('today');
  const tiles = c.querySelectorAll('.sku-tile');
  tiles[1].dispatchEvent('tap'); await wait();
  const sale = recs().filter(r => r.type === 'sale');
  assert.equal(sale.length, 1);
  assert.equal(sale[0].skuName, '中碗');
  assert.equal(sale[0].priceFen, 1300);
  assert.ok(B.current(), '自动开始出摊');
  assert.equal(sale[0].trip, B.current().id);
  assert.ok(calls.includes('vibrate'));
  assert.match(text(c), /出摊中/);
  assert.match(text(c), /刚记的：中碗 1 碗 \+¥13/);
  assert.match(text(c), /中碗.*已卖 1/);
  assert.match(text(c), /今天卖的\s*共 1 笔/);
  assert.match(text(c), /收回来\s*¥13/);
  assert.match(c.instance.data.toast.text, /已自动开始出摊/);
  c.querySelector('.just-btn').dispatchEvent('tap'); await wait();
  assert.ok(S.get().records.find(r => r.id === sale[0].id).deleted, '撤销删掉了');
  assert.match(text(c), /已撤销：中碗 1 碗/);
  assert.match(text(c), /中碗.*已卖 0/);
  c.querySelector('.just-btn').dispatchEvent('tap'); await wait();
  assert.ok(!S.get().records.find(r => r.id === sale[0].id).deleted, '找回来了');
  tiles[0].dispatchEvent('tap'); await wait();
  assert.match(text(c), /刚记的：小碗 1 碗/);
});

test('今日页：今天卖的点 × 删掉，提示里能撤销', async () => {
  const c = page('today');
  const before = recs().filter(r => r.type === 'sale').length;
  c.querySelector('.list-item .x').dispatchEvent('tap'); await wait();
  assert.equal(recs().filter(r => r.type === 'sale').length, before - 1);
  assert.equal(c.instance.data.toast.act, '撤销');
  c.querySelector('.toast-act').dispatchEvent('tap'); await wait();
  assert.equal(recs().filter(r => r.type === 'sale').length, before);
});

test('今日页：超过 3 笔折起来', async () => {
  const c = page('today');
  for (let i = 0; i < 3; i++) { c.querySelectorAll('.sku-tile')[2].dispatchEvent('tap'); await wait(); }
  assert.equal(c.querySelectorAll('.list-item .per-tag').length, 3);
  const n = recs().filter(r => r.type === 'sale').length;
  assert.ok(n > 3);
  assert.match(text(c), new RegExp('还有 ' + (n - 3) + ' 笔'));
  c.querySelector('.fold').dispatchEvent('tap'); await wait();
  assert.equal(c.querySelectorAll('.list-item .per-tag').length, n);
});

test('今日页：记买东西（肉 120，默认算给主打商品），花出去变成真实数字', async () => {
  const c = page('today');
  c.querySelectorAll('.cat')[0].dispatchEvent('tap'); await wait();
  assert.match(text(c), /记一笔：肉/);
  assert.equal(c.instance.data.sheet.forPid, B.st().products[0].id);
  c.instance.onAmount({ detail: { value: '' } });
  c.querySelectorAll('.chip')[3].dispatchEvent('tap'); await wait();   // +100
  c.querySelectorAll('.chip')[1].dispatchEvent('tap'); await wait();   // +20
  assert.equal(c.instance.data.sheet.amount, '120');
  c.querySelector('.btn.red').dispatchEvent('tap'); await wait();
  const p = recs().filter(r => r.type === 'purchase');
  assert.equal(p.length, 1); assert.equal(p[0].amountFen, 12000); assert.equal(p[0].category, 'meat');
  assert.equal(c.instance.data.sheet, null);
  assert.match(text(c), /肉 ¥120/);
  assert.equal(c.instance.data.hero.est, false);
  assert.match(text(c), /今天暂时亏/);
  // 其他：不写买了什么不让记
  c.querySelectorAll('.cat')[5].dispatchEvent('tap'); await wait();
  c.instance.onAmount({ detail: { value: '5' } });
  c.querySelector('.btn.red').dispatchEvent('tap'); await wait();
  assert.ok(calls.includes('toast:写一下买了什么'));
  c.querySelector('.btn.ghost').dispatchEvent('tap'); await wait();
  assert.equal(c.instance.data.sheet, null);
});

test('今日页：收摊 → 小结', async () => {
  const c = page('today');
  modalAnswer = { confirm: true, cancel: false };
  c.querySelector('.sb-close').dispatchEvent('tap'); await wait(30);
  assert.equal(B.current(), null);
  assert.ok(calls.some(x => /^modal:这一趟辛苦了\|摆了 .*收回来 ¥/s.test(x)), calls.filter(x => x.startsWith('modal')).join('\n'));
  assert.match(text(c), /开始出摊/);
});

test('今日页：开始出摊 → 新加地点', async () => {
  const c = page('today');
  sheetIndex = 0;   // 还没有地点：第 0 项就是「新加一个地点」
  wx.showModal = o => { calls.push('modal:' + o.title); setTimeout(() => o.success({ confirm: true, content: '夜市路口' }), 0); };
  c.querySelector('.start-btn').dispatchEvent('tap'); await wait(40);
  assert.ok(B.current());
  assert.equal(B.placeName(B.current()), '夜市路口');
  assert.match(text(c), /出摊中\s*·\s*夜市路口/);
});

test('店铺页：改单价', async () => {
  const c = page('shop');
  assert.equal(c.querySelectorAll('.price-row').length, 3);
  const id = B.st().products[0].skus[1].id;
  c.instance.onPrice({ currentTarget: { dataset: { sku: id } }, detail: { value: '14' } });
  c.querySelector('.save').dispatchEvent('tap'); await wait();
  assert.equal(B.st().products[0].skus[1].priceFen, 1400);
  c.instance.onPrice({ currentTarget: { dataset: { sku: id } }, detail: { value: '0' } });
  c.querySelector('.save').dispatchEvent('tap'); await wait();
  assert.equal(B.st().products[0].skus[1].priceFen, 1400, '0 元不让存');
});

test('店铺页：存一份 → 再从这份恢复（合并不重复）', async () => {
  const c = page('shop');
  c.querySelectorAll('.btn.red')[1].dispatchEvent('tap'); await wait(20);
  const name = Object.keys(files).find(f => /随摊记备份-.*\.json$/.test(f));
  assert.ok(name, '备份文件写出来了');
  assert.ok(S.get().lastBackupTs, '记下了备份时间');
  const n = S.get().records.length;
  chosenFile = name;
  wx.showModal = o => setTimeout(() => o.success({ confirm: true, cancel: false }), 0);
  c.querySelector('.btn.ghost').dispatchEvent('tap'); await wait(30);
  assert.equal(S.get().records.length, n, '合并同一份，不多不少');
});

test('店铺页：导入网页版的演示备份（数据格式两边一样）', async () => {
  const c = page('shop');
  files['wxfile://tmp/web.json'] = fs.readFileSync(ROOT + '/tools/tutorial/demo-board.json', 'utf8');
  chosenFile = 'wxfile://tmp/web.json';
  wx.showModal = o => setTimeout(() => o.success({ confirm: true, cancel: false }), 0);
  const before = S.get().records.length;
  c.querySelector('.btn.ghost').dispatchEvent('tap'); await wait(30);
  assert.ok(S.get().records.length > before + 100, '网页版的账加进来了 ' + (S.get().records.length - before));
  const t = page('today'); await wait();
  assert.ok(t.querySelectorAll('.sku-tile').length >= 3);
});
