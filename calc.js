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
        var sold = Math.max(0, (r.brought || 0) - (r.left || 0));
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
      }
    }

    Object.keys(hoursPick).forEach(function (k) {
      if (!(hoursPick[k].hours > 0)) return;
      s.hoursBy[k] = hoursPick[k].hours;
      s.hours = Math.round(((s.hours || 0) + hoursPick[k].hours) * 100) / 100;
    });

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
        var q = r.type === 'sale' ? r.qty : Math.max(0, (r.brought || 0) - (r.left || 0));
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
  function summarizeRange(records, settings, from, to, costBySku) {
    var byDate = {};
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || !r.date || r.date < from || r.date > to) continue;
      if (r.type === 'goal' || r.type === 'life') continue;   // 生活账不算进摆摊
      (byDate[r.date] = byDate[r.date] || []).push(r);
    }
    var t = { revenueFen: 0, purchaseFen: 0, fixedFen: 0, oneTimeFen: 0, realProfitFen: 0,
              operatingDays: 0, mainBowls: 0, totalItems: 0, hours: 0, hoursProfitFen: 0 };
    var sess = { am: { count: 0, revenueFen: 0, estProfitFen: 0 }, pm: { count: 0, revenueFen: 0, estProfitFen: 0 } };
    var days = Object.keys(byDate).sort().reverse().map(function (date) {
      var d = summarizeDay(byDate[date], date, settings, { costBySku: costBySku });
      t.revenueFen += d.revenueFen; t.purchaseFen += d.purchaseFen; t.fixedFen += d.fixedFen;
      t.oneTimeFen += d.oneTimeFen; t.realProfitFen += d.realProfitFen;
      t.mainBowls += d.mainBowls; t.totalItems += d.totalItems;
      if (Object.keys(d.sessions).length) t.operatingDays++;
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
    ['am', 'pm'].forEach(function (k) {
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
    return {
      investFen: invest, equipmentFen: settings.equipmentFen || 0, oneTimeFen: all.totals.oneTimeFen,
      earnedFen: earned, leftFen: left, reached: invest > 0 && left <= 0,
      ratio: invest > 0 ? clamp01(earned / invest) : 0,
      avgDailyFen: avg, daysLeft: left > 0 && avg > 0 ? ceilDiv(left, avg) : null
    };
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

  var Calc = {
    toFen: toFen, fmt: fmt, ceilDiv: ceilDiv,
    skuCostFen: skuCostFen, breakEvenBowls: breakEvenBowls, profitFor: profitFor,
    sessionFixedFen: sessionFixedFen, summarizeDay: summarizeDay, progress: progress,
    findSku: findSku, skuLabel: skuLabel, measuredCosts: measuredCosts, dateMinus: dateMinus,
    rangeOf: rangeOf, summarizeRange: summarizeRange, payback: payback,
    shiftMonth: shiftMonth, monthCells: monthCells,
    evalAmount: evalAmount, isLoan: isLoan, summarizeLife: summarizeLife, summarizeLifeYear: summarizeLifeYear, loanSummary: loanSummary
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; // 给测试用
  else root.Calc = Calc;                                                     // 给网页用
})(this);
