// AI 记账的检查规则：AI 回什么都不怕，记进账本的一定是对得上的
const test = require('node:test');
const assert = require('node:assert');
const Ai = require('./ai-core.js');

const ctx = {
  today: '2026-12-08', weekday: '周二', nowHM: '10:20', periods: { am: '02:00', noon: '10:30', pm: '16:00' },
  products: [
    { id: 'p1', name: '福鼎肉片汤', unit: '碗', skus: [{ id: 's1', name: '小碗', priceFen: 1000 }, { id: 's2', name: '中碗', priceFen: 1300 }, { id: 's3', name: '大碗', priceFen: 1600 }] },
    { id: 'p2', name: '小笼包', unit: '笼', skus: [{ id: 's4', name: '默认', priceFen: 800 }] }
  ],
  purchaseCats: [['meat', '肉'], ['noodle', '粉面'], ['gas', '燃气'], ['other', '其他']],
  lifeOut: [['food', '餐饮'], ['veg', '买菜'], ['other', '其他']],
  lifeIn: [['salary', '工资'], ['other', '其他']]
};

test('AI 记账：卖货按规格编号记，单价用账本里的，不用 AI 说的', () => {
  const r = Ai.normalize({ reply: '记好了', items: [{ kind: 'sale', sku: 's2', qty: 20, period: 'am', priceFen: 1 }] }, ctx);
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0], { kind: 'sale', productId: 'p1', productName: '福鼎肉片汤', unit: '碗', skuId: 's2', skuName: '中碗', qty: 20, priceFen: 1300, date: '2026-12-08', period: 'am' });
  assert.equal(r.reply, '记好了');
});

test('AI 记账：编号写错时按名字找；只有一个规格的商品写商品名就行', () => {
  const r = Ai.normalize({ items: [{ kind: 'sale', sku: 'x', name: '福鼎肉片汤大碗', qty: 3 }, { kind: 'sale', name: '小笼包', qty: 2 }] }, ctx);
  assert.deepEqual(r.items.map(x => x.skuId), ['s3', 's4']);
  assert.equal(r.items[1].period, null);
});

test('AI 记账：对不上的商品、乱写的份数不记，并说为什么', () => {
  const r = Ai.normalize({ items: [{ kind: 'sale', sku: 'zz', name: '豆浆', qty: 2 }, { kind: 'sale', sku: 's1', qty: 2.5 }, { kind: 'sale', sku: 's1', qty: 0 }, { kind: 'sale', name: '福鼎肉片汤', qty: 3 }] }, ctx);
  assert.equal(r.items.length, 0);
  assert.equal(r.skipped.length, 4);
  assert.match(r.skipped[0], /豆浆/);
});

test('AI 记账：金额要大于 0、不超过 1000 万；“12.5元”这种也认', () => {
  assert.equal(Ai.toFen('12.5元'), 1250);
  assert.equal(Ai.toFen('¥1,200'), 120000);
  assert.equal(Ai.toFen(0.1 + 0.2), 30);
  assert.ok(isNaN(Ai.toFen(0)));
  assert.ok(isNaN(Ai.toFen(-5)));
  assert.ok(isNaN(Ai.toFen('abc')));
  assert.ok(isNaN(Ai.toFen(true)));
  assert.ok(isNaN(Ai.toFen(null)));
  assert.ok(isNaN(Ai.toFen(20000000)));
  const r = Ai.normalize({ items: [{ kind: 'purchase', cat: 'meat', amount: -3 }, { kind: 'life', dir: 'out', cat: 'food', amount: '' }] }, ctx);
  assert.equal(r.items.length, 0);
  assert.equal(r.skipped.length, 2);
});

test('AI 记账：日期不能是以后、不能早于一年前，2 月 30 日这种当今天', () => {
  assert.equal(Ai.okDate('2026-12-07', '2026-12-08'), '2026-12-07');
  assert.equal(Ai.okDate('2026-12-09', '2026-12-08'), '2026-12-08');
  assert.equal(Ai.okDate('2025-11-01', '2026-12-08'), '2026-12-08');
  assert.equal(Ai.okDate('2026-02-30', '2026-12-08'), '2026-12-08');
  assert.equal(Ai.okDate('昨天', '2026-12-08'), '2026-12-08');
  assert.equal(Ai.okDate(undefined, '2026-12-08'), '2026-12-08');
});

