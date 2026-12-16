/*
 * biz.js —— 小程序版的「出摊、卖货、算今天」逻辑
 * 从网页版 stall.js / app.js 里把不碰页面的部分搬过来，规则保持一样：
 *   点 +1 没在出摊 → 自动开始一趟；忘了收摊的那趟（超过 14 小时或者第二天）按最后一笔收掉。
 * 算钱都交给 calc.js，存数据交给 store.js（两个文件和网页版是同一份）。
 */
var C = require('./calc.js');
var S = require('./store.js').Store;

var PERIOD_NAME = { am: '早市', noon: '午市', pm: '晚市' };
var WEEK = '日一二三四五六';

function st() { return S.get().settings; }
function recs() { return S.get().records; }
function now() { return Date.now(); }
function pad(n) { return n < 10 ? '0' + n : String(n); }
function hhmm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function yuan(fen) { return fen < 0 ? '-¥' + C.fmt(-fen) : '¥' + C.fmt(fen); }
function today() { return C.localDate(now()); }
function dateLabel(date) {
  var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return Number(p[1]) + '月' + Number(p[2]) + '日 周' + WEEK.charAt(d.getDay());
}
function durText(ms) {
  var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
  return h ? h + ' 小时 ' + (m % 60) + ' 分' : m + ' 分钟';
}

// ---------- 一趟 ----------
function isStale(t) { return C.isStaleTrip(t, now(), st().periods); }
/** 正在出的那一趟（忘了收摊的那种不算） */
function current() { var t = C.openTrip(recs()); return t && !isStale(t) ? t : null; }
/** 忘了收摊的那一趟 */
function stale() { var t = C.openTrip(recs()); return t && isStale(t) ? t : null; }
/** 今日页算的是哪一天：正在出摊就算出摊那天（晚市摆过零点也还是当天），否则就是今天 */
function bizDate() { var t = current(); return t ? t.date : today(); }

// ---------- 地点 ----------
function places() { return st().places || (st().places = []); }
function placeById(id) { return id ? places().filter(function (p) { return p.id === id; })[0] || null : null; }
function placeName(t) { var p = t && placeById(t.placeId); return p ? p.name : ((t && t.placeName) || ''); }
function placesSorted() { return places().slice().sort(function (a, b) { return (b.usedTs || 0) - (a.usedTs || 0); }); }
function lastPlaceId() {
  var last = null;
  recs().forEach(function (r) { if (!r.deleted && r.type === 'trip' && (!last || (r.startTs || 0) > (last.startTs || 0))) last = r; });
  return last && placeById(last.placeId) ? last.placeId : '';
}
function addPlace(name) {
  name = String(name || '').trim().slice(0, 16);
  if (!name) return null;
  var same = places().filter(function (p) { return p.name === name; })[0];
  if (same) return same;
  var p = { id: S.uid('pl_'), name: name, usedTs: now() };
  places().push(p); S.save();
  return p;
}

function startTrip(o) {
  o = o || {};
  var ts = o.startTs || now(), date = C.localDate(ts), p = placeById(o.placeId);
  var rec = { type: 'trip', date: date, startTs: ts, endTs: null, placeId: p ? p.id : '', placeName: p ? p.name : '' };
  if (o.auto) rec.auto = true;
  var t = S.add(rec);
  if (p) { p.usedTs = now(); S.save(); }
  // 这天原来标了“没出摊”，出摊了就去掉
  recs().forEach(function (r) { if (!r.deleted && r.type === 'rest' && r.date === date) S.remove(r.id); });
  return t;
}
/** 忘了收摊的那趟：按最后一笔的时间收掉 */
function closeStale(endTs) {
  var t = stale(); if (!t) return null;
  var e = endTs || C.lastTripTs(recs(), t.id) || t.startTs;
  S.update(t.id, { endTs: Math.max(e, t.startTs) });
  return t;
}
function closeCurrent() {
  var t = current(); if (!t) return null;
  S.update(t.id, { endTs: now() });
  return t;
}
function ensureTrip(kind) {
  var t = current();
  if (t) return { trip: t };
  var closed = closeStale();
  if (kind !== 'tap') {
    var list = C.tripsOn(recs(), today());
    if (list.length) return { trip: C.tripAt(list, now(), now()), closedStale: closed };
  }
  t = startTrip({ startTs: now(), placeId: lastPlaceId(), auto: true });
  return { trip: t, auto: true, closedStale: closed };
}
/** 现在卖的这一笔：哪天、哪个时段、哪一趟 */
function saleFields(kind) {
  var r = ensureTrip(kind), ts = now();
  return {
    fields: { date: r.trip ? r.trip.date : C.localDate(ts), session: C.periodOf(ts, st().periods), trip: r.trip ? r.trip.id : '' },
    auto: !!r.auto, trip: r.trip, closedStale: r.closedStale
  };
}

// ---------- 成本 ----------
/** 最近 N 天的实测单份成本；这段时间没卖过的规格用全部历史；再没有就按 0 */
function costInfo() {
  var s = st(), n = s.costWindowDays, list = recs(), td = today();
  var m = C.measuredCosts(list, s, n ? C.dateMinus(td, n - 1) : '0000-00-00', td);
  var all = n ? C.measuredCosts(list, s, '0000-00-00', td) : m;
  var bySku = {}, known = {};
  s.products.forEach(function (p) {
    p.skus.forEach(function (k) {
      var v = m.bySku[k.id];
      if (v === null || v === undefined) v = all.bySku[k.id];
      known[k.id] = v !== null && v !== undefined;
      bySku[k.id] = known[k.id] ? v : 0;
    });
  });
  return { bySku: bySku, known: known, enough: m.enough, m: m };
}

