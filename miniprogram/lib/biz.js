/*
 * biz.js —— 小程序版的记账规则（不碰页面的部分）
 * 从网页版 stall.js / app.js / life.js 搬过来，规则保持一样：
 *   点 +1 没在出摊 → 自动开始一趟；忘了收摊的那趟（超过 14 小时或者第二天）按最后一笔收掉；
 *   补记可以只选时段（早市/午市/晚市），也可以选具体几点。
 * 算钱都交给 calc.js，存数据交给 store.js（两个文件和网页版是同一份）。
 */
var C = require('./calc.js');
var S = require('./store.js').Store;

var PERIOD_NAME = { am: '早市', noon: '午市', pm: '晚市' };
var PERIOD_ICON = { am: 'sunrise', noon: 'sun', pm: 'moon' };
var REST_ICON = { rain: 'r-umbrella', car: 'r-wrench', sick: 'r-med', family: 'r-house', rest: 'r-bed', other: 'r-dots' };
var REST_SHORT = { rain: '下雨', car: '车坏了', sick: '身体不舒服', family: '家里有事', rest: '休息', other: '其他' };
var WEEK = '日一二三四五六';

function st() { return S.get().settings; }
function recs() { return S.get().records; }
function now() { return Date.now(); }
function pad(n) { return n < 10 ? '0' + n : String(n); }
function hhmm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function yuan(fen) { return fen < 0 ? '-¥' + C.fmt(-fen) : '¥' + C.fmt(fen); }
function signed(fen) { return (fen > 0 ? '+' : '') + yuan(fen); }
function today() { return C.localDate(now()); }
function byId(id) { return recs().filter(function (r) { return r.id === id; })[0] || null; }
function dateLabel(date) {
  var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return Number(p[1]) + '月' + Number(p[2]) + '日 周' + WEEK.charAt(d.getDay());
}
function addDays(date, n) {
  var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
/** 今天 / 昨天 / 前天 / 12月3日（不是今年的带年份） */
function relDate(date, withWeek) {
  var td = today();
  if (date === td) return '今天';
  if (date === addDays(td, -1)) return '昨天';
  if (date === addDays(td, -2)) return '前天';
  var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  var s = (p[0] !== td.slice(0, 4) ? p[0] + '年' : '') + Number(p[1]) + '月' + Number(p[2]) + '日';
  return withWeek ? s + ' 周' + WEEK.charAt(d.getDay()) : s;
}
/** 生活账本里每天的标题：今天 · 12月16日 周三 */
function dayHead(date) {
  var rel = relDate(date);
  return (rel.indexOf('月') < 0 ? rel + ' · ' : '') + dateLabel(date);
}
function durText(ms) {
  var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
  return h ? h + ' 小时 ' + (m % 60) + ' 分' : m + ' 分钟';
}

// ---------- 图标：彩色的用 images/cat，线条的用 images/ui ----------
var CAT_PNG = {};
('back bag ball bike bolt bottle box bread bun bus cake car coinIn coinOut cup daily egg fish fruit fun gas gift heart hongbao house ' +
 'iouIn iouOut kid large meal meat med medium more noodles parcel paw phone plant receipt rice rise scissors shield shirt small spice ' +
 'star store study tag ticket tile trip tv veg wallet water wine').split(' ').forEach(function (k) { CAT_PNG[k] = 1; });
var CAT_ALIAS = { noodle: 'noodles', fire: 'gas', salt: 'spice', pen: 'more', dots: 'more', soup: 'medium' };
var POOL = ['meal', 'veg', 'fruit', 'meat', 'fish', 'rice', 'bread', 'egg', 'cup', 'wine', 'noodles', 'cake',
  'bus', 'car', 'trip', 'bag', 'shirt', 'daily', 'parcel', 'scissors', 'house', 'bolt', 'water', 'gas', 'phone', 'tv',
  'med', 'shield', 'kid', 'bottle', 'study', 'heart', 'gift', 'hongbao', 'fun', 'ball', 'ticket', 'tile', 'paw', 'plant',
  'wallet', 'store', 'bike', 'rise', 'receipt', 'back', 'tag', 'box', 'spice', 'star'];
function icon(name) {
  var k = CAT_ALIAS[name] || name;
  return CAT_PNG[k] ? '/images/cat/' + k + '.png' : '/images/ui/' + name + '.png';
}

// =====================================================
//  一趟（出摊到收摊）
// =====================================================
function isStale(t) { return C.isStaleTrip(t, now(), st().periods); }
/** 正在出的那一趟（忘了收摊的那种不算） */
function current() { var t = C.openTrip(recs()); return t && !isStale(t) ? t : null; }
/** 忘了收摊的那一趟 */
function stale() { var t = C.openTrip(recs()); return t && isStale(t) ? t : null; }
/** 今日页算的是哪一天：正在出摊就算出摊那天（晚市摆过零点也还是当天），否则就是今天 */
function bizDate() { var t = current(); return t ? t.date : today(); }
function tripNo(t) {
  var list = C.tripsOn(recs(), t.date);
  for (var i = 0; i < list.length; i++) if (list[i].id === t.id) return i + 1;
  return list.length + 1;
}
/** 这天有没有出过摊（卖过、登记过、盘点过、点过出摊） */
function worked(date) {
  return recs().some(function (r) {
    return !r.deleted && r.date === date && (r.type === 'sale' || r.type === 'extra' || r.type === 'trip' || r.type === 'stock');
  });
}

// ---------- 地点 ----------
function places() { return st().places || (st().places = []); }
function placeById(id) { return id ? places().filter(function (p) { return p.id === id; })[0] || null : null; }
/** 地点还在就用现在的名字（改过名也跟着变），删掉了就用当时记下的名字 */
function placeName(t) { var p = t && placeById(t.placeId); return p ? p.name : ((t && t.placeName) || ''); }
function placesSorted() { return places().slice().sort(function (a, b) { return (b.usedTs || 0) - (a.usedTs || 0); }); }
function lastPlaceId() {
  var last = null;
  recs().forEach(function (r) { if (!r.deleted && r.type === 'trip' && (!last || (r.startTs || 0) > (last.startTs || 0))) last = r; });
  return last && placeById(last.placeId) ? last.placeId : '';
}
function touchPlace(id) { var p = placeById(id); if (p) { p.usedTs = now(); S.save(); } }
function addPlace(name) {
  name = String(name || '').trim().slice(0, 16);
  if (!name) return null;
  var same = places().filter(function (p) { return p.name === name; })[0];
  if (same) return same;
  var p = { id: S.uid('pl_'), name: name, usedTs: now() };
  places().push(p); S.save();
  return p;
}
function renamePlace(id, name) {
  var p = placeById(id); name = String(name || '').trim().slice(0, 16);
  if (!p || !name) return false;
  p.name = name; S.save(); return true;
}
/** 删地点：以前的记录记住删掉时的名字 */
function deletePlace(id) {
  var p = placeById(id); if (!p) return;
  recs().forEach(function (r) {
    if (!r.deleted && r.type === 'trip' && r.placeId === p.id && r.placeName !== p.name) S.update(r.id, { placeName: p.name });
  });
  st().places = places().filter(function (x) { return x.id !== p.id; });
  S.save();
}
/** 两个名字其实是同一个地方：以前的记录一起归过去。返回挪了几趟 */
function mergePlace(fromId, toId) {
  var from = placeById(fromId), to = placeById(toId); if (!from || !to || from === to) return 0;
  var n = 0;
  recs().forEach(function (r) {
    if (!r.deleted && r.type === 'trip' && r.placeId === from.id) { S.update(r.id, { placeId: to.id, placeName: to.name }); n++; }
  });
  to.usedTs = Math.max(to.usedTs || 0, from.usedTs || 0);
  st().places = places().filter(function (p) { return p.id !== from.id; });
  S.save();
  return n;
}

function startTrip(o) {
  o = o || {};
  var ts = o.startTs || now(), date = C.localDate(ts), p = placeById(o.placeId);
  var rec = { type: 'trip', date: date, startTs: ts, endTs: null, placeId: p ? p.id : '', placeName: p ? p.name : '' };
  if (o.auto) rec.auto = true;
  var t = S.add(rec);
  if (p) touchPlace(p.id);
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
  return byId(t.id);
}
/** 收摊时间：选的钟点比出摊还早，就当是第二天（晚市摆过零点） */
function endFromText(t, v) {
  var e = C.tsAt(t.date, v);
  if (isNaN(e)) return { error: '请选收摊时间' };
  if (e < t.startTs) e += 86400000;
  if (e > now() + 60000) return { error: '收摊时间不能晚于现在' };
  return { ts: e };
}
/** 开始出摊时选的钟点（今天的） */
function startFromText(v) {
  var ts = C.tsAt(today(), v);
  if (isNaN(ts)) return { ts: now() };
  if (ts > now() + 60000) return { error: '出摊时间不能晚于现在' };
  return { ts: ts };
}
/** 改某一趟：o = { start: '06:00', end: '14:30'（还在出摊就不给）, place: 地点编号 } */
function saveTrip(id, o) {
  var t = byId(id); if (!t || t.deleted) return { error: '这一趟找不到了' };
  var patch = {}, s0 = hhmm(t.startTs), e0 = t.endTs ? hhmm(t.endTs) : '';
  var start = o.start && o.start !== s0 ? C.tsAt(t.date, o.start) : t.startTs;
  if (isNaN(start)) return { error: '请选出摊时间' };
  if (start > now() + 60000) return { error: '出摊时间不能晚于现在' };
  if (start !== t.startTs) patch.startTs = start;
  if (t.endTs) {
    var end = t.endTs;
    if (o.end && o.end !== e0) { end = C.tsAt(t.date, o.end); if (end < start) end += 86400000; }
    if (end > now() + 60000) return { error: '收摊时间不能晚于现在' };
    if (end <= start) return { error: '收摊时间要比出摊晚' };
    if (end !== t.endTs) patch.endTs = end;
  }
  var place = o.place || '';
  if (place !== (t.placeId || '')) {
    var p = placeById(place);
    patch.placeId = p ? p.id : ''; patch.placeName = p ? p.name : '';
    if (p) touchPlace(p.id);
  }
  if (!Object.keys(patch).length) return { changed: false };
  if (t.auto) patch.auto = undefined;   // 自己改过的，就不再当成“点错自动开始的”
  S.update(t.id, patch);
  return { changed: true };
}
function tripHasRecs(id) { return recs().some(function (r) { return !r.deleted && r.trip === id && r.type !== 'trip'; }); }
/** 一趟一行：第 1 趟 06:00–14:30 菜市场门口 8 小时 30 分 */
function tripRows(list) {
  return list.map(function (t, i) {
    return { id: t.id, no: i + 1, time: hhmm(t.startTs) + '–' + (t.endTs ? hhmm(t.endTs) : '现在'),
      place: placeName(t) || '没填地点', dur: C.durText(C.tripMinutes(t, now())) };
  });
}

/**
 * 找到这一笔属于哪一趟。
 * kind = 'tap'（点 +1）：没在出摊就自动开始一趟（不拦着她）。
 * 其他（一次记好几份、直接登记营业额）：今天收过摊了就算进最近的那趟；今天还没出过摊才自动开始。
 */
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
/**
 * 一笔卖货（或登记营业额）要带上的字段：哪天、哪个时段、哪一趟。
 * when = { mode: 'now' } 现在；{ mode: 'period', period: 'am' } 补记某个时段；{ mode: 'time', time: '09:30' } 补记具体几点
 */
function saleFields(when, kind) {
  when = when || { mode: 'now' };
  var P = st().periods;
  if (when.mode === 'period') {
    var date = bizDate(), best = null, bestMin = 0;
    C.tripsOn(recs(), date).forEach(function (t) {
      var m = C.periodMinutes(t.startTs, t.endTs || now(), P)[when.period];
      if (m > bestMin) { bestMin = m; best = t; }
    });
    return { fields: { date: date, session: when.period, periodManual: true, noTime: true, trip: best ? best.id : '' } };
  }
  if (when.mode === 'time') {
    var d2 = bizDate(), at = C.tsAt(d2, when.time);
    if (isNaN(at)) return { error: '请选一下是几点卖的' };
    if (at > now() + 60000) return { error: '不能选还没到的时间' };
    var tt = C.tripAt(C.tripsOn(recs(), d2), at, now());
    return { fields: { date: d2, session: C.periodOf(at, P), at: at, trip: tt ? tt.id : '' } };
  }
  var r = ensureTrip(kind), ts = now();
  return {
    fields: { date: r.trip ? r.trip.date : C.localDate(ts), session: C.periodOf(ts, P), trip: r.trip ? r.trip.id : '' },
    auto: !!r.auto, trip: r.trip, closedStale: r.closedStale
  };
}
function whenText(when) {
  if (!when || when.mode === 'now') return '';
  if (when.mode === 'period') return '（' + PERIOD_NAME[when.period] + '）';
  return '（' + when.time + '）';
}

// ---------- 今天不出摊 ----------
function restOn(date) { return C.restDays(recs(), date, date).byDate[date] || null; }
function restText(r) { return r.reason === 'other' && r.note ? r.note : (REST_SHORT[r.reason] || '其他'); }
function setRest(date, reason, note) {
  recs().forEach(function (r) { if (!r.deleted && r.type === 'rest' && r.date === date) S.remove(r.id); });
  var rec = { type: 'rest', date: date, reason: reason };
  if (note) rec.note = note;
  return S.add(rec);
}
/** 撤销“没出摊”，返回删掉的编号（撤销用） */
function unrest(date) {
  var gone = [];
  recs().forEach(function (r) { if (!r.deleted && r.type === 'rest' && r.date === date) { S.remove(r.id); gone.push(r.id); } });
  return gone;
}

// =====================================================
//  成本、商品
// =====================================================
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
var TIP_SHORT = '经营时间不足，成本仅预估。要至少 3 天营业、并且记了采购，算出来的成本才准，记得越久越准。';
var TIP_NODATA = '还没有卖出和采购记录，成本暂时按 0 算，利润会偏高。记几天账就有了。';

function unitOfProduct(pid) {
  var p = st().products.filter(function (x) { return x.id === pid; })[0];
  return (p && p.unit) || '份';
}
function mainUnit() { var m = C.findSku(st(), st().mainSkuId); return (m && m.product.unit) || '碗'; }
function mainProductName() { var m = C.findSku(st(), st().mainSkuId); return m ? m.product.name : ''; }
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
function skusOf(mode) {
  var out = [];
  st().products.forEach(function (p) { if (p.mode === mode) p.skus.forEach(function (s) { out.push({ product: p, sku: s }); }); });
  return out;
}
/** 主打商品不能是“收摊盘点”的；没有就换成第一个现卖的 */
function fixMainSku() {
  var s = st(), f = C.findSku(s, s.mainSkuId);
  if (f && f.product.mode === 'sell') return;
  var first = skusOf('sell')[0];
  s.mainSkuId = first ? first.sku.id : null;
}

/** 卖货（点 +1 / 一次记好几份）。返回 { rec, auto, trip } 或 { error } */
function addSale(product, sku, qty, kind, when) {
  var f = saleFields(when, kind || 'tap');
  if (f.error) return { error: f.error };
  var rec = S.add(Object.assign({
    type: 'sale', productId: product.id, productName: product.name, skuId: sku.id, skuName: sku.name,
    qty: qty, priceFen: sku.priceFen, costFen: costInfo().bySku[sku.id] || 0
  }, f.fields));
  return { rec: rec, auto: f.auto, trip: f.trip, closedStale: f.closedStale };
}
/** 直接登记营业额 */
function addExtra(fen, when) {
  var f = saleFields(when, 'extra');
  if (f.error) return { error: f.error };
  var rec = S.add(Object.assign({ type: 'extra', amountFen: fen }, f.fields));
  return { rec: rec, auto: f.auto, trip: f.trip };
}
function describe(r) {
  if (r.type === 'sale') return r.qty + ' ' + unitOfProduct(r.productId) + ' ' + r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '');
  if (r.type === 'extra') return '登记营业额';
  return '';
}
/**
 * 删一笔卖的/买的。点 +1 自动开始的那一趟，删到一笔都不剩了（多半是点错了），这一趟也一起删掉。
 * 返回删掉的编号（撤销时一起找回来）
 */
