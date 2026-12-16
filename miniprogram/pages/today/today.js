// 今日页：出摊/收摊、卖一份点一下、刚记的（随时撤销）、今天卖的、今天赚了、今天买东西
var B = require('../../lib/biz.js');
var C = B.C, S = B.S;

var toastTimer = null, tickTimer = null;

Component({
  data: {
    dateText: '',
    trip: null,          // 正在出摊：{ place, start, dur }
    groups: [],          // 有好几个规格的商品：[{ name, tiles }]
    singles: [],         // 只有一个规格的商品
    noProducts: false,
    just: null,          // 刚记的那一份
    sales: [], salesMore: 0, showAllSales: false,
    hero: null,
    chips: [],
    cats: [],
    buys: [],
    sheet: null,         // 记买东西的面板
    toast: null
  },
  methods: {
    onLoad: function () { this.justId = null; },
    onShow: function () {
      this.refresh();
      var self = this;
      this.askStale();
      clearInterval(tickTimer);
      tickTimer = setInterval(function () { if (self.data.trip) self.refreshTrip(); }, 30000);
    },
    onHide: function () { clearInterval(tickTimer); },
    onUnload: function () { clearInterval(tickTimer); clearTimeout(toastTimer); },

    // ---------- 把数据算好交给页面 ----------
    refreshTrip: function () {
      var t = B.current();
      this.setData({ trip: t ? { place: B.placeName(t), start: B.hhmm(t.startTs), dur: B.durText(B.now() - t.startTs) } : null });
    },
    refresh: function () {
      var st = B.st(), bd = B.bizDate(), ci = B.costInfo();
      var day = C.summarizeDay(S.get().records, bd, st, { costBySku: ci.bySku, now: B.now() });
      var self = this;

      // 卖货方块
      function tile(p, s, rank, n) {
        var sold = day.bySku[s.id] ? day.bySku[s.id].qty : 0, nm = B.skuShort(p, s);
        return { id: s.id, name: nm, long: nm.length >= 3, icon: B.prodIcon(p.name, rank, n), price: B.yuan(s.priceFen), sold: sold };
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

      // 今天赚了
      var p = C.progress(day, st, ci.bySku), est = p.mode === 'est';
      var spent = est ? day.fixedFen + day.estCostFen : day.purchaseFen + day.fixedFen;
      var g = p.goal, goal = null;
      if (g) goal = { text: g.type === 'bowls' ? g.target + ' ' + B.mainUnit() : B.yuan(g.targetFen), pct: Math.round(g.ratio * 100), reached: g.reached };
      var hero = { loss: p.profitFen < 0, profit: C.fmt(Math.abs(p.profitFen)), revenue: B.yuan(day.revenueFen), spent: B.yuan(spent), est: est, goal: goal };
      var chips = st.products.map(function (pr) {
        var x = day.byProduct[pr.id];
        return { id: pr.id, name: pr.name, qty: x ? x.qty : 0, unit: pr.unit || '份', icon: B.forProduct(pr.name) };
      });

      // 今天买东西
      var buys = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === bd; })
        .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); })
        .map(function (r) { return { id: r.id, title: B.catName(r.category) + (r.note ? '·' + r.note : ''), once: !!r.oneTime, amt: B.yuan(r.amountFen) }; });

      this.setData({
        dateText: B.dateLabel(bd),
        groups: groups, singles: singles, noProducts: !groups.length && !singles.length,
        just: self.justView(bd),
        sales: sales.slice(0, self.data.showAllSales ? sales.length : 3), salesMore: Math.max(0, sales.length - 3), salesCount: sales.length,
        hero: hero, chips: chips,
        cats: B.buyCats().map(function (c) { return { id: c[0], name: c[1], icon: c[2] }; }),
        buys: buys
      });
      this.refreshTrip();
    },
    justView: function (bd) {
      var id = this.justId, r = id && S.get().records.filter(function (x) { return x.id === id; })[0];
      if (!r || r.date !== bd) return null;
      var nm = r.skuName && r.skuName !== '默认' ? r.skuName : r.productName;
      return { text: nm + ' ' + r.qty + ' ' + B.unitOfProduct(r.productId), amt: '+' + B.yuan(r.priceFen * r.qty), gone: !!r.deleted };
    },

    // ---------- 小提示（底部，可以带一个按钮） ----------
    toast: function (text, ms, act) {
      var self = this;
      this.toastAct = act || null;
      this.setData({ toast: { text: text, act: act ? act.label : '' } });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { self.toastAct = null; self.setData({ toast: null }); }, ms || 1800);
    },
    onToastAct: function () {
      var fn = this.toastAct && this.toastAct.fn;
      clearTimeout(toastTimer); this.toastAct = null; this.setData({ toast: null });
      if (fn) fn();
    },

    // ---------- 出摊、收摊 ----------
    askStale: function () {
      var t = B.stale(); if (!t || this.askedStale === t.id) return;
      this.askedStale = t.id;
      var self = this, last = C.lastTripTs(S.get().records, t.id) || t.startTs;
      wx.showModal({
        title: '上次忘了收摊',
        content: B.dateLabel(t.date) + ' ' + B.hhmm(t.startTs) + ' 出的摊还没收。按最后一笔（' + B.hhmm(last) + '）收摊？',
        confirmText: '收摊', confirmColor: '#c8302a', cancelText: '先不管',
        success: function (res) { if (res.confirm) { B.closeStale(); self.refresh(); self.toast('已按 ' + B.hhmm(last) + ' 收摊'); } }
      });
    },
    onStart: function () {
      var self = this;
      if (B.stale()) { B.closeStale(); }
      var ps = B.placesSorted().slice(0, 4);
      var items = ps.map(function (p) { return p.name; }).concat(['新加一个地点', '先不选地点']);
      wx.showActionSheet({
        alertText: '今天在哪儿摆？',
        itemList: items,
        success: function (res) {
          var i = res.tapIndex;
          if (i < ps.length) self.startAt(ps[i].id);
          else if (i === ps.length) self.newPlaceThenStart();
          else self.startAt('');
        }
      });
    },
    newPlaceThenStart: function () {
      var self = this;
      wx.showModal({
        title: '新加一个地点', editable: true, placeholderText: '例如 夜市路口', confirmText: '出摊', confirmColor: '#c8302a',
        success: function (res) {
          if (!res.confirm) return;
          var p = B.addPlace(res.content);
          self.startAt(p ? p.id : '');
        }
      });
    },
    startAt: function (placeId) {
      B.startTrip({ placeId: placeId });
      wx.vibrateShort({ type: 'light' });
      this.refresh();
      this.toast('开始出摊，生意兴隆');
    },
    onClose: function () {
      var self = this, t = B.current(); if (!t) return;
      wx.showModal({
        title: '收摊了？', content: '这一趟从 ' + B.hhmm(t.startTs) + ' 开始，摆了 ' + B.durText(B.now() - t.startTs) + '。',
        confirmText: '收摊', confirmColor: '#c8302a', cancelText: '还没',
        success: function (res) {
          if (!res.confirm) return;
          var done = B.closeCurrent();
          self.refresh();
          self.showSummary(done.id);
        }
      });
    },
    showSummary: function (id) {
      var t = S.get().records.filter(function (r) { return r.id === id; })[0]; if (!t) return;
      var s = B.tripStats(t), lines = [];
      lines.push('摆了 ' + B.durText((t.endTs || B.now()) - t.startTs) + '（' + B.hhmm(t.startTs) + '–' + B.hhmm(t.endTs || B.now()) + '）');
      Object.keys(s.items).forEach(function (k) { var x = s.items[k]; lines.push(x.name + ' ' + x.qty + ' ' + x.unit); });
      lines.push('收回来 ' + B.yuan(s.revenueFen));
      if (!s.unknown) lines.push('大约赚了 ' + B.yuan(s.revenueFen - s.costFen));
      else lines.push('多记几天买东西的账，就能算出赚了多少');
      wx.showModal({ title: '这一趟辛苦了', content: lines.join('\n'), showCancel: false, confirmText: '好', confirmColor: '#c8302a' });
    },

    // ---------- 卖一份，点一下 ----------
    onSell: function (e) {
      var f = C.findSku(B.st(), e.currentTarget.dataset.sku); if (!f) return;
      this.justId = null;
      var res = B.addSale(f.product, f.sku, 1, 'tap');
      this.justId = res.rec.id;
      wx.vibrateShort({ type: 'light' });
      this.refresh();
      var nm = B.skuShort(f.product, f.sku);
      this.toast(res.auto ? '+1 ' + nm + '，已自动开始出摊' : '+1 ' + nm);
    },
    onJustUndo: function () { if (this.justId) { S.remove(this.justId); this.setData({ toast: null }); this.refresh(); } },
    onJustRedo: function () { if (this.justId) { S.restore(this.justId); this.refresh(); } },

    // ---------- 今天卖的：删一笔（能撤销） ----------
    onDelSale: function (e) {
      var id = e.currentTarget.dataset.id, self = this;
      var r = S.get().records.filter(function (x) { return x.id === id; })[0]; if (!r) return;
      var text = B.describe(r);
      S.remove(id); this.refresh();
      this.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () { S.restore(id); self.refresh(); self.toast('已找回 ' + text); } });
    },
    onMoreSales: function () { this.setData({ showAllSales: !this.data.showAllSales }); this.refresh(); },

    // ---------- 今天买东西 ----------
    onBuy: function (e) {
      var id = e.currentTarget.dataset.cat, st = B.st();
      var mainF = C.findSku(st, st.mainSkuId);
      var forPid = (id === 'meat' || id === 'noodle') && mainF ? mainF.product.id : '';
      var fors = [{ id: '', name: '通用（大家分摊）' }].concat(st.products.map(function (p) { return { id: p.id, name: p.name }; }), [{ id: '__once', name: '一次性成本' }]);
      this.setData({ sheet: { cat: id, name: B.catName(id), other: id === 'other', amount: '', note: '', forPid: forPid, fors: fors } });
    },
    onSheetClose: function () { this.setData({ sheet: null }); },
    noop: function () {},
    onAmount: function (e) { this.setData({ 'sheet.amount': e.detail.value }); },
    onNote: function (e) { this.setData({ 'sheet.note': e.detail.value }); },
    onAddAmt: function (e) {
      var add = Number(e.currentTarget.dataset.add), cur = C.toFen(this.data.sheet.amount);
      this.setData({ 'sheet.amount': add === 0 ? '' : C.fmt((isNaN(cur) ? 0 : cur) + add * 100) });
    },
    onFor: function (e) { this.setData({ 'sheet.forPid': e.currentTarget.dataset.id }); },
    onBuySave: function () {
      var sh = this.data.sheet, fen = C.toFen(sh.amount), note = (sh.note || '').trim();
      if (sh.other && !note) { wx.showToast({ title: '写一下买了什么', icon: 'none' }); return; }
      if (isNaN(fen) || fen <= 0) { wx.showToast({ title: '金额要大于 0', icon: 'none' }); return; }
      B.addPurchase({ cat: sh.cat, fen: fen, note: note, forPid: sh.forPid });
      this.setData({ sheet: null });
      this.refresh();
      this.toast('已记：' + sh.name + (note ? '·' + note : '') + ' ' + B.yuan(fen) + (sh.forPid === '__once' ? '（一次性）' : ''));
    },
    onDelBuy: function (e) {
      var id = e.currentTarget.dataset.id, self = this;
      var r = S.get().records.filter(function (x) { return x.id === id; })[0]; if (!r) return;
      var text = B.catName(r.category) + ' ' + B.yuan(r.amountFen);
      S.remove(id); this.refresh();
      this.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () { S.restore(id); self.refresh(); } });
    },
    onEstTip: function () {
      wx.showModal({ title: '为什么是「估」', content: '今天还没记买东西，花出去的钱是按账本算出的单份成本估的。今天买了东西，在下面记一笔，就变成真实数字。', showCancel: false, confirmText: '知道了', confirmColor: '#c8302a' });
    }
  }
});
