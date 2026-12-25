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

  /** 一张能折叠的卡片 */
  function card(key, icon, title, tipText, body, small) {
    var f = folded(key);
    return '<div class="card bd-card' + (f ? ' folded' : '') + '" data-card="' + key + '">' +
      '<div class="card-title bd-t">' + ic(icon, 20) + '<span class="bd-name" data-fold="' + key + '">' + title + '</span>' + (tipText ? tip(tipText) : '') +
      (small ? '<small>' + small + '</small>' : '') +
      '<button type="button" class="bd-fold" data-fold="' + key + '" aria-expanded="' + !f + '" aria-label="' + (f ? '展开' : '收起') + title + '">' + ic('down', 20) + '</button></div>' +
      (f ? '' : '<div class="bd-body">' + body + '</div>') + '</div>';
  }

  function need(n, unit) { return '<span class="bd-need">再出摊 ' + n + ' ' + (unit || '次') + '就能看</span>'; }
  function num(x, d) { if (x === null || x === undefined) return '—'; var v = Math.round(x * Math.pow(10, d || 0)) / Math.pow(10, d || 0); return String(v); }
  function md(date) { var p = date.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
  function pctText(x) { return Math.round(x * 100) + '%'; }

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

  // ---------- 一句话结论 ----------
  function findCard(B) {
    var body = B.findings.length
      ? '<ul class="bd-find">' + B.findings.map(function (t) { return '<li>' + ic('flag', 18) + '<span>' + esc(t) + '</span></li>'; }).join('') + '</ul>'
      : '<div class="bd-empty">数据还不够下结论。多出几趟摊，这里会自动挑出最值得看的发现。</div>';
    return card('find', 'target', '最值得看的', '自动从下面的对比里挑：两边都至少出过 3 趟（星期几至少 2 天）、差距不小于 10% 的，按差距从大到小，最多 3 条。', body);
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

  // ---------- 时段对比 ----------
  function periodCard(B, mu) {
    var ps = C.PERIOD_KEYS.map(function (k) { return B.periods[k]; });
    var shown = ps.filter(function (p) { return p.n > 0; });
    if (!shown.length) return '';
    var best = null;
    ps.forEach(function (p) { if (p.hourOk && (!best || p.profitPerHourFen > best.profitPerHourFen)) best = p; });
    function col(p) {
      var h = '<div class="cmp-h">' + ic(PICON[p.key], 18) + p.name + (best === p && ps.filter(function (x) { return x.hourOk; }).length > 1 ? '<em class="bd-best">最赚</em>' : '') + '</div>';
      if (!p.n) return '<div class="cmp-col">' + h + '<div class="muted small">没出过</div></div>';
      if (!p.ok) return '<div class="cmp-col">' + h + '<div><span>出摊</span><b>' + p.n + ' 场</b></div>' + need(p.need) + '</div>';
      return '<div class="cmp-col">' + h +
        '<div><span>出摊</span><b>' + p.n + ' 场</b></div>' +
        '<div><span>每场卖</span><b>' + num(p.avgBowls, 1) + ' ' + esc(mu) + '</b></div>' +
        '<div><span>每场赚</span><b>' + yuan(p.avgProfitFen) + '</b></div>' +
        '<div><span>每小时卖</span><b>' + (p.hourOk ? num(p.bowlsPerHour, 1) + ' ' + esc(mu) : '—') + '</b></div>' +
        '<div><span>每小时赚</span><b class="hi">' + (p.hourOk ? yuan(p.profitPerHourFen) : '—') + '</b></div></div>';
    }
    var cols = ps.filter(function (p) { return p.n > 0 || p.key !== 'noon'; });
    return card('per', 'clock', '早市、午市、晚市',
      '每天的每个时段算一场。每场摆的时间长短不一样，所以主要看「每小时赚」。赚多少 = 营业额 − 卖出份数 × 单份成本（买东西按天记，分不清哪场用的）。每小时的数只算点过「开始出摊 / 收摊」的；以前没记时间的场次显示「—」不算进去。一个时段少于 3 场先不比。',
      '<div class="cmp' + (cols.length === 3 ? ' three' : '') + '">' + cols.map(col).join('') + '</div>');
  }

  // ---------- 一天里的高峰 ----------
  function peakCard(B, mu) {
    var pk = B.peak;
    if (!pk.hours.length) return '';
    if (!pk.ok) return card('peak', 'clock', '一天里几点最忙', '', '<div class="bd-empty">' + need(pk.need) + '（点「开始出摊」以后的才算）</div>');
    var max = 0; pk.hours.forEach(function (x) { if (x.avgBowls > max) max = x.avgBowls; });
    var bars = pk.hours.map(function (x) {
      var h = max ? Math.max(3, Math.round(x.avgBowls / max * 100)) : 3;
      var cls = x.hour === pk.busiest ? ' top' : (x.avgBowls < 2 ? ' quiet' : '');
      return '<div class="pk-c' + cls + '" title="' + x.hour + ' 点 平均 ' + num(x.avgBowls, 1) + ' ' + esc(mu) + '">' +
        '<span class="pk-v">' + (x.hour === pk.busiest ? num(x.avgBowls, 0) : '') + '</span><i style="height:' + h + '%"></i><span class="pk-h">' + x.hour + '</span></div>';
    }).join('');
    var quiet = pk.quiet.filter(function (h) { return h !== pk.busiest; });
    var text = (pk.busiest !== null ? '<div>最忙是 <b>' + pk.busiest + ' 点到 ' + (pk.busiest + 1) + ' 点</b>，平均卖 ' + num(pk.hours.filter(function (x) { return x.hour === pk.busiest; })[0].avgBowls, 1) + ' ' + esc(mu) + '，之前要准备好。</div>' : '') +
      (quiet.length ? '<div class="muted">每小时不到 2 ' + esc(mu) + '的冷清时候：' + quiet.map(function (h) { return h + ' 点'; }).join('、') + '</div>' : '');
    return card('peak', 'clock', '一天里几点最忙',
      '按钟点算平均每天卖几' + mu + '：只算那个钟点在摆摊的日子。只看出摊时按「+1」实时记的，补记的没有准确时间，不算。',
      '<div class="pk">' + bars + '</div><div class="bd-note">' + text + '</div>', pk.days + ' 天');
  }

  // ---------- 星期几 ----------
  function weekCard(B, mu) {
    var order = [1, 2, 3, 4, 5, 6, 0], rows = order.map(function (w) { return B.week[w]; });
    if (!rows.some(function (x) { return x.n; })) return '';
    var max = 0; rows.forEach(function (x) { if (x.ok && x.avgBowls > max) max = x.avgBowls; });
    var body = rows.map(function (x) {
      var right;
      if (!x.n) right = '<span class="muted small">没出过</span>';
      else if (!x.ok) right = '<span class="bd-need">' + x.n + ' 天，再出 1 天就能看</span>';
      else right = '<i class="wk-bar"><i style="width:' + (max ? Math.round(x.avgBowls / max * 100) : 0) + '%"></i></i><b>' + num(x.avgBowls, 0) + ' ' + esc(mu) + '</b><span class="wk-p">' + yuan(x.avgProfitFen) + '</span>';
      return '<div class="wk-row"><span class="wk-n">' + x.name + '</span>' + right + '</div>';
    }).join('');
    return card('week', 'cal', '星期几卖得好',
      '每个出摊日平均卖几' + mu + '、赚多少（经营利润）。同一个星期几少于 2 天先不比。', body);
  }

  // ---------- 地点对比 ----------
  function placeCard(B, mu) {
    if (!B.places.length) return card('place', 'pin', '在哪儿摆更好', '', '<div class="bd-empty">开始出摊时选个地点，这里就能比在哪儿摆更好卖。</div>');
    var body = B.places.map(function (p) {
      var stats = p.ok
        ? '<span>平均每趟 <b>' + num(p.avgBowls, 1) + '</b> ' + esc(mu) + '</span><span>每小时赚 <b class="hi">' + (p.profitPerHourFen === null ? '—' : yuan(p.profitPerHourFen)) + '</b></span>'
        : need(p.need);
      return '<div class="pl-stat"><div class="pls-h">' + ic('pin', 16) + '<b>' + esc(p.name) + '</b><span class="muted small">' + p.n + ' 趟 · 最近 ' + md(p.last) + '</span></div>' +
        '<div class="pls-v">' + stats + '</div></div>';
    }).join('');
    return card('place', 'pin', '在哪儿摆更好',
      '按出摊时选的地点分开算。每趟摆的时间不一样，主要看「每小时赚」（营业额 − 卖出份数 × 单份成本）。一个地点少于 3 趟先不比。', body);
  }

  // ---------- 卖什么 ----------
  function itemsCard(B) {
    var it = B.items;
    if (!it.ok) return '';
    var body = '';
    if (it.mainTotal) {
      body += '<div class="bd-sub">' + esc(it.mainName) + '：一共 ' + it.mainTotal + ' ' + esc(it.mainUnit) + '</div>' +
        it.sizes.map(function (x) {
          return '<div class="sz-row"><span class="sz-n">' + esc(x.name) + '</span><i class="wk-bar"><i style="width:' + Math.round(x.share * 100) + '%"></i></i><b>' + pctText(x.share) + '</b></div>';
        }).join('');
    }
    if (it.others.length) {
      body += '<div class="bd-sub">搭配卖的（平均每趟）</div>' + it.others.map(function (x) {
        return '<div class="sz-row"><span class="sz-n">' + esc(x.name) + '</span><b>' + num(x.perTrip, 1) + ' ' + esc(x.unit) + '</b><span class="muted small">共 ' + x.qty + ' ' + esc(x.unit) + '</span></div>';
      }).join('');
    }
    return card('items', 'soup', '卖什么', '碗型按卖出的碗数算占比。搭配商品 = 卖出总数 ÷ 出摊趟数（以前没点开始出摊的日子，按那天出了几场算）。', body, it.trips + ' 趟');
  }

  // ---------- 没出摊 ----------
  function restCard(B) {
    var r = B.rest;
    if (!r.days) return '';
    var names = {}; C.REST_REASONS.forEach(function (x) { names[x[0]] = x[1].split(' / ')[0]; });
    var chips = Object.keys(r.byReason).sort(function (a, b) { return r.byReason[b] - r.byReason[a]; }).map(function (k) {
      return '<span class="rs-chip">' + ic(window.Stall.REST_ICON[k] || 'dots', 16) + (names[k] || '其他') + ' ' + r.byReason[k] + ' 天</span>';
    }).join('');
    var body = '<div class="rs-top">没出摊 <b>' + r.days + '</b> 天' + (r.lostFen > 0 ? '，估计少赚 <b class="down">' + yuan(r.lostFen) + '</b>' : '') + '</div>' +
      '<div class="rs-chips">' + chips + '</div>';
    return card('rest', 'umbrella', '没出摊的日子', '在「今日」点「今天不出摊」或在账本日历上标的。估计少赚 = 没出摊天数 × 这段时间平均每个出摊日赚的钱。', body);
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