function removeRec(id) {
  var r = byId(id); if (!r || r.deleted) return [];
  S.remove(r.id);
  var gone = [r.id];
  if (r.trip) {
    var t = byId(r.trip);
    var rest = recs().some(function (x) { return !x.deleted && x.trip === r.trip && x.type !== 'trip'; });
    if (t && t.auto && !t.endTs && !t.deleted && !rest) { S.remove(t.id); gone.push(t.id); }
  }
  return gone;
}

// ---------- 收摊盘点（茶叶蛋这类） ----------
function stockInfo(x, o) {
  return Object.assign({
    skuId: x.sku.id, productId: x.product.id, productName: x.product.name, skuName: x.sku.name,
    priceFen: x.sku.priceFen, costFen: costInfo().bySku[x.sku.id] || 0
  }, o);
}
/** 盘点填到哪一趟：正在出的，没有就今天最后一趟 */
function stockTrip() {
  var trips = C.tripsOn(recs(), bizDate());
  return { trip: current() || trips[trips.length - 1] || null, n: trips.length };
}
/** 存某一趟某个规格的“带了 / 剩下”。brought、left 为 null 表示没填 */
function saveStock(t, skuId, brought, left) {
  var f = C.findSku(st(), skuId); if (!f || !t) return;
  var r = S.getTripStock(t.id, skuId);
  if (brought === null && left === null && !r) return;
  S.setTripStock(t, C.periodOf(t.startTs, st().periods), stockInfo(f, {
    brought: brought === null ? (r ? r.brought : 0) : brought, left: left
  }));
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

// ---------- 目标 ----------
/** g = { type: 'profit'|'bowls', profitFen, bowls }；everyday = 以后每天都用 */
function setGoal(g, everyday) {
  var s = st(), date = bizDate();
  if (everyday) { s.goal = { type: g.type, profitFen: g.profitFen, bowls: g.bowls }; S.save(); }
  S.add({ type: 'goal', date: date, goalType: g.type, profitFen: g.profitFen, bowls: g.bowls });
  if (everyday) recs().forEach(function (r) { if (!r.deleted && r.type === 'goal' && r.date === date) S.remove(r.id); });
}
function resetGoal() {
  var date = bizDate();
  recs().forEach(function (r) { if (!r.deleted && r.type === 'goal' && r.date === date) S.remove(r.id); });
}

// ---------- 出摊时长（以前没点出摊的日子手动填） ----------
function setHours(date, key, h) {
  recs().forEach(function (x) {
    if (!x.deleted && x.type === 'hours' && x.date === date && (x.slot || 'day') === key) S.remove(x.id);
  });
  if (h > 0) {
    var rec = { type: 'hours', date: date, hours: h };
    if (key !== 'day') rec.slot = key;
    S.add(rec);
  }
}

// =====================================================
//  分类：摊上进货、家里支出/收入、借还
// =====================================================
/** 家里人自己加的分类：book = out 家里支出 / in 家里收入 / buy 摊上进货。不用了只是藏起来，老账还认得 */
function customCats(book, all) {
  return (st().customCats || []).filter(function (c) { return c.book === book && (all || !c.hidden); })
    .map(function (c) { return [c.id, c.name, c.icon, 's']; });
}
var PURCHASE_CATS = [
  ['meat', '肉', 'meat'], ['noodle', '粉面', 'noodles'], ['gas', '燃气', 'gas'],
  ['seasoning', '调料', 'spice'], ['pack', '打包盒', 'box'], ['other', '其他', 'more']
];
function buyCats(all) {
  var n = PURCHASE_CATS.length;
  return PURCHASE_CATS.slice(0, n - 1).concat(customCats('buy', all), [PURCHASE_CATS[n - 1]]);
}
function catName(id) { var c = buyCats(true).filter(function (x) { return x[0] === id; })[0]; return c ? c[1] : id; }
function buyCat(id) { return buyCats(true).filter(function (c) { return c[0] === id; })[0] || PURCHASE_CATS[PURCHASE_CATS.length - 1]; }
function purchaseText(r) { return catName(r.category) + (r.note ? '·' + r.note : ''); }
function addPurchase(o) {
  var pr = st().products.filter(function (p) { return p.id === o.forPid; })[0];
  return S.add({ type: 'purchase', date: o.date || bizDate(), category: o.cat, amountFen: o.fen, note: o.note || '',
    productId: pr ? pr.id : '', productName: pr ? pr.name : '', oneTime: o.forPid === '__once' });
}
/** 「其他」里以前填过的物品，做成快捷按钮 */
function recentOtherNotes() {
  var out = [];
  recs().slice().reverse().forEach(function (r) {
    if (!r.deleted && r.type === 'purchase' && r.category === 'other' && r.note && out.indexOf(r.note) < 0 && out.length < 6) out.push(r.note);
  });
  return out;
}
/** 肉和粉默认算给主打商品，其他默认“通用” */
function defaultFor(cat) {
  var s = st(), mainF = C.findSku(s, s.mainSkuId);
  return (cat === 'meat' || cat === 'noodle') && mainF ? mainF.product.id : '';
}

// 家里的账：[编号, 名字, 图标]
var LIFE = {
  out: [
    ['food', '餐饮', 'meal'], ['veg', '买菜', 'veg'], ['fruit', '水果零食', 'fruit'], ['bus', '交通', 'bus'],
    ['shop', '购物', 'bag'], ['daily', '日用品', 'daily'], ['clothes', '衣服', 'shirt'], ['utility', '水电燃气', 'bolt'],
    ['phone', '话费网费', 'phone'], ['house', '住房', 'house'], ['med', '看病买药', 'med'], ['kid', '孩子', 'kid'],
    ['study', '学习', 'study'], ['gift', '人情', 'gift'], ['hongbao', '发红包', 'hongbao'], ['fun', '娱乐', 'fun'],
    ['mahjong', '麻将', 'tile'], ['wine', '烟酒', 'wine'], ['pet', '宠物', 'paw'], ['trip', '旅行', 'trip'],
    ['other', '其他', 'more']
  ],
  in: [
    ['salary', '工资', 'wallet'], ['biz', '生意', 'store'], ['parttime', '兼职', 'bike'], ['invest', '理财', 'rise'],
    ['hongbao', '收红包', 'hongbao'], ['gift', '人情', 'gift'], ['reimburse', '报销', 'receipt'], ['refund', '退款', 'back'],
    ['second', '卖二手', 'tag'], ['mahjong', '麻将', 'tile'], ['other', '其他', 'more']
  ],
  // 借还：最后一项是钱的方向（in 钱进来 / out 钱出去）
  loan: [
    ['borrow', '我借了别人的钱', 'coinIn', 'p', 'in'], ['repay', '我还了别人的钱', 'coinOut', 'p', 'out'],
    ['lend', '别人借了我的钱', 'iouOut', 'b', 'out'], ['collect', '别人还了我的钱', 'iouIn', 'b', 'in']
  ]
};
var LOAN_ASK = { borrow: '跟谁借的？写名字', repay: '还给谁？写名字', lend: '谁借的？写名字', collect: '谁还的？写名字' };
function loanPhrase(cat, who) {
  who = String(who || '').trim() || '别人';
  return { borrow: '借了 ' + who + ' 的钱', repay: '还了 ' + who + ' 的钱', lend: who + ' 借了我的钱', collect: who + ' 还了我的钱' }[cat];
}
function loanDir(cat) { return cat === 'borrow' || cat === 'collect' ? 'in' : 'out'; }
/** 一个账本一个方向的分类：自带的 + 家里人自己加的（「其他」永远在最后）。all = 连藏起来的也要（显示老账用） */
function catsOf(book, dir, all) {
  if (book !== 'life') {
    if (dir === 'in') return [['am', '早市', 'sunrise'], ['noon', '午市', 'sun'], ['pm', '晚市', 'moon']];
    return buyCats(all);
  }
  var base = LIFE[dir];
  if (dir === 'loan') return base;
  return base.slice(0, base.length - 1).concat(customCats(dir, all), [base[base.length - 1]]);
}
function findCat(book, dir, id) {
  var list = catsOf(book, dir, true);
  var hit = list.filter(function (c) { return c[0] === id; })[0];
  if (!hit && book === 'life') hit = LIFE.loan.filter(function (c) { return c[0] === id; })[0];
  return hit || list[list.length - 1];
}
/** 生活账一笔的说法：借还写“还了 小王 的钱”，其他写分类名 */
function lifeText(r) {
  var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat);
  return (C.isLoan(r) ? loanPhrase(r.cat, r.who) : c[1]) + (r.note ? '·' + r.note : '');
}
/** 改一笔/删一笔时的说法 */
function editText(r) {
  if (r.type === 'purchase') return purchaseText(r) + ' ' + yuan(r.amountFen);
  if (r.type === 'extra') return (PERIOD_NAME[r.session] || '') + '营业额 ' + yuan(r.amountFen);
  if (r.type === 'sale') return r.qty + ' ' + unitOfProduct(r.productId) + ' ' + r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '');
  if (r.type === 'stock') return r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '') + '盘点';
  return lifeText(r) + ' ' + yuan(r.amountFen);
}
/** 加一个自己的分类。返回 { id } 或 { error } */
function addCustomCat(book, name, iconKey) {
  name = String(name || '').replace(/\s+/g, '');
  if (!name) return { error: '先给分类起个名字' };
  if (name.length > 4) return { error: '名字最多 4 个字' };
  if (!iconKey) return { error: '再挑一个图标' };
  var base = book === 'buy' ? PURCHASE_CATS : LIFE[book];
  var names = base.map(function (c) { return c[1]; }).concat(customCats(book).map(function (c) { return c[1]; }));
  if (names.indexOf(name) >= 0) return { error: '已经有「' + name + '」了' };
  var s = st(), list = s.customCats || (s.customCats = []);
  // 以前加过又藏起来的同名分类，直接拿回来用（老账还连着它）
  var old = list.filter(function (x) { return x.book === book && x.hidden && x.name === name; })[0];
  var id;
  if (old) { old.hidden = false; old.icon = iconKey; id = old.id; }
  else { id = S.uid('c_'); list.push({ id: id, book: book, name: name, icon: iconKey }); }
  S.save();
  return { id: id, name: name };
}
function hideCustomCat(id) {
  var c = (st().customCats || []).filter(function (x) { return x.id === id; })[0];
  if (!c) return null;
  c.hidden = true; S.save();
  return c;
}

