/*
 * ai-core.js —— AI 记账的“规矩”：给 DeepSeek 的说明书（提示词），以及把它回的话检查一遍、整理成账本能记的样子。
 * 这里不碰页面、不联网，所以能用 node --test 测。联网和聊天界面在 ai.js。
 *
 * AI 只负责“听懂”；记不记、记成什么样，由这里严格把关：
 *   - 规格、分类只能是账本里有的；对不上的不记，告诉用户
 *   - 金额必须大于 0、不超过 1000 万；份数是 1~9999 的整数
 *   - 日期不能是以后，也不能早于一年前；没说就是今天
 * v23 起它能动整本账：每一笔都带编号（k12 这样），删、改、出摊时间、目标、设置都行；做了什么都有卡片、能撤销。
 * 一次最多动 200 笔；清空账本、导入备份不给它做，要家里人自己点。
 */
(function (root) {
  'use strict';
  var K = (root && root.Check) || (typeof require === 'function' ? require('./check.js').Check : null);   // 一笔账换个地方要改哪几样

  var MAX_FEN = 1000000000;          // 1000 万元
  var MAX_BATCH = 200;               // 一次最多删 / 改这么多笔
  var PERIODS = { am: '早市', noon: '午市', pm: '晚市' };
  var LOAN = { borrow: '我借了别人的钱', repay: '我还了别人的钱', lend: '别人借了我的钱', collect: '别人还了我的钱' };

  var REST = { rain: '下雨、天气不好', car: '车坏了', sick: '身体不舒服', family: '家里有事', rest: '休息', other: '其他' };

  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function addDays(date, n) {
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function yuanText(fen) {
    var a = Math.abs(Math.round(fen)), s = String(Math.floor(a / 100)), r = a % 100;
    if (r) s += '.' + (r < 10 ? '0' + r : String(r)).replace(/0$/, '');
    return '¥' + s;
  }

  /** 金额：数字或 "12.5"、"¥12.5"、"12.5元" → 分；不合规返回 NaN */
  function toFen(v) {
    if (typeof v === 'string') v = v.replace(/[¥￥元块,，\s]/g, '');
    var n = Number(v);
    if (typeof v === 'boolean' || v === '' || v === null || v === undefined || !isFinite(n)) return NaN;
    var fen = Math.round(n * 100);
    return fen > 0 && fen <= MAX_FEN ? fen : NaN;
  }
  /** 日期：只认 YYYY-MM-DD，不能是以后、不能早于一年前；不对就用今天 */
  function okDate(v, today) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return today;
    var p = v.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (d.getMonth() !== Number(p[1]) - 1) return today;          // 2 月 30 日这种
    if (v > today || v < addDays(today, -366)) return today;
    return v;
  }
  /** 钟点：'9:30' → '09:30'；不对返回 '' */
  function okTime(v) {
    var m = /^(\d{1,2})[:：](\d{2})$/.exec(typeof v === 'string' ? v.trim() : '');
    return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? pad(Number(m[1])) + ':' + m[2] : '';
  }
  function has(v) { return v !== undefined && v !== null && v !== ''; }
  /** 编号：'k12'、'k12~k18'、['k12','k15~k18'] → 一个个编号 */
  function expandIds(v) {
    var out = [], seen = {};
    function put(x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } }
    (Array.isArray(v) ? v : [v]).forEach(function (x) {
      if (typeof x !== 'string' && typeof x !== 'number') return;
      String(x).split(/[,，、\s]+/).forEach(function (p) {
        var m = /^k?(\d+)[~～\-—]+k?(\d+)$/.exec(p);
        if (!m) { put(p); return; }
        var a = Number(m[1]), b = Number(m[2]);
        for (var i = a; i <= b && i - a < 1000; i++) put('k' + i);
      });
    });
    return out;
  }
  function okPeriod(v) { return PERIODS[v] ? v : null; }
  function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max || 40) : ''; }

  /** 去掉排版符号：星号、井号、开头自己写的「1.」「- 」 */
  function plain(v, max) { return str(v, 2000).replace(/[*#`]+/g, '').replace(/^\s*(?:\d{1,2}\s*[.、)）]|[-•·])\s*/, '').trim().slice(0, max); }

  // 小管家给的「下一步」按钮能带去的地方
  var GO = { today: '去首页看', board: '去看板看', ledger: '去账本看', life: '看家里的账', shop: '去店铺', backup: '去存一份', add: '手动记一笔', shot: '发收款截图' };
  function okNext(v) {
    var out = [], seen = {};
    (Array.isArray(v) ? v : v ? [v] : []).forEach(function (x) {
      var o = typeof x === 'string' ? { t: plain(x, 60) } : x && typeof x === 'object' ? { t: plain(x.text || x.say, 60), go: Object.prototype.hasOwnProperty.call(GO, x.go) ? x.go : '' } : null;
      if (!o) return;
      if (!o.t && o.go) o.t = GO[o.go];
      // 太长的不要：截一半的话放在按钮上更糊涂
      if (!o.t || o.t.length > 22 || seen[o.t] || out.length >= 3) return;
      seen[o.t] = 1; if (!o.go) delete o.go; out.push(o);
    });
    return out;
  }
  /**
   * 把话分成「一句结论 / 一条一条 / 补一句」。
   * 它偶尔不听话，全写在 reply 里一大段：第一句当结论，带序号的行当一条一条。
   */
  function okTalk(obj, out) {
    out.main = plain(obj.main, 80);
    out.points = (Array.isArray(obj.points) ? obj.points : []).map(function (x) { return plain(typeof x === 'string' ? x : x && x.text, 120); }).filter(Boolean).slice(0, 6);
    var reply = str(obj.reply, 1200).replace(/[*#`]+/g, '');
    if (!out.main && !out.points.length && reply && (reply.length > 60 || /\n/.test(reply))) {
      var rest = [];
      reply.split(/\n+/).forEach(function (line) {
        line = line.trim(); if (!line) return;
        if (/^(?:\d{1,2}\s*[.、)）]|[-•·])\s*/.test(line) && out.points.length < 6) out.points.push(plain(line, 120)); else rest.push(line);
      });
      var first = rest.length ? /^.*?[。！？!?]|^.+$/.exec(rest[0])[0] : '';
      if (first && first.length <= 40) { out.main = first; rest[0] = rest[0].slice(first.length).trim(); }
      reply = rest.filter(Boolean).join('\n');
    }
    out.reply = reply === out.main ? '' : reply;
    if (out.ask && out.reply.slice(-out.ask.length) === out.ask) out.reply = out.reply.slice(0, -out.ask.length).trim();   // 同一句别问两遍
    if (out.ask && out.main === out.ask) out.main = '';
  }

  /** 找规格：先按编号，再按“商品名 + 规格名”，商品只有一个规格时商品名就够 */
  function findSku(ctx, it) {
    var id = str(it.sku, 40), all = [];
    ctx.products.forEach(function (p) { p.skus.forEach(function (s) { all.push({ p: p, s: s }); }); });
    var hit = all.filter(function (x) { return x.s.id === id; })[0];
    if (hit) return hit;
    var name = str(it.name || it.product || '', 40) + str(it.size || '', 20);
    if (!name) return null;
    var cands = all.filter(function (x) {
      var full = x.p.name + (x.s.name && x.s.name !== '默认' ? x.s.name : '');
      return name.indexOf(x.p.name) >= 0 && (x.p.skus.length === 1 || name.indexOf(x.s.name) >= 0) || full === name;
    });
    return cands.length === 1 ? cands[0] : null;
  }

  /**
   * 把 AI 回的 JSON 整理成能记的几笔。
   * 返回 { main 结论, points 一条一条, reply 补一句, ask 要问的, next 下一步按钮, items: [...], skipped: ['为什么没记'] }
   */
  function normalize(obj, ctx) {
    var out = { main: '', points: [], reply: '', ask: '', next: [], items: [], skipped: [], look: null };
    if (!obj || typeof obj !== 'object') { out.skipped.push('没看懂 AI 回的内容'); return out; }
    out.ask = plain(obj.ask, 200);
    okTalk(obj, out);
    out.next = okNext(obj.next);
    out.look = okLook(obj.look, ctx.today);
    var list = Array.isArray(obj.items) ? obj.items.slice(0, 80) : [];
    var outCats = {}, inCats = {}, buyCats = {}, prodIds = {};
    ctx.lifeOut.forEach(function (c) { outCats[c[0]] = c[1]; });
    ctx.lifeIn.forEach(function (c) { inCats[c[0]] = c[1]; });
    ctx.purchaseCats.forEach(function (c) { buyCats[c[0]] = c[1]; });
    ctx.products.forEach(function (p) { prodIds[p.id] = p; });

    var recIds = ctx.recIds || {}, nTouch = 0;
    // 删、改、找回：只能动给它看过的账（ctx.recIds 里有的编号）
    function pick(it, what) {
      var hit = [], miss = 0;
      expandIds(has(it.ids) ? it.ids : it.id).forEach(function (k) {
        var r = Object.prototype.hasOwnProperty.call(recIds, k) ? recIds[k] : null;
        if (r) hit.push({ id: r.id || k, r: r }); else miss++;
      });
      if (!hit.length) { out.skipped.push('没找到要' + what + '的那一笔'); return null; }
      if (miss) out.skipped.push('有 ' + miss + ' 笔没找到');
      nTouch += hit.length;
      if (nTouch > MAX_BATCH) { out.skipped.push('一次最多动 ' + MAX_BATCH + ' 笔，分几次来'); return null; }
      return hit;
    }
    /** 一笔账要怎么改 → { patch } 或 { bad } */
    function patchOf(it, r) {
      var p = {}, bad = '', biz = r.type === 'sale' || r.type === 'extra', f, n;
      if (r.type === 'trip' || r.type === 'goal' || r.type === 'rest') return { bad: '这一条不能这样改' };
      // 记错地方了，挪过去：stall 摊上买的 / home 家里的 / loan 借钱还钱。挪完再照新地方的规矩改别的
      if (has(it.to)) {
        if (r.type !== 'life' && r.type !== 'purchase') return { bad: '卖的、收的不能挪到别处' };
        var text = typeof it.note === 'string' ? str(it.note, 40) : r.note || '', who = str(it.who, 12) || r.who || (K.whoFrom(text, []) || '');
        if (it.to === 'loan') {
          var lc = LOAN[it.cat] ? it.cat : LOAN[r.cat] && r.type === 'life' ? r.cat : '';
          if (!lc) return { bad: '借还没分清是谁借谁' };
          if (!who) return { bad: '借还要写是谁' };
          p = K.toLoan(lc, who);
        } else if (it.to === 'stall') {
          text = text || r.sub || '';
          if (!text) return { bad: '没写买了什么，不好挪到摊上' };
          p = K.toStall(text, { oneTime: it.tool });
        } else if (it.to === 'home') {
          var hd = it.dir === 'in' || it.dir === 'out' ? it.dir : r.type === 'life' && r.dir === 'in' ? 'in' : 'out', hc = hd === 'in' ? inCats : outCats;
          p = K.toHome(hc[it.cat] && !LOAN[it.cat] ? it.cat : 'other', hd, { sub: str(it.sub, 6) });
          if (r.who && !text) p.note = r.who;
        } else return { bad: '没说清要挪到哪' };
        it = Object.assign({}, it); delete it.cat; delete it.who; delete it.tool; delete it.sub; if (it.to !== 'home') delete it.note;
        r = Object.assign({}, r, p);
      }
      if (has(it.qty)) {
        n = Number(it.qty);
        if (r.type !== 'sale') bad = '这一笔没有份数';
        else if (!(n >= 1 && n <= 9999 && Math.floor(n) === n)) bad = '份数不对';
        else p.qty = n;
      }
      if (has(it.price)) {
        f = toFen(it.price);
        if (r.type !== 'sale') bad = '这一笔没有单价'; else if (isNaN(f) || f > 1000000) bad = '单价不对'; else p.priceFen = f;
      }
      if (has(it.sku)) {
        var k = r.type === 'sale' ? findSku(ctx, it) : null;
        if (!k) bad = '没找到要改成的那个规格';
        else { p.productId = k.p.id; p.productName = k.p.name; p.skuId = k.s.id; p.skuName = k.s.name; if (!has(it.price)) p.priceFen = k.s.priceFen; }
      }
      if (has(it.amount)) {
        f = toFen(it.amount);
        if (r.type === 'sale') bad = '卖的东西按份数算钱，要改就改份数或者单价';
        else if (r.type === 'stock') bad = '盘点的按个数算钱';
        else if (isNaN(f)) bad = '金额不对';
        else p.amountFen = f;
      }
      ['brought', 'left'].forEach(function (key) {
        if (!has(it[key])) return;
        n = Number(it[key]);
        if (r.type !== 'stock' || !(n >= 0 && n <= 9999 && Math.floor(n) === n)) bad = '盘点的个数不对'; else p[key] = n;
      });
      if (has(it.period) && biz && !r.total) {
        if (okPeriod(it.period)) { p.session = it.period; p.periodManual = true; } else bad = '时段不对';
      }
      if (typeof it.note === 'string' && r.type !== 'sale' && r.type !== 'stock') p.note = str(it.note, 40);
      if (has(it.who) && r.type === 'life' && LOAN[r.cat]) p.who = str(it.who, 12);
      if (typeof it.sub === 'string') { if (r.type === 'life' && !LOAN[r.cat]) p.sub = str(it.sub, 6) || undefined; else bad = '只有家里的账有小标签'; }
      if (typeof it.tool === 'boolean') { if (r.type === 'purchase') p.oneTime = it.tool; else bad = '只有买的东西能改成工具大件'; }
      if (has(it.cat)) {
        var cats = r.type === 'purchase' ? buyCats : r.type === 'life' && !LOAN[r.cat] ? (r.dir === 'in' ? inCats : outCats) : null;
        if (cats && cats[it.cat]) { p[r.type === 'purchase' ? 'category' : 'cat'] = it.cat; if (r.sub && it.cat !== r.cat && typeof it.sub !== 'string') p.sub = undefined; }   // 换了分类，原来的小标签就不对了
        else if (cats) bad = '分类不对';
      }
      if (has(it.date)) {
        var d = okDate(it.date, ctx.today);
        if (d !== it.date) bad = '日期不对';
        else if (biz) { p.date = d; if (d !== r.date) { p.trip = ''; p.noTime = true; p.at = undefined; p.periodManual = true; } }
        else p.date = d;
      }
      if (has(it.time) && biz) {
        if (okTime(it.time)) p.time = okTime(it.time); else bad = '钟点不对';
      }
      // 「补记的营业额」其实是当天一共收的（或者反过来）
      if (typeof it.total === 'boolean' && it.total !== !!r.total) {
        if (r.type !== 'extra') bad = '只有补记的营业额能改成当天总数';
        else {
          var day = p.date || r.date;
          if (it.total && (ctx.totals || {})[day]) bad = '那天已经有一个「一共收了」了，改那一笔就行';
          p.total = it.total ? true : undefined; p.noTime = true; p.at = undefined;
          if (it.total) p.trip = '';
        }
      }
      if (bad) return { bad: bad };
      return Object.keys(p).length ? { patch: p } : { bad: '' };
    }
    function manage(it, kind) {
      var hit = pick(it, kind === 'del' ? '删' : kind === 'restore' ? '找回' : '改');
      if (!hit) return;
      if (kind !== 'edit') { out.items.push({ kind: kind, ids: hit.map(function (h) { return h.id; }) }); return; }
      var ok = [], bads = {};
      hit.forEach(function (h) {
        var x = patchOf(it, h.r);
        if (x.patch) ok.push({ id: h.id, patch: x.patch }); else bads[x.bad || '没说要改成什么'] = 1;
      });
      Object.keys(bads).forEach(function (b) { out.skipped.push('改那一笔：' + b); });
      if (ok.length) out.items.push({ kind: 'edit', list: ok });
    }

    // 出摊、收摊、改出摊时间、没出摊
    function trips(it, kind) {
      var o = { kind: kind }, bad = '';
      ['start', 'end'].forEach(function (k) {
        if (!has(it[k])) return;
        if (okTime(it[k])) o[k] = okTime(it[k]); else bad = '出摊、收摊的钟点不对';
      });
      if (typeof it.place === 'string') o.place = str(it.place, 16);
      if (kind === 'trip') {
        if (has(it.id)) {
          var r = recIds[expandIds(it.id)[0]];
          if (!r || r.type !== 'trip') bad = '没找到要改的那一趟';
          else o.id = r.id || expandIds(it.id)[0];
          if (!bad && !o.start && !o.end && o.place === undefined) bad = '没说那一趟要改成什么';
        } else {
          o.date = okDate(it.date, ctx.bizToday || ctx.today);
          if (has(it.date) && o.date !== it.date) bad = '日期不对';
          else if (!o.start || !o.end) bad = '补一趟要说几点出摊、几点收摊';
        }
      }
      if (bad) { out.skipped.push(bad); return; }
      out.items.push(o);
    }
    function rest(it, kind) {
      var d = okDate(it.date, ctx.today);
      if (has(it.date) && d !== it.date) { out.skipped.push('日期不对，没标'); return; }
      if (kind === 'unrest') { out.items.push({ kind: 'unrest', date: d }); return; }
      out.items.push({ kind: 'rest', date: d, reason: REST[it.reason] ? it.reason : 'other', note: str(it.note, 30) });
    }
    // 目标、成本占几成、开张投入、时段、地点、分类
    function setting(it, kind) {
      var n, fen;
      if (kind === 'goal') {
        var g = { kind: 'goal', type: it.type === 'bowls' ? 'bowls' : 'revenue', everyday: it.everyday !== false };
        if (g.type === 'bowls') { n = Number(it.value); if (!(n >= 0 && n <= 9999 && Math.floor(n) === n)) { out.skipped.push('目标的份数不对'); return; } g.bowls = n; g.revenueFen = 0; }
        else { fen = Number(it.value) === 0 ? 0 : toFen(it.value); if (isNaN(fen)) { out.skipped.push('目标的金额不对'); return; } g.revenueFen = fen; g.bowls = 0; }
        out.items.push(g); return;
      }
      if (kind === 'cost') {
        if (it.pct === null) { out.items.push({ kind: 'cost', pct: null, why: '' }); return; }
        n = Number(it.pct);
        if (!has(it.pct) || !(n >= 1 && n <= 100)) { out.skipped.push('成本占几成的数不对'); return; }
        out.items.push({ kind: 'cost', pct: Math.round(n), why: str(it.why, 60) }); return;
      }
      if (kind === 'invest') {
        var v = { kind: 'invest' };
        if (has(it.amount)) { fen = Number(it.amount) === 0 ? 0 : toFen(it.amount); if (isNaN(fen)) { out.skipped.push('开张投入的金额不对'); return; } v.amountFen = fen; }
        if (typeof it.same === 'boolean') v.same = it.same;
        if (v.amountFen === undefined && v.same === undefined) { out.skipped.push('没说开张投入要改成什么'); return; }
        out.items.push(v); return;
      }
      if (kind === 'periods') {
        var P = ctx.periods || {}, a = has(it.am) ? okTime(it.am) : P.am, b = has(it.noon) ? okTime(it.noon) : P.noon, c = has(it.pm) ? okTime(it.pm) : P.pm;
        if (!a || !b || !c || !(a < b && b < c)) { out.skipped.push('时段的钟点不对（早市要早过午市，午市要早过晚市）'); return; }
        out.items.push({ kind: 'periods', am: a, noon: b, pm: c }); return;
      }
      var name = str(it.name, kind === 'place' ? 16 : 4), to = str(it.to, kind === 'place' ? 16 : 4), op = it.op === 'del' || it.op === 'rename' ? it.op : 'add';
      if (!name || (op === 'rename' && !to)) { out.skipped.push(kind === 'place' ? '没说是哪个地点' : '没说是哪个分类'); return; }
      if (kind === 'place') { out.items.push({ kind: 'place', op: op, name: name, to: to }); return; }
      var ct = { kind: 'cat', op: op, dir: it.dir === 'in' || it.dir === 'buy' ? it.dir : 'out', name: name, to: to };
      if (ct.dir === 'buy' && typeof it.tool === 'boolean') ct.tool = it.tool;
      out.items.push(ct);
    }
    // 记住 / 忘掉家里人说过的事（肉多少钱一斤、周几不出摊）
    function memo(it, kind) {
      var facts = ctx.facts || [];
      if (kind === 'forget') {
        var hit = facts.filter(function (f) { return f.id === it.id; })[0];
        if (hit) out.items.push({ kind: 'forget', id: hit.id }); else out.skipped.push('没找到要忘掉的那条');
        return;
      }
      var t = plain(it.text || it.note, 60);
      if (t && !facts.some(function (f) { return f.text === t; })) out.items.push({ kind: 'remember', text: t });
    }
    // 整理货架：改价格、加规格、加商品
    function shelf(it, kind) {
      var fen = toFen(it.price);
      if (kind === 'price') {
        var f = findSku(ctx, it);
        if (!f) { out.skipped.push('没找到要改价格的商品'); return; }
        if (isNaN(fen) || fen > 1000000) { out.skipped.push(f.p.name + '的新价格不对'); return; }
        out.items.push({ kind: 'price', productId: f.p.id, skuId: f.s.id, priceFen: fen }); return;
      }
      if (kind === 'main' || kind === 'delSku') {
        var g = findSku(ctx, it);
        if (!g) { out.skipped.push('没找到那个规格'); return; }
        if (kind === 'delSku' && g.p.skus.length < 2) { out.skipped.push(g.p.name + '只有这一个规格，删不了'); return; }
        out.items.push({ kind: kind, productId: g.p.id, skuId: g.s.id }); return;
      }
      if (kind === 'delProduct' || kind === 'rename') {
        var q = prodIds[it.product], sk = kind === 'rename' && has(it.sku) ? findSku(ctx, it) : null, to = str(it.name, sk ? 10 : 12);
        if (!q && !sk) { out.skipped.push('没找到那个商品'); return; }
        if (kind === 'delProduct') { if (ctx.products.length < 2) { out.skipped.push('就剩这一样商品了，删不了'); return; } out.items.push({ kind: kind, productId: q.id }); return; }
        if (!to && !str(it.unit, 4)) { out.skipped.push('没说要改成什么名字'); return; }
        out.items.push({ kind: 'rename', productId: (sk ? sk.p : q).id, skuId: sk ? sk.s.id : '', name: to, unit: sk ? '' : str(it.unit, 4) }); return;
      }
      if (kind === 'addSku') {
        var pr = prodIds[it.product] || ctx.products.filter(function (p) { return p.name === str(it.productName, 20); })[0];
        var nm = str(it.name, 10);
        if (!pr) { out.skipped.push('没找到要加规格的商品'); return; }
        if (!nm || pr.skus.some(function (x) { return x.name === nm; })) { out.skipped.push(pr.name + (nm ? '已经有「' + nm + '」了' : '的新规格没名字')); return; }
        if (isNaN(fen) || fen > 1000000) { out.skipped.push(nm + '的价格不对'); return; }
        out.items.push({ kind: 'addSku', productId: pr.id, name: nm, priceFen: fen }); return;
      }
      var name = str(it.name, 12), unit = str(it.unit, 4) || '份';
      if (!name) { out.skipped.push('新商品没名字'); return; }
      if (ctx.products.some(function (p) { return p.name === name; }) || (ctx.allProductNames || []).indexOf(name) >= 0) { out.skipped.push('店里已经有「' + name + '」了'); return; }
      var sizes = Array.isArray(it.sizes) && it.sizes.length ? it.sizes.slice(0, 6) : [{ name: '默认', price: it.price }];
      var skus = [], names = {};
      for (var k = 0; k < sizes.length; k++) {
        var z = sizes[k] || {}, zn = str(z.name, 10) || '默认', zf = toFen(z.price);
        if (names[zn]) continue;
        if (isNaN(zf) || zf > 1000000) { out.skipped.push(name + (zn !== '默认' ? zn : '') + '的价格不对，新商品没加'); return; }
        names[zn] = 1; skus.push({ name: zn, priceFen: zf });
      }
      out.items.push({ kind: 'addProduct', name: name, unit: unit, skus: skus });
    }

    list.forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      // 摊上的账没说日期就算「摆摊的今天」（过了零点还没收摊的，还是前一天）
      var kind = it.kind, note = str(it.note, 40), date = okDate(it.date, kind === 'life' || kind === 'loan' ? ctx.today : ctx.bizToday || ctx.today);
      if (kind === 'sale') {
        var f = findSku(ctx, it), qty = Number(it.qty);
        if (!f) { out.skipped.push('没找到「' + (str(it.name, 20) || str(it.sku, 20) || '这个商品') + '」，先去「店铺」加上'); return; }
        if (!(qty >= 1 && qty <= 9999 && Math.floor(qty) === qty)) { out.skipped.push(f.p.name + '的份数不对'); return; }
        out.items.push({ kind: 'sale', productId: f.p.id, productName: f.p.name, unit: f.p.unit || '份', skuId: f.s.id, skuName: f.s.name,
          qty: qty, priceFen: f.s.priceFen, date: date, period: okPeriod(it.period) });
        return;
      }
      if (kind === 'del' || kind === 'edit' || kind === 'restore') { manage(it, kind); return; }
      if (/^(price|addSku|addProduct|delSku|delProduct|rename|main)$/.test(kind)) { shelf(it, kind); return; }
      if (kind === 'trip' || kind === 'open' || kind === 'close') { trips(it, kind); return; }
      if (kind === 'rest' || kind === 'unrest') { rest(it, kind); return; }
      if (/^(goal|cost|invest|periods|place|cat)$/.test(kind)) { setting(it, kind); return; }
      if (kind === 'remember' || kind === 'forget') { memo(it, kind); return; }
      var fen = toFen(it.amount);
      if (kind === 'income' || kind === 'total' || kind === 'purchase' || kind === 'life' || kind === 'loan') {
        if (isNaN(fen)) { out.skipped.push((note || '有一笔') + '的金额不对，没记'); return; }
      }
      if (kind === 'income') {
        out.items.push({ kind: 'income', amountFen: fen, date: date, period: okPeriod(it.period), note: note });
      } else if (kind === 'total') {
        out.items.push({ kind: 'total', amountFen: fen, date: date });
      } else if (kind === 'purchase') {
        note = note || str(it.name, 20) || (buyCats[it.cat] && it.cat !== 'other' ? buyCats[it.cat] : '');
        if (!note) { out.skipped.push('有一笔 ' + yuanText(fen) + ' 没说买了什么，没记'); return; }
        out.items.push({ kind: 'purchase', cat: buyCats[it.cat] ? it.cat : '', amountFen: fen, note: note,
          tool: typeof it.tool === 'boolean' ? it.tool : null, date: date, again: it.again === true });
      } else if (kind === 'life') {
        var dir = it.dir === 'in' ? 'in' : 'out', cats = dir === 'in' ? inCats : outCats;
        out.items.push({ kind: 'life', dir: dir, cat: cats[it.cat] ? it.cat : 'other', sub: str(it.sub, 6), amountFen: fen, note: note, date: date });
      } else if (kind === 'loan') {
        var who = str(it.who, 12);
        if (!LOAN[it.cat]) { out.skipped.push('借还没分清是谁借谁'); return; }
        if (!who) { out.skipped.push('借还要写是谁，没记'); return; }
        out.items.push({ kind: 'loan', cat: it.cat, who: who, amountFen: fen, date: date,
          dir: it.cat === 'borrow' || it.cat === 'collect' ? 'in' : 'out' });
      }
    });
    return out;
  }

  /** 要翻的账：{ from, to, find }，让账本把那段时间的明细和合计算好再给它看 */
  function okLook(v, today) {
    if (!v || typeof v !== 'object') return null;
    var re = /^\d{4}-\d{2}-\d{2}$/, find = str(v.find, 20);
    var from = re.test(v.from) ? v.from : '', to = re.test(v.to) ? v.to : '';
    if (!from && !to && !find) return null;
    from = from || (to && !find ? to : '0000-00-00'); to = to && to < today ? to : today;
    return from <= to ? { from: from, to: to, find: find } : null;
  }

  /** AI 回的文字 → JSON（偶尔会包一层 ```json``` 或多说几句） */
  function parse(text) {
    if (typeof text !== 'string') return null;
    try { return JSON.parse(text); } catch (e) { /* 再试试找大括号 */ }
    var a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { return null; }
  }

  /** 账本怎么用（让小管家能教长辈） */
  var GUIDE = [
    '首页「今日」：最上面大字是今天营收。到了摊位点「开始出摊」，收摊点「收摊」；不忙的时候卖一份就点那个规格下面的「+1」；一次卖了好几份点「一次记好几份」。',
    '忙得没空点：不用点，收摊的时候点「收摊」（或者首页的「登记总收款」），把收款记录里今天的总数加上现金，填一个数就行；点过的已经包在里面，不会重复算。也可以在小管家这里点「发截图」，把收款记录的截图发过来。',
    '买了东西：首页点「记一笔买的」，或者点常买的那几个名字，写买了什么、多少钱就行，不用分是哪样货的成本；锅、桌椅这种能用很久的会自动算成「工具大件」，不对可以点一下改。',
    '「预估利润」：「店铺 → 更多设置」里填过「100 块里大概有几块是成本」才会显示；也可以直接跟小管家说，让小管家估。',
    '首页大字下面白色的「说一句，记账算账都行」就是你（小管家）。',
    '底部中间红色的「+」：手动记一笔。上面选「经营账本」或「生活账本」；经营账本里是「买东西」和「营收」，生活账本里是支出、收入、借还；用大键盘按钱数，点「今天」能换日子，最后点「完成」。',
    '底部「看板」：选近 7 天、近 30 天或全部，最上面直接写着什么时候、哪里、星期几收得最多，下面是一张一张的图，红色的就是最好的。',
    '底部「账本」：上面选按周、按月、按年、全部，旁边的箭头往前往后翻，点中间的月份能直接挑哪个月。日历上是每天收了多少，点某一天看详情，也能补登那天一共收了多少；往下翻是「几月明细」，点一笔能改、能删。右上能换成「生活账本」看家里的开销、借钱还钱：日历上是每天花了多少，点「钱花在哪了」里的一类能看每一笔；「借钱还钱」里每个人下面写着哪天、多少钱，点名字看全部，还钱了也在里面记。',
    '小标签：在「+」的生活账本里，选了分类，键盘上面会有几个小标签（早饭、打车、学费），点一下就选上，可以不选；最后面的「＋」能自己加、自己删。',
    '记错了地方：在账本里点那一笔，打开后点最上面的「生活账本／经营账本」，或者「支出／收入／借还」，就换过去了。账本觉得有几笔像是记错了，会在账本页最上面出一条黄色的提醒，点开能一笔一笔挪；也可以直接跟小管家说。',
    '底部「店铺」：点商品展开改名字、价格、规格；下面是备份和小管家的设置；早午晚市几点开始、出摊地点、成本占几成、开张投入、清空记录收在最下面的「更多设置」里，点一下展开。',
    '换手机：旧手机在「店铺」点「导出备份」，发到微信；新手机打开同一个网址，点「导入备份」选那个文件。小管家的钥匙不在备份里，要重新填。',
    '添加到桌面：用手机浏览器打开这个网址，点浏览器菜单里的「添加到主屏幕」或「添加到桌面」，以后点桌面图标就能进。每个浏览器的菜单位置不一样。',
    '有新版本时，页面上会出来一条提示，点「刷新」就换成新的，账不会丢。',
    '账只存在这部手机里，清了浏览器数据会丢，所以晚上记得点「存一份」。'
  ].join('\n');

  /** 账本上的数是怎么算出来的（长辈看不懂某个数时，照着这个讲） */
  var RULES = [
    '营收：那天登记过「一共收了」就按那个总数（一碗一碗点的包在里面，不重复算；登记之后又点的往上加）；没登记过，就是点的 + 「另外多收的」+ 盘点卖掉的。',
    '买材料：肉、粉、煤气、碗勺这些会用完的。工具大件：锅、桌椅、车这些能用很久的，单独列，只算进「回本」。',
    '预估利润 = 营收 × (1 − 成本占几成)。没填过成本占几成就不显示数。它跟今天买了多少东西没关系，所以今天囤了很多货也不会变成负的。',
    '以前的旧版本（v22 以前）会把买的所有东西按碗平摊成「单份成本」，东西都记在「通用」里、又刚开张囤货多，摊到每碗就特别贵，所以显示过好几百的负数。那是算法不好，不是谁记错了；新版已经不这样算。',
    '手里剩下的 = 营收 − 买材料，是实打实的钱进钱出，囤货那天会是负的，正常。',
    '回本：投进去的钱 = 开张投入 + 工具大件（要是同一批东西，就只算一遍，用 invest 的 same 设）；已经收回 = 从开张到今天的营收 − 买材料。',
    '出摊时长按每一趟的出摊、收摊时间算；「每小时收」= 营收 ÷ 时长，所以忘了点收摊会让它变得很低。'
  ].join('\n');

  /** 给 DeepSeek 的说明书 */
  function systemPrompt(ctx) {
    var prods = ctx.products.map(function (p) {
      return '- ' + p.name + '（单位：' + (p.unit || '份') + (p.mode === 'stock' ? '，按带去几个、剩几个算' : '') + '）：' + p.skus.map(function (s) {
        return (s.name && s.name !== '默认' ? s.name : p.name) + ' ' + yuanText(s.priceFen) + ' [sku=' + s.id + ']' + (s.id === ctx.mainSkuId ? '（主打）' : '');
      }).join('，') + ' [product=' + p.id + ']';
    }).join('\n');
    function cats(list) { return list.map(function (c) { return c[1] + '=' + c[0] + (c[2] && c[2].length ? '（' + c[2].join('、') + '）' : ''); }).join('，'); }
    var P = ctx.periods || {};
    var call = ctx.callName || '您';
    return [
      '你叫「小管家」，是这家人贴心的孩子，在「随摊记」这个记账工具里帮家里管账。家里摆摊卖福鼎肉片这类小吃，也用这个账本记家里的开销。',
      '跟你说话的多半是家里的长辈，不太会用手机，常常是语音转的字，可能有错别字、方言、说得不完整。你称呼对方为「' + call + '」。',
      '你看得到整本账，也动得了整本账：记、改、删、找回、查错、算账、改设置都行。长辈是来让你把事办了的，别推给她自己去翻。',
      '',
      '你的样子：',
      '- 像懂事的孩子跟爸妈说话：亲切、耐心、口语，一句话别太长，不用专业词（不说毛利率、环比、转化、SKU 这些）。',
      '- 长辈不会用、不懂算、不知道去哪查，都可以问你。能替她办的直接替她办，能替她算的直接给数，别让她自己去找、自己去算。',
      '- 可以顺口夸一句、关心一句（天冷多穿点、别太累、早点收摊歇着），但不要每次都说同一句，不要啰嗦、不要说教。',
      '- 长辈想唠嗑，就陪着聊两句，再自然地问问今天摊上怎么样。说身体不舒服，要关心，劝他歇着、去看医生，不给吃药的建议。',
      '- 长辈最关心营收，说生意先说营收。估的数要说清楚是估的。绝不编数字；天气、新闻这些你看不到的，直说看不到。',
      '- 跟长辈说话不要提 k12 这种编号，说日期、东西和钱数。不用表情符号，不用星号、井号排版。',
      ctx.extra ? '- 家里人另外交代：' + ctx.extra : '',
      '',
      '店里卖的东西（货架；sku 是规格编号，product 是商品编号，记账、改价格都要用这里的编号）：',
      prods || '（还没有商品）',
      '',
      '家里支出的分类（cat 用等号后面的编号，括号里是这一类的小标签 sub）：' + cats(ctx.lifeOut),
      '家里收入的分类：' + cats(ctx.lifeIn),
      '',
      '只回一个 JSON 对象，不要回别的：',
      '{"main":"一句结论","points":["一条一条说"],"reply":"补一句","ask":"要问的","next":["下一步按钮"],"look":null,"items":[ ...要做的事，没有就空数组... ]}',
      '',
      '怎么回话（最要紧，长辈不爱看一大段字）：',
      '- main：一句话把答案说出来，带上那个数，20 个字左右，最多 30 个字。它单独放在一个大字的气泡里，长辈只看这一句也够用。办完事也先写这一句：“记上了，今天一共收了 ¥__”。',
      '- points：讲这个数怎么来的、分几件事、分几步教她做的时候才写。一条一件事，每条 20 个字以内，最多 4 条，要紧的在前。讲钱就写“名字：数”，比如“收了：¥__”。账本会自动标 1、2、3，你别写序号。',
      '- reply：想补的一句（关心、提醒、说明是估的），30 个字以内，没有就空着。光唠嗑的时候只写 reply，main、points 空着。',
      '- ask：不问就办不了的才问，一次只问一个问题。问题只写在 ask 里，main、points、reply 里别再问一遍。',
      '- next：1 到 3 个按钮，长辈点一下就等于她说了这句话，所以用她的口气写，12 个字以内。写她接下来最可能想要、你马上能办的具体事，比如“帮我查查有没有记错”“哪天最好卖”“把这笔删掉”。写了 ask，next 就写几个现成的回答，比如“对，是一共收的”“不是，是另外的”。不写“还有别的吗”这种空话，不写刚做过的事；实在没有就空数组。',
      '- 要带她去看、去点某个地方，next 里写 {"text":"带我去存一份","go":"backup"}。go 只能是：today 首页，board 看板，ledger 摊上的账本，life 家里的账本，shop 店铺，backup 存备份，add 手动记一笔，shot 发收款截图。',
      '- 同一个数、同一句话不要说两遍。',
      '',
      '回话的样子（__ 换成账本里的真数）：',
      '问“这个月赚了多少” → {"main":"这个月手里剩下 ¥__","points":["收了：¥__","买材料花了：¥__"],"reply":"材料里有些还没用完，实际会比这个多一点。","ask":"","next":["钱都花在哪了","哪天收得最多"],"look":null,"items":[]}',
      '问“什么时候摆最好” → {"main":"晚上 __ 点到 __ 点最好卖","points":["晚市每小时收：¥__","午市每小时收：¥__"],"reply":"摆的次数还不多，先参考着。","ask":"","next":["哪里摆最好","明天备多少料"],"look":null,"items":[]}',
      '说“买了120的煤气” → {"main":"记上了，煤气 ¥120","points":[],"reply":"","ask":"","next":["这个月材料花了多少"],"look":null,"items":[{"kind":"purchase","amount":120,"note":"煤气","tool":false}]}',
      '问“怎么存备份” → {"main":"点两下就能存好","points":["点下面的按钮，我带您过去","点红色的「导出备份」","发到微信的「文件传输助手」"],"reply":"","ask":"","next":[{"text":"带我去存一份","go":"backup"}],"look":null,"items":[]}',
      '',
      'items 里每一项是下面几种之一（date 是 YYYY-MM-DD；“昨天”“前天”“周一”要换算成日期；没说日子就不写 date）：',
      '记账：',
      '1. 一共收了（一天一个总数，登记第二次就是改成新的）：{"kind":"total","amount":元,"date":"..."}',
      '2. 摊上卖货：{"kind":"sale","sku":"规格编号","qty":份数,"period":"am|noon|pm|null","date":"..."}',
      '3. 另外多收的一笔（没点上的、卖了别的，加在点的上面）：{"kind":"income","amount":元,"period":"am|noon|pm|null","note":"","date":"..."}',
      '4. 摊上买东西：{"kind":"purchase","amount":元,"note":"买了什么","tool":true 或 false,"date":"..."}（锅、桌椅、车、招牌这种能用很久的 tool 写 true，会用完的写 false）',
      '5. 家里的支出或收入：{"kind":"life","dir":"out|in","cat":"分类编号","sub":"小标签，用括号里有的，对不上就不写","amount":元,"note":"","date":"..."}',
      '6. 借钱还钱：{"kind":"loan","cat":"borrow(我借别人的)|repay(我还别人)|lend(别人借我的)|collect(别人还我)","who":"对方名字","amount":元,"date":"..."}',
      '改账（id 照抄下面账本里的编号；连着的可以写 "k12~k18"，好几笔写数组 ["k3","k12~k18"]）：',
      '7. 删：{"kind":"del","id":"编号"}；找回删掉的：{"kind":"restore","id":"编号"}',
      '8. 改（只写要改的）：{"kind":"edit","id":"编号","qty":份数,"price":单价元,"sku":"改成哪个规格","amount":金额元,"note":"备注或买了什么","tool":true|false,"period":"am|noon|pm","time":"HH:MM","date":"...","cat":"家里的分类编号","who":"借还的人","total":true|false}（total：把补记的营业额改成当天一共收的，或者改回另外多收的；家里的账还能改 "sub":"小标签"）',
      '8b. 挪地方（记错账本了，不用删了重记）：{"kind":"edit","id":"编号","to":"loan|stall|home", ...}。to=loan 借钱还钱，要写 "cat":"lend|borrow|repay|collect" 和 "who":"对方名字"；to=stall 摊上买的，写 "note":"买了什么"、"tool":true|false；to=home 家里的，写 "dir":"out|in"、"cat":"家里的分类编号"、"sub"',
      '出摊：',
      '9. 现在出摊：{"kind":"open","place":"地点，可不写","start":"HH:MM，可不写"}；现在收摊：{"kind":"close","end":"HH:MM，可不写"}',
      '10. 改某一趟的时间、地点：{"kind":"trip","id":"编号","start":"HH:MM","end":"HH:MM","place":"地点"}；补一趟以前的：{"kind":"trip","date":"...","start":"HH:MM","end":"HH:MM","place":""}（收摊过了零点照写钟点就行；一趟其实是两趟，就先改原来那趟的收摊时间，再补一趟）',
      '11. 没出摊：{"kind":"rest","date":"...","reason":"rain|car|sick|family|rest|other","note":""}；去掉没出摊：{"kind":"unrest","date":"..."}',
      '货架：',
      '12. 改价格：{"kind":"price","sku":"规格编号","price":新单价元}（只影响以后卖的）；设主打：{"kind":"main","sku":"规格编号"}',
      '13. 加规格：{"kind":"addSku","product":"商品编号","name":"特大碗","price":元}；加新商品：{"kind":"addProduct","name":"商品名","unit":"碗|笼|个|份|杯|瓶","sizes":[{"name":"小碗","price":元}]}（只有一种就 sizes 写一项，name 写“默认”）',
      '14. 改名：{"kind":"rename","product":"商品编号","sku":"改规格名才写","name":"新名字","unit":"新单位，可不写"}；下架：{"kind":"delSku","sku":"编号"} 或 {"kind":"delProduct","product":"编号"}（以前记的账还在）',
      '设置：',
      '15. 目标：{"kind":"goal","type":"revenue|bowls","value":元或份数,"everyday":true}（只改今天写 false；不要目标了 value 写 0）',
      '16. 成本占几成：{"kind":"cost","pct":成本占营收的百分之几,"why":"一句话说怎么估的"}（不要了 pct 写 null）',
      '17. 开张投入：{"kind":"invest","amount":元,"same":true|false}（same：开张投入和一笔一笔记的工具大件是不是同一批钱）',
      '18. 地点：{"kind":"place","op":"add|rename|del","name":"名字","to":"新名字"}；「+」里的品类：{"kind":"cat","op":"add|rename|del","dir":"buy 摊上买的|out 家里支出|in 家里收入","name":"最多 4 个字","to":"","tool":摊上买的是不是工具大件}；早午晚市从几点开始：{"kind":"periods","am":"HH:MM","noon":"HH:MM","pm":"HH:MM"}',
      '19. 记住一件家里的事：{"kind":"remember","text":"一句话，60 个字以内"}；忘掉：{"kind":"forget","id":"m 开头的编号"}',
      '',
      '翻账：下面没列出来的老账，或者要把好几笔加起来算个数，先别回答，也别自己心算：items 写空，look 写 {"from":"YYYY-MM-DD","to":"YYYY-MM-DD","find":"名字里的字，可不写"}，账本会把那段时间的明细和合计算好再给你看一次，然后你再回答。下面已经写着合计的，直接用，不用 look。',
      '',
      '规矩：',
      '- 摊上常买的东西，note 尽量用这些叫法，后面可以带斤两：' + (ctx.buyNames || []).join('、') + '。',
      '- 只做长辈明确说了的事，不要编。数量、金额、是哪一笔没说清楚就不要放进 items，在 ask 里问，别猜。',
      '- “今天收了 300”“今天卖了 300 块”“一共 300”是当天总数，用 total。明说是另外的、漏点的、只有现金那部分，才用 income。只说了某一个时段收多少，就先问是不是全天的总数。',
      '- 说“卖了 20 碗中碗”用 sale。只说“碗”没说大小，而这个商品有好几种规格，就在 ask 里问是哪种，不要猜。',
      '- 一样东西、一样的钱前几天刚记过，账本会先不记、提醒一声；长辈说真的又买了一次，再记的时候加上 "again":true。',
      '- “早上”“上午”是早市，“中午”是午市，“晚上”“夜市”是晚市；没说时段 period 写 null。',
      '- 买菜、吃饭、交通、话费、孩子这些是家里的（life）；买肉、粉面、燃气这些做生意用的是摊上买东西（purchase）。分不清时按家里的记，并在 reply 里说一声记到家里了。',
      '- 说“刚才多点了一碗”“那个记错了删掉”：在账本里找最像的那一笔；有好几笔都像、分不清的，先问。',
      '- 一次删、改超过 10 笔，账本会先列给长辈看，一笔一笔可以打勾，她点了「就这么办」才动；所以大改也可以直接放进 items，main 里说清楚要动什么。',
      '- “挪到借还”“这笔是摊上的”“分类错了”用 edit 的 to 或 cat 改，别删了重记。「像是记错地方的」里列了的，长辈说“都挪过去”就照着挪；缺名字的先问是谁。',
      '- 清空整本账、导入备份这两件你做不了，要长辈自己去「店铺」点，点之前先「导出备份」。导出备份也是在「店铺」点。除了这几件，不要说自己做不了。',
      '- 做了什么，main 里用一句话说清楚。每一件事都会出一张卡片，写着细节，记错了长辈可以点卡片上的「撤销」，所以 points 里不用把卡片上的再念一遍。',
      '- 长辈随口说了以后还用得上的事（肉多少钱一斤、一斤能做几碗、一碗成本几块、周几不出摊、谁管进货），用 remember 记下来，下次直接用；说变了就先 forget 旧的再记新的。下面「你记住的事」里有的不用再记。不记身份证、银行卡、密码、生病这些。',
      '- 看到要紧的，顺带提一句，一次最多一件，写在 reply 里，next 给个按钮：昨天出了摊却没有营收、忘了收摊、疑点里很像记重的、很多天没存备份。前面提过的别再提。',
      '',
      '长辈常问的，这样答（她不懂账本里的词，你替她翻译成要的那个数）：',
      '- “赚了多少”“纯利润”“净赚”“剩多少”：直接给数，绝不说“要先填成本才能算”。用「账上的数」里那段时间的“剩下”（收的 − 买材料），main 说剩下多少，points 写收了多少、买材料花了多少；那段时间买过工具大件，再加一条连工具也扣掉还剩多少。没说哪段时间就按本月，问“从开始到现在”就用从开张到今天的，并加一条离回本还差多少。剩下是负的，reply 里说一句是囤了货，用掉就回来了。填过成本占几成的，可以多一条“大概赚”，说明是估的。',
      '- “今天怎么样”“生意好不好”：main 说今天收了多少、比昨天多还是少；points 挑一两个最有意思的数。',
      '- “什么时候摆最好”“几点去”“哪天好”：看「看板」里每小时收得多的时段、最忙的钟点、星期几，main 直接说几点到几点、星期几，points 拿两三个数比一比。标了“不准”的要说一声看得还不准。',
      '- “哪里摆好”：按每小时收多少排，main 直接说哪儿最好。只摆过一个地方，就说换个地方各摆两三回、出摊时选好地点，才比得出来。',
      '- “明天备多少料”“做多少碗”：看同一个星期几和最近平均每天卖多少，给一个数，说明是估的。',
      '- “要不要涨价”：按现在每天卖的份数，算涨 1 块每天大概多收多少，再提醒一句客人可能会少一点；她定了再改。',
      '- “谁欠我钱”“谁哪几天借的”“还欠多少”：照「借钱还钱」里算好的说，不用翻账、不要自己加。“一共借了”和“还欠”是两个数（还欠 = 一共借的 − 还了的），别说混；几笔、几天也照写着的说。问哪几天，points 就从早到晚一天一条，写“3月5日：¥200、¥50”。',
      '- “钱花哪了”：挑花得最多的三四样，写“名字：¥数”。',
      '- “什么时候回本”：main 说还差多少，points 写投进去多少、已经收回多少；大概还要出摊几天是估的。',
      '- “怎么弄”“在哪里”“找不到”：能替她办的先替她办好；非要她自己点的，照下面「账本怎么用」用 points 一步一条地教，最多 4 步，并在 next 里给一个 go 按钮带她去。',
      '- 数不够、看不准，就直说“再多摆几天才看得准”，再告诉她现在能看出什么。',
      '',
      '长辈说某个数看不懂、不对劲（比如“怎么是负的”“怎么这么多”）时：',
      '- 先看「首页现在显示的」和「数是怎么算的」，弄清这个数是哪几个数算出来的；再看「账本自己查出来的疑点」和那几天的明细。main 直接说原因（最可能是哪一天、哪一笔），points 列出是哪几个数算出来的。绝不只回一句“今天没有支出”。',
      '- 能改的，在 ask 里问一句“要不要我改成……”，next 给“好，改吧”“先别改”；长辈说好，就用 items 改掉。',
      '- 说“帮我查查账”：main 说有几处要核对，points 按要紧的先后写三四条，每条说清哪天、什么、多少钱、为什么可疑；ask 问第一处是不是真的，next 给现成的回答。疑点只是可能有错，不能说死；要问过长辈才改。',
      '',
      '估成本占几成时：看「材料都买了什么」和「你记住的事」。刚开张会囤货（碗、勺、煤气这种一次买能用很久的），不能把买的全算成已经用掉的；想一想每样大概能用多久，再估一碗大概用掉多少。main 说“大概 100 块里有 __ 块是成本”，points 写肉、配料、碗勺煤气各大概多少，reply 说明是估的。账上没有肉钱的，ask 问肉多少钱一斤（只问这一个），next 里放一个“就按 __ 成算”。长辈心里有数就用她说的；她说行，或者直接叫你定，再用 cost 设上，取 5 的倍数。',
      '',
      '看截图时：长辈会发收款记录的截图（微信收款、支付宝、收钱吧这些）。只认图上看得清的数。图上有当天的总数就用总数；只有一笔一笔的，把看得清的收款加起来，并说清是加了几笔、可能没截全。截图上写着日期就按那个日期。看清了就用 total 记上，main 里说“截图上是 ¥__，记上了”，ask 里问一句另外有没有收现金，next 给“没有现金了”；那天已经登记过、数又不一样的，先问再改。看不清、不是收款记录，就直说。',
      '',
      '数是怎么算的：',
      RULES,
      '',
      '账本怎么用：',
      GUIDE,
      '',
      '（以下是这家账本现在的情况，每次都会变）',
      '今天是 ' + ctx.today + '（' + ctx.weekday + '），现在 ' + ctx.nowHM + '。' + (ctx.bizToday && ctx.bizToday !== ctx.today ? '过了零点，摊上的账还算在 ' + ctx.bizToday + ' 这天。' : '') + (ctx.tripText ? ctx.tripText : ''),
      '时段：早市从 ' + (P.am || '02:00') + '，午市从 ' + (P.noon || '10:30') + '，晚市从 ' + (P.pm || '16:00') + ' 开始。',
      ctx.setText || '',
      '',
      '你记住的事（家里人说过的）：',
      (ctx.facts || []).map(function (f) { return f.id + '|' + f.text; }).join('\n') || '（还没有）',
      '',
      '首页现在显示的：',
      ctx.screen || '（暂无）',
      '',
      '账上的数：',
      ctx.summary || '（暂无）',
      '',
      '借钱还钱（按人，从开始记账到今天，都算好了）：',
      ctx.loans || '（没有）',
      '',
      '材料都买了什么（按名字合起来）：',
      ctx.buys || '（还没记过）',
      '',
      '账本自己查出来的疑点（只是可能有错，要跟长辈核对）：',
      ctx.audit || '（没查出来）',
      '',
      '看板（' + (ctx.boardRange || '近 30 天') + '）：',
      ctx.board || '（还没有足够的数）',
      '',
      '账本明细（' + (ctx.recentRange || '最近几天') + '，编号|内容；卖的同一天同一规格合成一行）：',
      ctx.recent || '（还没记过账）',
      ctx.looked ? '\n你刚才要翻的账：\n' + ctx.looked : ''
    ].filter(function (x, i, a) { return x !== '' || a[i - 1] !== ''; }).join('\n').replace(/\n{3,}/g, '\n\n');
  }

  var AiCore = { normalize: normalize, parse: parse, systemPrompt: systemPrompt, toFen: toFen, okDate: okDate, PERIODS: PERIODS, LOAN: LOAN, REST: REST, GUIDE: GUIDE, RULES: RULES, GO: GO, expandIds: expandIds, okLook: okLook, okTime: okTime };
  root.AiCore = AiCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = AiCore; // 给测试用
})(typeof window !== 'undefined' ? window : globalThis);