test('AI 记账：进货、家里开销、借还；分类对不上记“其他”，借还没写名字不记', () => {
  const r = Ai.normalize({ items: [
    { kind: 'purchase', cat: 'meat', amount: 200, product: 'p1', note: '猪后腿', date: '2026-12-07' },
    { kind: 'purchase', cat: 'xxx', amount: 30, name: '塑料袋' },
    { kind: 'purchase', cat: 'other', amount: 3000, tool: true, note: '新摊车' },
    { kind: 'life', dir: 'out', cat: 'veg', amount: 35 },
    { kind: 'life', dir: 'in', cat: 'nope', amount: 100 },
    { kind: 'income', amount: 300, period: 'pm' },
    { kind: 'loan', cat: 'borrow', who: '张姐', amount: 2000 },
    { kind: 'loan', cat: 'lend', who: '', amount: 50 },
    { kind: 'loan', cat: 'gift', who: '李哥', amount: 50 },
    { kind: 'weird', amount: 5 }
  ] }, ctx);
  assert.deepEqual(r.items.map(x => x.kind), ['purchase', 'purchase', 'purchase', 'life', 'life', 'income', 'loan']);
  assert.deepEqual(r.items[0], { kind: 'purchase', cat: 'meat', amountFen: 20000, note: '猪后腿', tool: null, date: '2026-12-07', again: false });
  assert.equal(r.items[1].cat, ''); assert.equal(r.items[1].note, '塑料袋');
  assert.equal(r.items[2].tool, true);
  assert.equal(r.items[4].cat, 'other'); assert.equal(r.items[4].dir, 'in');
  assert.equal(r.items[5].period, 'pm');
  assert.equal(r.items[6].dir, 'in'); assert.equal(r.items[6].who, '张姐');
  assert.equal(r.skipped.length, 2);
});

test('AI 记账：AI 回的不是 JSON、或者包了一层 ```json``` 也能读', () => {
  assert.deepEqual(Ai.parse('{"reply":"好"}'), { reply: '好' });
  assert.deepEqual(Ai.parse('好的：\n```json\n{"reply":"好","items":[]}\n```'), { reply: '好', items: [] });
  assert.equal(Ai.parse('我不知道'), null);
  const r = Ai.normalize(null, ctx);
  assert.equal(r.items.length, 0); assert.equal(r.skipped.length, 1);
  assert.equal(Ai.normalize({ items: 'x' }, ctx).items.length, 0);
});

test('AI 记账：说明书里有商品编号、价格、今天日期和时段', () => {
  const s = Ai.systemPrompt(Object.assign({ summary: '今天营业额 ¥52' }, ctx));
  assert.match(s, /中碗 ¥13 \[sku=s2\]/);
  assert.match(s, /小笼包 ¥8 \[sku=s4\]/);
  assert.match(s, /2026-12-08（周二）/);
  assert.match(s, /午市从 10:30/);
  assert.match(s, /今天营业额 ¥52/);
  assert.match(s, /JSON/);
});

// ---- v18：小管家能删、能改、能整理货架 ----
const ctx2 = Object.assign({}, ctx, {
  recIds: {
    r_a: { type: 'sale' }, r_b: { type: 'purchase' }, r_c: { type: 'life', dir: 'out', cat: 'veg' },
    r_d: { type: 'extra' }, r_e: { type: 'life', dir: 'in', cat: 'borrow' }
  }
});

