// 看板页：怎么摆更赚钱（时段、地点、星期几、一天里的高峰、卖什么、没出摊）+ 最下面「算一算」
var B = require('../../lib/biz.js');
var C = B.C, S = B.S;

var RANGES = [{ id: 7, name: '近 7 天' }, { id: 30, name: '近 30 天' }, { id: 0, name: '全部' }];
var UI_KEY = 'zhangben-ui-v1';          // 折叠状态只存在这部手机上，不进备份
var DEFAULT_FOLDED = { calc: true };    // 「算一算」默认收起
var COST_WIN = [{ id: 7, name: '7天' }, { id: 14, name: '14天' }, { id: 30, name: '30天' }, { id: 0, name: '全部' }];

// 看板上都是平均数，到“元”就够了
function yuan(fen) { return B.yuan(Math.round(fen / 100) * 100); }
function num(x, d) { if (x === null || x === undefined) return '—'; var p = Math.pow(10, d || 0); return String(Math.round(x * p) / p); }
function pct(x) { return Math.round(x * 100) + '%'; }
function md(date) { var p = date.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
function ui() { try { return wx.getStorageSync(UI_KEY) || {}; } catch (e) { return {}; } }
function folded(key) { var f = ui().fold || {}; return key in f ? !!f[key] : !!DEFAULT_FOLDED[key]; }

Component({
  behaviors: [require('../../lib/ui.js')],
  data: { ranges: RANGES, days: 30, empty: false, cards: null, fold: {}, calc: null },
  methods: {
    onLoad: function () { this.days = 30; this.c = { skuId: null, n: 50, spend: undefined }; },
    onShow: function () { this.selectTab(1); this.refresh(); this.takeBusToast(); },

    refresh: function () {
      var st = B.st(), ci = B.costInfo(), td = B.today(), recs = S.get().records, now = B.now(), from, prev = null, days = this.days;
      if (days) {
        from = C.dateMinus(td, days - 1);
        var pTo = C.dateMinus(from, 1);
        prev = C.boardOverview(recs, st, C.dateMinus(pTo, days - 1), pTo, ci.bySku, now);
      } else from = '0000-00-00';
      var D = C.boardData(recs, st, from, td, ci.bySku, now), mu = D.items.mainUnit;
      var fold = {};
      ['find', 'ov', 'per', 'peak', 'week', 'place', 'items', 'rest', 'calc'].forEach(function (k) { fold[k] = folded(k); });
      var empty = !D.overview.days && !D.overview.restDays;
      this.setData({
        days: days, empty: empty, fold: fold,
        cards: empty ? null : {
          find: D.findings, ov: this.ovView(D, prev, mu), per: this.perView(D), peak: this.peakView(D, mu),
          week: this.weekView(D), place: this.placeView(D), items: this.itemsView(D), rest: this.restView(D), mu: mu
        },
        calc: fold.calc ? null : this.calcView()
      });
    },
    onRange: function (e) { this.days = Number(e.currentTarget.dataset.id); this.refresh(); },
    onFold: function (e) {
      var k = e.currentTarget.dataset.k, u = ui();
      u.fold = u.fold || {}; u.fold[k] = !folded(k);
      try { wx.setStorageSync(UI_KEY, u); } catch (err) { /* 存不了就算了 */ }
      this.refresh();
    },

    // ---------- 经营概况 ----------
    ovView: function (D, prev, mu) {
      var o = D.overview, p = prev || {}, days = this.days;
      function cmp(cur, old, isRate) {
        if (!prev || !prev.days || cur === null || old === null || old === undefined) return null;
        if (isRate) return Math.abs(cur - old) < 0.005 ? { t: '和前 ' + days + ' 天差不多' } : { t: '前 ' + days + ' 天是 ' + pct(old), c: cur > old ? 'up' : 'down' };
        var d = C.relDiff(cur, old);
        if (d === null) return null;
        if (Math.abs(d) < 0.005) return { t: '和前 ' + days + ' 天差不多' };
        return { t: '比前 ' + days + ' 天' + (d > 0 ? '多' : '少') + ' ' + pct(Math.abs(d)), c: d > 0 ? 'up' : 'down' };
      }
      return {
        tip: '出摊率 = 出摊天数 ÷（出摊天数 + 标了没出摊的天数），没记的日子不算。平均每天赚 = 经营利润（营业额 − 买东西）÷ 出摊天数。时薪只算点过「开始出摊 / 收摊」或填过时长的日子。' +
          (days ? '下面的小字是和再往前 ' + days + ' 天比。' : ''),
        rows: [
          { k: '出摊', v: o.days + ' 天', s: cmp(o.days, p.days) },
          { k: '出摊率', v: o.rate === null ? '—' : pct(o.rate), s: o.rate === null ? { t: '标了没出摊的日子才能算' } : cmp(o.rate, p.rate, true) },
          { k: '平均每天卖', v: o.avgBowls === null ? '—' : num(o.avgBowls, 1) + ' ' + mu, s: cmp(o.avgBowls, p.avgBowls) },
          { k: '平均每天赚', v: o.avgProfitFen === null ? '—' : yuan(o.avgProfitFen), s: cmp(o.avgProfitFen, p.avgProfitFen) },
          { k: '平均时薪', v: o.hourlyFen === null ? '—' : yuan(o.hourlyFen), s: o.hourlyFen === null ? { t: '点「开始出摊」「收摊」就能算' } : cmp(o.hourlyFen, p.hourlyFen) }
        ]
      };
    },
    // ---------- 早市、午市、晚市 ----------
    perView: function (D) {
      var ps = C.PERIOD_KEYS.map(function (k) { return D.periods[k]; });
      if (!ps.some(function (p) { return p.n > 0; })) return null;
      var best = null, nOk = ps.filter(function (x) { return x.hourOk; }).length;
      ps.forEach(function (p) { if (p.hourOk && (!best || p.profitPerHourFen > best.profitPerHourFen)) best = p; });
      var mu = D.items.mainUnit;
      return ps.filter(function (p) { return p.n > 0 || p.key !== 'noon'; }).map(function (p) {
        var c = { key: p.key, name: p.name, icon: B.icon(B.PERIOD_ICON[p.key]), best: best === p && nOk > 1, n: p.n };
        if (!p.n) c.none = true;
        else if (!p.ok) c.need = p.need;
        else c.rows = [
          { k: '出摊', v: p.n + ' 场' }, { k: '每场卖', v: num(p.avgBowls, 1) + ' ' + mu }, { k: '每场赚', v: yuan(p.avgProfitFen) },
          { k: '每小时卖', v: p.hourOk ? num(p.bowlsPerHour, 1) + ' ' + mu : '—' }, { k: '每小时赚', v: p.hourOk ? yuan(p.profitPerHourFen) : '—', hi: true }
        ];
        return c;
      });
    },
    // ---------- 一天里几点最忙 ----------
    peakView: function (D, mu) {
      var pk = D.peak;
      if (!pk.hours.length) return null;
      if (!pk.ok) return { need: pk.need };
      var max = 0; pk.hours.forEach(function (x) { if (x.avgBowls > max) max = x.avgBowls; });
      var quiet = pk.quiet.filter(function (h) { return h !== pk.busiest; });
      var bh = pk.hours.filter(function (x) { return x.hour === pk.busiest; })[0];
      return {
        days: pk.days,
        bars: pk.hours.map(function (x) {
          return { h: x.hour, pct: max ? Math.max(3, Math.round(x.avgBowls / max * 100)) : 3,
            cls: x.hour === pk.busiest ? 'top' : (x.avgBowls < 2 ? 'quiet' : ''), v: x.hour === pk.busiest ? num(x.avgBowls, 0) : '' };
        }),
        busy: bh ? '最忙是 ' + pk.busiest + ' 点到 ' + (pk.busiest + 1) + ' 点，平均卖 ' + num(bh.avgBowls, 1) + ' ' + mu + '，之前要准备好。' : '',
        quiet: quiet.length ? '每小时不到 2 ' + mu + '的冷清时候：' + quiet.map(function (h) { return h + ' 点'; }).join('、') : ''
      };
    },
    // ---------- 星期几 ----------
    weekView: function (D) {
      var rows = [1, 2, 3, 4, 5, 6, 0].map(function (w) { return D.week[w]; });
      if (!rows.some(function (x) { return x.n; })) return null;
      var max = 0, mu = D.items.mainUnit;
      rows.forEach(function (x) { if (x.ok && x.avgBowls > max) max = x.avgBowls; });
      return rows.map(function (x) {
        return { name: x.name, n: x.n, ok: x.ok, w: max && x.ok ? Math.round(x.avgBowls / max * 100) : 0,
          v: x.ok ? num(x.avgBowls, 0) + ' ' + mu : '', p: x.ok ? yuan(x.avgProfitFen) : '' };
      });
    },
    // ---------- 在哪儿摆更好 ----------
    placeView: function (D) {
      var mu = D.items.mainUnit;
      return D.places.map(function (p) {
        return { name: p.name, sub: p.n + ' 趟 · 最近 ' + md(p.last), ok: p.ok, need: p.need,
          bowls: num(p.avgBowls, 1) + ' ' + mu, hr: p.profitPerHourFen === null ? '—' : yuan(p.profitPerHourFen) };
      });
    },
    // ---------- 卖什么 ----------
    itemsView: function (D) {
      var it = D.items;
      if (!it.ok) return null;
      return { trips: it.trips, main: it.mainTotal ? it.mainName + '：一共 ' + it.mainTotal + ' ' + it.mainUnit : '',
        sizes: it.mainTotal ? it.sizes.map(function (x) { return { name: x.name, w: Math.round(x.share * 100), p: pct(x.share) }; }) : [],
        others: it.others.map(function (x) { return { name: x.name, v: num(x.perTrip, 1) + ' ' + x.unit, total: '共 ' + x.qty + ' ' + x.unit }; }) };
    },
    // ---------- 没出摊 ----------
    restView: function (D) {
      var r = D.rest;
      if (!r.days) return null;
      return { days: r.days, lost: r.lostFen > 0 ? yuan(r.lostFen) : '',
        chips: Object.keys(r.byReason).sort(function (a, b) { return r.byReason[b] - r.byReason[a]; }).map(function (k) {
          return { k: k, icon: B.icon(B.REST_ICON[k] || 'r-dots'), text: (B.REST_SHORT[k] || '其他') + ' ' + r.byReason[k] + ' 天' };
        }) };
    },

    // =====================================================
    //  算一算
    // =====================================================
    calcView: function () {
      var list = B.skusOf('sell'), st = B.st(), ci = B.costInfo(), c = this.c;
      if (!list.length) return { none: true };
      if (!c.skuId || !C.findSku(st, c.skuId)) c.skuId = st.mainSkuId || list[0].sku.id;
      if (c.spend === undefined) {
        var tb = C.summarizeDay(S.get().records, B.today(), st).purchaseFen;
        c.spend = tb ? C.fmt(tb) : '';
      }
      var f = C.findSku(st, c.skuId), unit = f.product.unit || '份', nm = C.skuLabel(f.product, f.sku);
      var price = f.sku.priceFen, cost = ci.bySku[f.sku.id], margin = price - cost, profit = C.profitFor(c.n, price, cost, 0);
      var note = !ci.known[f.sku.id] ? B.TIP_NODATA : (!ci.enough ? B.TIP_SHORT : '');
      var v = {
        skus: list.map(function (x) { return { id: x.sku.id, name: B.skuShort(x.product, x.sku) }; }), skuId: c.skuId,
        n: c.n, slider: Math.min(c.n, 150), unit: unit, profit: B.yuan(profit), neg: profit < 0,
        margin: '每' + unit + '赚 ' + B.yuan(margin),
        marginTip: c.n + ' ' + unit + ' × 每' + unit + '赚 ' + B.yuan(margin) + ' = ' + B.yuan(profit) + '。每' + unit + '赚 = 售价 ' + B.yuan(price) + ' − 单份成本 ' + B.yuan(cost) + '。' + note,
        spend: c.spend
      };
      // 进货的钱卖几份收回来
      var spend = C.toFen(c.spend);
      if (!isNaN(spend) && spend > 0) {
        var n = C.ceilDiv(spend, price);
        v.back = { n: n + ' ' + unit, sub: '按' + nm + ' ' + B.yuan(price) + ' 算',
          tip: '进货 ' + B.yuan(spend) + ' ÷ 售价 ' + B.yuan(price) + ' = ' + (spend / price).toFixed(1) + '，向上取整 = ' + n + '。材料已经买回来了，卖一份就收回一份的售价。默认填的是今天记的采购。' };
      }
      // 设备钱还要卖几份赚回来
      var pb = C.payback(S.get().records, st, B.today(), ci.bySku);
      if (pb.investFen > 0) {
        if (pb.reached) v.pay = { done: true };
        else if (margin <= 0) v.pay = { bad: true };
        else {
          var left = Math.max(0, pb.leftFen);
          v.pay = { n: C.ceilDiv(left, margin) + ' ' + unit, sub: '还差 ' + B.yuan(left),
            tip: '还差 ' + B.yuan(left) + ' = 开张设备 ' + B.yuan(pb.equipmentFen) + (pb.oneTimeFen ? ' + 一次性支出 ' + B.yuan(pb.oneTimeFen) : '') +
              ' − 已经赚回 ' + B.yuan(Math.max(0, pb.earnedFen)) + '。再 ÷ ' + nm + '每份赚 ' + B.yuan(margin) + '，向上取整。' };
        }
      }
      // 单份成本（账本实测）
      var m = ci.m, cats = Object.keys(m.byCategory), thin = m.days && !ci.enough;
      v.m = {
        win: st.costWindowDays, wins: COST_WIN, thin: !!thin, days: m.days,
        tip: (thin ? B.TIP_SHORT : '') + '不用自己估：按这段时间实际买了多少东西、实际卖了多少，反推每份真正花了多少，调料、打包盒、燃气这些零碎都算进去了。' +
          '标了“给哪个商品买”的钱算给那个商品，“通用”的按营业额比例分摊；每个规格的成本 = 售价 × 这个商品的成本率（大碗卖得贵，算它用料也多）。' +
          (cats.length ? '这段时间：' + cats.map(function (k) { return B.catName(k) + ' ' + B.yuan(m.byCategory[k]); }).join('，') + '。' : '') +
          (m.oneTimeFen ? '另有一次性支出 ' + B.yuan(m.oneTimeFen) + '，不算进单份成本。' : '摊车、招牌这类一次性支出不算进单份成本。'),
        stats: m.days ? [{ v: m.days, k: '营业天数' }, { v: B.yuan(m.revenueFen), k: '营业额' }, { v: B.yuan(m.purchaseFen), k: '买东西' },
          { v: (m.revenueFen > 0 ? Math.round(m.purchaseFen * 100 / m.revenueFen) : 0) + '%', k: '成本占比' }] : [],
        rows: []
      };
      st.products.forEach(function (p) {
        p.skus.forEach(function (s) {
          var known = ci.known[s.id], cs = ci.bySku[s.id], inWin = m.bySku[s.id] !== null && m.bySku[s.id] !== undefined;
          v.m.rows.push({ id: s.id, name: C.skuLabel(p, s), price: B.yuan(s.priceFen), cost: known ? B.yuan(cs) : '—', old: known && !inWin, earn: known ? B.yuan(s.priceFen - cs) : '' });
        });
      });
      return v;
    },
    onCSku: function (e) { this.c.skuId = e.currentTarget.dataset.id; this.setData({ calc: this.calcView() }); },
    onCN: function (e) { var n = parseInt(e.detail.value, 10); if (!(n >= 0)) return; this.c.n = n; this.setData({ calc: this.calcView() }); },
    onCSlide: function (e) { this.c.n = Number(e.detail.value); this.setData({ calc: this.calcView() }); },
    onCSpend: function (e) { this.c.spend = e.detail.value; this.setData({ calc: this.calcView() }); },
    onCWin: function (e) { B.st().costWindowDays = Number(e.currentTarget.dataset.id); S.save(); this.setData({ calc: this.calcView() }); }
  }
});
