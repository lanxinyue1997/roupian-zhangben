// 账本页：经营账本（总账、日历/柱状图、回本进度、每天明细能改能删）+ 生活账本（按月 / 按年、钱花在哪、借钱还钱）
var B = require('../../lib/biz.js');
var bus = require('../../lib/bus.js');
var C = B.C, S = B.S;

var RANGES = [{ id: 'week', name: '本周' }, { id: 'month', name: '本月' }, { id: 'lastMonth', name: '上月' }, { id: 'year', name: '全年' }, { id: 'all', name: '全部' }];
var DTYPE = { sale: 1, extra: 1, stock: 1, purchase: 1 };
var BAL_TIP = '结余 = 收入 − 支出。红色是有剩，绿色是花超了。借款、还款这些不算收入和支出，单独在「借钱还钱」里算。摆摊赚的钱在「经营账本」里看。';

function cls(fen) { return fen >= 0 ? 'up' : 'down'; }
// 日历格子里的小数字：+881 / -668 / 1.2万
function short(fen) {
  var v = fen / 100, a = Math.abs(v);
  var t = a >= 10000 ? (a / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(Math.round(a));
  return (v > 0 ? '+' : v < 0 ? '-' : '') + t;
}
function operated(d) { return d.operated || d.purchaseFen > 0; }
function skuLabel(r) { return r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''); }
function stockSold(r) { return Math.max(0, (Number(r.brought) || 0) - (Number(r.left) || 0)); }
function amt(fen, isIn) { return (isIn ? '+' : '-') + C.fmt(fen); }
function ymOf(y, i) { return y + '-' + (i < 9 ? '0' : '') + (i + 1); }

/**
 * 柱状图（用方块拼出来）：每根柱子给出 top、height（占整个图高的百分比）
 * kind：out 支出（棕色）/ in 收入（红）/ bal、profit 正红负绿
 */
function bars(vals, kind, sel, labels) {
  var top = Math.max(0, Math.max.apply(null, vals)), bot = Math.min(0, Math.min.apply(null, vals));
  if (top === bot) top = bot + 1;
  var span = top - bot, zero = top / span * 100;
  return {
    zero: zero.toFixed(1),
    cols: vals.map(function (v, i) {
      var h = Math.abs(v) / span * 100;
      if (v && h < 1.5) h = 1.5;
      var tone = kind === 'out' ? 'out' : kind === 'in' ? 'in' : (v >= 0 ? 'in' : 'neg');
      return { i: i, top: (v >= 0 ? zero - h : zero).toFixed(1), h: v ? h.toFixed(1) : 0, tone: tone, on: i === sel, label: labels[i] };
    })
  };
}

