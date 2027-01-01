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

  // ---------- 成本大概占几成 ----------

  /*
   * 不再由系统按进货去摊每碗的成本：东西常常买一次用很久（碗、勺、煤气），硬摊会算出每碗几千块。
   * 改成一个“大概数”：每收 100 元，成本大概多少元。家里人自己说，或者让小管家看着账本帮忙估。
   * settings.costPct = { pct: 45, by: 'me' | 'ai', ts, why }，没有就不估。
   */
  function costPct(settings) {
    var c = settings && settings.costPct, v = c && Number(c.pct);
    return c && v >= 0 && v <= 100 ? v : null;
  }
  /** 大概赚多少 = 营收 ×（100 − 成本占几）÷ 100；没说过成本占几就返回 null（不瞎估） */
  function estProfit(revenueFen, settings) {
    var p = costPct(settings);
    return p === null ? null : Math.round(revenueFen * (100 - p) / 100);
  }

  /** 旧版每一场的固定开销（现在都是 0，只为了老账对得上） */
  function sessionFixedFen(fixedOfSession) {
    if (!fixedOfSession) return 0;
    return (fixedOfSession.gasFen || 0) + (fixedOfSession.stallFen || 0) + (fixedOfSession.miscFen || 0);
  }

  // ---------- 买的东西：是材料，还是能用很久的工具大件 ----------

  // 名字里有这些字的，是用掉就没了的材料（一次性碗勺、袋子、煤气、吃的）
  var USE_UP = /一次性|打包|外卖盒|餐盒|塑料|纸|袋|吸管|牙签|保鲜膜|手套|洗洁精|垃圾|标签|贴纸|竹签|电费|水费|摊位费|停车/;
  // 名字里有这些字的，是买一次用很久的工具、设备
  var TOOL = /车|电池|电瓶|逆变器|充电|帐篷|雨棚|棚|伞|桌|椅|凳|灶|炉|锅|勺|铲|刀|菜板|砧板|案板|架|笼|壶|罐|桶|盆|盘|瓢|盒|箱|夹|漏网|油网|筛|围裙|帽|口罩|衣|鞋|音响|喇叭|灯|招牌|广告|牌|锁|泵|挡风|布|垫|工具|厨具|机|器|秤|冰柜|冰箱|水管|插座|开关|电线|支架|钩|剪/;
  // 看着像工具、其实是吃的用的
  var FOOD = /小笼包$|灌汤包|笼包$|煤气$|燃气$|液化气|罐头|机油|车费|打车|刀豆|夹心|衣粉|布丁|桶装|盒装|罐装/;
  /** 买的这样东西是不是工具大件（猜的，家里人点一下就能改） */
  function isTool(name) {
    var n = String(name || '').replace(/\s+/g, '');
    if (!n || USE_UP.test(n) || FOOD.test(n)) return false;
    return TOOL.test(n);
  }
  /** 按名字猜分类（只用来配图标，不影响算账）：meat / noodle / gas / seasoning / pack / other */
  function guessCat(name) {
    var n = String(name || '');
    if (isTool(n)) return 'other';
    if (/煤气|燃气|液化气|气罐/.test(n)) return 'gas';
    if (/粉|面|米|小笼包|饺|馄饨|淀粉/.test(n) && !/胡椒粉|辣椒粉|五香粉|孜然粉|鸡粉|味粉|洗衣粉|虾米|米醋/.test(n)) return 'noodle';
    if (/油$/.test(n)) return 'seasoning';
    if (/肉|猪|牛|骨|鸡(?!蛋|精|粉)|鸭|虾仁|鱼/.test(n)) return 'meat';
    if (/一次性|打包|盒|袋|碗|勺|筷|纸|吸管|瓶/.test(n)) return 'pack';
    if (/调|盐|糖|油|醋|酱|椒|葱|姜|蒜|香菜|紫菜|虾米|虾皮|味精|鸡精|鸡粉|料|五香|孜然|菜/.test(n)) return 'seasoning';
    return 'other';
  }

  // ---------- 「今天一共收了多少」 ----------

  /** 一笔收进来的钱是多少：卖货、盘点、另外多收的 */
  function inFen(r) {
    if (r.type === 'sale') return (r.qty || 0) * (r.priceFen || 0);
    if (r.type === 'stock') return stockSold(r) * (r.priceFen || 0);
    return r.type === 'extra' ? (r.amountFen || 0) : 0;
  }
  function stampOf(r) { return Math.max(r.ts || 0, r.changedTs || 0); }
  /** 这一天登记的「一共收了」（两部手机各登记过的，用最后改的那个）；没登记过返回 null */
  function dayTotal(records, date) {
    var hit = null;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || r.type !== 'extra' || !r.total || r.date !== date) continue;
      if (!hit || stampOf(r) >= stampOf(hit)) hit = r;
    }
    return hit;
  }
  /**
   * 某一笔卖货是不是已经包在「一共收了」里面。
   *   登记总数之前点的、补记的、收摊以后才想起来补点的 → 包在里面，不再加一遍
   *   登记完又接着卖的 → 没包在里面，往上加
   *   登记总数以后才记的「另外多收的」→ 也往上加（总数以后又改过，就当新的总数都算进去了）
   */
  function inTotal(T, r, trips) {
    if (r.type === 'extra') return (r.ts || 0) <= stampOf(T);
    if (T.noTime || r.noTime) return true;
    var at = T.at || T.ts || 0;
    if ((r.at || r.ts || 0) <= at) return true;
    var t = r.trip && trips && trips[r.trip];
    return !!(t && t.endTs && t.endTs <= at);
  }

  /** 忙完了坐下来一口气连点的（10 秒内接着点、连着 8 下以上）：钟点是点的时候的，不是卖的时候的，算「几点最忙」时不要 */
  function burstTaps(records) {
    var out = {}, run = [], list = records.filter(function (r) { return r.type === 'sale' && !r.deleted && !r.noTime && r.ts; })
      .sort(function (a, b) { return a.ts - b.ts; });
    function flush() { if (run.length >= 8) run.forEach(function (r) { out[r.id] = 1; }); run = []; }
    list.forEach(function (r) { if (run.length && r.ts - run[run.length - 1].ts > 10000) flush(); run.push(r); });
    flush();
    return out;
  }
  /** 隔天才补记的营业额：说不清是哪个时段的（v22 里不选就都算成早市），比时段、比地点时按那天点的多少分 */
  function looseExtra(r) {
    return r.type === 'extra' && !r.total && !!r.noTime && !r.trip && !r.via && r.ts > 0 && localDate(r.ts) > r.date;
  }

  /**
   * 登记过「一共收了」的日子：总数和已经点的之间差的那部分，换成几笔“差额”，按各时段、各趟点的多少分下去。
   * 这样后面的汇总、看板都不用管有没有登记过总数，加起来正好等于总数，不会重复算。
   * 隔天补记的营业额（looseExtra）也一样按那天点的分到各时段；别的日子原样返回。
   */
  function spreadTotals(records, settings, now) {
    var tot = null, i, r;
    for (i = 0; i < records.length; i++) {
      r = records[i];
      if (!r.deleted && r.type === 'extra' && r.date && (r.total || looseExtra(r)) && !(tot && tot[r.date])) {
        tot = tot || {}; tot[r.date] = { T: dayTotal(records, r.date), items: [], trips: {}, list: [], loose: 0 };
      }
    }
    if (!tot) return records;
    var out = [];
    records.forEach(function (x) {
      var d = !x.deleted && x.date && tot[x.date];
      if (d) {
        if (x.type === 'extra' && x.total) return;
        if (looseExtra(x)) { d.items.push(x); return; }
        if (x.type === 'trip') { d.trips[x.id] = x; d.list.push(x); }
        else if (x.type === 'sale' || x.type === 'stock' || x.type === 'extra') d.items.push(x);
      }
      out.push(x);
    });
    Object.keys(tot).forEach(function (date) {
      var d = tot[date], T = d.T, w = {}, keys = [], sum = 0, have = 0;
      function weigh(session, trip, v) {
        if (!(v > 0)) return;
        var k = session + '|' + trip;
        if (!w[k]) { w[k] = { session: session, trip: trip, v: 0 }; keys.push(k); }
        w[k].v += v; sum += v;
      }
      d.items.forEach(function (x) {
        var inT = T && inTotal(T, x, d.trips);
        if (looseExtra(x)) { if (!inT) d.loose += x.amountFen; return; }     // 包在总数里的不用管，差额自然会带上它
        if (T && !inT) return;
        if (T) have += inFen(x);
        weigh(PERIOD_NAMES[x.session] ? x.session : 'pm', x.trip || '', inFen(x));
      });
      var diff = (T ? (T.amountFen || 0) - have : 0) + d.loose, S = T || { id: 'loose', ts: 0 };
      if (!sum) d.list.forEach(function (t) {      // 一份都没点过：按每一趟在各时段摆了多久来分
        var pm = periodMinutes(t.startTs, t.endTs || now, settings && settings.periods);
        PERIOD_KEYS.forEach(function (k) { weigh(k, t.id, pm[k]); });
      });
      if (!keys.length) { w.x = { session: PERIOD_NAMES[S.session] ? S.session : 'pm', trip: d.list[0] ? d.list[0].id : '', v: 1 }; keys = ['x']; sum = 1; }
      var left = diff;
      keys.forEach(function (k, n) {
        var part = n === keys.length - 1 ? left : Math.round(diff * w[k].v / sum);
        left -= part;
        if (part || (T && !have)) out.push({ type: 'extra', id: S.id, date: date, ts: S.ts, session: w[k].session, trip: w[k].trip, amountFen: part, noTime: true, spread: true });
      });
    });
    return out;
  }

  // ---------- 汇总某一天 ----------

  /**
   * 把某一天的流水汇总成数字。
   * records：所有流水（已删除的会被跳过）
   * settings：当前设置
   * opts.now：现在几点（还没收摊的那趟算到现在）
   */
  function summarizeDay(records, date, settings, opts) {
    opts = opts || {};
    var s = {
      date: date,
      revenueFen: 0,      // 营收：登记过「一共收了」就按总数，否则是点的、盘点的加起来
      tapFen: 0,          // 其中一笔一笔点的、盘点的有多少
      total: null,        // 当天登记的「一共收了」那一条
      purchaseFen: 0,     // 当天买材料花的
      oneTimeFen: 0,      // 当天买工具大件花的（摊车、锅、桌椅…）
      fixedFen: 0,        // 旧版的固定开销
      mainBowls: 0,       // 主打商品卖了几碗（所有规格合计）
      totalItems: 0,      // 总共卖了几份（所有商品）
      sessions: {},       // 出了哪几场 { am: {revenueFen, fixedFen}, pm: … }
      bySku: {},          // 每个规格卖了几份
      byProduct: {},      // 每个商品卖了几份（所有规格合计）
      goal: null,         // 今天单独设的目标（没设就用每天的目标）
      hours: null,        // 这天一共摆了几个小时（各场加起来）
      hoursBy: {}         // 每场几个小时 { am: 3.5, pm: 4 }；旧版只记了全天的放在 day
    };
    var mainProductId = findProductIdOfSku(settings, settings.mainSkuId);
    var sessionFixedSnap = {};
    var hoursPick = {};
    var trips = [];

    function sess(k) {
      if (!s.sessions[k]) s.sessions[k] = { revenueFen: 0, fixedFen: 0 };
      return s.sessions[k];
    }
    function addItems(r, qty) {
      var rev = qty * r.priceFen;
      s.revenueFen += rev;
      s.tapFen += rev;
      s.totalItems += qty;
      if (r.productId === mainProductId) s.mainBowls += qty;
      var key = r.skuId;
      if (!s.bySku[key]) s.bySku[key] = { name: r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''), qty: 0, revenueFen: 0 };
      s.bySku[key].qty += qty;
      s.bySku[key].revenueFen += rev;
      if (!s.byProduct[r.productId]) s.byProduct[r.productId] = { name: r.productName, qty: 0, revenueFen: 0 };
      s.byProduct[r.productId].qty += qty;
      s.byProduct[r.productId].revenueFen += rev;
      sess(r.session).revenueFen += rev;
    }

    s.total = dayTotal(records, date);
    var rs = [], i;
    for (i = 0; i < records.length; i++) if (!records[i].deleted && records[i].date === date) rs.push(records[i]);
    rs = spreadTotals(rs, settings, opts.now);
    for (i = 0; i < rs.length; i++) {
      var r = rs[i];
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
        s.goal = { type: r.goalType, revenueFen: r.revenueFen || r.profitFen || 0, bowls: r.bowls || 0 }; // 后记的覆盖先记的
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

    Object.keys(s.sessions).forEach(function (k) {
      var f = sessionFixedSnap[k] !== undefined ? sessionFixedSnap[k] : sessionFixedFen(settings.fixed && settings.fixed[k]);
      s.sessions[k].fixedFen = f;
      s.fixedFen += f;
    });

    s.cashFen = s.revenueFen - s.purchaseFen - s.fixedFen;         // 收进来的 − 买材料花出去的（实打实的钱，不估）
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

  // ---------- 今天的目标 ----------

  /** 目标：收多少钱（revenue），或者主打商品卖多少（bowls）。以前设过的「赚多少钱」当成收多少钱 */
  function goalOf(g) {
    g = g || {};
    if (g.type === 'bowls') return g.bowls > 0 ? { type: 'bowls', bowls: g.bowls } : null;
    var fen = g.revenueFen || g.profitFen || 0;
    return fen > 0 ? { type: 'revenue', revenueFen: fen } : null;
  }
  /** 今天的目标完成多少：{ type, target / targetFen, ratio, reached, gapFen / bowlsLeft, todayOnly }；没设返回 null */
  function progress(day, settings) {
    var own = goalOf(day.goal), g = own || goalOf(settings.goal);
    if (!g) return null;
    var goal;
    if (g.type === 'bowls') {
      var left = Math.max(0, g.bowls - day.mainBowls);
      goal = { type: 'bowls', target: g.bowls, done: day.mainBowls, bowlsLeft: left, reached: left === 0, ratio: clamp01(day.mainBowls / g.bowls) };
    } else {
      var gap = g.revenueFen - day.revenueFen, main = findSku(settings, settings.mainSkuId);
      goal = { type: 'revenue', targetFen: g.revenueFen, gapFen: gap, reached: gap <= 0,
               bowlsLeft: gap <= 0 ? 0 : ceilDiv(gap, main ? main.sku.priceFen : 0),
               ratio: clamp01(day.revenueFen / g.revenueFen) };
    }
    goal.todayOnly = !!own;
    return goal;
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
   * 汇总一段时间：每天一行 + 合计 + 各时段的营收。
   */
  function summarizeRange(records, settings, from, to, now) {
    var byDate = {};
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.deleted || !r.date || r.date < from || r.date > to) continue;
      if (r.type === 'goal' || r.type === 'life' || r.type === 'rest') continue;   // 生活账、没出摊的标记不算进摆摊的钱
      (byDate[r.date] = byDate[r.date] || []).push(r);
    }
    var t = { revenueFen: 0, purchaseFen: 0, fixedFen: 0, oneTimeFen: 0, cashFen: 0,
              operatingDays: 0, mainBowls: 0, totalItems: 0, hours: 0, hoursRevenueFen: 0 };
    var sess = {};
    PERIOD_KEYS.forEach(function (k) { sess[k] = { count: 0, revenueFen: 0 }; });
    var days = Object.keys(byDate).sort().reverse().map(function (date) {
      var d = summarizeDay(byDate[date], date, settings, { now: now });
      t.revenueFen += d.revenueFen; t.purchaseFen += d.purchaseFen; t.fixedFen += d.fixedFen;
      t.oneTimeFen += d.oneTimeFen; t.cashFen += d.cashFen;
      t.mainBowls += d.mainBowls; t.totalItems += d.totalItems;
      if (d.operated) t.operatingDays++;
      if (d.hours > 0) { t.hours += d.hours; t.hoursRevenueFen += d.revenueFen; }
      Object.keys(d.sessions).forEach(function (k) {
        var x = d.sessions[k];
        if (!sess[k]) return;
        sess[k].count++;
        sess[k].revenueFen += x.revenueFen;
      });
      return d;
    });
    t.avgRevenueFen = t.operatingDays ? Math.round(t.revenueFen / t.operatingDays) : 0;
    t.avgBowls = t.operatingDays ? Math.round(t.mainBowls * 10 / t.operatingDays) / 10 : 0;
    t.hourlyFen = t.hours > 0 ? Math.round(t.hoursRevenueFen / t.hours) : null;   // 平均每小时收多少
    PERIOD_KEYS.forEach(function (k) {
      var x = sess[k];
      x.avgRevenueFen = x.count ? Math.round(x.revenueFen / x.count) : 0;
    });
    return { from: from, to: to, days: days, totals: t, sessions: sess };
  }

  /**
   * 回本进度（从开张到今天），都是实打实的钱：
   *   投进去的 = 开张投入 + 买工具大件（settings.equipSame = true 表示这两个说的是同一批东西，只算大的那个）
   *   已经收回 = 收进来的 − 买材料花的
   *   还要几天 = 还差的 ÷ 平均每天剩多少（说过成本占几成：最近 14 个出摊日大概赚的；没说过：从开张到现在平均每个出摊日剩的）
   */
  function payback(records, settings, today, now) {
    var all = summarizeRange(records, settings, '0000-00-00', today, now);
    var eq = settings.equipmentFen || 0, one = all.totals.oneTimeFen;
    var invest = settings.equipSame ? Math.max(eq, one) : eq + one;
    var earned = all.totals.cashFen;
    var left = invest - earned;
    var recent = all.days.filter(function (d) { return Object.keys(d.sessions).length; }).slice(0, 14);
    var sum = 0, byPct = costPct(settings) !== null, days = all.totals.operatingDays;
    recent.forEach(function (d) { sum += estProfit(d.revenueFen, settings) || 0; });
    // 材料常常是隔几天买一次，没说过成本占几成时，按从开张到现在平均每个出摊日剩多少算
    var avg = byPct ? (recent.length ? Math.round(sum / recent.length) : 0) : (days ? Math.round(earned / days) : 0);
    var daysLeft = left > 0 && avg > 0 ? ceilDiv(left, avg) : null;
    // 再按最近 30 天的出摊率换算成日历上的天数（下雨、车坏不出摊的日子也算进去）；记录少于 7 天不算
    var att = attendance(records, settings, today, 30), calDaysLeft = null;
    if (daysLeft && att.recorded >= 7 && att.rate > 0) calDaysLeft = Math.max(daysLeft, Math.round(daysLeft / att.rate));
    return {
      investFen: invest, equipmentFen: eq, oneTimeFen: one, same: !!settings.equipSame, byPct: byPct,
      revenueFen: all.totals.revenueFen, purchaseFen: all.totals.purchaseFen + all.totals.fixedFen,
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
   * 没在出摊时，现在记的账算哪一天：
   * 晚市收摊后过了零点才坐下来记账的，到早市开始之前都还算前一天（前一天出过摊才这样）。
   */
  function bizDateAt(records, now, periods) {
    var td = localDate(now);
    if ((now - dayStartTs(now)) / 60000 >= periodBounds(periods).am) return td;
    var y = dateMinus(td, 1);
    return tripsOn(records, y).length && !tripsOn(records, td).length ? y : td;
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
    var R = summarizeRange(records, settings, from, today);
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
  /** 跟某个人的每一笔借还，从早到晚。left：记完这一笔还差多少。
   *  out 我借给 TA 的、TA 还的；in 我借 TA 的、我还的。up 借的几笔几天多少钱，down 还的 */
  function loanBook(records, who) {
    function side() { return { upN: 0, upFen: 0, upDays: 0, downN: 0, downFen: 0, leftFen: 0 }; }
    var o = { list: [], out: side(), in: side() }, seen = {};
    records.filter(function (r) { return !r.deleted && r.type === 'life' && isLoan(r) && (String(r.who || '').trim() || '没写名字') === who; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ts || 0) - (b.ts || 0); })
      .forEach(function (r) {
        var k = r.cat === 'lend' || r.cat === 'collect' ? 'out' : 'in', s = o[k], up = r.cat === 'lend' || r.cat === 'borrow', f = r.amountFen || 0;
        if (up) { s.upN++; s.upFen += f; if (!seen[k + r.date]) { seen[k + r.date] = 1; s.upDays++; } } else { s.downN++; s.downFen += f; }
        s.leftFen = Math.max(0, s.upFen - s.downFen);
        o.list.push({ r: r, side: k, up: up, leftFen: s.leftFen });
      });
    return o;
  }


  // =====================================================
  //  看板：怎么摆收得多（时段、地点、星期几、高峰、卖什么、没出摊），都按营收比
  // =====================================================
  var PERIOD_NAMES = { am: '早市', noon: '午市', pm: '晚市' };
  var WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var BOARD_MIN = 3;        // 时段、地点：少于 3 趟（场）不比较
  var BOARD_MIN_DAYS = 2;   // 星期几：少于 2 个出摊日不比较

  /** 一段时间的经营概况（也用来算“上一段同样长的时间”做对比） */
  function boardOverview(records, settings, from, to, now) {
    var R = summarizeRange(records, settings, from, to, now);
    var t = R.totals, rest = restDays(records, from, to);
    var days = t.operatingDays, recorded = days + rest.count;
    return {
      from: from, to: to, R: R, rest: rest,
      days: days, restDays: rest.count,
      rate: recorded ? days / recorded : null,
      avgBowls: days ? t.mainBowls / days : null,
      avgRevenueFen: days ? Math.round(t.revenueFen / days) : null,
      hourlyFen: t.hours >= 0.5 ? Math.round(t.hoursRevenueFen / t.hours) : null
    };
  }

  /** 比两个数：返回 (a − b) ÷ b；b 不是正数就不比 */
  function relDiff(a, b) { return a !== null && b !== null && b > 0 ? (a - b) / b : null; }
  function pct(x) { return Math.round(Math.abs(x) * 100) + '%'; }

  /**
   * 看板要的全部数。
   * 一“场” = 某天的某个时段（早市 / 午市 / 晚市）；一“趟” = 点了开始出摊到收摊。
   * 每小时的数只用点过「开始出摊 / 收摊」的新数据；旧日子没有时间，不按 0 算，直接不算进去。
   */
  function boardData(records, settings, from, to, now) {
    var mainF = findSku(settings, settings.mainSkuId), mainPid = mainF ? mainF.product.id : null;
    var raw = records;
    records = spreadTotals(raw.filter(function (r) { return !r.deleted && r.date && r.date >= from && r.date <= to; }), settings, now);
    var ov = boardOverview(raw, settings, from, to, now);

    var segs = {}, trips = {}, tripList = [], skuQty = {}, prodQty = {}, hourBowls = [], hourDays = [], timedDates = {};
    for (var h = 0; h < 24; h++) { hourBowls.push(0); hourDays.push({}); }
    function seg(date, k) {
      var key = date + '|' + k;
      return segs[key] || (segs[key] = { date: date, period: k, bowls: 0, revenueFen: 0, minutes: 0 });
    }
    var i, r;
    for (i = 0; i < records.length; i++) {
      r = records[i];
      if (r.deleted || r.type !== 'trip' || !r.date || r.date < from || r.date > to || !(r.startTs > 0)) continue;
      var tm = tripMinutes(r, now);
      trips[r.id] = { trip: r, bowls: 0, revenueFen: 0, minutes: tm };
      tripList.push(trips[r.id]);
      timedDates[r.date] = true;
      var pm = periodMinutes(r.startTs, r.endTs || now, settings.periods);
      PERIOD_KEYS.forEach(function (k) { if (pm[k] > 0) seg(r.date, k).minutes += pm[k]; });
      // 这一趟摆过哪几个整点（算“平均每天这个钟点卖几碗”时，分母只数摆着的日子）
      var end = r.endTs || now;
      for (var t = r.startTs; t < end; t += 3600000) hourDays[new Date(t).getHours()][r.date] = true;
      if (end > r.startTs) hourDays[new Date(end - 1).getHours()][r.date] = true;
    }
    var burst = burstTaps(records);
    for (i = 0; i < records.length; i++) {
      r = records[i];
      if (r.deleted || !r.date || r.date < from || r.date > to) continue;
      if (r.type !== 'sale' && r.type !== 'stock' && r.type !== 'extra') continue;
      var k = PERIOD_NAMES[r.session] ? r.session : 'pm';
      var qty = r.type === 'sale' ? r.qty : (r.type === 'stock' ? stockSold(r) : 0);
      var rev = r.type === 'extra' ? r.amountFen : qty * r.priceFen;
      var isMain = r.type !== 'extra' && r.productId === mainPid;
      var sg = seg(r.date, k);
      sg.revenueFen += rev; if (isMain) sg.bowls += qty;
      var tr = r.trip && trips[r.trip];
      if (tr) { tr.revenueFen += rev; if (isMain) tr.bowls += qty; }
      if (qty > 0) {
        skuQty[r.skuId] = (skuQty[r.skuId] || 0) + qty;
        prodQty[r.productId] = (prodQty[r.productId] || 0) + qty;
      }
      // 高峰：只看出摊时按 +1 实时记的（补记的没有准确钟点）
      if (r.type === 'sale' && isMain && r.trip && !r.noTime && !burst[r.id]) hourBowls[new Date(r.at || r.ts).getHours()] += qty;
    }

    // ---- 时段对比 ----
    var periods = {};
    PERIOD_KEYS.forEach(function (k) { periods[k] = { key: k, name: PERIOD_NAMES[k], n: 0, nTimed: 0, bowls: 0, revenueFen: 0, tBowls: 0, tRevenueFen: 0, minutes: 0 }; });
    Object.keys(segs).forEach(function (key) {
      var sg = segs[key], p = periods[sg.period];
      if (!(sg.revenueFen > 0 || sg.minutes >= 30)) return;   // 只是路过分界几分钟、没卖东西的，不算一场
      p.n++; p.bowls += sg.bowls; p.revenueFen += sg.revenueFen;
      if (sg.minutes > 0) { p.nTimed++; p.tBowls += sg.bowls; p.tRevenueFen += sg.revenueFen; p.minutes += sg.minutes; }
    });
    PERIOD_KEYS.forEach(function (k) {
      var p = periods[k];
      p.ok = p.n >= BOARD_MIN; p.need = Math.max(0, BOARD_MIN - p.n);
      p.avgBowls = p.n ? p.bowls / p.n : null;
      p.avgRevenueFen = p.n ? Math.round(p.revenueFen / p.n) : null;
      p.hourOk = p.nTimed >= BOARD_MIN && p.minutes > 0;
      p.bowlsPerHour = p.hourOk ? p.tBowls / (p.minutes / 60) : null;
      p.perHourFen = p.hourOk ? Math.round(p.tRevenueFen / (p.minutes / 60)) : null;
    });

    // ---- 地点对比 ----
    var placeMap = {}, places = [];
    tripList.forEach(function (x) {
      var t = x.trip, all = settings.places || [];
      var cur = all.filter(function (p) { return p.id === t.placeId; })[0];
      // 地点删了又按同一个名字加回来：老的那些趟并到现在这个地点里，不分成两行
      if (!cur && t.placeName) cur = all.filter(function (p) { return p.name === t.placeName; })[0];
      var id = cur ? cur.id : (t.placeId || (t.placeName ? 'n:' + t.placeName : ''));
      var pl = placeMap[id] || (placeMap[id] = { id: id, name: cur ? cur.name : (t.placeName || '未填'), n: 0, bowls: 0, revenueFen: 0, minutes: 0, last: '' });
      pl.n++; pl.bowls += x.bowls; pl.revenueFen += x.revenueFen; pl.minutes += x.minutes;
      if (t.date > pl.last) pl.last = t.date;
    });
    Object.keys(placeMap).forEach(function (id) {
      var pl = placeMap[id];
      pl.ok = pl.n >= BOARD_MIN; pl.need = Math.max(0, BOARD_MIN - pl.n);
      pl.avgBowls = pl.bowls / pl.n;
      pl.perHourFen = pl.minutes > 0 ? Math.round(pl.revenueFen / (pl.minutes / 60)) : null;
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
    for (var w = 0; w < 7; w++) week.push({ day: w, name: WEEK_NAMES[w], n: 0, bowls: 0, revenueFen: 0 });
    ov.R.days.forEach(function (d) {
      if (!d.operated) return;
      var p = d.date.split('-'), x = week[new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay()];
      x.n++; x.bowls += d.mainBowls; x.revenueFen += d.revenueFen;
    });
    week.forEach(function (x) {
      x.ok = x.n >= BOARD_MIN_DAYS;
      x.avgBowls = x.n ? x.bowls / x.n : null;
      x.avgRevenueFen = x.n ? Math.round(x.revenueFen / x.n) : null;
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
      lostFen: ov.restDays && ov.avgRevenueFen > 0 ? ov.restDays * ov.avgRevenueFen : 0 };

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
    if (hourly) pair(plist, function (p) { return p.perHourFen; }, function (p) { return p.hourOk; },
      function (a, b, d) { return a.name + '每小时比' + b.name + '多收 ' + pct(d); });
    else pair(plist, function (p) { return p.avgRevenueFen; }, function (p) { return p.ok; },
      function (a, b, d) { return a.name + '平均每场比' + b.name + '多收 ' + pct(d); });
    pair(places, function (p) { return p.perHourFen; }, function (p) { return p.ok; },
      function (a, b, d) { return '在' + a.name + '每小时比' + b.name + '多收 ' + pct(d); });
    var wk = week.filter(function (x) { return x.ok; });
    if (wk.length >= 2 && ov.avgRevenueFen > 0) {
      wk.sort(function (a, b) { return b.avgRevenueFen - a.avgRevenueFen; });
      var dw = relDiff(wk[0].avgRevenueFen, ov.avgRevenueFen);
      if (dw !== null && dw >= 0.1) found.push({ diff: dw, text: wk[0].name + '收得最多，平均一天 ¥' + Math.round(wk[0].avgRevenueFen / 100) });
    }
    found.sort(function (a, b) { return b.diff - a.diff; });

    return {
      from: from, to: to, overview: ov, periods: periods, places: places, peak: peak, week: week,
      items: items, rest: restInfo, findings: found.slice(0, 3).map(function (x) { return x.text; })
    };
  }

  // =====================================================
  //  查账：把看着不对劲的地方挑出来（只挑，不改；小管家照着跟家里人核对）
  // =====================================================
  /** 返回 [{ kind, text, ids }]，text 是大白话，ids 是有关的记录 */
  function audit(records, settings, today, now) {
    var out = [], live = records.filter(function (r) { return !r.deleted && r.date; });
    function md(d) { return Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日'; }
    function y(f) { return '¥' + fmt(f); }
    function push(kind, text, ids) { out.push({ kind: kind, text: text, ids: ids || [] }); }
    function gapDays(a, b) { return Math.round(Math.abs(tsAt(a, '12:00') - tsAt(b, '12:00')) / 86400000); }

    // 1. 买的东西像是记重了：名字一样、14 天内，金额一样；或者一笔正好约等于另外两笔加起来
    var buys = live.filter(function (r) { return r.type === 'purchase'; }), byName = {};
    buys.forEach(function (r) { var k = (r.note || r.category || '').replace(/\s+/g, ''); (byName[k] = byName[k] || []).push(r); });
    Object.keys(byName).forEach(function (k) {
      var g = byName[k], used = {};
      for (var a = 0; a < g.length; a++) for (var b = a + 1; b < g.length; b++) {
        if (g[a].amountFen === g[b].amountFen && gapDays(g[a].date, g[b].date) <= 3 && !used[g[b].id]) {
          used[g[b].id] = 1;
          push('dup', '「' + k + '」' + y(g[a].amountFen) + ' 记了两次：' + md(g[a].date) + ' 和 ' + md(g[b].date) + '，可能是同一笔', [g[a].id, g[b].id]);
        }
      }
      if (g.length >= 3) g.forEach(function (x) {
        var rest = g.filter(function (q) { return q !== x && gapDays(q.date, x.date) <= 14; });
        for (var i = 0; i < rest.length; i++) for (var j = i + 1; j < rest.length; j++) {
          var sum = rest[i].amountFen + rest[j].amountFen;
          if (Math.abs(sum - x.amountFen) <= 100) {
            push('dup', '「' + k + '」' + md(x.date) + ' 的 ' + y(x.amountFen) + '，差不多正好等于 ' + md(rest[i].date) + ' ' + y(rest[i].amountFen) + ' + ' + md(rest[j].date) + ' ' + y(rest[j].amountFen) + '，可能是同一批东西又记了一遍总数', [x.id, rest[i].id, rest[j].id]);
          }
        }
      });
    });

    // 2. 一样一样点过，又补记了营业额：两个加在一起算，补记的要是当天总数就重复了
    var days = {};
    live.forEach(function (r) {
      if (r.type !== 'sale' && r.type !== 'extra' && r.type !== 'stock') return;
      var d = days[r.date] || (days[r.date] = { tap: 0, more: 0, ids: [], total: null });
      if (r.type === 'extra' && r.total) return;
      if (r.type === 'extra') { d.more += r.amountFen; d.ids.push(r.id); } else d.tap += inFen(r);
    });
    Object.keys(days).sort().forEach(function (date) {
      var d = days[date], T = dayTotal(live, date);
      if (T) {
        if (T.amountFen < d.tap) push('less', md(date) + ' 登记一共收了 ' + y(T.amountFen) + '，可一碗一碗点的已经有 ' + y(d.tap) + '，可能漏了现金或者点多了', [T.id]);
      } else if (d.more > 0 && d.tap > 0) {
        push('both', md(date) + ' 点的加起来 ' + y(d.tap) + '，又补记了营业额 ' + y(d.more) + '，现在加在一起算 ' + y(d.tap + d.more) + '。' +
          (d.more > d.tap ? '补记的比点的还多，要是它就是当天一共收的，那就重复算了' : '补记的比点的少，看着像另外多收的（忘了点的、现金），跟家里人核对一下'), d.ids);
      }
    });

    // 3. 出摊时间不像真的：摆了 10 小时以上，或者中间 4 小时以上一笔都没有（开始点早了、收摊点晚了、两趟连成了一趟）
    live.filter(function (r) { return r.type === 'trip' && r.startTs > 0 && r.endTs; }).forEach(function (t) {
      var min = tripMinutes(t, now), marks = [t.startTs], big = null;
      live.forEach(function (r) { if (r.trip === t.id && r.type === 'sale' && !r.noTime) { var x = r.at || r.ts; if (x > t.startTs && x < t.endTs) marks.push(x); } });
      marks.push(t.endTs);
      marks.sort(function (a, b) { return a - b; });
      for (var i = 1; i < marks.length; i++) if (!big || marks[i] - marks[i - 1] > big[1] - big[0]) big = [marks[i - 1], marks[i]];
      // 最后一笔以后又过了 2 个半小时才收摊：多半是忘了点收摊
      var tail = marks.length > 2 ? [marks[marks.length - 2], marks[marks.length - 1]] : null;
      if (min <= 600 && big[1] - big[0] <= 4 * 3600000 && tail && tail[1] - tail[0] > 2.5 * 3600000) big = tail;
      if (min > 600 || big[1] - big[0] > 4 * 3600000 || big === tail) push('trip', md(t.date) + ' 那趟记的是 ' + hhmm(t.startTs) + ' 到 ' + hhmm(t.endTs) + '，一共 ' + durText(min) + '，其中 ' + hhmm(big[0]) + ' 到 ' + hhmm(big[1]) + ' 一笔都没有，出摊或收摊可能点得不对', [t.id]);
    });

    // 4. 大钱记成了材料
    buys.filter(function (r) { return !r.oneTime && r.amountFen >= 30000 && !/一次性/.test(r.note || ''); }).forEach(function (r) {
      push('big', md(r.date) + ' 「' + (r.note || r.category) + '」' + y(r.amountFen) + ' 算的是材料，要是能用很久（或者里面有押金），可以改成工具大件', [r.id]);
    });

    // 5. 卖肉的，可是没见买过肉
    var mainF = findSku(settings, settings.mainSkuId), nDays = Object.keys(days).length;
    if (mainF && /肉/.test(mainF.product.name) && nDays >= 3 && !buys.some(function (r) {
      return r.category === 'meat' || (/肉|猪|牛/.test(r.note || '') && !/粉|刮|刀|工具/.test(r.note || ''));
    })) push('meat', '出摊 ' + nDays + ' 天了，账本里一笔买肉的都没有，成本会看不准');

    // 6. 开张投入和工具大件可能是同一批
    var one = buys.reduce(function (s, r) { return s + (r.oneTime ? r.amountFen : 0); }, 0);
    if (settings.equipmentFen > 0 && one > 0 && settings.equipSame === undefined) {
      push('equip', '「店铺」里填的开张投入 ' + y(settings.equipmentFen) + '，另外一笔一笔记的工具大件有 ' + y(one) + '，回本时两个加起来算。要是同一批东西就算了两遍');
    }

    // 7. 货架上有、最近 14 天没记过卖出的
    if (nDays >= 3) {
      var from = dateMinus(today, 13), sold = {};
      live.forEach(function (r) { if ((r.type === 'sale' || r.type === 'stock') && r.date >= from) sold[r.productId] = 1; });
      var none = (settings.products || []).filter(function (p) { return !sold[p.id]; }).map(function (p) { return p.name; });
      if (none.length && Object.keys(sold).length) push('idle', '最近 14 天没记过卖出：' + none.join('、') + '。是没卖，还是忘了点');
    }
    return out;
  }

  var Calc = {
    toFen: toFen, fmt: fmt, ceilDiv: ceilDiv,
    costPct: costPct, estProfit: estProfit, isTool: isTool, guessCat: guessCat,
    inFen: inFen, dayTotal: dayTotal, inTotal: inTotal, spreadTotals: spreadTotals, goalOf: goalOf, bizDateAt: bizDateAt, audit: audit,
    sessionFixedFen: sessionFixedFen, summarizeDay: summarizeDay, progress: progress,
    findSku: findSku, skuLabel: skuLabel, dateMinus: dateMinus,
    rangeOf: rangeOf, summarizeRange: summarizeRange, payback: payback,
    shiftMonth: shiftMonth, monthCells: monthCells,
    evalAmount: evalAmount, isLoan: isLoan, summarizeLife: summarizeLife, summarizeLifeYear: summarizeLifeYear, loanSummary: loanSummary, loanBook: loanBook,
    PERIOD_KEYS: PERIOD_KEYS, DEFAULT_PERIODS: DEFAULT_PERIODS, REST_REASONS: REST_REASONS,
    hm: hm, validPeriods: validPeriods, periodOf: periodOf, periodMinutes: periodMinutes, tripMinutes: tripMinutes, durText: durText,
    localDate: localDate, hhmm: hhmm, tsAt: tsAt, openTrip: openTrip, tripsOn: tripsOn, isStaleTrip: isStaleTrip,
    lastTripTs: lastTripTs, tripAt: tripAt, restDays: restDays, attendance: attendance, stockSold: stockSold,
    PERIOD_NAMES: PERIOD_NAMES, WEEK_NAMES: WEEK_NAMES, BOARD_MIN: BOARD_MIN, boardOverview: boardOverview, boardData: boardData, relDiff: relDiff
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Calc; // 给测试用
  else root.Calc = Calc;                                                     // 给网页用
})(this);
