/*
 * board.js —— 看板页：怎么摆收得多（都按营收比，不估成本）
 * 最上面三个答案（什么时候 / 哪里 / 星期几最好），下面每张卡就一个问题、一张图，戴皇冠的就是最好的。
 * 算数在 calc.js 的 boardData / boardOverview，这里只管显示。看不懂的，点最下面直接问小管家。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App;
  var $ = A.$, esc = A.esc, ic = A.ic, tip = A.tip;
  // 看板上都是平均数，到“元”就够了，不显示几角几分
  function yuan(fen) { return A.yuan(Math.round(fen / 100) * 100); }
  function num(x, d) { if (x === null || x === undefined) return '—'; var k = Math.pow(10, d || 0); return String(Math.round(x * k) / k); }
  function md(date) { var p = date.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
  function pctText(x) { return Math.round(x * 100) + '%'; }
  var PICON = { am: 'sunrise', noon: 'sun', pm: 'moon' }, PNAME = { am: '早市', noon: '午市', pm: '晚市' };
  var RANGES = [[7, '近 7 天'], [30, '近 30 天'], [0, '全部']];
  var ORDER = [1, 2, 3, 4, 5, 6, 0];   // 周一到周日
  var state = { days: 30 };

  /** 柱子的高：先留出上面写数字的地方，剩下的按比例分，不然高的几根会被挤成一样高 */
  function barH(v, max, label) { return 'height:calc((100% - ' + label + 'px) * ' + Math.max(0.03, Math.round(v / max * 1000) / 1000) + ')'; }
  /** 一张卡：一个问题（small 是右边的单位）+ 一张图 */
  var BADGE = { per: ['clock', 'a'], peak: ['chart', 'o'], place: ['pin', 'p'], week: ['cal', 'v'], items: ['soup', 'r'], rest: ['umbrella', 'n'] };   // 和最上面三个答案同色
  function card(key, title, small, tipText, body) {
    return '<div class="card bd-card" data-card="' + key + '">' + A.cardTitle(BADGE[key][0], BADGE[key][1], title, tipText, small) + '<div class="bd-body">' + body + '</div></div>';
  }
  var CROWN = '<svg class="crown" viewBox="0 0 24 18" aria-hidden="true"><path d="M2 5l5 4 5-8 5 8 5-4-2.4 11H4.4z" fill="#ffc531" stroke="#e29a00" stroke-width="1.4" stroke-linejoin="round"/></svg>';

  // =====================================================
  function render() {
    var page = $('page-calc'), st = A.settings(), td = A.today(), recs = S.get().records, now = Date.now();
    var from = '0000-00-00', prev = null;
    if (state.days) {
      from = C.dateMinus(td, state.days - 1);
      var pTo = C.dateMinus(from, 1);
      prev = C.boardOverview(recs, st, C.dateMinus(pTo, state.days - 1), pTo, now);
    }
    var B = C.boardData(recs, st, from, td, now);
    var seg = '<div class="seg bd-range" id="bdRange" role="tablist" aria-label="看多长时间">' + RANGES.map(function (r) {
      return '<button data-bdr="' + r[0] + '" role="tab" aria-selected="' + (state.days === r[0]) + '"' + (state.days === r[0] ? ' class="on"' : '') + '>' + r[1] + '</button>';
    }).join('') + '</div>';

    var empty = !B.overview.days && !B.overview.restDays, html;
    if (empty) {
      html = '<div class="card empty">' + A.mascot(80) + '<p>这段时间还没出过摊。<br>出几天摊，这里就能看出怎么摆收得多。</p></div>';
    } else {
      var P = rankPeriods(B), L = rankPlaces(B), W = rankWeek(B);
      html = answers(P, L, W) + periodCard(P) + peakCard(B) + placeCard(L) + weekCard(W) + itemsCard(B, st) + restCard(B) + askCard();
    }
    page.innerHTML = A.pageHead('看板', '', seg + (empty ? '<div class="head-sub head-empty">这段时间还没出过摊</div>' : overviewHead(B, prev))) +
      '<div class="pbody">' + html + '</div>';
  }

  // ---------- 红顶：平均每天收 + 出摊率环 + 出摊天数 / 每天卖 / 每小时收 ----------
  function overviewHead(B, prev) {
    var o = B.overview, p = prev || {}, sub = '';
    // 和前一段比；前一段没出过摊就不比
    if (prev && prev.days && o.avgRevenueFen !== null && p.avgRevenueFen) {
      var d = C.relDiff(o.avgRevenueFen, p.avgRevenueFen);
      if (d !== null) sub = Math.abs(d) < 0.005 ? '和前 ' + state.days + ' 天差不多' : '比前 ' + state.days + ' 天' + (d > 0 ? '多 ' : '少 ') + pctText(Math.abs(d));
    }
    var rate = o.rate === null ? '—' : Math.round(o.rate * 100);
    var side = '<div class="h-ring' + (o.rate === null ? ' none' : '') + '" role="img" aria-label="出摊率 ' + rate + (o.rate === null ? '' : '%') + '">' + A.ring(o.rate || 0, 80, 7, o.rate === null) +
      '<span class="r-in"><b>' + rate + (o.rate === null ? '' : '<small>%</small>') + '</b><small>出摊率</small></span></div>';
    var hero = A.heroBlock({
      label: '平均每天收' + tip('营收 ÷ 出摊天数。出摊率 = 出摊的天数 ÷（出摊 + 标了没出摊的天数）。每小时收按「开始出摊」到「收摊」的时间算。'),
      fen: o.avgRevenueFen === null ? 0 : Math.round(o.avgRevenueFen / 100) * 100, sub: sub, side: side
    });
    if (o.avgRevenueFen === null) hero = hero.replace(/<div class="h-num">[\s\S]*?<\/div>/, '<div class="h-num">—</div>');
    return hero + A.statsBlock([
      ['出摊', o.days + '<i class="u">天</i>', 'a', 'sun'],
      ['每天卖', o.avgBowls === null ? '—' : num(o.avgBowls) + '<i class="u">' + esc(B.items.mainUnit) + '</i>', 'v', 'soup'],
      ['每小时收', o.hourlyFen === null ? '—' : A.moneyB(Math.round(o.hourlyFen / 100) * 100), 'r', 'clock']
    ]);
  }

  // ---------- 三样排名：val 是用来比的数（null = 次数还不够） ----------
  /** 至少两样能比、差得出 5% 才算有「最好」 */
  function bestOf(list) {
    var q = list.filter(function (x) { return x.val !== null; }).sort(function (a, b) { return b.val - a.val; });
    if (q.length < 2) return null;
    var d = C.relDiff(q[0].val, q[1].val);
    return d === null || d >= 0.05 ? q[0] : null;
  }
  function rankPeriods(B) {
    var ps = C.PERIOD_KEYS.map(function (k) { return B.periods[k]; });
    // 多数没记出摊时间的老数据，就比「每场收」
    var hourly = ps.filter(function (p) { return p.hourOk; }).length >= 2 || !ps.some(function (p) { return p.ok && !p.hourOk; });
    var list = ps.filter(function (p) { return p.n > 0; }).map(function (p) {
      return { key: p.key, name: p.name, val: hourly ? (p.hourOk ? p.perHourFen : null) : (p.ok ? p.avgRevenueFen : null), need: p.need };
    });
    return { list: list, unit: hourly ? '每小时收' : '每场收', per: hourly ? '/时' : '/场', best: bestOf(list), ok: list.filter(function (x) { return x.val !== null; }).length };
  }
  function rankPlaces(B) {
    var named = B.places.filter(function (p) { return p.name !== '未填'; });
    var list = named.map(function (p) { return { name: p.name, val: p.ok ? p.perHourFen : null, need: p.need, n: p.n }; })
      .sort(function (a, b) { return a.val !== null || b.val !== null ? (a.val === null ? 1 : b.val === null ? -1 : b.val - a.val) : b.n - a.n; });
    return { list: list, best: bestOf(list), ok: list.filter(function (x) { return x.val !== null; }).length };
  }
  function rankWeek(B) {
    var list = ORDER.map(function (w) { var x = B.week[w]; return { name: x.name, n: x.n, val: x.ok ? x.avgRevenueFen : null }; });
    return { list: list, best: bestOf(list), ok: list.filter(function (x) { return x.val !== null; }).length };
  }

  // ---------- 三个答案：什么时候、哪里、星期几 ----------
  function answers(P, L, W) {
    function cell(icon, tone, q, best, unit, wait) {
      return '<div class="an-c c-' + tone + (best ? '' : ' wait') + '"><span class="an-ic">' + ic(icon, 24, 2.2) + '</span><small>' + q + '</small>' +
        '<b' + (best && best.name.length > 5 ? ' class="long"' : '') + '>' + (best ? esc(best.name) : '还看不出') + '</b>' +
        '<em>' + (best ? yuan(best.val) + unit : wait) + '</em></div>';
    }
    return '<div class="card an-card">' + A.cardTitle('spark', 'y', '怎么摆收得最多', '每样至少出过 3 趟（星期几至少 2 天）才拿来比，而且要差出 5% 才算分得出高低。摆得越久，看得越准。') + '<div class="an">' +
      cell(P.best ? PICON[P.best.key] : 'clock', 'a', '什么时候', P.best, P.per, P.ok > 1 ? '都差不多' : '再多摆几天') +
      cell('pin', 'p', '哪里', L.best, '/时', L.ok > 1 ? '都差不多' : L.list.length > 1 ? '再多摆几趟' : '换个地方试试') +
      cell('cal', 'v', '星期几', W.best, '/天', W.ok > 1 ? '都差不多' : '再多摆几天') + '</div></div>';
  }

  // ---------- 早市、午市、晚市：三根柱子 ----------
  function periodCard(P) {
    if (!P.ok) return '';
    var max = Math.max.apply(null, P.list.map(function (p) { return p.val || 1; }));
    return card('per', '哪个时段收得多', P.unit, '每个时段至少出过 3 场才比。早市、午市、晚市几点开始，在「店铺 → 更多设置」里改。',
      '<div class="sk" style="--n:' + P.list.length + '">' + P.list.map(function (p) {
        var top = p.val !== null ? '<span class="sk-v">' + yuan(p.val) + '</span><i class="sk-bar" style="' + barH(p.val, max, 50) + '"></i>'
          : '<span class="sk-v none">' + (p.need ? '还差 ' + p.need + ' 场' : '没记时间') + '</span><i class="sk-bar none"></i>';
        return '<div class="sk-c c-' + A.PER_TONE[p.key] + (p === P.best ? ' top' : '') + '"><div class="sk-plot">' + (p === P.best ? CROWN : '') + top + '</div><span class="sk-n">' + ic(PICON[p.key], 16) + p.name + '</span></div>';
      }).join('') + '</div>');
  }

  // ---------- 几点最忙：一个钟点一根，几乎没生意的钟点不画 ----------
  function peakCard(B) {
    var pk = B.peak;
    if (!pk.ok || pk.busiest === null) return '';
    var hs = pk.hours.filter(function (x) { return x.avgBowls >= 0.5 || x.hour === pk.busiest; }), max = 0;
    hs.forEach(function (x) { if (x.avgBowls > max) max = x.avgBowls; });
    return card('peak', '几点最忙', '平均卖几' + esc(B.items.mainUnit), '只算出摊时一份一份点「+1」的，补记的不知道是几点。几乎没生意的钟点没画出来。',
      '<div class="pk">' + hs.map(function (x) {
        return '<div class="pk-c c-' + A.PER_TONE[C.periodOf(new Date(2026, 0, 2, x.hour, 30).getTime(), A.settings().periods)] + (x.hour === pk.busiest ? ' top' : '') + '" title="' + x.hour + ' 点 平均 ' + num(x.avgBowls, 1) + ' ' + esc(B.items.mainUnit) + '">' +
          '<span class="pk-v">' + (x.hour === pk.busiest ? num(x.avgBowls, max < 10 ? 1 : 0) : '') + '</span><i style="' + barH(x.avgBowls, max, 42) + '"></i>' +
          '<span class="pk-h">' + x.hour + (hs.length <= 8 ? '点' : '') + '</span></div>';
      }).join('') + '</div><div class="pk-k">' + C.PERIOD_KEYS.map(function (k) { return '<span class="c-' + A.PER_TONE[k] + '"><i></i>' + PNAME[k] + '</span>'; }).join('') + '</div>');
  }

  // ---------- 哪里：一个地方一条 ----------
  function placeCard(L) {
    if (!L.list.length) return '';
    var max = Math.max.apply(null, L.list.map(function (p) { return p.val || 1; }));
    return card('place', '哪里收得多', '每小时收', '按「开始出摊」时选的地点分开算。一个地方至少去过 3 趟才比。',
      L.list.slice(0, 6).map(function (p) {
        return '<div class="hb pic c-' + A.placeTone(p.name) + (p === L.best ? ' top' : '') + '"><span class="hb-ic">' + ic('pin', 20, 2.2) + '</span><span class="hb-n">' + esc(p.name) + (p === L.best ? CROWN : '') + '</span>' +
          (p.val !== null ? '<b>' + yuan(p.val) + '</b><i class="hb-bar"><i style="width:' + Math.max(3, Math.round(p.val / max * 100)) + '%"></i></i>'
            : '<small>还差 ' + p.need + ' 趟</small>') + '</div>';
      }).join(''));
  }

  // ---------- 星期几：七根柱子 ----------
  function weekCard(W) {
    if (W.ok < 2) return '';
    var max = Math.max.apply(null, W.list.map(function (x) { return x.val || 1; }));
    return card('week', '星期几收得多', '平均一天收', '同一个星期几至少出过 2 天才比。',
      '<div class="w7">' + W.list.map(function (x) {
        return '<div class="w7-c c-v' + (x === W.best ? ' top' : '') + (x.val === null ? ' off' : '') + '"><div class="w7-plot">' + (x === W.best ? CROWN : '') +
          (x.val !== null ? '<span class="w7-v">' + Math.round(x.val / 100) + '</span><i class="w7-bar" style="' + barH(x.val, max, 44) + '"></i>' : '<i class="w7-bar none"></i>') +
          '</div><span class="w7-n">' + x.name.slice(1) + '</span></div>';
      }).join('') + '</div>');
  }

  // ---------- 哪样卖得多：从多到少，一样一条 ----------
  function itemsCard(B, st) {
    var it = B.items;
    if (!it.ok) return '';
    var sizes = it.sizes.map(function (x) { return { name: x.name, qty: x.qty, unit: it.mainUnit, sku: x.id }; });
    var rows = sizes.concat(it.others.map(function (x) { return { name: x.name, qty: x.qty, unit: x.unit }; }))
      .filter(function (x) { return x.qty > 0; }).sort(function (a, b) { return b.qty - a.qty; }).slice(0, 8);
    var max = rows[0].qty;
    return card('items', '哪样卖得多', '一共卖了', '', rows.map(function (x, i) {
      var f = x.sku && C.findSku(st, x.sku), key, own = f ? x.sku : st.products.filter(function (p) { return p.name === x.name; }).map(function (p) { return p.skus[0] && p.skus[0].id; })[0];
      if (f) key = A.prodIcon(f.product.name, f.product.skus.slice().sort(function (a, b) { return a.priceFen - b.priceFen; }).indexOf(f.sku), f.product.skus.length);
      else key = window.Icons.forProduct(x.name);
      return '<div class="hb pic c-' + A.skuTone(own) + (i === 0 && rows.length > 1 ? ' top' : '') + '"><span class="hb-ic">' + window.Icons.cat(key, 30) + '</span><span class="hb-n">' + esc(x.name) + (i === 0 && rows.length > 1 ? CROWN : '') + '</span>' +
        '<b>' + x.qty + '<i class="u">' + esc(x.unit) + '</i></b><i class="hb-bar"><i style="width:' + Math.max(3, Math.round(x.qty / max * 100)) + '%"></i></i></div>';
    }).join(''));
  }

  // ---------- 没出摊：一排小方块看哪天出了、哪天没出 ----------
  function restCard(B) {
    if (!B.rest.days || !state.days) return '';
    var ov = B.overview, worked = {}, cells = [];
    ov.R.days.forEach(function (d) { if (d.operated) worked[d.date] = true; });
    for (var i = state.days - 1; i >= 0; i--) {
      var d = C.dateMinus(B.to, i), cls = worked[d] ? 'w' : (ov.rest.byDate[d] ? 'r' : '');
      cells.push('<i class="' + cls + (i === 0 ? ' now' : '') + '" title="' + md(d) + (cls === 'w' ? ' 出摊' : cls === 'r' ? ' 没出摊' : ' 没记') + '"></i>');
    }
    return card('rest', '哪天没出摊', '没出摊 ' + B.rest.days + ' 天', '', '<div class="dots d' + state.days + '" role="img" aria-label="' + state.days + ' 天里出摊 ' + ov.days + ' 天，没出摊 ' + ov.restDays + ' 天">' + cells.join('') + '</div>' +
      '<div class="dots-k"><span><i class="w"></i>出摊</span><span><i class="r"></i>没出摊</span></div>');
  }

  // ---------- 不用自己看：点一下问小管家 ----------
  var ASKS = ['哪里摆最好', '几点去最好', '明天备多少料'];
  function askCard() {
    if (!window.AI) return '';
    return '<div class="card ask-card"><span class="ask-av">' + A.mascot(44) + '</span><div><b>不想自己看？问我</b><div class="ai-next">' +
      ASKS.map(function (t) { return '<button type="button" data-ask="' + t + '">' + t + '</button>'; }).join('') + '</div></div></div>';
  }

  $('page-calc').addEventListener('click', function (e) {
    var r = e.target.closest('[data-bdr]'), q = e.target.closest('[data-ask]');
    if (r) { state.days = Number(r.dataset.bdr); render(); }
    else if (q) window.AI.open({ ask: q.dataset.ask });
  });

  window.Board = { render: render };
})();
