// 小程序第一版：在 node 里用官方 miniprogram-simulate 把页面跑起来（WXML 用官方编译器编译，写错了会报错）
require('global-jsdom/register');
global.CustomEvent = window.CustomEvent; global.Event = window.Event; // node 自带的同名类会挡住 jsdom 的
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const MP = '/home/user/fuding-zhangben/miniprogram';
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
  navigateTo: o => calls.push('nav:' + o.url),
  switchTab: o => calls.push('tab:' + o.url),
  navigateBack: () => calls.push('back'),
  pageScrollTo: () => {},
  vibrateLong: () => calls.push('vibrateLong'),
  setNavigationBarTitle: o => calls.push('title:' + o.title),
  env: { USER_DATA_PATH: 'wxfile://usr' }
};
const simulate = require('miniprogram-simulate');
const S = require(MP + '/lib/store.js').Store;
const B = require(MP + '/lib/biz.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms || 10));

S.load();

function page(name, q) {
  const id = simulate.load(path.join(MP, 'pages', name, name), { rootPath: MP });
  const comp = simulate.render(id);
  comp.attach(document.createElement('parent-wrapper'));
  if (comp.instance.onLoad) comp.instance.onLoad(q || {});
  if (comp.instance.onShow) comp.instance.onShow();
  return comp;
}
const text = c => c.dom.textContent.replace(/\s+/g, ' ');
const recs = () => S.get().records.filter(r => !r.deleted);

const bus = require(MP + '/lib/bus.js');
const ev = (dataset, value) => ({ currentTarget: { dataset: dataset || {} }, detail: { value: value } });
let appDef; global.App = d => { appDef = d; };
require(MP + '/app.js');

test('新用户：货架是空的 → 首页提示添加 → 店铺新建商品 → 首页出现 +1', async () => {
  assert.equal(wx.getStorageSync('fuding-zhangben-v1'), '');
  appDef.onLaunch();
  assert.equal(S.get().settings.products.length, 0);
  assert.equal(S.get().settings.mainSkuId, null);
  assert.ok(wx.getStorageSync('fuding-zhangben-v1'), '空货架已经存下来');

  let t = page('today');
  assert.match(text(t), /点击添加销售商品/);
  assert.doesNotMatch(text(t), /福鼎/);
  assert.doesNotMatch(text(t), /一次记好几份/);
  assert.match(text(t), /直接登记营业额/);
  t.instance.onPrices(); t.instance.onExtra && t.instance.closeSheet && t.instance.closeSheet();

  // 其他页面空货架也不出错
  for (const n of ['board', 'ledger', 'entry']) { const c = page(n, n === 'entry' ? { book: 'biz' } : {}); assert.ok(text(c).length > 10, n); }
  const bd = page('board'); if (bd.instance.onCalcToggle) bd.instance.onCalcToggle();

  t.instance.onAddProd();
  assert.ok(calls.includes('tab:/pages/shop/shop'));
  const sh = page('shop');
  assert.equal(bus.addProd, false);
  assert.equal(S.get().settings.products.length, 1);
  const p = S.get().settings.products[0];
  assert.equal(sh.data.open, p.id, '新商品是展开的');
  assert.equal(p.name, '');
  sh.instance.onPName(ev({ p: 0 }, '烧饼'));
  sh.instance.onSPrice(ev({ p: 0, s: 0 }, '5'));
  sh.instance.onBlur();
  assert.equal(S.get().settings.mainSkuId, p.skus[0].id, '第一个商品自动当主打');
  assert.equal(sh.data.focus, false);

  t = page('today');
  assert.doesNotMatch(text(t), /点击添加销售商品/);
  assert.match(text(t), /烧饼/);
  t.instance.onSell({ currentTarget: { dataset: { sku: p.skus[0].id } } });
  await wait(20);
  assert.equal(recs().filter(r => r.type === 'sale').length, 1);

  // 名字没填就离开 → 叫“新商品”；最后一个商品也能删
  const sh2 = page('shop'); sh2.instance.onPAdd(); sh2.instance.onHide();
  assert.equal(S.get().settings.products[1].name, '新商品');
  sh2.instance.onPDel(ev({ p: 1 })); await wait(5);
  sh2.instance.onPDel(ev({ p: 0 })); await wait(5);
  assert.equal(S.get().settings.products.length, 0);
  assert.match(text(page('today')), /点击添加销售商品/);
  assert.match(text(page('shop')), /货架还是空的/);
});
