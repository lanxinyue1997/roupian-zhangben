/* store.test.js —— 验证备份合并不会丢数据、不会重复 */
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./store.js').Store;

test('合并：新的加进来，重复的不加', () => {
  const mine = [{ id: 'a', ts: 1 }, { id: 'b', ts: 2 }];
  const theirs = [{ id: 'b', ts: 2 }, { id: 'c', ts: 3 }];
  const m = S.mergeRecords(mine, theirs);
  assert.deepEqual(m.records.map(r => r.id), ['a', 'b', 'c']);
  assert.equal(m.added, 1);
  assert.equal(m.updated, 0);
});

test('合并：同一条记录，以最后改动的为准（删除也算改动）', () => {
  const mine = [{ id: 'a', ts: 1, qty: 1 }];
  const theirsDeleted = [{ id: 'a', ts: 1, qty: 1, deleted: true, deletedTs: 9 }];
  assert.equal(S.mergeRecords(mine, theirsDeleted).records[0].deleted, true);
  // 反过来：我这边删了，备份里是旧的 → 保持删除
  const m2 = S.mergeRecords(theirsDeleted, mine);
  assert.equal(m2.records[0].deleted, true);
  assert.equal(m2.updated, 0);
});

test('认出不是备份的文件', () => {
  assert.ok(S.parseBackup('乱七八糟').error);
  assert.ok(S.parseBackup('{"a":1}').error);
  const ok = S.parseBackup(JSON.stringify({ version: 1, settings: {}, records: [{ id: 'x', date: '2026-12-01' }, { id: 'y', date: '2026-12-05' }] }));
  assert.equal(ok.count, 2);
  assert.equal(ok.first, '2026-12-01');
  assert.equal(ok.last, '2026-12-05');
});

test('删错了撤销：找回来以后，合并备份时“找回”比“删除”新', () => {
  const deleted = [{ id: 'a', ts: 1, qty: 1, deleted: true, deletedTs: 5 }];
  const restored = [{ id: 'a', ts: 1, qty: 1, changedTs: 8 }];
  assert.equal(S.mergeRecords(deleted, restored).records[0].deleted, undefined);
  assert.equal(S.mergeRecords(restored, deleted).records[0].changedTs, 8);   // 旧的删除不会盖掉
});
