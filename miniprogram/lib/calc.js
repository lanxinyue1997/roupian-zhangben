/*
 * calc.js —— 所有和钱有关的计算都在这里
 *
 * 规则：内部一律用“分”（整数）计算，13 元 = 1300 分。
 * 原因：电脑算小数会出误差（0.1 + 0.2 = 0.30000000000000004），
 *       用整数“分”就不会有这个问题。只有显示给人看时才换回“元”。
 *
 * 这个文件不碰页面、不碰存储，只做纯计算，所以可以单独写测试验证。
 */
(function (root) {
  'use strict';

  // ---------- 元 <-> 分 ----------

  /** 把用户输入的“元”（如 "13.5"）转成整数“分”（1350）。空值算 0，乱填返回 NaN。 */
  function toFen(v) {
    if (v === '' || v === null || v === undefined) return 0;
    var s = String(v).trim();
    if (s === '') return 0;
    if (!/^-?\d*(\.\d*)?$/.test(s) || s === '-' || s === '.' || s === '-.') return NaN;
    var neg = s.charAt(0) === '-';
    if (neg) s = s.slice(1);
    var parts = s.split('.');
    var intPart = parts[0] || '0';
    var frac = ((parts[1] || '') + '000').slice(0, 3);
    // 按字符串逐位处理，避免 1.005 * 100 = 100.49999… 这类误差
    var fen = Number(intPart) * 100 + Number(frac.slice(0, 2));
    if (Number(frac.charAt(2)) >= 5) fen += 1; // 第三位小数四舍五入
    return neg ? -fen : fen;
  }

  /** 把“分”格式化成给人看的“元”：1300 -> "13"，1350 -> "13.5"，-205 -> "-2.05" */
  function fmt(fen) {
    if (fen === null || fen === undefined || isNaN(fen)) return '--';
    var neg = fen < 0;
    var a = Math.abs(Math.round(fen));
    var yuan = Math.floor(a / 100);
    var rest = a % 100;
    var s = String(yuan);
    if (rest !== 0) {
      s += '.' + (rest < 10 ? '0' + rest : String(rest));
      s = s.replace(/0$/, '');
    }
    return (neg ? '-' : '') + s;
  }

  /** 正整数相除并向上取整（全程整数运算，不经过小数） */
  function ceilDiv(a, b) {
    if (b <= 0) return null;
    if (a <= 0) return 0;
    return Math.floor((a + b - 1) / b);
  }

  // ---------- 单份成本 ----------

  /**
   * 计算某个规格的“单份估算成本”（分）。
   * 两种方式：
   *  - 直接填：sku.costMode = 'direct'，用 sku.costFen
   *  - 小计算器：sku.costMode = 'calc'，
   *      肉钱 = 肉价每斤 ÷ 一斤出几碗（四舍五入到分）
   *      再加上 粉 + 调料 + 配菜 + 包材
   */
  function skuCostFen(sku) {
    if (!sku) return 0;
    if (sku.costMode === 'calc' && sku.calc) {
      var c = sku.calc;
      var bowls = Number(c.bowlsPerJin) || 0;
      var meat = bowls > 0 ? Math.round((c.meatPerJinFen || 0) / bowls) : 0;
      return meat + (c.noodleFen || 0) + (c.seasoningFen || 0) + (c.sideFen || 0) + (c.packFen || 0);
    }
    return sku.costFen || 0;
  }

  // ---------- 计算器（出摊前的估算） ----------

  /**
   * 保本碗数 = 固定开销 ÷（售价 − 单碗成本），向上取整。
   * 每碗不赚钱（售价 ≤ 成本）时返回 null，表示“怎么卖都保不了本”。
   */
  function breakEvenBowls(fixedFen, priceFen, costFen) {
    var margin = priceFen - costFen;
    if (margin <= 0) return null;
    if (fixedFen <= 0) return 0;
    return ceilDiv(fixedFen, margin);
  }

  /** 卖 n 碗的估算利润 = n ×（售价 − 成本）− 固定开销 */
  function profitFor(n, priceFen, costFen, fixedFen) {
    return n * (priceFen - costFen) - fixedFen;
  }

  /** 一场的固定开销合计（燃气 + 摊位费 + 杂项） */
  function sessionFixedFen(fixedOfSession) {
    if (!fixedOfSession) return 0;
    return (fixedOfSession.gasFen || 0) + (fixedOfSession.stallFen || 0) + (fixedOfSession.miscFen || 0);
  }

  // ---------- 汇总某一天 ----------

  /**
   * 把某一天的流水汇总成数字。
   * records：所有流水（已删除的会被跳过）
   * settings：当前设置（用来补当天还没开张那一场的固定开销）
   * opts.assumeSession：今天还没记任何东西时，假定正在出的是哪一场（'am' 早市 / 'pm' 晚市）
   */
  function summarizeDay(records, date, settings, opts) {
    opts = opts || {};
    var s = {
      date: date,
      revenueFen: 0,      // 营业额
      estCostFen: 0,      // 按设置估算的货品成本
      purchaseFen: 0,     // 当天实际采购（日常的）
      oneTimeFen: 0,      // 当天的一次性支出（摊车、广告…），不算进当天利润
      fixedFen: 0,        // 当天固定开销
      mainBowls: 0,       // 主打商品卖了几碗（所有规格合计）
      totalItems: 0,      // 总共卖了几份（所有商品）
      sessions: {},       // 出了哪几场 { am: {revenueFen, estCostFen, fixedFen}, pm: … }
      bySku: {},          // 每个规格卖了几份
      byProduct: {},      // 每个商品卖了几份（所有规格合计）
      goal: null,         // 今天单独设的目标（没设就用经营中台里的每日目标）
      hours: null,        // 这天一共摆了几个小时（各场加起来）
      hoursBy: {}         // 每场几个小时 { am: 3.5, pm: 4 }；旧版只记了全天的放在 day
    };
    var mainProductId = findProductIdOfSku(settings, settings.mainSkuId);
    var sessionFixedSnap = {};
    var hoursPick = {};
    var trips = [];

    function sess(k) {
      if (!s.sessions[k]) s.sessions[k] = { revenueFen: 0, estCostFen: 0, fixedFen: 0 };
      return s.sessions[k];
    }
    var costMap = opts.costBySku || null;
    function addItems(r, qty) {
      var rev = qty * r.priceFen;
      // 单份成本：优先用账本实测（传进来的 costBySku），没有就用记账时存下的
      var unit = costMap && costMap[r.skuId] !== null && costMap[r.skuId] !== undefined ? costMap[r.skuId] : (r.costFen || 0);
      var cost = qty * unit;
      s.revenueFen += rev;
      s.estCostFen += cost;
      s.totalItems += qty;
      if (r.productId === mainProductId) s.mainBowls += qty;
      var key = r.skuId;
      if (!s.bySku[key]) s.bySku[key] = { name: r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''), qty: 0, revenueFen: 0 };
      s.bySku[key].qty += qty;
      s.bySku[key].revenueFen += rev;
      if (!s.byProduct[r.productId]) s.byProduct[r.productId] = { name: r.productName, qty: 0, revenueFen: 0 };
      s.byProduct[r.productId].qty += qty;
      s.byProduct[r.productId].revenueFen += rev;
      var ss = sess(r.session);
      ss.revenueFen += rev;
      ss.estCostFen += cost;
    }

    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.date !== date) continue;
      if (r.type === 'sale') {
        addItems(r, r.qty);
      } else if (r.type === 'stock') {
        var sold = stockSold(r);
        if (sold > 0) addItems(r, sold);
        else sess(r.session);
      } else if (r.type === 'extra') {
        s.revenueFen += r.amountFen;
        sess(r.session).revenueFen += r.amountFen;
      } else if (r.type === 'purchase') {
        if (r.oneTime) s.oneTimeFen += r.amountFen;
        else s.purchaseFen += r.amountFen;
      } else if (r.type === 'session') {
        // 出摊记录：记下当时的固定开销（以后改设置，不影响历史）
        sessionFixedSnap[r.session] = r.fixedFen;
      } else if (r.type === 'hours') {
        // 同一场填了好几次（或两部手机各填一次）：以最后填的为准
        var hk = r.slot || 'day';
        if (!hoursPick[hk] || (r.ts || 0) >= (hoursPick[hk].ts || 0)) hoursPick[hk] = r;
      } else if (r.type === 'goal') {
        s.goal = { type: r.goalType, profitFen: r.profitFen || 0, bowls: r.bowls || 0 }; // 后记的覆盖先记的
      } else if (r.type === 'trip') {
        trips.push(r);
      }
    }

    // 出摊时长：这天点过「开始出摊 / 收摊」的，按每一趟的起止时间算（还没收的那趟算到 opts.now）；
    // 旧日子没有起止时间，用以前手动填的小时数
    trips.sort(function (a, b) { return (a.startTs || 0) - (b.startTs || 0); });
    s.trips = trips;
    s.periodMin = { am: 0, noon: 0, pm: 0 };
    var tripMin = 0, timed = false;
    trips.forEach(function (t) {
      if (!(t.startTs > 0)) return;
      timed = true;
      var end = t.endTs || opts.now;
      if (!(end > t.startTs)) return;
      tripMin += (end - t.startTs) / 60000;
      var pm = periodMinutes(t.startTs, end, settings.periods);
      PERIOD_KEYS.forEach(function (k) { s.periodMin[k] += pm[k]; });
    });
    if (timed) {
      s.hoursFrom = 'trips';
      s.hours = tripMin > 0 ? Math.round(tripMin / 60 * 100) / 100 : null;
    } else {
      Object.keys(hoursPick).forEach(function (k) {
        if (!(hoursPick[k].hours > 0)) return;
        s.hoursBy[k] = hoursPick[k].hours;
        s.hours = Math.round(((s.hours || 0) + hoursPick[k].hours) * 100) / 100;
      });
      if (s.hours) s.hoursFrom = 'typed';
    }

    // 这天算不算出过摊：卖过东西、登记过营业额、盘点过，或者点过「开始出摊」
    s.operated = Object.keys(s.sessions).length > 0 || trips.length > 0;

    if (Object.keys(s.sessions).length === 0 && opts.assumeSession) sess(opts.assumeSession);

    Object.keys(s.sessions).forEach(function (k) {
      var f = sessionFixedSnap[k] !== undefined ? sessionFixedSnap[k] : sessionFixedFen(settings.fixed && settings.fixed[k]);
      s.sessions[k].fixedFen = f;
      s.fixedFen += f;
    });

    s.realProfitFen = s.revenueFen - s.purchaseFen - s.fixedFen;   // 真实利润
    s.estProfitFen = s.revenueFen - s.estCostFen - s.fixedFen;     // 估算利润
    return s;
  }

  /**
   * 盘点的商品卖了几个 = 带了 − 剩下。
   * v14 起出摊时先填“带了几个”，收摊才填“剩几个”：还没填剩几个之前，先不算卖出（免得一出摊就算全卖光）。
   */
  function stockSold(r) {
    if (r.trip && (r.left === null || r.left === undefined)) return 0;
    return Math.max(0, (r.brought || 0) - (r.left || 0));
  }

  function findSku(settings, skuId) {
    var ps = (settings && settings.products) || [];
    for (var i = 0; i < ps.length; i++) {
      for (var j = 0; j < ps[i].skus.length; j++) {
        if (ps[i].skus[j].id === skuId) return { product: ps[i], sku: ps[i].skus[j] };
      }
    }
    return null;
  }
  function findProductIdOfSku(settings, skuId) {
    var f = findSku(settings, skuId);
    return f ? f.product.id : null;
  }

  // ---------- 首页进度条 ----------

  /**
   * 首页的“保本”和“目标”进度。
   *
   * 真实模式（今天已经记了采购）：
   *   花出去 = 采购 + 固定开销；收回来 = 营业额
   *   还差 = 花出去 − 收回来；还差几碗 = 还差 ÷ 主打规格售价（向上取整）
   *   （材料已经买好了，多卖一碗，售价就是多收回的钱）
   *
   * 估算模式（今天还没记采购）：
   *   还差 = 固定开销 −（营业额 − 估算成本）；还差几碗 = 还差 ÷（售价 − 单碗成本）
   */
  function progress(day, settings, costBySku) {
    var main = findSku(settings, settings.mainSkuId);
    var priceFen = main ? main.sku.priceFen : 0;
    var costFen = 0;
    if (main) {
      var cm = costBySku && costBySku[main.sku.id];
      costFen = cm !== null && cm !== undefined ? cm : skuCostFen(main.sku);
    }
    var real = day.purchaseFen > 0;
    var p = { mode: real ? 'real' : 'est', mainName: main ? skuLabel(main.product, main.sku) : '' };

    var divisor = real ? priceFen : priceFen - costFen;
    if (real) {
      p.spentFen = day.purchaseFen + day.fixedFen;
      p.backFen = day.revenueFen;
    } else {
      p.spentFen = day.fixedFen;
      p.backFen = day.revenueFen - day.estCostFen;
    }
    p.gapFen = p.spentFen - p.backFen;
    p.reached = p.gapFen <= 0;
    p.bowlsLeft = p.reached ? 0 : ceilDiv(p.gapFen, divisor);
    p.ratio = p.spentFen <= 0 ? 1 : clamp01(p.backFen / p.spentFen);

    var profit = real ? day.realProfitFen : day.estProfitFen;
    p.profitFen = profit;
    var g = day.goal || settings.goal || {};
    var goal = null;
    if (g.type === 'bowls' && g.bowls > 0) {
      var left = Math.max(0, g.bowls - day.mainBowls);
      goal = { type: 'bowls', target: g.bowls, done: day.mainBowls, bowlsLeft: left, reached: left === 0,
               ratio: clamp01(day.mainBowls / g.bowls) };
    } else if (g.type === 'profit' && g.profitFen > 0) {
      var gap = g.profitFen - profit;
      goal = { type: 'profit', targetFen: g.profitFen, gapFen: gap, reached: gap <= 0,
               bowlsLeft: gap <= 0 ? 0 : ceilDiv(gap, divisor),
               ratio: clamp01(profit / g.profitFen) };
    }
    if (goal) goal.todayOnly = !!day.goal;
    p.goal = goal;
    return p;
  }

  // ---------- 实测成本（用账本里的真实数据算） ----------

  /**
   * 根据一段时间里“实际买了多少东西”和“实际卖了多少”，反推每个规格的真实单份成本。
   *
   * 思路（大白话）：
   *  1. 这段时间采购的钱，标了“给哪个商品买的”就算到那个商品头上；
   *     没标的（通用：调料、包材、燃气……）按各商品的营业额比例分摊。
   *  2. 每个商品：成本率 = 它分到的采购钱 ÷ 它的营业额。
   *  3. 每个规格：实测单份成本 = 售价 × 成本率。
   *     （大碗卖得贵、用料也多，按售价比例分摊是最简单又比较合理的办法）
   *
   * 为什么要看一段时间而不是一天：今天买的肉可能明天还在用，
   * 时间拉长（比如两周），进货和消耗就能对上，误差越来越小。
   *
   * records：全部流水；from / to：日期，如 '2026-12-01'（包含这两天）
   */
  function measuredCosts(records, settings, from, to) {
    var res = {
      from: from, to: to, days: 0, purchaseFen: 0, generalFen: 0, revenueFen: 0, extraFen: 0, oneTimeFen: 0,
      byCategory: {}, byProduct: {}, bySku: {}
    };
    var dates = {};
    var prod = res.byProduct;
    function P(id, name) {
      if (!prod[id]) prod[id] = { name: name, revenueFen: 0, qty: 0, directFen: 0, sharedFen: 0, costFen: 0, ratio: null };
      return prod[id];
    }
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.date < from || r.date > to) continue;
      if (r.type === 'sale' || r.type === 'stock') {
        var q = r.type === 'sale' ? r.qty : stockSold(r);
        if (q <= 0) continue;
        var pp = P(r.productId, r.productName);
        pp.revenueFen += q * r.priceFen;
        pp.qty += q;
        res.revenueFen += q * r.priceFen;
        dates[r.date] = true;
      } else if (r.type === 'extra') {
        res.extraFen += r.amountFen;
        res.revenueFen += r.amountFen;
        dates[r.date] = true;
      } else if (r.type === 'purchase') {
        if (r.oneTime) { res.oneTimeFen += r.amountFen; continue; } // 一次性支出不算进单份成本
        res.purchaseFen += r.amountFen;
        res.byCategory[r.category] = (res.byCategory[r.category] || 0) + r.amountFen;
        if (r.productId) P(r.productId, r.productName || '').directFen += r.amountFen;
        else res.generalFen += r.amountFen;
      }
    }
    res.days = Object.keys(dates).length;

    Object.keys(prod).forEach(function (id) {
      var x = prod[id];
      x.sharedFen = res.revenueFen > 0 ? res.generalFen * x.revenueFen / res.revenueFen : 0;
      x.costFen = x.directFen + x.sharedFen;
      x.ratio = x.revenueFen > 0 ? x.costFen / x.revenueFen : null;
    });

    (settings.products || []).forEach(function (p) {
      var x = prod[p.id];
      p.skus.forEach(function (s) {
        res.bySku[s.id] = (x && x.ratio !== null) ? Math.round(s.priceFen * x.ratio) : null;
      });
    });

    // 数据够不够：至少 3 天有营业、并且记过采购
    res.enough = res.days >= 3 && res.purchaseFen > 0;
    return res;
  }

  /** 往前数 n 天的日期（含今天）：dateMinus('2026-12-08', 6) = '2026-12-02' */
  function dateMinus(date, n) {
    var p = date.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) - n);
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (dd < 10 ? '0' + dd : dd);
  }

  function skuLabel(product, sku) {
    return product.name + (sku.name && sku.name !== '默认' ? '·' + sku.name : '');
  }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }


  // ---------- 账本：一段时间的汇总 ----------

  /** 常用时间段：'week' 本周（周一起）、'month' 本月、'lastMonth' 上月、'all' 全部 */
  function rangeOf(kind, today) {
    var p = today.split('-'), y = Number(p[0]), m = Number(p[1]), d = Number(p[2]);
    function fmtD(dt) {
      var mm = dt.getMonth() + 1, dd = dt.getDate();
      return dt.getFullYear() + '-' + (mm < 10 ? '0' + mm : mm) + '-' + (dd < 10 ? '0' + dd : dd);
    }
    if (kind === 'week') {
      var wd = new Date(y, m - 1, d).getDay();          // 0 = 周日
      var back = wd === 0 ? 6 : wd - 1;
      return { from: dateMinus(today, back), to: today };
    }
    if (kind === 'month') return { from: fmtD(new Date(y, m - 1, 1)), to: today };
    if (kind === 'lastMonth') return { from: fmtD(new Date(y, m - 2, 1)), to: fmtD(new Date(y, m - 1, 0)) };
    if (/^\d{4}$/.test(kind)) return { from: kind + '-01-01', to: kind === String(y) ? today : kind + '-12-31' };   // 某一年
    return { from: '0000-00-00', to: today };
  }

  /**
   * 汇总一段时间：每天一行 + 合计 + 早晚市对比。
   * 利润口径：
   *   经营利润 = 营业额 − 日常采购 − 固定开销
   *   净利润   = 经营利润 − 一次性支出
   */
  function summarizeRange(records, settings, from, to, costBySku, now) {
    var byDate = {};
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || !r.date || r.date < from || r.date > to) continue;
      if (r.type === 'goal' || r.type === 'life' || r.type === 'rest') continue;   // 生活账、没出摊的标记不算进摆摊的钱
      (byDate[r.date] = byDate[r.date] || []).push(r);
    }
    var t = { revenueFen: 0, purchaseFen: 0, fixedFen: 0, oneTimeFen: 0, realProfitFen: 0,
              operatingDays: 0, mainBowls: 0, totalItems: 0, hours: 0, hoursProfitFen: 0 };
    var sess = {};
    PERIOD_KEYS.forEach(function (k) { sess[k] = { count: 0, revenueFen: 0, estProfitFen: 0 }; });
    var days = Object.keys(byDate).sort().reverse().map(function (date) {
      var d = summarizeDay(byDate[date], date, settings, { costBySku: costBySku, now: now });
      t.revenueFen += d.revenueFen; t.purchaseFen += d.purchaseFen; t.fixedFen += d.fixedFen;
      t.oneTimeFen += d.oneTimeFen; t.realProfitFen += d.realProfitFen;
      t.mainBowls += d.mainBowls; t.totalItems += d.totalItems;
      if (d.operated) t.operatingDays++;
      if (d.hours > 0) { t.hours += d.hours; t.hoursProfitFen += d.realProfitFen; }
      Object.keys(d.sessions).forEach(function (k) {
        var x = d.sessions[k];
        if (!sess[k]) return;
        sess[k].count++;
        sess[k].revenueFen += x.revenueFen;
        sess[k].estProfitFen += x.revenueFen - x.estCostFen - x.fixedFen;
      });
      return d;
    });
    t.netProfitFen = t.realProfitFen - t.oneTimeFen;
    t.avgBowls = t.operatingDays ? Math.round(t.mainBowls * 10 / t.operatingDays) / 10 : 0;
    t.hourlyFen = t.hours > 0 ? Math.round(t.hoursProfitFen / t.hours) : null;
    PERIOD_KEYS.forEach(function (k) {
      var x = sess[k];
      x.avgRevenueFen = x.count ? Math.round(x.revenueFen / x.count) : 0;
      x.avgProfitFen = x.count ? Math.round(x.estProfitFen / x.count) : 0;
    });
    return { from: from, to: to, days: days, totals: t, sessions: sess };
  }

  /**
   * 回本进度（从开张到今天）：
   *   要回本的钱 = 设备投入 + 所有一次性支出
   *   已经赚回   = 累计经营利润
   *   还要几天   = 剩下的 ÷ 最近 14 个营业日的平均日利润
   */
  function payback(records, settings, today, costBySku) {
    var all = summarizeRange(records, settings, '0000-00-00', today, costBySku);
    var invest = (settings.equipmentFen || 0) + all.totals.oneTimeFen;
    var earned = all.totals.realProfitFen;
    var left = invest - earned;
    var recent = all.days.filter(function (d) { return Object.keys(d.sessions).length; }).slice(0, 14);
    var sum = 0; recent.forEach(function (d) { sum += d.realProfitFen; });
    var avg = recent.length ? Math.round(sum / recent.length) : 0;
    var daysLeft = left > 0 && avg > 0 ? ceilDiv(left, avg) : null;
    // 再按最近 30 天的出摊率换算成日历上的天数（下雨、车坏不出摊的日子也算进去）；记录少于 7 天不算
    var att = attendance(records, settings, today, 30), calDaysLeft = null;
    if (daysLeft && att.recorded >= 7 && att.rate > 0) calDaysLeft = Math.max(daysLeft, Math.round(daysLeft / att.rate));
    return {
      investFen: invest, equipmentFen: settings.equipmentFen || 0, oneTimeFen: all.totals.oneTimeFen,
      earnedFen: earned, leftFen: left, reached: invest > 0 && left <= 0,
      ratio: invest > 0 ? clamp01(earned / invest) : 0,
      avgDailyFen: avg, daysLeft: daysLeft,
      attendance: att, calDaysLeft: calDaysLeft
    };
  }

  // ---------- 出摊、收摊（一趟）和时段 ----------

  /*
   * 一趟：从「开始出摊」到「收摊」。一天可以出好几趟。
   * 时段：每一笔按记账时间自动分到早市 / 午市 / 晚市，分界时间在「店铺」里可以改。
   *   默认 早市 02:00 起，午市 10:30 起，晚市 16:00 起（一直到第二天早市开始）。
   */
  var PERIOD_KEYS = ['am', 'noon', 'pm'];
  var DEFAULT_PERIODS = { am: '02:00', noon: '10:30', pm: '16:00' };

  /** '10:30' → 630（从零点算起的分钟数）；写错了返回 null */
  function hm(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }
  function periodBounds(periods) {
    var p = periods || {}, out = {};
    PERIOD_KEYS.forEach(function (k) { var v = hm(p[k]); out[k] = v === null ? hm(DEFAULT_PERIODS[k]) : v; });
    if (!(out.am < out.noon && out.noon < out.pm)) out = { am: 120, noon: 630, pm: 960 };   // 设置乱了就用默认
    return out;
  }
  /** 三个分界时间是不是从早到晚排好的 */
  function validPeriods(p) {
    var a = hm(p && p.am), n = hm(p && p.noon), q = hm(p && p.pm);
    return a !== null && n !== null && q !== null && a < n && n < q;
  }
  function dayStartTs(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function periodAtMinute(m, b) { return m >= b.am && m < b.noon ? 'am' : (m >= b.noon && m < b.pm ? 'noon' : 'pm'); }
  /** 某个时刻属于哪个时段：'am' 早市 / 'noon' 午市 / 'pm' 晚市 */
  function periodOf(ms, periods) {
    return periodAtMinute((ms - dayStartTs(ms)) / 60000, periodBounds(periods));
  }

  /**
   * 一段时间在各时段各占几分钟（按分界时间切开）。
   * 6:00 出摊、14:30 收摊 → { am: 270, noon: 240, pm: 0 }，也就是早市 4.5 小时、午市 4 小时。
   */
  function periodMinutes(startTs, endTs, periods) {
    var b = periodBounds(periods), out = { am: 0, noon: 0, pm: 0 };
    if (!(startTs > 0) || !(endTs > startTs)) return out;
    var marks = [b.am, b.noon, b.pm], t = startTs, guard = 0;
    while (t < endTs && guard++ < 500) {
      var ds = dayStartTs(t), m = (t - ds) / 60000, next = null;
      for (var i = 0; i < marks.length; i++) {
        if (marks[i] > m) { next = ds + marks[i] * 60000; break; }
      }
      if (next === null) {   // 过了晚市的分界，下一个分界是明天早市
        var d = new Date(ds);
        next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() + marks[0] * 60000;
      }
      var seg = Math.min(next, endTs);
      out[periodAtMinute(m, b)] += (seg - t) / 60000;
      t = seg;
    }
    PERIOD_KEYS.forEach(function (k) { out[k] = Math.round(out[k]); });
    return out;
  }

  /** 一趟摆了几分钟（还没收摊的，算到 now）；没有出摊时间的旧记录返回 0 */
  function tripMinutes(trip, now) {
    if (!trip || !(trip.startTs > 0)) return 0;
    var end = trip.endTs || now;
    return end > trip.startTs ? Math.round((end - trip.startTs) / 60000) : 0;
  }

  /** 200 → '3 小时 20 分'；45 → '45 分'；120 → '2 小时' */
  function durText(min) {
    min = Math.max(0, Math.round(min || 0));
    var h = Math.floor(min / 60), m = min % 60;
    if (!h) return m + ' 分';
    return h + ' 小时' + (m ? ' ' + m + ' 分' : '');
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  /** 时间戳 → '2026-12-13' */
  function localDate(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  /** 时间戳 → '06:05' */
  function hhmm(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  /** '2026-12-13' + '06:05' → 时间戳 */
  function tsAt(date, hhmmText) {
    var p = date.split('-'), m = hm(hhmmText);
    if (m === null) return NaN;
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), Math.floor(m / 60), m % 60).getTime();
  }

  /** 正在出的那一趟（点了「开始出摊」还没点「收摊」）；没有返回 null */
  function openTrip(records) {
    var hit = null;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.type !== 'trip' || r.endTs) continue;
      if (!hit || (r.startTs || 0) > (hit.startTs || 0)) hit = r;
    }
    return hit;
  }
  /** 某一天的所有趟次，按出摊时间排好 */
  function tripsOn(records, date) {
    return records.filter(function (r) { return !r.deleted && r.type === 'trip' && r.date === date; })
      .sort(function (a, b) { return (a.startTs || 0) - (b.startTs || 0); });
  }

  /**
   * 是不是忘了收摊：摆了超过 14 小时；或者已经过了一夜（到了第二天早市开始的时间）还没收。
   * （晚市摆过零点、还没到早市分界的，不算忘）
   */
  function isStaleTrip(trip, now, periods) {
    if (!trip || trip.endTs || !(trip.startTs > 0)) return false;
    if (now - trip.startTs > 14 * 3600000) return true;
    return localDate(now) > trip.date && (now - dayStartTs(now)) / 60000 >= periodBounds(periods).am;
  }

  /** 这一趟最后一笔记账的时间（忘了收摊时，默认就当那时候收的）；一笔都没有返回 null */
  function lastTripTs(records, tripId) {
    var last = null;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.trip !== tripId || r.type === 'trip') continue;
      var t = r.at || r.ts || 0;
      if (last === null || t > last) last = t;
    }
    return last;
  }

  /** 补记时选的时间落在哪一趟里（没有正好落进去的，就用离它最近的那趟）；这天没出过摊返回 null */
  function tripAt(trips, ts, now) {
    var best = null, bestGap = Infinity;
    trips.forEach(function (t) {
      if (!(t.startTs > 0)) return;
      var end = t.endTs || now || t.startTs;
      var gap = ts < t.startTs ? t.startTs - ts : (ts > end ? ts - end : 0);
      if (gap < bestGap) { bestGap = gap; best = t; }
    });
    return best;
  }

  // ---------- 今天没出摊 ----------

  var REST_REASONS = [['rain', '下雨 / 天气不好'], ['car', '车子没好 / 车坏了'], ['sick', '身体不舒服'],
                      ['family', '家里有事'], ['rest', '休息'], ['other', '其他']];

  function workedDates(records, from, to) {
    var w = {};
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || !r.date || r.date < from || r.date > to) continue;
      if (r.type === 'sale' || r.type === 'extra' || r.type === 'trip' || r.type === 'stock') w[r.date] = true;
    }
    return w;
  }

  /**
   * 一段时间里标了「没出摊」的日子：{ byDate: {日期: 记录}, count, byReason: {rain: 2, …} }
   * 那天其实出过摊的（卖过东西、点过出摊），不算没出摊。
   */
  function restDays(records, from, to) {
    var byDate = {}, worked = workedDates(records, from, to);
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.type !== 'rest' || !r.date || r.date < from || r.date > to || worked[r.date]) continue;
      if (!byDate[r.date] || (r.ts || 0) >= (byDate[r.date].ts || 0)) byDate[r.date] = r;
    }
    var byReason = {}, dates = Object.keys(byDate);
    dates.forEach(function (d) { var k = byDate[d].reason || 'other'; byReason[k] = (byReason[k] || 0) + 1; });
    return { byDate: byDate, count: dates.length, byReason: byReason };
  }

  /**
   * 最近 n 天的出摊率 = 出摊天数 ÷（出摊天数 + 没出摊天数）。什么都没记的日子不算。
   */
  function attendance(records, settings, today, n) {
    n = n || 30;
    var from = dateMinus(today, n - 1);
    var R = summarizeRange(records, settings, from, today, {});
    var worked = R.totals.operatingDays, rest = restDays(records, from, today).count;
    var recorded = worked + rest;
    return { days: n, worked: worked, rest: rest, recorded: recorded, rate: recorded ? worked / recorded : null };
  }

  // ---------- 月历（账本页的日历） ----------

  /** '2026-12' 往前/往后挪 n 个月 */
  function shiftMonth(ym, n) {
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + (m < 9 ? '0' : '') + (m + 1);
  }

  /**
   * 一个月的日历格子（周日开头，和股票软件一样）：
   * 前面空几格 + 每一天的日期，返回 { blanks, dates: ['2026-12-01', ...], from, to }
   */
  function monthCells(ym) {
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    var blanks = new Date(y, m - 1, 1).getDay();
    var n = new Date(y, m, 0).getDate();
    var dates = [];
    for (var d = 1; d <= n; d++) dates.push(ym + '-' + (d < 10 ? '0' + d : d));
    return { blanks: blanks, dates: dates, from: dates[0], to: dates[n - 1] };
  }

  /**
   * 记账键盘上的算式：'12.5+3-1' → 1450 分。末尾多按的 + / − 不算；写错了返回 NaN。
   */
  function evalAmount(expr) {
    var s = String(expr == null ? '' : expr).replace(/\s/g, '').replace(/[−–]/g, '-');
    if (s === '') return 0;
    if (/[+\-]$/.test(s)) s = s.slice(0, -1);
    var parts = s.split(/(?=[+\-])/), sum = 0;
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i], neg = t.charAt(0) === '-';
      if (t.charAt(0) === '+' || neg) t = t.slice(1);
      if (t === '' || /[+\-]/.test(t)) return NaN;
      var f = toFen(t);
      if (isNaN(f)) return NaN;
      sum += neg ? -f : f;
    }
    return sum;
  }

  /**
   * 生活账汇总（一段日期内）：
   *   { outFen 支出, inFen 收入, balanceFen 结余,
   *     byCat: { out: [[分类, 分], …从多到少], in: […] },
   *     days: [{ date, outFen, inFen, items: [记录, …新的在前] }, …新的日子在前] }
   */
  // 借钱还钱不算收入和支出（借来的钱不是赚的，还钱也不是花掉），只在「借钱还钱」里单独算
  var LOAN_CATS = { in: { borrow: 1, collect: 1 }, out: { repay: 1, lend: 1 } };
  function isLoan(r) { return !!LOAN_CATS[r.dir === 'in' ? 'in' : 'out'][r.cat]; }

  function summarizeLife(records, from, to) {
    var res = { outFen: 0, inFen: 0, balanceFen: 0, byCat: { out: [], in: [] }, days: [] };
    var cat = { out: {}, in: {} }, byDate = {};
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.type !== 'life' || !r.date || r.date < from || r.date > to) continue;
      var dir = r.dir === 'in' ? 'in' : 'out', fen = r.amountFen || 0, loan = isLoan(r);
      var d = byDate[r.date] || (byDate[r.date] = { date: r.date, outFen: 0, inFen: 0, items: [] });
      d.items.push(r);
      if (loan) continue;
      res[dir + 'Fen'] += fen;
      cat[dir][r.cat] = (cat[dir][r.cat] || 0) + fen;
      d[dir + 'Fen'] += fen;
    }
    res.balanceFen = res.inFen - res.outFen;
    ['out', 'in'].forEach(function (k) {
      res.byCat[k] = Object.keys(cat[k]).map(function (c) { return [c, cat[k][c]]; })
        .sort(function (a, b) { return b[1] - a[1]; });
    });
    res.days = Object.keys(byDate).sort().reverse().map(function (dt) {
      var d = byDate[dt];
      d.items.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
      return d;
    });
    return res;
  }

  /**
   * 生活账一整年：总数、每个月、分类、月均。
   * 月均按“这一年第一次记账的月份 → 年底（今年就到这个月）”的月数来除，刚开始记账的年份不会被拉低。
   */
  function summarizeLifeYear(records, year, today) {
    var y = String(year);
    var all = summarizeLife(records, y + '-01-01', y + '-12-31');
    var months = [];
    for (var m = 1; m <= 12; m++) months.push({ outFen: 0, inFen: 0 });
    var firstM = 13;
    all.days.forEach(function (d) {
      var mi = Number(d.date.slice(5, 7));
      months[mi - 1].outFen += d.outFen; months[mi - 1].inFen += d.inFen;
      if ((d.outFen || d.inFen) && mi < firstM) firstM = mi;
    });
    var lastM = today && today.slice(0, 4) === y ? Number(today.slice(5, 7)) : 12;
    var count = firstM > 12 ? 0 : Math.max(1, lastM - firstM + 1);
    function avg(f) { return count ? Math.round(f / count) : 0; }
    return { outFen: all.outFen, inFen: all.inFen, balanceFen: all.balanceFen, byCat: all.byCat,
             months: months, monthsCounted: count,
             avgOutFen: avg(all.outFen), avgInFen: avg(all.inFen), avgBalanceFen: avg(all.balanceFen) };
  }

  /**
   * 借钱还钱（全部日子加起来），按人分开算：
   *   borrow 我借了别人的钱（钱进来）  repay 我还了别人的钱（钱出去）
   *   lend   别人借了我的钱（钱出去）  collect 别人还了我的钱（钱进来）
   * 每个人：我还欠他 = 借 − 还；他还欠我 = 借出 − 收回。只按记过的算，不会小于 0。
   * 返回 { any, oweFen, owedFen, owe: [{who, fen}], owed: [...], settled: 已经两清的人数, people: {名字: {...}} }
   */
  function loanSummary(records) {
    var people = {}, any = false;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.type !== 'life' || !isLoan(r)) continue;
      var who = String(r.who || '').trim() || '没写名字';
      var pp = people[who] || (people[who] = { borrow: 0, repay: 0, lend: 0, collect: 0 });
      pp[r.cat] += r.amountFen || 0; any = true;
    }
    var owe = [], owed = [], settled = 0;
    Object.keys(people).forEach(function (w) {
      var pp = people[w];
      pp.oweFen = Math.max(0, pp.borrow - pp.repay);
      pp.owedFen = Math.max(0, pp.lend - pp.collect);
      if (pp.oweFen) owe.push({ who: w, fen: pp.oweFen });
      if (pp.owedFen) owed.push({ who: w, fen: pp.owedFen });
      if (!pp.oweFen && !pp.owedFen) settled++;
    });
    function byFen(a, b) { return b.fen - a.fen; }
    owe.sort(byFen); owed.sort(byFen);
    return { any: any, people: people, owe: owe, owed: owed, settled: settled,
             oweFen: owe.reduce(function (t, x) { return t + x.fen; }, 0),
             owedFen: owed.reduce(function (t, x) { return t + x.fen; }, 0) };
  }


  // =====================================================
  //  看板：怎么摆更赚钱（时段、地点、星期几、高峰、卖什么、没出摊）
  // =====================================================
  var PERIOD_NAMES = { am: '早市', noon: '午市', pm: '晚市' };
  var WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var BOARD_MIN = 3;        // 时段、地点：少于 3 趟（场）不比较
  var BOARD_MIN_DAYS = 2;   // 星期几：少于 2 个出摊日不比较

  /** 一段时间的经营概况（也用来算“上一段同样长的时间”做对比） */
  function boardOverview(records, settings, from, to, costBySku, now) {
    var R = summarizeRange(records, settings, from, to, costBySku, now);
    var t = R.totals, rest = restDays(records, from, to);
    var days = t.operatingDays, recorded = days + rest.count;
    return {
      from: from, to: to, R: R, rest: rest,
      days: days, restDays: rest.count,
      rate: recorded ? days / recorded : null,
      avgBowls: days ? t.mainBowls / days : null,
      avgProfitFen: days ? Math.round(t.realProfitFen / days) : null,
      hourlyFen: t.hours >= 0.5 ? Math.round(t.hoursProfitFen / t.hours) : null
    };
  }

  /** 比两个数：返回 (a − b) ÷ b；b 不是正数就不比 */
  function relDiff(a, b) { return a !== null && b !== null && b > 0 ? (a - b) / b : null; }
  function pct(x) { return Math.round(Math.abs(x) * 100) + '%'; }

  /**
   * 看板要的全部数。
   * 一“场” = 某天的某个时段（早市 / 午市 / 晚市）；一“趟” = 点了开始出摊到收摊。
   * 卖了多少钱按记账算；“赚”按单份成本估（买东西按天记，分不清是哪一场用的）。
   * 每小时的数只用点过「开始出摊 / 收摊」的新数据；旧日子没有时间，不按 0 算，直接不算进去。
   */
  function boardData(records, settings, from, to, costBySku, now) {
    costBySku = costBySku || {};
    var mainF = findSku(settings, settings.mainSkuId), mainPid = mainF ? mainF.product.id : null;
    var mainCost = mainF ? costBySku[mainF.sku.id] : null;
    var extraRatio = mainF && mainF.sku.priceFen > 0 && mainCost !== null && mainCost !== undefined ? mainCost / mainF.sku.priceFen : 0;
    var ov = boardOverview(records, settings, from, to, costBySku, now);

    var segs = {}, trips = {}, tripList = [], skuQty = {}, prodQty = {}, hourBowls = [], hourDays = [], timedDates = {};
    for (var h = 0; h < 24; h++) { hourBowls.push(0); hourDays.push({}); }
    function seg(date, k) {
      var key = date + '|' + k;
      return segs[key] || (segs[key] = { date: date, period: k, bowls: 0, revenueFen: 0, profitFen: 0, minutes: 0 });
    }
    var i, r;
    for (i = 0; i < records.length; i++) {
      r = records[i];
      if (r.deleted || r.type !== 'trip' || !r.date || r.date < from || r.date > to || !(r.startTs > 0)) continue;
      var tm = tripMinutes(r, now);
      trips[r.id] = { trip: r, bowls: 0, revenueFen: 0, profitFen: 0, minutes: tm };
      tripList.push(trips[r.id]);
      timedDates[r.date] = true;
      var pm = periodMinutes(r.startTs, r.endTs || now, settings.periods);
      PERIOD_KEYS.forEach(function (k) { if (pm[k] > 0) seg(r.date, k).minutes += pm[k]; });
      // 这一趟摆过哪几个整点（算“平均每天这个钟点卖几碗”时，分母只数摆着的日子）
      var end = r.endTs || now;
      for (var t = r.startTs; t < end; t += 3600000) hourDays[new Date(t).getHours()][r.date] = true;
      if (end > r.startTs) hourDays[new Date(end - 1).getHours()][r.date] = true;
    }
    for (i = 0; i < records.length; i++) {
      r = records[i];
      if (r.deleted || !r.date || r.date < from || r.date > to) continue;
      if (r.type !== 'sale' && r.type !== 'stock' && r.type !== 'extra') continue;
      var k = PERIOD_NAMES[r.session] ? r.session : 'pm';
      var qty = r.type === 'sale' ? r.qty : (r.type === 'stock' ? stockSold(r) : 0);
      var rev = r.type === 'extra' ? r.amountFen : qty * r.priceFen;
      var cost = r.type === 'extra' ? Math.round(r.amountFen * extraRatio) : qty * (costBySku[r.skuId] || 0);
      var isMain = r.type !== 'extra' && r.productId === mainPid;
      var sg = seg(r.date, k);
      sg.revenueFen += rev; sg.profitFen += rev - cost; if (isMain) sg.bowls += qty;
      var tr = r.trip && trips[r.trip];
      if (tr) { tr.revenueFen += rev; tr.profitFen += rev - cost; if (isMain) tr.bowls += qty; }
      if (qty > 0) {
        skuQty[r.skuId] = (skuQty[r.skuId] || 0) + qty;
        prodQty[r.productId] = (prodQty[r.productId] || 0) + qty;
      }
      // 高峰：只看出摊时按 +1 实时记的（补记的没有准确钟点）
      if (r.type === 'sale' && isMain && r.trip && !r.noTime) hourBowls[new Date(r.at || r.ts).getHours()] += qty;
    }

    // ---- 时段对比 ----
    var periods = {};
    PERIOD_KEYS.forEach(function (k) { periods[k] = { key: k, name: PERIOD_NAMES[k], n: 0, nTimed: 0, bowls: 0, profitFen: 0, tBowls: 0, tProfitFen: 0, minutes: 0 }; });
    Object.keys(segs).forEach(function (key) {
      var sg = segs[key], p = periods[sg.period];
      if (!(sg.revenueFen > 0 || sg.minutes >= 30)) return;   // 只是路过分界几分钟、没卖东西的，不算一场
      p.n++; p.bowls += sg.bowls; p.profitFen += sg.profitFen;
      if (sg.minutes > 0) { p.nTimed++; p.tBowls += sg.bowls; p.tProfitFen += sg.profitFen; p.minutes += sg.minutes; }
    });
    PERIOD_KEYS.forEach(function (k) {
      var p = periods[k];
      p.ok = p.n >= BOARD_MIN; p.need = Math.max(0, BOARD_MIN - p.n);
      p.avgBowls = p.n ? p.bowls / p.n : null;
      p.avgProfitFen = p.n ? Math.round(p.profitFen / p.n) : null;
      p.hourOk = p.nTimed >= BOARD_MIN && p.minutes > 0;
      p.bowlsPerHour = p.hourOk ? p.tBowls / (p.minutes / 60) : null;
      p.profitPerHourFen = p.hourOk ? Math.round(p.tProfitFen / (p.minutes / 60)) : null;
    });

    // ---- 地点对比 ----
    var placeMap = {}, places = [];
    tripList.forEach(function (x) {
      var t = x.trip, all = settings.places || [];
      var cur = all.filter(function (p) { return p.id === t.placeId; })[0];
      // 地点删了又按同一个名字加回来：老的那些趟并到现在这个地点里，不分成两行
      if (!cur && t.placeName) cur = all.filter(function (p) { return p.name === t.placeName; })[0];
      var id = cur ? cur.id : (t.placeId || (t.placeName ? 'n:' + t.placeName : ''));
      var pl = placeMap[id] || (placeMap[id] = { id: id, name: cur ? cur.name : (t.placeName || '未填'), n: 0, bowls: 0, profitFen: 0, minutes: 0, last: '' });
      pl.n++; pl.bowls += x.bowls; pl.profitFen += x.profitFen; pl.minutes += x.minutes;
      if (t.date > pl.last) pl.last = t.date;
    });
    Object.keys(placeMap).forEach(function (id) {
      var pl = placeMap[id];
      pl.ok = pl.n >= BOARD_MIN; pl.need = Math.max(0, BOARD_MIN - pl.n);
      pl.avgBowls = pl.bowls / pl.n;
      pl.profitPerHourFen = pl.minutes > 0 ? Math.round(pl.profitFen / (pl.minutes / 60)) : null;
      places.push(pl);
    });
    places.sort(function (a, b) { return b.n - a.n || (b.last > a.last ? 1 : -1); });

    // ---- 一天里的高峰 ----
    var nTimedDays = Object.keys(timedDates).length, hours = [];
    for (h = 0; h < 24; h++) {
      var open = Object.keys(hourDays[h]).length;
      if (open) hours.push({ hour: h, days: open, avgBowls: hourBowls[h] / open });
    }
    var busiest = null;
    hours.forEach(function (x) { if (!busiest || x.avgBowls > busiest.avgBowls) busiest = x; });
    var peak = { ok: tripList.length >= BOARD_MIN, need: Math.max(0, BOARD_MIN - tripList.length), days: nTimedDays, hours: hours,
      busiest: busiest && busiest.avgBowls > 0 ? busiest.hour : null,
      quiet: hours.filter(function (x) { return x.avgBowls < 2; }).map(function (x) { return x.hour; }) };

    // ---- 星期几（按出摊的日子） ----
    var week = [];
    for (var w = 0; w < 7; w++) week.push({ day: w, name: WEEK_NAMES[w], n: 0, bowls: 0, profitFen: 0 });
    ov.R.days.forEach(function (d) {
      if (!d.operated) return;
      var p = d.date.split('-'), x = week[new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay()];
      x.n++; x.bowls += d.mainBowls; x.profitFen += d.realProfitFen;
    });
    week.forEach(function (x) {
      x.ok = x.n >= BOARD_MIN_DAYS;
      x.avgBowls = x.n ? x.bowls / x.n : null;
      x.avgProfitFen = x.n ? Math.round(x.profitFen / x.n) : null;
    });

    // ---- 卖什么 ----
    var mainTotal = 0, sizes = [], others = [];
    var nTrips = 0;   // 趟数：点过开始出摊的按趟数，旧日子按那天出了几场
    ov.R.days.forEach(function (d) {
      if (!d.operated) return;
      var timed = d.trips.filter(function (t) { return t.startTs > 0; }).length;
      nTrips += timed || Object.keys(d.sessions).length || 1;
    });
    (settings.products || []).forEach(function (pr) {
      if (pr.id === mainPid) {
        pr.skus.forEach(function (sk) { mainTotal += skuQty[sk.id] || 0; });
        pr.skus.forEach(function (sk) { sizes.push({ id: sk.id, name: sk.name || pr.name, qty: skuQty[sk.id] || 0, share: 0 }); });
      } else if (prodQty[pr.id]) {
        others.push({ id: pr.id, name: pr.name, unit: pr.unit || '份', qty: prodQty[pr.id], perTrip: nTrips ? prodQty[pr.id] / nTrips : 0 });
      }
    });
    sizes.forEach(function (x) { x.share = mainTotal ? x.qty / mainTotal : 0; });
    var items = { ok: mainTotal > 0 || others.length > 0, mainName: mainF ? mainF.product.name : '', mainUnit: mainF ? (mainF.product.unit || '碗') : '碗',
      mainTotal: mainTotal, sizes: sizes, others: others, trips: nTrips };

    // ---- 没出摊 ----
    var restInfo = { days: ov.restDays, byReason: ov.rest.byReason,
      lostFen: ov.restDays && ov.avgProfitFen > 0 ? ov.restDays * ov.avgProfitFen : 0 };

    // ---- 一句话结论：两边都够数、差距不小于 10% 的，按差距从大到小挑 3 条 ----
    var found = [];
    function pair(list, val, ok, make) {
      var q = list.filter(function (x) { return ok(x) && val(x) !== null; });
      if (q.length < 2) return;
      q.sort(function (a, b) { return val(b) - val(a); });
      var best = q[0], worst = q[q.length - 1], d = relDiff(val(best), val(worst));
      if (d !== null && d >= 0.1) found.push({ diff: d, text: make(best, worst, d) });
    }
    var plist = PERIOD_KEYS.map(function (k) { return periods[k]; });
    var hourly = plist.filter(function (p) { return p.hourOk; }).length >= 2;
    if (hourly) pair(plist, function (p) { return p.profitPerHourFen; }, function (p) { return p.hourOk; },
      function (a, b, d) { return a.name + '每小时比' + b.name + '多赚 ' + pct(d); });
    else pair(plist, function (p) { return p.avgProfitFen; }, function (p) { return p.ok; },
      function (a, b, d) { return a.name + '平均每场比' + b.name + '多赚 ' + pct(d); });
    pair(places, function (p) { return p.profitPerHourFen; }, function (p) { return p.ok; },
      function (a, b, d) { return '在' + a.name + '每小时比' + b.name + '多赚 ' + pct(d); });
    var wk = week.filter(function (x) { return x.ok; });
    if (wk.length >= 2 && ov.avgBowls > 0) {
      wk.sort(function (a, b) { return b.avgBowls - a.avgBowls; });
      var dw = relDiff(wk[0].avgBowls, ov.avgBowls);
      if (dw !== null && dw >= 0.1) found.push({ diff: dw, text: wk[0].name + '卖得最好，平均 ' + Math.round(wk[0].avgBowls) + ' ' + items.mainUnit });
    }
    found.sort(function (a, b) { return b.diff - a.diff; });

    return {
      from: from, to: to, overview: ov, periods: periods, places: places, peak: peak, week: week,
      items: items, rest: restInfo, findings: found.slice(0, 3).map(function (x) { return x.text; })
    };
  }

  var Calc = {
    toFen: toFen, fmt: fmt, ceilDiv: ceilDiv,
    skuCostFen: skuCostFen, breakEvenBowls: breakEvenBowls, profitFor: profitFor,
    sessionFixedFen: sessionFixedFen, summarizeDay: summarizeDay, progress: progress,
    findSku: findSku, skuLabel: skuLabel, measuredCosts: measuredCosts, dateMinus: dateMinus,
    rangeOf: rangeOf, summarizeRange: summarizeRange, payback: payback,
    shiftMonth: shiftMonth, monthCells: monthCells,
    evalAmount: evalAmount, isLoan: isLoan, summarizeLife: summarizeLife, summarizeLifeYear: summarizeLifeYear, loanSummary: loanSummary,
    PERIOD_KEYS: PERIOD_KEYS, DEFAULT_PERIODS: DEFAULT_PERIODS, REST_REASONS: REST_REASONS,
    hm: hm, validPeriods: validPeriods, periodOf: periodOf, periodMinutes: periodMinutes, tripMinutes: tripMinutes, durText: durText,
    localDate: localDate, hhmm: hhmm, tsAt: tsAt, openTrip: openTrip, tripsOn: tripsOn, isStaleTrip: isStaleTrip,
    lastTripTs: lastTripTs, tripAt: tripAt, restDays: restDays, attendance: attendance, stockSold: stockSold,
    PERIOD_NAMES: PERIOD_NAMES, WEEK_NAMES: WEEK_NAMES, BOARD_MIN: BOARD_MIN, boardOverview: boardOverview, boardData: boardData, relDiff: relDiff
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; // 给测试用
  else root.Calc = Calc;                                                     // 给网页用
})(this);
