/* check.test.js —— 查一查：该提的提，不该提的别烦人 */
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./check.js').Check, C = require('./calc.js');

let n = 0;
const life = (note, o) => Object.assign({ id: 'r' + (++n), ts: n, type: 'life', date: '2026-12-08', dir: 'out', cat: 'other', amountFen: 50000, note }, o);
const buy = (note, o) => Object.assign({ id: 'r' + (++n), ts: n, type: 'purchase', date: '2026-12-08', category: C.guessCat(note), oneTime: C.isTool(note), amountFen: 12000, note }, o);
const rule = (r, st, more) => { const x = K.scan((more || []).concat(r), st || {}, { ids: [r.id] })[0]; return x ? x.rule : ''; };
/** 照建议改完以后的样子（undefined 的字段去掉，和存的时候一样） */
const after = (r, x) => { const q = Object.assign({}, r, x.patch); Object.keys(q).forEach(k => q[k] === undefined && delete q[k]); return q; };

test('像借钱还钱的：认得出方向和人名', () => {
  const one = (note, o) => { const r = life(note, o), x = K.scan([r], {})[0]; return [x.rule, x.patch.cat, x.patch.who, x.patch.dir, x.need]; };
  assert.deepEqual(one('借给小李'), ['loan', 'lend', '小李', 'out', false]);
  assert.deepEqual(one('还小李的钱'), ['loan', 'repay', '小李', 'out', false]);
  assert.deepEqual(one('小李还我钱', { dir: 'in' }), ['loan', 'collect', '小李', 'in', false]);
  assert.deepEqual(one('借的', { dir: 'in' }), ['loan', 'borrow', '', 'in', true]);          // 没写是谁：要问
  // 买东西那边写了「借给」的，也认得
  assert.equal(rule(buy('借给阿玲')), 'loan');
  // 名字有一长串字的，按以前记过的人认
  const old = life('', { cat: 'lend', who: '隔壁王姐' });
  assert.equal(K.scan([old, life('借隔壁王姐应急用')], {})[0].patch.who, '隔壁王姐');
});

test('还花呗、退还、借书这些不算借还', () => {
  for (const t of ['还花呗', '还信用卡', '退还押金', '借书', '还有一点水果', '房贷', '充电宝']) assert.notEqual(rule(life(t)), 'loan', t);
});

test('家里和摊上放反了的，挪过去以后字段是干净的', () => {
  const r = life('肉圆粉 5斤', { cat: 'daily', sub: '厨房用的' }), x = K.scan([r], {})[0], q = after(r, x);
  assert.equal(x.rule, 'stall');
  assert.deepEqual([q.type, q.note, q.oneTime, q.category], ['purchase', '肉圆粉 5斤', false, 'noodle']);
  assert.ok(!('dir' in q) && !('cat' in q) && !('sub' in q));
  const b = buy('孩子补习班'), y = K.scan([b], {})[0], z = after(b, y);
  assert.deepEqual([y.rule, z.type, z.dir, z.cat, z.note], ['home', 'life', 'out', 'kid', '孩子补习班']);
  assert.ok(!('oneTime' in z) && !('category' in z));
  // 两边都可能买的不提：猪肉、青菜、鸡蛋、煤气
  for (const t of ['猪肉', '青菜', '鸡蛋 2斤', '煤气']) { assert.equal(rule(life(t, { cat: 'veg' })), '', t); assert.equal(rule(buy(t)), '', t); }
});

test('摊上自己加过的品类，记到家里也认得', () => {
  const st = { customCats: [{ id: 'c1', book: 'buy', name: '葱油', icon: 'oil', kind: 'use' }] }, r = life('葱油 2瓶', { cat: 'daily' }), x = K.scan([r], st)[0];
  assert.deepEqual([x.rule, x.patch.category, x.patch.oneTime], ['stall', 'c1', false]);
});

test('分类放错了：记成别的类才提；自己加的分类、一直这么记的不提', () => {
  assert.equal(rule(life('打车')), 'cat');
  assert.equal(rule(life('打车', { cat: 'bus' })), '');
  assert.equal(rule(life('工资', { dir: 'in' })), 'cat');
  assert.equal(rule(life('打车', { cat: 'my1' }), { customCats: [{ id: 'my1', book: 'out', name: '上班' }] }), '');
  const same = [1, 2, 3, 4].map(() => life('奶茶', { cat: 'shop', date: '2026-11-0' + (n % 9 + 1) }));
  assert.equal(rule(life('奶茶', { cat: 'shop' }), {}, same), '');
});

test('能用很久的记成了材料、同一天记了两遍', () => {
  assert.equal(rule(buy('折叠桌', { oneTime: false })), 'tool');
  assert.equal(rule(buy('折叠桌')), '');
  const a = buy('茶叶'), b = buy('茶叶'), x = K.scan([a, b], {});
  assert.deepEqual([x.length, x[0].rule, x[0].id, x[0].twin, x[0].del], [1, 'dup', b.id, a.id, true]);
  assert.equal(K.scan([buy('茶叶'), buy('茶叶', { date: '2026-12-09' })], {}).length, 0);        // 隔天又买，不算
  assert.equal(K.scan([life('', { cat: 'bus', amountFen: 200 }), life('', { cat: 'bus', amountFen: 200 })], {}).length, 0);   // 坐两趟公交
});

test('说过「没记错」的不再提；删掉的不看', () => {
  const r = life('借给小李');
  assert.equal(K.scan([r], { seen: { [r.id]: 1 } }).length, 0);
  assert.equal(K.scan([Object.assign({}, r, { deleted: true })], {}).length, 0);
});
