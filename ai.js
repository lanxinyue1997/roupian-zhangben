/*
 * ai.js —— AI 记账：说一句话，DeepSeek 帮你拆成一笔一笔的账。
 *   - 首页最上面有入口；点开是一个聊天页
 *   - AI 只负责“听懂”，记什么由 ai-core.js 检查；记上的每一笔都是一张卡片，能「删」能「改」
 *   - v23 起它看得到、动得了整本账（记、改、删、找回、出摊时间、货架、目标、成本占几成……），每件事都能「撤销」；
 *     一次动 10 笔以上的先列出来，点了「就这么办」才动
 *   - DeepSeek 的钥匙只存在这部手机里（单独的地方），不跟着备份文件发出去
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App, Core = window.AiCore, I = window.Icons;
  var V = window.Voice;   // 按住说话
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic;

  var KEY = 'zhangben-ai-v1';             // 钥匙、模型、聊天记录：只在这部手机
  var DEF = { base: 'https://api.deepseek.com', model: '' };   // 模型留空 = 自动：先用新的，不行再用老名字
  var MODELS = ['deepseek-flash', 'deepseek-chat'], PIC_MODEL = 'deepseek-flash';
  var MAX_MSGS = 80, ASK_OVER = 10, DETAIL_DAYS = 62;
  var PER = { am: '早市', noon: '午市', pm: '晚市' };
  var WEEK = '日一二三四五六';

  // ---------- 本机设置 ----------
  function cfg() {
    var c = {};
    try { c = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { c = {}; }
    if (!Array.isArray(c.msgs)) c.msgs = [];
    return c;
  }
  function saveCfg(c) {
    if (c.msgs.length > MAX_MSGS) c.msgs = c.msgs.slice(-MAX_MSGS);
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* 存不下就算了 */ }
  }
  /** 小管家记住的家里的事：[{ id: 'm1', text }]，只在这部手机 */
  function facts() { var f = cfg().facts; return Array.isArray(f) ? f : []; }
  function putFact(c, f) { if (!Array.isArray(c.facts)) c.facts = []; c.facts.push(f); if (c.facts.length > 40) c.facts.shift(); }
  function hasKey() { return !!cfg().key; }
  function maskKey(k) { return k ? k.slice(0, 3) + '…' + k.slice(-4) : ''; }

  // ---------- 给 AI 看的“账本情况” ----------
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function md(d) { return Number(d.slice(5, 7)) + '-' + pad(Number(d.slice(8))); }
  function wday(d) { return '周' + WEEK.charAt(new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8))).getDay()); }
  function skuText(r) { return r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''); }

  /** look：小管家说要翻的账 { from, to, find } */
  function context(look) {
    var st = A.settings(), td = A.today(), now = new Date(), recs = S.get().records;
    var ctx = {
      today: td, bizToday: A.bizToday(), weekday: '周' + WEEK.charAt(now.getDay()), nowHM: pad(now.getHours()) + ':' + pad(now.getMinutes()),
      periods: st.periods, mainSkuId: st.mainSkuId,
      products: st.products.filter(function (p) { return p.skus.length; }).map(function (p) {
        return { id: p.id, name: p.name, unit: p.unit, mode: p.mode, skus: p.skus.map(function (s) { return { id: s.id, name: s.name, priceFen: s.priceFen }; }) };
      }),
      purchaseCats: A.buyCats().map(function (c) { return [c[0], c[1]]; }),
      lifeOut: window.Life.cats('out').map(function (c) { return [c[0], c[1], window.Life.subsOf('out', c[0]).slice(0, 8)]; }),
      lifeIn: window.Life.cats('in').map(function (c) { return [c[0], c[1], window.Life.subsOf('in', c[0]).slice(0, 8)]; }),
      allProductNames: st.products.map(function (p) { return p.name; }),
      facts: facts(), buyNames: A.buyTiles().use.concat(A.buyTiles().once).map(function (x) { return x[0]; }),
      callName: (cfg().callName || '').trim(), extra: (cfg().extra || '').trim(),
      recIds: {}, totals: {}
    };
    var cur = window.Stall.current(), rest = window.Stall.restOn(ctx.bizToday);
    ctx.tripText = cur ? '现在正在出摊（' + A.hhmm(cur.startTs) + ' 开始' + (window.Stall.placeName(cur) ? '，在' + window.Stall.placeName(cur) : '') + '）。' : rest ? '今天标了没出摊（' + window.Stall.restText(rest) + '）。' : '现在没在出摊。';
    recs.forEach(function (r) { if (!r.deleted && r.type === 'extra' && r.total) ctx.totals[r.date] = 1; });
    // 哪一段算不出来就不给那一段，别的照给
    [settingText, detailText, auditText, boardText, screenText, summaryText].forEach(function (f) {
      try { f(ctx, recs, st); } catch (e) { if (window.console) console.warn('小管家', e); }
    });
    if (look) try { lookText(ctx, recs, st, look); } catch (e) { /* 翻不出来就算了 */ }
    return ctx;
  }

  function settingText(ctx, recs, st) {
    var L = [], g = C.goalOf(st.goal), c = st.costPct, p = A.costPct();
    L.push('每天目标：' + (g ? (g.type === 'bowls' ? '卖 ' + g.bowls + ' ' + A.mainUnit() : '营收 ' + yuan(g.revenueFen)) : '没设'));
    L.push('成本占几成：' + (p === null ? '没填过（所以预估利润不显示数）' : p + '%（' + (c.by === 'ai' ? '你估的' + (c.why ? '：' + c.why : '') : '家里人自己填的') + '）'));
    L.push('开张投入：' + (st.equipmentFen ? yuan(st.equipmentFen) : '没填') + (st.equipSame === true ? '（和工具大件是同一批，只算一遍）' : st.equipSame === false ? '（和工具大件是两回事，加起来算）' : ''));
    var pl = window.Stall.places().map(function (x) { return x.name; });
    L.push('出摊地点：' + (pl.length ? pl.join('、') : '没加过'));
    ctx.setText = '设置：' + L.join('；') + '。';
  }

  /** 一笔账写成一行（不带编号） */
  function lineOf(r, st) {
    var f, t;
    if (r.type === 'trip') {
      t = window.Stall.placeName(r);
      return '出摊 ' + A.hhmm(r.startTs) + ' 到 ' + (r.endTs ? A.hhmm(r.endTs) + '，' + C.durText(C.tripMinutes(r, Date.now())) : '现在（还没收摊）') + (t ? '，在' + t : '') + (r.auto ? '（自动开始的）' : '');
    }
    if (r.type === 'extra') return (r.total ? '登记一共收了 ' : '另外多收的 ') + yuan(r.amountFen) + (r.total ? '' : ' ' + (PER[r.session] || '')) + (r.note ? '（' + r.note + '）' : '') + lateNote(r);
    if (r.type === 'sale') return '卖 ' + skuText(r) + '×' + r.qty + ' ' + yuan(r.qty * r.priceFen) + ' ' + (PER[r.session] || '') + (r.noTime ? '' : ' ' + A.hhmm(r.at || r.ts)) + (r.via === 'ai' ? '（你记的）' : '');
    if (r.type === 'stock') return '盘点 ' + skuText(r) + ' 带 ' + r.brought + ' 剩 ' + (r.left === null || r.left === undefined ? '还没填' : r.left) + (C.stockSold(r) > 0 ? '，卖了 ' + yuan(C.stockSold(r) * (r.priceFen || 0)) : '');
    if (r.type === 'purchase') return '买 ' + A.purchaseText(r) + ' ' + yuan(r.amountFen) + (r.oneTime ? '（工具大件）' : '（材料）') + lateNote(r);
    if (r.type === 'rest') return '标了没出摊：' + window.Stall.restText(r);
    if (r.type === 'goal') { var g = C.goalOf({ type: r.goalType, bowls: r.bowls, revenueFen: r.revenueFen, profitFen: r.profitFen }); return '单独设了这天的目标' + (g ? '：' + (g.type === 'bowls' ? g.bowls + ' ' + A.mainUnit() : yuan(g.revenueFen)) : ''); }
    if (r.type === 'life') { f = cardInfo(r); return (f.loan ? '借还：' : '家里：') + f.title + ' ' + (f.isIn ? '+' : '-') + yuan(f.fen); }
    return '';
  }
  // 不是当天记的，说一声是哪天补的（查重复、补错日子时有用）
  function lateNote(r) { var d = C.localDate(r.ts || 0); return r.ts && d !== r.date ? '，' + md(d) + ' ' + A.hhmm(r.ts) + ' 记的' : ''; }

  /** 把一批账按天写出来，带编号；卖的同一天、同一规格、同一时段、同一价钱的合成一行（编号连着） */
  function writeDays(ctx, list, st, recs, single) {
    var byDay = {}, out = [], ORDER = { rest: 0, trip: 1, goal: 2, extra: 3, sale: 4, stock: 5, purchase: 6, life: 7 };
    list.forEach(function (r) { (byDay[r.date] = byDay[r.date] || []).push(r); });
    function key(r) {
      if (ctx.byId[r.id]) return ctx.byId[r.id];
      var k = 'k' + (++ctx.kn);
      ctx.recIds[k] = { id: r.id, type: r.type, date: r.date, dir: r.dir, cat: r.cat, total: !!r.total, note: r.note || '', who: r.who || '', sub: r.sub || '' };
      return (ctx.byId[r.id] = k);
    }
    Object.keys(byDay).sort().reverse().forEach(function (date) {
      var rs = byDay[date].sort(function (a, b) { return ORDER[a.type] - ORDER[b.type] || (a.startTs || a.at || a.ts || 0) - (b.startTs || b.at || b.ts || 0); });
      var d = C.summarizeDay(recs, date, st, { now: Date.now() }), head = [];
      if (d.operated) head.push('营收 ' + yuan(d.revenueFen) + (d.total ? '（登记的总数，点的有 ' + yuan(d.tapFen) + '）' : ''), '卖 ' + d.totalItems + ' 份');
      if (d.purchaseFen) head.push('买材料 ' + yuan(d.purchaseFen));
      if (d.oneTimeFen) head.push('工具大件 ' + yuan(d.oneTimeFen));
      out.push('【' + date + ' ' + wday(date) + '】' + head.join('，'));
      var groups = {}, rows = [];
      rs.forEach(function (r) {
        if (r.type !== 'sale' || (single && date === ctx.bizToday)) { rows.push([r]); return; }
        var k = [r.skuId, r.session, r.priceFen, r.trip || ''].join('|');
        if (groups[k]) groups[k].push(r); else rows.push(groups[k] = [r]);
      });
      rows.forEach(function (g) {
        if (g.length === 1) { out.push(key(g[0]) + '|' + lineOf(g[0], st)); return; }
        var ks = g.map(key), qty = 0, t = [];
        g.forEach(function (r) { qty += r.qty; if (!r.noTime) t.push(r.at || r.ts); });
        t.sort();
        var run = ks.every(function (k, i) { return !i || Number(k.slice(1)) === Number(ks[i - 1].slice(1)) + 1; });
        out.push((run ? ks[0] + '~' + ks[ks.length - 1] : ks.join(',')) + '|卖 ' + skuText(g[0]) + ' ' + g.length + ' 笔共 ' + qty + ' ' + A.unitOfProduct(g[0].productId) + ' ' + yuan(qty * g[0].priceFen) + ' ' + (PER[g[0].session] || '') +
          (t.length ? ' ' + A.hhmm(t[0]) + (t.length > 1 ? '～' + A.hhmm(t[t.length - 1]) : '') : ''));
      });
    });
    return out.join('\n');
  }
  var KINDS = /^(sale|extra|purchase|life|stock|trip|rest|goal)$/;
  function detailText(ctx, recs, st) {
    ctx.byId = {}; ctx.kn = 0;
    var live = recs.filter(function (r) { return !r.deleted && r.date && KINDS.test(r.type); });
    var from = live.length > 1500 ? C.dateMinus(ctx.today, DETAIL_DAYS - 1) : '0000-00-00';
    var list = live.filter(function (r) { return r.date >= from; });
    ctx.recentRange = from === '0000-00-00' ? '从开张到现在，全部' : from + ' 到今天，更早的要用 look 翻';
    ctx.recent = writeDays(ctx, list, st, recs, true);
    var gone = recs.filter(function (r) { return r.deleted && KINDS.test(r.type) && Date.now() - (r.deletedTs || 0) < 7 * 86400000; })
      .sort(function (a, b) { return b.deletedTs - a.deletedTs; }).slice(0, 15);
    if (gone.length) ctx.recent += '\n最近 7 天删掉的（能找回）：\n' + gone.map(function (r) {
      var k = 'k' + (++ctx.kn); ctx.recIds[k] = { id: r.id, type: r.type, date: r.date, dir: r.dir, cat: r.cat, total: !!r.total, gone: true };
      return k + '|' + r.date + ' ' + lineOf(r, st);
    }).join('\n');
  }
  function auditText(ctx, recs, st) {
    ctx.audit = C.audit(recs, st, ctx.today, Date.now()).map(function (x) {
      var ks = x.ids.map(function (id) { return ctx.byId[id]; }).filter(Boolean);
      return '- ' + x.text + (ks.length ? ' [' + ks.join(',') + ']' : '');
    }).join('\n');
    // 像是记错了地方的（账本页那条黄色提醒说的也是这些）
    var odd = window.Tidy.all().slice(0, 60).map(function (x) {
      var r = rec(x.id), p = x.patch, k = ctx.byId[x.id]; if (!r || !k) return '';
      return '- [' + k + '] ' + md(r.date) + ' ' + lineOf(r, st) + ' → ' + (x.del ? '同一天记了两遍，问问要不要删' : x.rule === 'loan' ? 'to=loan cat=' + p.cat + (p.who ? ' who=' + p.who : '，不知道是谁，要问') : x.rule === 'stall' ? 'to=stall' : x.rule === 'home' ? 'to=home cat=' + p.cat : x.rule === 'tool' ? 'tool=true' : 'cat=' + p.cat);
    }).filter(Boolean).join('\n');
    if (odd) ctx.audit = [ctx.audit, '像是记错地方的（箭头后面是该怎么改）：\n' + odd].filter(Boolean).join('\n');
  }
  function lookText(ctx, recs, st, look) {
    var live = recs.filter(function (r) {
      if (r.deleted || !r.date || !KINDS.test(r.type) || r.date < look.from || r.date > look.to) return false;
      return !look.find || lineOf(r, st).indexOf(look.find) >= 0;
    });
    var buy = 0, tool = 0, sold = 0, qty = 0, home = 0, homeIn = 0, n = 0, eggs = 0, by = {}, lo = { lend: 0, collect: 0, borrow: 0, repay: 0 };
    live.forEach(function (r) {
      if (r.type === 'purchase') {
        if (r.oneTime) tool += r.amountFen; else buy += r.amountFen;
        var k = A.purchaseText(r), x = by[k] || (by[k] = { n: 0, fen: 0 }); x.n++; x.fen += r.amountFen;
      } else if (r.type === 'stock') eggs += C.inFen(r);
      else if (r.type === 'sale') { sold += r.qty * r.priceFen; qty += r.qty; }
      else if (r.type === 'life' && C.isLoan(r)) lo[r.cat] += r.amountFen;
      else if (r.type === 'life') { if (r.dir === 'in') homeIn += r.amountFen; else home += r.amountFen; }
      n++;
    });
    var T = look.find ? null : C.summarizeRange(recs, st, look.from, look.to, Date.now()).totals;
    var sum = [];
    if (T) sum.push('营收 ' + yuan(T.revenueFen), '出摊 ' + T.operatingDays + ' 天');
    if (qty) sum.push('点的一共 ' + qty + ' 份 ' + yuan(sold));
    if (eggs) sum.push('盘点卖掉的 ' + yuan(eggs));
    if (buy) sum.push('材料 ' + yuan(buy));
    if (tool) sum.push('工具大件 ' + yuan(tool));
    if (buy && tool) sum.push('买东西合计 ' + yuan(buy + tool));
    if (home) sum.push('家里支出 ' + yuan(home));
    if (homeIn) sum.push('家里收入 ' + yuan(homeIn));
    if (lo.lend) sum.push('别人借走 ' + yuan(lo.lend));
    if (lo.collect) sum.push('别人还我 ' + yuan(lo.collect));
    if (lo.borrow) sum.push('我借来 ' + yuan(lo.borrow));
    if (lo.repay) sum.push('我还掉 ' + yuan(lo.repay));
    var shown = live.sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 1500);
    ctx.looked = (look.from === '0000-00-00' ? '从开张' : look.from) + ' 到 ' + look.to + (look.find ? '，带「' + look.find + '」的' : '') + '：共 ' + n + ' 笔。合计：' + (sum.join('，') || '没有') + '。\n' +
      (Object.keys(by).length ? '买的按名字：' + Object.keys(by).sort(function (a, b) { return by[b].fen - by[a].fen; }).slice(0, 60).map(function (k) { return k + ' ' + by[k].n + ' 笔 ' + yuan(by[k].fen); }).join('、') + '。\n' : '') + writeDays(ctx, shown, st, recs, false);
  }
  /** 首页上她正看着的那几个数 */
  function screenText(ctx, recs, st) {
    var d = C.summarizeDay(recs, ctx.bizToday, st, { now: Date.now() }), est = C.estProfit(d.revenueFen, st), g = C.progress(d, st), L = [];
    L.push('今天营收 ' + yuan(d.revenueFen) + (d.total ? '（登记的总数 ' + yuan(d.total.amountFen) + '，点的 ' + yuan(d.tapFen) + '）' : '（点的和补记的加起来）'));
    L.push('今天卖了 ' + d.totalItems + ' 份' + (d.totalItems ? '：' + Object.keys(d.bySku).map(function (k) { return d.bySku[k].name + ' ' + d.bySku[k].qty; }).join('、') : ''));
    L.push('今天买材料 ' + yuan(d.purchaseFen) + (d.oneTimeFen ? '，工具大件 ' + yuan(d.oneTimeFen) : ''));
    L.push('预估利润 ' + (est === null ? '首页没有这一格（还没填成本占几成）' : '约 ' + yuan(est) + '（营收 × ' + (100 - A.costPct()) + '%）'));
    if (g) L.push('目标 ' + (g.type === 'bowls' ? g.target + ' 份，还差 ' + g.bowlsLeft + ' 份' : yuan(g.targetFen) + (g.reached ? '，到了' : '，还差 ' + yuan(g.gapFen))));
    ctx.screen = L.join('\n');
  }
  function summaryText(ctx, recs, st) {
    var L = [], bd = ctx.bizToday, now = Date.now(), td = ctx.today;
    function row(name, from, to) {
      var t = C.summarizeRange(recs, st, from, to, now).totals, est = C.estProfit(t.revenueFen, st), buy = t.purchaseFen + t.fixedFen;
      L.push(name + '：营收 ' + yuan(t.revenueFen) + '，买材料 ' + yuan(buy) + '，剩下 ' + yuan(t.revenueFen - buy) + (t.oneTimeFen ? '，工具大件 ' + yuan(t.oneTimeFen) + '，连工具也扣掉剩 ' + yuan(t.revenueFen - buy - t.oneTimeFen) : '') + '，出摊 ' + t.operatingDays + ' 天' +
        (t.operatingDays ? '，平均每天收 ' + yuan(t.avgRevenueFen) + '、卖主打 ' + t.avgBowls + ' 份' : '') + (t.hours >= 0.5 ? '，每小时收 ' + yuan(t.hourlyFen) : '') + (est !== null ? '，预估利润约 ' + yuan(est) : ''));
      return t;
    }
    var wk = C.rangeOf('week', bd), mo = C.rangeOf('month', bd), lm = C.rangeOf('lastMonth', bd);
    var y0 = C.dateMinus(bd, 1), a0 = row('今天', bd, bd), a1 = row('昨天', y0, y0), gap = a0.revenueFen - a1.revenueFen;
    L.push('今天比昨天' + (gap === 0 ? '一样' : (gap > 0 ? '多收 ' : '少收 ') + yuan(Math.abs(gap))) + '（今天可能还没收完）');
    row('上周（' + md(C.dateMinus(wk.from, 7)) + ' 到 ' + md(C.dateMinus(wk.from, 1)) + '）', C.dateMinus(wk.from, 7), C.dateMinus(wk.from, 1));
    row('本周（' + md(wk.from) + ' 起）', wk.from, wk.to);
    row('本月', mo.from, mo.to);
    row('上个月', lm.from, lm.to);
    var all = row('从开张到今天', '0000-00-00', td);
    // 更早的按月给个总数
    var first = recs.reduce(function (m, r) { return !r.deleted && r.date && r.date < m ? r.date : m; }, td).slice(0, 7), y = Number(lm.from.slice(0, 4)), m = Number(lm.from.slice(5, 7));
    for (var i = 0; i < 24; i++) {
      if (--m < 1) { m = 12; y--; }
      var ym = y + '-' + pad(m); if (ym < first) break;
      row(ym, ym + '-01', ym + '-31');
    }
    var p = C.payback(recs, st, td, now);
    if (p.investFen > 0) L.push('回本：投进去 ' + yuan(p.investFen) + '，已经收回 ' + yuan(p.earnedFen) + '（营收 ' + yuan(p.revenueFen) + ' − 买材料 ' + yuan(p.purchaseFen) + '），' + (p.reached ? '回本了' : '还差 ' + yuan(p.leftFen) + (p.daysLeft ? '，照现在大概还要出摊 ' + p.daysLeft + ' 天' : '')));
    var by = {}, names;
    recs.forEach(function (r) { if (!r.deleted && r.type === 'purchase' && !r.oneTime) { var k = A.purchaseText(r), x = by[k] || (by[k] = { n: 0, fen: 0, last: '' }); x.n++; x.fen += r.amountFen; if (r.date > x.last) x.last = r.date; } });
    names = Object.keys(by).sort(function (a, b) { return by[b].fen - by[a].fen; });
    if (names.length) ctx.buys = '从开张到现在材料一共 ' + yuan(all.purchaseFen) + (all.revenueFen ? '，是营收的 ' + Math.round(all.purchaseFen / all.revenueFen * 100) + '%（囤的货也在里面）' : '') + '：' +
      names.slice(0, 40).map(function (k) { return k + ' ' + yuan(by[k].fen) + (by[k].n > 1 ? '（' + by[k].n + ' 次）' : ''); }).join('、') + (names.length > 40 ? '……' : '');
    var Lm = C.summarizeLife(recs, td.slice(0, 7) + '-01', td);
    L.push('本月家里：支出 ' + yuan(Lm.outFen) + '，收入 ' + yuan(Lm.inFen));
    var byCat = {};
    recs.forEach(function (r) { if (!r.deleted && r.type === 'life' && r.dir === 'out' && !C.isLoan(r) && r.date >= td.slice(0, 7) + '-01' && r.date <= td) byCat[r.cat] = (byCat[r.cat] || 0) + r.amountFen; });
    var top = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; }).slice(0, 5);
    if (top.length) L.push('本月家里花得多的：' + top.map(function (k) { return window.Life.findCat('life', 'out', k)[1] + ' ' + yuan(byCat[k]); }).join('、'));
    var ln = C.loanSummary(recs);
    if (ln.owe.length) L.push('我还欠：' + ln.owe.map(function (x) { return x.who + ' ' + yuan(x.fen); }).join('、'));
    if (ln.owed.length) L.push('别人还欠我：' + ln.owed.map(function (x) { return x.who + ' ' + yuan(x.fen); }).join('、'));
    ctx.loans = loansText(recs, ln);
    var bk = A.daysSinceBackup();
    L.push('上次存备份：' + (bk === null ? '还没存过' : bk === 0 ? '今天' : bk + ' 天前'));
    ctx.summary = L.join('\n');
  }
  // 借钱还钱：每个人借了几笔几天、还了多少、还差多少都算好，再把每一笔从早到晚列出来，免得它自己数错
  function loansText(recs, ln) {
    return Object.keys(ln.people).slice(0, 30).map(function (w) {
      var B = C.loanBook(recs, w), T = [];
      [['out', w + '找我借的', w + '还', '还欠我'], ['in', '我找' + w + '借的', '我还', '我还欠']].forEach(function (k) {
        var s = B[k[0]], l = B.list.filter(function (x) { return x.side === k[0]; });
        if (!l.length) return;
        T.push(k[1] + '：一共借了 ' + s.upN + ' 笔 ' + yuan(s.upFen) + '（分 ' + s.upDays + ' 天），' + (s.downN ? k[2] + '了 ' + s.downN + ' 笔 ' + yuan(s.downFen) : '还没还过') + '，' + (s.leftFen ? k[3] + ' ' + yuan(s.leftFen) : '还清了') + '。' +
          (l.length > 40 ? '最近 40 笔：' : '每一笔：') + l.slice(-40).map(function (x) { return (x.r.date.slice(0, 4) === A.today().slice(0, 4) ? '' : x.r.date.slice(0, 4) + '年') + Number(x.r.date.slice(5, 7)) + '月' + Number(x.r.date.slice(8)) + '日' + (x.up ? ' 借 ' : ' 还 ') + yuan(x.r.amountFen) + (x.r.note ? '（' + x.r.note + '）' : ''); }).join('、'));
      });
      return T.join('\n');
    }).join('\n');
  }
  // 看板（近 30 天）的数，用大白话写给小管家
  function boardText(ctx, recs, st) {
    var bd = A.bizToday(), from = C.dateMinus(bd, 29);
    var B = C.boardData(recs, st, from, bd, Date.now()), o = B.overview, L = [];
    ctx.boardRange = '近 30 天，' + from + ' 到 ' + bd;
    L.push('出摊 ' + o.days + ' 天，没出摊 ' + o.restDays + ' 天' + (o.rate !== null ? '，出摊率 ' + Math.round(o.rate * 100) + '%' : '') +
      (o.avgRevenueFen !== null ? '，平均每天收 ' + yuan(o.avgRevenueFen) : '') + (o.avgBowls !== null ? '，平均每天卖主打 ' + Math.round(o.avgBowls) + ' 份' : '') +
      (o.hourlyFen !== null ? '，平均每小时收 ' + yuan(o.hourlyFen) : ''));
    if (B.findings.length) L.push('最值得看的：' + B.findings.join('；'));
    var ps = C.PERIOD_KEYS.map(function (k) { return B.periods[k]; }).filter(function (p) { return p.n; });
    if (ps.length) L.push('早午晚市：' + ps.map(function (p) {
      return p.name + ' ' + p.n + ' 场，平均每场收 ' + yuan(p.avgRevenueFen) + (p.perHourFen !== null ? '、每小时 ' + yuan(p.perHourFen) : '') + (p.ok ? '' : '（场数少，不准）');
    }).join('；'));
    if (B.peak && B.peak.busiest !== null && B.peak.busiest !== undefined) L.push('最忙的钟点：' + B.peak.busiest + ' 点' + (B.peak.quiet && B.peak.quiet.length ? '；几乎没生意的钟点：' + B.peak.quiet.join('、') + ' 点' : ''));
    var wk = B.week.filter(function (x) { return x.n; });
    if (wk.length) L.push('星期几（平均每天卖几份/收多少）：' + wk.map(function (x) { return x.name + ' ' + Math.round(x.avgBowls) + '份/' + yuan(x.avgRevenueFen) + (x.ok ? '' : '?'); }).join('，'));
    if (B.places.length) L.push('在哪儿摆：' + B.places.map(function (x) { return x.name + ' ' + x.n + ' 趟' + (x.perHourFen !== null ? '、每小时收 ' + yuan(x.perHourFen) : ''); }).join('；'));
    var it = B.items;
    if (it.ok) L.push('卖什么：' + (it.mainName ? it.mainName + ' 共 ' + it.mainTotal + ' ' + it.mainUnit + '（' + it.sizes.map(function (z) { return z.name + ' ' + Math.round(z.share * 100) + '%'; }).join('、') + '）' : '') +
      (it.others.length ? '；' + it.others.map(function (x) { return x.name + ' ' + x.qty + x.unit + '（每趟约 ' + Math.round(x.perTrip * 10) / 10 + '）'; }).join('、') : ''));
    if (B.rest && B.rest.days) L.push('没出摊的 ' + B.rest.days + ' 天，估计少收 ' + yuan(B.rest.lostFen));
    ctx.board = L.join('\n');
  }

  // ---------- 联网问 DeepSeek ----------
  /** 用哪个模型：自己在「高级」里填过就用填的；没填就先试上次能用的，再试别的 */
  function modelsOf(c, pic) {
    var own = (c.model || '').trim();
    if (own && own !== 'deepseek-chat') return [own];
    if (pic) return [PIC_MODEL];
    return c.okModel ? [c.okModel].concat(MODELS.filter(function (m) { return m !== c.okModel; })) : MODELS.slice();
  }
  function post(c, key, model, body, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    var b = Object.assign({ model: model, stream: false }, body);
    if (/^deepseek-(flash|v\d)/.test(model)) b.thinking = { type: 'disabled' };   // 新模型默认会先想很久，记账用不着
    return fetch((c.base || DEF.base).replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify(b), signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (t) { clearTimeout(timer); throw { status: res.status, body: t }; });
      return res.json().then(function (j) { clearTimeout(timer); return j; });
    }, function (e) {
      clearTimeout(timer);
      throw { net: true, abort: e && e.name === 'AbortError' };
    });
  }
  /** 一个模型不认就换下一个；哪个通了记下来，下次直接用 */
  function call(key, body, ms, pic) {
    var c = cfg(), list = modelsOf(c, pic), i = 0;
    function go() {
      var m = list[i++];
      return post(c, key, m, body, ms).then(function (j) {
        if (!pic && list.length > 1 && c.okModel !== m) { var c2 = cfg(); c2.okModel = m; saveCfg(c2); }
        return j;
      }, function (e) {
        if (i < list.length && (e.status === 400 || e.status === 404 || e.status === 422)) return go();
        throw e;
      });
    }
    return go();
  }
  // 说过的话：连同问的、做了什么一起给，这样「好」「就这么改」接得上
  function histText(history) {
    return history.slice(-10).map(function (m) {
      if (m.role === 'user') return '用户：' + (m.text || '');
      var did = (m.acts || []).filter(function (a) { return !a.undone; }).map(function (a) { return a.t === 'recs' ? a.title : a.label || ''; }).concat((m.ids || []).map(function (id) { var r = rec(id); return r && !r.deleted ? '记了 ' + cardInfo(r).title + ' ' + yuan(cardInfo(r).fen) : ''; })).filter(Boolean);
      return '你：' + [m.main].concat(m.points || [], m.text).filter(Boolean).join('；') + (m.ask ? ' ' + m.ask : '') + (did.length ? '（已经做了：' + did.slice(0, 8).join('；') + '）' : '') + (m.pend && !m.pend.done ? '（列给用户看了，还没点「就这么办」：' + (m.pend.rows ? m.pend.rows.slice(0, 12).map(function (x) { return x.a + '，' + x.b; }).join('；') + (m.pend.rows.length > 12 ? '……一共 ' + m.pend.rows.length + ' 笔' : '') : m.pend.lines.join('；')) + '）' : '');
    }).join('\n');
  }
  function ask(text, history, pic, voice) {
    var key = cfg().key, hist = histText(history), rounds = 0;
    var words = (hist ? '前面说过（只作参考，做过的不要再做一遍）：\n' + hist + '\n\n' : '') + '这次用户' + (pic ? '发来一张截图' + (text ? '，说：' + text : '，看看上面是哪天、一共收了多少，记上') : voice ? '说（语音转的字，难免有同音错字，按读音和摆摊的意思理解。「买」「卖」最容易听反：猪肉、粉、菜、调料、碗、煤气这些是买来用的，菜单上的东西才是卖的；金额拿不准就先问一句）：' + text : '说：' + text);
    function go(look) {
      var ctx = context(look);
      var body = {
        messages: [{ role: 'system', content: Core.systemPrompt(ctx) },
          { role: 'user', content: pic ? [{ type: 'text', text: words }, { type: 'image_url', image_url: { url: pic } }] : words + (look ? '\n\n（要翻的账已经放在说明最后「你刚才要翻的账」里了，这次直接回答，别再 look）' : '') }],
        response_format: { type: 'json_object' }, temperature: 0.2, max_tokens: 8000
      };
      return call(key, body, 90000, !!pic).then(null, function (e) {
        // 有的模型看图时不认 JSON 这个要求，去掉再试一次（说明里已经要它回 JSON 了）
        if (!pic || e.status !== 400) throw e;
        delete body.response_format;
        return call(key, body, 90000, true);
      }).then(function (j) {
        var ch = j && j.choices && j.choices[0], obj = Core.parse(ch && ch.message && ch.message.content);
        if (!obj) throw ch && ch.finish_reason === 'length' ? { long: true } : { parse: true };
        var out = Core.normalize(obj, ctx);
        if (out.look && !out.items.length && rounds < 2) { rounds++; return go(out.look); }
        return { result: out, ctx: ctx };
      });
    }
    return go(null);
  }
  function errText(e) {
    e = e || {};
    if (e.long) return '这一下要做的太多了，说不完。分几次说，比如一次只改一天的。';
    if (e.parse) return '没太听懂，换个说法再说一遍试试。';
    if (e.net) {
      if (e.abort) return '等了太久没回音，网络可能不好，再试一次。';
      if (navigator.onLine === false) return '手机现在没网。没网时 AI 用不了，首页的按钮照样能记。';
      return '连不上 DeepSeek。可能是网络不好，也可能是这个网页被挡住了，连不过去。多试几次还不行，跟帮你弄账本的人说一声。';
    }
    if (e.status === 401) return 'DeepSeek 的钥匙不对，或者已经失效了。去「店铺」→「小管家」重新填一下。';
    if (e.status === 402) return 'DeepSeek 账户的余额不够了，去 DeepSeek 官网充一点再用。';
    if (e.status === 429) return '说得太快了，DeepSeek 让等一会儿，过一分钟再说。';
    if (e.pic && (e.status === 400 || e.status === 404 || e.status === 422)) return '这张图 DeepSeek 看不了（' + e.status + '）。直接把截图上的总数告诉我，比如「今天一共收了 380」。';
    if (e.status === 413) return '图太大了，截短一点再发，或者直接把总数告诉我。';
    if (e.status === 400 || e.status === 404 || e.status === 422) return 'DeepSeek 说请求不对（' + e.status + '）。去「店铺」→「小管家」→「更多」，把「模型」那一格清空再试。';
    if (e.status >= 500) return 'DeepSeek 那边太忙了，过一会儿再试。';
    return '出了点问题（' + (e.status || '未知') + '），再试一次。';
  }

  // ---------- 把整理好的几笔记进账本 ----------
  function bestSession(date) {
    var n = {};
    S.get().records.forEach(function (r) { if (!r.deleted && r.date === date && (r.type === 'sale' || r.type === 'extra')) n[r.session] = (n[r.session] || 0) + 1; });
    var k = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0];
    return k || 'pm';
  }
  function bizFields(it) {
    var td = A.bizToday();
    if (it.date === td || (it.date === A.today() && td === A.today())) {
      var per = it.period || C.periodOf(Date.now(), A.settings().periods);
      var f = window.Stall.saleFields({ mode: 'period', period: per }, 'ai');
      if (!f.error) { f.fields.periodManual = !!it.period; return f.fields; }
    }
    return { date: it.date, session: it.period || bestSession(it.date), periodManual: true, noTime: true, trip: '' };
  }
  // 改之前的样子（撤销用）：原来有的存 set，原来没有的存 unset（存进 JSON 也不会丢）
  function backOf(r, patch) {
    var b = { set: {}, unset: [] };
    Object.keys(patch).forEach(function (k) { if (r[k] === undefined) b.unset.push(k); else b.set[k] = r[k]; });
    return b;
  }
  function putBack(id, b) {
    var p = Object.assign({}, b.set);
    b.unset.forEach(function (k) { p[k] = undefined; });
    S.update(id, p);
  }
  function short(r) { var f = r.type === 'trip' || r.type === 'rest' || r.type === 'goal' || r.type === 'stock' ? null : cardInfo(r); return f ? f.title : lineOf(r, A.settings()); }
  /** 一批账合起来说：「4 笔：碗、勺…… 共 ¥120」 */
  function sumText(list) {
    var names = [], fen = 0;
    list.forEach(function (r) { var n = short(r); if (names.indexOf(n) < 0) names.push(n); if (r.type === 'sale') fen += r.qty * r.priceFen; else fen += r.amountFen || 0; });
    return names.slice(0, 3).join('、') + (names.length > 3 ? ' 等' : '') + (fen ? '，共 ' + yuan(fen) : '');
  }
  /** 改了哪些，用大白话写：「份数 3 → 6」 */
  function diffText(r, patch) {
    var L = [], cat = function (k) { return r.type === 'purchase' ? A.catName(k) : window.Life.findCat('life', r.dir === 'in' ? 'in' : 'out', k)[1]; };
    function add(name, a, b) { if (a !== b) L.push((name ? name + ' ' : '') + a + ' → ' + b); }
    var nr = Object.assign({}, r, patch);
    if (nr.type !== r.type || C.isLoan(nr) !== C.isLoan(r) || (r.type === 'life' && nr.dir !== r.dir)) {   // 挪了地方：从哪到哪，一句说完
      var f0 = cardInfo(r), f1 = cardInfo(nr);
      return f0.book + ' → ' + f1.book + '「' + f1.title + '」' + ('amountFen' in patch && patch.amountFen !== r.amountFen ? '，' + yuan(r.amountFen) + ' → ' + yuan(patch.amountFen) : '');
    }
    if ('qty' in patch) add('', r.qty + ' ' + A.unitOfProduct(r.productId), patch.qty + ' ' + A.unitOfProduct(patch.productId || r.productId));
    if ('skuId' in patch) add('', skuText(r), skuText(patch));
    if ('priceFen' in patch) add('单价', yuan(r.priceFen), yuan(patch.priceFen));
    if ('amountFen' in patch) add('', yuan(r.amountFen), yuan(patch.amountFen));
    if ('note' in patch) add('', r.note || '没写', patch.note || '没写');
    if ('who' in patch) add('', r.who || '', patch.who);
    if ('oneTime' in patch) add('', r.oneTime ? '工具大件' : '材料', patch.oneTime ? '工具大件' : '材料');
    if ('total' in patch) add('', r.total ? '当天总数' : '另外多收的', patch.total ? '当天总数' : '另外多收的');
    if ('category' in patch && !('note' in patch)) add('', cat(r.category), cat(patch.category));
    if ('cat' in patch) add('', cat(r.cat), cat(patch.cat));
    if ('sub' in patch) add('小标签', r.sub || '没有', patch.sub || '没有');
    if ('session' in patch) add('', PER[r.session] || '', PER[patch.session]);
    if ('date' in patch) add('', dayText(r.date), dayText(patch.date));
    if ('at' in patch && patch.at) add('', r.noTime ? '没写钟点' : A.hhmm(r.at || r.ts), A.hhmm(patch.at));
    if ('brought' in patch) add('带', r.brought, patch.brought);
    if ('left' in patch) add('剩', r.left === null || r.left === undefined ? '没填' : r.left, patch.left);
    if ('startTs' in patch) add('出摊', A.hhmm(r.startTs), A.hhmm(patch.startTs));
    if ('endTs' in patch) add('收摊', r.endTs ? A.hhmm(r.endTs) : '还没收', patch.endTs ? A.hhmm(patch.endTs) : '还没收');
    if ('placeId' in patch) add('地点', window.Stall.placeName(r) || '没选', patch.placeName || '没选');
    return L.join('，');
  }
  function countTouch(items) {
    return items.reduce(function (n, it) { return n + (it.kind === 'del' ? it.ids.length : it.kind === 'edit' ? it.list.length : 0); }, 0);
  }
  /** 挪地方的账，超过 3 笔就先列出来 */
  function needAsk(items) {
    var mv = items.reduce(function (n, it) { return n + (it.kind === 'edit' ? it.list.filter(function (x) { var r = rec(x.id); return r && (x.patch.type && x.patch.type !== r.type || x.patch.dir || C.isLoan(Object.assign({}, r, x.patch)) !== C.isLoan(r)); }).length : 0); }, 0);
    return countTouch(items) > ASK_OVER || mv > 3;
  }
  /** 一次动很多笔：一笔一笔列出来，能把不要动的勾掉，等她点「就这么办」。k = 第几件事|第几笔 */
  function planRows(items) {
    var out = [];
    items.forEach(function (it, i) {
      (it.kind === 'del' ? it.ids : it.kind === 'edit' ? it.list : []).forEach(function (x, j) {
        var r = rec(it.kind === 'del' ? x : x.id); if (!r) return;
        out.push({ k: i + '|' + j, a: dayText(r.date) + ' ' + short(r) + ' ' + yuan(r.type === 'sale' ? r.qty * r.priceFen : r.amountFen || 0), b: it.kind === 'del' ? '删掉' : diffText(r, x.patch) });
      });
    });
    return out;
  }
  function planHtml(m, i) {
    var p = m.pend, rows = p.rows, off = p.off || {};
    if (!rows) return '<ul>' + p.lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';   // 旧版本留在聊天里的
    if (p.done) return '<small class="muted">' + (p.done === 'no' ? rows.length + ' 笔都没动' : '动了 ' + rows.filter(function (x) { return !off[x.k]; }).length + ' 笔') + '</small>';
    return '<div class="ai-pk">' + rows.map(function (x) {
      return '<button type="button" role="checkbox" aria-checked="' + !off[x.k] + '" data-aipk="' + i + '|' + x.k + '"><i></i><span>' + esc(x.a) + '<small>' + esc(x.b) + '</small></span></button>';
    }).join('') + '</div>';
  }

  /**
   * 照着整理好的几件事去做。
   * 返回 { ids: 新记的账, acts: 做了什么（带撤销要用的东西）, skipped: 没做成的 }
   */
  function apply(items) {
    var st = A.settings(), ids = [], acts = [], skipped = [], save = false;
    function setAct(icon, label, sub, key, old) { acts.push({ t: 'set', icon: icon, label: label, sub: sub, key: key, old: old === undefined ? null : JSON.stringify(old) }); }
    // 地点、分类：只记动过的那一个，撤销时不碰后来加的
    function oneAct(icon, label, sub, key, p) { acts.push({ t: 'one', icon: icon, label: label, sub: sub, key: key, id: p.id, was: p._new ? null : JSON.stringify(p), at: st[key].indexOf(p) }); }
    function changed(title, list) { acts.push(Object.assign({ t: 'recs', title: title }, list)); }
    function skuOf(it) { return C.findSku(st, it.skuId); }
    function prod(id) { return st.products.filter(function (p) { return p.id === id; })[0]; }
    function placeOf(name) { return name ? window.Stall.addPlace(name) : null; }
    /** 出摊时间变了：那天有钟点的卖货，重新看看落在哪一趟 */
    function relink(date) {
      var list = C.tripsOn(S.get().records, date), backs = [];
      if (list.length) S.get().records.forEach(function (r) {
        if (r.deleted || r.type !== 'sale' || r.date !== date || r.noTime) return;
        var t = C.tripAt(list, r.at || r.ts, Date.now());
        if (t && t.id !== r.trip) { backs.push({ id: r.id, back: backOf(r, { trip: 1 }) }); S.update(r.id, { trip: t.id }); }
      });
      return backs;
    }

    items.forEach(function (it) {
      var r = null, f, p, old, a, b;
      switch (it.kind) {
        case 'sale':
          r = S.add(Object.assign({ type: 'sale', productId: it.productId, productName: it.productName, skuId: it.skuId, skuName: it.skuName, qty: it.qty, priceFen: it.priceFen, via: 'ai' }, bizFields(it)));
          break;
        case 'income':
          r = S.add(Object.assign({ type: 'extra', amountFen: it.amountFen, note: it.note, via: 'ai' }, bizFields(it)));
          break;
        case 'total':
          a = A.saveTotal(it.date, it.amountFen);
          if (!a.old) ids.push(a.id);
          else if (a.old.amountFen === it.amountFen) skipped.push(dayText(it.date) + '已经登记过一共收了 ' + yuan(it.amountFen) + ' 了，没变');
          else {
            b = { set: {}, unset: [] };
            Object.keys(a.old).forEach(function (k) { if (a.old[k] === undefined) b.unset.push(k); else b.set[k] = a.old[k]; });
            changed(dayText(it.date) + '一共收了', { icon: 'receipt', sub: yuan(a.old.amountFen) + ' → ' + yuan(it.amountFen), backs: [{ id: a.id, back: b }] });
          }
          break;
        case 'purchase':
          p = it.again ? null : A.dupBuy(it.note, it.amountFen, it.date);
          if (p) { skipped.push('「' + it.note + '」' + yuan(it.amountFen) + '，' + dayText(p.date) + '已经记过一笔了。真的又买了一次，就说「再记一笔」'); break; }
          r = A.addBuy({ note: it.note, fen: it.amountFen, date: it.date, cat: it.cat, kind: it.tool === null ? '' : it.tool ? 'once' : 'use' });
          S.update(r.id, { via: 'ai' });
          break;
        case 'life':
          r = S.add({ type: 'life', date: it.date, dir: it.dir, cat: it.cat, amountFen: it.amountFen, note: it.note, via: 'ai' });
          if (it.sub) S.update(r.id, { sub: it.sub });
          break;
        case 'loan':
          r = S.add({ type: 'life', date: it.date, dir: it.dir, cat: it.cat, amountFen: it.amountFen, note: '', who: it.who, via: 'ai' });
          break;

        case 'del':
          a = it.ids.map(rec).filter(function (x) { return x && !x.deleted; });
          if (!a.length) { skipped.push('要删的那一笔已经不在了'); break; }
          b = a.length === 1 && /^(sale|extra|purchase|life)$/.test(a[0].type) ? '' : a.length > 1 ? '删了 ' + a.length + ' 笔' : '删了：' + short(a[0]);
          old = sumText(a);
          a.forEach(function (x) { S.remove(x.id); });
          if (!b) acts.push({ t: 'del', id: a[0].id });
          else changed(b, { icon: 'trash', sub: a.length > 1 ? old : dayText(a[0].date), dels: a.map(function (x) { return x.id; }) });
          break;
        case 'restore':
          a = it.ids.map(rec).filter(function (x) { return x && x.deleted; });
          if (!a.length) { skipped.push('要找回的那一笔没删过'); break; }
          a.forEach(function (x) { S.restore(x.id); });
          changed('找回了 ' + a.length + ' 笔', { icon: 'undo', sub: sumText(a), adds: a.map(function (x) { return x.id; }) });
          break;
        case 'edit':
          var backs = [], firstDiff = '', names = [], one = null;
          it.list.forEach(function (x) {
            var e = rec(x.id), patch = Object.assign({}, x.patch);
            if (!e || e.deleted) return;
            if (patch.time) {                                   // 改钟点：时段、在哪一趟跟着变
              var d = patch.date || e.date, at = C.tsAt(d, patch.time);
              if (C.periodOf(at, st.periods) === 'pm' && patch.time < st.periods.am) at += 86400000;   // 零点以后的还算那天晚市
              var tr = C.tripAt(C.tripsOn(S.get().records, d), at, Date.now());
              delete patch.time;
              if (at > Date.now() + 60000) { skipped.push('不能改成还没到的时间'); return; }
              Object.assign(patch, { at: at, noTime: undefined, session: patch.session || C.periodOf(at, st.periods), trip: tr ? tr.id : '' });
            }
            if (patch.total === undefined && 'total' in patch) Object.assign(patch, window.Stall.tripFields(patch.date || e.date));   // 总数改回「另外多收的」
            if (patch.note !== undefined && e.type === 'purchase' && !patch.category && !patch.type) patch.category = C.guessCat(patch.note);
            Object.keys(patch).forEach(function (k) { if (patch[k] === e[k] && (patch[k] !== undefined || !(k in e))) delete patch[k]; });
            var df = diffText(e, patch);
            if (!Object.keys(patch).length) return;
            backs.push({ id: e.id, back: backOf(e, patch) });
            if (!firstDiff) { firstDiff = df; one = e; }
            if (names.indexOf(short(e)) < 0) names.push(short(e));
            S.update(e.id, patch);
          });
          if (backs.length) window.Tidy.see(backs.map(function (x) { return x.id; }));   // 刚照着改过的，查一查别再提
          if (!backs.length) { skipped.push('本来就是这样，没变'); break; }
          changed(backs.length === 1 ? '改了：' + names[0] : '改了 ' + backs.length + ' 笔', { icon: 'edit', sub: (backs.length === 1 ? dayText(one.date) + '，' : names.slice(0, 3).join('、') + (names.length > 3 ? ' 等' : '') + '；') + firstDiff, backs: backs });
          break;

        case 'open':
          p = window.Stall.current();
          if (p) { skipped.push('已经在出摊了（' + A.hhmm(p.startTs) + ' 开始）'); break; }
          a = it.start ? C.tsAt(A.today(), it.start) : Date.now();
          if (a > Date.now() + 60000) { skipped.push('出摊时间不能晚于现在'); break; }
          window.Stall.closeStale();
          p = placeOf(it.place);
          r = window.Stall.startTrip({ startTs: a, placeId: p ? p.id : '' });
          changed('开始出摊', { icon: 'store', sub: A.hhmm(a) + ' 开始' + (p ? '，在' + p.name : ''), adds: [r.id] });
          r = null; break;
        case 'close':
          p = window.Stall.current();
          if (!p) { skipped.push('现在没在出摊，不用收摊'); break; }
          a = it.end ? C.tsAt(p.date, it.end) : Date.now();
          if (a <= p.startTs) a += 86400000;
          if (a > Date.now() + 60000 || a <= p.startTs) { skipped.push('收摊时间不对'); break; }
          b = backOf(p, { endTs: a });
          S.update(p.id, { endTs: a });
          changed('收摊', { icon: 'store', sub: A.hhmm(p.startTs) + ' 到 ' + A.hhmm(a) + '，' + C.durText(C.tripMinutes(p, a)), backs: [{ id: p.id, back: b }] });
          break;
        case 'trip':
          var t = it.id ? rec(it.id) : null, date = t ? t.date : it.date;
          if (it.id && (!t || t.deleted)) { skipped.push('没找到要改的那一趟'); break; }
          var s0 = it.start ? C.tsAt(date, it.start) : t.startTs, e0 = it.end ? C.tsAt(date, it.end) : t && t.endTs;
          if (e0 && e0 <= s0 && it.end) e0 += 86400000;
          if (s0 > Date.now() + 60000 || (e0 && (e0 > Date.now() + 60000 || e0 <= s0))) { skipped.push(dayText(date) + '那一趟的时间不对，没改'); break; }
          p = placeOf(it.place);
          a = { startTs: s0, endTs: e0 || null };
          if (it.place !== undefined) { a.placeId = p ? p.id : ''; a.placeName = p ? p.name : ''; }
          if (t) {
            Object.keys(a).forEach(function (k) { if (a[k] === t[k]) delete a[k]; });
            if (!Object.keys(a).length) { skipped.push('那一趟本来就是这样，没变'); break; }
            if (t.auto) a.auto = undefined;
            old = diffText(t, a);
            b = [{ id: t.id, back: backOf(t, a) }];
            S.update(t.id, a);
            changed('改了' + dayText(date) + '的出摊时间', { icon: 'clock', sub: old, backs: b.concat(relink(date)) });
          } else {
            r = window.Stall.startTrip({ startTs: s0, placeId: p ? p.id : '' });
            S.update(r.id, { endTs: e0, via: 'ai' });
            changed('补了一趟出摊', { icon: 'clock', sub: dayText(date) + ' ' + A.hhmm(s0) + ' 到 ' + A.hhmm(e0) + (p ? '，在' + p.name : ''), adds: [r.id], backs: relink(date) });
            r = null;
          }
          break;
        case 'rest':
          if (window.Stall.worked(it.date)) { skipped.push(dayText(it.date) + '出过摊了，没标'); break; }
          a = S.get().records.filter(function (x) { return !x.deleted && x.type === 'rest' && x.date === it.date; });
          a.forEach(function (x) { S.remove(x.id); });
          b = { type: 'rest', date: it.date, reason: it.reason }; if (it.note) b.note = it.note;
          r = S.add(b);
          changed(dayText(it.date) + '没出摊', { icon: 'moon', sub: window.Stall.restText(r), adds: [r.id], dels: a.map(function (x) { return x.id; }) });
          r = null; break;
        case 'unrest':
          a = S.get().records.filter(function (x) { return !x.deleted && x.type === 'rest' && x.date === it.date; });
          if (!a.length) { skipped.push(dayText(it.date) + '没标过没出摊'); break; }
          a.forEach(function (x) { S.remove(x.id); });
          changed('去掉「没出摊」', { icon: 'undo', sub: dayText(it.date), dels: a.map(function (x) { return x.id; }) });
          break;

        case 'goal':
          b = it.type === 'bowls' ? it.bowls + ' ' + A.mainUnit() : yuan(it.revenueFen);
          if (!(it.bowls || it.revenueFen)) b = '不设目标';
          var bd = A.bizToday();
          a = S.get().records.filter(function (x) { return !x.deleted && x.type === 'goal' && x.date === bd; });
          a.forEach(function (x) { S.remove(x.id); });
          if (it.everyday) {
            old = JSON.stringify(st.goal || {});
            st.goal = { type: it.type, revenueFen: it.revenueFen, bowls: it.bowls }; save = true;
            changed('每天目标：' + b, { icon: 'target', sub: '首页的目标跟着变了', dels: a.map(function (x) { return x.id; }), goal: old });
          } else {
            r = S.add({ type: 'goal', date: bd, goalType: it.type, revenueFen: it.revenueFen, bowls: it.bowls });
            changed('今天目标：' + b, { icon: 'target', sub: '只改今天', adds: [r.id], dels: a.map(function (x) { return x.id; }) });
            r = null;
          }
          break;
        case 'cost':
          old = st.costPct; a = A.costPct();
          setAct('tag', it.pct === null ? '不估成本了' : '成本占 ' + it.pct + '%', it.pct === null ? '预估利润不再显示' : (a === null ? '' : '原来 ' + a + '%。') + (it.why || '预估利润按这个算'), 'costPct', old);
          A.setCost(it.pct, 'ai', it.why);
          break;
        case 'invest':
          if (it.amountFen !== undefined && it.amountFen !== st.equipmentFen) { setAct('store', '开张投入：' + yuan(it.amountFen), '原来 ' + yuan(st.equipmentFen || 0), 'equipmentFen', st.equipmentFen); st.equipmentFen = it.amountFen; save = true; }
          if (it.same !== undefined && it.same !== st.equipSame) { setAct('store', it.same ? '开张投入和工具大件是同一批' : '开张投入和工具大件是两回事', it.same ? '回本只算一遍' : '回本加起来算', 'equipSame', st.equipSame); st.equipSame = it.same; save = true; }
          break;
        case 'periods':
          setAct('clock', '早午晚市的钟点', '早市 ' + it.am + '，午市 ' + it.noon + '，晚市 ' + it.pm + ' 开始', 'periods', st.periods);
          st.periods = { am: it.am, noon: it.noon, pm: it.pm }; save = true;
          break;
        case 'place':
          a = window.Stall.places(); p = a.filter(function (x) { return x.name === it.name; })[0];
          if (it.op !== 'add' && !p) { skipped.push('没有「' + it.name + '」这个地点'); break; }
          if (it.op === 'add' && p) { skipped.push('已经有「' + it.name + '」这个地点了'); break; }
          if (it.op === 'rename' && a.some(function (x) { return x.name === it.to; })) { skipped.push('已经有「' + it.to + '」了，要合成一个去「店铺」里合'); break; }
          if (it.op === 'add') { p = window.Stall.addPlace(it.name); p = { id: p.id, _new: 1 }; }
          oneAct('pin', it.op === 'add' ? '加了地点：' + it.name : it.op === 'del' ? '不用的地点：' + it.name : '地点改名：' + it.to, it.op === 'rename' ? '原来叫 ' + it.name : it.op === 'del' ? '以前那几趟还记着这个地方' : '', 'places', p);
          if (it.op === 'del') st.places = a.filter(function (x) { return x !== p; }); else if (it.op === 'rename') p.name = it.to;
          save = true; break;
        case 'cat':
          a = st.customCats || (st.customCats = []);
          p = a.filter(function (x) { return x.book === it.dir && x.name === it.name; })[0];
          b = it.dir === 'buy' ? A.buyTiles().use.concat(A.buyTiles().once).map(function (x) { return x[0]; }) : window.Life.cats(it.dir).map(function (x) { return x[1]; });
          if (it.op === 'add' ? b.indexOf(it.name) >= 0 : !p || p.hidden) { skipped.push(it.op === 'add' ? '已经有「' + it.name + '」这个分类了' : '「' + it.name + '」不是自己加的分类，动不了'); break; }
          if (it.op === 'rename' && b.indexOf(it.to) >= 0) { skipped.push('已经有「' + it.to + '」这个分类了'); break; }
          if (it.op === 'add' && !p) { a.push(Object.assign({ id: S.uid('c_'), book: it.dir, name: it.name, icon: it.dir === 'buy' ? A.buyIcon({ note: it.name, oneTime: it.tool }) : I.POOL[0] }, it.dir === 'buy' ? { kind: (it.tool === undefined ? C.isTool(it.name) : it.tool) ? 'once' : 'use' } : {})); p = { id: a[a.length - 1].id, _new: 1 }; }
          oneAct('tag', (it.op === 'add' ? '加了分类：' : it.op === 'del' ? '不显示分类：' : '分类改名：') + (it.op === 'rename' ? it.to : it.name), it.op === 'del' ? '以前记的账还在' : it.op === 'add' ? '图标可以自己在「+」里换' : '原来叫 ' + it.name, 'customCats', p);
          if (it.op === 'add') { if (!p._new) p.hidden = false; }
          else if (it.op === 'del') p.hidden = true; else p.name = it.to;
          save = true; break;

        case 'remember':
          b = cfg(); p = { id: 'm' + ((b.factNo = (b.factNo || 0) + 1)), text: it.text };
          putFact(b, p); saveCfg(b);
          acts.push({ t: 'fact', icon: 'study', title: '记住了', sub: it.text, add: p });
          break;
        case 'forget':
          b = cfg(); p = facts().filter(function (x) { return x.id === it.id; })[0]; if (!p) break;
          b.facts = b.facts.filter(function (x) { return x.id !== it.id; }); saveCfg(b);
          acts.push({ t: 'fact', icon: 'study', title: '忘掉了', sub: p.text, del: p });
          break;
        case 'price':
          f = skuOf(it); if (!f) break;
          acts.push({ t: 'price', skuId: it.skuId, from: f.sku.priceFen, to: it.priceFen, label: C.skuLabel(f.product, f.sku) });
          f.sku.priceFen = it.priceFen; save = true;
          break;
        case 'main':
          f = skuOf(it); if (!f) break;
          setAct('store', '主打：' + C.skuLabel(f.product, f.sku), '', 'mainSkuId', st.mainSkuId);
          st.mainSkuId = it.skuId; save = true;
          break;
        case 'addSku': case 'addProduct': case 'delSku': case 'delProduct': case 'rename':
          p = it.productId ? prod(it.productId) : null;
          if (it.kind !== 'addProduct' && !p) break;
          old = JSON.stringify(p || null); a = p ? st.products.indexOf(p) : -1; b = st.mainSkuId;
          var label = '', sub = '';
          if (it.kind === 'addSku') {
            if (p.skus.some(function (x) { return x.name === it.name; })) break;
            if (p.skus.length === 1 && p.skus[0].name === '默认') p.skus[0].name = p.unit === '碗' ? '中碗' : '普通';
            p.skus.push(S.defaultSku(it.name, it.priceFen)); label = '加规格：' + p.name + '·' + it.name; sub = C.fmt(it.priceFen) + ' 元';
          } else if (it.kind === 'addProduct') {
            if (st.products.some(function (x) { return x.name === it.name; })) break;
            p = { id: S.uid('p_'), name: it.name, mode: 'sell', unit: it.unit, skus: it.skus.map(function (z) { return S.defaultSku(z.name, z.priceFen); }) };
            st.products.push(p); label = '上新：' + it.name;
            sub = it.skus.map(function (z) { return (z.name !== '默认' ? z.name + ' ' : '') + C.fmt(z.priceFen) + ' 元'; }).join('、');
          } else if (it.kind === 'delSku') {
            f = skuOf(it); if (!f || p.skus.length < 2) break;
            label = '下架：' + C.skuLabel(p, f.sku); sub = '以前记的账还在';
            p.skus = p.skus.filter(function (x) { return x.id !== it.skuId; });
          } else if (it.kind === 'delProduct') {
            if (st.products.length < 2) break;
            label = '下架：' + p.name; sub = '以前记的账还在';
            st.products.splice(a, 1);
          } else {
            f = it.skuId ? skuOf(it) : null;
            label = '改名：' + (it.name || p.name); sub = '原来叫 ' + (f ? f.sku.name : p.name) + (it.unit ? '，单位改成 ' + it.unit : '');
            if (it.name) { if (f) f.sku.name = it.name; else p.name = it.name; }
            if (it.unit) p.unit = it.unit;
          }
          A.fixMain(); save = true;
          acts.push({ t: 'shelf', label: label, sub: sub, productId: p.id, was: old, at: a, main: b });
          break;
      }
      if (r) ids.push(r.id);
    });
    if (save) S.save();
    return { ids: ids, acts: acts, skipped: skipped };
  }

  // ---------- 一笔账的卡片（每次都按账本里现在的样子画，改过就显示改过的） ----------
  function rec(id) { return S.get().records.filter(function (r) { return r.id === id; })[0]; }
  function dayText(date) {
    var td = A.today();
    if (date === td) return '今天';
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return '昨天';
    return Number(p[1]) + '月' + Number(p[2]) + '日';
  }
  function lifeCat(r) {
    return window.Life.findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat);
  }
  function cardInfo(r) {
    var per = PER;
    if (r.type === 'sale') {
      return { icon: I.forProduct(r.productName), tone: 'r', book: '摊上卖的', title: r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''),
        sub: r.qty + ' ' + A.unitOfProduct(r.productId) + ' · ' + (per[r.session] || '') + ' · ' + dayText(r.date), fen: r.qty * r.priceFen, isIn: true };
    }
    if (r.type === 'extra') {
      if (r.total) return { icon: 'receipt', tone: 'r', book: '摊上营收', title: '一共收了' + (r.note ? '·' + r.note : ''), sub: '当天总数 · ' + dayText(r.date), fen: r.amountFen, isIn: true };
      return { icon: 'coinIn', tone: 'o', book: '摊上营收', title: '另外多收的' + (r.note ? '·' + r.note : ''),
        sub: (per[r.session] || '') + ' · ' + dayText(r.date), fen: r.amountFen, isIn: true };
    }
    if (r.type === 'purchase') {
      return { icon: A.buyIcon(r), tone: 's', book: '摊上买的', title: A.purchaseText(r),
        sub: (r.oneTime ? '工具大件 · ' : '材料 · ') + dayText(r.date), fen: r.amountFen, isIn: false };
    }
    var lc = lifeCat(r);
    if (C.isLoan(r)) {
      var who = r.who || '别人';
      var t = { borrow: '借了 ' + who + ' 的钱', repay: '还了 ' + who + ' 的钱', lend: who + ' 借了我的钱', collect: who + ' 还了我的钱' }[r.cat];
      return { icon: lc[2], tone: lc[3], book: '借还', title: t, html: window.Life.loanHtml(r.cat, r.who), sub: '不计收支 · ' + dayText(r.date), fen: r.amountFen, isIn: r.dir === 'in', loan: true };
    }
    return { icon: lc[2], tone: lc[3], book: '家里' + (r.dir === 'in' ? '收入' : '支出'), title: lc[1] + (r.sub ? '·' + r.sub : '') + (r.note ? '·' + r.note : ''),
      sub: dayText(r.date), fen: r.amountFen, isIn: r.dir === 'in' };
  }
  function cardHtml(id, mi) {
    var r = rec(id);
    if (!r) return '';
    var f = cardInfo(r), gone = !!r.deleted;
    return '<div class="ai-rec' + (gone ? ' gone' : '') + '">' +
      A.cb(f.icon, f.tone, 22) +
      '<div class="ar-main"><small class="ar-book">' + f.book + '</small><b>' + (f.html || esc(f.title)) + '</b><small>' + esc(f.sub) + '</small></div>' +
      '<span class="ar-amt' + (f.isIn && !f.loan ? ' up' : '') + (f.loan ? ' loan' : '') + '">' + (f.isIn ? '+' : '-') + C.fmt(f.fen) + '</span>' +
      (gone ? '<div class="ar-acts"><span class="ar-gone">已删除</span><button type="button" data-aiundo="' + id + '">找回来</button></div>'
        : '<div class="ar-acts"><button type="button" data-aidel="' + id + '" aria-label="删掉这一笔">' + ic('trash', 18) + '删</button>' +
          '<button type="button" data-aiedit="' + id + '" aria-label="改这一笔">' + ic('edit', 18) + '改</button></div>') +
      '</div>';
  }

  // 小管家做的事（删、改、出摊、货架、设置）：一张卡片 + 撤销
  function actHtml(a, mi, ai) {
    if (a.t === 'del') return cardHtml(a.id, mi);
    var icon = a.icon || 'store', title = a.title || a.label || '', sub = a.sub || '', book = a.icon === 'target' ? '设置' : { recs: '改账', set: '设置', one: '设置', fact: '记在心里' }[a.t] || '货架';
    if (a.t === 'price') { icon = 'tag'; title = '改价格：' + a.label; sub = C.fmt(a.from) + ' 元 → ' + C.fmt(a.to) + ' 元' + (a.undone ? '' : '，以后卖的按新价'); }
    // 旧版本留在聊天里的卡片
    else if (a.t === 'edit') { var r = rec(a.id); if (!r) return ''; title = '改了：' + cardInfo(r).title; sub = '原来 ' + a.was; book = '改账'; }
    else if (a.t === 'addSku') { title = '加规格：' + a.label; sub = C.fmt(a.priceFen) + ' 元'; }
    else if (a.t === 'addProduct') { title = '上新：' + a.label; sub = a.sizes; }
    return '<div class="ai-rec act' + (a.undone ? ' gone' : '') + '">' +
      A.cb(icon, a.t === 'recs' && a.dels && !a.adds ? 's' : 'o', 22) +
      '<div class="ar-main"><small class="ar-book">' + book + '</small><b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div><span></span>' +
      '<div class="ar-acts">' + (a.undone ? '<span class="ar-gone">已撤销</span>' : '<button type="button" data-aiback="' + mi + '|' + ai + '">' + ic('undo', 18) + '撤销</button>') + '</div></div>';
  }
  function undoAct(mi, ai) {
    var c = cfg(), m = c.msgs[mi], a = m && m.acts && m.acts[ai];
    if (!a || a.undone) return;
    var st = A.settings(), ok = true, f, p;
    if (a.t === 'recs') {
      (a.backs || []).forEach(function (x) { putBack(x.id, x.back); });
      if (a.backs) window.Tidy.see(a.backs.map(function (x) { return x.id; }), true);   // 改回去了，像记错的话还接着提
      (a.adds || []).forEach(function (id) { S.remove(id); });
      (a.dels || []).forEach(function (id) { S.restore(id); });
      if (a.goal) { st.goal = JSON.parse(a.goal); S.save(); }
    } else if (a.t === 'fact') {
      if (a.add) c.facts = (c.facts || []).filter(function (x) { return x.id !== a.add.id; }); else putFact(c, a.del);
    } else if (a.t === 'set') {
      if (a.old === null) delete st[a.key]; else st[a.key] = JSON.parse(a.old);
      A.fixMain(); S.save();
    } else if (a.t === 'one') {
      p = a.was ? JSON.parse(a.was) : null;
      var arr = st[a.key] || (st[a.key] = []), n = arr.map(function (x) { return x.id; }).indexOf(a.id);
      if (!p) { if (n >= 0) { if (a.key === 'customCats') arr[n].hidden = true; else arr.splice(n, 1); } }
      else if (n >= 0) arr[n] = p; else arr.splice(a.at, 0, p);
      S.save();
    } else if (a.t === 'price') { f = C.findSku(st, a.skuId); if (f) f.sku.priceFen = a.from; else ok = false; S.save(); }
    else if (a.t === 'shelf') {
      f = st.products.filter(function (x) { return x.id === a.productId; })[0];
      p = JSON.parse(a.was);
      if (!p) st.products = st.products.filter(function (x) { return x !== f; });          // 新加的：拿掉
      else if (f) st.products[st.products.indexOf(f)] = p;                                  // 改过的：换回原来的
      else st.products.splice(a.at, 0, p);                                                  // 下架的：放回原来的位置
      st.mainSkuId = a.main; A.fixMain(); S.save();
    } else if (a.t === 'edit') S.update(a.id, a.back);
    else if (a.t === 'addSku') {
      p = st.products.filter(function (x) { return x.id === a.productId; })[0];
      if (p && p.skus.length > 1) p.skus = p.skus.filter(function (x) { return x.id !== a.skuId; }); else ok = false;
      A.fixMain(); S.save();
    } else if (a.t === 'addProduct') { st.products = st.products.filter(function (x) { return x.id !== a.productId; }); A.fixMain(); S.save(); }
    if (!ok) { A.toast('改不回去了，去「店铺」里改一下'); return; }
    a.undone = true; saveCfg(c); renderBody(); A.refresh(); A.toast('撤销了');
  }

  // ---------- 聊天页 ----------
  var busy = false, waiting = null, setup = false;   // setup：正在换钥匙（旧钥匙先留着，新的试通了才换）
  function chatReady() { return hasKey() && !setup; }
  function isOpen() { return !!$('aiPage'); }
  /**
   * o.ask：打开就替她问这一句；o.shot：打开就挑一张收款截图。
   * 还没连上 DeepSeek 的，先让她填钥匙，连上了接着做。
   */
  function open(o) {
    var say = o && o.mic && V.able(); o = o && (o.ask || o.shot) ? o : null;
    if (!isOpen()) {
      A.hideToast();
      var box = document.createElement('div');
      box.className = 'ai-page'; box.id = 'aiPage';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'AI 记账');
      document.body.appendChild(box);
      document.body.classList.add('ai-open');
      draw();
      history.pushState && history.pushState({ ai: 1 }, '');
    }
    if (o && !chatReady()) { waiting = o; A.toast('先连上小管家，连上了接着弄', 4000); return; }
    if (o) { begin(o); return; }
    if (say && chatReady()) { V.tap(); return; }   // 点的是首页的红话筒：打开就录
    var ta = $('aiText'); if (ta) ta.focus();   // 直接弹出键盘，点上面的话筒就能说
  }
  function begin(o) { if (o.ask) send(o.ask); else pickShot(); }
  function close() {
    var box = $('aiPage'); if (!box) return;
    V.rest(); phase = ''; box.remove(); document.body.classList.remove('ai-open'); setup = false; waiting = null;
    A.refresh();
  }
  window.addEventListener('popstate', function () { if (isOpen()) close(); });

  function draw() {
    var box = $('aiPage'); if (!box) return;
    var keep = $('aiText') ? $('aiText').value : '';
    box.innerHTML =
      '<div class="ai-head"><button class="ai-back" id="aiBack" aria-label="返回">' + ic('chevL', 24) + '</button>' +
        '<div class="ai-title">' + I.mascot(30) + '<b>小管家</b></div>' +
        '<button class="ai-set" id="aiSet" aria-label="AI 记账设置">' + ic('gear', 22) + '</button></div>' +
      '<div class="ai-body" id="aiBody"></div>' +
      (chatReady() ?
        '<div class="ai-foot">' +
          '<div class="ai-chips" id="aiChips"><button type="button" data-aishot="1">' + ic('receipt', 16) + '发收款截图</button>' +
            chips().map(function (x) { return '<button type="button" data-' + (x.fill ? 'aiex' : 'aisay') + '="' + esc(x.t) + '">' + esc(x.t) + '</button>'; }).join('') +
            '<button type="button" data-aimanual="1">' + ic('pen', 16) + '手动记一笔</button></div>' +
          '<input type="file" id="aiFile" accept="image/*" hidden>' +
          '<div class="ai-input" id="aiIn"><textarea id="aiText" rows="1" maxlength="500" enterkeyhint="send" placeholder="想问什么、记什么，说一句" aria-label="想记什么"></textarea>' +
            '<div class="vo" id="aiVo" hidden><button type="button" id="aiVx" aria-label="不发了">' + ic('x', 22, 2.4) + '</button><div class="vo-w" aria-hidden="true">' + Array(25).join('<i></i>') + '</div><small role="status"></small></div>' +
            '<button class="ai-send" id="aiSend"></button></div>' +
          '<div class="ai-note">' + ic('mic', 14) + (V.able() ? '按住话筒说，松开就发。' : '点输入法上的话筒，直接说话就行。') + '说的话和账本会发给 DeepSeek。</div>' +
        '</div>' : '');
    renderBody();
    var ta = $('aiText');
    if ($('aiFile')) $('aiFile').onchange = function () { var f = this.files && this.files[0]; this.value = ''; if (f) sendShot(f); };
    if (ta) {
      ta.value = keep; phase = ''; turn(); V.mark(); V.bind($('aiSend'), mic, { draw: talk, wave: wave }, function (t, sec) { send(t, false, sec); });
      ta.oninput = function () { turn(); ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; };
      ta.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
    }
  }

  // 右边那颗圆按钮：没打字时是话筒，打了字就是发送。说话那一套在 voice.js
  var phase = '';
  function mic() { var t = $('aiText'); return !!phase || V.able() && !(t && t.value.trim()); }
  function turn() {
    var g = $('aiSend'); if (!g) return; var k = phase ? phase === 'hear' ? 'wait' : 'rec' : mic() ? 'mic' : 'send'; if (g.dataset.k === k) return; g.dataset.k = k;
    g.innerHTML = k === 'wait' ? '<i></i>' : ic(k === 'mic' ? 'mic' : 'send', k === 'mic' ? 25 : 22, k === 'mic' ? 2.1 : undefined); g.setAttribute('aria-label', { mic: '按住说话', rec: '说完了，发送', wait: '在认字', send: '发送' }[k]);
  }
  function talk(s) {
    var was = phase, v = $('aiVo'), t = $('aiText'); phase = s === 'up' ? 'on' : s; if (!v) { phase = ''; return; } if (phase && !was && document.activeElement === t) t.blur();
    $('aiIn').classList.toggle('rec', !!phase); v.hidden = !phase; v.className = 'vo ' + s; turn(); if (phase && !was) wave([], 0);
    v.querySelector('small').textContent = { open: '在开话筒…', on: V.hold() ? '松开就发，上滑不发' : '说完点右边的红按钮', up: '松开就不发了', hear: '在认字…' }[s] || '';
  }
  function wave(l, s) { var v = $('aiVo'); if (!v) return; var b = v.querySelectorAll('.vo-w i'); for (var i = 0; i < b.length; i++) b[i].style.height = Math.round(4 + (l[l.length - b.length + i] || 0) * 21) + 'px'; if (phase === 'on' && s >= 50) v.querySelector('small').textContent = '还能说 ' + Math.max(0, Math.ceil(60 - s)) + ' 秒'; }

  /** 输入框上面的小按钮，跟着现在的情况变。fill：先填进输入框，改了数再发；别的点一下就问 */
  function chips() {
    var out = [], bd = A.bizToday(), recs = S.get().records, cur = window.Stall.current(), h = new Date().getHours();
    function add(t, fill) { if (!out.some(function (x) { return x.t === t; })) out.push({ t: t, fill: fill }); }
    if (!C.dayTotal(recs, bd) && (cur || recs.some(function (r) { return !r.deleted && r.type === 'sale' && r.date === bd; })) && (h >= 18 || h < 4)) add('今天一共收了', true);
    ['这个月赚了多少', '什么时候摆最好', '哪里摆最好', '帮我查查账'].forEach(function (t) { add(t); });
    add('买猪肉120', true);
    ['今天比昨天怎么样', '钱都花在哪了', '哪样卖得最好', '还要多久回本', '怎么存备份'].forEach(function (t) { add(t); });
    return out;
  }
  // 钱数标红，一眼看到
  function money(text) { return esc(text).replace(/-?¥\d[\d,]*(?:\.\d+)?/g, '<b class="n">$&</b>'); }
  /** 一条一条的：前面标 1、2、3；「名字：数」这种把数放到右边 */
  function pointsHtml(list) {
    return '<ol class="ai-bub ai-pts">' + list.map(function (x, i) {
      var m = /^([^：:]{1,14})[：:]\s*(.{1,14})$/.exec(x), kv = m && /\d/.test(m[2]);
      return '<li' + (kv ? ' class="pkv' + (m[1].length < 9 ? ' ks' : '') + (m[2].length > 9 ? ' vl' : '') + '"' : '') + '>' + (list.length > 1 ? '<i>' + (i + 1) + '</i>' : '') + (kv ? '<span>' + esc(m[1]) + '</span><b class="v">' + esc(m[2]).replace(/、/g, '、<wbr>') + '</b>' : '<span>' + money(x) + '</span>') + '</li>';
    }).join('') + '</ol>';
  }
  function nextHtml(list, i) {
    return '<div class="ai-next">' + list.map(function (x, k) {
      return '<button type="button" data-ainext="' + i + '|' + k + '">' + esc(x.t) + (x.go ? ic('right', 16) : '') + '</button>';
    }).join('') + '</div>';
  }
  var HELLO = ['这个月赚了多少', '什么时候摆最好', '帮我查查账'];
  function hello(call, empty) {
    return '<div class="ai-msg">' + avatar() + '<div class="ai-col"><div class="ai-bub ai-main">' + (call ? call + '，' : '') + '账上的事，都能问我</div>' +
      pointsHtml(['记账：说一句“今天一共收了 380”', '算账：“这个月赚了多少”', '出主意：“哪里、几点摆最好”', '改错：“昨天那笔茶叶删掉”']) +
      (empty ? '<div class="ai-next">' + HELLO.map(function (t) { return '<button type="button" data-aisay="' + t + '">' + t + '</button>'; }).join('') + '</div>' : '') + '</div></div>';
  }

  function renderBody() {
    var body = $('aiBody'); if (!body) return;
    if (!chatReady()) { body.innerHTML = setupHtml(); bindSetup(); return; }
    var c = cfg(), html = '';
    var call = esc((c.callName || '').trim());
    html += hello(call, !c.msgs.length);
    c.msgs.forEach(function (m, i) {
      if (m.role === 'user') { html += '<div class="ai-msg me"><div class="ai-bub">' + (m.pic ? '<span class="ai-pic">' + ic('receipt', 18) + '收款截图</span>' : '') + (m.voice ? '<span class="ai-pic">' + ic('mic', 16) + m.voice + '″</span>' : '') + esc(m.text) + '</div></div>'; return; }
      var inner = '', last = i === c.msgs.length - 1 && !busy;
      if (m.main) inner += '<div class="ai-bub ai-main">' + money(m.main) + '</div>';
      if (m.err || !m.main && !(m.points || []).length) inner += textHtml(m, i);
      var cards = (m.ids || []).map(function (id) { return cardHtml(id, i); }).concat((m.acts || []).map(function (a, ai) { return actHtml(a, i, ai); })).join('');
      if (cards) inner += '<div class="ai-recs">' + cards + '</div>';
      if (m.pend) {
        var np = m.pend.rows ? m.pend.rows.filter(function (x) { return !(m.pend.off || {})[x.k]; }).length : 0;
        inner += '<div class="ai-plan"><b>' + (m.pend.done === 'no' ? '没动' : m.pend.done ? '照这样做了' : '先看一眼，不要动的点掉勾') + '</b>' + planHtml(m, i) +
          (m.pend.done ? '' : '<div class="inline2"><button type="button" class="btn btn-ghost" data-aino="' + i + '">先别动</button><button type="button" class="btn btn-red" data-aigo="' + i + '"' + (m.pend.rows && !np ? ' disabled' : '') + '>就这么办' + (np ? '（' + np + ' 笔）' : '') + '</button></div>') + '</div>';
      }
      if (m.points && m.points.length) inner += pointsHtml(m.points);
      if (!m.err && (m.main || (m.points || []).length)) inner += textHtml(m, i);
      if (m.skipped && m.skipped.length) inner += '<div class="ai-bub warn">没记的：' + m.skipped.map(esc).join('；') + '</div>';
      if (m.ask) inner += '<div class="ai-bub ask">' + money(m.ask) + '</div>';
      if (last && m.next && m.next.length && !(m.pend && !m.pend.done)) inner += nextHtml(m.next, i);
      html += '<div class="ai-msg">' + avatar() + '<div class="ai-col">' + inner + '</div></div>';
    });
    if (busy) html += '<div class="ai-msg">' + avatar() + '<div class="ai-col"><div class="ai-bub typing"><i></i><i></i><i></i><span>在看账本…</span></div></div></div>';
    body.innerHTML = html;
    body.scrollTop = body.scrollHeight;
    // 小屏上答案比屏幕长：停在结论那里，别滚过头
    var lastMsg = body.querySelectorAll('.ai-msg'), lm = lastMsg[lastMsg.length - 1];
    if (lm && !lm.classList.contains('me')) { var up = body.getBoundingClientRect().top - lm.getBoundingClientRect().top + 8; if (up > 0) body.scrollTop -= up; }
  }
  function avatar() { return '<span class="ai-av">' + I.mascot(30) + '</span>'; }
  function textHtml(m, i) {
    return m.text ? '<div class="ai-bub' + (m.err ? ' err' : '') + '">' + money(m.text) +
      (m.retry && !busy ? '<button type="button" class="ai-retry" data-airetry="' + i + '">再试一次</button>' : '') + '</div>' : '';
  }
  function bubbleAi(html) { return '<div class="ai-msg">' + avatar() + '<div class="ai-col"><div class="ai-bub">' + html + '</div></div></div>'; }

  // ---------- 第一次用：填 DeepSeek 的钥匙 ----------
  function setupHtml() {
    return '<div class="card ai-setup"><div class="card-title">' + ic('spark', 20) + '先连上 DeepSeek</div>' +
      '<ol class="ai-steps">' +
        '<li>用浏览器打开 <b>platform.deepseek.com</b>，用手机号注册、登录</li>' +
        '<li>在「充值」里先充一点钱（按用多少扣多少）</li>' +
        '<li>点「API keys」→「创建 API key」，复制那一串 <b>sk-</b> 开头的字</li>' +
        '<li>粘贴到下面，点「保存并试一下」</li></ol>' +
      '<div class="field"><label for="aiKey">DeepSeek 的钥匙（API key）</label><input id="aiKey" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-…"></div>' +
      (hasKey() ? '<p class="ai-priv">现在用的是 ' + esc(maskKey(cfg().key)) + '，新的试通了才会换掉。</p>' : '') +
      '<button class="btn btn-red big wide" id="aiKeyOk">保存并试一下</button>' +
      '<p class="ai-priv">钥匙只存在这部手机里，导出备份时不会带上。你说的话（语音先在手机里变成字，声音不发出去）、发的截图和账本里的记录（卖了多少、买了什么、出摊时间、家里的账）会发给 DeepSeek，它看了才能帮你查账、改账；DeepSeek 按用量收费。</p></div>';
  }
  function bindSetup() {
    var b = $('aiKeyOk'); if (!b) return;
    b.onclick = function () {
      var k = ($('aiKey').value || '').trim().replace(/\s+/g, '');
      if (!/^sk-[A-Za-z0-9_\-]{10,}$/.test(k)) { A.toast('钥匙应该是 sk- 开头的一长串字'); $('aiKey').focus(); return; }
      b.disabled = true; b.textContent = '正在试…';
      testKey(k).then(function () {
        var c = cfg(); c.key = k; saveCfg(c); setup = false;
        A.toast('连上了，可以说话记账了');
        draw();
        if (waiting) { var w = waiting; waiting = null; if (w.ask) begin(w); else A.toast('连上了，点「发收款截图」选图'); }
      }, function (e) {
        b.disabled = false; b.textContent = '保存并试一下';
        A.toast(errText(e), 6000);
      });
    };
  }
  function testKey(k) {
    return call(k, { messages: [{ role: 'user', content: '回一个字：好' }], max_tokens: 5 }, 30000).then(function () { return true; });
  }

  // ---------- 说一句 ----------
  // again：上次没成功，再试一次（那句话已经在聊天里了）
  function send(textArg, again, voice) {
    var ta = $('aiText');
    var text = (textArg !== undefined ? textArg : (ta ? ta.value : '')).trim();
    if (!text || busy) return;
    var c = cfg();
    // 点过「再试一次」的，那句话已经在最后了，不用再算进「前面说过」
    var history = c.msgs.filter(function (m) { return !m.err; });
    if (again) { var last = history[history.length - 1]; if (last && last.role === 'user' && last.text === text) { voice = last.voice; history.pop(); } }
    else { c.msgs.push({ role: 'user', text: text, voice: voice || undefined }); saveCfg(c); }
    if (ta && textArg === undefined) { ta.value = ''; ta.style.height = 'auto'; }
    turn(); run(text, history, null, voice);
  }
  function run(text, history, pic, voice) {
    busy = true; renderBody();
    ask(text, history, pic, voice).then(function (out) {
      busy = false;
      var r = out.result, big = needAsk(r.items), done = big ? { ids: [], acts: [], skipped: [] } : apply(r.items);
      var did = done.ids.length || done.acts.length;
      var m = { role: 'ai', main: r.main || (!r.reply && !r.points.length && did ? '好了' : ''), points: r.points, text: r.reply, ids: done.ids, acts: done.acts, skipped: r.skipped.concat(done.skipped), ask: r.ask, next: r.next };
      if (big) m.pend = { items: packItems(r.items), rows: planRows(r.items), off: {} };
      if (!m.main && !m.points.length && !m.text && !did && !m.pend && !r.ask && !m.skipped.length) { m.text = '没听明白，再说一遍？'; m.next = [{ t: '你能帮我做什么' }]; }
      var c2 = cfg(); c2.msgs.push(m); saveCfg(c2);
      if ((m.ids.length || m.acts.length) && navigator.vibrate) navigator.vibrate(25);
      renderBody(); A.refresh();
    }).then(null, function (e) {
      busy = false;
      if (pic && e) e.pic = true;
      if (e instanceof Error) { S.logError({ ts: Date.now(), msg: '小管家：' + e.message, where: String(e.stack || '').slice(0, 200), page: 'ai' }); e = {}; }
      var c2 = cfg(); c2.msgs.push({ role: 'ai', text: errText(e), err: true, retry: pic ? '' : text }); saveCfg(c2);
      renderBody();
    });
  }
  // 等她点「就这么办」的那批，先存着（undefined 存不进 JSON，用 $del 记着）
  function packItems(items) {
    return JSON.stringify(items, function (k, v) { return v === undefined ? '$del' : v; });
  }
  function unpackItems(text) {
    var items = JSON.parse(text);
    items.forEach(function (it) { (it.list || []).forEach(function (x) { Object.keys(x.patch).forEach(function (k) { if (x.patch[k] === '$del') x.patch[k] = undefined; }); }); });
    return items;
  }
  /** 勾掉的那几笔拿走；一件事里的都勾掉了，这件事就不做 */
  function dropOff(items, off) {
    items.forEach(function (it, i) {
      function keep(x, j) { return !off[i + '|' + j]; }
      if (it.kind === 'del') it.ids = it.ids.filter(keep); else if (it.kind === 'edit') it.list = it.list.filter(keep);
    });
    return items.filter(function (it) { return it.kind === 'del' ? it.ids.length : it.kind === 'edit' ? it.list.length : true; });
  }
  function tick(i, k) {
    var c = cfg(), m = c.msgs[i], body = $('aiBody'), box, top; if (!m || !m.pend || m.pend.done) return;
    box = body.querySelector('.ai-pk'); top = [body.scrollTop, box ? box.scrollTop : 0];
    m.pend.off = m.pend.off || {}; if (m.pend.off[k]) delete m.pend.off[k]; else m.pend.off[k] = 1;
    saveCfg(c); renderBody(); body.scrollTop = top[0]; box = body.querySelector('.ai-pk'); if (box) box.scrollTop = top[1];
  }
  function decide(i, yes) {
    var c = cfg(), m = c.msgs[i];
    if (!m || !m.pend || m.pend.done) return;
    var d = yes ? apply(dropOff(unpackItems(m.pend.items), m.pend.off || {})) : null;
    c = cfg(); m = c.msgs[i];     // 做事的时候可能记住了新的事，重新拿一次再存
    m.pend.done = yes ? 'yes' : 'no';
    if (d) {
      m.ids = m.ids.concat(d.ids); m.acts = m.acts.concat(d.acts); m.skipped = m.skipped.concat(d.skipped);
    }
    m.pend.items = '';
    saveCfg(c); renderBody(); A.refresh();
  }

  /** 「带我去」：关掉聊天，翻到那一页 */
  function go(to) {
    if (to === 'shot') { pickShot(); return; }
    if (to === 'add') { window.Life.open(); return; }
    leave();
    if (to === 'ledger' || to === 'life') { window.Ledger.setBook(to === 'life' ? 'life' : 'biz'); A.show('ledger'); return; }
    A.show(to === 'board' ? 'calc' : to === 'today' ? 'today' : 'shop');
    if (to === 'backup') setTimeout(function () { var k = $('btnExport'); if (k) { k.scrollIntoView({ block: 'center' }); k.classList.add('ring'); setTimeout(function () { k.classList.remove('ring'); }, 2600); } }, 80);
  }
  function leave() { if (history.state && history.state.ai) history.back(); close(); }

  // ---------- 发收款截图：在手机上缩小了再发，图不存进账本 ----------
  function pickShot() { var f = $('aiFile'); if (f && !busy) f.click(); }
  function sendShot(file) {
    if (busy) return;
    var url = URL.createObjectURL(file), img = new Image(), ta = $('aiText'), text = ta ? ta.value.trim() : '';
    img.onerror = function () { URL.revokeObjectURL(url); A.toast('这张图打不开，换一张试试'); };
    img.onload = function () {
      // 很长的截图也别缩得字都糊了：宽最多 1080，高最多 4000
      var k = Math.min(1, 1080 / img.naturalWidth, 4000 / img.naturalHeight), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      var c = cfg(), history = c.msgs.filter(function (m) { return !m.err; });
      c.msgs.push({ role: 'user', text: text, pic: 1 }); saveCfg(c);
      if (ta) ta.value = ''; turn();
      run(text, history, cv.toDataURL('image/jpeg', 0.85));
    };
    img.src = url;
  }

  // 卖货卡片的「改」：改份数、时段（买的东西、营业额、家里的账用「+」那个改一笔）
  function editSale(r) {
    var per = { am: '早市', noon: '午市', pm: '晚市' }, unit = A.unitOfProduct(r.productId), session = r.session;
    A.openSheet('<h3>改一笔：' + esc(r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '')) + '</h3>' +
      '<div class="field"><label for="aiQty">卖了几' + esc(unit) + '</label><input id="aiQty" inputmode="numeric" autocomplete="off" value="' + r.qty + '"></div>' +
      '<div class="field"><label>哪个时段</label><div class="chips" id="aiPer">' + C.PERIOD_KEYS.map(function (k) {
        return '<button type="button" data-p="' + k + '"' + (k === session ? ' class="on"' : '') + '>' + per[k] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="row2"><button class="btn btn-ghost big" id="aiQc">取消</button><button class="btn btn-red big" id="aiQok">改好了</button></div>');
    $('aiPer').onclick = function (e) {
      var b = e.target.closest('[data-p]'); if (!b) return;
      session = b.dataset.p;
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    };
    $('aiQc').onclick = A.closeSheet;
    $('aiQok').onclick = function () {
      var q = Number($('aiQty').value);
      if (!(q >= 1 && q <= 9999 && Math.floor(q) === q)) { A.toast('请填 1 以上的整数'); return; }
      var back = { qty: r.qty, session: r.session, periodManual: r.periodManual };
      S.update(r.id, { qty: q, session: session, periodManual: true });
      A.closeSheet(); renderBody(); A.refresh();
      A.toast('改好了', 5000, { label: '撤销', fn: function () { S.update(r.id, back); renderBody(); A.refresh(); } });
    };
  }

  document.addEventListener('click', function (e) {
    var box = $('aiPage'); if (!box || !box.contains(e.target)) return;
    var b;
    if (e.target.closest('#aiBack')) { if (history.state && history.state.ai) history.back(); else close(); return; }
    if (e.target.closest('#aiSet')) { if (history.state && history.state.ai) history.back(); else close(); A.show('shop'); setTimeout(function () { var cc = $('aiCard'); if (cc) cc.scrollIntoView({ block: 'center' }); }, 60); return; }
    if (e.target.closest('#aiSend')) { if (!mic() && !V.busy()) send(); return; }
    if (e.target.closest('#aiVx')) { V.cancel(); return; }
    if ((b = e.target.closest('[data-aiex]'))) { var ta = $('aiText'); ta.value = b.dataset.aiex; turn(); ta.focus(); return; }
    if ((b = e.target.closest('[data-aisay]'))) { send(b.dataset.aisay); return; }
    if ((b = e.target.closest('[data-ainext]'))) {
      var q = b.dataset.ainext.split('|'), nm = cfg().msgs[Number(q[0])], nx = nm && nm.next && nm.next[Number(q[1])];
      if (nx) { if (nx.go) go(nx.go); else send(nx.t); }
      return;
    }
    if (e.target.closest('[data-aimanual]')) { window.Life.open(); return; }
    if (e.target.closest('[data-aishot]')) { pickShot(); return; }
    if ((b = e.target.closest('[data-aipk]'))) { var pk = b.dataset.aipk.split('|'); tick(Number(pk[0]), pk.slice(1).join('|')); return; }
    if ((b = e.target.closest('[data-aigo]'))) { decide(Number(b.dataset.aigo), true); return; }
    if ((b = e.target.closest('[data-aino]'))) { decide(Number(b.dataset.aino), false); return; }
    if ((b = e.target.closest('[data-airetry]'))) {
      var c = cfg(), i = Number(b.dataset.airetry), m = c.msgs[i];
      if (m && m.retry) { var t = m.retry; c.msgs.splice(i, 1); saveCfg(c); send(t, true); }
      return;
    }
    if ((b = e.target.closest('[data-aidel]'))) {
      var id = b.dataset.aidel, r = rec(id); if (!r || r.deleted) return;
      var txt = cardInfo(r).title;
      S.remove(id); renderBody(); A.refresh();
      A.toast('已删除 ' + txt, 5000, { label: '撤销', fn: function () { S.restore(id); renderBody(); A.refresh(); } });
      return;
    }
    if ((b = e.target.closest('[data-aiback]'))) { var pp = b.dataset.aiback.split('|'); undoAct(Number(pp[0]), Number(pp[1])); return; }
    if ((b = e.target.closest('[data-aiundo]'))) { S.restore(b.dataset.aiundo); renderBody(); A.refresh(); A.toast('找回来了'); return; }
    if ((b = e.target.closest('[data-aiedit]'))) {
      var r2 = rec(b.dataset.aiedit); if (!r2 || r2.deleted) return;
      if (r2.type === 'sale') editSale(r2); else if (r2.type === 'extra' && r2.total) A.openTotal(r2.date); else window.Life.edit(r2);
    }
  });

  // ---------- 首页入口 ----------
  function renderEntry() {
    var el = $('aiEntry'); if (!el) return;
    // 像搜索框一样的一条：小管家 + 灰字“说一句，帮你记账” + 红色话筒
    el.innerHTML = '<span class="ae-av">' + I.mascot(36) + '</span>' +
      '<span class="ae-main"><b>说一句，记账算账都行</b>' + (hasKey() ? '' : '<small>第一次用先连上</small>') + '</span>' +
      '<span class="ae-mic">' + ic('mic', 20, 2.2) + '</span>';
  }
  var ent = $('aiEntry');
  if (ent) ent.addEventListener('click', function (e) { open(e.target.closest('.ae-mic') ? { mic: 1 } : null); });

  // ---------- 「店铺」里的设置卡片 ----------
  function renderShopCard() {
    var el = $('aiCard'); if (!el) return;
    var c = cfg();
    el.innerHTML = '<div class="card-title">' + ic('spark', 20) + '小管家' +
      A.tip('小管家用 DeepSeek 听懂你说的话：整本账它都看得到、也都能改：记账、改账、删账、查错、算账、改出摊时间、改价格上新、改目标、估成本；做错了点卡片上的「撤销」。清空账本、导入备份不给它做。它的性格（贴心的孩子）写在账本里，每部手机都一样；下面的称呼、交代的话、它记住的事只在这部手机，会跟着问题一起发给 DeepSeek。钥匙只存在这部手机里，导出备份不会带上；换手机要重新填。DeepSeek 按用量收费。') + '</div>' +
      (c.key ? '<div class="bk-row"><span>已经连上</span><b>' + esc(maskKey(c.key)) + '</b></div>' : '') +
      (c.key ? '' : '<button class="btn btn-red big wide" data-ai="key">连上小管家</button>') +
      '<div class="field" style="margin-top:12px"><label for="aiCall">小管家怎么称呼您</label><input id="aiCall" maxlength="8" autocomplete="off" placeholder="比如：妈、爸、奶奶（可不填）" value="' + esc(c.callName || '') + '"></div>' +
      (facts().length ? '<div class="field"><label>小管家记住的事</label><div class="ai-facts">' + facts().map(function (f) { return '<span>' + esc(f.text) + '<button type="button" data-aiforget="' + esc(f.id) + '" aria-label="忘掉这条">' + ic('x', 16) + '</button></span>'; }).join('') + '</div></div>' : '') +
      '<details class="ai-adv"><summary>更多</summary>' +
      '<div class="field"><label for="aiExtra">想多交代小管家的话</label><textarea id="aiExtra" rows="3" maxlength="200" placeholder="比如：我妈眼睛不好，回答说短一点；周三一般不出摊">' + esc(c.extra || '') + '</textarea></div>' +
        '<div class="field"><label for="aiModel">模型（一般不用动）</label><input id="aiModel" autocomplete="off" spellcheck="false" placeholder="自动（一般空着）" value="' + esc(c.model && c.model !== 'deepseek-chat' ? c.model : '') + '"></div>' +
        '<div class="field"><label for="aiBase">接口地址（一般不用动）</label><input id="aiBase" autocomplete="off" spellcheck="false" inputmode="url" value="' + esc(c.base || DEF.base) + '"></div>' +
        (c.msgs.length ? '<button class="btn btn-ghost wide" data-ai="clear">清空聊天</button>' : '') +
        (V.has() ? '<button class="btn btn-ghost wide" style="margin-top:8px" data-ai="ear">删掉语音包，腾出 ' + V.MB + ' MB</button>' : '') +
        (c.key ? '<div class="row2 ai-key2"><button class="btn btn-ghost" data-ai="key">换钥匙</button><button class="btn btn-ghost" data-ai="forget">删掉钥匙</button></div>' : '') +
      '</details>';
    el.querySelectorAll('[data-aiforget]').forEach(function (b) {
      b.onclick = function () {
        var c4 = cfg(), f = facts().filter(function (x) { return x.id === b.dataset.aiforget; })[0];
        c4.facts = facts().filter(function (x) { return x !== f && x.id !== b.dataset.aiforget; }); saveCfg(c4); renderShopCard();
        A.toast('忘掉了', 5000, { label: '撤销', fn: function () { var c5 = cfg(); putFact(c5, f); saveCfg(c5); renderShopCard(); } });
      };
    });
    el.querySelectorAll('[data-ai]').forEach(function (b) {
      b.onclick = function () {
        var c2 = cfg(), act = b.dataset.ai;
        if (act === 'key') { open(); setup = true; draw(); }
        else if (act === 'clear') { c2.msgs = []; saveCfg(c2); A.toast('聊天记录清空了（记上的账还在）'); renderShopCard(); }
        else if (act === 'ear') { if (!confirm('删掉语音包？下次想用语音，要重新下一次。')) return; V.drop().then(function () { A.toast('语音包删掉了'); renderShopCard(); }); }
        else if (act === 'forget') { if (!confirm('删掉这部手机里的 DeepSeek 钥匙？')) return; delete c2.key; saveCfg(c2); A.toast('钥匙删掉了'); renderShopCard(); renderEntry(); }
      };
    });
    ['aiModel', 'aiBase', 'aiCall', 'aiExtra'].forEach(function (idn) {
      $(idn).onchange = function () {
        var c3 = cfg(), v = this.value.trim();
        if (idn === 'aiCall') c3.callName = v.slice(0, 8);
        else if (idn === 'aiExtra') c3.extra = v.slice(0, 200);
        else if (idn === 'aiModel') { c3.model = v; delete c3.okModel; }
        else {
          if (v && !/^https:\/\/[^\s]+$/.test(v)) { A.toast('接口地址要以 https:// 开头'); this.value = c3.base || DEF.base; return; }
          c3.base = v || DEF.base;
        }
        saveCfg(c3); A.toast('已保存');
      };
    });
  }

  window.AI = {
    open: open, close: close, isOpen: isOpen, renderEntry: renderEntry, renderShopCard: renderShopCard,
    refresh: function () { renderEntry(); if (isOpen()) renderBody(); }
  };
  renderEntry();
})();