Component({
  behaviors: [require('../../lib/ui.js'), require('../../lib/stallui.js')],
  data: { book: 'biz', nag: '', biz: null, life: null },
  methods: {
    onLoad: function () {
      var td = B.today();
      this.st8 = { range: 'week', view: 'cal', month: td.slice(0, 7), year: td.slice(0, 4), ysel: null, dn: 7, bsel: null };
      this.L = { mode: 'month', month: td.slice(0, 7), year: td.slice(0, 4), tKind: 'out', rKind: 'out', sel: null };
      this.book = bus.ledgerBook || 'biz';
    },
    onShow: function () {
      this.selectTab(3);
      this.refresh();
      this.takeBusToast();
    },

    refresh: function () {
      var nag = '';
      if (B.needBackup()) { var d = B.daysSinceBackup(); nag = (d === null ? '账本还没备份过' : '已经 ' + d + ' 天没备份了') + '，点这里存一份'; }
      bus.ledgerBook = this.book;
      if (this.book === 'life') this.setData({ book: 'life', nag: nag, biz: null, life: this.lifeView() });
      else this.setData({ book: 'biz', nag: nag, life: null, biz: this.bizView() });
    },
    onBook: function (e) {
      var b = e.currentTarget.dataset.id; if (b === this.book) return;
      this.book = b; this.refresh(); wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    onNag: function () { wx.switchTab({ url: '/pages/shop/shop' }); },

    // =====================================================
    //  经营账本
    // =====================================================
    firstMonth: function () {
      var first = null;
      S.get().records.forEach(function (r) { if (!r.deleted && r.date && r.type !== 'life' && (!first || r.date < first)) first = r.date; });
      return first ? first.slice(0, 7) : B.today().slice(0, 7);
    },
    bizView: function () {
      var s = this.st8, st = B.st(), ci = B.costInfo(), td = B.today(), recs = S.get().records;
      var any = recs.some(function (r) { return !r.deleted && (r.type === 'sale' || r.type === 'extra' || r.type === 'stock' || r.type === 'purchase' || r.type === 'trip' || r.type === 'rest'); });
      var pay = this.paybackView(st, ci, td);
      if (!any) return { empty: true, payback: pay };
      var rg = C.rangeOf(s.range === 'year' ? s.year : s.range, td);
      var R = C.summarizeRange(recs, st, rg.from, rg.to, ci.bySku, B.now());
      var v = { empty: false, ranges: RANGES, range: s.range, sum: this.sumView(R, rg, C.restDays(recs, rg.from, rg.to)), payback: pay };
      if (s.range === 'year') {
        var fy = this.firstMonth().slice(0, 4);
        v.yearNav = { label: s.year + '年', canPrev: s.year > fy, canNext: s.year < td.slice(0, 4) };
        v.year = this.yearView(st, ci, td);
      } else {
        v.cal = this.calView(st, ci, td);
        v.detail = this.detailView(st);
      }
      return v;
    },
    sumView: function (R, rg, rd) {
      var s = this.st8, t = R.totals;
      var rname = s.range === 'year' ? s.year + '年' : RANGES.filter(function (r) { return r.id === s.range; })[0].name;
      var span = s.range === 'all' ? '从开张到今天' : B.dateLabel(rg.from).replace(/ 周./, '') + ' — ' + B.dateLabel(rg.to).replace(/ 周./, '');
      var rule = '净赚 = 营业收入 − 日常支出 − 一次性支出。经营利润 = 营业收入 − 日常支出，不算摊车、广告这类一次性支出。';
      if (t.fixedFen) rule += '日常支出里有旧版的固定开销 ' + B.yuan(t.fixedFen) + '。';
      var noHr = t.hourlyFen === null || t.hours < 0.5;
      return {
        lbl: rname + (t.netProfitFen < 0 ? '净亏' : '净赚'), rule: rule, num: C.fmt(Math.abs(t.netProfitFen)), span: span,
        kv: [
          { k: '营业收入', v: B.yuan(t.revenueFen) }, { k: '日常支出', v: B.yuan(t.purchaseFen + t.fixedFen) },
          { k: '经营利润', v: B.yuan(t.realProfitFen) }, { k: '一次性支出', v: B.yuan(t.oneTimeFen) }
        ],
        kv3: [
          { k: '出摊', v: t.operatingDays + ' 天', tip: rd.count ? '另有 ' + rd.count + ' 天没出摊：' + Object.keys(rd.byReason).map(function (k) {
            return B.restText({ reason: k }) + ' ' + rd.byReason[k] + ' 天'; }).join('，') + '。' : '' },
          { k: '日均', v: t.avgBowls + ' ' + B.mainUnit() },
          { k: '时薪', v: noHr ? '—' : B.yuan(t.hourlyFen), tip: noHr ? '在「今日」点「开始出摊」「收摊」，就自动算出摊时长和时薪。'
            : '按有出摊时长的 ' + t.hours + ' 小时算：经营利润 ÷ 小时数。出摊时长按每一趟的出摊、收摊时间算；以前手动填的小时数也算进去。' }
        ]
      };
    },
    // 全年：12 个月的经营利润
    yearView: function (st, ci, td) {
      var s = this.st8, y = s.year, recs = S.get().records, vals = [];
      for (var m = 0; m < 12; m++) {
        var cells = C.monthCells(ymOf(y, m));
        vals.push(C.summarizeRange(recs, st, cells.from, cells.to, ci.bySku).totals.realProfitFen);
      }
      var sel = s.ysel == null ? (y === td.slice(0, 4) ? Number(td.slice(5, 7)) - 1 : 11) : s.ysel;
      return { bars: bars(vals, 'profit', sel, vals.map(function (x, i) { return String(i + 1); })),
        cap: (sel + 1) + '月', capV: B.signed(vals[sel]), capCls: cls(vals[sel]), go: ymOf(y, sel) };
    },
    // 日历 / 柱状图（按月看）
    calView: function (st, ci, td) {
      var s = this.st8, ym = s.month, cells = C.monthCells(ym);
      var R = C.summarizeRange(S.get().records, st, cells.from, cells.to, ci.bySku, B.now());
      var rest = C.restDays(S.get().records, cells.from, cells.to).byDate;
      var byDate = {}, total = 0;
      R.days.forEach(function (d) { byDate[d.date] = d; total += d.realProfitFen; });
      var v = { view: s.view, label: ym.slice(0, 4) + '年' + Number(ym.slice(5)) + '月', mnum: Number(ym.slice(5)),
        canPrev: ym > this.firstMonth(), canNext: ym < td.slice(0, 7), total: B.signed(total), totalCls: cls(total) };
      if (s.view === 'cal') {
        var list = [];
        for (var i = 0; i < cells.blanks; i++) list.push({ key: 'b' + i, kind: 'pad' });
        cells.dates.forEach(function (date) {
          var d = byDate[date], n = Number(date.slice(8)), isToday = date === td;
          var c = { key: date, date: date, n: isToday ? '今' : n, today: isToday };
          // 出过摊的写赚了多少；标了没出摊的写“休”（那天只买了东西、没卖，也算没出摊）
          if (d && (d.operated || (operated(d) && !rest[date]))) {
            c.kind = d.realProfitFen > 0 ? 'up' : d.realProfitFen < 0 ? 'down' : 'flat'; c.v = short(d.realProfitFen);
          } else if (rest[date]) { c.kind = 'rest'; c.icon = B.icon(B.REST_ICON[rest[date].reason] || 'r-dots'); }
          else if (date <= td) c.kind = 'blank';
          else c.kind = 'future';
          list.push(c);
        });
        v.cells = list;
        v.wd = B.WEEK.split('');
      } else {
        var days = R.days.filter(operated).slice().reverse();   // 从早到晚
        v.noBars = !days.length;
        if (days.length) {
          var sel = s.bsel != null && s.bsel < days.length ? s.bsel : days.length - 1, every = Math.ceil(days.length / 8);
          v.bars = bars(days.map(function (d) { return d.realProfitFen; }), 'profit', sel,
            days.map(function (d, i) { return i % every === 0 || i === days.length - 1 ? Number(d.date.slice(8)) + '日' : ''; }));
          var sd = days[sel];
          v.barCap = { date: B.dateLabel(sd.date), profit: B.yuan(sd.realProfitFen), cls: cls(sd.realProfitFen),
            rev: '营业额 ' + B.yuan(sd.revenueFen) + ' · ' + sd.mainBowls + ' ' + B.mainUnit(), d: sd.date };
        }
      }
      return v;
    },
    // 回本进度（从开张算起，不受上面时间段影响）
    paybackView: function (st, ci, td) {
      var p = C.payback(S.get().records, st, td, ci.bySku);
      if (p.investFen <= 0) return null;
      var rule = '要回本的钱 = 开张设备 ' + B.yuan(p.equipmentFen) + (p.oneTimeFen ? ' + 一次性支出 ' + B.yuan(p.oneTimeFen) : '') +
        ' = ' + B.yuan(p.investFen) + '。已经赚回 = 从开张到今天每天经营利润加起来。' +
        (p.daysLeft ? '还要几天 = 还差的钱 ÷ 最近 14 个出摊日平均每天赚的 ' + B.yuan(p.avgDailyFen) + '。' : '');
      var v = { rule: rule, earned: B.yuan(Math.max(0, p.earnedFen)), invest: B.yuan(p.investFen), pct: Math.round(p.ratio * 100), reached: p.reached };
      if (p.reached) v.msg = '已经全部回本！之后赚的都是自己的';
      else if (p.earnedFen < 0) v.msg = '累计下来还是亏的，先把每天保本做到。';
      else if (p.daysLeft) {
        v.daysLeft = p.daysLeft;
        if (p.calDaysLeft) {
          v.calDays = p.calDaysLeft; v.rate = Math.round(p.attendance.rate * 100);
          v.calTip = '出摊率 = 出摊天数 ÷（出摊天数 + 没出摊天数）。最近 30 天出摊 ' + p.attendance.worked + ' 天、没出摊 ' + p.attendance.rest + ' 天；什么都没记的日子不算。';
        }
      }
      return v;
    },
    // 每天的明细（跟着日历上看的那个月）：卖的按规格合成一行，点开再一笔一笔删；买的、补记的营业额点开就是「+」的改一笔
    detailView: function (st) {
      var s = this.st8, ym = s.month, td = B.bizDate(), thisMonth = td.slice(0, 7) === ym;
      var list = S.get().records.filter(function (r) { return !r.deleted && DTYPE[r.type] && r.date && r.date.slice(0, 7) === ym; });
      if (!list.length && !thisMonth) return null;
      var byDay = {};
      list.forEach(function (r) { (byDay[r.date] = byDay[r.date] || []).push(r); });
      var dates = Object.keys(byDay).sort().reverse(), shown = dates.slice(0, s.dn);
      var rank = {}, ri = 0;
      st.products.forEach(function (p) {
        p.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; }).forEach(function (k) { rank[k.id] = ri++; });
      });
      list.forEach(function (r) { if (r.type === 'sale' && rank[r.skuId] === undefined) rank[r.skuId] = ri++; });
      var days = shown.map(function (date) {
        var rs = byDay[date].slice().sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
        var inFen = 0, outFen = 0, rows = [], group = {}, order = [];
        rs.forEach(function (r) {
          if (r.type !== 'sale') return;
          var g = group[r.skuId];
          if (!g) { g = group[r.skuId] = { r: r, qty: 0, fen: 0, n: 0 }; order.push(g); }
          g.qty += r.qty; g.fen += r.qty * r.priceFen; g.n++; inFen += r.qty * r.priceFen;
        });
        order.sort(function (a, b) { return rank[a.r.skuId] - rank[b.r.skuId]; });
        order.forEach(function (g) {
          rows.push({ key: 's' + g.r.skuId, tap: 'sale', d: date, sku: g.r.skuId, icon: B.icon(B.forProduct(g.r.productName)), title: skuLabel(g.r),
            sub: g.qty + ' ' + B.unitOfProduct(g.r.productId) + (g.n !== g.qty ? ' · ' + g.n + ' 笔' : ''), amt: amt(g.fen, true), isIn: true });
        });
        rs.forEach(function (r) {
          if (r.type === 'extra') {
            inFen += r.amountFen;
            rows.push({ key: r.id, tap: 'edit', id: r.id, icon: B.icon(B.PERIOD_ICON[r.session] || 'pen'), title: '登记营业额', note: r.note || '',
              sub: B.PERIOD_NAME[r.session] || '', amt: amt(r.amountFen, true), isIn: true, del: true });
          } else if (r.type === 'stock') {
            var sold = stockSold(r), fen = sold * (r.priceFen || 0);
            inFen += fen;
            rows.push({ key: r.id, tap: 'stock', id: r.id, icon: B.icon(B.forProduct(r.productName || '')), title: skuLabel(r),
              sub: (B.PERIOD_NAME[r.session] ? B.PERIOD_NAME[r.session] + ' · ' : '') + '带 ' + (r.brought || 0) + ' 剩 ' + (r.left || 0) + ' · 卖了 ' + sold + ' ' + B.unitOfProduct(r.productId),
              amt: amt(fen, true), isIn: true });
          }
        });
        rs.forEach(function (r) {
          if (r.type !== 'purchase') return;
          outFen += r.amountFen;
          rows.push({ key: r.id, tap: 'edit', id: r.id, icon: B.icon(B.buyCat(r.category)[2]), title: B.catName(r.category), note: r.note || '',
            sub: r.oneTime ? '一次性' : r.productName ? '算给' + r.productName : '', amt: amt(r.amountFen, false), isIn: false, del: true });
        });
        return { date: date, isToday: date === td, head: B.dateLabel(date), inT: inFen ? '收 ' + B.yuan(inFen) : '', outT: outFen ? '支 ' + B.yuan(outFen) : '', rows: rows };
      });
      return { title: Number(ym.slice(5)) + '月明细', todayEmpty: thisMonth && !byDay[td] ? B.dateLabel(td) : '', days: days,
        more: dates.length > shown.length ? Math.min(7, dates.length - shown.length) : 0 };
    },

    // ----- 经营账本的点击 -----
    onRange: function (e) { this.st8.range = e.currentTarget.dataset.id; this.st8.ysel = null; this.refresh(); },
    onYearNav: function (e) { var n = Number(e.currentTarget.dataset.n), v = this.data.biz.yearNav; if ((n < 0 && !v.canPrev) || (n > 0 && !v.canNext)) return; this.st8.year = String(Number(this.st8.year) + n); this.st8.ysel = null; this.refresh(); },
    onYearGo: function (e) { var s = this.st8; s.range = 'month'; s.month = e.currentTarget.dataset.ym; s.view = 'cal'; s.dn = 7; this.refresh(); },
    onView: function (e) { this.st8.view = e.currentTarget.dataset.id; this.st8.bsel = null; this.refresh(); },
    onMonth: function (e) {
      var n = Number(e.currentTarget.dataset.n), c = this.data.biz.cal;
      if ((n < 0 && !c.canPrev) || (n > 0 && !c.canNext)) return;
      this.st8.month = C.shiftMonth(this.st8.month, n); this.st8.dn = 7; this.st8.bsel = null; this.refresh();
    },
    onBarTap: function (e) {
      var ds = e.currentTarget.dataset, i = Number(ds.i);
      if (ds.src === 'year') this.st8.ysel = i;
      else if (ds.src === 'day') this.st8.bsel = i;
      else if (ds.src === 'life') this.L.sel = i;
      this.refresh();
    },
    onCell: function (e) {
      var d = e.currentTarget.dataset.d, k = e.currentTarget.dataset.kind;
      if (k === 'rest') this.openRestDay(d);
      else if (k === 'blank') this.openRest(d);
      else if (k === 'up' || k === 'down' || k === 'flat') this.openDay(d);
    },
    onBarDay: function (e) { this.openDay(e.currentTarget.dataset.d); },
    onMore: function () { this.st8.dn += 7; this.refresh(); },
    onRow: function (e) {
      var ds = e.currentTarget.dataset;
      if (ds.tap === 'sale') this.openSales(ds.d, ds.sku);
      else if (ds.tap === 'stock') this.openStock(ds.id);
      else if (ds.tap === 'edit') wx.navigateTo({ url: '/pages/entry/entry?edit=' + ds.id });
    },
    onRowDel: function (e) { this.delRec(e.currentTarget.dataset.id); },
    delRec: function (id, after) {
      var r = B.byId(id), self = this; if (!r || r.deleted) return;
      var text = B.editText(r);
      S.remove(id); this.refresh(); if (after) after();
      this.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () { S.restore(id); self.refresh(); if (after) after(); self.toast('已找回 ' + text); } });
    },

    // 某一天的经营明细
    openDay: function (date) {
      var st = B.st(), ci = B.costInfo();
      var d = C.summarizeRange(S.get().records, st, date, date, ci.bySku).days[0];
      if (!d) return;
      var mins = d.trips.reduce(function (n, t) { return n + C.tripMinutes(t, B.now()); }, 0);
      var hText = d.trips.length && d.hours < 1 ? Math.round(mins) + ' 分钟' : d.hours + ' 小时';
      var cheer = '';
      if (d.hours > 0) cheer = d.realProfitFen > 0 ? '辛苦了 ' + hText + (d.hours >= 0.5 ? '，相当于时薪 ' + B.yuan(Math.round(d.realProfitFen / d.hours)) : '') : '辛苦了 ' + hText + '，这天还没赚回来';
      var hrs = null;
      if (!d.trips.length) {
        var by = C.summarizeDay(S.get().records, date, st).hoursBy;
        hrs = [['am', '早市', 'sun'], ['pm', '晚市', 'moon'], ['day', '全天', 'clock']].filter(function (x) { return x[0] !== 'day' || by.day; })
          .map(function (x) { return { k: x[0], name: x[1], icon: B.icon(x[2]), v: by[x[0]] || 0 }; });
      }
      this.openSheet({
        kind: 'day', date: date, title: B.dateLabel(date),
        profit: B.signed(d.realProfitFen), cls: cls(d.realProfitFen),
        rule: '营业额 ' + B.yuan(d.revenueFen) + ' − 买东西 ' + B.yuan(d.purchaseFen) + (d.fixedFen ? ' − 旧版固定开销 ' + B.yuan(d.fixedFen) : '') + ' = ' + B.yuan(d.realProfitFen) +
          (d.oneTimeFen ? '。另有一次性支出 ' + B.yuan(d.oneTimeFen) + '，算在总账里，不算进当天。' : '。'),
        revenue: B.yuan(d.revenueFen), purchase: B.yuan(d.purchaseFen),
        sold: Object.keys(d.byProduct).map(function (id) { return { id: id, name: d.byProduct[id].name, qty: d.byProduct[id].qty + ' ' + B.unitOfProduct(id) }; }),
        ses: C.PERIOD_KEYS.filter(function (k) { return d.sessions[k]; }).map(function (k) { return { k: k, icon: B.icon(B.PERIOD_ICON[k]), name: B.PERIOD_NAME[k] + '营业额', v: B.yuan(d.sessions[k].revenueFen) }; }),
        buys: S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === date; })
          .map(function (r) { return { id: r.id, text: B.purchaseText(r), once: !!r.oneTime, v: B.yuan(r.amountFen) }; }),
        fixed: d.fixedFen ? B.yuan(d.fixedFen) : '',
        tripsHead: d.trips.length ? '出摊' + (d.hours > 0 ? ' · 共 ' + hText : '') : '',
        trips: d.trips.length ? B.tripRows(d.trips) : null, hrs: hrs, cheer: cheer
      });
    },
    onHourStep: function (e) {
      var ds = e.currentTarget.dataset, date = this.data.sheet.date;
      var by = C.summarizeDay(S.get().records, date, B.st()).hoursBy;
      var h = Math.round(Math.max(0, Math.min(16, (by[ds.k] || 0) + Number(ds.n) * 0.5)) * 2) / 2;
      B.setHours(date, ds.k, h);
      this.refresh(); this.openDay(date);
    },
    // 某天某个规格卖的每一笔：几点、哪个时段、几份，可以一笔一笔删
    openSales: function (date, skuId) {
      var list = S.get().records.filter(function (r) { return !r.deleted && r.type === 'sale' && r.date === date && r.skuId === skuId; })
        .sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
      if (!list.length) { this.closeSheet(); return; }
      var unit = B.unitOfProduct(list[0].productId), qty = 0;
      list.forEach(function (r) { qty += r.qty; });
      this.openSheet({ kind: 'sales', date: date, sku: skuId, title: B.dateLabel(date) + ' · ' + skuLabel(list[0]),
        sub: '一共 ' + qty + ' ' + unit + '，' + list.length + ' 笔。多记了就删掉那一笔',
        rows: list.map(function (r) {
          var k = B.PERIOD_NAME[r.session] ? r.session : 'pm';
          return { id: r.id, qty: r.qty + ' ' + unit, per: k, perName: B.PERIOD_NAME[k], time: r.noTime ? '补记' : B.hhmm(r.at || r.ts), v: B.yuan(r.qty * r.priceFen) };
        }) });
    },
    onSaleDel: function (e) {
      var sh = this.data.sheet, self = this;
      this.delRec(e.currentTarget.dataset.id, function () { if (self.data.sheet && self.data.sheet.kind === 'sales') self.openSales(sh.date, sh.sku); });
    },
    // 改盘点：带了几个、剩下几个
    openStock: function (id) {
      var r = B.byId(id); if (!r) return;
      this.openSheet({ kind: 'stock', id: id, title: B.dateLabel(r.date) + ' · ' + skuLabel(r), unit: B.unitOfProduct(r.productId), b: String(r.brought || 0), l: String(r.left || 0) });
    },
    onStockOk: function () {
      var sh = this.data.sheet, r = B.byId(sh.id), self = this; if (!r) return;
      var b = Number(sh.b), l = Number(sh.l);
      if (!(b >= 0) || !(l >= 0) || Math.floor(b) !== b || Math.floor(l) !== l) { this.say('请填整数'); return; }
      if (l > b) { this.say('剩下的不能比带的多'); return; }
      var back = { brought: r.brought, left: r.left };
      S.update(sh.id, { brought: b, left: l }); this.closeSheet(); this.refresh();
      this.toast('改好了：卖了 ' + (b - l) + ' ' + sh.unit, 5000, { label: '撤销', fn: function () { S.update(sh.id, back); self.refresh(); self.toast('已改回原来的'); } });
    },
    onStockDel: function () { var id = this.data.sheet.id; this.closeSheet(); this.delRec(id); },
    // 没出摊的日子（日历上写“休”的）
    openRestDay: function (date) {
      var r = B.restOn(date); if (!r) return;
      this.openSheet({ kind: 'restday', date: date, title: B.dateLabel(date), icon: B.icon(B.REST_ICON[r.reason] || 'r-dots'), text: B.restText(r) });
    },
    onRestChange: function () { this.openRest(this.data.sheet.date); },
    onRestUndo: function () { var d = this.data.sheet.date; this.closeSheet(); this.doUnrest(d); },

    // =====================================================
    //  生活账本
    // =====================================================
    firstLife: function () {
      var first = null;
      S.get().records.forEach(function (r) { if (!r.deleted && r.type === 'life' && (!first || r.date < first)) first = r.date; });
      return first || B.today();
    },
    lifeView: function () {
      var L = this.L, td = B.today(), first = this.firstLife();
      var v = { mode: L.mode, balTip: BAL_TIP };
      if (L.mode === 'month') {
        v.nav = { label: L.month.slice(0, 4) + '年' + Number(L.month.slice(5)) + '月', canPrev: L.month > first.slice(0, 7), canNext: L.month < td.slice(0, 7) };
        this.lifeMonth(v);
      } else {
        v.nav = { label: L.year + '年', canPrev: L.year > first.slice(0, 4), canNext: L.year < td.slice(0, 4) };
        this.lifeYear(v, td);
      }
      v.loan = this.loanView();
      return v;
    },
    lifeMonth: function (v) {
      var ym = this.L.month, cells = C.monthCells(ym), mnum = Number(ym.slice(5));
      var R = C.summarizeLife(S.get().records, cells.from, cells.to);
      v.hero = { lbl: mnum + '月支出', num: C.fmt(R.outFen), sub: '生活开销，不算摆摊进货' };
      v.kv = [{ k: '收入', v: B.yuan(R.inFen) }, { k: '结余', v: B.yuan(R.balanceFen), cls: cls(R.balanceFen), tip: BAL_TIP }];
      if (!R.days.length) { v.empty = '这个月还没记生活账。点下面中间的「+」记一笔。'; return; }
      v.rank = this.rankView(R.byCat, R.outFen, R.inFen);
      v.days = R.days.map(function (d) {
        return { date: d.date, head: B.dayHead(d.date), inT: d.inFen ? '收 ' + B.yuan(d.inFen) : '', outT: d.outFen ? '支 ' + B.yuan(d.outFen) : '',
          rows: d.items.map(function (r) {
            var c = B.findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat), loan = C.isLoan(r);
            return { id: r.id, icon: B.icon(c[2]), title: loan ? B.loanPhrase(r.cat, r.who) : c[1], note: r.note || '', sub: loan ? '不计收支' : '',
              amt: (r.dir === 'in' ? '+' : '-') + C.fmt(r.amountFen), cls: loan ? 'loan' : r.dir === 'in' ? 'up' : '' };
          }) };
      });
    },
    lifeYear: function (v, td) {
      var L = this.L, y = L.year, Y = C.summarizeLifeYear(S.get().records, y, td), isThis = y === td.slice(0, 4);
      var avgRule = Y.monthsCounted ? '平均每月 = 全年加起来 ÷ ' + Y.monthsCounted + ' 个月（从这一年第一次记账的月份算到' + (isThis ? '这个月' : '12 月') + '）。' : '';
      v.hero = { lbl: y + '年支出', num: C.fmt(Y.outFen), sub: Y.monthsCounted ? '平均每月 ' + B.yuan(Y.avgOutFen) : '这一年还没记生活账' };
      v.kv = [{ k: '收入', v: B.yuan(Y.inFen) }, { k: '结余', v: B.yuan(Y.balanceFen), cls: cls(Y.balanceFen), tip: BAL_TIP },
        { k: '月均收入', v: B.yuan(Y.avgInFen) }, { k: '月均结余', v: B.yuan(Y.avgBalanceFen), cls: cls(Y.avgBalanceFen), tip: avgRule }];
      if (!Y.monthsCounted) { v.empty = y + '年还没有生活账。'; return; }
      var vals = Y.months.map(function (m) { return L.tKind === 'out' ? m.outFen : L.tKind === 'in' ? m.inFen : m.inFen - m.outFen; });
      var sel = L.sel == null ? (isThis ? Number(td.slice(5, 7)) - 1 : 11) : L.sel;
      var kname = { out: '支出', in: '收入', bal: '结余' }[L.tKind];
      v.trend = { kind: L.tKind, bars: bars(vals, L.tKind, sel, vals.map(function (x, i) { return String(i + 1); })),
        cap: (sel + 1) + '月' + kname, capV: B.yuan(vals[sel]), capCls: L.tKind === 'bal' ? cls(vals[sel]) : L.tKind === 'in' ? 'up' : '', go: ymOf(y, sel) };
      v.rank = this.rankView(Y.byCat, Y.outFen, Y.inFen);
    },
    rankView: function (byCat, outFen, inFen) {
      var k = this.L.rKind, list = byCat[k], total = k === 'out' ? outFen : inFen;
      var r = { kind: k, title: k === 'out' ? '钱花在哪了' : '钱从哪来', empty: k === 'out' ? '这段时间没有支出' : '这段时间没有收入', rows: [] };
      if (!list.length) return r;
      var max = list[0][1] || 1;
      r.rows = list.map(function (x) {
        var c = B.findCat('life', k, x[0]);
        return { id: x[0], icon: B.icon(c[2]), name: c[1], w: Math.max(4, Math.round(x[1] * 100 / max)), v: B.yuan(x[1]), pct: total ? Math.round(x[1] * 100 / total) : 0 };
      });
      return r;
    },
    loanView: function () {
      var s = C.loanSummary(S.get().records);
      if (!s.any) return null;
      return { owe: B.yuan(s.oweFen), owed: B.yuan(s.owedFen),
        oweList: s.owe.map(function (x) { return { who: '欠 ' + x.who, v: B.yuan(x.fen) }; }),
        owedList: s.owed.map(function (x) { return { who: x.who + ' 欠我', v: B.yuan(x.fen) }; }),
        settled: s.settled || 0 };
    },
    onLMode: function (e) { this.L.mode = e.currentTarget.dataset.id; this.L.sel = null; this.refresh(); },
    onLNav: function (e) {
      var n = Number(e.currentTarget.dataset.n), nav = this.data.life.nav, L = this.L;
      if ((n < 0 && !nav.canPrev) || (n > 0 && !nav.canNext)) return;
      if (L.mode === 'month') L.month = C.shiftMonth(L.month, n); else { L.year = String(Number(L.year) + n); L.sel = null; }
      this.refresh();
    },
    onLTrend: function (e) { this.L.tKind = e.currentTarget.dataset.id; this.refresh(); },
    onLRank: function (e) { this.L.rKind = e.currentTarget.dataset.id; this.refresh(); },
    onLGo: function (e) { this.L.mode = 'month'; this.L.month = e.currentTarget.dataset.ym; this.refresh(); wx.pageScrollTo({ scrollTop: 0, duration: 0 }); },
    onLEdit: function (e) { wx.navigateTo({ url: '/pages/entry/entry?edit=' + e.currentTarget.dataset.id }); },
    onLDel: function (e) { this.delRec(e.currentTarget.dataset.id); }
  }
});