// ---------- 备份提醒 ----------
function daysSinceBackup() { var ts = S.get().lastBackupTs; return ts ? Math.floor((now() - ts) / 86400000) : null; }
function needBackup() { var d = daysSinceBackup(); return S.get().records.length > 0 && (d === null || d >= 7); }

module.exports = {
  C: C, S: S, PERIOD_NAME: PERIOD_NAME, PERIOD_ICON: PERIOD_ICON, REST_ICON: REST_ICON, REST_SHORT: REST_SHORT, WEEK: WEEK,
  st: st, recs: recs, now: now, pad: pad, hhmm: hhmm, yuan: yuan, signed: signed, today: today, byId: byId,
  dateLabel: dateLabel, addDays: addDays, relDate: relDate, dayHead: dayHead, durText: durText, icon: icon, POOL: POOL,
  current: current, stale: stale, bizDate: bizDate, tripNo: tripNo, worked: worked,
  places: places, placeById: placeById, placeName: placeName, placesSorted: placesSorted, lastPlaceId: lastPlaceId,
  addPlace: addPlace, renamePlace: renamePlace, deletePlace: deletePlace, mergePlace: mergePlace,
  startTrip: startTrip, closeStale: closeStale, closeCurrent: closeCurrent, endFromText: endFromText, startFromText: startFromText,
  saveTrip: saveTrip, tripHasRecs: tripHasRecs, tripRows: tripRows, saleFields: saleFields, whenText: whenText,
  restOn: restOn, restText: restText, setRest: setRest, unrest: unrest,
  costInfo: costInfo, TIP_SHORT: TIP_SHORT, TIP_NODATA: TIP_NODATA,
  unitOfProduct: unitOfProduct, mainUnit: mainUnit, mainProductName: mainProductName, forProduct: forProduct, prodIcon: prodIcon,
  skuShort: skuShort, skusOf: skusOf, fixMainSku: fixMainSku,
  addSale: addSale, addExtra: addExtra, describe: describe, removeRec: removeRec,
  stockInfo: stockInfo, stockTrip: stockTrip, saveStock: saveStock, tripStats: tripStats,
  setGoal: setGoal, resetGoal: resetGoal, setHours: setHours,
  customCats: customCats, PURCHASE_CATS: PURCHASE_CATS, buyCats: buyCats, catName: catName, buyCat: buyCat, purchaseText: purchaseText,
  addPurchase: addPurchase, recentOtherNotes: recentOtherNotes, defaultFor: defaultFor,
  LIFE: LIFE, LOAN_ASK: LOAN_ASK, loanPhrase: loanPhrase, loanDir: loanDir, catsOf: catsOf, findCat: findCat, lifeText: lifeText, editText: editText,
  addCustomCat: addCustomCat, hideCustomCat: hideCustomCat,
  daysSinceBackup: daysSinceBackup, needBackup: needBackup
};