// ---------- 商品 ----------
function unitOfProduct(pid) {
  var p = st().products.filter(function (x) { return x.id === pid; })[0];
  return (p && p.unit) || '份';
}
function mainUnit() { var m = C.findSku(st(), st().mainSkuId); return (m && m.product.unit) || '碗'; }
/** 按商品名字猜图标（和网页版 icons.js 一样） */
function forProduct(name) {
  name = name || '';
  if (/蛋/.test(name)) return 'egg';
  if (/糕|饼|油条|麻花/.test(name)) return 'cake';
  if (/包|笼|饺|馒|烧卖|馄饨/.test(name)) return 'bun';
  if (/茶|饮|水|豆浆|奶|汁|可乐/.test(name)) return 'cup';
  if (/汤|面|粉|碗|饭|粥|肉/.test(name)) return 'medium';
  return 'tag';
}
/** 碗按价格从便宜到贵用小、中、大碗 */
function prodIcon(name, rank, n) {
  var k = forProduct(name);
  if (k === 'medium' && n > 1) { var t = rank / (n - 1); return t < 0.34 ? 'small' : t > 0.66 ? 'large' : 'medium'; }
  return k;
}
function skuShort(p, s) { return p.skus.length > 1 && s.name && s.name !== '默认' ? s.name : p.name; }

/** 卖一份（点 +1）。返回 { rec, auto, trip } */
function addSale(product, sku, qty, kind) {
  var f = saleFields(kind || 'tap');
  var rec = S.add(Object.assign({
    type: 'sale', productId: product.id, productName: product.name, skuId: sku.id, skuName: sku.name,
    qty: qty, priceFen: sku.priceFen, costFen: costInfo().bySku[sku.id] || 0
  }, f.fields));
  return { rec: rec, auto: f.auto, trip: f.trip, closedStale: f.closedStale };
}
function describe(r) {
  if (r.type === 'sale') return r.qty + ' ' + unitOfProduct(r.productId) + ' ' + r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '');
  if (r.type === 'extra') return '登记营业额';
  return '';
}

/** 这一趟卖了多少、赚了多少（收摊小结用） */
function tripStats(t) {
  var ci = costInfo(), extraFen = 0, s = st();
  var out = { revenueFen: 0, costFen: 0, items: {}, unknown: !(ci.m && ci.m.purchaseFen > 0) };
  recs().forEach(function (r) {
    if (r.deleted || r.trip !== t.id) return;
    if (r.type === 'extra') { out.revenueFen += r.amountFen; extraFen += r.amountFen; return; }
    var q = r.type === 'sale' ? r.qty : (r.type === 'stock' ? C.stockSold(r) : 0);
    if (!(q > 0)) return;
    out.revenueFen += q * r.priceFen;
    if (!ci.known[r.skuId]) out.unknown = true;
    out.costFen += q * (ci.bySku[r.skuId] || 0);
    var x = out.items[r.productId] || (out.items[r.productId] = { name: r.productName, qty: 0, unit: unitOfProduct(r.productId) });
    x.qty += q;
  });
  if (extraFen) {
    var mid = s.mainSkuId, mf = C.findSku(s, mid);
    if (mf && ci.known[mid] && mf.sku.priceFen > 0) out.costFen += Math.round(extraFen * (ci.bySku[mid] || 0) / mf.sku.priceFen);
    else out.unknown = true;
  }
  return out;
}

// ---------- 采购分类（和网页版一样，「其他」永远在最后） ----------
var PURCHASE_CATS = [
  ['meat', '肉', 'meat'], ['noodle', '粉面', 'noodles'], ['gas', '燃气', 'gas'],
  ['seasoning', '调料', 'spice'], ['pack', '打包盒', 'box'], ['other', '其他', 'more']
];
function buyCats(all) {
  var n = PURCHASE_CATS.length;
  var mine = (st().customCats || []).filter(function (c) { return c.book === 'buy' && (all || !c.hidden); })
    .map(function (c) { return [c.id, c.name, c.icon]; });
  return PURCHASE_CATS.slice(0, n - 1).concat(mine, [PURCHASE_CATS[n - 1]]);
}
function catName(id) { var c = buyCats(true).filter(function (x) { return x[0] === id; })[0]; return c ? c[1] : id; }
function addPurchase(o) {
  var pr = st().products.filter(function (p) { return p.id === o.forPid; })[0];
  return S.add({ type: 'purchase', date: bizDate(), category: o.cat, amountFen: o.fen, note: o.note || '',
    productId: pr ? pr.id : '', productName: pr ? pr.name : '', oneTime: o.forPid === '__once' });
}

module.exports = {
  C: C, S: S, PERIOD_NAME: PERIOD_NAME, st: st, recs: recs, now: now, pad: pad, hhmm: hhmm, yuan: yuan, today: today, dateLabel: dateLabel, durText: durText,
  current: current, stale: stale, bizDate: bizDate, placeName: placeName, placesSorted: placesSorted, lastPlaceId: lastPlaceId, addPlace: addPlace,
  startTrip: startTrip, closeStale: closeStale, closeCurrent: closeCurrent, saleFields: saleFields, costInfo: costInfo,
  unitOfProduct: unitOfProduct, mainUnit: mainUnit, forProduct: forProduct, prodIcon: prodIcon, skuShort: skuShort,
  addSale: addSale, describe: describe, tripStats: tripStats, PURCHASE_CATS: PURCHASE_CATS, buyCats: buyCats, catName: catName, addPurchase: addPurchase
};