test('小管家删账：只能删给它看过的；一次最多动 200 笔', () => {
  const r = Ai.normalize({ items: [{ kind: 'del', id: 'r_a' }, { kind: 'del', id: 'r_zzz' }, { kind: 'del' }, { kind: 'del', id: 'constructor' }] }, ctx2);
  assert.deepEqual(r.items, [{ kind: 'del', ids: ['r_a'] }]);
  assert.equal(r.skipped.length, 3);
  const recIds = {}; for (let i = 1; i <= 250; i++) recIds['k' + i] = { id: 'r' + i, type: 'sale', date: '2026-12-08' };
  const big = Object.assign({}, ctx, { recIds });
  assert.equal(Ai.normalize({ items: [{ kind: 'del', id: 'k1~k200' }] }, big).items[0].ids.length, 200);
  const over = Ai.normalize({ items: [{ kind: 'del', id: 'k1~k250' }] }, big);
  assert.equal(over.items.length, 0); assert.match(over.skipped[0], /200/);
  const two = Ai.normalize({ items: [{ kind: 'del', id: 'k1~k150' }, { kind: 'del', id: 'k151~k250' }] }, big);
  assert.equal(two.items.length, 1);
});

test('小管家：编号可以写一串（k3~k6、数组、逗号隔开），重复的只算一次', () => {
  assert.deepEqual(Ai.expandIds('k3~k6'), ['k3', 'k4', 'k5', 'k6']);
  assert.deepEqual(Ai.expandIds(['k1', 'k2-4', 'k1,k9']), ['k1', 'k2', 'k3', 'k4', 'k9']);
  assert.deepEqual(Ai.expandIds('k9~k3'), []);
  assert.equal(Ai.expandIds('k1~k99999').length, 1000);
  assert.deepEqual(Ai.expandIds(null), []);
});

test('小管家改账：只改说了的；卖的改份数，买的改金额；乱改的不改', () => {
  const r = Ai.normalize({ items: [
    { kind: 'edit', id: 'r_a', qty: 6, period: 'noon' },
    { kind: 'edit', id: 'r_b', amount: '180元', note: '五花肉', cat: 'meat', tool: false },
    { kind: 'edit', id: 'r_c', cat: 'food' },
    { kind: 'edit', id: 'r_a', sku: 's3' },
    { kind: 'edit', id: 'r_a', price: 12, time: '19:5' },
    { kind: 'edit', id: 'r_a', price: 12, time: '9:05' },
    { kind: 'edit', id: 'r_a', amount: 50 },
    { kind: 'edit', id: 'r_b', qty: 3 },
    { kind: 'edit', id: 'r_c', cat: 'salary' },
    { kind: 'edit', id: 'r_d' },
    { kind: 'edit', id: 'r_d', date: '2027-01-01' }
  ] }, ctx2);
  assert.deepEqual(r.items, [
    { kind: 'edit', list: [{ id: 'r_a', patch: { qty: 6, session: 'noon', periodManual: true } }] },
    { kind: 'edit', list: [{ id: 'r_b', patch: { amountFen: 18000, note: '五花肉', oneTime: false, category: 'meat' } }] },
    { kind: 'edit', list: [{ id: 'r_c', patch: { cat: 'food' } }] },
    { kind: 'edit', list: [{ id: 'r_a', patch: { productId: 'p1', productName: '福鼎肉片汤', skuId: 's3', skuName: '大碗', priceFen: 1600 } }] },
    { kind: 'edit', list: [{ id: 'r_a', patch: { priceFen: 1200, time: '09:05' } }] }
  ]);
  assert.equal(r.skipped.length, 6);
});

test('小管家改账：好几笔一起改；卖的改到别的日子，就不再算在原来那一趟里', () => {
  const c = Object.assign({}, ctx, { recIds: { k1: { id: 'r1', type: 'sale', date: '2026-12-08' }, k2: { id: 'r2', type: 'purchase', date: '2026-12-08' } } });
  const r = Ai.normalize({ items: [{ kind: 'edit', id: ['k1', 'k2', 'k7'], date: '2026-12-07' }] }, c);
  assert.deepEqual(r.items[0].list, [
    { id: 'r1', patch: { date: '2026-12-07', trip: '', noTime: true, at: undefined, periodManual: true } },
    { id: 'r2', patch: { date: '2026-12-07' } }
  ]);
  assert.match(r.skipped[0], /1 笔没找到/);
});

