/*
 * ledger.js —— 账本页：总账、日历（每天赚了多少）/柱状图、早晚市对比、回本进度
 * 点日历上的某一天 → 弹出当天的经营明细。
 * 算数交给 calc.js（summarizeRange / payback / monthCells），这里只管显示。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App;
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic, tip = A.tip;

  var RANGES = [['week', '本周'], ['month', '本月'], ['lastMonth', '上月'], ['year', '全年'], ['all', '全部']];
  var WEEK = '日一二三四五六';
  var COLOR_UP = '#c8302a', COLOR_DOWN = '#2f8f4e';   // 红赚绿亏（国内习惯）；正负也靠柱子朝上/朝下、数字的 +/- 区分
  var state = { range: 'week', view: 'cal', month: null, book: 'biz', year: null, ysel: null, dn: 7 };

  function dateLabel(date) {
    var p = date.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Number(p[1]) + '月' + Number(p[2]) + '日 周' + WEEK.charAt(d.getDay());
  }
  function signCls(fen) { return fen >= 0 ? 'up' : 'down'; }
  function signed(fen) { return (fen > 0 ? '+' : '') + yuan(fen); }
  // 日历格子里的小数字：+881 / -668 / 1.2万
  function short(fen) {
    var v = fen / 100, a = Math.abs(v);
    var t = a >= 10000 ? (a / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(Math.round(a));
    return (v > 0 ? '+' : v < 0 ? '-' : '') + t;
  }
  function operated(d) { return d.operated || d.purchaseFen > 0; }
  var St = window.Stall;
  var PNAME = { am: '早市', noon: '午市', pm: '晚市' }, PICON = { am: 'sunrise', noon: 'sun', pm: 'moon' };

  // =====================================================
  function render() {
    var st = A.settings(), ci = A.costInfo(), td = A.today();
    var recs = S.get().records;
    if (!state.month) state.month = td.slice(0, 7);
    if (!state.year) state.year = td.slice(0, 4);
    var rg = C.rangeOf(state.range === 'year' ? state.year : state.range, td);
    var R = C.summarizeRange(recs, st, rg.from, rg.to, ci.bySku, Date.now());
    var any = recs.some(function (r) { return !r.deleted && (r.type === 'sale' || r.type === 'extra' || r.type === 'stock' || r.type === 'purchase' || r.type === 'trip' || r.type === 'rest'); });
    // 顶栏标题右边：经营账本 / 生活账本
    var bookSeg = '<div class="mini-seg book-seg" role="tablist" aria-label="看哪个账本">' +
      [['biz', '经营账本'], ['life', '生活账本']].map(function (b) {
        return '<button data-book="' + b[0] + '" role="tab" aria-selected="' + (state.book === b[0]) + '"' + (state.book === b[0] ? ' class="on"' : '') + '>' + b[1] + '</button>';
      }).join('') + '</div>';
    var nag = '';
    if (A.needBackup()) {
      nag = '<button class="backup-nag" id="goBackup">' + ic('save', 20) +
        '<span>' + (A.daysSinceBackup() === null ? '账本还没备份过' : '已经 ' + A.daysSinceBackup() + ' 天没备份了') + '，点这里存一份</span></button>';
    }
    if (state.book === 'life') { window.Life.renderLedger($('page-ledger'), bookSeg, nag); return; }

    if (!any) {
      $('page-ledger').innerHTML = A.pageHead('账本', bookSeg, '<div class="head-sub head-empty">还没有记账</div>') +
        '<div class="pbody">' + nag + '<div class="card empty">' + A.mascot(88) + '<p>还没有记账。<br>去「今日」卖一碗点一下，这里就有了。</p></div>' +
        paybackCard(st, ci, td) + '</div>';
      return;
    }

    var head = '<div class="seg4" id="rangeSeg">' + RANGES.map(function (r) {
      return '<button data-r="' + r[0] + '"' + (state.range === r[0] ? ' class="on"' : '') + '>' + r[1] + '</button>';
    }).join('') + '</div>';
    if (state.range === 'year') {
      var fy = firstMonth().slice(0, 4);
      head += '<div class="cal-nav life-nav"><button data-by="-1"' + (state.year > fy ? '' : ' disabled') + ' aria-label="上一年">' + ic('down', 20) + '</button>' +
        '<b>' + state.year + '年</b><button data-by="1"' + (state.year < td.slice(0, 4) ? '' : ' disabled') + ' aria-label="下一年">' + ic('down', 20) + '</button></div>';
    }
    var rd = C.restDays(recs, rg.from, rg.to);
    head += summaryHead(R, rg);
    var html = nag + summaryCard(R, rd);
    html += state.range === 'year' ? yearCard(st, ci, td) : '<div class="card" id="calCard"></div>';
    // 早午晚市对比搬到了「看板」页
    html += paybackCard(st, ci, td);
    if (state.range !== 'year') html += detailList(st);

    $('page-ledger').innerHTML = A.pageHead('账本', bookSeg, head) + '<div class="pbody">' + html + '</div>';
    if (state.range !== 'year') renderCalCard(st, ci, td);
  }

  // ---------- 总账：红顶里是净赚（大字）+ 收入 / 日常支出 / 一次性；下面一张卡是经营利润、出摊、日均、时薪 ----------
  function summaryHead(R, rg) {
    var t = R.totals;
    var rname = state.range === 'year' ? state.year + '年' : RANGES.filter(function (r) { return r[0] === state.range; })[0][1];
    var span = state.range === 'all' ? '从开张到今天' : dateLabel(rg.from).replace(/ 周./, '') + ' — ' + dateLabel(rg.to).replace(/ 周./, '');
    var loss = t.netProfitFen < 0;
    var rule = '净赚 = 营业收入 − 日常支出 − 一次性支出。经营利润 = 营业收入 − 日常支出，不算摊车、广告这类一次性支出。';
    if (t.fixedFen) rule += '日常支出里有旧版的固定开销 ' + yuan(t.fixedFen) + '。';
    return A.heroBlock({ label: rname + (loss ? '净亏' : '净赚') + tip(rule), fen: t.netProfitFen, sub: span }) +
      A.statsBlock([
        ['营业收入', A.moneyB(t.revenueFen)],
        ['日常支出', A.moneyB(t.purchaseFen + t.fixedFen)],
        ['一次性', A.moneyB(t.oneTimeFen)]
      ]);
  }
  function summaryCard(R, rd) {
    var t = R.totals;
    return '<div class="card strip-card"><div class="strip">' +
      kv('经营利润', '<b class="' + signCls(t.realProfitFen) + '">' + yuan(t.realProfitFen) + '</b>') +
      kv('出摊', '<b>' + t.operatingDays + '<i class="u">天</i></b>', rd.count ? tip('另有 ' + rd.count + ' 天没出摊：' + Object.keys(rd.byReason).map(function (k) {
        return St.restText({ reason: k }) + ' ' + rd.byReason[k] + ' 天';
      }).join('，') + '。') : '') +
      kv('日均', '<b>' + t.avgBowls + '<i class="u">' + esc(A.mainUnit()) + '</i></b>') +
      kv('时薪', '<b>' + (t.hourlyFen === null || t.hours < 0.5 ? '—' : yuan(t.hourlyFen)) + '</b>',
        tip(t.hourlyFen === null || t.hours < 0.5 ? '在「今日」点「开始出摊」「收摊」，就自动算出摊时长和时薪。' : '按有出摊时长的 ' + t.hours + ' 小时算：经营利润 ÷ 小时数。出摊时长按每一趟的出摊、收摊时间算；以前手动填的小时数也算进去。')) +
      '</div></div>';
  }
  function kv(k, v, extra) {
    return '<div><span>' + k + (extra || '') + '</span>' + v + '</div>';
  }

  // ---------- 全年：12 个月的经营利润 ----------
  function yearCard(st, ci, td) {
    var y = state.year, recs = S.get().records, vals = [];
    for (var m = 1; m <= 12; m++) {
      var ym = y + '-' + (m < 10 ? '0' : '') + m, cells = C.monthCells(ym);
      vals.push(C.summarizeRange(recs, st, cells.from, cells.to, ci.bySku).totals.realProfitFen);
    }
    var sel = state.ysel == null ? (y === td.slice(0, 4) ? Number(td.slice(5, 7)) - 1 : 11) : state.ysel;
    return '<div class="card"><div class="card-title">每月经营利润' +
      tip('每个月“营业额 − 买东西花的钱”加起来，不含一次性支出。红色是赚，绿色是亏。点柱子看那个月是多少。') + '</div>' +
      window.Life.monthBars(vals, { sel: sel, kind: 'profit', attr: 'data-bbm' }) +
      '<div class="bm-cap"><span>' + (sel + 1) + '月 <b class="' + signCls(vals[sel]) + '">' + signed(vals[sel]) + '</b></span>' +
      '<button class="link-btn" data-bgo="' + y + '-' + (sel < 9 ? '0' : '') + (sel + 1) + '">看这个月的日历 ›</button></div></div>';
  }

  // ---------- 日历 / 柱状图（按月看） ----------
  function firstMonth() {
    var first = null;
    S.get().records.forEach(function (r) { if (!r.deleted && r.date && r.type !== 'life' && (!first || r.date < first)) first = r.date; });
    return first ? first.slice(0, 7) : A.today().slice(0, 7);
  }

  function renderCalCard(st, ci, td) {
    var ym = state.month, cells = C.monthCells(ym);
    var R = C.summarizeRange(S.get().records, st, cells.from, cells.to, ci.bySku, Date.now());
    var rest = C.restDays(S.get().records, cells.from, cells.to).byDate;
    var byDate = {};
    R.days.forEach(function (d) { byDate[d.date] = d; });
    var total = 0, maxUp = 0, maxDown = 0;
    R.days.forEach(function (d) {
      total += d.realProfitFen;
      if (d.realProfitFen > maxUp) maxUp = d.realProfitFen;
      if (-d.realProfitFen > maxDown) maxDown = -d.realProfitFen;
    });
    // 深浅分 4 档（亏的 2 档）：和这个月赚得最多的那天比
    function level(v) {
      if (v > 0) return ' l' + Math.max(1, Math.min(4, Math.ceil(v / maxUp * 4)));
      if (v < 0) return -v > maxDown / 2 ? ' l2' : ' l1';
      return '';
    }
    var canPrev = ym > firstMonth(), canNext = ym < td.slice(0, 7);
    var mnum = Number(ym.slice(5));

    var html = '<div class="cal-top">' +
      '<div class="mini-seg"><button data-view="cal"' + (state.view === 'cal' ? ' class="on"' : '') + '>日历</button>' +
      '<button data-view="bar"' + (state.view === 'bar' ? ' class="on"' : '') + '>柱状图</button></div>' +
      '<div class="cal-nav"><button data-mon="-1"' + (canPrev ? '' : ' disabled') + ' aria-label="上个月">' + ic('down', 20) + '</button>' +
      '<b>' + ym.slice(0, 4) + '年' + mnum + '月</b>' +
      '<button data-mon="1"' + (canNext ? '' : ' disabled') + ' aria-label="下个月">' + ic('down', 20) + '</button></div></div>';

    if (state.view === 'cal') {
      html += '<div class="cal-grid">' + WEEK.split('').map(function (w) { return '<div class="cal-wd">' + w + '</div>'; }).join('');
      for (var i = 0; i < cells.blanks; i++) html += '<div></div>';
      cells.dates.forEach(function (date) {
        var d = byDate[date], n = Number(date.slice(8));
        var isToday = date === td, future = date > td;
        // 出过摊的写赚了多少；标了没出摊的写“休”（那天只买了东西、没卖，也算没出摊）
        if (d && (d.operated || (operated(d) && !rest[date]))) {
          var cls = (d.realProfitFen > 0 ? 'up' : d.realProfitFen < 0 ? 'down' : 'flat') + level(d.realProfitFen);
          html += '<button class="cal-d ' + cls + (isToday ? ' today' : '') + '" data-day="' + date + '">' +
            '<span class="n">' + (isToday ? '今' : n) + '</span><span class="v">' + short(d.realProfitFen) + '</span></button>';
        } else if (rest[date]) {
          // 没出摊：写“休”和原因的小图标（下雨是雨伞）
          var rr = rest[date];
          html += '<button class="cal-d rest' + (isToday ? ' today' : '') + '" data-rday="' + date + '" aria-label="' + n + '日没出摊：' + esc(St.restText(rr)) + '">' +
            '<span class="n">' + (isToday ? '今' : n) + '</span><span class="v">' + ic(St.REST_ICON[rr.reason] || 'dots', 12) + '休</span></button>';
        } else if (!future) {
          // 什么都没记的日子：空白，点了可以补记“那天没出摊”
          html += '<button class="cal-d blank' + (isToday ? ' today' : '') + '" data-blank="' + date + '" aria-label="' + n + '日没有记账"><span class="n">' + (isToday ? '今' : n) + '</span></button>';
        } else {
          html += '<div class="cal-d future"><span class="n">' + n + '</span></div>';
        }
      });
      html += '</div><div class="cal-key" aria-hidden="true"><span>赚得少</span><i class="up l1"></i><i class="up l2"></i><i class="up l3"></i><i class="up l4"></i><span>多</span>' +
        '<i class="down l2"></i><span>亏</span><i class="rest"></i><span>没出摊</span></div>';
    } else {
      html += '<div class="chart" id="chart"></div>';
    }

    html += '<div class="cal-sum"><span>' + mnum + '月累计经营利润' +
      tip('这个月每天“营业额 − 当天买东西花的钱”加起来，不含摊车、广告这类一次性支出。红色是赚（颜色越深赚得越多，和这个月赚得最多的那天比），绿色是亏，点日历上的某一天看明细。写“休”的是没出摊的日子；空白的日子什么都没记，点一下可以补记“那天没出摊”。') +
      '</span><b class="' + signCls(total) + '">' + signed(total) + '</b></div>';

    $('calCard').innerHTML = html;
    if (state.view === 'bar') drawChart(R.days.filter(operated));
  }

  // ---------- 柱状图（这个月每天的经营利润，柱子朝上=赚，朝下=亏） ----------
  function niceStep(span) {
    var raw = span / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    var n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  function drawChart(list) {
    var box = $('chart');
    var days = list.slice().reverse();          // 从早到晚
    if (!days.length) { box.innerHTML = '<div class="empty" style="padding:30px 0">这个月还没有出摊记录</div>'; return; }

    var W = 340, H = 190, L = 44, Rr = 8, T = 22, B = 24;
    var pw = W - L - Rr, ph = H - T - B;
    var vals = days.map(function (d) { return d.realProfitFen / 100; });   // 元
    var max = Math.max(0, Math.max.apply(null, vals)), min = Math.min(0, Math.min.apply(null, vals));
    if (max === min) max = 100;
    var step = niceStep(max - min);
    var top = Math.ceil(max / step) * step, bot = Math.floor(min / step) * step;
    function y(v) { return T + (top - v) / (top - bot) * ph; }
    var y0 = y(0);

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每天经营利润柱状图">';
    for (var g = bot; g <= top + 1e-9; g += step) {
      var gy = y(g).toFixed(1);
      svg += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + gy + '" y2="' + gy + '" stroke="' + (g === 0 ? '#b9a58a' : '#ece2d6') + '" stroke-width="1"/>' +
        '<text x="' + (L - 6) + '" y="' + (Number(gy) + 4) + '" text-anchor="end" class="ax">' + (Math.abs(g) >= 10000 ? (g / 10000) + '万' : g) + '</text>';
    }
    var slot = pw / days.length, bw = Math.min(24, slot * 0.62), r = 4;
    var every = Math.ceil(days.length / 8);
    var maxI = vals.indexOf(Math.max.apply(null, vals));
    days.forEach(function (d, i) {
      var v = vals[i], cx = L + slot * i + slot / 2, x = cx - bw / 2;
      var yv = y(v), h = Math.abs(yv - y0), rr = Math.min(r, h);
      var path;
      if (h < 0.5) path = '';
      else if (v >= 0) path = 'M' + x + ',' + y0 + 'V' + (yv + rr) + 'Q' + x + ',' + yv + ' ' + (x + rr) + ',' + yv +
        'H' + (x + bw - rr) + 'Q' + (x + bw) + ',' + yv + ' ' + (x + bw) + ',' + (yv + rr) + 'V' + y0 + 'Z';
      else path = 'M' + x + ',' + y0 + 'V' + (yv - rr) + 'Q' + x + ',' + yv + ' ' + (x + rr) + ',' + yv +
        'H' + (x + bw - rr) + 'Q' + (x + bw) + ',' + yv + ' ' + (x + bw) + ',' + (yv - rr) + 'V' + y0 + 'Z';
      if (path) svg += '<path class="bar-m" data-i="' + i + '" d="' + path + '" fill="' + (v >= 0 ? COLOR_UP : COLOR_DOWN) + '"/>';
      // 只给最高的那天标数字，其他的点柱子看
      if (i === maxI && v > 0) svg += '<text x="' + cx + '" y="' + (yv - 6) + '" text-anchor="middle" class="lbl-v">' + Math.round(v) + '</text>';
      if (i % every === 0 || i === days.length - 1) {
        svg += '<text x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle" class="ax">' + Number(d.date.slice(8)) + '日</text>';
      }
      // 点击区域：整列都能点，比柱子本身大
      svg += '<rect class="hit" data-i="' + i + '" x="' + (L + slot * i) + '" y="' + T + '" width="' + slot + '" height="' + ph + '" fill="transparent" tabindex="0"/>';
    });
    svg += '</svg>';
    box.innerHTML = svg + '<div class="chart-tip" hidden></div>';

    var tipEl = box.querySelector('.chart-tip');
    function showTip(i, el) {
      var d = days[i];
      tipEl.textContent = '';
      var l1 = document.createElement('b'); l1.textContent = dateLabel(d.date);
      var l2 = document.createElement('div'); l2.textContent = '经营利润 ' + yuan(d.realProfitFen);
      var l3 = document.createElement('div'); l3.textContent = '营业额 ' + yuan(d.revenueFen) + ' · ' + d.mainBowls + ' ' + A.mainUnit();
      tipEl.appendChild(l1); tipEl.appendChild(l2); tipEl.appendChild(l3);
      tipEl.hidden = false;
      var br = box.getBoundingClientRect(), er = el.getBoundingClientRect();
      var left = er.left - br.left + er.width / 2 - tipEl.offsetWidth / 2;
      tipEl.style.left = Math.max(0, Math.min(br.width - tipEl.offsetWidth, left)) + 'px';
      box.querySelectorAll('.bar-m').forEach(function (b) { b.style.opacity = b.dataset.i === String(i) ? 1 : 0.45; });
    }
    box.querySelectorAll('.hit').forEach(function (h) {
      var i = Number(h.dataset.i);
      h.addEventListener('click', function () { showTip(i, h); });
      h.addEventListener('focus', function () { showTip(i, h); });
    });
  }

  // ---------- 某一天的经营明细（弹出面板） ----------
  function openDay(date) {
    var st = A.settings(), ci = A.costInfo();
    var R = C.summarizeRange(S.get().records, st, date, date, ci.bySku);
    var d = R.days[0];
    if (!d) return;
    var html = '<h3>' + dateLabel(date) + '</h3>' +
      '<div class="day-hero"><span>当天经营利润' +
      tip('营业额 ' + yuan(d.revenueFen) + ' − 买东西 ' + yuan(d.purchaseFen) + (d.fixedFen ? ' − 旧版固定开销 ' + yuan(d.fixedFen) : '') + ' = ' + yuan(d.realProfitFen) +
        (d.oneTimeFen ? '。另有一次性支出 ' + yuan(d.oneTimeFen) + '，算在总账里，不算进当天。' : '。')) +
      '</span><b class="' + signCls(d.realProfitFen) + '">' + signed(d.realProfitFen) + '</b></div>' +
      '<div class="kv">' + kv('营业额', yuan(d.revenueFen)) + kv('买东西', yuan(d.purchaseFen)) + '</div>';

    var sold = Object.keys(d.byProduct).map(function (id) {
      return '<div class="dd-buy"><span>' + esc(d.byProduct[id].name) + '</span><b>' + d.byProduct[id].qty + ' ' + esc(A.unitOfProduct(id)) + '</b></div>';
    });
    if (sold.length) html += '<div class="dd-sub">卖了</div>' + sold.join('');
    var ses = C.PERIOD_KEYS.filter(function (k) { return d.sessions[k]; }).map(function (k) {
      return '<div class="dd-buy"><span>' + ic(PICON[k], 16) + PNAME[k] + '营业额</span><b>' + yuan(d.sessions[k].revenueFen) + '</b></div>';
    });
    if (ses.length) html += '<div class="dd-sub">分时段</div>' + ses.join('');
    var buys = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === date; });
    if (buys.length || d.fixedFen) {
      html += '<div class="dd-sub">买的东西</div>' + buys.map(function (r) {
        return '<div class="dd-buy"><span>' + esc(A.purchaseText(r)) + (r.oneTime ? '<span class="ptag once">一次性</span>' : '') +
          '</span><b>' + yuan(r.amountFen) + '</b></div>';
      }).join('') +
        (d.fixedFen ? '<div class="dd-buy"><span>旧版固定开销</span><b>' + yuan(d.fixedFen) + '</b></div>' : '');
    }

    // 出摊时长 → 时薪：点过「开始出摊 / 收摊」的按每一趟算（点某一趟能改时间、地点）；以前的日子还是手动填小时数
    // 不到 1 小时写“20 分钟”，不到半小时不算时薪
    var mins = d.trips.reduce(function (n, t) { return n + C.tripMinutes(t, Date.now()); }, 0);
    var hText = d.trips.length && d.hours < 1 ? Math.round(mins) + ' 分钟' : d.hours + ' 小时';
    if (d.trips.length) html += '<div class="dd-sub">出摊' + (d.hours > 0 ? ' · 共 ' + hText : '') + '</div><div class="dd-trips">' + St.tripRows(d.trips) + '</div>';
    else html += '<div class="dd-sub">出摊时长</div>' + A.hoursRows(date);
    if (d.hours > 0) {
      html += d.realProfitFen > 0
        ? '<div class="cheer">辛苦了 ' + hText + (d.hours >= 0.5 ? '，相当于时薪 ' + yuan(Math.round(d.realProfitFen / d.hours)) : '') + '</div>'
        : '<div class="cheer">辛苦了 ' + hText + '，这天还没赚回来</div>';
    }
    html += '<button class="btn btn-ghost big wide" id="dayClose">关闭</button>';
    A.openSheet(html);

    $('dayClose').onclick = A.closeSheet;
    var tb = document.querySelector('#sheet .dd-trips');
    if (tb) tb.onclick = function (e) {
      var b = e.target.closest('[data-trip]'); if (!b) return;
      St.editTrip(b.dataset.trip, function () { render(); openDay(date); });
    };
  }

  // =====================================================
  //  每天的明细（跟着日历上看的那个月）：点一笔能改、能删
  //  卖的按规格合成一行（一天几十碗），点开再一笔一笔删；买的、补记的营业额点开就是「+」的改一笔
  // =====================================================
  var DTYPE = { sale: 1, extra: 1, stock: 1, purchase: 1 };
  function bubble(icon, tone) { return A.cb(icon, tone, 20); }
  function amtHtml(fen, isIn) { return '<span class="amt' + (isIn ? ' up' : '') + '">' + (isIn ? '+' : '-') + C.fmt(fen) + '</span>'; }
  function chev() { return '<span class="chev">' + ic('down', 18) + '</span>'; }
  function skuLabel(r) { return r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''); }
  function stockSold(r) { return Math.max(0, (Number(r.brought) || 0) - (Number(r.left) || 0)); }
  function recsOfMonth(ym) {
    return S.get().records.filter(function (r) { return !r.deleted && DTYPE[r.type] && r.date && r.date.slice(0, 7) === ym; });
  }
  function detailList(st) {
    var ym = state.month, list = recsOfMonth(ym), td = A.bizToday(), thisMonth = td.slice(0, 7) === ym;
    if (!list.length && !thisMonth) return '';
    var byDay = {};
    list.forEach(function (r) { (byDay[r.date] = byDay[r.date] || []).push(r); });
    var dates = Object.keys(byDay).sort().reverse();
    var shown = dates.slice(0, state.dn);
    var rank = {}, ri = 0;
    st.products.forEach(function (p) {
      p.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; }).forEach(function (k) { rank[k.id] = ri++; });
    });
    list.forEach(function (r) { if (r.type === 'sale' && rank[r.skuId] === undefined) rank[r.skuId] = ri++; });
    var html = '<div class="sec" id="dayDetail"><span>' + Number(ym.slice(5)) + '月明细</span><small>点一笔能改、能删</small></div>';
    // 今天还没记账，也放一张「今天」，免得以为今天的账不在这里
    if (thisMonth && !byDay[td]) html += '<div class="card life-day biz-day today-day"><div class="ld-head"><span><b class="ld-today">今天</b>' + dateLabel(td) + '</span></div>' +
      '<p class="ld-empty">今天还没记账，记了就会出现在这里</p></div>';
    shown.forEach(function (date) {
      var rs = byDay[date].slice().sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
      var inFen = 0, outFen = 0, rows = [], group = {}, order = [];
      rs.forEach(function (r) {
        if (r.type === 'sale') {
          var g = group[r.skuId];
          if (!g) { g = group[r.skuId] = { r: r, qty: 0, fen: 0, n: 0 }; order.push(g); }
          g.qty += r.qty; g.fen += r.qty * r.priceFen; g.n++;
          inFen += r.qty * r.priceFen;
        }
      });
      // 先放卖的（按规格合并，和首页一样的顺序：商品先后、规格从便宜到贵），再放补记的营业额、盘点，最后是买的
      order.sort(function (a, b) { return rank[a.r.skuId] - rank[b.r.skuId]; });
      order.forEach(function (g) {
        var unit = A.unitOfProduct(g.r.productId);
        rows.push('<div class="list-item tap" data-dsale="' + date + '|' + esc(g.r.skuId) + '" role="button" tabindex="0">' +
          bubble(window.Icons.forProduct(g.r.productName), 'r') +
          '<div class="li-main"><span class="li-t">' + esc(skuLabel(g.r)) + '</span><span class="li-s">' + g.qty + ' ' + esc(unit) + (g.n !== g.qty ? ' · ' + g.n + ' 笔' : '') + '</span></div>' +
          amtHtml(g.fen, true) + chev() + '</div>');
      });
      rs.forEach(function (r) {
        if (r.type === 'extra') {
          inFen += r.amountFen;
          rows.push('<div class="list-item tap" data-dedit="' + r.id + '" role="button" tabindex="0">' + bubble(PICON[r.session] || 'pen', 'o') +
            '<div class="li-main"><span class="li-t">登记营业额' + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '') + '</span><span class="li-s">' + (PNAME[r.session] || '') + '</span></div>' +
            amtHtml(r.amountFen, true) + chev() + '</div>');
        } else if (r.type === 'stock') {
          var sold = stockSold(r), fen = sold * (r.priceFen || 0);
          inFen += fen;
          rows.push('<div class="list-item tap" data-dstock="' + r.id + '" role="button" tabindex="0">' + bubble(window.Icons.forProduct(r.productName || ''), 'y') +
            '<div class="li-main"><span class="li-t">' + esc(skuLabel(r)) + '</span><span class="li-s">' + (PNAME[r.session] ? PNAME[r.session] + ' · ' : '') + '带 ' + (r.brought || 0) + ' 剩 ' + (r.left || 0) + ' · 卖了 ' + sold + ' ' + esc(A.unitOfProduct(r.productId)) + '</span></div>' +
            amtHtml(fen, true) + chev() + '</div>');
        }
      });
      rs.forEach(function (r) {
        if (r.type !== 'purchase') return;
        outFen += r.amountFen;
        var cat = A.buyCat(r.category);
        var sub = r.oneTime ? '一次性' : r.productName ? '算给' + r.productName : '';
        rows.push('<div class="list-item tap" data-dedit="' + r.id + '" role="button" tabindex="0">' + bubble(cat[2], 's') +
          '<div class="li-main"><span class="li-t">' + esc(A.catName(r.category)) + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '') + '</span>' +
          (sub ? '<span class="li-s">' + esc(sub) + '</span>' : '') + '</div>' +
          amtHtml(r.amountFen, false) + chev() + '</div>');
      });
      html += '<div class="card life-day biz-day' + (date === td ? ' today-day' : '') + '"><div class="ld-head"><span>' + (date === td ? '<b class="ld-today">今天</b>' : '') + dateLabel(date) + '</span><span class="ld-sum">' +
        (inFen ? '<em class="up">收 ' + yuan(inFen) + '</em>' : '') + (outFen ? '<em>支 ' + yuan(outFen) + '</em>' : '') + '</span></div>' +
        rows.join('') + '</div>';
    });
    if (dates.length > shown.length) html += '<button class="fold" data-dmore="1">再看 ' + Math.min(7, dates.length - shown.length) + ' 天' + ic('down', 18) + '</button>';
    return html;
  }

  function findRec(id) { return S.get().records.filter(function (q) { return q.id === id && !q.deleted; })[0]; }
  function delText(r) {
    if (r.type === 'sale') return r.qty + ' ' + A.unitOfProduct(r.productId) + ' ' + skuLabel(r);
    if (r.type === 'stock') return skuLabel(r) + '盘点';
    if (r.type === 'purchase') return A.purchaseText(r) + ' ' + yuan(r.amountFen);
    return '登记营业额 ' + yuan(r.amountFen);
  }
  function delRec(id, after) {
    var r = findRec(id); if (!r) return;
    var text = delText(r);
    S.remove(id); render(); if (after) after();
    A.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () { S.restore(id); render(); if (after) after(); A.toast('已找回 ' + text); } });
  }

  // 某天某个规格卖的每一笔：几点、哪个时段、几份，可以一笔一笔删
  function openSales(date, skuId) {
    var list = S.get().records.filter(function (r) { return !r.deleted && r.type === 'sale' && r.date === date && r.skuId === skuId; })
      .sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
    if (!list.length) { A.closeSheet(); return; }
    var unit = A.unitOfProduct(list[0].productId), qty = 0;
    list.forEach(function (r) { qty += r.qty; });
    var html = '<h3>' + dateLabel(date) + ' · ' + esc(skuLabel(list[0])) + '</h3>' +
      '<div class="dd-sub">一共 ' + qty + ' ' + esc(unit) + '，' + list.length + ' 笔。多记了就删掉那一笔</div>' +
      '<div class="sale-list">' + list.map(function (r) {
        var k = PNAME[r.session] ? r.session : 'pm';
        return '<div class="list-item"><div class="li-main"><span class="li-t">' + r.qty + ' ' + esc(unit) + '</span>' +
          '<span class="li-s"><span class="per-tag per-' + k + '">' + PNAME[k] + '</span>' + (r.noTime ? '补记' : A.hhmm(r.at || r.ts)) + '</span></div>' +
          '<span class="amt">' + yuan(r.qty * r.priceFen) + '</span>' +
          '<button class="x" data-sdel="' + r.id + '" aria-label="删除这一笔">' + ic('x', 18) + '</button></div>';
      }).join('') + '</div>' +
      '<button class="btn btn-ghost big wide" id="salesClose">关闭</button>';
    A.openSheet(html);
    $('salesClose').onclick = A.closeSheet;
    $('sheet').querySelector('.sale-list').onclick = function (e) {
      var b = e.target.closest('[data-sdel]'); if (!b) return;
      delRec(b.dataset.sdel, function () { if ($('salesClose')) openSales(date, skuId); });
    };
  }

  // 改盘点：带了几个、剩下几个
  function openStock(id) {
    var r = findRec(id); if (!r) return;
    var unit = A.unitOfProduct(r.productId);
    A.openSheet('<h3>' + dateLabel(r.date) + ' · ' + esc(skuLabel(r)) + '</h3>' +
      '<div class="row2 stk-edit"><label>带了几' + esc(unit) + '<input id="skB" inputmode="numeric" autocomplete="off" value="' + (r.brought || 0) + '"></label>' +
      '<label>剩下几' + esc(unit) + '<input id="skL" inputmode="numeric" autocomplete="off" value="' + (r.left || 0) + '"></label></div>' +
      '<div class="row2"><button class="btn btn-ghost big" id="skDel">删掉这条</button><button class="btn btn-red big" id="skOk">改好了</button></div>');
    $('skDel').onclick = function () { A.closeSheet(); delRec(id); };
    $('skOk').onclick = function () {
      var b = Number($('skB').value), l = Number($('skL').value);
      if (!(b >= 0) || !(l >= 0) || Math.floor(b) !== b || Math.floor(l) !== l) { A.toast('请填整数'); return; }
      if (l > b) { A.toast('剩下的不能比带的多'); return; }
      var back = { brought: r.brought, left: r.left };
      S.update(id, { brought: b, left: l }); A.closeSheet(); render();
      A.toast('改好了：卖了 ' + (b - l) + ' ' + unit, 5000, { label: '撤销', fn: function () { S.update(id, back); render(); A.toast('已改回原来的'); } });
    };
  }

  // ---------- 没出摊的日子（日历上写“休”的） ----------
  function openRestDay(date) {
    var r = St.restOn(date); if (!r) return;
    A.openSheet('<h3>' + dateLabel(date) + '</h3>' +
      '<div class="rest-show">' + ic(St.REST_ICON[r.reason] || 'dots', 32) + '<b>没出摊：' + esc(St.restText(r)) + '</b></div>' +
      '<button class="btn btn-ghost big wide" id="rdChange">改原因</button>' +
      '<button class="btn btn-ghost big wide" id="rdUndo">其实出摊了 / 标错了，撤销</button>' +
      '<button class="btn btn-red big wide" id="rdClose">关闭</button>');
    function again() { render(); }
    $('rdClose').onclick = A.closeSheet;
    $('rdUndo').onclick = function () { A.closeSheet(); St.unrest(date, again); };
    $('rdChange').onclick = function () { St.openRest(date, again); };
  }

  // ---------- 早市、午市、晚市对比 ----------
  function sessionCard(R) {
    var keys = C.PERIOD_KEYS.filter(function (k) { return R.sessions[k].count; });
    if (!R.sessions.noon.count) keys = ['am', 'pm'];   // 没出过午市就只比早晚市
    function col(k) {
      var x = R.sessions[k], name = ic(PICON[k], 18) + PNAME[k];
      if (!x.count) return '<div class="cmp-col"><div class="cmp-h">' + name + '</div><div class="muted small">这段时间没出</div></div>';
      return '<div class="cmp-col"><div class="cmp-h">' + name + '</div>' +
        '<div><span>出摊</span><b>' + x.count + ' 场</b></div>' +
        '<div><span>每场营业额</span><b>' + yuan(x.avgRevenueFen) + '</b></div>' +
        '<div><span>每场赚</span><b class="' + signCls(x.avgProfitFen) + '">' + yuan(x.avgProfitFen) + '</b></div></div>';
    }
    var done = keys.filter(function (k) { return R.sessions[k].count; });
    var verdict = '';
    if (done.length >= 2) {
      var sorted = done.slice().sort(function (a, b) { return R.sessions[b].avgProfitFen - R.sessions[a].avgProfitFen; });
      var best = sorted[0], worst = sorted[sorted.length - 1];
      var diff = R.sessions[best].avgProfitFen - R.sessions[worst].avgProfitFen;
      verdict = diff < 100 ? '几个时段差不多，都值得做。' : PNAME[best] + '每场比' + PNAME[worst] + '多赚 ' + yuan(diff) + '。';
      done.forEach(function (k) { if (R.sessions[k].avgProfitFen < 0) verdict += PNAME[k] + '每场平均在亏钱，值得想想还要不要做。'; });
    } else if (done.length === 1) {
      verdict = '这段时间只出了' + PNAME[done[0]] + '，出过两个时段才能比较。';
    }
    return '<div class="card"><div class="card-title">' + ic('sun', 20) + '哪个时段更赚' +
      tip('都是平均每场的数。每一笔按记账时间自动分到早市、午市、晚市。买东西是按天记的，分不清哪场用的，所以每场赚多少 = 这场营业额 − 卖出份数 × 单份成本（「估算」页里账本实测的成本）。') + '</div>' +
      '<div class="cmp' + (keys.length === 3 ? ' three' : '') + '">' + keys.map(col).join('') + '</div>' +
      (verdict ? '<div class="verdict">' + verdict + '</div>' : '') + '</div>';
  }

  // ---------- 回本进度（从开张算起，不受上面时间段影响） ----------
  function paybackCard(st, ci, td) {
    var p = C.payback(S.get().records, st, td, ci.bySku);
    if (p.investFen <= 0) return '';
    var rule = '要回本的钱 = 开张设备 ' + yuan(p.equipmentFen) + (p.oneTimeFen ? ' + 一次性支出 ' + yuan(p.oneTimeFen) : '') +
      ' = ' + yuan(p.investFen) + '。已经赚回 = 从开张到今天每天经营利润加起来。' +
      (p.daysLeft ? '还要几天 = 还差的钱 ÷ 最近 14 个出摊日平均每天赚的 ' + yuan(p.avgDailyFen) + '。' : '');
    var html = '<div class="card"><div class="card-title">' + ic('store', 20) + '回本进度' + tip(rule) + '<small>从开张算起</small></div>' +
      '<div class="pay-num">已经赚回 <b>' + yuan(Math.max(0, p.earnedFen)) + '</b> / ' + yuan(p.investFen) + '</div>' +
      '<div class="pay-bar' + (p.reached ? ' done' : '') + '"><i style="width:' + Math.round(p.ratio * 100) + '%"></i></div>';
    if (p.reached) html += '<div class="cheer">已经全部回本！之后赚的都是自己的</div>';
    else if (p.earnedFen < 0) html += '<div class="verdict">累计下来还是亏的，先把每天保本做到。</div>';
    else if (p.daysLeft) {
      html += '<div class="verdict">照现在的速度，大约再出摊 <b class="up">' + p.daysLeft + '</b> 天回本</div>';
      // 下雨、车坏不出摊的日子也算进去，换算成日历上的天数
      if (p.calDaysLeft) html += '<div class="pay-cal">按最近 30 天的出摊率 ' + Math.round(p.attendance.rate * 100) + '%，大约还要 <b>' + p.calDaysLeft + '</b> 天' +
        tip('出摊率 = 出摊天数 ÷（出摊天数 + 没出摊天数）。最近 30 天出摊 ' + p.attendance.worked + ' 天、没出摊 ' + p.attendance.rest + ' 天；什么都没记的日子不算。') + '</div>';
    }
    return html + '</div>';
  }

  // ---------- 点击 ----------
  document.getElementById('page-ledger').addEventListener('click', function (e) {
    var bk = e.target.closest('[data-book]');
    if (bk) { if (bk.dataset.book !== state.book) { state.book = bk.dataset.book; render(); window.scrollTo(0, 0); } return; }
    if (e.target.closest('#goBackup')) { A.show('shop'); return; }
    if (state.book !== 'biz') return;
    var r = e.target.closest('[data-r]');
    if (r) { state.range = r.dataset.r; state.ysel = null; render(); return; }
    var by = e.target.closest('[data-by]');
    if (by && !by.disabled) { state.year = String(Number(state.year) + Number(by.dataset.by)); state.ysel = null; render(); return; }
    var bm = e.target.closest('[data-bbm]');
    if (bm) { state.ysel = Number(bm.getAttribute('data-bbm')); render(); return; }
    var bg = e.target.closest('[data-bgo]');
    if (bg) {
      state.range = 'month'; state.month = bg.dataset.bgo; state.view = 'cal'; render();
      var cc = $('calCard'); if (cc) cc.scrollIntoView({ block: 'start' });
      return;
    }
    var v = e.target.closest('[data-view]');
    if (v) { state.view = v.dataset.view; render(); return; }
    var m = e.target.closest('[data-mon]');
    if (m && !m.disabled) { state.month = C.shiftMonth(state.month, Number(m.dataset.mon)); state.dn = 7; render(); return; }
    var dy = e.target.closest('[data-day]');
    if (dy) { openDay(dy.dataset.day); return; }
    var rd = e.target.closest('[data-rday]');
    if (rd) { openRestDay(rd.dataset.rday); return; }
    var bl = e.target.closest('[data-blank]');
    if (bl) { St.openRest(bl.dataset.blank, function () { render(); }); return; }
    // 明细
    if (e.target.closest('[data-dmore]')) { state.dn += 7; render(); return; }
    var ds = e.target.closest('[data-dsale]');
    if (ds) { var pr = ds.dataset.dsale.split('|'); openSales(pr[0], pr[1]); return; }
    var dk = e.target.closest('[data-dstock]');
    if (dk) { openStock(dk.dataset.dstock); return; }
    var de = e.target.closest('[data-dedit]');
    if (de) { var rec = findRec(de.dataset.dedit); if (rec) window.Life.edit(rec); return; }
  });
  // 用键盘（读屏）也能点开明细里的一行
  document.getElementById('page-ledger').addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.list-item.tap')) { e.preventDefault(); e.target.click(); }
  });

  window.Ledger = { render: render, openDay: openDay, book: function () { return state.book; } };
})();
