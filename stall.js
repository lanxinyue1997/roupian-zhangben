/*
 * stall.js —— 出摊、收摊（一趟）、出摊地点、今天没出摊、早市/午市/晚市标签
 *
 * 一趟：点「开始出摊」到点「收摊」。一天可以出好几趟，出摊时长按每趟的起止时间算。
 * 每一笔卖货按记账时间自动分到早市、午市、晚市，点小标签可以改。
 *
 * 算数在 calc.js，存数据在 store.js；这里管今日页顶上的“出摊状态条”和弹出来的面板。
 * 这个文件比 app.js 先加载，用到 app.js 里的小工具时才去拿（window.App）。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, I = window.Icons;
  function A() { return window.App; }

  var PERIOD_NAME = { am: '早市', noon: '午市', pm: '晚市' };
  var PERIOD_ICON = { am: 'sunrise', noon: 'sun', pm: 'moon' };
  var REST_ICON = { rain: 'umbrella', car: 'wrench', sick: 'med', family: 'house', rest: 'bed', other: 'dots' };
  var REST_SHORT = { rain: '下雨', car: '车坏了', sick: '身体不舒服', family: '家里有事', rest: '休息', other: '其他' };
  var WEEK = '日一二三四五六';
  var asked = {};          // 忘了收摊的提醒：这次打开 App，每趟只自动弹一次

  function st() { return S.get().settings; }
  function recs() { return S.get().records; }
  function now() { return Date.now(); }
  function esc(s) { return A().esc(s); }
  function ic(n, s) { return I.svg(n, s || 20); }
  function $(id) { return document.getElementById(id); }
  function byId(id) { return recs().filter(function (r) { return r.id === id; })[0] || null; }
  function dateLabel(date) {
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Number(p[1]) + '月' + Number(p[2]) + '日 周' + WEEK.charAt(d.getDay());
  }

  // =====================================================
  //  一趟
  // =====================================================
  function isStale(t) { return C.isStaleTrip(t, now(), st().periods); }
  /** 正在出的那一趟（忘了收摊的那种不算）；没在出摊返回 null */
  function current() { var t = C.openTrip(recs()); return t && !isStale(t) ? t : null; }
  /** 忘了收摊的那一趟 */
  function stale() { var t = C.openTrip(recs()); return t && isStale(t) ? t : null; }
  /**
   * 今日页算的是哪一天：正在出摊就算出摊那天（晚市摆过零点也还是当天的账）；
   * 收了摊、过了零点才坐下来记账的，到早市开始之前也还算前一天。
   */
  function bizDate() { var t = current(); return t ? t.date : C.bizDateAt(recs(), now(), st().periods); }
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
  /** 显示用的地点名：地点还在就用现在的名字（改过名也跟着变），删掉了就用当时记下的名字 */
  function placeName(t) { var p = t && placeById(t.placeId); return p ? p.name : ((t && t.placeName) || ''); }
  function placesSorted() { return places().slice().sort(function (a, b) { return (b.usedTs || 0) - (a.usedTs || 0); }); }
  /** 上一趟摆在哪（开始出摊时默认选它） */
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

  /** 地点大按钮（开始出摊、改这一趟时用） */
  function placeGrid(selId) {
    return placesSorted().map(function (p) {
      return '<button type="button" data-pl="' + p.id + '"' + (p.id === selId ? ' class="on"' : '') + '>' + ic('pin', 18) + '<span>' + esc(p.name) + '</span></button>';
    }).join('') +
      '<button type="button" data-pl=""' + (!selId ? ' class="on"' : '') + '><span>不填</span></button>' +
      '<button type="button" data-pl="__new" class="add">' + ic('plus', 18) + '<span>新增地点</span></button>';
  }
  function placePicker(selId) {
    return '<div class="st-label">在哪儿摆？</div><div class="place-grid" id="plGrid">' + placeGrid(selId) + '</div>' +
      '<div class="new-place" id="plNew" hidden><input id="plName" placeholder="例如 菜市场门口" maxlength="16" autocomplete="off" aria-label="新地点的名字">' +
      '<button type="button" class="btn btn-red" id="plAdd">添加</button></div>';
  }
  /** 绑上地点按钮的点击；sel.place 是选中的地点编号 */
  function bindPlacePicker(sel) {
    $('plGrid').onclick = function (e) {
      var b = e.target.closest('[data-pl]'); if (!b) return;
      if (b.dataset.pl === '__new') { $('plNew').hidden = false; $('plName').focus(); return; }
      sel.place = b.dataset.pl;
      this.querySelectorAll('[data-pl]').forEach(function (x) { x.classList.toggle('on', x === b); });
    };
    $('plAdd').onclick = function () {
      var p = addPlace($('plName').value);
      if (!p) { A().toast('写一下地点的名字'); $('plName').focus(); return; }
      sel.place = p.id;
      $('plGrid').innerHTML = placeGrid(sel.place);
      $('plName').value = ''; $('plNew').hidden = true;
    };
  }

  // ---------- 开始出摊 ----------
  function stockSkus() {
    var out = [];
    st().products.forEach(function (p) { if (p.mode === 'stock') p.skus.forEach(function (s) { out.push({ product: p, sku: s }); }); });
    return out;
  }
  function skuName(x) { return C.skuLabel(x.product, x.sku); }
  function unitOf(x) { return x.product.unit || '个'; }

  function startTrip(o) {
    var ts = o.startTs || now(), date = C.localDate(ts), p = placeById(o.placeId);
    var rec = { type: 'trip', date: date, startTs: ts, endTs: null, placeId: p ? p.id : '', placeName: p ? p.name : '' };
    if (o.auto) rec.auto = true;
    var t = S.add(rec);
    if (p) touchPlace(p.id);
    // 这天原来标了“没出摊”，出摊了就去掉
    recs().forEach(function (r) { if (!r.deleted && r.type === 'rest' && r.date === date) S.remove(r.id); });
    return t;
  }

  function openStart() {
    if (stale()) { askStale(true); return; }
    var a = A(), sel = { place: lastPlaceId() }, nowText = C.hhmm(now()), eggs = stockSkus();
    a.openSheet(
      '<h3>开始出摊</h3>' +
      '<div class="st-field"><label for="stTime">出摊时间</label><input type="time" id="stTime" value="' + nowText + '"></div>' +
      placePicker(sel.place) +
      eggs.map(function (x) {
        return '<div class="st-field"><label for="sb_' + x.sku.id + '">' + esc(skuName(x)) + '带了几' + esc(unitOf(x)) + '</label>' +
          '<input id="sb_' + x.sku.id + '" data-sb="' + x.sku.id + '" inputmode="numeric" placeholder="可以先不填" autocomplete="off"></div>';
      }).join('') +
      '<button class="btn btn-red big wide" id="stGo">' + ic('go', 22) + '开始出摊</button>' +
      '<button class="btn btn-ghost big wide" id="stCancel">取消</button>'
    );
    bindPlacePicker(sel);
    $('stCancel').onclick = a.closeSheet;
    $('stGo').onclick = function () {
      var v = $('stTime').value, ts = now();
      if (v && v !== nowText) {
        ts = C.tsAt(C.localDate(now()), v);
        if (isNaN(ts)) ts = now();
        if (ts > now() + 60000) { a.toast('出摊时间不能晚于现在'); return; }
      }
      var t = startTrip({ startTs: ts, placeId: sel.place });
      var period = C.periodOf(t.startTs, st().periods);
      document.querySelectorAll('#sheet [data-sb]').forEach(function (inp) {
        var n = parseInt(inp.value, 10);
        if (!(n > 0)) return;
        var x = eggs.filter(function (y) { return y.sku.id === inp.dataset.sb; })[0];
        if (x) S.setTripStock(t, period, stockInfo(x, { brought: n, left: null }));
      });
      a.closeSheet();
      var pn = placeName(t);
      a.toast('开始出摊' + (pn ? '：' + pn : '') + '，加油！');
      a.refresh(); window.scrollTo(0, 0);
    };
  }

  function stockInfo(x, o) {
    return Object.assign({
      skuId: x.sku.id, productId: x.product.id, productName: x.product.name, skuName: x.sku.name,
      priceFen: x.sku.priceFen
    }, o);
  }

  // ---------- 记一笔卖货前：属于哪一趟、哪个时段 ----------

  /** 忘了收摊的那一趟，按最后一笔账的时间收掉 */
  function closeStale(endTs) {
    var t = stale(); if (!t) return null;
    var e = endTs || C.lastTripTs(recs(), t.id) || t.startTs;
    S.update(t.id, { endTs: Math.max(e, t.startTs) });
    return t;
  }

  var LATE = 2 * 3600000;
  /**
   * 找到这一笔属于哪一趟。
   * kind = 'tap'（点 +1）：没在出摊就自动开始一趟（不拦着她）；可要是刚收摊不到 2 小时、或者收摊后过了零点，
   *   多半是回来补点的，就算进刚才那一趟（late），真的又出摊了再点提示条上的「又出摊了」。
   * 其他（一次记好几份、另外多收的一笔）：今天收过摊了就算进最近的那趟；今天还没出过摊才自动开始。
   */
  function ensureTrip(kind) {
    var t = current();
    if (t) return { trip: t };
    var closed = closeStale(), d = bizDate(), list = C.tripsOn(recs(), d), last = list[list.length - 1];
    if (list.length && kind !== 'tap') return { trip: C.tripAt(list, now(), now()), closedStale: closed };
    if (last && !closed && last.endTs && (d !== C.localDate(now()) || now() - last.endTs < LATE)) return { trip: last, late: true };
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
    // 收摊以后补点的：算在刚才那一趟、收摊时的那个时段，不写钟点（免得「几点最忙」不准）
    if (r.late) {
      return { fields: { date: r.trip.date, session: C.periodOf(r.trip.endTs - 1, P), trip: r.trip.id, noTime: true }, late: true, trip: r.trip };
    }
    return {
      fields: { date: r.trip ? r.trip.date : C.localDate(ts), session: C.periodOf(ts, P), trip: r.trip ? r.trip.id : '' },
      auto: !!r.auto, trip: r.trip, closedStale: r.closedStale
    };
  }

  /** 给某一天另外多收的一笔（没有钟点）：算进那天最后一趟、收摊时的时段；没出过摊的日子算晚市 */
  function tripFields(date) {
    var list = C.tripsOn(recs(), date), t = list[list.length - 1];
    return { session: t ? C.periodOf(t.endTs ? t.endTs - 1 : now(), st().periods) : 'pm', trip: t ? t.id : '' };
  }

  /** 自动开始出摊后的提示（带「改时间」按钮） */
  function autoToast(trip, prefix) {
    A().toast((prefix ? prefix + '，' : '') + '已自动开始出摊，可以改时间', 5000, { label: '改时间', fn: function () { editTrip(trip.id); } });
  }

  /** 收摊后补点的提示：算进刚才那一趟了；其实是又出摊了，就新开一趟、把这一份挪过去 */
  function lateToast(id, prefix) {
    A().toast(prefix + '，算进刚收摊的那一趟', 5000, { label: '又出摊了', fn: function () {
      var r = byId(id); if (!r) return;
      var ts = r.ts || now(), t = startTrip({ startTs: ts, placeId: lastPlaceId(), auto: true });
      S.update(id, { trip: t.id, date: t.date, session: C.periodOf(ts, st().periods), noTime: undefined });
      A().refresh(); A().toast('好的，又开始了一趟');
    } });
  }

  // ---------- 补记时选“什么时候卖的” ----------
  function whenChips() {
    return '<div class="field when"><label>什么时候卖的</label><div class="chips" id="whenChips">' +
      '<button type="button" data-when="now" class="on">现在</button>' +
      C.PERIOD_KEYS.map(function (k) { return '<button type="button" data-when="' + k + '">' + PERIOD_NAME[k] + '</button>'; }).join('') +
      '<button type="button" data-when="time">几点…</button></div>' +
      '<input type="time" id="whenTime" hidden aria-label="几点卖的"></div>';
  }
  function bindWhen() {
    var w = { mode: 'now' };
    $('whenChips').onclick = function (e) {
      var b = e.target.closest('[data-when]'); if (!b) return;
      this.querySelectorAll('[data-when]').forEach(function (x) { x.classList.toggle('on', x === b); });
      var k = b.dataset.when;
      $('whenTime').hidden = k !== 'time';
      if (k === 'now') w = { mode: 'now' };
      else if (k === 'time') { w = { mode: 'time' }; if (!$('whenTime').value) $('whenTime').value = C.hhmm(now()); $('whenTime').focus(); }
      else w = { mode: 'period', period: k };
    };
    return function get() { return w.mode === 'time' ? { mode: 'time', time: $('whenTime').value } : w; };
  }
  function whenText(when) {
    if (!when || when.mode === 'now') return '';
    if (when.mode === 'period') return '（' + PERIOD_NAME[when.period] + '）';
    return '（' + when.time + '）';
  }

  // ---------- 时段小标签：点了可以改 ----------
  function periodTag(r, plain) {
    var k = PERIOD_NAME[r.session] ? r.session : 'pm';
    if (plain) return '<span class="per-tag per-' + k + '">' + PERIOD_NAME[k] + '</span>';
    return '<button type="button" class="per-tag per-' + k + '" data-per="' + r.id + '" aria-label="时段：' + PERIOD_NAME[k] + '，点一下可以改">' + PERIOD_NAME[k] + '</button>';
  }
  function openPeriod(id) {
    var r = byId(id); if (!r) return;
    var a = A();
    a.openSheet('<h3>这一笔算哪个时段？</h3>' +
      '<div class="per-pick">' + C.PERIOD_KEYS.map(function (k) {
        return '<button type="button" data-pp="' + k + '" class="c-' + a.PER_TONE[k] + (r.session === k ? ' on' : '') + '">' + ic(PERIOD_ICON[k], 28) + '<span>' + PERIOD_NAME[k] + '</span></button>';
      }).join('') + '</div>' +
      '<button class="btn btn-ghost big wide" id="ppCancel">取消</button>');
    $('ppCancel').onclick = a.closeSheet;
    document.querySelector('#sheet .per-pick').onclick = function (e) {
      var b = e.target.closest('[data-pp]'); if (!b) return;
      a.closeSheet();
      if (b.dataset.pp !== r.session) {
        S.update(r.id, { session: b.dataset.pp, periodManual: true });
        a.toast('这一笔改成' + PERIOD_NAME[b.dataset.pp] + '了');
      }
      a.refresh();
    };
  }

  // =====================================================
  //  收摊
  // =====================================================
  /** 这一趟一笔一笔记的：多少钱、每样几份（不含登记的总收款，那是一整天的） */
  function tripStats(t) {
    var out = { revenueFen: 0, qty: 0, items: {} };
    recs().forEach(function (r) {
      if (r.deleted || r.trip !== t.id) return;
      out.revenueFen += C.inFen(r);
      var q = r.type === 'sale' ? r.qty : (r.type === 'stock' ? C.stockSold(r) : 0);
      if (!(q > 0)) return;
      var x = out.items[r.productId] || (out.items[r.productId] = { name: r.productName, qty: 0, unit: A().unitOfProduct(r.productId) });
      x.qty += q; out.qty += q;
    });
    return out;
  }

  function closeCurrent() {
    var t = current(); if (!t) return;
    S.update(t.id, { endTs: now() });
    A().refresh();
    showSummary(t.id, true);
  }

  /** 收摊小结：先问今天一共收了多少（忙起来没点上的都在里面）；收摊时间可以改；茶叶蛋填剩几个 */
  function showSummary(id, fresh) {
    var t = byId(id), a = A(); if (!t) return;
    var ss = tripStats(t), pn = placeName(t), eggs = stockSkus();
    var items = Object.keys(ss.items).map(function (k) { var x = ss.items[k]; return esc(x.name) + ' <b>' + x.qty + '</b> ' + esc(x.unit); });
    var T = C.dayTotal(recs(), t.date), tap = a.tapped(t.date), many = C.tripsOn(recs(), t.date).length > 1;
    a.openSheet(
      '<h3>' + (fresh ? '收摊了，辛苦！' : '第 ' + tripNo(t) + ' 趟') + '</h3>' +
      '<div class="trip-sum">' +
      '<div class="ts-line">' + ic('clock', 18) + C.hhmm(t.startTs) + ' 出摊<span class="ts-sep">·</span>' +
      '<label class="ts-end">收摊 <input type="time" id="clTime" value="' + C.hhmm(t.endTs || now()) + '" aria-label="收摊时间"></label></div>' +
      '<div class="ts-line">' + ic('pin', 18) + esc(pn || '没填地点') + '<span class="ts-sep">·</span>摆了 ' + C.durText(C.tripMinutes(t, now())) + '</div></div>' +
      '<div class="tot-box"><label for="clTotal">今天一共收了多少？' + (many ? '<small>几趟加起来</small>' : '') + '</label>' +
      '<div class="money-in big-in"><span>¥</span><input id="clTotal" inputmode="decimal" autocomplete="off" placeholder="' + (tap.fen ? C.fmt(tap.fen) : '0') + '" value="' + (T ? C.fmt(T.amountFen) : '') + '"></div>' +
      '<div class="tot-note" id="clNote"></div></div>' +
      (items.length ? '<div class="ts-items">这趟点了 ' + items.join('、') + '</div>' : '<div class="ts-items muted">这一趟还没点过卖货</div>') +
      '<div class="kv"><div class="c-r"><span>今天营收</span><b id="clRev"></b></div><div class="c-p"><span>预估利润' + a.tip(a.costRule()) + '</span><b class="muted" id="clEst"></b></div></div>' +
      eggs.map(function (x) {
        var r = S.getTripStock(t.id, x.sku.id);
        var b = r && r.brought ? r.brought : '', l = r && r.left !== null && r.left !== undefined ? r.left : '';
        return '<div class="stock-row"><b>' + esc(skuName(x)) + '</b><div class="stock-inputs">' +
          '<div><label for="cb_' + x.sku.id + '">带了几' + esc(unitOf(x)) + '</label><input id="cb_' + x.sku.id + '" data-cb="' + x.sku.id + '" inputmode="numeric" value="' + b + '"></div>' +
          '<div><label for="cl_' + x.sku.id + '">剩下几' + esc(unitOf(x)) + '</label><input id="cl_' + x.sku.id + '" data-cl="' + x.sku.id + '" inputmode="numeric" value="' + l + '"></div></div></div>';
      }).join('') +
      '<button class="btn btn-red big wide" id="clOk">好了</button>' +
      (fresh ? '<button class="link-btn wide-link" id="clUndo">点错了，还没收摊</button>' : '<button class="btn btn-ghost big wide" id="clCancel">取消</button>')
    );
    var before = C.hhmm(t.endTs || now()), totIn = $('clTotal');
    // 填的数一变，下面的营收、预估利润跟着变；不填就按点的算
    function totShow() {
      var fen = C.toFen(totIn.value), ok = totIn.value.trim() !== '' && fen > 0, rev = ok ? fen : tap.fen, est = C.estProfit(rev, st());
      $('clNote').innerHTML = ok ? a.totalNote(fen, tap) : (tap.fen ? '看一眼收款记录，加上现金填一个总数；都点上了就不用填' : '看一眼收款记录，加上现金填一个总数');
      $('clRev').textContent = a.yuan(rev);
      $('clEst').textContent = est === null ? '还没估过' : '约' + a.yuan(Math.round(est / 100) * 100);
    }
    totIn.oninput = totShow; totShow();
    if ($('clCancel')) $('clCancel').onclick = a.closeSheet;
    if ($('clUndo')) $('clUndo').onclick = function () {
      S.update(t.id, { endTs: undefined });
      a.closeSheet(); a.toast('好的，接着卖'); a.refresh();
    };
    $('clOk').onclick = function () {
      var v = $('clTime').value, raw = totIn.value.trim(), fen = C.toFen(raw);
      if (raw !== '' && !(fen > 0)) { a.toast('一共收了多少，请填一个大于 0 的数，或者空着'); totIn.focus(); return; }
      if (v && v !== before) {
        var e = endFromText(t, v);
        if (e.error) { a.toast(e.error); return; }
        S.update(t.id, { endTs: e.ts });
      }
      saveEggs(t, '[data-cb]', '[data-cl]', 'cb', 'cl');
      if (raw !== '' && !(T && T.amountFen === fen)) a.saveTotal(t.date, fen);
      a.closeSheet(); a.refresh();
      if (fresh) a.toast('收摊了，回家好好休息');
    };
  }

  /** 收摊时间：选的钟点比出摊还早，就当是第二天（晚市摆过零点） */
  function endFromText(t, v) {
    var e = C.tsAt(t.date, v);
    if (isNaN(e)) return { error: '请选收摊时间' };
    if (e < t.startTs) e += 86400000;
    if (e > now() + 60000) return { error: '收摊时间不能晚于现在' };
    return { ts: e };
  }

  /** 把面板里填的茶叶蛋“带了 / 剩下”存起来 */
  function saveEggs(t, selB, selL, kb, kl) {
    var period = C.periodOf(t.startTs, st().periods);
    stockSkus().forEach(function (x) {
      var ib = document.querySelector('#sheet [data-' + kb + '="' + x.sku.id + '"]');
      var il = document.querySelector('#sheet [data-' + kl + '="' + x.sku.id + '"]');
      if (!ib || !il) return;
      var b = ib.value.trim() === '' ? null : parseInt(ib.value, 10) || 0;
      var l = il.value.trim() === '' ? null : parseInt(il.value, 10) || 0;
      var r = S.getTripStock(t.id, x.sku.id);
      if (b === null && l === null && !r) return;
      S.setTripStock(t, period, stockInfo(x, { brought: b === null ? (r ? r.brought : 0) : b, left: l }));
    });
  }

  // ---------- 忘了收摊 ----------
  function askStale(force) {
    var t = stale(), a = A(); if (!t) return;
    if (!force && (asked[t.id] || !$('sheetMask').hidden)) return;
    asked[t.id] = true;
    var last = C.lastTripTs(recs(), t.id), def = last || t.startTs, pn = placeName(t);
    a.openSheet(
      '<h3>上一趟忘了收摊</h3>' +
      '<div class="hint" style="margin:0 0 12px">' + dateLabel(t.date) + ' ' + C.hhmm(t.startTs) + ' 出摊' + (pn ? '（' + esc(pn) + '）' : '') + '，还没点「收摊」。几点收的？</div>' +
      '<div class="st-field"><label for="stEnd">收摊时间</label><input type="time" id="stEnd" value="' + C.hhmm(def) + '"></div>' +
      '<div class="small muted" style="margin:-4px 2px 8px">' + (last ? '先填了这一趟最后一笔账的时间' : '这一趟没记账，先填了出摊时间') + '</div>' +
      '<button class="btn btn-red big wide" id="stOk">就是这个时间</button>' +
      '<button class="btn btn-ghost big wide" id="stLater">等会儿再说</button>'
    );
    $('stLater').onclick = a.closeSheet;
    $('stOk').onclick = function () {
      var e = endFromText(t, $('stEnd').value);
      if (e.error) { a.toast(e.error); return; }
      S.update(t.id, { endTs: e.ts });
      a.closeSheet(); a.toast('已补上收摊时间'); a.refresh();
    };
  }

  // ---------- 改某一趟：出摊、收摊时间和地点 ----------
  function editTrip(id, after) {
    var t = byId(id), a = A(); if (!t || t.deleted) return;
    var sel = { place: t.placeId && placeById(t.placeId) ? t.placeId : '' };
    var hasRecs = recs().some(function (r) { return !r.deleted && r.trip === t.id && r.type !== 'trip'; });
    var s0 = C.hhmm(t.startTs), e0 = t.endTs ? C.hhmm(t.endTs) : '';
    a.openSheet(
      '<h3>第 ' + tripNo(t) + ' 趟 · ' + dateLabel(t.date) + '</h3>' +
      '<div class="st-two"><div class="st-field"><label for="etStart">出摊</label><input type="time" id="etStart" value="' + s0 + '"></div>' +
      '<div class="st-field"><label for="etEnd">收摊</label>' + (t.endTs ? '<input type="time" id="etEnd" value="' + e0 + '">' : '<div class="st-still">还在出摊</div>') + '</div></div>' +
      placePicker(sel.place) +
      '<div class="inline2" style="margin-top:12px"><button class="btn btn-ghost big" id="etCancel">取消</button>' +
      '<button class="btn btn-red big" id="etOk">保存</button></div>' +
      (hasRecs ? '' : '<button class="link-btn wide-link muted-link" id="etDel">删除这一趟（点错了）</button>')
    );
    bindPlacePicker(sel);
    function done() { a.closeSheet(); if (after) after(); else a.refresh(); }
    $('etCancel').onclick = a.closeSheet;
    if ($('etDel')) $('etDel').onclick = function () {
      S.remove(t.id);
      done();
      a.toast('已删除这一趟', 5000, { label: '撤销', fn: function () { S.restore(t.id); if (after) after(); else a.refresh(); } });
    };
    $('etOk').onclick = function () {
      var patch = {}, sv = $('etStart').value;
      var start = sv && sv !== s0 ? C.tsAt(t.date, sv) : t.startTs;
      if (isNaN(start)) { a.toast('请选出摊时间'); return; }
      if (start > now() + 60000) { a.toast('出摊时间不能晚于现在'); return; }
      if (start !== t.startTs) patch.startTs = start;
      if (t.endTs) {
        var ev = $('etEnd').value, end = t.endTs;
        if (ev && ev !== e0) {
          end = C.tsAt(t.date, ev);
          if (end < start) end += 86400000;
        }
        if (end > now() + 60000) { a.toast('收摊时间不能晚于现在'); return; }
        if (end <= start) { a.toast('收摊时间要比出摊晚'); return; }
        if (end !== t.endTs) patch.endTs = end;
      }
      if (sel.place !== (t.placeId || '')) {
        var p = placeById(sel.place);
        patch.placeId = p ? p.id : ''; patch.placeName = p ? p.name : '';
        if (p) touchPlace(p.id);
      }
      if (Object.keys(patch).length) {
        if (t.auto) patch.auto = undefined;   // 自己改过时间的，就不再当成“点错自动开始的”
        S.update(t.id, patch); a.toast('改好了');
      }
      done();
    };
  }

  /** 一趟一行：第 1 趟  06:00–14:30  菜市场门口  8 小时 30 分（点了能改） */
  function tripRows(list) {
    return list.map(function (t, i) {
      var pn = placeName(t);
      return '<button type="button" class="trip-row" data-trip="' + t.id + '">' +
        '<span class="tr-n c-' + A().placeTone(pn) + '">第' + (i + 1) + '趟</span>' +
        '<span class="tr-t">' + C.hhmm(t.startTs) + '–' + (t.endTs ? C.hhmm(t.endTs) : '现在') + '</span>' +
        '<span class="tr-p">' + esc(pn || '没填地点') + '</span>' +
        '<span class="tr-d">' + C.durText(C.tripMinutes(t, now())) + '</span>' + ic('edit', 16) + '</button>';
    }).join('');
  }

  /**
   * 今天的时间线：上面一排小柱子是每一小段时间卖了几份，下面的胶囊是每一趟（出摊到收摊），
   * 竖虚线是早市 / 午市 / 晚市的分界。只画点「+1」时记下钟点的；补记的没有准确钟点，不画。
   */
  var HOUR = 3600000, HALF = 1800000, MIN = 60000;
  function floorHour(ms) { var d = new Date(ms); d.setMinutes(0, 0, 0); return d.getTime(); }
  function bounds() {
    var p = st().periods;
    if (!C.validPeriods(p)) p = C.DEFAULT_PERIODS;
    return [['am', C.hm(p.am)], ['noon', C.hm(p.noon)], ['pm', C.hm(p.pm)]];
  }
  function timeline(trips, date) {
    if (!trips.length) return '';
    var nowTs = now(), t0 = Infinity, t1 = -Infinity;
    var sales = recs().filter(function (r) { return !r.deleted && r.type === 'sale' && r.date === date && !r.noTime && (r.at || r.ts); });
    trips.forEach(function (t) { t0 = Math.min(t0, t.startTs); t1 = Math.max(t1, t.endTs || nowTs); });
    sales.forEach(function (r) { var x = r.at || r.ts; t0 = Math.min(t0, x); t1 = Math.max(t1, x); });
    t0 = floorHour(t0);
    t1 = floorHour(t1) === t1 ? t1 : floorHour(t1) + HOUR;
    if (t1 - t0 < 3 * HOUR) t1 = t0 + 3 * HOUR;          // 至少画 3 个钟头，刚出摊时右边留着空
    var span = t1 - t0;
    function at(ms) { return Math.max(0, Math.min(100, (ms - t0) / span * 100)); }
    function pc(x) { return x.toFixed(2) + '%'; }
    // 每一小段卖了几份：刚出摊（4 小时以内）15 分钟一段，10 小时以内半小时一段，再长一小时一段
    var BIN = span <= 4 * HOUR ? 15 * MIN : span <= 10 * HOUR ? HALF : HOUR;
    var binName = BIN === HOUR ? '1 小时' : BIN === HALF ? '半小时' : '15 分钟';
    var bins = [], n = Math.round(span / BIN), max = 0, maxI = -1;
    for (var i = 0; i < n; i++) bins.push(0);
    sales.forEach(function (r) { var k = Math.floor(((r.at || r.ts) - t0) / BIN); if (k >= 0 && k < n) bins[k] += r.qty || 0; });
    bins.forEach(function (q, k) { if (q > max) { max = q; maxI = k; } });
    var bars = bins.map(function (q, k) {
      if (!q) return '';
      return '<i class="c-' + A().PER_TONE[C.periodOf(t0 + (k + 0.5) * BIN, st().periods)] + (k === maxI ? ' top' : '') + '" style="left:' + pc(k / n * 100) + ';width:' + pc(100 / n) + ';height:' + Math.max(8, Math.round(q / max * 100)) + '%"></i>';
    }).join('');
    var peak = max >= 2 ? '<b class="tl-max c-' + A().PER_TONE[C.periodOf(t0 + (maxI + 0.5) * BIN, st().periods)] + '" style="left:' + pc((maxI + 0.5) / n * 100) + '">' + max + '</b>' : '';
    // 早市 / 午市 / 晚市：第一段写在最左边，之后每个分界画一条竖虚线
    var B = bounds(), marks = [], d0 = new Date(t0);
    for (var dd = -1; dd <= 1; dd++) {
      var ds = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + dd).getTime();
      B.forEach(function (x) { var ms = ds + x[1] * 60000; if (ms > t0 + HALF / 2 && ms < t1 - HALF / 2) marks.push([ms, x[0]]); });
    }
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var pers = '<span class="tl-per c-' + A().PER_TONE[C.periodOf(t0, st().periods)] + '" style="left:0">' + PERIOD_NAME[C.periodOf(t0, st().periods)] + '</span>' + marks.map(function (m) {
      return '<i class="tl-line" style="left:' + pc(at(m[0])) + '"></i><span class="tl-per c-' + A().PER_TONE[m[1]] + '" style="left:' + pc(at(m[0])) + '">' + PERIOD_NAME[m[1]] + '</span>';
    }).join('');
    // 每一趟一条胶囊，正在出的那趟右端有个会闪的小点
    var caps = trips.map(function (t) {
      var a = at(t.startTs), e = at(t.endTs || nowTs), pn = placeName(t);
      return '<span class="tl-trip c-' + A().placeTone(pn) + (t.endTs ? '' : ' on') + '" style="left:' + pc(a) + ';width:' + pc(Math.max(1.5, e - a)) + '"><em>' + esc(pn) + '</em></span>';
    }).join('');
    // 钟点：6 小时以内每小时一个，12 小时以内隔一个，再长隔两个
    var step = span <= 6 * HOUR ? HOUR : span <= 12 * HOUR ? 2 * HOUR : 3 * HOUR, ticks = '';
    for (var tk = t0; tk <= t1; tk += step) {
      var cls = tk === t0 ? ' first' : (tk + step > t1 ? ' last' : '');
      ticks += '<span class="' + cls.trim() + '" style="left:' + pc(at(tk)) + '">' + new Date(tk).getHours() + '点</span>';
    }
    var label = '今天的时间线：' + trips.map(function (t, k) { return '第' + (k + 1) + '趟 ' + C.hhmm(t.startTs) + '到' + (t.endTs ? C.hhmm(t.endTs) : '现在'); }).join('，') +
      (maxI >= 0 ? '；' + C.hhmm(t0 + maxI * BIN) + '起的' + binName + '卖得最多，' + max + ' 份' : '');
    return '<div class="tl" role="img" aria-label="' + esc(label) + '"><div class="tl-plot">' + pers +
      '<div class="tl-bars">' + bars + peak + '</div><div class="tl-track">' + caps + '</div></div>' +
      '<div class="tl-axis">' + ticks + '</div></div>';
  }

  // =====================================================
  //  今天没出摊
  // =====================================================
  function restOn(date) { return C.restDays(recs(), date, date).byDate[date] || null; }
  function restText(r) { return r.reason === 'other' && r.note ? r.note : (REST_SHORT[r.reason] || '其他'); }

  function openRest(date, after) {
    var a = A();
    if (worked(date)) { a.toast('这天已经出过摊了'); return; }
    var isToday = date === C.localDate(now());
    a.openSheet(
      '<h3>' + (isToday ? '今天不出摊' : dateLabel(date) + ' 没出摊') + '</h3>' +
      '<div class="center muted small" style="margin-top:-6px">为什么没出摊？点一下就记好</div>' +
      '<div class="rest-grid">' + C.REST_REASONS.map(function (r) {
        return '<button type="button" data-rest="' + r[0] + '">' + ic(REST_ICON[r[0]], 28) + '<span>' + r[1] + '</span></button>';
      }).join('') + '</div>' +
      '<div class="new-place" id="restNote" hidden><input id="restText" placeholder="写一句（可不填）" maxlength="30" autocomplete="off" aria-label="没出摊的原因">' +
      '<button type="button" class="btn btn-red" id="restOk">确定</button></div>' +
      '<button class="btn btn-ghost big wide" id="restCancel">取消</button>'
    );
    function save(reason, note) {
      recs().forEach(function (r) { if (!r.deleted && r.type === 'rest' && r.date === date) S.remove(r.id); });
      var rec = { type: 'rest', date: date, reason: reason };
      if (note) rec.note = note;
      S.add(rec);
      a.closeSheet();
      a.toast(isToday ? '好的，今天休息：' + restText(rec) : '记下了：' + restText(rec));
      if (after) after(); else a.refresh();
    }
    $('restCancel').onclick = a.closeSheet;
    document.querySelector('#sheet .rest-grid').onclick = function (e) {
      var b = e.target.closest('[data-rest]'); if (!b) return;
      if (b.dataset.rest === 'other') {
        this.querySelectorAll('[data-rest]').forEach(function (x) { x.classList.toggle('on', x === b); });
        $('restNote').hidden = false; $('restText').focus(); return;
      }
      save(b.dataset.rest);
    };
    $('restOk').onclick = function () { save('other', $('restText').value.trim()); };
  }

  function unrest(date, after) {
    var a = A(), gone = [];
    recs().forEach(function (r) { if (!r.deleted && r.type === 'rest' && r.date === date) { S.remove(r.id); gone.push(r.id); } });
    if (!gone.length) return;
    function again() { if (after) after(); else a.refresh(); }
    a.toast('已撤销“没出摊”', 5000, { label: '恢复', fn: function () { gone.forEach(function (id) { S.restore(id); }); again(); } });
    again();
  }

  // =====================================================
  //  今日页顶上的出摊状态条
  // =====================================================
  function renderBar() {
    var box = $('stallBar'), t = current(), old = stale(), html;
    if (old) {
      html = '<div class="stall-bar warn">' + ic('clock', 22) + '<div class="sb-main"><b>上一趟忘了收摊</b>' +
        '<span class="sb-sub">' + dateLabel(old.date) + ' ' + C.hhmm(old.startTs) + ' 出摊</span></div>' +
        '<button type="button" class="sb-btn" data-st="stale">补收摊时间</button></div>';
    } else if (t) {
      // 红顶里一条：● 出摊中 · 📍菜市场门口 · 2 小时 5 分 ……【收摊】
      var pn = placeName(t), mins = C.tripMinutes(t, now()), h = Math.floor(mins / 60), m = Math.round(mins) % 60;
      var dur = h ? '<b>' + h + '</b>小时' + (m ? '<b>' + m + '</b>分' : '') : '<b>' + m + '</b>分钟';
      html = '<div class="stall-bar on"><span class="sb-dot" aria-hidden="true"></span><b class="sb-live">出摊中</b>' +
        '<span class="sb-sep" aria-hidden="true"></span>' +
        '<button type="button" class="sb-place" data-st="edit" aria-label="地点：' + esc(pn || '没填') + '，点一下可以改">' + ic('pin', 15) + '<span>' + esc(pn || '没填地点') + '</span></button>' +
        '<span class="sb-sep" aria-hidden="true"></span>' +
        '<button type="button" class="sb-time" data-st="edit" aria-label="' + C.hhmm(t.startTs) + ' 出摊，已出摊 ' + C.durText(mins) + '，点一下可以改">' + dur + '</button>' +
        '<button type="button" class="sb-close" data-st="close">' + ic('stop', 18) + '收摊</button></div>';
    } else {
      var td = C.localDate(now()), rest = restOn(td);
      if (rest) {
        html = '<div class="stall-bar rest">' + ic(REST_ICON[rest.reason] || 'dots', 22) +
          '<b>今天休息：' + esc(restText(rest)) + '</b>' +
          '<button type="button" class="sb-btn" data-st="unrest">撤销</button></div>';
      } else {
        html = '<button type="button" class="start-btn" data-st="start">' + ic('go', 24) + '开始出摊</button>' +
          (worked(td) ? '' : '<button type="button" class="rest-link" data-st="rest">今天不出摊</button>');
      }
    }
    box.innerHTML = html;
  }

  $('stallBar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-st]'); if (!b) return;
    var k = b.dataset.st, td = C.localDate(now());
    if (k === 'start') openStart();
    else if (k === 'close') closeCurrent();
    else if (k === 'edit') { var t = current(); if (t) editTrip(t.id); }
    else if (k === 'stale') askStale(true);
    else if (k === 'rest') openRest(td);
    else if (k === 'unrest') unrest(td);
  });

  // 出摊中每半分钟更新一下“已出摊多久”；过了时间变成“忘了收摊”时整页刷新
  var wasStale = false;
  setInterval(function () {
    if (!A() || A().page() !== 'today' || document.hidden) return;
    var s = !!stale();
    if (s !== wasStale) { wasStale = s; A().refresh(); return; }
    if (current()) renderBar();
  }, 30000);

  // =====================================================
  //  店铺页：早午晚市的分界时间、出摊地点
  // =====================================================
  function shopHtml() {
    var a = A(), P = st().periods || C.DEFAULT_PERIODS;
    var rows = [['am', '早市从'], ['noon', '午市从'], ['pm', '晚市从']];
    var html = '<div class="card">' + a.cardTitle('clock', 'o', '早市、午市、晚市', '每一笔卖货按记账时间自动分到早市、午市、晚市，不用自己切换。晚市一直算到第二天早市开始。分错了，点「今天卖的」里那一笔的小标签就能改。') +
      rows.map(function (r) {
        return '<div class="per-set c-' + a.PER_TONE[r[0]] + '"><span>' + ic(PERIOD_ICON[r[0]], 20) + r[1] + '</span>' +
          '<input type="time" data-pa="per" data-k="' + r[0] + '" value="' + esc(P[r[0]]) + '" aria-label="' + r[1] + '几点"></div>';
      }).join('') + '</div>';

    html += '<div class="card">' + a.cardTitle('pin', 'p', '出摊地点', '开始出摊时选。改了名字，以前的记录也跟着用新名字；删掉的地点不再出现在选项里，以前的记录保留原来的名字；两个名字其实是同一个地方，点「合并」，以前的记录一起归过去。');
    var list = placesSorted();
    html += list.length ? list.map(function (p) {
      return '<div class="pl-row"><input data-pa="plname" data-id="' + p.id + '" value="' + esc(p.name) + '" maxlength="16" aria-label="地点名字">' +
        (list.length > 1 ? '<button type="button" class="link-btn" data-pa="plmerge" data-id="' + p.id + '">合并</button>' : '') +
        '<button type="button" class="x" data-pa="pldel" data-id="' + p.id + '" aria-label="删除这个地点">' + ic('x', 18) + '</button></div>';
    }).join('') : '<div class="muted small" style="margin-bottom:8px">还没有地点。开始出摊时也可以直接新增。</div>';
    html += '<div class="new-place"><input id="plShopNew" placeholder="例如 菜市场门口" maxlength="16" autocomplete="off" aria-label="新地点的名字">' +
      '<button type="button" class="btn btn-ghost" data-pa="pladd">添加</button></div></div>';
    return html;
  }

  function mergePlace(fromId) {
    var a = A(), from = placeById(fromId); if (!from) return;
    var others = placesSorted().filter(function (p) { return p.id !== fromId; });
    a.openSheet('<h3>把「' + esc(from.name) + '」合并到</h3>' +
      '<div class="place-grid" id="mgGrid">' + others.map(function (p) {
        return '<button type="button" data-mg="' + p.id + '">' + ic('pin', 18) + '<span>' + esc(p.name) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="small muted" style="margin:6px 2px 10px">合并后，以前在「' + esc(from.name) + '」的记录都算到选的那个地点，「' + esc(from.name) + '」从列表里去掉。</div>' +
      '<button class="btn btn-ghost big wide" id="mgCancel">取消</button>');
    $('mgCancel').onclick = a.closeSheet;
    $('mgGrid').onclick = function (e) {
      var b = e.target.closest('[data-mg]'); if (!b) return;
      var to = placeById(b.dataset.mg); if (!to) return;
      if (!confirm('把「' + from.name + '」合并到「' + to.name + '」？')) return;
      var n = 0;
      recs().forEach(function (r) {
        if (!r.deleted && r.type === 'trip' && r.placeId === from.id) { S.update(r.id, { placeId: to.id, placeName: to.name }); n++; }
      });
      to.usedTs = Math.max(to.usedTs || 0, from.usedTs || 0);
      st().places = places().filter(function (p) { return p.id !== from.id; });
      S.save();
      a.closeSheet();
      a.toast('合并好了' + (n ? '：' + n + ' 趟算到「' + to.name + '」' : ''), 3000);
      a.refresh();
    };
  }

  var shop = $('page-shop');
  shop.addEventListener('change', function (e) {
    var el = e.target.closest('[data-pa]'); if (!el) return;
    var a = A();
    if (el.dataset.pa === 'per') {
      var P = Object.assign({}, st().periods || C.DEFAULT_PERIODS);
      P[el.dataset.k] = el.value;
      if (!C.validPeriods(P)) { a.toast('要按 早市 → 午市 → 晚市 的顺序，从早到晚', 3000); el.value = (st().periods || C.DEFAULT_PERIODS)[el.dataset.k]; return; }
      st().periods = P; S.save(); a.toast('时段已保存');
    } else if (el.dataset.pa === 'plname') {
      var p = placeById(el.dataset.id), name = el.value.trim().slice(0, 16);
      if (!p) return;
      if (!name) { el.value = p.name; return; }
      p.name = name; S.save(); a.toast('地点已改名');
    }
  });
  shop.addEventListener('click', function (e) {
    var el = e.target.closest('[data-pa]'); if (!el || el.tagName === 'INPUT') return;
    var a = A(), k = el.dataset.pa;
    if (k === 'pladd') {
      var inp = $('plShopNew');
      if (!addPlace(inp.value)) { a.toast('写一下地点的名字'); inp.focus(); return; }
      a.toast('已添加地点'); a.refresh();
    } else if (k === 'pldel') {
      var p = placeById(el.dataset.id); if (!p) return;
      if (!confirm('删除地点「' + p.name + '」？\n以前的记录保留原来的名字。')) return;
      // 以前的记录记住删掉时的名字（中间改过名的，不会退回旧名）
      recs().forEach(function (r) {
        if (!r.deleted && r.type === 'trip' && r.placeId === p.id && r.placeName !== p.name) S.update(r.id, { placeName: p.name });
      });
      st().places = places().filter(function (x) { return x.id !== p.id; });
      S.save(); a.refresh();
    } else if (k === 'plmerge') mergePlace(el.dataset.id);
  });

  window.Stall = {
    PERIOD_NAME: PERIOD_NAME, PERIOD_ICON: PERIOD_ICON, REST_ICON: REST_ICON,
    current: current, stale: stale, bizDate: bizDate, worked: worked, placeName: placeName,
    renderBar: renderBar, askStale: askStale, openStart: openStart, closeCurrent: closeCurrent, showSummary: showSummary,
    startTrip: startTrip, addPlace: addPlace, placeById: placeById, places: places, closeStale: closeStale, lateToast: lateToast, tripStats: tripStats, tripFields: tripFields,
    editTrip: editTrip, tripRows: tripRows, timeline: timeline, saleFields: saleFields, autoToast: autoToast,
    whenChips: whenChips, bindWhen: bindWhen, whenText: whenText, periodTag: periodTag, openPeriod: openPeriod,
    restOn: restOn, restText: restText, openRest: openRest, unrest: unrest, stockInfo: stockInfo, saveEggs: saveEggs,
    shopHtml: shopHtml
  };
})();