test('小管家：补记的营业额改成当天总数；那天已经有总数的不行', () => {
  const c = Object.assign({}, ctx, { totals: { '2026-12-06': 1 }, recIds: {
    k1: { id: 'r1', type: 'extra', date: '2026-12-07' }, k2: { id: 'r2', type: 'extra', date: '2026-12-06' }, k3: { id: 'r3', type: 'extra', total: true, date: '2026-12-06' }, k4: { id: 'r4', type: 'sale', date: '2026-12-06' } } });
  const r = Ai.normalize({ items: [{ kind: 'edit', id: 'k1', total: true }, { kind: 'edit', id: 'k2', total: true }, { kind: 'edit', id: 'k3', total: false }, { kind: 'edit', id: 'k4', total: true }] }, c);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].list[0].patch.total, true);
  assert.ok('total' in r.items[1].list[0].patch); assert.equal(r.items[1].list[0].patch.total, undefined);
  assert.equal(r.skipped.length, 2);
});

test('小管家：一共收了、买东西（材料还是工具、重复的要再说一次）', () => {
  const r = Ai.normalize({ items: [{ kind: 'total', amount: 380 }, { kind: 'total', amount: 0 }, { kind: 'purchase', amount: 146, note: '茶叶', again: true }, { kind: 'purchase', amount: 146, cat: 'meat' }, { kind: 'purchase', amount: 20 }] },
    Object.assign({}, ctx, { bizToday: '2026-12-07' }));
  assert.deepEqual(r.items[0], { kind: 'total', amountFen: 38000, date: '2026-12-07' });   // 过了零点还没收摊，算前一天
  assert.equal(r.items[1].again, true); assert.equal(r.items[1].tool, null);
  assert.equal(r.items[2].note, '肉');
  assert.equal(r.skipped.length, 2);
});

test('小管家：出摊、收摊、改出摊时间、补一趟、没出摊', () => {
  const c = Object.assign({}, ctx, { recIds: { k1: { id: 't1', type: 'trip', date: '2026-12-07' }, k2: { id: 'r2', type: 'sale', date: '2026-12-07' } } });
  const r = Ai.normalize({ items: [
    { kind: 'open', place: '学校门口' }, { kind: 'close', end: '23:10' }, { kind: 'trip', id: 'k1', end: '1:30' },
    { kind: 'trip', date: '2026-12-06', start: '17:00', end: '22:00', place: '夜市' },
    { kind: 'trip', id: 'k2', end: '22:00' }, { kind: 'trip', id: 'k1' }, { kind: 'trip', date: '2026-12-06', start: '17:00' }, { kind: 'trip', id: 'k1', end: '25:00' },
    { kind: 'rest', date: '2026-12-05', reason: 'rain' }, { kind: 'rest', reason: 'xx', note: '赶集' }, { kind: 'unrest', date: '2026-12-05' }
  ] }, c);
  assert.deepEqual(r.items, [
    { kind: 'open', place: '学校门口' }, { kind: 'close', end: '23:10' }, { kind: 'trip', end: '01:30', id: 't1' },
    { kind: 'trip', start: '17:00', end: '22:00', place: '夜市', date: '2026-12-06' },
    { kind: 'rest', date: '2026-12-05', reason: 'rain', note: '' }, { kind: 'rest', date: '2026-12-08', reason: 'other', note: '赶集' }, { kind: 'unrest', date: '2026-12-05' }
  ]);
  assert.equal(r.skipped.length, 4);
});

test('小管家：目标、成本占几成、开张投入、时段、地点、分类', () => {
  const r = Ai.normalize({ items: [
    { kind: 'goal', type: 'revenue', value: 500 }, { kind: 'goal', type: 'bowls', value: 60, everyday: false }, { kind: 'goal', type: 'revenue', value: -1 },
    { kind: 'cost', pct: 45, why: '肉和粉一碗 5 块' }, { kind: 'cost', pct: null }, { kind: 'cost', pct: 300 }, { kind: 'cost' },
    { kind: 'invest', same: true }, { kind: 'invest' },
    { kind: 'periods', pm: '17:00' }, { kind: 'periods', pm: '9:00' },
    { kind: 'place', op: 'rename', name: '学校', to: '学校门口' }, { kind: 'place', op: 'rename', name: '学校' },
    { kind: 'cat', op: 'add', name: '加油' }
  ] }, ctx);
  assert.deepEqual(r.items, [
    { kind: 'goal', type: 'revenue', everyday: true, revenueFen: 50000, bowls: 0 }, { kind: 'goal', type: 'bowls', everyday: false, bowls: 60, revenueFen: 0 },
    { kind: 'cost', pct: 45, why: '肉和粉一碗 5 块' }, { kind: 'cost', pct: null, why: '' },
    { kind: 'invest', same: true },
    { kind: 'periods', am: '02:00', noon: '10:30', pm: '17:00' },
    { kind: 'place', op: 'rename', name: '学校', to: '学校门口' },
    { kind: 'cat', op: 'add', dir: 'out', name: '加油', to: '' }
  ]);
  assert.equal(r.skipped.length, 6);
});

