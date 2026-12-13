// 生成「看板」用的演示账：2026-11-01 ~ 12-07，按 v14 的方式记（开始出摊/收摊、每碗 +1、地点、没出摊）。
// 全是假数据，用固定的随机种子，每次生成都一样。
// 用法：node tools/tutorial/make-demo-board.js   → 写到 tools/tutorial/demo-board.json
const fs = require('fs');
const DIR = __dirname + '/';
const base = JSON.parse(fs.readFileSync(DIR + 'demo-data.json', 'utf8'));
const C = require('../../calc.js');

let seed = 20261213;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const poisson = l => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };

const settings = JSON.parse(JSON.stringify(base.settings));
settings.periods = { am: '02:00', noon: '10:30', pm: '16:00' };
settings.places = [
  { id: 'plA', name: '菜市场门口', usedTs: 0 },
  { id: 'plB', name: '小区东门', usedTs: 0 },
  { id: 'plC', name: '夜市路口', usedTs: 0 }
];
const P = settings.products, soup = P[0], bun = P[1], egg = P[2];
const recs = [];
let n = 0;
const id = p => p + (n++).toString(36);
const at = (date, h, m) => { const [y, mo, d] = date.split('-').map(Number); return new Date(y, mo - 1, d, h, m || 0).getTime(); };

// 没出摊的日子
const REST = { '2026-11-09': 'rain', '2026-11-16': 'rain', '2026-11-20': 'car', '2026-11-21': 'car', '2026-11-27': 'sick', '2026-12-03': 'rain' };
// 每小时平均卖几碗（不同钟点、不同地方）
const AM = { 6: 4, 7: 11, 8: 9, 9: 5, 10: 2 };            // 菜市场门口，早上
const NOON = { 11: 3, 12: 5, 13: 2 };                    // 小区东门，中午
const PM = { 17: 4, 18: 12, 19: 13, 20: 7, 21: 2 };       // 夜市路口，晚上

function addTrip(date, sh, sm, eh, em, place, curve, weekendBoost) {
  const t = { id: id('t'), ts: at(date, sh, sm), device: 'demo', type: 'trip', date, startTs: at(date, sh, sm), endTs: at(date, eh, em), placeId: place.id, placeName: place.name };
  recs.push(t);
  place.usedTs = Math.max(place.usedTs, t.startTs);
  let bowls = 0;
  Object.keys(curve).forEach(hs => {
    const h = Number(hs);
    const k = poisson(curve[h] * weekendBoost);
    for (let i = 0; i < k; i++) {
      const ms = at(date, h, Math.floor(rnd() * 60));
      if (ms < t.startTs || ms >= t.endTs) continue;
      const r = rnd(), sku = r < 0.22 ? soup.skus[0] : r < 0.8 ? soup.skus[1] : soup.skus[2];
      recs.push({ id: id('s'), ts: ms, device: 'demo', type: 'sale', date, session: C.periodOf(ms, settings.periods), trip: t.id,
        skuId: sku.id, productId: soup.id, productName: soup.name, skuName: sku.name, qty: 1, priceFen: sku.priceFen, costFen: 0 });
      bowls++;
      if (rnd() < 0.18) recs.push({ id: id('s'), ts: ms + 20000, device: 'demo', type: 'sale', date, session: C.periodOf(ms, settings.periods), trip: t.id,
        skuId: bun.skus[0].id, productId: bun.id, productName: bun.name, skuName: '默认', qty: 1, priceFen: bun.skus[0].priceFen, costFen: 0 });
    }
  });
  // 茶叶蛋：出摊带 20 个，收摊数剩几个
  const brought = 20, left = Math.max(0, brought - Math.round(bowls * (0.25 + rnd() * 0.2)));
  recs.push({ id: id('k'), ts: t.endTs, device: 'demo', type: 'stock', date, session: C.periodOf(t.startTs, settings.periods), trip: t.id,
    skuId: egg.skus[0].id, productId: egg.id, productName: egg.name, skuName: '默认', brought, left, priceFen: egg.skus[0].priceFen, costFen: 0 });
  return bowls;
}

for (let day = new Date(2026, 10, 1); day <= new Date(2026, 11, 7); day.setDate(day.getDate() + 1)) {
  const date = C.localDate(day.getTime()), wd = day.getDay();
  if (REST[date]) { recs.push({ id: id('r'), ts: at(date, 7), device: 'demo', type: 'rest', date, reason: REST[date] }); continue; }
  const boost = wd === 6 ? 1.35 : wd === 0 ? 1.2 : wd === 1 ? 0.8 : 1;
  let bowls = addTrip(date, 6, 0, 10, 30, settings.places[0], AM, boost);
  if (wd === 3 || wd === 5 || wd === 6) bowls += addTrip(date, 11, 0, 14, 0, settings.places[wd === 5 ? 0 : 1], NOON, boost);
  // 晚上多数在夜市路口；周日、周三去小区东门，人少一些
  if (wd !== 2) bowls += addTrip(date, 17, 0, 21, 30, settings.places[wd === 0 || wd === 3 ? 1 : 2], PM, wd === 0 || wd === 3 ? boost * 0.7 : boost);
  // 买东西：肉、粉、调料、包子皮、鸡蛋，大致跟着卖的量走
  const buy = (category, fen, prod, note) => recs.push({ id: id('p'), ts: at(date, 5, 30), device: 'demo', type: 'purchase', date, category,
    amountFen: Math.round(fen / 100) * 100, productId: prod ? prod.id : '', productName: prod ? prod.name : '', note: note || '' });
  buy('meat', bowls * 420 + rnd() * 2000, soup, '猪后腿');
  buy('noodle', bowls * 60, soup);
  if (wd === 1 || wd === 4) buy('seasoning', 1500 + rnd() * 1000, null);
  buy('other', 1500, bun, '包子皮');
  buy('other', 1000, egg, '鸡蛋');
  if (day.getDate() % 9 === 0) buy('gas', 12000, null);
}

// 生活账沿用原来的演示数据
base.records.filter(r => r.type === 'life').forEach(r => recs.push(r));

const out = { version: base.version, device: 'demo', settings, records: recs, lastBackupTs: base.lastBackupTs };
fs.writeFileSync(DIR + 'demo-board.json', JSON.stringify(out));
console.log('records', recs.length, 'bytes', JSON.stringify(out).length);
