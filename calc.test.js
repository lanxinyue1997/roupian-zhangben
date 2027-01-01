/*
 * calc.test.js —— 验证算钱公式算得对
 * 运行方法：在这个文件夹里执行  node --test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./calc.js');

test('元转分：避免小数误差', () => {
  assert.equal(C.toFen('13'), 1300);
  assert.equal(C.toFen('13.5'), 1350);
  assert.equal(C.toFen('0.1'), 10);
  assert.equal(C.toFen('1.005'), 101);   // 直接 1.005*100 会得到 100.4999…
  assert.equal(C.toFen(0.29), 29);       // 直接 0.29*100 会得到 28.999…
  assert.equal(C.toFen(''), 0);
  assert.ok(Number.isNaN(C.toFen('abc')));
  // 0.1 + 0.2 用分算正好是 0.3
  assert.equal(C.toFen('0.1') + C.toFen('0.2'), C.toFen('0.3'));
});

test('分转元显示', () => {
  assert.equal(C.fmt(1300), '13');
  assert.equal(C.fmt(1350), '13.5');
  assert.equal(C.fmt(1305), '13.05');
  assert.equal(C.fmt(-205), '-2.05');
  assert.equal(C.fmt(0), '0');
});

// ---------- 一天的汇总与首页进度 ----------

const settings = {
  products: [
    { id: 'p1', name: '肉片汤', mode: 'sell', skus: [
      { id: 's_m', name: '中碗', priceFen: 1300, costMode: 'direct', costFen: 600 },
      { id: 's_b', name: '大碗', priceFen: 1600, costMode: 'direct', costFen: 800 }
    ] },
    { id: 'p2', name: '茶叶蛋', mode: 'stock', skus: [
      { id: 's_egg', name: '默认', priceFen: 250, costMode: 'direct', costFen: 80 }
    ] }
  ],
  mainSkuId: 's_m',
  fixed: { am: { gasFen: 2000, stallFen: 3000, miscFen: 0 }, pm: { gasFen: 2000, stallFen: 5000, miscFen: 1000 } },
  goal: { type: 'profit', profitFen: 30000 }
};
const sale = (session, skuId, qty, priceFen, costFen, productId = 'p1') =>
  ({ type: 'sale', date: '2026-12-08', session, skuId, productId, productName: 'x', skuName: 'x', qty, priceFen, costFen });

test('一天汇总：营收、买材料、工具大件分开算，剩的钱 = 营收 − 买材料', () => {
  const records = [
    sale('am', 's_m', 20, 1300, 600),            // 260
    sale('am', 's_b', 5, 1600, 800),             // 80
    { type: 'extra', date: '2026-12-08', session: 'am', amountFen: 1050 },   // 补记 10.5
    { type: 'stock', date: '2026-12-08', session: 'am', skuId: 's_egg', productId: 'p2',
      productName: '茶叶蛋', skuName: '默认', brought: 30, left: 6, priceFen: 250, costFen: 80 }, // 卖 24 个 = 60
    { type: 'purchase', date: '2026-12-08', category: 'meat', amountFen: 18000 },
    { type: 'purchase', date: '2026-12-08', category: 'pack', amountFen: 2550 },
    { type: 'purchase', date: '2026-12-08', category: 'other', amountFen: 80000, oneTime: true, note: '摊车' },   // 工具大件，单独算
    sale('am', 's_m', 3, 1300, 600, 'p1'),       // 39
    Object.assign(sale('am', 's_m', 99, 1300, 600), { deleted: true }), // 已删除，不算
    Object.assign(sale('am', 's_m', 1, 1300, 600), { date: '2026-12-07' }) // 别的日子，不算
  ];
  const d = C.summarizeDay(records, '2026-12-08', settings);
  assert.equal(d.revenueFen, 26000 + 8000 + 1050 + 6000 + 3900); // 449.5 元
  assert.equal(d.purchaseFen, 20550);
  assert.equal(d.fixedFen, 5000);                 // 只出了早市
  assert.equal(d.oneTimeFen, 80000);
  assert.equal(d.cashFen, 44950 - 20550 - 5000);  // 194 元，不减摊车
  assert.equal(d.tapFen, 44950 - 1050);           // 点的和盘点的，不含补记
  assert.equal(d.mainBowls, 28);                  // 中碗 23 + 大碗 5，茶叶蛋不算碗
  assert.equal(d.totalItems, 52);
});

test('早晚两场都出：固定开销相加', () => {
  const records = [sale('am', 's_m', 1, 1300, 600), sale('pm', 's_m', 1, 1300, 600)];
  const d = C.summarizeDay(records, '2026-12-08', settings);
  assert.equal(d.fixedFen, 5000 + 8000);
});

test('出摊时记下的固定开销，以后改设置也不变', () => {
  const records = [
    { type: 'session', date: '2026-12-08', session: 'am', fixedFen: 4000 },
    sale('am', 's_m', 1, 1300, 600)
  ];
  const d = C.summarizeDay(records, '2026-12-08', settings);
  assert.equal(d.fixedFen, 4000);
});

// ---------- 第二轮新增 ----------

test('按商品汇总份数（看板显示所有商品）', () => {
  const records = [
    sale('am', 's_m', 10, 1300, 600), sale('am', 's_b', 2, 1600, 800),
    { type: 'stock', date: '2026-12-08', session: 'am', skuId: 's_egg', productId: 'p2',
      productName: '茶叶蛋', skuName: '默认', brought: 20, left: 5, priceFen: 250, costFen: 80 }
  ];
  const d = C.summarizeDay(records, '2026-12-08', settings);
  assert.equal(d.byProduct.p1.qty, 12);
  assert.equal(d.byProduct.p2.qty, 15);
  assert.equal(d.totalItems, 27);
});

const sday = (date, skuId, qty, priceFen, productId = 'p1') =>
  ({ type: 'sale', date, session: 'am', skuId, productId, productName: 'x', skuName: 'x', qty, priceFen, costFen: 0 });
const buy = (date, amountFen, productId) =>
  ({ type: 'purchase', date, category: 'meat', amountFen, productId });

// ---------- v23：目标、成本占几成、一共收了多少、工具还是材料、查账 ----------

test('目标：收多少钱、卖多少碗；今天单独设的优先；以前的「赚多少」当成收多少', () => {
  const rs = [sale('am', 's_m', 10, 1300)];                       // 收 130
  const day = C.summarizeDay(rs, '2026-12-08', settings);
  const g = C.progress(day, settings);                            // settings 里是旧的 profit 300
  assert.equal(g.type, 'revenue'); assert.equal(g.targetFen, 30000);
  assert.equal(g.gapFen, 17000); assert.equal(g.bowlsLeft, 14);   // 170 ÷ 13 = 13.1 → 14 碗
  assert.equal(g.todayOnly, false);
  const own = rs.concat([{ type: 'goal', date: '2026-12-08', goalType: 'bowls', bowls: 20 }, { type: 'goal', date: '2026-12-08', goalType: 'revenue', revenueFen: 13000 }]);
  const g2 = C.progress(C.summarizeDay(own, '2026-12-08', settings), settings);
  assert.equal(g2.type, 'revenue'); assert.equal(g2.reached, true); assert.equal(g2.todayOnly, true);
  const s2 = Object.assign({}, settings, { goal: { type: 'bowls', bowls: 50 } });
  const g3 = C.progress(C.summarizeDay([sale('am', 's_m', 30, 1300), sale('am', 's_b', 5, 1600)], '2026-12-08', s2), s2);
  assert.equal(g3.bowlsLeft, 15); assert.equal(g3.reached, false);
  assert.equal(C.progress(day, Object.assign({}, settings, { goal: { type: 'profit', profitFen: 0, bowls: 0 } })), null);
});

test('大概赚：没说过成本占几成就不估，说了才按那个估', () => {
  assert.equal(C.estProfit(30000, {}), null);
  assert.equal(C.estProfit(30000, { costPct: { pct: 40 } }), 18000);
  assert.equal(C.estProfit(30000, { costPct: { pct: 0 } }), 30000);
  assert.equal(C.costPct({ costPct: { pct: 130 } }), null);
});

test('今天一共收了：总数包住之前点的，不重复算；登记完接着卖的往上加', () => {
  const P9 = { products: settings.products, mainSkuId: 's_m', fixed: { am: {}, pm: {} } };
  const at = (h, m) => new Date(2026, 11, 8, h, m || 0).getTime();
  const s1 = (o) => Object.assign(sale('pm', 's_m', 10, 1300), o);
  const rs = [
    { id: 't1', type: 'trip', date: '2026-12-08', startTs: at(17), endTs: at(21) },
    s1({ id: 'a', ts: at(18), trip: 't1' }),                       // 点了 130
    { id: 'x', type: 'extra', date: '2026-12-08', session: 'pm', amountFen: 2000, ts: at(19), trip: 't1' },   // 另外多收 20
    { id: 'T', type: 'extra', date: '2026-12-08', total: true, amountFen: 50000, ts: at(21, 5), at: at(21, 5) }
  ];
  const sum = (list) => C.summarizeDay(list, '2026-12-08', P9);
  assert.equal(sum(rs).revenueFen, 50000);                         // 就是登记的 500
  assert.equal(sum(rs).tapFen, 13000);
  assert.equal(sum(rs).total.id, 'T');
  assert.equal(sum(rs).sessions.pm.revenueFen, 50000);
  // 收摊后才想起来补点的（算在收掉的那一趟里）、补记的：份数加，钱不加
  assert.equal(sum(rs.concat([s1({ id: 'b', ts: at(21, 30), trip: 't1' })])).revenueFen, 50000);
  assert.equal(sum(rs.concat([s1({ id: 'b', ts: at(22, 30), noTime: true })])).revenueFen, 50000);
  assert.equal(sum(rs.concat([s1({ id: 'b', ts: at(22, 30), noTime: true })])).totalItems, 20);
  // 又出了一趟接着卖：往上加
  assert.equal(sum(rs.concat([{ id: 't2', type: 'trip', date: '2026-12-08', startTs: at(22), endTs: null }, s1({ id: 'b', ts: at(22, 30), trip: 't2' })])).revenueFen, 63000);
  // 登记过两次：用最后改的
  assert.equal(sum(rs.concat([{ id: 'T2', type: 'extra', date: '2026-12-08', total: true, amountFen: 52000, ts: at(21, 20) }])).revenueFen, 52000);
  // 总数比点的少，也以总数为准
  assert.equal(sum([rs[0], rs[1], { id: 'T', type: 'extra', date: '2026-12-08', total: true, amountFen: 9000, ts: at(22) }]).revenueFen, 9000);
  // 删了总数，就回到点的
  assert.equal(sum(rs.map(r => r.id === 'T' ? Object.assign({}, r, { deleted: true }) : r)).revenueFen, 15000);
});

test('只登记了一共收了、一份都没点：按摆摊的时间分到各时段，加起来还是总数', () => {
  const at = (h, m) => new Date(2026, 11, 8, h, m || 0).getTime();
  const st = Object.assign({}, settings, { periods: { am: '02:00', noon: '10:30', pm: '16:00' }, fixed: { am: {}, pm: {} }, places: [] });
  const rs = [{ id: 't1', type: 'trip', date: '2026-12-08', startTs: at(6), endTs: at(14, 30) },
    { id: 'T', type: 'extra', date: '2026-12-08', total: true, amountFen: 100001, ts: at(15) }];
  const d = C.summarizeDay(rs, '2026-12-08', st);
  assert.equal(d.revenueFen, 100001);
  assert.equal(d.sessions.am.revenueFen + d.sessions.noon.revenueFen, 100001);
  assert.ok(d.sessions.am.revenueFen > d.sessions.noon.revenueFen);
  const B = C.boardData(rs, st, '2026-12-08', '2026-12-08', at(16));
  assert.equal(B.periods.am.revenueFen + B.periods.noon.revenueFen, 100001);
  assert.equal(B.places[0].revenueFen, 100001);
  assert.equal(C.summarizeRange(rs, st, '2026-12-01', '2026-12-31', at(16)).totals.revenueFen, 100001);
  // 没出摊记录的老日子也行
  assert.equal(C.summarizeDay([rs[1]], '2026-12-08', st).revenueFen, 100001);
});

test('买的东西：工具大件和材料自动认', () => {
  ['蒸锅', '304鸳鸯锅', '帐篷', '车子加工+车子+一组电池', '煤气灶', '保温箱', '调料勺', '调味壶', '桌子', '收款音响', '挡风布', '冰柜', '胡椒罐', '小笼包蒸锅'].forEach(n => assert.equal(C.isTool(n), true, n));
  ['猪肉', '肉圆粉', '煤气', '一次性碗', '一次性勺', '塑料瓶40个', '打包盒', '小笼包', '茶叶', '鸡蛋', '卤料包', '纸巾', '紫菜', '胡椒粉', '保鲜袋', '摊位费', '停车费', '桶装水', ''].forEach(n => assert.equal(C.isTool(n), false, n));
  assert.equal(C.guessCat('猪后腿肉'), 'meat'); assert.equal(C.guessCat('肉圆粉'), 'noodle'); assert.equal(C.guessCat('煤气'), 'gas');
  assert.equal(C.guessCat('胡椒粉'), 'seasoning'); assert.equal(C.guessCat('一次性碗'), 'pack'); assert.equal(C.guessCat('蒸锅'), 'other');
});

test('过了零点才记账：到早市开始前还算前一天', () => {
  const PP = { am: '06:00', noon: '11:00', pm: '16:30' }, at = (d, h, m) => new Date(2026, 11, d, h, m || 0).getTime();
  const rs = [{ id: 't', type: 'trip', date: '2026-12-22', startTs: at(22, 17), endTs: at(22, 23, 30) }];
  assert.equal(C.bizDateAt(rs, at(23, 0, 59), PP), '2026-12-22');
  assert.equal(C.bizDateAt(rs, at(23, 6, 1), PP), '2026-12-23');
  assert.equal(C.bizDateAt([], at(23, 0, 59), PP), '2026-12-23');   // 前一天没出摊
  assert.equal(C.bizDateAt(rs, at(22, 23, 50), PP), '2026-12-22');
});

test('查账：记重的、重复算的、摆太久的、没买过肉的，都挑得出来；干净的账一条都没有', () => {
  const at = (d, h, m) => new Date(2026, 11, d, h, m || 0).getTime();
  const st = { products: settings.products, mainSkuId: 's_m', equipmentFen: 1000000 };
  const b = (id, d, note, y, once) => ({ id, type: 'purchase', date: '2026-12-' + d, category: 'other', note, amountFen: y * 100, oneTime: !!once, ts: 1 });
  const rs = [
    b('b1', '17', '茶叶', 108), b('b2', '17', '茶叶', 37.5), b('b3', '18', '茶叶', 146),
    b('b4', '10', '帐篷', 445, true), b('b5', '11', '帐篷', 445, true), b('b6', '19', '煤气', 600),
    { id: 't', type: 'trip', date: '2026-12-22', startTs: at(22, 9, 36), endTs: at(22, 23, 29) }
  ];
  for (const d of [20, 21, 22]) rs.push(Object.assign(sale('pm', 's_m', 10, 1300), { id: 's' + d, date: '2026-12-' + d, ts: at(d, 18), trip: d === 22 ? 't' : '' }));
  rs.push({ id: 'e1', type: 'extra', date: '2026-12-20', session: 'pm', amountFen: 20000, ts: 1 });
  rs.push({ id: 'e2', type: 'extra', date: '2026-12-21', total: true, amountFen: 5000, ts: at(21, 22) });
  const A = C.audit(rs, st, '2026-12-22', at(22, 23, 59)), kinds = A.map(x => x.kind);
  assert.deepEqual(A.filter(x => x.kind === 'dup').map(x => x.ids.sort().join()), ['b1,b2,b3', 'b4,b5']);
  assert.match(A.find(x => x.kind === 'both').text, /12月20日.*重复/);
  assert.match(A.find(x => x.kind === 'less').text, /12月21日/);
  assert.match(A.find(x => x.kind === 'trip').text, /09:36 到 18:00 一笔都没有/);
  ['big', 'meat', 'equip', 'idle'].forEach(k => assert.ok(kinds.includes(k), k));
  const ok = [b('m', '22', '猪肉', 80), Object.assign(sale('pm', 's_m', 10, 1300), { id: 's', date: '2026-12-22', ts: at(22, 18) })];
  assert.deepEqual(C.audit(ok, { products: settings.products, mainSkuId: 's_m' }, '2026-12-22', at(22, 23)), []);
});

test('往前数几天', () => {
  assert.equal(C.dateMinus('2026-12-08', 6), '2026-12-02');
  assert.equal(C.dateMinus('2026-03-02', 2), '2026-02-28');
  assert.equal(C.dateMinus('2027-01-01', 1), '2026-12-31');
});

test('登记总数以后又记「另外多收的」→ 往上加；总数后来又改过 → 就按改过的总数', () => {
  const T = { id: 'T', type: 'extra', total: true, date: '2026-12-07', session: 'pm', amountFen: 40000, noTime: true, ts: 1000 };
  const more = { id: 'm', type: 'extra', date: '2026-12-07', session: 'pm', trip: 't', amountFen: 2000, noTime: true, ts: 2000 };
  const before = Object.assign({}, more, { id: 'm0', ts: 500 });
  const rev = rs => C.summarizeDay(rs, '2026-12-07', settings, {}).revenueFen;
  assert.equal(rev([T, more]), 42000);
  assert.equal(rev([before, T]), 40000);
  assert.equal(rev([Object.assign({}, T, { changedTs: 3000 }), more]), 40000);
});

test('看板几点最忙：收摊后一口气连点的不算，平时一单点几碗的照算', () => {
  const D = '2026-12-07', at = (h, m, sec) => new Date(2026, 11, 7, h, m, sec || 0).getTime();
  const rs = [{ id: 't', type: 'trip', date: D, startTs: at(17, 0), endTs: at(23, 50) }];
  const tap = (id, ts) => rs.push({ id, type: 'sale', date: D, session: 'pm', trip: 't', ts, productId: 'soup', skuId: 'mid', productName: '肉片', qty: 1, priceFen: 1000 });
  for (let i = 0; i < 5; i++) tap('a' + i, at(18, 0, i));
  for (let i = 0; i < 12; i++) tap('b' + i, at(23, 40, i * 2));
  const st = Object.assign({}, settings, { mainSkuId: 'mid', products: [{ id: 'soup', name: '肉片', mode: 'sell', unit: '碗', skus: [{ id: 'mid', name: '中碗', priceFen: 1000 }] }] });
  const B = C.boardData(rs, st, D, D, at(23, 55));
  assert.equal(B.peak.busiest, 18);
  assert.equal(B.overview.totalBowls === undefined ? 17 : B.overview.totalBowls, 17);
});

test('隔天才补记的营业额：钱全算进那天，时段按点的分，不全堆在早市', () => {
  const D = '2026-12-07', late = new Date(2026, 11, 8, 8, 40).getTime();
  const sale = (id, h, session, qty) => ({ id, type: 'sale', date: D, session, trip: 't', at: new Date(2026, 11, 7, h).getTime(), ts: 1, productId: 'soup', skuId: 'mid', productName: '肉片', qty, priceFen: 1000 });
  const x = { id: 'x', type: 'extra', date: D, session: 'am', periodManual: true, noTime: true, amountFen: 20000, ts: late };
  const d = C.summarizeDay([sale('a', 12, 'noon', 1), sale('b', 19, 'pm', 3), x], D, settings, {});
  assert.equal(d.revenueFen, 24000);
  assert.deepEqual(Object.keys(d.sessions).sort(), ['noon', 'pm']);
  assert.equal(d.sessions.noon.revenueFen, 6000); assert.equal(d.sessions.pm.revenueFen, 18000);
  assert.equal(C.summarizeDay([Object.assign({}, x, { via: 'ai' })], D, settings, {}).sessions.am.revenueFen, 20000);   // 说清楚是早市的不动
  assert.equal(C.summarizeDay([x], D, settings, {}).revenueFen, 20000);
});

// ---------- 第三轮：一次性成本、账本汇总、回本 ----------

test('时间段：本周从周一开始、本月、上月', () => {
  // 2026-12-08 是周二
  assert.deepEqual(C.rangeOf('week', '2026-12-08'), { from: '2026-12-07', to: '2026-12-08' });
  assert.deepEqual(C.rangeOf('week', '2026-12-13'), { from: '2026-12-07', to: '2026-12-13' }); // 周日
  assert.deepEqual(C.rangeOf('month', '2026-12-08'), { from: '2026-12-01', to: '2026-12-08' });
  assert.deepEqual(C.rangeOf('lastMonth', '2026-12-08'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(C.rangeOf('lastMonth', '2026-03-15'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(C.rangeOf('lastMonth', '2027-01-05'), { from: '2026-12-01', to: '2026-12-31' });
});

const rec = (date, session, qty) =>
  ({ type: 'sale', date, session, skuId: 's_m', productId: 'p1', productName: '肉片汤', skuName: '中碗', qty, priceFen: 1300, costFen: 0 });

test('一段时间汇总：总账、出摊天数、日均碗数、早晚市对比', () => {
  const records = [
    rec('2026-12-01', 'am', 20), rec('2026-12-01', 'pm', 40),
    rec('2026-12-02', 'am', 30),
    { type: 'purchase', date: '2026-12-01', category: 'meat', amountFen: 30000 },
    { type: 'purchase', date: '2026-12-02', category: 'other', amountFen: 50000, oneTime: true },
    { type: 'purchase', date: '2026-12-03', category: 'meat', amountFen: 10000 },  // 休息日买肉
    { type: 'hours', date: '2026-12-01', hours: 8 },
    rec('2026-11-30', 'am', 99)                                                      // 不在范围
  ];
  const r = C.summarizeRange(records, settings, '2026-12-01', '2026-12-07');
  const t = r.totals;
  assert.equal(r.days.length, 3);              // 12/1、12/2、12/3（只买了肉也算一天）
  assert.equal(t.operatingDays, 2);            // 但只出摊了 2 天
  assert.equal(t.revenueFen, 90 * 1300);       // 1170 元
  assert.equal(t.purchaseFen, 40000);
  assert.equal(t.fixedFen, 5000 + 8000 + 5000); // 12/1 早晚 + 12/2 早
  assert.equal(t.oneTimeFen, 50000);
  assert.equal(t.cashFen, 117000 - 40000 - 18000);          // 590 元
  assert.equal(t.avgRevenueFen, 58500);
  assert.equal(t.avgBowls, 45);
  // 12/1：收了 780，干了 8 小时 → 每小时收 97.5
  assert.equal(t.hourlyFen, 9750);
  assert.equal(r.sessions.am.count, 2);
  assert.equal(r.sessions.am.avgRevenueFen, 32500);
  assert.equal(r.sessions.pm.avgRevenueFen, 52000);
});

test('回本进度：投进去的钱 vs 收的减买材料；开张投入和工具大件是同一批时只算一份', () => {
  const s2 = Object.assign({}, settings, { equipmentFen: 600000 });
  const records = [
    rec('2026-12-01', 'am', 100),                                                  // 1300 − 50 = 1250
    rec('2026-12-02', 'am', 100),                                                  // 1250
    { type: 'purchase', date: '2026-12-02', category: 'other', amountFen: 100000, oneTime: true }
  ];
  const p = C.payback(records, s2, '2026-12-08');
  assert.equal(p.investFen, 700000);           // 6000 + 1000
  assert.equal(p.earnedFen, 250000);           // 2500
  assert.equal(p.leftFen, 450000);
  assert.equal(p.avgDailyFen, 125000);
  assert.equal(p.daysLeft, 4);                 // 4500 / 1250 = 3.6 → 4 天
  assert.equal(p.reached, false);
  assert.equal(C.payback(records, Object.assign({ equipSame: true }, s2), '2026-12-08').investFen, 600000);
  // 说过成本占 50%：每天大概赚 650 → 4500 ÷ 650 = 6.9 → 7 天
  const q = C.payback(records, Object.assign({ costPct: { pct: 50 } }, s2), '2026-12-08');
  assert.equal(q.avgDailyFen, 65000); assert.equal(q.daysLeft, 7);
});

test('月历：挪月份跨年、每月天数和前面空格', () => {
  assert.strictEqual(C.shiftMonth('2026-12', 1), '2027-01');
  assert.strictEqual(C.shiftMonth('2026-01', -1), '2025-12');
  assert.strictEqual(C.shiftMonth('2026-03', -14), '2025-01');
  const dec = C.monthCells('2026-12');            // 2026-12-01 是周二
  assert.strictEqual(dec.blanks, 2);
  assert.strictEqual(dec.dates.length, 31);
  assert.strictEqual(dec.from, '2026-12-01');
  assert.strictEqual(dec.to, '2026-12-31');
  assert.strictEqual(C.monthCells('2028-02').dates.length, 29);   // 闰年
  assert.strictEqual(C.monthCells('2026-02').dates.length, 28);
  assert.strictEqual(C.monthCells('2026-11').blanks, 0);           // 2026-11-01 是周日
});

test('出摊时长：早市晚市分开填，加起来算全天；同一场改过以最后一次为准', () => {
  const records = [
    { type: 'hours', date: '2026-12-08', slot: 'am', hours: 3, ts: 1 },
    { type: 'hours', date: '2026-12-08', slot: 'am', hours: 3.5, ts: 5 },    // 后改的
    { type: 'hours', date: '2026-12-08', slot: 'pm', hours: 4, ts: 2 },
    { type: 'hours', date: '2026-12-08', slot: 'pm', hours: 9, ts: 3, deleted: true },
    { type: 'hours', date: '2026-12-07', hours: 6, ts: 1 }                   // 旧版：只记全天
  ];
  const d = C.summarizeDay(records, '2026-12-08', settings);
  assert.equal(d.hours, 7.5);
  assert.deepEqual(d.hoursBy, { am: 3.5, pm: 4 });
  const old = C.summarizeDay(records, '2026-12-07', settings);
  assert.equal(old.hours, 6);
  assert.deepEqual(old.hoursBy, { day: 6 });
  assert.equal(C.summarizeDay([], '2026-12-06', settings).hours, null);
});

test('版本号：app.js 和 sw.js 写的是同一个', () => {
  const fs = require('node:fs');
  const a = fs.readFileSync(__dirname + '/app.js', 'utf8').match(/var VERSION = '(v\d+)'/)[1];
  const w = fs.readFileSync(__dirname + '/sw.js', 'utf8').match(/var VERSION = 'zhangben-(v\d+)'/)[1];
  assert.equal(a, w);
});

test('记账键盘的算式', () => {
  assert.equal(C.evalAmount('15'), 1500);
  assert.equal(C.evalAmount('12.5+3-1'), 1450);
  assert.equal(C.evalAmount('12+'), 1200);          // 末尾多按了 +
  assert.equal(C.evalAmount('0.1+0.2'), 30);        // 不会出现 0.30000000004
  assert.equal(C.evalAmount(''), 0);
  assert.ok(Number.isNaN(C.evalAmount('1..2')));
  assert.ok(Number.isNaN(C.evalAmount('5++3')));
});

test('生活账汇总，并且不混进摆摊的账', () => {
  const recs = [
    { type: 'life', dir: 'out', cat: 'food', amountFen: 950, date: '2026-12-09', ts: 3 },
    { type: 'life', dir: 'out', cat: 'bus', amountFen: 550, date: '2026-12-09', ts: 4 },
    { type: 'life', dir: 'out', cat: 'food', amountFen: 1600, date: '2026-12-07', ts: 1 },
    { type: 'life', dir: 'in', cat: 'salary', amountFen: 500000, date: '2026-12-01', ts: 0 },
    { type: 'life', dir: 'out', cat: 'food', amountFen: 99900, date: '2026-12-08', ts: 2, deleted: true },
    { type: 'life', dir: 'out', cat: 'food', amountFen: 700, date: '2026-11-30', ts: 0 },   // 上个月
    { type: 'purchase', category: 'meat', amountFen: 30000, date: '2026-12-09', ts: 5 }
  ];
  const L = C.summarizeLife(recs, '2026-12-01', '2026-12-31');
  assert.equal(L.outFen, 3100);
  assert.equal(L.inFen, 500000);
  assert.equal(L.balanceFen, 496900);
  assert.deepEqual(L.byCat.out, [['food', 2550], ['bus', 550]]);
  assert.deepEqual(L.days.map(d => d.date), ['2026-12-09', '2026-12-07', '2026-12-01']);
  assert.deepEqual(L.days[0].items.map(r => r.cat), ['bus', 'food']);   // 新记的在前
  assert.equal(L.days[0].outFen, 1500);
  // 摆摊账本里看不到生活账
  const st = { products: [], mainSkuId: null, fixed: {} };
  const R = C.summarizeRange(recs, st, '2026-12-01', '2026-12-31', {});
  assert.deepEqual(R.days.map(d => d.date), ['2026-12-09']);
  assert.equal(R.totals.purchaseFen, 30000);
});

test('生活账按年：每月、月均从第一次记账的月份算起', () => {
  const L = (date, dir, cat, fen) => ({ type: 'life', date, dir, cat, amountFen: fen, ts: 1 });
  const recs = [
    L('2026-10-05', 'out', 'food', 30000), L('2026-11-02', 'out', 'food', 20000), L('2026-12-01', 'out', 'bus', 10000),
    L('2026-11-20', 'in', 'salary', 500000), L('2025-12-31', 'out', 'food', 99900), L('2027-01-01', 'out', 'food', 88800)
  ];
  const Y = C.summarizeLifeYear(recs, 2026, '2026-12-09');
  assert.equal(Y.outFen, 60000);
  assert.equal(Y.inFen, 500000);
  assert.equal(Y.months[9].outFen, 30000);
  assert.equal(Y.months[10].inFen, 500000);
  assert.equal(Y.months[0].outFen, 0);
  assert.equal(Y.monthsCounted, 3);                 // 10、11、12 月
  assert.equal(Y.avgOutFen, 20000);
  assert.equal(Y.avgBalanceFen, Math.round(440000 / 3));
  // 往年按到 12 月算
  assert.equal(C.summarizeLifeYear(recs, 2025, '2026-12-09').monthsCounted, 1);
  assert.equal(C.summarizeLifeYear([], 2026, '2026-12-09').monthsCounted, 0);
  // 经营账本的“某一年”范围
  assert.deepEqual(C.rangeOf('2026', '2026-12-09'), { from: '2026-01-01', to: '2026-12-09' });
  assert.deepEqual(C.rangeOf('2025', '2026-12-09'), { from: '2025-01-01', to: '2025-12-31' });
});

test('借钱还钱：还欠别人 / 别人还欠我', () => {
  const L = (dir, cat, fen, del) => ({ type: 'life', date: '2026-12-01', dir, cat, amountFen: fen, deleted: !!del });
  const s = C.loanSummary([
    L('in', 'borrow', 1000000), L('out', 'repay', 300000), L('out', 'lend', 50000), L('in', 'collect', 20000),
    L('out', 'repay', 999999, true), L('out', 'food', 1500)
  ]);
  assert.equal(s.any, true);
  assert.equal(s.oweFen, 700000);
  assert.equal(s.owedFen, 30000);
  assert.deepEqual(s.owe, [{ who: '没写名字', fen: 700000 }]);
  assert.equal(C.loanSummary([L('out', 'repay', 5000)]).oweFen, 0);   // 以前借的没记，不会变成负数
  assert.equal(C.loanSummary([L('out', 'food', 5000)]).any, false);
});

test('借款还款不算进收入、支出和分类，但留在当天的明细里', () => {
  const L = (date, dir, cat, fen) => ({ type: 'life', date, dir, cat, amountFen: fen, ts: 1 });
  const recs = [L('2026-12-01', 'in', 'borrow', 1000000), L('2026-12-02', 'out', 'repay', 300000),
                L('2026-12-02', 'out', 'food', 1500), L('2026-11-03', 'out', 'lend', 50000)];
  const M = C.summarizeLife(recs, '2026-12-01', '2026-12-31');
  assert.equal(M.inFen, 0);
  assert.equal(M.outFen, 1500);
  assert.deepEqual(M.byCat.out, [['food', 1500]]);
  assert.equal(M.days.length, 2);                       // 只有借款的那天也列出来
  assert.equal(M.days[1].items[0].cat, 'borrow');
  assert.equal(M.days[1].inFen, 0);
  const Y = C.summarizeLifeYear(recs, 2026, '2026-12-09');
  assert.equal(Y.monthsCounted, 1);                     // 11 月只有借出，不算“开始记账”
});

test('借钱还钱按人分开算，两个方向互不抵消', () => {
  const L = (cat, who, fen) => ({ type: 'life', date: '2026-12-01', dir: cat === 'borrow' || cat === 'collect' ? 'in' : 'out', cat, who, amountFen: fen });
  const s = C.loanSummary([
    L('borrow', '张姐', 1000000), L('repay', '张姐', 300000), L('repay', ' 张姐 ', 100000),   // 名字前后的空格不算
    L('lend', '李叔', 50000), L('collect', '李叔', 50000),                                     // 李叔已还清
    L('lend', '小王', 20000), L('borrow', '小王', 8000)                                         // 小王：两个方向各算各的
  ]);
  assert.deepEqual(s.owe, [{ who: '张姐', fen: 600000 }, { who: '小王', fen: 8000 }]);
  assert.deepEqual(s.owed, [{ who: '小王', fen: 20000 }]);
  assert.equal(s.oweFen, 608000);
  assert.equal(s.owedFen, 20000);
  assert.equal(s.settled, 1);
});

// ---------- v14：出摊、收摊、时段、地点、没出摊 ----------

const T = (h, m = 0, day = 13) => new Date(2026, 11, day, h, m).getTime();   // 2026-12-13 的某个时刻（本地时间）
const P = { am: '02:00', noon: '10:30', pm: '16:00' };

test('按记账时间自动分时段：10:20 早市，10:40 午市，晚市一直到第二天 02:00', () => {
  assert.equal(C.periodOf(T(10, 20), P), 'am');
  assert.equal(C.periodOf(T(10, 40), P), 'noon');
  assert.equal(C.periodOf(T(10, 30), P), 'noon');     // 正好分界算后一个
  assert.equal(C.periodOf(T(16, 0), P), 'pm');
  assert.equal(C.periodOf(T(1, 30, 14), P), 'pm');     // 半夜 1 点半还是晚市
  assert.equal(C.periodOf(T(2, 0, 14), P), 'am');
  // 分界时间在店铺里改了
  assert.equal(C.periodOf(T(10, 40), { am: '03:00', noon: '11:00', pm: '17:00' }), 'am');
  // 设置乱了（午市比早市还早）就用默认
  assert.equal(C.periodOf(T(10, 40), { am: '12:00', noon: '09:00', pm: '17:00' }), 'noon');
  assert.equal(C.validPeriods(P), true);
  assert.equal(C.validPeriods({ am: '12:00', noon: '09:00', pm: '17:00' }), false);
  assert.equal(C.validPeriods({ am: '2:00', noon: '10:30', pm: '25:00' }), false);
});

test('一趟跨两个时段：按分界切开，6:00–14:30 = 早市 4.5 小时 + 午市 4 小时', () => {
  assert.deepEqual(C.periodMinutes(T(6), T(14, 30), P), { am: 270, noon: 240, pm: 0 });
  // 晚市摆过零点
  assert.deepEqual(C.periodMinutes(T(17), T(1, 0, 14), P), { am: 0, noon: 0, pm: 480 });
  // 从晚市一直摆到第二天早上（跨过 02:00）
  assert.deepEqual(C.periodMinutes(T(23), T(3, 0, 14), P), { am: 60, noon: 0, pm: 180 });
  assert.deepEqual(C.periodMinutes(T(6), T(6), P), { am: 0, noon: 0, pm: 0 });
});

test('一天出摊两趟：6:00–14:30、17:00–21:00，出摊时长 12.5 小时，时薪按 12.5 小时算', () => {
  const trip = (id, s, e) => ({ id, type: 'trip', date: '2026-12-13', startTs: s, endTs: e });
  const sale13 = (trip, at, qty) => ({ type: 'sale', date: '2026-12-13', session: C.periodOf(at, P), trip, ts: at,
    skuId: 's_m', productId: 'p1', productName: '肉片汤', skuName: '中碗', qty, priceFen: 1300, costFen: 0 });
  const st = Object.assign({}, settings, { periods: P, fixed: { am: {}, pm: {} } });
  const records = [
    trip('t1', T(6), T(14, 30)), trip('t2', T(17), T(21)),
    sale13('t1', T(7), 50), sale13('t1', T(11), 50), sale13('t2', T(18), 50),
    // 旧版手动填的小时数：这天有出摊、收摊时间，就不再用它
    { type: 'hours', date: '2026-12-13', slot: 'am', hours: 3 }
  ];
  const d = C.summarizeDay(records, '2026-12-13', st);
  assert.equal(d.hours, 12.5);
  assert.equal(d.hoursFrom, 'trips');
  assert.equal(d.operated, true);
  assert.deepEqual(d.periodMin, { am: 270, noon: 240, pm: 240 });
  assert.deepEqual(Object.keys(d.sessions).sort(), ['am', 'noon', 'pm']);   // 早市、午市、晚市各卖了 50 碗
  assert.equal(d.sessions.noon.revenueFen, 65000);
  const R = C.summarizeRange(records, st, '2026-12-13', '2026-12-13');
  assert.equal(R.totals.hours, 12.5);
  assert.equal(R.totals.hourlyFen, Math.round(195000 / 12.5));    // 1950 ÷ 12.5 = 156 元/小时
  assert.equal(R.sessions.noon.count, 1);
  // 还没收的那趟：算到“现在”
  const open = [trip('t1', T(6), null)];
  assert.equal(C.summarizeDay(open, '2026-12-13', st, { now: T(9, 30) }).hours, 3.5);
  assert.equal(C.summarizeDay(open, '2026-12-13', st).hours, null);
  // 旧日子没有起止时间，继续用手动填的小时数
  const old = C.summarizeDay([{ type: 'hours', date: '2026-12-01', slot: 'am', hours: 3 }], '2026-12-01', st);
  assert.equal(old.hours, 3);
  assert.equal(old.hoursFrom, 'typed');
});

test('出摊时长的写法、正在出的那一趟、忘了收摊', () => {
  assert.equal(C.durText(200), '3 小时 20 分');
  assert.equal(C.durText(45), '45 分');
  assert.equal(C.durText(120), '2 小时');
  assert.equal(C.tripMinutes({ startTs: T(6), endTs: null }, T(9, 20)), 200);
  assert.equal(C.tripMinutes({ type: 'session' }, T(9)), 0);
  const recs = [
    { id: 'a', type: 'trip', date: '2026-12-13', startTs: T(6), endTs: T(14) },
    { id: 'b', type: 'trip', date: '2026-12-13', startTs: T(17), endTs: null },
    { id: 'c', type: 'trip', date: '2026-12-12', startTs: T(17, 0, 12), endTs: null, deleted: true }
  ];
  assert.equal(C.openTrip(recs).id, 'b');
  assert.deepEqual(C.tripsOn(recs, '2026-12-13').map(t => t.id), ['a', 'b']);
  const b = recs[1];
  assert.equal(C.isStaleTrip(b, T(23), P), false);
  assert.equal(C.isStaleTrip(b, T(1, 30, 14), P), false);   // 晚市摆过零点，还没到早市分界
  assert.equal(C.isStaleTrip(b, T(2, 10, 14), P), true);    // 第二天早市都开始了还没收
  assert.equal(C.isStaleTrip({ date: '2026-12-13', startTs: T(3) }, T(17, 30), P), true);   // 摆了 14 个多小时
  assert.equal(C.isStaleTrip(recs[0], T(23, 0, 20), P), false);   // 收过摊的不算
  // 忘了收摊：默认收摊时间 = 这一趟最后一笔记账的时间（补记的按补记的时间）
  const more = [{ type: 'sale', trip: 'b', ts: T(19) }, { type: 'extra', trip: 'b', ts: T(22), at: T(20, 30) }, { type: 'sale', trip: 'a', ts: T(23) }];
  assert.equal(C.lastTripTs(more, 'b'), T(20, 30));
  assert.equal(C.lastTripTs(more, 'zzz'), null);
  // 补记的时间落在哪一趟
  assert.equal(C.tripAt(recs.slice(0, 2), T(8), T(20)).id, 'a');
  assert.equal(C.tripAt(recs.slice(0, 2), T(15), T(20)).id, 'a');   // 14:00 收的比 17:00 出的近
  assert.equal(C.tripAt(recs.slice(0, 2), T(16, 30), T(20)).id, 'b');
  assert.equal(C.tripAt([], T(8), T(20)), null);
  assert.equal(C.tsAt('2026-12-13', '06:05'), T(6, 5));
  assert.equal(C.hhmm(T(6, 5)), '06:05');
  assert.equal(C.localDate(T(6, 5)), '2026-12-13');
});

test('今天没出摊：出过摊的日子不算，出摊率和回本换算成日历天数', () => {
  const day = (d) => '2026-12-' + String(d).padStart(2, '0');
  const st = Object.assign({}, settings, { equipmentFen: 100000, fixed: { am: {}, pm: {} } });
  const records = [];
  // 12 月 1–7 日：出摊 7 天（每天卖 10 碗中碗，成本按 0 算，每天赚 130）
  for (let d = 1; d <= 7; d++) records.push(rec(day(d), 'am', 10));
  // 8–10 日下雨没出摊，11 日车坏了
  for (let d = 8; d <= 10; d++) records.push({ type: 'rest', date: day(d), reason: 'rain', ts: d });
  records.push({ type: 'rest', date: day(11), reason: 'car', ts: 11 });
  // 7 日标了没出摊，但那天其实卖过，不算
  records.push({ type: 'rest', date: day(7), reason: 'rest', ts: 99 });
  // 删掉的标记不算
  records.push({ type: 'rest', date: day(12), reason: 'sick', deleted: true });
  const r = C.restDays(records, day(1), day(31));
  assert.equal(r.count, 4);
  assert.deepEqual(r.byReason, { rain: 3, car: 1 });
  assert.equal(r.byDate[day(9)].reason, 'rain');
  assert.equal(r.byDate[day(7)], undefined);
  // 没出摊的日子不进摆摊的账
  const R = C.summarizeRange(records, st, day(1), day(31));
  assert.equal(R.days.length, 7);
  assert.equal(R.totals.operatingDays, 7);
  // 出摊率 = 7 ÷ (7 + 4) = 64%
  const a = C.attendance(records, st, day(13), 30);
  assert.equal(a.worked, 7);
  assert.equal(a.rest, 4);
  assert.equal(Math.round(a.rate * 100), 64);
  // 回本：还差 1000 − 910 = 90 元，平均每天赚 130 → 再出摊 1 天；按出摊率 64% → 日历上大约 2 天
  const p = C.payback(records, st, day(13));
  assert.equal(p.daysLeft, 1);
  assert.equal(p.calDaysLeft, 2);
  // 记录少于 7 天时不换算
  const few = records.filter(x => x.date <= day(4));
  assert.equal(C.payback(few, Object.assign({}, st, { equipmentFen: 1000000 }), day(13)).calDaysLeft, null);
});

test('茶叶蛋按趟盘点：出摊时只填了带几个，收摊填了剩几个才算卖出', () => {
  const egg = (left) => ({ type: 'stock', date: '2026-12-13', session: 'am', trip: 't1', skuId: 's_egg', productId: 'p2',
    productName: '茶叶蛋', skuName: '默认', brought: 20, left, priceFen: 250, costFen: 0 });
  assert.equal(C.stockSold(egg(null)), 0);
  assert.equal(C.stockSold(egg(undefined)), 0);
  assert.equal(C.stockSold(egg(5)), 15);
  assert.equal(C.summarizeDay([egg(null)], '2026-12-13', settings).revenueFen, 0);
  assert.equal(C.summarizeDay([egg(5)], '2026-12-13', settings).revenueFen, 3750);
  // 旧版的盘点（没有 trip）照旧：没填剩几个就当剩 0
  assert.equal(C.stockSold({ type: 'stock', brought: 10 }), 10);
});

// ---------- 看板 ----------
function boardFixture(nDays) {
  // 12-01 起每天两趟：早上 6:00–10:00 在 A 地（卖 20 碗），晚上 17:00–21:00 在 B 地（卖 30 碗）
  const st = Object.assign({}, settings, { periods: P, fixed: { am: {}, pm: {} }, places: [{ id: 'A', name: '菜市场' }, { id: 'B', name: '小区门口' }] });
  const recs = [];
  for (let i = 0; i < nDays; i++) {
    const date = '2026-12-' + String(1 + i).padStart(2, '0');
    const at = (h, m) => new Date(2026, 11, 1 + i, h, m || 0).getTime();
    recs.push({ id: 'a' + i, type: 'trip', date, startTs: at(6), endTs: at(10), placeId: 'A', placeName: '菜市场' });
    recs.push({ id: 'b' + i, type: 'trip', date, startTs: at(17), endTs: at(21), placeId: 'B', placeName: '小区门口' });
    const sale = (trip, h, qty) => ({ type: 'sale', date, session: C.periodOf(at(h), P), trip, ts: at(h, 10),
      skuId: 's_m', productId: 'p1', productName: '肉片汤', skuName: '中碗', qty, priceFen: 1300, costFen: 0 });
    recs.push(sale('a' + i, 7, 20), sale('b' + i, 18, 30));
  }
  return { st, recs };
}

test('看板：时段、地点按每小时收多少比；一句话结论挑差距大的', () => {
  const { st, recs } = boardFixture(4);
  const B = C.boardData(recs, st, '2026-12-01', '2026-12-04', Date.parse('2026-12-05T08:00:00'));
  // 早市每场 20 碗 = 260 元 / 4 小时 = 65 元/小时；晚市 390 元 / 4 小时 = 97.5 元/小时
  assert.equal(B.periods.am.n, 4);
  assert.equal(B.periods.am.avgBowls, 20);
  assert.equal(B.periods.am.perHourFen, 6500);
  assert.equal(B.periods.pm.perHourFen, 9750);
  assert.equal(B.periods.pm.bowlsPerHour, 7.5);
  assert.equal(B.periods.noon.n, 0);
  assert.equal(B.periods.noon.need, 3);
  assert.equal(B.places.length, 2);
  const pB = B.places.find(p => p.id === 'B');
  assert.equal(pB.name, '小区门口'); assert.equal(pB.n, 4); assert.equal(pB.avgBowls, 30); assert.equal(pB.last, '2026-12-04');
  assert.ok(B.findings.includes('晚市每小时比早市多收 50%'));
  assert.ok(B.findings.includes('在小区门口每小时比菜市场多收 50%'));
  assert.ok(B.findings.length <= 3);
  // 高峰：7 点和 18 点各卖 20、30 碗；6 点只摆不卖，算冷清
  const h18 = B.peak.hours.find(x => x.hour === 18);
  assert.equal(h18.avgBowls, 30);
  assert.equal(B.peak.busiest, 18);
  assert.ok(B.peak.quiet.includes(6));
  // 经营概况：4 天，每天 50 碗
  assert.equal(B.overview.days, 4);
  assert.equal(B.overview.avgBowls, 50);
  assert.equal(B.items.trips, 8);
});

test('看板：数据不够不下结论（少于 3 场显示还差几次）', () => {
  const { st, recs } = boardFixture(1);
  const B = C.boardData(recs, st, '2026-12-01', '2026-12-01', Date.parse('2026-12-05T08:00:00'));
  assert.equal(B.periods.am.ok, false);
  assert.equal(B.periods.am.need, 2);
  assert.equal(B.periods.am.perHourFen, null);
  assert.deepEqual(B.findings, []);
  assert.equal(B.week.filter(w => w.ok).length, 0);
});

test('看板：旧日子没有时间，不算进每小时；没出摊估计少收多少', () => {
  const { st, recs } = boardFixture(3);
  // 旧日子：只有早市的卖货，没有趟
  recs.push({ type: 'sale', date: '2026-11-30', session: 'am', ts: 1, skuId: 's_m', productId: 'p1', productName: '肉片汤', skuName: '中碗', qty: 40, priceFen: 1300, costFen: 0 });
  recs.push({ type: 'rest', date: '2026-12-04', reason: 'rain' });
  recs.push({ type: 'rest', date: '2026-12-05', reason: 'rain' });
  const B = C.boardData(recs, st, '2026-11-30', '2026-12-05', Date.parse('2026-12-06T08:00:00'));
  assert.equal(B.periods.am.n, 4);            // 4 场早市
  assert.equal(B.periods.am.nTimed, 3);       // 只有 3 场有时间
  assert.equal(B.periods.am.perHourFen, 6500);   // 旧那场的 40 碗没算进每小时
  assert.equal(B.overview.days, 4);
  assert.equal(B.overview.restDays, 2);
  assert.equal(B.overview.rate, 4 / 6);
  assert.deepEqual(B.rest.byReason, { rain: 2 });
  assert.equal(B.rest.lostFen, 2 * B.overview.avgRevenueFen);
  assert.equal(B.items.trips, 7);             // 3 天 × 2 趟 + 旧日子 1 场
});

test('看板：地点删了又用同一个名字加回来，老的趟并到一起', () => {
  const { st, recs } = boardFixture(3);
  // 「菜市场」被删了（列表里没有 A），后来又加了一个新的 A2，名字一样
  const st2 = Object.assign({}, st, { places: [{ id: 'A2', name: '菜市场' }, { id: 'B', name: '小区门口' }] });
  recs.push({ id: 'n1', type: 'trip', date: '2026-12-03', startTs: new Date(2026, 11, 3, 11).getTime(), endTs: new Date(2026, 11, 3, 13).getTime(), placeId: 'A2', placeName: '菜市场' });
  const B = C.boardData(recs, st2, '2026-12-01', '2026-12-03', Date.parse('2026-12-05T08:00:00'));
  assert.equal(B.places.length, 2);
  const a = B.places.find(p => p.name === '菜市场');
  assert.equal(a.id, 'A2'); assert.equal(a.n, 4);
  // 名字不一样的旧地点照样单独一行
  const st3 = Object.assign({}, st, { places: [{ id: 'B', name: '小区门口' }] });
  const B3 = C.boardData(recs.filter(r => r.id !== 'n1'), st3, '2026-12-01', '2026-12-03', Date.parse('2026-12-05T08:00:00'));
  assert.equal(B3.places.find(p => p.name === '菜市场').n, 3);
});

test('一个人的每一笔借还：从早到晚，每笔记完还差多少；几笔、几天、一共多少分得清', () => {
  let n = 0;
  const L = (date, cat, yuan, who, o) => Object.assign({ id: 'L' + (++n), ts: n, type: 'life', date, dir: cat === 'lend' || cat === 'repay' ? 'out' : 'in', cat, amountFen: yuan * 100, who }, o);
  const recs = [L('2026-12-09', 'lend', 60, '阿玲'), L('2026-12-02', 'lend', 100, '阿玲'), L('2026-12-04', 'lend', 200, '阿玲'), L('2026-12-04', 'lend', 30, '阿玲'), L('2026-12-06', 'collect', 50, '阿玲'),
    L('2026-12-08', 'lend', 999, '阿玲', { deleted: true }), L('2026-12-05', 'lend', 80, '小李'), L('2026-12-07', 'borrow', 20, '阿玲'), L('2026-12-10', 'repay', 30, '阿玲'), L('2026-12-01', 'lend', 10, '')];
  const B = C.loanBook(recs, '阿玲');
  assert.deepEqual([B.out.upN, B.out.upDays, B.out.upFen, B.out.downN, B.out.downFen, B.out.leftFen], [4, 3, 39000, 1, 5000, 34000]);
  assert.deepEqual([B.in.upFen, B.in.downFen, B.in.leftFen], [2000, 3000, 0]);                 // 多还了的不写成负数
  assert.deepEqual(B.list.filter(x => x.side === 'out').map(x => x.leftFen / 100), [100, 300, 330, 280, 340]);
  assert.equal(C.loanSummary(recs).people['阿玲'].owedFen, B.out.leftFen);                      // 和卡片上的总数对得上
  assert.equal(C.loanBook(recs, '没写名字').list.length, 1);
  assert.equal(C.loanBook(recs, '谁也不是').list.length, 0);
});
