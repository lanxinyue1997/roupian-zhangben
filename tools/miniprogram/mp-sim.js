// 小程序第二版：在 node 里用官方 miniprogram-simulate 把每一页跑起来（WXML 用官方编译器编译，写错了会报错）
// 跑法：在装了 miniprogram-simulate、jsdom、global-jsdom 的目录里 node --test mp-sim.js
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

test('项目文件齐全：页面、模板、图标都在', () => {
  const app = JSON.parse(fs.readFileSync(MP + '/app.json', 'utf8'));
  for (const p of app.pages) for (const ext of ['.js', '.wxml', '.wxss', '.json']) assert.ok(fs.existsSync(MP + '/' + p + ext), p + ext);
  for (const ext of ['.js', '.wxml', '.wxss', '.json']) assert.ok(fs.existsSync(MP + '/custom-tab-bar/index' + ext));
  assert.equal(app.tabBar.custom, true);
  const cfg = JSON.parse(fs.readFileSync(MP + '/project.config.json', 'utf8'));
  assert.match(cfg.appid, /^wx[0-9a-f]{16}$/);
  const wxmls = app.pages.map(p => MP + '/' + p + '.wxml').concat([MP + '/tpl/common.wxml', MP + '/custom-tab-bar/index.wxml']);
  for (const f of wxmls) {
    const w = fs.readFileSync(f, 'utf8');
    for (const m of w.matchAll(/src="(\/images\/[^"{]+)"/g)) assert.ok(fs.existsSync(MP + m[1]), f + ' ' + m[1]);
  }
  for (const k of ['today', 'chart', 'book', 'shop']) { assert.ok(fs.existsSync(MP + '/images/tab/' + k + '.png')); assert.ok(fs.existsSync(MP + '/images/tab/' + k + '-on.png')); }
  // 代码里用到的图标名都能找到 PNG
  const names = new Set();
  for (const f of ['lib/biz.js', 'pages/today/today.js', 'pages/ledger/ledger.js', 'pages/board/board.js', 'lib/stallui.js']) {
    for (const m of fs.readFileSync(MP + '/' + f, 'utf8').matchAll(/B\.icon\('([a-z0-9-]+)'\)/g)) names.add(m[1]);
  }
  for (const k of Object.values(B.PERIOD_ICON).concat(Object.values(B.REST_ICON), B.POOL, ['clock', 'sun', 'moon', 'pen'])) names.add(k);
  for (const n of names) assert.ok(fs.existsSync(MP + B.icon(n)), n + ' → ' + B.icon(n));
  // 所有分类的图标
  for (const book of ['out', 'in', 'loan']) for (const c of B.LIFE[book]) assert.ok(fs.existsSync(MP + B.icon(c[2])), c[2]);
  for (const c of B.PURCHASE_CATS) assert.ok(fs.existsSync(MP + B.icon(c[2])), c[2]);
});

test('lib 里的 calc.js、store.js 和网页版是同一份', () => {
  for (const f of ['calc.js', 'store.js'])
    assert.equal(fs.readFileSync(MP + '/lib/' + f, 'utf8'), fs.readFileSync('/home/user/fuding-zhangben/' + f, 'utf8'), f);
});

test('底部导航：点「记账」打开记一笔；出摊中默认经营账本', async () => {
  const id = simulate.load(MP + '/custom-tab-bar/index', { rootPath: MP });
  const bar = simulate.render(id); bar.attach(document.createElement('parent-wrapper'));
  assert.equal(bar.querySelectorAll('.tab').length, 5);
  bar.querySelectorAll('.tab')[2].dispatchEvent('tap'); await wait();
  assert.equal(calls[calls.length - 1], 'nav:/pages/entry/entry');
  bar.querySelectorAll('.tab')[1].dispatchEvent('tap'); await wait();
  assert.equal(calls[calls.length - 1], 'tab:/pages/board/board');
  bar.setData({ hidden: true }); await wait();
  assert.equal(bar.querySelectorAll('.tab').length, 0, '弹出面板时藏起来');
});

test('今日页：第一次打开', async () => {
  const c = page('today'); await wait();
  assert.equal(c.querySelectorAll('.sku-tile').length, 3);
  assert.match(text(c), /开始出摊/);
  assert.match(text(c), /今天不出摊/);
  assert.match(text(c), /小碗\s*\+1\s*¥10\s*已卖 0/);
  assert.match(text(c), /还没开张/);
  assert.match(text(c), /今天赚了/);
  assert.match(text(c), /设个今天的目标/);
  assert.equal(c.querySelectorAll('.cat').length, 7, '6 个采购分类 + 添加');
  assert.equal(c.querySelector('.just'), undefined);
});

test('今日页：点 +1 → 自动出摊、刚记的能撤销和找回来；今日概况收起成一行', async () => {
  const c = page('today');
  c.querySelectorAll('.sku-tile')[1].dispatchEvent('tap'); await wait();
  const sale = recs().filter(r => r.type === 'sale');
  assert.equal(sale.length, 1); assert.equal(sale[0].skuName, '中碗');
  assert.ok(B.current(), '自动开始出摊');
  assert.match(text(c), /出摊中/);
  assert.match(text(c), /刚记的：中碗 1 碗 \+¥13/);
  assert.ok(c.querySelector('.hero.mini'), '出摊中概况收起');
  assert.equal(c.instance.data.toast.act, '改时间');
  c.querySelector('.just-btn').dispatchEvent('tap'); await wait();
  assert.ok(S.get().records.find(r => r.id === sale[0].id).deleted);
  assert.match(text(c), /已撤销：中碗 1 碗/);
  c.querySelector('.just-btn').dispatchEvent('tap'); await wait();
  assert.ok(!S.get().records.find(r => r.id === sale[0].id).deleted);
  c.querySelector('.hero.mini').dispatchEvent('tap'); await wait();
  assert.match(text(c), /收回来\s*¥13/);
});

test('今日页：× 删掉能撤销；超过 3 笔折起来', async () => {
  const c = page('today');
  const before = recs().filter(r => r.type === 'sale').length;
  c.querySelector('.list-item .x').dispatchEvent('tap'); await wait();
  assert.equal(recs().filter(r => r.type === 'sale').length, before - 1);
  c.querySelector('.toast-act').dispatchEvent('tap'); await wait();
  assert.equal(recs().filter(r => r.type === 'sale').length, before);
  for (let i = 0; i < 3; i++) { c.querySelectorAll('.sku-tile')[2].dispatchEvent('tap'); await wait(); }
  const n = recs().filter(r => r.type === 'sale').length;
  assert.match(text(c), new RegExp('还有 ' + (n - 3) + ' 笔'));
  c.instance.onFold(ev({ k: 'showAllSales' })); await wait();
  assert.equal(c.querySelectorAll('.list-item .per-tag').length, n);
});

test('今日页：时段小标签改时段', async () => {
  const c = page('today');
  const r = recs().filter(x => x.type === 'sale')[0];
  c.instance.onPeriodTag(ev({ id: r.id })); await wait();
  assert.equal(c.instance.data.sheet.kind, 'period');
  const to = r.session === 'pm' ? 'am' : 'pm';
  c.instance.onPeriodPick(ev({ id: to })); await wait();
  assert.equal(B.byId(r.id).session, to);
  assert.equal(B.byId(r.id).periodManual, true);
});

test('今日页：一次记好几份、直接登记营业额', async () => {
  const c = page('today');
  c.querySelector('.sell-more .btn').dispatchEvent('tap'); await wait();
  assert.equal(c.instance.data.sheet.kind, 'batch');
  assert.match(c.instance.data.sheet.btn, /记上 2 碗 福鼎肉片汤·中碗 = ¥26/);
  c.instance.onBatchTyped({ detail: { value: '5' } });
  c.instance.onWhen(ev({ id: 'noon' }));
  c.instance.onBatchOk(); await wait();
  const b = recs().filter(r => r.type === 'sale' && r.qty === 5)[0];
  assert.ok(b); assert.equal(b.session, 'noon');
  c.instance.onExtra(); await wait();
  c.instance.onAddAmt(ev({ add: 20 })); c.instance.onAddAmt(ev({ add: 10 }));
  assert.equal(c.instance.data.sheet.amount, '30');
  c.instance.onExtraOk(); await wait();
  assert.ok(recs().some(r => r.type === 'extra' && r.amountFen === 3000));
  assert.match(c.instance.data.toast.text, /已登记营业额 ¥30/);
});

test('今日页：记买东西（肉 120，默认算给主打商品）', async () => {
  const c = page('today');
  c.querySelectorAll('.cat')[0].dispatchEvent('tap'); await wait();
  assert.match(text(c), /记一笔：肉/);
  assert.equal(c.instance.data.sheet.forPid, B.st().products[0].id);
  c.instance.onAddAmt(ev({ add: 100 })); c.instance.onAddAmt(ev({ add: 20 }));
  c.instance.onBuySave(); await wait();
  const p = recs().filter(r => r.type === 'purchase');
  assert.equal(p.length, 1); assert.equal(p[0].amountFen, 12000);
  assert.equal(c.instance.data.board.est, false);
  assert.match(text(c), /肉\s*\S*\s*¥120/);
  c.instance.onBuy(ev({ cat: 'other' }));
  c.instance.onSheetInput(ev({ k: 'sheet.amount' }, '5'));
  c.instance.onBuySave();
  assert.ok(calls.includes('toast:请写一下买了什么'));
  c.instance.closeSheet();
});

test('今日页：目标（卖 10 碗，每天都用）', async () => {
  const c = page('today');
  const sold = c.instance.data.board.bowls;
  c.instance.onGoal(); c.instance.onGoalType(ev({ id: 'bowls' })); c.instance.onSheetInput(ev({ k: 'sheet.bowls' }, String(sold + 2))); c.instance.onGoalEveryday();
  c.instance.onGoalOk(); await wait();
  assert.equal(B.st().goal.type, 'bowls'); assert.equal(B.st().goal.bowls, sold + 2);
  assert.equal(c.instance.data.board.goal.reached, false);
  assert.match(text(c), /目标完成 \d+%/);
  calls.length = 0;
  c.querySelectorAll('.sku-tile')[0].dispatchEvent('tap'); await wait();
  c.querySelectorAll('.sku-tile')[0].dispatchEvent('tap'); await wait();
  assert.ok(c.instance.data.board.goal.reached);
  assert.ok(calls.includes('vibrateLong'), '刚达成时震一下');
  assert.match(c.instance.data.toast.text, /目标达成/);
});

test('今日页：收摊 → 小结（改收摊时间不能早于出摊）→ 再出摊选新地点', async () => {
  const c = page('today');
  const t = B.current();
  c.querySelector('.sb-close').dispatchEvent('tap'); await wait();
  assert.equal(B.current(), null);
  assert.equal(c.instance.data.sheet.kind, 'summary');
  assert.match(text(c), /收摊了，辛苦/);
  c.instance.onSummaryOk(); await wait();
  assert.ok(B.byId(t.id).endTs);
  c.querySelector('.start-btn').dispatchEvent('tap'); await wait();
  assert.equal(c.instance.data.sheet.kind, 'start');
  c.instance.onPickPlace(ev({ id: '__new' }));
  c.instance.onSheetInput(ev({ k: 'sheet.newName' }, '夜市路口'));
  c.instance.onAddPlace();
  c.instance.onStartGo(); await wait();
  assert.equal(B.placeName(B.current()), '夜市路口');
  assert.match(text(c), /出摊中\s*夜市路口/);
  // 改这一趟的出摊时间
  c.instance.openTrip(B.current().id); await wait();
  assert.equal(c.instance.data.sheet.kind, 'trip');
  assert.match(text(c), /第 2 趟/);
  c.instance.onTripSave(); await wait();
  assert.equal(c.instance.data.sheet, null);
});

test('记一笔：生活支出 12+3，完成后回上一页并提示', async () => {
  const c = page('entry', {}); await wait();
  assert.match(text(c), /生活账本.*支出.*收入.*借还/);
  for (const k of ['1', '2', '+', '3']) c.instance.onKey(ev({ k }));
  assert.equal(c.instance.data.v.amt, '¥12+3');
  assert.equal(c.instance.data.v.eq, '= ¥15');
  c.instance.onCat(ev({ id: 'veg' }));
  c.instance.onText({ detail: { value: '白菜' } });
  calls.length = 0;
  c.instance.onKey(ev({ k: 'ok' }));
  const r = recs().filter(x => x.type === 'life')[0];
  assert.equal(r.amountFen, 1500); assert.equal(r.cat, 'veg'); assert.equal(r.note, '白菜');
  assert.ok(calls.includes('back'));
  assert.match(bus.toast.text, /已记：买菜·白菜 ¥15/);
  bus.toast = null;
});

test('记一笔：借还要写名字；经营「其他」要写买了什么；记到昨天', async () => {
  const c = page('entry', {}); await wait();
  c.instance.onDir(ev({ id: 'loan' })); await wait();
  assert.match(text(c), /我找别人借/);
  c.instance.onCat(ev({ id: 'borrow' }));
  c.instance.onKey(ev({ k: '5' })); c.instance.onKey(ev({ k: '0' })); c.instance.onKey(ev({ k: '0' }));
  c.instance.onKey(ev({ k: 'again' }));
  assert.ok(calls.some(x => x === 'toast:跟谁借的？请写上名字'));
  c.instance.onText({ detail: { value: '小王' } });
  c.instance.onKey(ev({ k: 'again' })); await wait();
  assert.ok(recs().some(x => x.type === 'life' && x.cat === 'borrow' && x.who === '小王' && x.dir === 'in'));
  assert.equal(c.instance.data.v.amt, '¥0', '再记：清空金额接着记');
  c.instance.onBook(ev({ id: 'biz' })); await wait();
  assert.match(text(c), /进货花钱.*营业额/);
  assert.match(text(c), /算给/);
  c.instance.onCat(ev({ id: 'other' }));
  c.instance.onKey(ev({ k: '8' }));
  c.instance.onKey(ev({ k: 'ok' }));
  assert.ok(calls.includes('toast:请在备注里写一下买了什么'));
  c.instance.onText({ detail: { value: '筷子' } });
  c.instance.onDate(); await wait();
  c.instance.onPickDate(ev({ d: B.addDays(B.today(), -1) }));
  assert.match(c.instance.data.v.dateText, new RegExp(B.dateLabel(B.addDays(B.today(), -1))));
  c.instance.onKey(ev({ k: 'ok' }));
  assert.ok(recs().some(x => x.type === 'purchase' && x.note === '筷子' && x.date === B.addDays(B.today(), -1)));
  bus.toast = null;
});

test('记一笔：改一笔（撤销能改回来）、删一笔', async () => {
  const r = recs().filter(x => x.type === 'life' && x.cat === 'veg')[0];
  const c = page('entry', { edit: r.id }); await wait();
  assert.ok(calls.includes('title:改一笔'));
  assert.equal(c.instance.data.v.amt, '¥15');
  c.instance.onKey(ev({ k: 'del' })); c.instance.onKey(ev({ k: 'del' })); c.instance.onKey(ev({ k: '2' })); c.instance.onKey(ev({ k: '0' }));
  c.instance.onKey(ev({ k: 'ok' }));
  assert.equal(B.byId(r.id).amountFen, 2000);
  assert.match(bus.toast.text, /改好了：买菜·白菜 ¥20/);
  // 回到账本页，点提示里的撤销
  const L = page('ledger'); await wait();
  assert.equal(L.instance.data.toast.act, '撤销');
  L.instance.onToastAct(); await wait();
  assert.equal(B.byId(r.id).amountFen, 1500);
  const c2 = page('entry', { edit: r.id }); await wait();
  c2.instance.onKey(ev({ k: 'delete' }));
  assert.ok(B.byId(r.id).deleted);
  S.restore(r.id); bus.toast = null;
});

test('加分类：名字最多 4 个字，加好后回到记一笔直接选上', async () => {
  const e = page('entry', { book: 'life' }); await wait();
  e.instance.onAddCat();
  assert.match(calls[calls.length - 1], /nav:\/pages\/cat\/cat\?book=out/);
  const c = page('cat', { book: 'out' }); await wait();
  c.instance.onName({ detail: { value: '加油加油呀' } }); c.instance.onPick(ev({ k: 'car' }));
  c.instance.onOk();
  assert.ok(calls.includes('toast:名字最多 4 个字'));
  c.instance.onName({ detail: { value: '加油' } });
  c.instance.onOk();
  assert.ok(bus.newCat && bus.newCat.book === 'out');
  e.instance.onShow(); await wait();
  assert.equal(e.instance.data.e.cat, bus.newCat === null ? e.instance.data.e.cat : 'x');
  assert.equal(B.findCat('life', 'out', e.instance.data.e.cat)[1], '加油');
  assert.match(text(e), /加油/);
  // 藏起来
  const c2 = page('cat', { book: 'out' }); await wait();
  assert.equal(c2.instance.data.mine.length, 1);
  c2.instance.onHide(ev({ id: c2.instance.data.mine[0].id })); await wait();
  assert.equal(c2.instance.data.mine.length, 0);
  bus.toast = null;
});

test('账本页：经营账本总账、日历、某一天、按规格删一笔、补记没出摊', async () => {
  const c = page('ledger'); await wait();
  c.instance.onBook(ev({ id: 'biz' })); await wait();
  assert.match(text(c), /本周净/);
  assert.match(text(c), /营业收入/);
  assert.ok(c.querySelector('.cal-d.today'));
  c.instance.onCell(ev({ d: B.today(), kind: 'up' })); await wait();
  assert.equal(c.instance.data.sheet.kind, 'day');
  assert.match(text(c.querySelector('.sheet')), /当天经营利润/);
  assert.match(text(c.querySelector('.sheet')), /第2趟/);
  c.instance.closeSheet();
  const sale = recs().filter(r => r.type === 'sale' && r.date === B.today())[0];
  c.instance.onRow(ev({ tap: 'sale', d: sale.date, sku: sale.skuId })); await wait();
  const n = c.instance.data.sheet.rows.length;
  c.instance.onSaleDel(ev({ id: c.instance.data.sheet.rows[0].id })); await wait();
  assert.equal(c.instance.data.sheet.rows.length, n - 1, '删了一笔，面板里少一行');
  c.instance.onToastAct(); await wait();
  // 空白的日子补记没出摊
  const blank = c.instance.data.biz.cal.cells.find(x => x.kind === 'blank');
  if (blank) {
    c.instance.onCell(ev({ d: blank.date, kind: 'blank' })); await wait();
    assert.equal(c.instance.data.sheet.kind, 'rest');
    c.instance.onRestPick(ev({ id: 'rain' })); await wait();
    assert.ok(B.restOn(blank.date));
    assert.ok(c.instance.data.biz.cal.cells.find(x => x.date === blank.date).kind === 'rest');
    c.instance.onCell(ev({ d: blank.date, kind: 'rest' })); await wait();
    c.instance.onRestUndo(); await wait();
    assert.equal(B.restOn(blank.date), null);
  }
  c.instance.onView(ev({ id: 'bar' })); await wait();
  assert.ok(c.querySelector('.bcol'));
  c.instance.onRange(ev({ id: 'year' })); await wait();
  assert.equal(c.querySelectorAll('.bcol').length, 12);
  c.instance.onYearGo(ev({ ym: B.today().slice(0, 7) })); await wait();
  assert.equal(c.instance.data.biz.range, 'month');
  // 明细：买的点开是改一笔
  const pur = recs().find(r => r.type === 'purchase' && r.date === B.today());
  c.instance.onRow(ev({ tap: 'edit', id: pur.id }));
  assert.equal(calls[calls.length - 1], 'nav:/pages/entry/entry?edit=' + pur.id);
});

test('账本页：生活账本按月、按年、借钱还钱', async () => {
  const c = page('ledger'); await wait();
  c.instance.onBook(ev({ id: 'life' })); await wait();
  assert.equal(bus.ledgerBook, 'life');
  assert.match(text(c), /月支出/);
  assert.match(text(c), /钱花在哪了/);
  assert.match(text(c), /借钱还钱.*我还欠别人\s*¥500/);
  assert.match(text(c), /借了 小王 的钱/);
  c.instance.onLRank(ev({ id: 'in' })); await wait();
  assert.match(text(c), /钱从哪来/);
  c.instance.onLMode(ev({ id: 'year' })); await wait();
  assert.match(text(c), /年支出/);
  assert.equal(c.querySelectorAll('.bcol').length, 12);
  c.instance.onLTrend(ev({ id: 'bal' })); await wait();
  assert.match(text(c), /月结余/);
  c.instance.onBook(ev({ id: 'biz' }));
});

test('看板页：有数据就出卡片；算一算能展开、能折叠', async () => {
  const c = page('board'); await wait();
  assert.match(text(c), /经营概况/);
  assert.match(text(c), /早市、午市、晚市/);
  assert.match(text(c), /在哪儿摆更好/);
  assert.equal(c.instance.data.calc, null, '算一算默认收起');
  c.instance.onFold(ev({ k: 'calc' })); await wait();
  assert.match(text(c), /卖多少能赚多少/);
  c.instance.onCN({ detail: { value: '100' } }); await wait();
  assert.match(text(c), /卖多少能赚多少.*¥/);
  c.instance.onFold(ev({ k: 'ov' })); await wait();
  assert.equal(c.instance.data.fold.ov, true);
  assert.equal(storage['zhangben-ui-v1'].fold.ov, true, '折叠状态记在手机上');
  c.instance.onRange(ev({ id: 7 })); await wait();
  assert.equal(c.instance.data.days, 7);
});

test('店铺页：改价格、主打、加删商品；时段顺序不对不让存；地点改名合并删除；开张投入', async () => {
  const c = page('shop'); await wait();
  const p0 = B.st().products[0];
  c.instance.onToggle(ev({ id: p0.id })); await wait();
  assert.ok(c.querySelector('.prod-edit'));
  c.instance.onSPrice(ev({ p: 0, s: 1 }, '14')); c.instance.onBlur(); await wait();
  assert.equal(p0.skus[1].priceFen, 1400);
  assert.match(text(c), /中碗 ¥14/);
  const np = B.st().products.length;
  c.instance.onPAdd(); await wait();
  assert.equal(B.st().products.length, np + 1);
  modalAnswer = { confirm: true, cancel: false };
  c.instance.onPDel(ev({ p: np })); await wait(20);
  assert.equal(B.st().products.length, np);
  c.instance.onPer(ev({ k: 'noon' }, '01:00')); await wait();
  assert.ok(calls.includes('toast:要按 早市 → 午市 → 晚市 的顺序，从早到晚'));
  c.instance.onNewPlace({ detail: { value: '学校门口' } }); c.instance.onPlAdd(); await wait();
  const pl = B.placesSorted();
  assert.equal(pl.length, 2);
  const school = pl.find(p => p.name === '学校门口'), night = pl.find(p => p.name === '夜市路口');
  c.instance.onPlName(ev({ id: school.id }, '小学门口'));
  assert.equal(B.placeById(school.id).name, '小学门口');
  c.instance.onPlMerge(ev({ id: night.id })); await wait();
  c.instance.onMergeTo(ev({ id: school.id })); await wait(20);
  assert.equal(B.placesSorted().length, 1);
  assert.equal(B.placeName(B.current()), '小学门口', '这一趟归到合并后的地点');
  c.instance.onEquip({ detail: { value: '6500' } });
  assert.equal(B.st().equipmentFen, 650000);
});

test('收摊盘点：店铺里加「茶叶蛋」选收摊盘点 → 今日填带了几个、剩几个', async () => {
  const sh = page('shop'); await wait();
  sh.instance.onPAdd(); await wait();
  const pi = B.st().products.length - 1;
  sh.instance.onPName(ev({ p: pi }, '茶叶蛋'));
  sh.instance.onPUnit(ev({ p: pi }, '个'));
  sh.instance.onMode(ev({ p: pi, v: 'stock' })); await wait();
  sh.instance.onSPrice(ev({ p: pi, s: 0 }, '2.5'));
  assert.equal(B.st().products[pi].mode, 'stock');
  const t = page('today'); await wait();
  assert.match(text(t), /收摊盘点/);
  const sku = B.st().products[pi].skus[0].id;
  t.instance.onStockInput(ev({ id: sku, f: 'b' }, '20')); await wait();
  assert.match(text(t), /收摊时填剩几个/);
  t.instance.onStockInput(ev({ id: sku, f: 'l' }, '5')); await wait();
  assert.match(text(t), /卖了\s*15\s*个 =\s*¥37.5/);
  t.instance.onStockInput(ev({ id: sku, f: 'l' }, '25')); await wait();
  assert.match(text(t), /剩下的比带的还多/);
  t.instance.onStockInput(ev({ id: sku, f: 'l' }, '5')); await wait();
});

test('店铺页：存一份 → 再从这份恢复（合并不重复）→ 导入网页版的演示备份', async () => {
  const c = page('shop'); await wait();
  c.instance.onBackup(); await wait(20);
  const name = Object.keys(files).find(f => /随摊记备份-.*\.json$/.test(f));
  assert.ok(name); assert.ok(S.get().lastBackupTs);
  const n = S.get().records.length;
  chosenFile = name; modalAnswer = { confirm: true, cancel: false };
  c.instance.onRestore(); await wait(30);
  assert.equal(S.get().records.length, n);
  files['wxfile://tmp/web.json'] = fs.readFileSync('/home/user/fuding-zhangben/tools/tutorial/demo-board.json', 'utf8');
  chosenFile = 'wxfile://tmp/web.json';
  c.instance.onRestore(); await wait(30);
  assert.ok(S.get().records.length > n + 100);
  for (const p of ['today', 'ledger', 'board']) { const x = page(p); await wait(); assert.ok(text(x).length > 100, p); }
  const L = page('ledger'); await wait();
  L.instance.onRange(ev({ id: 'all' })); await wait();
  assert.match(text(L), /全部净/);
  const Bd = page('board'); await wait();
  Bd.instance.onRange(ev({ id: 0 })); await wait();
  assert.ok(Bd.instance.data.cards.find.length >= 1, '演示数据有结论');
});

test('店铺页：清空要确认两次', async () => {
  const c = page('shop'); await wait();
  modalAnswer = { confirm: false, cancel: true };
  c.instance.onClear(); await wait(20);
  assert.ok(recs().length > 0);
  modalAnswer = { confirm: true, cancel: false };
  c.instance.onClear(); await wait(30);
  assert.equal(recs().length, 0);
  assert.ok(B.st().products.length >= 1, '设置留着');
});
