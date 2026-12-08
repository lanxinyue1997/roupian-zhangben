/*
 * ledger.js —— 账本页：总账、每天利润趋势图、早晚市对比、回本进度、每天明细
 * 算数交给 calc.js（summarizeRange / payback），这里只管显示。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App;
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic;

  var RANGES = [['week', '本周'], ['month', '本月'], ['lastMonth', '上月'], ['all', '全部']];
  var WEEK = '日一二三四五六';
  var COLOR_UP = '#c8302a', COLOR_DOWN = '#2f8f4e';   // 红赚绿亏（国内习惯）；正负也靠柱子朝上/朝下区分
  var state = { range: 'week', open: {} };

  function dateLabel(date) {
    var p = date.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Number(p[1]) + '月' + Number(p[2]) + '日 周' + WEEK.charAt(d.getDay());
  }
  function signCls(fen) { return fen >= 0 ? 'up' : 'down'; }

  // =====================================================
  function render() {
    var st = A.settings(), ci = A.costInfo(), td = A.today();
    var rg = C.rangeOf(state.range, td);
    var R = C.summarizeRange(S.get().records, st, rg.from, rg.to, ci.bySku);
    var html = '';

    if (A.needBackup()) {
      html += '<button class="hint warn backup-nag" id="goBackup">' + ic('save', 20) +
        (A.daysSinceBackup() === null ? '还没备份过' : '已经 ' + A.daysSinceBackup() + ' 天没备份了') +
        '，点这里去「经营中台」导出一份，免得手机清理后账本丢了 ›</button>';
    }

    html += '<div class="seg4" id="rangeSeg">' + RANGES.map(function (r) {
      return '<button data-r="' + r[0] + '"' + (state.range === r[0] ? ' class="on"' : '') + '>' + r[1] + '</button>';
    }).join('') + '</div>';

    if (!R.days.length) {
      html += '<div class="card empty">' + A.mascot(88) + '<p>这段时间还没有记账。<br>去「今日」卖一碗点一下，这里就有了。</p></div>';
    } else {
      html += summaryCard(R, rg);
      html += '<div class="card"><div class="card-title">' + ic('chart', 20) + '每天赚了多少</div><div class="chart" id="chart"></div></div>';
      html += sessionCard(R);
    }
    html += paybackCard(st, ci, td);
    if (R.days.length) html += dayList(R);

    $('page-ledger').innerHTML = html;
    if (R.days.length) drawChart(R);
  }

  // ---------- 总账 ----------
  function summaryCard(R, rg) {
    var t = R.totals;
    var rname = RANGES.filter(function (r) { return r[0] === state.range; })[0][1];
    var span = state.range === 'all' ? '从开张到今天' : dateLabel(rg.from).replace(/ 周./, '') + ' — ' + dateLabel(rg.to).replace(/ 周./, '');
    var loss = t.netProfitFen < 0;
    return '<div class="hero-card">' +
      '<div class="hero-lbl">' + rname + (loss ? '净亏' : '净赚') + '</div>' +
      '<div class="hero-num"><small>¥</small>' + C.fmt(Math.abs(t.netProfitFen)) + '</div>' +
      '<div class="hero-sub">' + span + ' · 净赚 = 营业收入 − 日常支出 − 一次性支出</div></div>' +
      '<div class="card"><div class="kv">' +
      kv('营业收入', yuan(t.revenueFen)) +
      kv('日常支出', yuan(t.purchaseFen + t.fixedFen), t.fixedFen ? '采购 ' + yuan(t.purchaseFen) + ' + 旧版固定开销 ' + yuan(t.fixedFen) : '肉、粉、燃气等') +
      kv('经营利润', yuan(t.realProfitFen)) +
      kv('一次性支出', yuan(t.oneTimeFen), '摊车、广告等') +
      '</div><div class="kv three">' +
      kv('出摊', t.operatingDays + ' 天') +
      kv('日均', t.avgBowls + ' ' + esc(A.mainUnit())) +
      kv('时薪', t.hourlyFen === null ? '—' : yuan(t.hourlyFen), t.hourlyFen === null ? '在每天明细里填时长' : '按填了时长的 ' + t.hours + ' 小时') +
      '</div></div>';
  }
  function kv(k, v, sub) {
    return '<div><span>' + k + '</span><b>' + v + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
  }

  // ---------- 趋势图（每天经营利润，柱子朝上=赚，朝下=亏） ----------
  function niceStep(span) {
    var raw = span / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    var n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  function drawChart(R) {
    var box = $('chart');
    var days = R.days.slice().reverse();          // 从早到晚
    var note = '';
    if (days.length > 31) { days = days.slice(-31); note = '只画了最近 31 天，完整的看下面每天明细。'; }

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
    box.innerHTML = svg + '<div class="chart-tip" hidden></div>' + (note ? '<div class="small muted">' + note + '</div>' : '') +
      '<div class="small muted">点一下柱子看那天的数字。柱子朝上是赚，朝下是亏。</div>';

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
      h.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') showTip(i, h); });
    });
  }

  // ---------- 早晚市对比 ----------
  function sessionCard(R) {
    var am = R.sessions.am, pm = R.sessions.pm;
    function col(name, x) {
      if (!x.count) return '<div class="cmp-col"><div class="cmp-h">' + name + '</div><div class="muted small">这段时间没出</div></div>';
      return '<div class="cmp-col"><div class="cmp-h">' + name + '</div>' +
        '<div><span>出摊</span><b>' + x.count + ' 场</b></div>' +
        '<div><span>平均每场营业额</span><b>' + yuan(x.avgRevenueFen) + '</b></div>' +
        '<div><span>平均每场赚</span><b class="' + signCls(x.avgProfitFen) + '">' + yuan(x.avgProfitFen) + '</b></div></div>';
    }
    var verdict = '';
    if (am.count && pm.count) {
      var diff = am.avgProfitFen - pm.avgProfitFen;
      var better = diff >= 0 ? '早市' : '晚市';
      verdict = Math.abs(diff) < 100 ? '早市和晚市差不多，都值得做。' : better + '平均每场多赚 ' + yuan(Math.abs(diff)) + '。';
      [['早市', am], ['晚市', pm]].forEach(function (x) {
        if (x[1].avgProfitFen < 0) verdict += x[0] + '平均每场在亏钱，值得想想还要不要做、或者能不能少些开销。';
      });
    } else if (am.count || pm.count) {
      verdict = '这段时间只出了' + (am.count ? '早市' : '晚市') + '，两场都出过才能比较。';
    }
    return '<div class="card"><div class="card-title">' + ic('sun', 20) + '早市值不值得做</div>' +
      '<div class="cmp">' + col(ic('sun', 18) + '早市', am) + col(ic('moon', 18) + '晚市', pm) + '</div>' +
      (verdict ? '<div class="verdict">' + verdict + '</div>' : '') +
      '<div class="small muted" style="margin-top:6px">买东西是按天记的，分不清哪场用的，所以每场赚多少 = 这场营业额 − 卖出份数 × 单份成本。' +
      A.tip('这里用的单份成本，就是计算器页里账本实测出来的成本。') + '</div></div>';
  }

  // ---------- 回本进度（从开张算起，不受上面时间段影响） ----------
  function paybackCard(st, ci, td) {
    var p = C.payback(S.get().records, st, td, ci.bySku);
    if (p.investFen <= 0) return '';
    var html = '<div class="card"><div class="card-title">' + ic('store', 20) + '回本进度<small>从开张算起</small></div>' +
      '<div class="pay-num">已经赚回 <b>' + yuan(Math.max(0, p.earnedFen)) + '</b> / ' + yuan(p.investFen) + '</div>' +
      '<div class="pay-bar' + (p.reached ? ' done' : '') + '"><i style="width:' + Math.round(p.ratio * 100) + '%"></i></div>' +
      '<div class="small muted" style="margin-top:6px">要回本的钱 = 开张设备 ' + yuan(p.equipmentFen) +
      (p.oneTimeFen ? ' + 一次性支出 ' + yuan(p.oneTimeFen) : '') + '</div>';
    if (p.reached) html += '<div class="cheer">已经全部回本！之后赚的都是自己的</div>';
    else if (p.earnedFen < 0) html += '<div class="hint">累计下来还是亏的，先把每天保本做到。</div>';
    else if (p.daysLeft) html += '<div class="hint">按最近每天平均赚 ' + yuan(p.avgDailyFen) + '，大约再出摊 <b>' + p.daysLeft + '</b> 天就回本了。</div>';
    return html + '</div>';
  }

  // ---------- 每天明细 ----------
  function dayList(R) {
    var html = '<div class="card"><div class="card-title">' + ic('today', 20) + '每天明细<small>点开看详情</small></div>';
    R.days.forEach(function (d) {
      var open = !!state.open[d.date];
      var icons = (d.sessions.am ? ic('sun', 15) : '') + (d.sessions.pm ? ic('moon', 15) : '');
      html += '<div class="day">' +
        '<button class="day-row' + (open ? ' open' : '') + '" data-day="' + d.date + '">' +
        '<span class="dl"><b>' + dateLabel(d.date) + '</b>' + (icons ? '<span class="ses">' + icons + '</span>' : '') +
        '<small>营业 ' + yuan(d.revenueFen) + (d.totalItems ? ' · ' + d.totalItems + ' 份' : '') + (Object.keys(d.sessions).length ? '' : ' · 没出摊') + '</small></span>' +
        '<span class="dr ' + signCls(d.realProfitFen) + '">' + yuan(d.realProfitFen) + ic('down', 18) + '</span></button>' +
        (open ? dayDetail(d) : '') + '</div>';
    });
    return html + '</div>';
  }

  function dayDetail(d) {
    var html = '<div class="day-detail">';
    var sold = Object.keys(d.byProduct).map(function (id) {
      return esc(d.byProduct[id].name) + ' ' + d.byProduct[id].qty + ' ' + esc(A.unitOfProduct(id));
    });
    if (sold.length) html += '<div class="dd-line"><span>卖了</span><b>' + sold.join('，') + '</b></div>';
    ['am', 'pm'].forEach(function (k) {
      var x = d.sessions[k]; if (!x) return;
      html += '<div class="dd-line"><span>' + (k === 'am' ? '早市' : '晚市') + '</span><b>营业 ' + yuan(x.revenueFen) + (x.fixedFen ? '，固定开销 ' + yuan(x.fixedFen) : '') + '</b></div>';
    });
    var buys = S.get().records.filter(function (r) { return !r.deleted && r.type === 'purchase' && r.date === d.date; });
    if (buys.length) {
      html += '<div class="dd-sub">买的东西</div>' + buys.map(function (r) {
        return '<div class="dd-buy"><span>' + esc(A.purchaseText(r)) + (r.oneTime ? ' <span class="ptag once">一次性</span>' : '') +
          '</span><b>' + yuan(r.amountFen) + '</b></div>';
      }).join('');
    }
    html += '<div class="formula">营业额 ' + yuan(d.revenueFen) + ' − 采购 ' + yuan(d.purchaseFen) + (d.fixedFen ? ' − 固定开销 ' + yuan(d.fixedFen) : '') +
      ' = <b>' + yuan(d.realProfitFen) + '</b>' + (d.oneTimeFen ? '<br>另有一次性支出 ' + yuan(d.oneTimeFen) + '（算在总账里）' : '') + '</div>';

    // 出摊时长 → 时薪
    var hrs = d.hours || '';
    html += '<div class="hours"><label>这天出摊干了几个小时？</label>' +
      '<input inputmode="decimal" data-hours="' + d.date + '" value="' + hrs + '" placeholder="例如 6.5">' + '</div>';
    if (d.hours > 0) {
      html += d.realProfitFen > 0
        ? '<div class="cheer" style="font-size:16px">今天辛苦了 ' + d.hours + ' 小时，相当于时薪 ' + yuan(Math.round(d.realProfitFen / d.hours)) + '</div>'
        : '<div class="cheer" style="font-size:16px">辛苦了 ' + d.hours + ' 小时，这天还没赚回来，下次加油</div>';
    }
    return html + '</div>';
  }

  // ---------- 点击 ----------
  document.getElementById('page-ledger').addEventListener('click', function (e) {
    var r = e.target.closest('[data-r]');
    if (r) { state.range = r.dataset.r; render(); return; }
    var dy = e.target.closest('[data-day]');
    if (dy) { state.open[dy.dataset.day] = !state.open[dy.dataset.day]; render(); return; }
    if (e.target.closest('#goBackup')) A.show('shop');
  });
  document.getElementById('page-ledger').addEventListener('change', function (e) {
    var inp = e.target.closest('[data-hours]'); if (!inp) return;
    var date = inp.dataset.hours;
    var h = Math.round(Number(inp.value || 0) * 10) / 10;
    if (!(h >= 0) || h > 24) { A.toast('请填 0 到 24 之间的小时数'); return; }
    S.get().records.forEach(function (x) { if (!x.deleted && x.type === 'hours' && x.date === date) S.remove(x.id); });
    if (h > 0) S.add({ type: 'hours', date: date, hours: h });
    render();
  });

  window.Ledger = { render: render };
})();