test('小管家：下架、改名、设主打；只剩一个规格的删不了', () => {
  const r = Ai.normalize({ items: [{ kind: 'delSku', sku: 's1' }, { kind: 'delSku', sku: 's4' }, { kind: 'delProduct', product: 'p2' }, { kind: 'rename', product: 'p2', name: '小笼' }, { kind: 'rename', sku: 's1', name: '迷你碗' }, { kind: 'main', sku: 's2' }, { kind: 'rename', product: 'p2' }] }, ctx);
  assert.deepEqual(r.items.map(x => x.kind), ['delSku', 'delProduct', 'rename', 'rename', 'main']);
  assert.equal(r.items[3].skuId, 's1');
  assert.equal(r.skipped.length, 2);
});

test('小管家翻账：look 只认日子和名字', () => {
  assert.deepEqual(Ai.okLook({ from: '2026-10-01', to: '2026-10-31' }, '2026-12-08'), { from: '2026-10-01', to: '2026-10-31', find: '' });
  assert.deepEqual(Ai.okLook({ find: '茶叶' }, '2026-12-08'), { from: '0000-00-00', to: '2026-12-08', find: '茶叶' });
  assert.deepEqual(Ai.okLook({ from: '2026-12-01', to: '2027-01-01' }, '2026-12-08'), { from: '2026-12-01', to: '2026-12-08', find: '' });
  assert.equal(Ai.okLook({ from: '上个月' }, '2026-12-08'), null);
  assert.equal(Ai.okLook(null, '2026-12-08'), null);
  assert.equal(Ai.okLook({ from: '2026-12-08', to: '2026-12-01' }, '2026-12-08'), null);
});

test('整理货架：改价格、加规格、加商品，重名和乱价不做', () => {
  const r = Ai.normalize({ items: [
    { kind: 'price', sku: 's2', price: 14 },
    { kind: 'price', sku: 's2', price: 0 },
    { kind: 'price', name: '豆浆', price: 3 },
    { kind: 'addSku', product: 'p1', name: '特大碗', price: 20 },
    { kind: 'addSku', product: 'p1', name: '中碗', price: 20 },
    { kind: 'addProduct', name: '豆浆', unit: '杯', sizes: [{ name: '默认', price: 3 }] },
    { kind: 'addProduct', name: '馄饨', unit: '碗', sizes: [{ name: '小碗', price: 8 }, { name: '大碗', price: 'abc' }] },
    { kind: 'addProduct', name: '小笼包', price: 8 },
    { kind: 'addProduct', name: '茶叶蛋', price: 2.5 }
  ] }, ctx2);
  assert.deepEqual(r.items, [
    { kind: 'price', productId: 'p1', skuId: 's2', priceFen: 1400 },
    { kind: 'addSku', productId: 'p1', name: '特大碗', priceFen: 2000 },
    { kind: 'addProduct', name: '豆浆', unit: '杯', skus: [{ name: '默认', priceFen: 300 }] },
    { kind: 'addProduct', name: '茶叶蛋', unit: '份', skus: [{ name: '默认', priceFen: 250 }] }
  ]);
  assert.equal(r.skipped.length, 5);
});

