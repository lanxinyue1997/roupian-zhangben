/*
 * ledger.js —— 账本页：总账（营收为主）、日历（每天收了多少）/柱状图、每天明细、回本进度
 * 上面选按周 / 按月 / 按年 / 全部，旁边的箭头往前往后翻；总数、日历、明细都跟着同一段时间走。
 * 点日历上的某一天 → 弹出当天的经营明细。
 * 算数交给 calc.js（summarizeRange / payback / monthCells），这里只管显示。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App;
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic, tip = A.tip;

  var RANGES = [['week', '按周'], ['month', '按月'], ['year', '按年'], ['all', '全部']];
  var WEEK = '日一二三四五六';
  var COLOR_BAR = '#f4745c', COLOR_TOP = '#d6362b';   // 平常的日子浅一点，收得最多那天深红
  var state = { range: 'month', view: 'cal', month: null, week: null, book: 'biz', year: null, ysel: null, dn: 7 };   // week：那一周的星期一

  function dateLabel(date) {
    var p = date.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Number(p[1]) + '月' + Number(p[2]) + '日 周' + WEEK.charAt(d.getDay());
  }
  // 日历格子里的小数字：881 / 1.2万
  function short(fen) {
    var v = Math.round(fen / 100);
    return v >= 10000 ? (v / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(v);
  }
  function operated(d) { return d.operated || d.purchaseFen > 0; }
  var St = window.Stall;
  var PNAME = { am: '早市', noon: '午市', pm: '晚市' }, PICON = { am: 'sunrise', noon: 'sun', pm: 'moon' };

  // =====================================================
  function render() {
    var st = A.settings(), td = A.today();
    var recs = S.get().records;
    if (!state.month) state.month = td.slice(0, 7);
    if (!state.year) state.year = td.slice(0, 4);
    if (!state.week) state.week = C.rangeOf('week', td).from;
    var rg = rangeNow(td);
    var R = C.summarizeRange(recs, st, rg.from, rg.to, Date.now());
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
    nag += window.Tidy.nag();   // 有像是记错地方的，说一声
    if (state.book === 'life') { window.Life.renderLedger($('page-ledger'), bookSeg, nag); return; }

    if (!any) {
      $('page-ledger').innerHTML = A.pageHead('账本', bookSeg, '<div class="head-sub head-empty">还没有记账</div>') +
        '<div class="pbody">' + nag + '<div class="card empty">' + A.mascot(88) + '<p>还没有记账。<br>去「今日」卖一碗点一下，这里就有了。</p></div>' +
        paybackCard(st, td) + '</div>';
      return;
    }

    var head = '<div class="seg4" id="rangeSeg">' + RANGES.map(function (r) {
      return '<button data-r="' + r[0] + '"' + (state.range === r[0] ? ' class="on"' : '') + '>' + r[1] + '</button>';
    }).join('') + '</div>';
    head += pager(td);
    head += summaryHead(R, rg);
    var html = nag;
    var byDay = state.range === 'week' || state.range === 'month';
    html += state.range === 'year' ? yearCard(td) : state.range === 'all' ? monthsCard(td) : '<div class="card" id="calCard"></div>';
    // 早午晚市对比搬到了「看板」页
    html += paybackCard(st, td);
    if (byDay) html += detailList(st, rg);

    $('page-ledger').innerHTML = A.pageHead('账本', bookSeg, head) + '<div class="pbody">' + html + '</div>';
    if (byDay) renderCalCard(st, td);
  }

  /** 现在看的是哪一段：到今天为止 */
  function rangeNow(td) {
    if (state.range === 'all') return C.rangeOf('all', td);
    if (state.range === 'year') return C.rangeOf(state.year, td);
    var c = state.range === 'week' ? { from: state.week, to: C.dateMinus(state.week, -6) } : C.monthCells(state.month);
    return { from: c.from, to: c.to < td ? c.to : td };
  }
  function md(d) { return Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日'; }
  /** ‹ 2026年12月 ›：往前往后翻；月份能点开，直接挑 */
  function pager(td) {
    if (state.range === 'all') return '';
    var fm = firstMonth(), fd = firstDay(), k = state.range, prev, next, label;
    if (k === 'week') { prev = state.week > fd; next = C.dateMinus(state.week, -7) <= td; var e = C.dateMinus(state.week, -6); label = md(state.week) + '—' + (e.slice(0, 7) === state.week.slice(0, 7) ? Number(e.slice(8)) + '日' : md(e)); }
    else if (k === 'month') { prev = state.month > fm; next = state.month < td.slice(0, 7); label = state.month.slice(0, 4) + '年' + Number(state.month.slice(5)) + '月'; }
    else { prev = state.year > fm.slice(0, 4); next = state.year < td.slice(0, 4); label = state.year + '年'; }
    return '<div class="cal-nav life-nav"><button data-pg="-1"' + (prev ? '' : ' disabled') + ' aria-label="往前">' + ic('down', 20) + '</button>' +
      (k === 'month' ? '<button type="button" class="nav-m" id="pickM" aria-label="选月份，现在是' + label + '">' + ic('cal', 16) + '<b>' + label + '</b></button>' : '<b>' + label + '</b>') +
      '<button data-pg="1"' + (next ? '' : ' disabled') + ' aria-label="往后">' + ic('down', 20) + '</button></div>';
  }
  function turn(n) {
    if (state.range === 'week') state.week = C.dateMinus(state.week, -7 * n);
    else if (state.range === 'month') state.month = C.shiftMonth(state.month, n);
    else { state.year = String(Number(state.year) + n); state.ysel = null; }
    state.dn = 7; render();
  }
  function revOf(ym) { var c = C.monthCells(ym); return C.summarizeRange(S.get().records, A.settings(), c.from, c.to, Date.now()).totals.revenueFen; }

  // ---------- 总账：红顶里是营收（大字）+ 买材料 / 工具大件 / 预估利润（说过成本占几成才有）。每天收、每小时收在「看板」 ----------
  function summaryHead(R, rg) {
    var t = R.totals;
    var td = A.today(), k = state.range, wk = C.rangeOf('week', td).from;
    var rname = k === 'all' ? '一共收了' : (k === 'year' ? state.year + '年' : k === 'month' ? (state.month === td.slice(0, 7) ? '本月' : Number(state.month.slice(5)) + '月') : state.week === wk ? '本周' : state.week === C.dateMinus(wk, 7) ? '上周' : '这一周') + '营收';
    var days = R.days.filter(function (d) { return d.operated; }).length;
    return A.heroBlock({ label: rname, fen: t.revenueFen, sub: days ? '出摊 ' + days + ' 天，平均一天 ' + yuan(Math.round(t.revenueFen / days / 100) * 100) : k === 'all' ? '从开张到今天' : '这段时间没出摊' }) +
      A.statsBlock([
        ['买材料', A.moneyB(t.purchaseFen + t.fixedFen), 'a', 'cart'],
        ['工具大件' + tip('锅、桌椅、车这些买一次能用很久的。单独列着，算进下面的「回本进度」。'), A.moneyB(t.oneTimeFen), 'v', 'wrench']
      ].concat(A.costPct() === null ? [] : [['预估利润' + tip(A.costRule()), A.profitHtml(t.revenueFen), 'p', 'rise']]));
  }

  function kv(k, v, extra, tone) {
    return '<div class="c-' + tone + '"><span>' + k + (extra || '') + '</span>' + v + '</div>';
  }

  // ---------- 全年：12 个月的营收 ----------
  function yearCard(td) {
    var y = state.year, st = A.settings(), recs = S.get().records, vals = [];
    for (var m = 1; m <= 12; m++) {
      var ym = y + '-' + (m < 10 ? '0' : '') + m, cells = C.monthCells(ym);
      vals.push(C.summarizeRange(recs, st, cells.from, cells.to).totals.revenueFen);
    }
    var sel = state.ysel == null ? (y === td.slice(0, 4) ? Number(td.slice(5, 7)) - 1 : 11) : state.ysel;
    return '<div class="card">' + A.cardTitle('chart', 'r', '每月营收') +
      window.Life.monthBars(vals, { sel: sel, kind: 'in', attr: 'data-bbm' }) +
      '<div class="bm-cap"><span>' + (sel + 1) + '月 <b class="up">' + yuan(vals[sel]) + '</b></span>' +
      '<button class="link-btn" data-bgo="' + y + '-' + (sel < 9 ? '0' : '') + (sel + 1) + '">看这个月的日历 ›</button></div></div>';
  }

  // ---------- 全部：一个月一条，点哪个月看哪个月 ----------
  function monthsCard(td) {
    var list = [], ym = td.slice(0, 7), fm = firstMonth(), max = 1;
    for (var n = 0; ym >= fm && n < 36; n++, ym = C.shiftMonth(ym, -1)) { var f = revOf(ym); list.push([ym, f]); if (f > max) max = f; }
    return '<div class="card">' + A.cardTitle('chart', 'r', '每个月收了多少') + list.map(function (x) {
      return '<div class="rank-row tap" data-bgo="' + x[0] + '" role="button" tabindex="0"><span class="rk-n">' + (x[0].slice(0, 4) === td.slice(0, 4) ? '' : x[0].slice(2, 4) + '年') + Number(x[0].slice(5)) + '月</span>' +
        '<span class="rk-bar"><i class="t-r" style="width:' + (x[1] > 0 ? Math.max(3, Math.round(x[1] * 100 / max)) : 0) + '%"></i></span><span class="rk-v">' + yuan(x[1]) + '</span><span class="chev">' + ic('down', 18) + '</span></div>';
    }).join('') + '</div>';
  }

  // ---------- 日历 / 柱状图（看一个月，或者一周七天） ----------
  function firstDay() {
    var first = null;
    S.get().records.forEach(function (r) { if (!r.deleted && r.date && r.type !== 'life' && (!first || r.date < first)) first = r.date; });
    return first || A.today();
  }
  function firstMonth() {
    return firstDay().slice(0, 7);
  }

  function renderCalCard(st, td) {
    var wk = state.range === 'week', cells = wk ? { from: state.week, to: C.dateMinus(state.week, -6), blanks: 0, dates: [0, 1, 2, 3, 4, 5, 6].map(function (i) { return C.dateMinus(state.week, -i); }) } : C.monthCells(state.month);
    var R = C.summarizeRange(S.get().records, st, cells.from, cells.to, Date.now());
    var rest = C.restDays(S.get().records, cells.from, cells.to).byDate;
    var byDate = {};
    R.days.forEach(function (d) { byDate[d.date] = d; });
    var max = 0;
    R.days.forEach(function (d) { if (d.revenueFen > max) max = d.revenueFen; });
    // 深浅分 4 档：和这段时间收得最多的那天比
    function level(v) { return v > 0 ? 'up l' + Math.max(1, Math.min(4, Math.ceil(v / max * 4))) : 'flat'; }

    var html = '<div class="cal-top">' + A.badge('cal', 'r') +
      '<div class="mini-seg"><button data-view="cal"' + (state.view === 'cal' ? ' class="on"' : '') + '>日历</button>' +
      '<button data-view="bar"' + (state.view === 'bar' ? ' class="on"' : '') + '>柱状图</button></div>' +
      '<span class="cal-tip"><i>点一天看详情</i>' + tip('格子里是那天的营收，颜色越深收得越多（和这段时间收得最多的那天比）。点某一天看明细，也能补登那天一共收了多少。写“休”的是没出摊；空白的日子点一下，可以补登总收款，或者标没出摊。') + '</span></div>';

    if (state.view === 'cal') {
      html += '<div class="cal-grid">' + (wk ? WEEK.slice(1) + WEEK.charAt(0) : WEEK).split('').map(function (w) { return '<div class="cal-wd">' + w + '</div>'; }).join('');
      for (var i = 0; i < cells.blanks; i++) html += '<div></div>';
      cells.dates.forEach(function (date) {
        var d = byDate[date], n = Number(date.slice(8));
        var isToday = date === td, future = date > td;
        // 出过摊的写收了多少；标了没出摊的写“休”；没出摊、只买了东西的写“买”
        if (d && (d.operated || (operated(d) && !rest[date]))) {
          var v = d.revenueFen > 0 ? short(d.revenueFen) : d.operated ? '0' : '买';
          html += '<button class="cal-d ' + level(d.revenueFen) + (isToday ? ' today' : '') + '" data-day="' + date + '" aria-label="' + n + '日' + (d.operated ? '收了 ' + yuan(d.revenueFen) : '买了东西') + '">' +
            '<span class="n">' + (isToday ? '今' : n) + '</span><span class="v">' + v + '</span></button>';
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
      html += '</div><div class="cal-key" aria-hidden="true"><span>收得少</span><i class="up l1"></i><i class="up l2"></i><i class="up l3"></i><i class="up l4"></i><span>多</span>' +
        '<i class="rest"></i><span>没出摊</span></div>';
    } else {
      html += '<div class="chart" id="chart"></div>';
    }

    $('calCard').innerHTML = html;
    if (state.view === 'bar') drawChart(R.days.filter(operated));
  }

  // ---------- 柱状图（每天的营收） ----------
  function niceStep(span) {
    var raw = span / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    var n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  function drawChart(list) {
    var box = $('chart');
    var days = list.slice().reverse();          // 从早到晚
    if (!days.length) { box.innerHTML = '<div class="empty" style="padding:30px 0">这段时间还没有出摊记录</div>'; return; }

    var W = 340, H = 190, L = 44, Rr = 8, T = 22, B = 24;
    var pw = W - L - Rr, ph = H - T - B;
    var vals = days.map(function (d) { return d.revenueFen / 100; });   // 元
    var max = Math.max(0, Math.max.apply(null, vals)), min = Math.min(0, Math.min.apply(null, vals));
    if (max === min) max = 100;
    var step = niceStep(max - min);
    var top = Math.ceil(max / step) * step, bot = Math.floor(min / step) * step;
    function y(v) { return T + (top - v) / (top - bot) * ph; }
    var y0 = y(0);

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每天营收柱状图">';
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
      var path = h < 0.5 ? '' : 'M' + x + ',' + y0 + 'V' + (yv + rr) + 'Q' + x + ',' + yv + ' ' + (x + rr) + ',' + yv +
        'H' + (x + bw - rr) + 'Q' + (x + bw) + ',' + yv + ' ' + (x + bw) + ',' + (yv + rr) + 'V' + y0 + 'Z';
      if (path) svg += '<path class="bar-m" data-i="' + i + '" d="' + path + '" fill="' + (i === maxI ? COLOR_TOP : COLOR_BAR) + '"/>';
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
      var l2 = document.createElement('div'); l2.textContent = '营收 ' + yuan(d.revenueFen);
      var l3 = document.createElement('div'); l3.textContent = d.mainBowls + ' ' + A.mainUnit() + (d.purchaseFen ? ' · 买材料 ' + yuan(d.purchaseFen) : '');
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
    var st = A.settings();
    var R = C.summarizeRange(S.get().records, st, date, date, Date.now());
    var d = R.days[0];
    if (!d) return;
    var T = d.total, tap = A.tapped(date);
    var html = '<h3>' + dateLabel(date) + '</h3>' +
      '<div class="day-hero"><span>营收</span><b class="up">' + yuan(d.revenueFen) + '</b></div>' +
      '<div class="day-tot"><span>' + (T ? '登记过一共收了 ' + yuan(T.amountFen) + (tap.fen ? '，点的 ' + yuan(tap.fen) + ' 包在里面' : '') : '一笔一笔记的加起来') + '</span>' +
      '<button type="button" class="btn btn-soft" id="dayTotal">' + (T ? '改总数' : '登记总收款') + '</button></div>' +
      '<div class="kv">' + kv('买材料', '<b>' + yuan(d.purchaseFen + d.fixedFen) + '</b>', '', 'a') + (d.oneTimeFen ? kv('工具大件', '<b>' + yuan(d.oneTimeFen) + '</b>', '', 'v') : '') +
      (A.costPct() === null ? '' : kv('预估利润', '<b>' + A.profitHtml(d.revenueFen) + '</b>', tip(A.costRule()), 'p')) + '</div>';

    var sold = Object.keys(d.byProduct).map(function (id) {
      var p = st.products.filter(function (x) { return x.id === id; })[0], sku = p && p.skus[0];
      return '<div class="dd-buy"><span>' + A.saleBubble({ skuId: sku && sku.id, productName: d.byProduct[id].name }, 24) + esc(d.byProduct[id].name) + '</span><b>' + d.byProduct[id].qty + ' ' + esc(A.unitOfProduct(id)) + '</b></div>';
    });
    if (sold.length) html += '<div class="dd-sub">卖了</div>' + sold.join('');
    var ses = C.PERIOD_KEYS.filter(function (k) { return d.sessions[k]; }).map(function (k) {
      return '<div class="c-' + A.PER_TONE[k] + '"><span>' + ic(PICON[k], 16) + PNAME[k] + '</span><b>' + yuan(d.sessions[k].revenueFen) + '</b></div>';
    });
    if (ses.length) html += '<div class="dd-sub">分时段</div><div class="kv dd-per">' + ses.join('') + '</div>';
    var buys = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === date; });
    if (buys.length || d.fixedFen) {
      html += '<div class="dd-sub">买的东西</div>' + buys.map(function (r) {
        return '<div class="dd-buy out"><span>' + bubble(A.buyIcon(r), 'o') + esc(A.purchaseText(r)) + (r.oneTime ? '<span class="ptag once">工具大件</span>' : '') +
          '</span><b>' + yuan(r.amountFen) + '</b></div>';
      }).join('') +
        (d.fixedFen ? '<div class="dd-buy out"><span>旧版固定开销</span><b>' + yuan(d.fixedFen) + '</b></div>' : '');
    }

    // 出摊时长 → 每小时收多少：点过「开始出摊 / 收摊」的按每一趟算（点某一趟能改时间、地点）；以前的日子还是手动填小时数
    // 不到 1 小时写“20 分钟”，不到半小时不算每小时收多少
    var mins = d.trips.reduce(function (n, t) { return n + C.tripMinutes(t, Date.now()); }, 0);
    var hText = d.trips.length && d.hours < 1 ? Math.round(mins) + ' 分钟' : d.hours + ' 小时';
    if (d.trips.length) html += '<div class="dd-sub">出摊' + (d.hours > 0 ? ' · 共 ' + hText : '') + '</div><div class="dd-trips">' + St.tripRows(d.trips) + '</div>';
    else html += '<div class="dd-sub">出摊时长</div>' + A.hoursRows(date);
    if (d.hours > 0) {
      html += '<div class="cheer">辛苦了 ' + hText + (d.revenueFen > 0 && d.hours >= 0.5 ? '，平均每小时收 ' + yuan(Math.round(d.revenueFen / d.hours / 100) * 100) : '') + '</div>';
    }
    html += '<button class="btn btn-ghost big wide" id="dayClose">关闭</button>';
    A.openSheet(html);

    $('dayClose').onclick = A.closeSheet;
    $('dayTotal').onclick = function () { A.openTotal(date); };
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
  function amtHtml(fen, isIn) { return '<span class="amt' + (isIn ? ' up' : ' out') + '">' + (isIn ? '+' : '-') + C.fmt(fen) + '</span>'; }
  function chev() { return '<span class="chev">' + ic('down', 18) + '</span>'; }
  function skuLabel(r) { return r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''); }
  function stockSold(r) { return Math.max(0, (Number(r.brought) || 0) - (Number(r.left) || 0)); }
  function detailList(st, rg) {
    var td = A.bizToday(), list = S.get().records.filter(function (r) { return !r.deleted && DTYPE[r.type] && r.date && r.date >= rg.from && r.date <= rg.to; }), now = td >= rg.from && td <= rg.to;
    if (!list.length && !now) return '';
    var byDay = {};
    list.forEach(function (r) { (byDay[r.date] = byDay[r.date] || []).push(r); });
    var dates = Object.keys(byDay).sort().reverse(), tripsBy = {};
    S.get().records.forEach(function (r) { if (!r.deleted && r.type === 'trip' && byDay[r.date]) (tripsBy[r.date] = tripsBy[r.date] || []).push(r); });
    var shown = dates.slice(0, state.dn);
    var rank = {}, ri = 0;
    st.products.forEach(function (p) {
      p.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; }).forEach(function (k) { rank[k.id] = ri++; });
    });
    list.forEach(function (r) { if (r.type === 'sale' && rank[r.skuId] === undefined) rank[r.skuId] = ri++; });
    var html = '<div class="sec" id="dayDetail">' + A.badge('book', 'a') + '<span>' + (state.range === 'week' ? '这一周' : Number(rg.from.slice(5, 7)) + '月') + '明细</span><small>点一笔能改、能删</small></div>';
    // 今天还没记账，也放一张「今天」，免得以为今天的账不在这里
    if (now && !byDay[td]) html += '<div class="card life-day biz-day today-day"><div class="ld-head"><span><b class="ld-today">今天</b>' + dateLabel(td) + '</span></div>' +
      '<p class="ld-empty">今天还没记账，记了就会出现在这里</p></div>';
    shown.forEach(function (date) {
      var rs = byDay[date].slice().sort(function (a, b) { return (b.at || b.ts || 0) - (a.at || a.ts || 0); });
      var outFen = 0, rows = [], group = {}, order = [];
      rs.forEach(function (r) {
        if (r.type === 'sale') {
          var g = group[r.skuId];
          if (!g) { g = group[r.skuId] = { r: r, qty: 0, fen: 0, n: 0 }; order.push(g); }
          g.qty += r.qty; g.fen += r.qty * r.priceFen; g.n++;
        }
      });
      // 先放卖的（按规格合并，和首页一样的顺序：商品先后、规格从便宜到贵），再放补记的营业额、盘点，最后是买的
      order.sort(function (a, b) { return rank[a.r.skuId] - rank[b.r.skuId]; });
      order.forEach(function (g) {
        var unit = A.unitOfProduct(g.r.productId);
        rows.push('<div class="list-item tap" data-dsale="' + date + '|' + esc(g.r.skuId) + '" role="button" tabindex="0">' +
          A.saleBubble(g.r) +
          '<div class="li-main"><span class="li-t">' + esc(skuLabel(g.r)) + '</span><span class="li-s">' + g.qty + ' ' + esc(unit) + (g.n !== g.qty ? ' · ' + g.n + ' 笔' : '') + '</span></div>' +
          amtHtml(g.fen, true) + chev() + '</div>');
      });
      // 登记过「一共收了」：这一天的营收按总数，放最上面
      var sumD = C.summarizeDay(rs.concat(tripsBy[date] || []), date, st, { now: Date.now() }), T = sumD.total;
      if (T) rows.unshift('<div class="list-item tap" data-dedit="' + T.id + '" role="button" tabindex="0">' + bubble('receipt', 'r') +
        '<div class="li-main"><span class="li-t">一共收了' + (T.note ? '<span class="li-note">' + esc(T.note) + '</span>' : '') + '</span><span class="li-s">' + (rows.length ? '下面点的包在里面' : '登记的总数') + '</span></div>' +
        amtHtml(T.amountFen, true) + chev() + '</div>');
      rs.forEach(function (r) {
        if (r.type === 'extra' && r.total) return;
        if (r.type === 'extra') {
          rows.push('<div class="list-item tap" data-dedit="' + r.id + '" role="button" tabindex="0">' + bubble('coinIn', 'o') +
            '<div class="li-main"><span class="li-t">另外多收的' + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '') + '</span><span class="li-s">' + (PNAME[r.session] || '') + '</span></div>' +
            amtHtml(r.amountFen, true) + chev() + '</div>');
        } else if (r.type === 'stock') {
          var sold = stockSold(r), fen = sold * (r.priceFen || 0);
          rows.push('<div class="list-item tap" data-dstock="' + r.id + '" role="button" tabindex="0">' + A.saleBubble(r) +
            '<div class="li-main"><span class="li-t">' + esc(skuLabel(r)) + '</span><span class="li-s">' + (PNAME[r.session] ? PNAME[r.session] + ' · ' : '') + '带 ' + (r.brought || 0) + ' 剩 ' + (r.left || 0) + ' · 卖了 ' + sold + ' ' + esc(A.unitOfProduct(r.productId)) + '</span></div>' +
            amtHtml(fen, true) + chev() + '</div>');
        }
      });
      rs.forEach(function (r) {
        if (r.type !== 'purchase') return;
        outFen += r.amountFen;
        rows.push('<div class="list-item tap" data-dedit="' + r.id + '" role="button" tabindex="0">' + bubble(A.buyIcon(r), 's') +
          '<div class="li-main"><span class="li-t">' + esc(A.purchaseText(r)) + '</span>' +
          (r.oneTime ? '<span class="li-s">工具大件</span>' : '') + '</div>' +
          amtHtml(r.amountFen, false) + chev() + '</div>');
      });
      html += '<div class="card life-day biz-day' + (date === td ? ' today-day' : '') + '"><div class="ld-head"><span>' + (date === td ? '<b class="ld-today">今天</b>' : '') + dateLabel(date) + '</span><span class="ld-sum">' +
        (sumD.revenueFen ? '<em class="up">收 ' + yuan(sumD.revenueFen) + '</em>' : '') + (outFen ? '<em>支 ' + yuan(outFen) + '</em>' : '') + '</span></div>' +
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
    return (r.total ? '一共收了 ' : '另外多收的 ') + yuan(r.amountFen);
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

  // ---------- 什么都没记的日子：补登那天一共收了多少，或者标没出摊 ----------
  function openBlank(date) {
    if (date === A.today()) { St.openRest(date, function () { render(); }); return; }
    A.openSheet('<h3>' + dateLabel(date) + '</h3><div class="center muted small" style="margin:-6px 0 12px">这天什么都没记</div>' +
      '<button class="btn btn-red big wide" id="blTotal">' + ic('receipt', 20) + '出摊了，补登一共收了多少</button>' +
      '<button class="btn btn-ghost big wide" id="blRest">那天没出摊</button>' +
      '<button class="link-btn wide-link muted-link" id="blClose">关闭</button>');
    $('blClose').onclick = A.closeSheet;
    $('blTotal').onclick = function () { A.openTotal(date); };
    $('blRest').onclick = function () { St.openRest(date, function () { render(); }); };
  }

  // ---------- 回本进度（从开张算起，不受上面时间段影响） ----------
  function paybackCard(st, td) {
    var p = C.payback(S.get().records, st, td, Date.now());
    if (p.investFen <= 0) return '';
    var rule = '投进去的钱 = ' + (p.same ? '开张投入 ' + yuan(p.equipmentFen) + '（和一笔一笔记的工具大件是同一批，只算一遍）'
        : '开张投入 ' + yuan(p.equipmentFen) + (p.oneTimeFen ? ' + 工具大件 ' + yuan(p.oneTimeFen) : '')) +
      '。已经收回 = 从开张到今天一共收的 ' + yuan(p.revenueFen) + ' − 买材料花的 ' + yuan(p.purchaseFen) + '，都是实打实的钱。' +
      (p.daysLeft ? '还要几天 = 还差的钱 ÷ 平均每个出摊日剩下的 ' + yuan(p.avgDailyFen) + (p.byPct ? '（最近 14 天营收按成本占 ' + A.costPct() + '% 估）' : '（从开张到现在平均）') + '。' +
        (p.calDaysLeft ? '按最近 30 天的出摊率 ' + Math.round(p.attendance.rate * 100) + '%，算上不出摊的日子，大约 ' + p.calDaysLeft + ' 天。' : '') : '');
    var html = '<div class="card pay-card">' + A.cardTitle('flag', 'y', '回本进度', rule, '从开张算起') +
      '<div class="pay-num">已经收回 <b>' + yuan(Math.max(0, p.earnedFen)) + '</b> / ' + yuan(p.investFen) + '</div>' +
      '<div class="pay-bar' + (p.reached ? ' done' : '') + '"><i style="width:' + Math.round(p.ratio * 100) + '%"></i></div>';
    if (p.reached) html += '<div class="cheer">已经全部回本！之后收的都是自己赚的</div>';
    else if (p.earnedFen < 0) html += '<div class="verdict">刚开张囤了不少货，收的还没盖过买材料的，多出几天摊就上来了。</div>';
    else if (p.daysLeft) {
      html += '<div class="verdict">照现在的速度，大约再出摊 <b class="up">' + p.daysLeft + '</b> 天回本</div>';
    }
    return html + A.equipAsk(st, p.oneTimeFen) + '</div>';
  }

  // ---------- 点击 ----------
  document.getElementById('page-ledger').addEventListener('click', function (e) {
    var bk = e.target.closest('[data-book]');
    if (bk) { if (bk.dataset.book !== state.book) { state.book = bk.dataset.book; render(); window.scrollTo(0, 0); } return; }
    if (e.target.closest('#goBackup')) { A.show('shop'); return; }
    if (e.target.closest('#goTidy')) { window.Tidy.open(); return; }
    if (state.book !== 'biz') return;
    var r = e.target.closest('[data-r]');
    if (r) {
      if (r.dataset.r === state.range) return;
      // 换成按周：看的是以前的月份，就从那个月最后一周看起
      if (r.dataset.r === 'week') { var me = C.monthCells(state.month).to, tdy = A.today(); state.week = C.rangeOf('week', state.range === 'month' && me < tdy ? me : tdy).from; }
      if (r.dataset.r === 'year' && state.range === 'month') state.year = state.month.slice(0, 4);
      state.range = r.dataset.r; state.ysel = null; state.dn = 7; render(); return;
    }
    var pg = e.target.closest('[data-pg]');
    if (pg && !pg.disabled) { turn(Number(pg.dataset.pg)); return; }
    if (e.target.closest('#pickM')) {
      window.Life.pickMonth({ cur: state.month, first: firstMonth(), last: A.today().slice(0, 7), cls: 'up', sum: revOf }, function (ym) { state.month = ym; state.dn = 7; render(); window.scrollTo(0, 0); });
      return;
    }
    var bm = e.target.closest('[data-bbm]');
    if (bm) { state.ysel = Number(bm.getAttribute('data-bbm')); render(); return; }
    var bg = e.target.closest('[data-bgo]');
    if (bg) {
      state.range = 'month'; state.month = bg.dataset.bgo; state.view = 'cal'; state.dn = 7; render(); window.scrollTo(0, 0);
      return;
    }
    var v = e.target.closest('[data-view]');
    if (v) { state.view = v.dataset.view; render(); return; }
    var dy = e.target.closest('[data-day]');
    if (dy) { openDay(dy.dataset.day); return; }
    var rd = e.target.closest('[data-rday]');
    if (rd) { openRestDay(rd.dataset.rday); return; }
    var bl = e.target.closest('[data-blank]');
    if (bl) { openBlank(bl.dataset.blank); return; }
    // 明细
    if (e.target.closest('[data-dmore]')) { state.dn += 7; render(); return; }
    var ds = e.target.closest('[data-dsale]');
    if (ds) { var pr = ds.dataset.dsale.split('|'); openSales(pr[0], pr[1]); return; }
    var dk = e.target.closest('[data-dstock]');
    if (dk) { openStock(dk.dataset.dstock); return; }
    var de = e.target.closest('[data-dedit]');
    if (de) { var rec = findRec(de.dataset.dedit); if (rec) { if (rec.type === 'extra' && rec.total) A.openTotal(rec.date); else window.Life.edit(rec); } return; }
  });
  // 用键盘（读屏）也能点开明细里的一行
  document.getElementById('page-ledger').addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.list-item.tap, .rank-row.tap')) { e.preventDefault(); e.target.click(); }
  });

  window.Ledger = { render: render, openDay: openDay, book: function () { return state.book; }, setBook: function (b) { state.book = b; } };
})();
