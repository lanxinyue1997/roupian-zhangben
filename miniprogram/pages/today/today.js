// 今日页：出摊/收摊、卖一份点一下、刚记的（随时撤销）、今天卖的、今日概况（赚了多少、目标、今天出摊）、收摊盘点、今天买东西
var B = require('../../lib/biz.js');
var backup = require('../../lib/backup.js');
var C = B.C, S = B.S;

var CHEERS = ['今天辛苦了，再卖的都是额外的', '今天这锅汤没白熬', '太厉害了，收摊前再冲一把'];
var WHEN_CHIPS = [{ id: 'now', name: '现在' }, { id: 'am', name: '早市' }, { id: 'noon', name: '午市' }, { id: 'pm', name: '晚市' }, { id: 'time', name: '几点…' }];
var FOLD_AT = 3;
var tickTimer = null;

function whenOf(w) {
  if (!w || w.mode === 'now') return { mode: 'now' };
  if (w.mode === 'time') return { mode: 'time', time: w.time };
  return { mode: 'period', period: w.mode };
}
function intOrNull(v) { v = String(v == null ? '' : v).trim(); return v === '' ? null : (parseInt(v, 10) || 0); }

Component({
  behaviors: [require('../../lib/ui.js'), require('../../lib/stallui.js')],
  data: {
    dateText: '', bar: null, banner: null,
    groups: [], singles: [], noProducts: false, just: null,
    sales: [], salesMore: 0, salesCount: 0, showAllSales: false,
    board: null, stock: null,
    cats: [], buys: [], buysMore: 0, showAllBuys: false, buyTotal: '', onceTotal: '',
    whenChips: WHEN_CHIPS
  },
  methods: {
    onLoad: function () { this.justId = null; this.boardOpen = null; this.boardFor = null; this.lastGoalReached = null; this.bannerOff = null; this.askedStale = {}; },
    onShow: function () {
      this.selectTab(0);
      this.lastGoalReached = null;
      this.refresh();
      this.takeBusToast();
      this.askStale(false);
      var self = this;
      clearInterval(tickTimer);
      tickTimer = setInterval(function () { self.tick(); }, 30000);
    },
    onHide: function () { clearInterval(tickTimer); },
    onUnload: function () { clearInterval(tickTimer); },
    // 出摊中每半分钟更新一下“已摆多久”；过了时间变成“忘了收摊”时整页刷新
    tick: function () {
      var s = !!B.stale();
      if (s !== !!this.wasStale) { this.wasStale = s; this.refresh(); return; }
      if (B.current()) this.setData({ bar: this.barView() });
    },

    // =====================================================
    //  把数据算好交给页面
    // =====================================================
    refresh: function () {
      this.goalJust = false;
      var st = B.st(), bd = B.bizDate(), ci = B.costInfo();
      var day = C.summarizeDay(S.get().records, bd, st, { costBySku: ci.bySku, now: B.now() });

      // 卖货方块
      function tile(p, s, rank, n) {
        var sold = day.bySku[s.id] ? day.bySku[s.id].qty : 0, nm = B.skuShort(p, s);
        return { id: s.id, name: nm, long: nm.length >= 3, icon: B.icon(B.prodIcon(p.name, rank, n)), price: B.yuan(s.priceFen), sold: sold };
      }
      var groups = [], singles = [];
      st.products.forEach(function (p) {
        if (p.mode !== 'sell' || !p.skus.length) return;
        if (p.skus.length > 1) {
          var order = p.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; });
          groups.push({ id: p.id, name: p.name, tiles: p.skus.map(function (s) { return tile(p, s, order.indexOf(s), p.skus.length); }) });
        } else singles.push(tile(p, p.skus[0], 0, 1));
      });

      // 今天卖的
      var list = S.get().records.filter(function (r) {
        return !r.deleted && r.date === bd && (r.type === 'sale' || r.type === 'extra');
      }).sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
      var sales = list.map(function (r) {
        var k = B.PERIOD_NAME[r.session] ? r.session : 'pm';
        return { id: r.id, title: B.describe(r), per: k, perName: B.PERIOD_NAME[k], time: r.noTime ? '补记' : B.hhmm(r.at || r.ts),
          amt: B.yuan(r.type === 'sale' ? r.qty * r.priceFen : r.amountFen) };
      });

      // 今天买东西
      var total = 0, once = 0;
      var buys = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === bd; })
        .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); })
        .map(function (r) {
          if (r.oneTime) once += r.amountFen; else total += r.amountFen;
          return { id: r.id, title: B.purchaseText(r), prod: r.productName || '', once: !!r.oneTime, time: B.hhmm(r.ts), amt: B.yuan(r.amountFen) };
        });

      this.setData({
        dateText: B.dateLabel(bd), bar: this.barView(), banner: this.bannerView(),
        groups: groups, singles: singles, noProducts: !groups.length && !singles.length,
        just: this.justView(bd),
        sales: this.data.showAllSales ? sales : sales.slice(0, FOLD_AT), salesMore: Math.max(0, sales.length - FOLD_AT), salesCount: sales.length,
        board: this.boardView(day, ci),
        stock: this.stockView(),
        cats: B.buyCats().map(function (c) { return { id: c[0], name: c[1], icon: B.icon(c[2]) }; }),
        buys: this.data.showAllBuys ? buys : buys.slice(0, FOLD_AT), buysMore: Math.max(0, buys.length - FOLD_AT),
        buyTotal: B.yuan(total), onceTotal: once ? B.yuan(once) : ''
      });
    },

    // 顶上的出摊状态条：忘了收摊 / 出摊中 / 今天休息 / 开始出摊
    barView: function () {
      var old = B.stale(), t = B.current();
      if (old) return { kind: 'stale', text: B.dateLabel(old.date) + ' ' + B.hhmm(old.startTs) + ' 出摊' };
      if (t) return { kind: 'on', place: B.placeName(t), start: B.hhmm(t.startTs), dur: C.durText(C.tripMinutes(t, B.now())) };
      var td = B.today(), rest = B.restOn(td);
      if (rest) return { kind: 'rest', text: B.restText(rest), icon: B.icon(B.REST_ICON[rest.reason] || 'r-dots') };
      return { kind: 'start', canRest: !B.worked(td) };
    },
    // 收摊后 / 很久没备份时的提醒（出摊中不出来，免得把卖货按钮挤下去）
    bannerView: function () {
      if (B.current()) return null;
      var td = B.today(), nowD = new Date(B.now()), ts = S.get().lastBackupTs;
      var doneToday = ts && C.localDate(ts) === td;
      var hasToday = S.get().records.some(function (r) {
        return !r.deleted && r.date === td && (r.type === 'sale' || r.type === 'extra' || r.type === 'stock' || r.type === 'purchase');
      });
      var evening = hasToday && nowD.getHours() >= 18 && !doneToday;
      if (!(evening || B.needBackup()) || this.bannerOff === td) return null;
      var d = B.daysSinceBackup();
      return evening ? { l1: '收摊了？', l2: '把今天的账存一份' }
        : { l1: d === null ? '账本还没备份过，' : '已经 ' + d + ' 天没备份了，', l2: '存一份更安心' };
    },
    justView: function (bd) {
      var id = this.justId, r = id && B.byId(id);
      if (!r || r.date !== bd) return null;
      var nm = r.skuName && r.skuName !== '默认' ? r.skuName : r.productName;
      return { text: nm + ' ' + r.qty + ' ' + B.unitOfProduct(r.productId), amt: '+' + B.yuan(r.priceFen * r.qty), gone: !!r.deleted };
    },
    boardView: function (day, ci) {
      var st = B.st(), p = C.progress(day, st, ci.bySku), est = p.mode === 'est', mu = B.mainUnit();
      var spent = est ? day.fixedFen + day.estCostFen : day.purchaseFen + day.fixedFen;
      var loss = p.profitFen < 0, g = p.goal;
      var estTip = '';
      if (est) {
        estTip = '今天还没记买东西，花出去的钱是按账本算出的单份成本估的（卖出份数 × 单份成本）。今天买了东西，在下面记一笔，就变成真实数字。';
        if (!ci.known[st.mainSkuId]) estTip += B.TIP_NODATA; else if (!ci.enough) estTip += B.TIP_SHORT;
      }
      // 每个商品卖了多少
      var chips = [], seen = {};
      st.products.forEach(function (pr) {
        seen[pr.id] = true;
        var x = day.byProduct[pr.id];
        chips.push({ id: pr.id, name: pr.name, qty: x ? x.qty : 0, unit: pr.unit || '份', icon: B.icon(B.forProduct(pr.name)) });
      });
      Object.keys(day.byProduct).forEach(function (id) {
        if (!seen[id]) chips.push({ id: id, name: day.byProduct[id].name, qty: day.byProduct[id].qty, unit: '份', icon: B.icon(B.forProduct(day.byProduct[id].name)) });
      });
      // 目标
      var goal = null, justReached = false;
      if (g) {
        justReached = g.reached && this.lastGoalReached === false;
        goal = { text: (g.type === 'bowls' ? g.target + ' ' + mu : B.yuan(g.targetFen)) + (g.todayOnly ? '（只限今天）' : ''), reached: g.reached, pct: Math.round(g.ratio * 100) };
        var cheer = CHEERS[new Date(B.now()).getDate() % CHEERS.length];
        if (g.reached) {
          var more = g.type === 'bowls' ? g.done - g.target : -g.gapFen;
          goal.sub = more > 0 ? (g.type === 'bowls' ? '已经多卖了 ' + more + ' ' + mu + '，' : '已经多赚了 ' + B.yuan(more) + '，') + cheer : cheer;
        } else {
          goal.left = g.type === 'bowls' ? '还差 ' + g.bowlsLeft + ' ' + mu : '还差 ' + B.yuan(g.gapFen) + (g.bowlsLeft === null ? '' : '，约 ' + g.bowlsLeft + ' ' + mu);
          goal.done = g.type === 'bowls' ? '已卖 ' + g.done + ' ' + mu : '已赚 ' + B.yuan(Math.max(0, p.profitFen));
        }
      }
      if (justReached) { wx.vibrateLong(); this.goalJust = true; this.toast('目标达成！' + CHEERS[0], 3000); }
      this.lastGoalReached = g ? g.reached : null;
      // 今天出了哪几趟 + 出摊时长和时薪
      var trips = null;
      if (day.trips.length) {
        var mins = day.trips.reduce(function (n, t) { return n + C.tripMinutes(t, B.now()); }, 0);
        var hrs = day.hours > 0 ? '共 ' + (day.hours < 1 ? Math.round(mins) + ' 分钟' : day.hours + ' 小时') +
          (p.profitFen > 0 && day.hours >= 0.5 ? ' · 时薪' + (est ? '约 ' : ' ') + B.yuan(Math.round(p.profitFen / day.hours)) : '') : '';
        trips = { hrs: hrs, rows: B.tripRows(day.trips) };
      }
      // 出摊中默认收起成一行（让卖货按钮留在第一屏），没出摊时默认展开
      var onTrip = !!B.current();
      if (this.boardFor !== onTrip) { this.boardOpen = null; this.boardFor = onTrip; }
      var open = this.boardOpen === null ? !onTrip : this.boardOpen;
      return {
        open: open, loss: loss, est: est, estTip: estTip,
        profit: C.fmt(Math.abs(p.profitFen)), profitY: B.yuan(Math.abs(p.profitFen)),
        revenue: B.yuan(day.revenueFen), spent: B.yuan(spent),
        bowls: day.mainBowls, unit: mu, chips: chips, total: chips.length > 1 ? day.totalItems : null,
        goal: goal, trips: trips
      };
    },
    stockView: function () {
      var list = B.skusOf('stock'), tt = B.stockTrip(), t = tt.trip;
      if (!list.length || !t) return null;     // 还没出摊：开始出摊时就能填带了几个
      var no = C.tripsOn(S.get().records, t.date).map(function (x) { return x.id; }).indexOf(t.id) + 1;
      return {
        no: tt.n > 1 ? no : 0,
        rows: list.map(function (x) {
          var r = S.getTripStock(t.id, x.sku.id), u = x.product.unit || '个';
          var noLeft = !r || r.left === null || r.left === undefined;
          var sold = r ? C.stockSold(r) : 0, brought = r && r.brought ? r.brought : '';
          return { id: x.sku.id, name: C.skuLabel(x.product, x.sku), price: B.yuan(x.sku.priceFen), unit: u,
            brought: brought, left: noLeft ? '' : r.left, waiting: !!(brought && noLeft),
            sold: sold, amt: B.yuan(sold * x.sku.priceFen), warn: !!(r && !noLeft && r.left > r.brought) };
        })
      };
    },

    // =====================================================
    //  出摊、收摊
    // =====================================================
    onBar: function (e) {
      var k = e.currentTarget.dataset.k, td = B.today();
      if (k === 'start') this.openStart();
      else if (k === 'close') this.closeTrip();
      else if (k === 'edit') { var t = B.current(); if (t) this.openTrip(t.id); }
      else if (k === 'stale') this.askStale(true);
      else if (k === 'rest') this.openRest(td);
      else if (k === 'unrest') this.doUnrest(td);
    },
    openStart: function () {
      if (B.stale()) { this.askStale(true); return; }
      this.openSheet({
        kind: 'start', time: B.hhmm(B.now()), place: B.lastPlaceId(), places: this.placeChips(), adding: false, newName: '',
        eggs: B.skusOf('stock').map(function (x) { return { id: x.sku.id, name: C.skuLabel(x.product, x.sku), unit: x.product.unit || '个', val: '' }; })
      });
    },
    onStartGo: function () {
      var sh = this.data.sheet, nowText = B.hhmm(B.now()), ts = B.now();
      if (sh.time && sh.time !== nowText) {
        var r = B.startFromText(sh.time);
        if (r.error) { this.say(r.error); return; }
        ts = r.ts;
      }
      var t = B.startTrip({ startTs: ts, placeId: sh.place });
      sh.eggs.forEach(function (x) { var n = parseInt(x.val, 10); if (n > 0) B.saveStock(t, x.id, n, null); });
      wx.vibrateShort({ type: 'light' });
      this.closeSheet();
      var pn = B.placeName(t);
      this.refresh();
      this.toast('开始出摊' + (pn ? '：' + pn : '') + '，加油！');
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    closeTrip: function () {
      var t = B.closeCurrent(); if (!t) return;
      this.refresh();
      this.openSummary(t.id, true);
    },
    /** 收摊小结：这趟卖了多少、赚了多少；收摊时间可以改；茶叶蛋填剩几个 */
    openSummary: function (id, fresh) {
      var t = B.byId(id); if (!t) return;
      var ss = B.tripStats(t), profit = ss.revenueFen - ss.costFen;
      this.openSheet({
        kind: 'summary', id: id, fresh: fresh, title: fresh ? '收摊了，辛苦！' : '第 ' + B.tripNo(t) + ' 趟',
        start: B.hhmm(t.startTs), end: B.hhmm(t.endTs || B.now()), end0: B.hhmm(t.endTs || B.now()),
        place: B.placeName(t) || '没填地点', dur: C.durText(C.tripMinutes(t, B.now())),
        revenue: B.yuan(ss.revenueFen), unknown: ss.unknown, profit: B.yuan(profit), loss: profit < 0,
        items: Object.keys(ss.items).map(function (k) { var x = ss.items[k]; return x.name + ' ' + x.qty + ' ' + x.unit; }).join('、'),
        eggs: B.skusOf('stock').map(function (x) {
          var r = S.getTripStock(t.id, x.sku.id);
          return { id: x.sku.id, name: C.skuLabel(x.product, x.sku), unit: x.product.unit || '个',
            b: r && r.brought ? String(r.brought) : '', l: r && r.left !== null && r.left !== undefined ? String(r.left) : '' };
        })
      });
    },
    onSummaryOk: function () {
      var sh = this.data.sheet, t = B.byId(sh.id); if (!t) { this.closeSheet(); return; }
      if (sh.end && sh.end !== sh.end0) {
        var e = B.endFromText(t, sh.end);
        if (e.error) { this.say(e.error); return; }
        S.update(t.id, { endTs: e.ts });
      }
      t = B.byId(sh.id);
      sh.eggs.forEach(function (x) { B.saveStock(t, x.id, intOrNull(x.b), intOrNull(x.l)); });
      this.closeSheet(); this.refresh();
      if (sh.fresh) this.toast('收摊了，回家好好休息');
    },
    onSummaryUndo: function () {
      S.update(this.data.sheet.id, { endTs: undefined });
      this.closeSheet(); this.refresh(); this.toast('好的，接着卖');
    },
    /** 上一趟忘了收摊：问几点收的（默认最后一笔账的时间） */
    askStale: function (force) {
      var t = B.stale(); if (!t) return;
      if (!force && (this.askedStale[t.id] || this.data.sheet)) return;
      this.askedStale[t.id] = true;
      var last = C.lastTripTs(S.get().records, t.id), pn = B.placeName(t);
      this.openSheet({
        kind: 'stale', id: t.id, end: B.hhmm(last || t.startTs),
        info: B.dateLabel(t.date) + ' ' + B.hhmm(t.startTs) + ' 出摊' + (pn ? '（' + pn + '）' : '') + '，还没点「收摊」。几点收的？',
        note: last ? '先填了这一趟最后一笔账的时间' : '这一趟没记账，先填了出摊时间'
      });
    },
    onStaleOk: function () {
      var sh = this.data.sheet, t = B.byId(sh.id); if (!t) return;
      var e = B.endFromText(t, sh.end);
      if (e.error) { this.say(e.error); return; }
      S.update(t.id, { endTs: e.ts });
      this.closeSheet(); this.refresh(); this.toast('已补上收摊时间');
    },
    // =====================================================
    //  卖一份，点一下
    // =====================================================
    onSell: function (e) {
      var f = C.findSku(B.st(), e.currentTarget.dataset.sku); if (!f) return;
      this.justId = null;
      var res = B.addSale(f.product, f.sku, 1, 'tap');
      this.justId = res.rec.id;
      wx.vibrateShort({ type: 'light' });
      this.refresh();
      var nm = C.skuLabel(f.product, f.sku);
      if (this.goalToastShown()) return;
      if (res.auto) this.autoToast(res.trip, '+1 ' + nm);
      else this.toast('+1 ' + nm);
    },
    /** 刚达成目标时，「目标达成」的提示不让别的提示盖掉 */
    goalToastShown: function () { var g = this.goalJust; this.goalJust = false; return g; },
    /** 自动开始出摊后的提示（带「改时间」按钮） */
    autoToast: function (trip, prefix) {
      var self = this;
      this.toast((prefix ? prefix + '，' : '') + '已自动开始出摊，可以改时间', 5000, { label: '改时间', fn: function () { self.openTrip(trip.id); } });
    },
    onJustUndo: function () { if (this.justId) { S.remove(this.justId); this.hideToast(); this.refresh(); } },
    onJustRedo: function () { if (this.justId) { S.restore(this.justId); this.refresh(); } },

    // ----- 齿轮：快速改单价 -----
    // 货架是空的：去店铺页，直接新建一个商品
    onAddProd: function () { require('../../lib/bus.js').addProd = true; wx.switchTab({ url: '/pages/shop/shop' }); },
    onPrices: function () {
      this.openSheet({
        kind: 'price',
        groups: B.st().products.filter(function (p) { return p.skus.length; }).map(function (p) {
          return { id: p.id, name: p.name, multi: p.skus.length > 1, skus: p.skus.map(function (s) {
            return { id: s.id, name: s.name && s.name !== '默认' ? s.name : p.name, val: s.priceFen ? C.fmt(s.priceFen) : '', unit: p.unit || '份' };
          }) };
        })
      });
    },
    onPriceSave: function () {
      var vals = {}, bad = null;
      this.data.sheet.groups.forEach(function (g) { g.skus.forEach(function (s) {
        var fen = C.toFen(s.val);
        if (bad === null && (isNaN(fen) || fen <= 0)) bad = s.name;
        vals[s.id] = fen;
      }); });
      if (bad !== null) { this.say(bad + ' 的价格要大于 0'); return; }
      var changed = 0;
      B.st().products.forEach(function (p) { p.skus.forEach(function (s) {
        if (vals[s.id] !== undefined && vals[s.id] !== s.priceFen) { s.priceFen = vals[s.id]; changed++; }
      }); });
      S.save(); this.closeSheet();
      this.toast(changed ? '单价已保存' : '价格没有变');
      this.refresh();
    },
    onGoShop: function () { this.closeSheet(); wx.switchTab({ url: '/pages/shop/shop' }); },

    // ----- 补记时选“什么时候卖的” -----
    onWhen: function (e) {
      var id = e.currentTarget.dataset.id, o = { 'sheet.when.mode': id };
      if (id === 'time' && !this.data.sheet.when.time) o['sheet.when.time'] = B.hhmm(B.now());
      this.setData(o);
    },

    // ----- 一次记好几份：三个滚轮（数量 / 商品 / 规格） -----
    onBatch: function () {
      var products = B.st().products.filter(function (p) { return p.mode === 'sell' && p.skus.length; });
      if (!products.length) { this.say('还没有“现卖现记”的商品'); return; }
      var mainF = C.findSku(B.st(), B.st().mainSkuId);
      var pi = Math.max(0, products.indexOf(mainF && mainF.product));
      var qtys = []; for (var i = 1; i <= 99; i++) qtys.push(String(i));
      this.batchProducts = products;
      this.openSheet({ kind: 'batch', qtys: qtys, prods: products.map(function (p) { return p.name; }), skus: [], value: [1, pi, 0], typed: '', when: { mode: 'now', time: '' }, btn: '' });
      this.batchSkus(pi, 1, true);
    },
    batchSkus: function (pi, qi, useMain) {
      var p = this.batchProducts[pi], mainId = B.st().mainSkuId;
      var si = useMain ? Math.max(0, p.skus.map(function (s) { return s.id; }).indexOf(mainId)) : 0;
      this.setData({ 'sheet.skus': p.skus.map(function (s) { return s.name || '默认'; }), 'sheet.value': [qi, pi, si] });
      this.batchBtn();
    },
    onBatchWheel: function (e) {
      var v = e.detail.value, old = this.data.sheet.value;
      var qi = Math.max(0, Math.min(98, v[0])), pi = Math.max(0, Math.min(this.batchProducts.length - 1, v[1]));
      var typed = qi !== old[0] ? '' : this.data.sheet.typed;
      if (pi !== old[1]) { this.setData({ 'sheet.typed': typed }); this.batchSkus(pi, qi, true); return; }
      this.setData({ 'sheet.value': [qi, pi, v[2]], 'sheet.typed': typed });
      this.batchBtn();
    },
    onBatchTyped: function (e) {
      var n = parseInt(e.detail.value, 10), o = { 'sheet.typed': e.detail.value };
      if (n > 0 && n <= 99) o['sheet.value[0]'] = n - 1;
      this.setData(o); this.batchBtn();
    },
    batchSel: function () {
      var sh = this.data.sheet, p = this.batchProducts[sh.value[1]], s = p.skus[sh.value[2]] || p.skus[0];
      var typed = parseInt(sh.typed, 10), qty = typed > 0 ? typed : sh.value[0] + 1;
      return { p: p, s: s, qty: qty };
    },
    batchBtn: function () {
      var x = this.batchSel();
      this.setData({ 'sheet.btn': '记上 ' + x.qty + ' ' + (x.p.unit || '份') + ' ' + C.skuLabel(x.p, x.s) + ' = ' + B.yuan(x.qty * x.s.priceFen) });
    },
    onBatchOk: function () {
      var x = this.batchSel(), when = whenOf(this.data.sheet.when);
      var res = B.addSale(x.p, x.s, x.qty, 'batch', when);
      if (res.error) { this.say(res.error); return; }
      wx.vibrateShort({ type: 'light' });
      this.closeSheet(); this.refresh();
      if (this.goalToastShown()) return;
      var msg = '已记上 ' + x.qty + ' ' + (x.p.unit || '份') + ' ' + C.skuLabel(x.p, x.s);
      if (res.auto) this.autoToast(res.trip, msg); else this.toast(msg + B.whenText(when));
    },

    // ----- 直接登记营业额 -----
    onExtra: function () { this.openSheet({ kind: 'extra', amount: '', when: { mode: 'now', time: '' } }); },
    onAddAmt: function (e) {
      var add = Number(e.currentTarget.dataset.add), cur = C.toFen(this.data.sheet.amount);
      this.setData({ 'sheet.amount': add === 0 ? '' : C.fmt((isNaN(cur) ? 0 : cur) + add * 100) });
    },
    onExtraOk: function () {
      var fen = C.toFen(this.data.sheet.amount), when = whenOf(this.data.sheet.when);
      if (isNaN(fen) || fen <= 0) { this.say('请填一个大于 0 的金额'); return; }
      var res = B.addExtra(fen, when);
      if (res.error) { this.say(res.error); return; }
      this.closeSheet(); this.refresh();
      if (this.goalToastShown()) return;
      if (res.auto) this.autoToast(res.trip, '已登记营业额 ' + B.yuan(fen));
      else this.toast('已登记营业额 ' + B.yuan(fen) + B.whenText(when));
    },

    // =====================================================
    //  今天卖的
    // =====================================================
    onPeriodTag: function (e) {
      var r = B.byId(e.currentTarget.dataset.id); if (!r) return;
      this.openSheet({ kind: 'period', id: r.id, cur: r.session,
        pers: ['am', 'noon', 'pm'].map(function (k) { return { id: k, name: B.PERIOD_NAME[k], icon: B.icon(B.PERIOD_ICON[k]) }; }) });
    },
    onPeriodPick: function (e) {
      var k = e.currentTarget.dataset.id, sh = this.data.sheet;
      this.closeSheet();
      if (k !== sh.cur) { S.update(sh.id, { session: k, periodManual: true }); this.toast('这一笔改成' + B.PERIOD_NAME[k] + '了'); }
      this.refresh();
    },
    onDel: function (e) {
      var r = B.byId(e.currentTarget.dataset.id), self = this; if (!r) return;
      var text = r.type === 'purchase' ? B.purchaseText(r) + ' ' + B.yuan(r.amountFen)
        : r.type === 'extra' ? '登记营业额 ' + B.yuan(r.amountFen) : B.describe(r);
      var gone = B.removeRec(r.id);
      this.refresh();
      this.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () {
        gone.forEach(function (id) { S.restore(id); }); self.refresh(); self.toast('已找回 ' + text);
      } });
    },
    onFold: function (e) {
      var k = e.currentTarget.dataset.k, o = {};
      o[k] = !this.data[k];
      this.setData(o); this.refresh();
    },

    // =====================================================
    //  今日概况 + 目标
    // =====================================================
    onBoardToggle: function () {
      var onTrip = !!B.current(), open = this.boardOpen === null ? !onTrip : this.boardOpen;
      this.boardOpen = !open; this.boardFor = onTrip;
      this.refresh();
    },
    onGoal: function () {
      var st = B.st(), day = C.summarizeDay(S.get().records, B.bizDate(), st);
      var cur = day.goal || st.goal || { type: 'profit' };
      this.openSheet({ kind: 'goal', type: cur.type || 'profit', profit: cur.profitFen ? C.fmt(cur.profitFen) : '', bowls: cur.bowls ? String(cur.bowls) : '',
        everyday: false, canReset: !!day.goal, unit: B.mainUnit(), prod: B.mainProductName() });
    },
    onGoalType: function (e) { this.setData({ 'sheet.type': e.currentTarget.dataset.id }); },
    onGoalQuick: function (e) {
      var v = String(e.currentTarget.dataset.v);
      this.setData(this.data.sheet.type === 'bowls' ? { 'sheet.bowls': v } : { 'sheet.profit': v });
    },
    onGoalEveryday: function () { this.setData({ 'sheet.everyday': !this.data.sheet.everyday }); },
    onGoalOk: function () {
      var sh = this.data.sheet, isB = sh.type === 'bowls';
      var f = C.toFen(sh.profit), g = { type: sh.type, profitFen: isNaN(f) ? 0 : f, bowls: parseInt(sh.bowls, 10) || 0 };
      if ((isB && !(g.bowls > 0)) || (!isB && !(g.profitFen > 0))) { this.say('请填一个大于 0 的目标'); return; }
      B.setGoal(g, sh.everyday);
      this.closeSheet();
      this.lastGoalReached = null;
      this.refresh();
      this.toast(sh.everyday ? '已设为每天的目标' : '今天的目标已更新');
    },
    onGoalReset: function () { B.resetGoal(); this.closeSheet(); this.refresh(); this.toast('已用回每日目标'); },

    // ----- 收摊盘点 -----
    onStockInput: function (e) {
      var t = B.stockTrip().trip; if (!t) return;
      var id = e.currentTarget.dataset.id, f = e.currentTarget.dataset.f, v = e.detail.value;
      var row = this.data.stock.rows.filter(function (x) { return x.id === id; })[0]; if (!row) return;
      var b = f === 'b' ? v : row.brought, l = f === 'l' ? v : row.left;
      B.saveStock(t, id, parseInt(b, 10) || 0, String(l).trim() === '' ? null : (parseInt(l, 10) || 0));
      this.refresh();
    },

    // =====================================================
    //  今天买东西
    // =====================================================
    onBuy: function (e) {
      var id = e.currentTarget.dataset.cat, st = B.st();
      var fors = [{ id: '', name: '通用（大家分摊）' }].concat(st.products.map(function (p) { return { id: p.id, name: p.name }; }), [{ id: '__once', name: '一次性成本' }]);
      this.openSheet({ kind: 'buy', cat: id, name: B.catName(id), other: id === 'other', gas: id === 'gas', amount: '', note: '',
        forPid: B.defaultFor(id), fors: fors, recent: id === 'other' ? B.recentOtherNotes() : [] });
    },
    onRecentNote: function (e) { this.setData({ 'sheet.note': e.currentTarget.dataset.v }); },
    onFor: function (e) { this.setData({ 'sheet.forPid': e.currentTarget.dataset.id }); },
    onBuySave: function () {
      var sh = this.data.sheet, fen = C.toFen(sh.amount), note = (sh.note || '').trim();
      if (sh.other && !note) { this.say('请写一下买了什么'); return; }
      if (isNaN(fen) || fen <= 0) { this.say('请填一个大于 0 的金额'); return; }
      B.addPurchase({ cat: sh.cat, fen: fen, note: note, forPid: sh.forPid });
      this.closeSheet(); this.refresh();
      this.toast('已记：' + sh.name + (note ? '·' + note : '') + ' ' + B.yuan(fen) + (sh.forPid === '__once' ? '（一次性）' : ''));
    },
    onAddCat: function () { wx.navigateTo({ url: '/pages/cat/cat?book=buy' }); },

    // ----- 备份提醒 -----
    onBannerSave: function () { var self = this; backup.save(function () { self.refresh(); }); },
    onBannerOff: function () { this.bannerOff = B.today(); this.refresh(); }
  }
});