test('说明书：称呼、家里人交代的话、看板和最近的账都写进去', () => {
  const sp = Ai.systemPrompt(Object.assign({}, ctx2, { callName: '妈', extra: '我妈耳朵不好，字说大点', summary: '今天摊上：营业额 ¥100', board: '最值得看的：晚市收得多', recent: 'k1|卖 中碗×1', audit: '- 茶叶记了两次 [k3,k9]', screen: '预估利润 没显示数', looked: '合计：材料 ¥291.5' }));
  assert.match(sp, /称呼对方为「妈」/);
  assert.match(sp, /我妈耳朵不好/);
  assert.match(sp, /晚市收得多/);
  assert.match(sp, /k1\|卖/);
  assert.match(sp, /茶叶记了两次/);
  assert.match(sp, /预估利润 没显示数/);
  assert.match(sp, /合计：材料 ¥291.5/);
  assert.match(sp, /回本：投进去的钱/);
  assert.match(sp, /「\+」/);
  assert.doesNotMatch(sp, /\n\n\n/);
});

test('回话：结论、分条、下一步按钮；星号和序号去掉，太长的按钮不要', () => {
  const r = Ai.normalize({ main: '**这个月剩下 ¥1234**', points: ['1. 收了：¥4000', '- 买材料：¥2766', '', 5], reply: '早点歇着', ask: '', next: ['钱花在哪了', '钱花在哪了', { text: '带我去看', go: 'board' }, { go: 'backup' }, { text: '去乱七八糟的地方', go: 'http://x' }, '一二三四五六七八九十一二三四五六七八九十一二三'] }, ctx);
  assert.equal(r.main, '这个月剩下 ¥1234');
  assert.deepEqual(r.points.slice(0, 2), ['收了：¥4000', '买材料：¥2766']);
  assert.equal(r.reply, '早点歇着');
  assert.deepEqual(r.next, [{ t: '钱花在哪了' }, { t: '带我去看', go: 'board' }, { t: '去存一份', go: 'backup' }]);
  assert.deepEqual(Ai.normalize({ next: [{ text: '看看', go: 'constructor' }] }, ctx).next, [{ t: '看看' }]);
});

test('回话：写成一大段也拆开；短的闲聊不拆；同一个问题不重复', () => {
  const r = Ai.normalize({ reply: '一碗成本大概 4 块。\n1. 肉：3 块\n2、配料：1 块\n这是估的。' }, ctx);
  assert.equal(r.main, '一碗成本大概 4 块。');
  assert.deepEqual(r.points, ['肉：3 块', '配料：1 块']);
  assert.equal(r.reply, '这是估的。');
  const chat = Ai.normalize({ reply: '好呀，多穿点。' }, ctx);
  assert.deepEqual([chat.main, chat.points, chat.reply], ['', [], '好呀，多穿点。']);
  const same = Ai.normalize({ main: '要核对一下', reply: '有一笔像记重了。要删掉吗？', ask: '要删掉吗？' }, ctx);
  assert.deepEqual([same.reply, same.ask], ['有一笔像记重了。', '要删掉吗？']);
  // 第一句太长就不当结论，原样留着，一个字不丢
  const long = '这句话特别长'.repeat(12) + '。';
  assert.equal(Ai.normalize({ reply: long }, ctx).main + Ai.normalize({ reply: long }, ctx).reply, long);
});

test('记住家里的事：不重复记，只能忘掉已经记住的', () => {
  const c = Object.assign({}, ctx, { facts: [{ id: 'm1', text: '猪肉 15 块一斤' }] });
  const r = Ai.normalize({ items: [{ kind: 'remember', text: '猪肉 15 块一斤' }, { kind: 'remember', text: '周三不出摊' }, { kind: 'forget', id: 'm1' }, { kind: 'forget', id: 'm9' }] }, c);
  assert.deepEqual(r.items, [{ kind: 'remember', text: '周三不出摊' }, { kind: 'forget', id: 'm1' }]);
  assert.equal(r.skipped.length, 1);
  assert.match(Ai.systemPrompt(Object.assign({}, ctx2, { facts: c.facts })), /m1\|猪肉 15 块一斤/);
});

