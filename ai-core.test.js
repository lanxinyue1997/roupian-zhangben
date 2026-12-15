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
    { kind: 'purchase', cat: 'other', amount: 3000, product: 'once', note: '新摊车' },
    { kind: 'life', dir: 'out', cat: 'veg', amount: 35 },
    { kind: 'life', dir: 'in', cat: 'nope', amount: 100 },
    { kind: 'income', amount: 300, period: 'pm' },
    { kind: 'loan', cat: 'borrow', who: '张姐', amount: 2000 },
    { kind: 'loan', cat: 'lend', who: '', amount: 50 },
    { kind: 'loan', cat: 'gift', who: '李哥', amount: 50 },
    { kind: 'weird', amount: 5 }
  ] }, ctx);
  assert.deepEqual(r.items.map(x => x.kind), ['purchase', 'purchase', 'purchase', 'life', 'life', 'income', 'loan']);
  assert.deepEqual(r.items[0], { kind: 'purchase', cat: 'meat', amountFen: 20000, note: '猪后腿', product: 'p1', date: '2026-12-07' });
  assert.equal(r.items[1].cat, 'other'); assert.equal(r.items[1].note, '塑料袋');
  assert.equal(r.items[2].product, '__once');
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
