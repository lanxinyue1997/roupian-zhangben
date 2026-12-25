/*
 * board.js —— 看板页（原来的「估算」）：怎么摆更赚钱
 * 时段、地点、星期几、一天里的高峰、卖什么、没出摊，最下面是原来估算页的「算一算」。
 * 算数在 calc.js 的 boardData / boardOverview，这里只管显示。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App;
  var $ = A.$, esc = A.esc, ic = A.ic, tip = A.tip;
  // 看板上都是平均数，到“元”就够了，不显示几角几分
  function yuan(fen) { return A.yuan(Math.round(fen / 100) * 100); }
  var PICON = { am: 'sunrise', noon: 'sun', pm: 'moon' };
  var RANGES = [[7, '近 7 天'], [30, '近 30 天'], [0, '全部']];
  var UI_KEY = 'zhangben-ui-v1';   // 折叠状态只存在这部手机上，不进备份
  var state = { days: 30 };

  // ---------- 折叠状态（记住） ----------
  function ui() { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; } }
  var DEFAULT_FOLDED = { calc: true };   // 「算一算」默认收起
  function folded(key) { var f = ui().fold || {}; return key in f ? !!f[key] : !!DEFAULT_FOLDED[key]; }
  function setFolded(key, v) {
    var u = ui(); u.fold = u.fold || {}; u.fold[key] = v;
    try { localStorage.setItem(UI_KEY, JSON.stringify(u)); } catch (e) { /* 存不了就算了 */ }
  }

  /**
   * 一张能折叠的卡片：最上面一行小字是模块名（点了收起 / 展开），
   * 接着一句大字说结论（收起来也看得到），再下面是图和明细。
   * o = { head: 结论, sub: 补一句, body: 图, small: 右上角小字 }
   */
  function card(key, title, tipText, o) {
    var f = folded(key);
    return '<div class="card bd-card' + (f ? ' folded' : '') + '" data-card="' + key + '">' +
      '<div class="bd-t"><span class="bd-name" data-fold="' + key + '">' + title + '</span>' + (tipText ? tip(tipText) : '') +
      (o.small ? '<small>' + o.small + '</small>' : '') +
      '<button type="button" class="bd-fold" data-fold="' + key + '" aria-expanded="' + !f + '" aria-label="' + (f ? '展开' : '收起') + title + '">' + ic('down', 20) + '</button></div>' +
      (o.head ? '<div class="bd-h" data-fold="' + key + '">' + o.head + '</div>' : '') +
      (f ? '' : (o.sub ? '<div class="bd-s">' + o.sub + '</div>' : '') + (o.body ? '<div class="bd-body">' + o.body + '</div>' : '')) + '</div>';
  }

  function need(n, unit) { return '<span class="bd-need">再出摊 ' + n + ' ' + (unit || '次') + '就能看</span>'; }
  function num(x, d) { if (x === null || x === undefined) return '—'; var v = Math.round(x * Math.pow(10, d || 0)) / Math.pow(10, d || 0); return String(v); }
  function md(date) { var p = date.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
  function pctText(x) { return Math.round(x * 100) + '%'; }
  /** 结论里要看的数：标红、用数字字体 */
  function n(x) { return '<b class="hl">' + x + '</b>'; }
  /** calc 写好的一句话（「晚市每小时比午市多赚 124%」）：把百分比、钱、前后有空格的数标出来 */
  function hl(text) {
    return String(text).split(/(\d+(?:\.\d+)?%|¥\d[\d.]*| \d+(?:\.\d+)? )/).map(function (x, i) {
      return i % 2 ? n(esc(x)) : esc(x);
    }).join('');
  }
  /** a 比 b 多多少：「多 12%」；差不到 5% 说「差不多」 */
  function more(a, b) {
    var d = C.relDiff(a, b);
    if (d === null) return '';
    return d < 0.05 ? '差不多' : '多 ' + n(pctText(d));
  }

  // =====================================================
  function render() {
    var page = $('page-calc'), st = A.settings(), ci = A.costInfo(), td = A.today(), recs = S.get().records, now = Date.now();
    var from, prev = null;
    if (state.days) {
      from = C.dateMinus(td, state.days - 1);
      var pTo = C.dateMinus(from, 1);
      prev = C.boardOverview(recs, st, C.dateMinus(pTo, state.days - 1), pTo, ci.bySku, now);
    } else {
      from = '0000-00-00';
    }
    var B = C.boardData(recs, st, from, td, ci.bySku, now);
    var mu = B.items.mainUnit;

    var seg = '<div class="seg bd-range" id="bdRange" role="tablist" aria-label="看多长时间">' + RANGES.map(function (r) {
      return '<button data-bdr="' + r[0] + '" role="tab" aria-selected="' + (state.days === r[0]) + '"' + (state.days === r[0] ? ' class="on"' : '') + '>' + r[1] + '</button>';
    }).join('') + '</div>';

    var empty = !B.overview.days && !B.overview.restDays;
    var html = '';
    if (empty) {
      html += '<div class="card empty">' + A.mascot(80) + '<p>这段时间还没出过摊。<br>在「今日」点「开始出摊」、卖几碗，这里就会帮你看怎么摆更赚钱。</p></div>';
    } else {
      html += findCard(B) + periodCard(B, mu) + peakCard(B, mu) + weekCard(B, mu) + placeCard(B, mu) + itemsCard(B) + restCard(B);
    }

    // 算一算：原来估算页的全部功能
    var cf = folded('calc');
    html += '<button type="button" class="bd-sec" data-fold="calc" aria-expanded="' + !cf + '">' + ic('calc', 20) + '<span>算一算</span>' +
      '<small>成本、卖多少赚多少、回本</small>' + ic('down', 20) + '</button>' +
      '<div id="calcBody"' + (cf ? ' hidden' : '') + '></div>';
    page.innerHTML = A.pageHead('看板', '', seg + (empty ? '<div class="head-sub head-empty">这段时间还没出过摊</div>' : overviewHead(B, prev))) +
      '<div class="pbody">' + html + '</div>';
    if (!cf) A.renderCalcBody($('calcBody'));
  }

  // ---------- 一句话结论：第一条用大字，其余跟在下面 ----------
  var TIP_FIND = '自动从下面的对比里挑：两边都至少出过 3 趟（星期几至少 2 天）、差距不小于 10% 的，按差距从大到小，最多 3 条。';
  function findCard(B) {
    var f = B.findings;
    if (!f.length) return card('find', '最值得看的', TIP_FIND, { head: '数据还不够下结论', sub: '多出几趟摊，这里会自动挑出最值得看的发现。' });
    return card('find', '最值得看的', TIP_FIND, {
      head: '<span class="bd-flag">' + ic('flag', 20) + '</span>' + hl(f[0]),
      body: f.length > 1 ? '<ul class="bd-find">' + f.slice(1).map(function (t) { return '<li>' + ic('flag', 16) + '<span>' + hl(t) + '</span></li>'; }).join('') + '</ul>' : ''
    });
  }

  // ---------- 经营概况（在红顶里）：平均每天赚 + 出摊率环 + 出摊天数 / 每天卖 / 时薪 ----------
  function overviewHead(B, prev) {
    var o = B.overview, unit = B.items.mainUnit, p = prev || {};
    // 和前一段比：↑12% / ↓6% / 差不多；前一段没出过摊（或没有这项数）就不比
    function cmp(cur, old) {
      if (!prev || !prev.days || cur === null || old === null || old === undefined) return '';
      var d = C.relDiff(cur, old);
      if (d === null) return '';
      if (Math.abs(d) < 0.005) return '差不多';
      return (d > 0 ? '↑' : '↓') + pctText(Math.abs(d));
    }
    function delta(t) { return t ? '<em class="h-d">' + t + '</em>' : ''; }
    var c0 = cmp(o.avgProfitFen, p.avgProfitFen);
    var sub = c0 ? (c0 === '差不多' ? '和前 ' + state.days + ' 天差不多' : '比前 ' + state.days + ' 天' + (c0.charAt(0) === '↑' ? '多 ' : '少 ') + c0.slice(1)) : '';
    var rule = '出摊率 = 出摊天数 ÷（出摊天数 + 标了没出摊的天数），没记的日子不算。平均每天赚 = 经营利润（营业额 − 买东西）÷ 出摊天数。时薪只算点过「开始出摊 / 收摊」或填过时长的日子。' +
      (state.days ? '↑↓ 是和再往前 ' + state.days + ' 天比。' : '');
    var side = o.rate === null
      ? '<div class="h-ring none" role="img" aria-label="出摊率：标了没出摊的日子才能算">' + A.ring(0, 80, 7, true) + '<span class="r-in"><b>—</b><small>出摊率</small></span></div>'
      : '<div class="h-ring" role="img" aria-label="出摊率 ' + pctText(o.rate) + '">' + A.ring(o.rate, 80, 7) + '<span class="r-in"><b>' + Math.round(o.rate * 100) + '<small>%</small></b><small>出摊率</small></span></div>';
    var avg = o.avgProfitFen === null ? null : Math.round(o.avgProfitFen / 100) * 100;
    var hero = A.heroBlock({
      label: (avg !== null && avg < 0 ? '平均每天亏' : '平均每天赚') + tip(rule),
      fen: avg === null ? 0 : avg, sub: sub, side: side
    });
    if (avg === null) hero = hero.replace(/<div class="h-num">[\s\S]*?<\/div>/, '<div class="h-num">—</div>');
    return hero + A.statsBlock([
      ['出摊', o.days + '<i class="u">天</i>', delta(cmp(o.days, p.days))],
      ['每天卖', o.avgBowls === null ? '—' : num(o.avgBowls, 1) + '<i class="u">' + esc(unit) + '</i>', delta(cmp(o.avgBowls, p.avgBowls))],
      ['时薪', o.hourlyFen === null ? '—' : A.moneyB(Math.round(o.hourlyFen / 100) * 100), o.hourlyFen === null ? '<em class="h-d">收摊后才算</em>' : delta(cmp(o.hourlyFen, p.hourlyFen))]
    ]);
  }

  var TIP_PER = '每天的每个时段算一场。每场摆的时间长短不一样，所以主要看「每小时赚」。赚多少 = 营业额 − 卖出份数 × 单份成本（买东西按天记，分不清哪场用的）。每小时的数只算点过「开始出摊 / 收摊」的；以前没记时间的场次显示「—」不算进去。一个时段少于 3 场先不比。';
  // ---------- 时段对比：三根柱子比「每小时赚」（没记时间的老数据比「每场赚」），下面对齐一张小表 ----------
  function periodCard(B, mu) {
    var ps = C.PERIOD_KEYS.map(function (k) { return B.periods[k]; });
    if (!ps.some(function (p) { return p.n > 0; })) return '';
    var cols = ps.filter(function (p) { return p.n > 0 || p.key !== 'noon'; });
    var hourly = ps.filter(function (p) { return p.hourOk; }).length >= 2;
    var per = hourly ? '每小时' : '每场';
    function val(p) { return hourly ? (p.hourOk ? p.profitPerHourFen : null) : (p.ok ? p.avgProfitFen : null); }
    var okc = cols.filter(function (p) { return val(p) !== null; }).sort(function (a, b) { return val(b) - val(a); });
    var best = okc.length > 1 ? okc[0] : null, max = okc.length ? Math.max(1, val(okc[0])) : 1;
    var head, sub = '';
    if (okc.length > 1) {
      head = best.name + '最赚，' + per + ' ' + n(yuan(val(best)));
      var m = more(val(best), val(okc[okc.length - 1]));
      sub = m === '差不多' ? '几个时段差不多' : '比' + okc[okc.length - 1].name + m;
    } else if (okc.length === 1) {
      head = okc[0].name + per + '赚 ' + n(yuan(val(okc[0])));
      sub = '别的时段再出几场就能比';
    } else {
      // 一个时段都不够 3 场：不画空柱子，说一句出过几场
      return card('per', '早市、午市、晚市', TIP_PER, {
        head: '再出几场就能比哪个时段好',
        sub: '已经出过：' + cols.filter(function (p) { return p.n; }).map(function (p) { return p.name + ' ' + p.n + ' 场'; }).join('、') + '。每个时段出够 3 场就能比'
      });
    }
    var sky = '<div class="sk"><span class="sk-k">' + per + '赚</span>' + cols.map(function (p) {
      var v = val(p), top;
      if (v !== null) top = '<span class="sk-v">' + yuan(v) + '</span><i class="sk-bar" style="height:' + Math.max(4, Math.round(v / max * 100)) + '%"></i>';
      else if (!p.n) top = '<span class="sk-v none">没出过</span>';
      else if (!p.ok) top = '<span class="sk-v none">再出 ' + p.need + ' 场</span><i class="sk-bar none"></i>';
      else top = '<span class="sk-v none">—</span>';
      return '<div class="sk-c' + (p === best ? ' top' : '') + '"><div class="sk-plot">' + top + '</div>' +
        '<span class="sk-n">' + ic(PICON[p.key], 16) + p.name + '</span></div>';
    }).join('') + '</div>';
    var rows = [
      ['出摊', function (p) { return p.n ? p.n + ' 场' : '—'; }],
      ['每场卖', function (p) { return p.ok ? num(p.avgBowls, 1) + ' ' + esc(mu) : '—'; }],
      hourly ? ['每场赚', function (p) { return p.ok ? yuan(p.avgProfitFen) : '—'; }] : ['每小时赚', function (p) { return p.hourOk ? yuan(p.profitPerHourFen) : '—'; }],
      ['每小时卖', function (p) { return p.hourOk ? num(p.bowlsPerHour, 1) + ' ' + esc(mu) : '—'; }]
    ];
    var table = '<div class="sk-tb">' + rows.map(function (r) {
      return '<div class="sk-r"><span>' + r[0] + '</span>' + cols.map(function (p) { return '<b>' + r[1](p) + '</b>'; }).join('') + '</div>';
    }).join('') + '</div>';
    return card('per', '早市、午市、晚市', TIP_PER, { head: head, sub: sub, body: '<div style="--n:' + cols.length + '">' + sky + table + '</div>' });
  }

  // ---------- 一天里的高峰 ----------
  function peakCard(B, mu) {
    var pk = B.peak;
    if (!pk.hours.length) return '';
    var TIP = '按钟点算平均每天卖几' + mu + '：只算那个钟点在摆摊的日子。只看出摊时按「+1」实时记的，补记的没有准确时间，不算。';
    if (!pk.ok) return card('peak', '一天里几点最忙', TIP, { head: '再出摊 ' + n(pk.need) + ' 次就能看', sub: '点「开始出摊」以后的才算' });
    var max = 0; pk.hours.forEach(function (x) { if (x.avgBowls > max) max = x.avgBowls; });
    var bars = pk.hours.map(function (x) {
      var h = max ? Math.max(3, Math.round(x.avgBowls / max * 100)) : 3;
      var cls = x.hour === pk.busiest ? ' top' : (x.avgBowls < 2 ? ' quiet' : '');
      return '<div class="pk-c' + cls + '" title="' + x.hour + ' 点 平均 ' + num(x.avgBowls, 1) + ' ' + esc(mu) + '">' +
        '<span class="pk-v">' + (x.hour === pk.busiest ? num(x.avgBowls, 0) : '') + '</span><i style="height:' + h + '%"></i><span class="pk-h">' + x.hour + '</span></div>';
    }).join('');
    var quiet = pk.quiet.filter(function (h) { return h !== pk.busiest; });
    var top = pk.busiest === null ? null : pk.hours.filter(function (x) { return x.hour === pk.busiest; })[0];
    return card('peak', '一天里几点最忙', TIP, {
      head: top ? n(pk.busiest) + ' 点到 ' + n(pk.busiest + 1) + ' 点最忙' : '还看不出哪个钟点最忙',
      sub: (top ? '平均卖 ' + num(top.avgBowls, 1) + ' ' + esc(mu) + '，之前要准备好' : '') +
        (quiet.length ? '<br><span class="bd-q">冷清（每小时不到 2 ' + esc(mu) + '）：' + quiet.map(function (h) { return h + ' 点'; }).join('、') + '</span>' : ''),
      body: '<div class="pk">' + bars + '</div>', small: pk.days + ' 天'
    });
  }

  // ---------- 星期几：一周七根柱子，上面平均卖几碗，下面平均赚多少 ----------
  function weekCard(B, mu) {
    var order = [1, 2, 3, 4, 5, 6, 0], rows = order.map(function (w) { return B.week[w]; });
    if (!rows.some(function (x) { return x.n; })) return '';
    var TIP_WEEK = '每个出摊日平均卖几' + mu + '、赚多少（经营利润）。同一个星期几少于 2 天先不比，柱子画成虚线。';
    var ok = rows.filter(function (x) { return x.ok; }).sort(function (a, b) { return b.avgBowls - a.avgBowls; });
    var best = ok.length > 1 ? ok[0] : null, max = ok.length ? Math.max(1, ok[0].avgBowls) : 1;
    var head, sub = '';
    if (ok.length > 1) {
      var low = ok[ok.length - 1];
      head = best.name + '卖得最好，平均 ' + n(num(best.avgBowls, 0)) + ' ' + esc(mu);
      sub = '最少是' + low.name + '，平均 ' + num(low.avgBowls, 0) + ' ' + esc(mu);
    } else if (!ok.length) {
      // 哪个星期几都不够 2 天（比如只看近 7 天）：七根空柱子没意思，说一句就好
      return card('week', '星期几卖得好', TIP_WEEK, { head: '同一个星期几出够 2 天就能比', sub: '再出一两个星期就能看出来' });
    } else {
      head = '同一个星期几出够 2 天就能比';
    }
    var body = '<div class="w7">' + rows.map(function (x) {
      var top;
      if (x.ok) top = '<span class="w7-v">' + num(x.avgBowls, 0) + '</span><i class="w7-bar" style="height:' + Math.max(4, Math.round(x.avgBowls / max * 100)) + '%"></i>';
      else if (x.n) top = '<span class="w7-v none">' + x.n + '天</span><i class="w7-bar none"></i>';
      else top = '<span class="w7-v none">—</span>';
      return '<div class="w7-c' + (x === best ? ' top' : '') + (x.ok ? '' : ' off') + '"><div class="w7-plot">' + top + '</div>' +
        '<span class="w7-n">' + x.name.slice(1) + '</span><span class="w7-p">' + (x.ok ? yuan(x.avgProfitFen) : '') + '</span></div>';
    }).join('') + '</div><div class="bd-legend">柱子上是平均卖几' + esc(mu) + '，下面是平均赚多少</div>';
    return card('week', '星期几卖得好', TIP_WEEK, { head: head, sub: sub, body: body });
  }

  // ---------- 地点：按每小时赚排名 ----------
  function placeCard(B, mu) {
    var TIP = '按出摊时选的地点分开算。每趟摆的时间不一样，主要看「每小时赚」（营业额 − 卖出份数 × 单份成本）。一个地点少于 3 趟先不比。';
    if (!B.places.length) return card('place', '在哪儿摆更好', TIP, { head: '开始出摊时选个地点', sub: '这里就能比在哪儿摆更好卖' });
    function v(p) { return p.ok && p.profitPerHourFen !== null ? p.profitPerHourFen : null; }
    var list = B.places.slice().sort(function (a, b) {
      var x = v(a), y = v(b);
      if (x !== null || y !== null) return x === null ? 1 : y === null ? -1 : y - x;
      return b.n - a.n;
    });
    var okl = list.filter(function (p) { return v(p) !== null; });
    var max = okl.length ? Math.max(1, v(okl[0])) : 1, head, sub = '';
    if (okl.length > 1) {
      var m = more(v(okl[0]), v(okl[okl.length - 1]));
      sub = m === '差不多' ? '几个地方差不多' : '比' + esc(okl[okl.length - 1].name) + m;
      head = esc(okl[0].name) + '最赚，每小时 ' + n(yuan(v(okl[0])));
    } else if (okl.length === 1) {
      head = esc(okl[0].name) + '每小时赚 ' + n(yuan(v(okl[0])));
      sub = '别的地方出够 3 趟就能比';
    } else {
      head = '每个地方出够 3 趟就能比';
    }
    var k = 0;
    var body = list.map(function (p) {
      var x = v(p), rank = x !== null ? ++k : 0;
      var meta = p.n + ' 趟' + (p.ok ? ' · 每趟 ' + num(p.avgBowls, 1) + ' ' + esc(mu) : '') + ' · 最近 ' + md(p.last);
      return '<div class="plr' + (rank === 1 && okl.length > 1 ? ' top' : '') + '">' +
        '<span class="plr-k">' + (rank || ic('pin', 16)) + '</span>' +
        '<span class="plr-m"><b>' + esc(p.name) + '</b><small>' + meta + '</small></span>' +
        (x !== null ? '<span class="plr-v"><b>' + yuan(x) + '</b><small>/时</small></span>' : need(p.need, '趟')) +
        (x !== null ? '<i class="plr-bar"><i style="width:' + Math.max(3, Math.round(x / max * 100)) + '%"></i></i>' : '') + '</div>';
    }).join('');
    return card('place', '在哪儿摆更好', TIP, { head: head, sub: sub, body: body });
  }

  // ---------- 卖什么：碗型一根分段条，搭配的看每趟卖几个 ----------
  var SHADES = ['#f6c4b5', '#ee8c74', '#d6362b', '#a8241c', '#7c1a14'];
  function itemsCard(B) {
    var it = B.items;
    if (!it.ok) return '';
    var sizes = it.sizes.filter(function (x) { return x.qty > 0; });
    var top = sizes.slice().sort(function (a, b) { return b.qty - a.qty; })[0];
    var head, sub = '', body = '';
    if (sizes.length > 1) {
      head = esc(top.name) + '卖得最多，占 ' + n(pctText(top.share));
      sub = esc(it.mainName) + '一共 ' + it.mainTotal + ' ' + esc(it.mainUnit);
    } else if (it.mainTotal) {
      head = esc(it.mainName) + '一共 ' + n(it.mainTotal) + ' ' + esc(it.mainUnit);
    } else {
      head = '一共出了 ' + n(it.trips) + ' 趟';
    }
    if (sizes.length > 1) {
      var shade = sizes.length <= 3 ? [SHADES[0], SHADES[1], SHADES[2]] : SHADES;
      body += '<div class="mix" role="img" aria-label="' + esc(sizes.map(function (x) { return x.name + ' ' + pctText(x.share); }).join('，')) + '">' +
        sizes.map(function (x, i) { return '<i style="flex:' + x.qty + ';background:' + shade[i % shade.length] + '"></i>'; }).join('') + '</div>' +
        '<div class="mix-k">' + sizes.map(function (x, i) {
          return '<span><i style="background:' + shade[i % shade.length] + '"></i><b>' + esc(x.name) + '</b>' + pctText(x.share) + '<small>' + x.qty + ' ' + esc(it.mainUnit) + '</small></span>';
        }).join('') + '</div>';
    }
    if (it.others.length) {
      body += '<div class="bd-sub">搭配卖的，平均每趟</div><div class="ot">' + it.others.map(function (x) {
        return '<div class="ot-c"><span class="ot-ic">' + window.Icons.cat(window.Icons.forProduct(x.name), 24) + '</span><span class="ot-t"><small>' + esc(x.name) + '</small>' +
          '<b>' + num(x.perTrip, 1) + '<i>' + esc(x.unit) + '</i></b><small>共 ' + x.qty + ' ' + esc(x.unit) + '</small></span></div>';
      }).join('') + '</div>';
    }
    return card('items', '卖什么', '碗型按卖出的碗数算占比。搭配商品 = 卖出总数 ÷ 出摊趟数（以前没点开始出摊的日子，按那天出了几场算）。',
      { head: head, sub: sub, body: body, small: it.trips + ' 趟' });
  }

  // ---------- 没出摊：一排小方块看哪天出了、哪天没出 ----------
  function restCard(B) {
    var r = B.rest;
    if (!r.days) return '';
    var names = {}; C.REST_REASONS.forEach(function (x) { names[x[0]] = x[1].split(' / ')[0]; });
    var chips = Object.keys(r.byReason).sort(function (a, b) { return r.byReason[b] - r.byReason[a]; }).map(function (k) {
      return '<span class="rs-chip">' + ic(window.Stall.REST_ICON[k] || 'dots', 16) + (names[k] || '其他') + ' ' + r.byReason[k] + ' 天</span>';
    }).join('');
    var strip = '';
    if (state.days) {
      var ov = B.overview, worked = {}, cells = [];
      ov.R.days.forEach(function (d) { if (d.operated) worked[d.date] = true; });
      for (var i = state.days - 1; i >= 0; i--) {
        var d = C.dateMinus(B.to, i), cls = worked[d] ? 'w' : (ov.rest.byDate[d] ? 'r' : '');
        cells.push('<i class="' + cls + (i === 0 ? ' now' : '') + '" title="' + md(d) + (cls === 'w' ? ' 出摊' : cls === 'r' ? ' 没出摊' : ' 没记') + '"></i>');
      }
      strip = '<div class="dots d' + state.days + '" role="img" aria-label="' + state.days + ' 天里出摊 ' + ov.days + ' 天，没出摊 ' + ov.restDays + ' 天">' + cells.join('') + '</div>' +
        '<div class="dots-k"><span><i class="w"></i>出摊</span><span><i class="r"></i>没出摊</span><span><i></i>没记</span></div>';
    }
    return card('rest', '没出摊的日子', '在「今日」点「今天不出摊」或在账本日历上标的。估计少赚 = 没出摊天数 × 这段时间平均每个出摊日赚的钱。', {
      head: '没出摊 ' + n(r.days) + ' 天',
      sub: r.lostFen > 0 ? '估计少赚 <b class="down">' + yuan(r.lostFen) + '</b>' : '',
      body: strip + '<div class="rs-chips">' + chips + '</div>'
    });
  }

  // ---------- 点击：时间范围、折叠 ----------
  $('page-calc').addEventListener('click', function (e) {
    var r = e.target.closest('[data-bdr]');
    if (r) { state.days = Number(r.dataset.bdr); render(); return; }
    var f = e.target.closest('[data-fold]');
    if (f) {
      var key = f.dataset.fold;
      setFolded(key, !folded(key));
      render();
      if (key === 'calc' && !folded('calc')) { var b = document.querySelector('#page-calc .bd-sec'); if (b) b.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    }
  });

  window.Board = { render: render };
})();