test('摊上的品类：能加能藏，记得是材料还是工具大件', () => {
  const r = Ai.normalize({ items: [{ kind: 'cat', op: 'add', dir: 'buy', name: '豆腐' }, { kind: 'cat', op: 'add', dir: 'buy', name: '冰柜', tool: true }, { kind: 'cat', op: 'add', dir: '乱写', name: '加油' }] }, ctx);
  assert.deepEqual(r.items.map(x => [x.dir, x.name, x.tool]), [['buy', '豆腐', undefined], ['buy', '冰柜', true], ['out', '加油', undefined]]);
});

// ---------- v26：挪地方、小标签 ----------
const mctx = Object.assign({}, ctx, { recIds: {
  k1: { id: 'a', type: 'life', date: '2026-12-08', dir: 'out', cat: 'other', note: '借给小李', who: '', sub: '' },
  k2: { id: 'b', type: 'purchase', date: '2026-12-08', note: '孩子补习', who: '' },
  k3: { id: 'c', type: 'life', date: '2026-12-08', dir: 'out', cat: 'veg', note: '', who: '', sub: '鸡蛋' },
  k4: { id: 'd', type: 'sale', date: '2026-12-08' },
  k5: { id: 'e', type: 'life', date: '2026-12-08', dir: 'out', cat: 'lend', note: '', who: '阿玲' }
} });
const one = it => { const r = Ai.normalize({ items: [Object.assign({ kind: 'edit' }, it)] }, mctx); return r.items.length ? r.items[0].list[0].patch : r.skipped.join(); };

test('小管家挪账：挪到借还要有方向和人，备注里有名字就认出来', () => {
  const p = one({ id: 'k1', to: 'loan', cat: 'lend' });
  assert.deepEqual([p.type, p.cat, p.dir, p.who, p.note], ['life', 'lend', 'out', '小李', '']);
  assert.match(one({ id: 'k1', to: 'loan' }), /谁借谁/);
  assert.match(one({ id: 'k3', to: 'loan', cat: 'lend' }), /要写是谁/);
});
test('小管家挪账：家里 ↔ 摊上，不该留的字段去掉', () => {
  const a = one({ id: 'k2', to: 'home', cat: 'food', sub: '早饭' });
  assert.deepEqual([a.type, a.dir, a.cat, a.sub, 'oneTime' in a && a.oneTime === undefined, 'category' in a && a.category === undefined], ['life', 'out', 'food', '早饭', true, true]);
  const b = one({ id: 'k3', to: 'stall' });           // 没写备注，就拿小标签当买了什么
  assert.deepEqual([b.type, b.note, b.cat, b.sub], ['purchase', '鸡蛋', undefined, undefined]);
  const c = one({ id: 'k5', to: 'home', cat: 'veg' });   // 从借还挪出来，人名写进备注
  assert.deepEqual([c.type, c.cat, c.who, c.note], ['life', 'veg', undefined, '阿玲']);
  assert.match(one({ id: 'k4', to: 'home' }), /不能挪/);
  assert.match(one({ id: 'k1', to: 'moon' }), /挪到哪/);
});
test('小管家挪账：一边挪一边改金额、日期也行', () => {
  const p = one({ id: 'k1', to: 'loan', cat: 'lend', who: '小李', amount: 300, date: '2026-12-07' });
  assert.deepEqual([p.cat, p.amountFen, p.date], ['lend', 30000, '2026-12-07']);
});
test('小标签：记的时候带上；换了分类，旧标签去掉；借还没有小标签', () => {
  const r = Ai.normalize({ items: [{ kind: 'life', dir: 'out', cat: 'food', sub: '早饭', amount: 8 }] }, mctx).items[0];
  assert.equal(r.sub, '早饭');
  assert.deepEqual(one({ id: 'k3', sub: '青菜' }), { sub: '青菜' });
  const p = one({ id: 'k3', cat: 'food' });
  assert.ok(p.cat === 'food' && 'sub' in p && p.sub === undefined);
  assert.match(one({ id: 'k5', sub: '早饭' }), /小标签/);
});
test('说明书里写了小标签和怎么挪', () => {
  const t = Ai.systemPrompt(Object.assign({}, mctx, { lifeOut: [['food', '餐饮', ['早饭', '午饭']], ['other', '其他', []]] }));
  assert.match(t, /餐饮=food（早饭、午饭）/); assert.match(t, /"to":"loan\|stall\|home"/);
});
