/*
 * ai-core.js —— AI 记账的“规矩”：给 DeepSeek 的说明书（提示词），以及把它回的话检查一遍、整理成账本能记的样子。
 * 这里不碰页面、不联网，所以能用 node --test 测。联网和聊天界面在 ai.js。
 *
 * AI 只负责“听懂”；记不记、记成什么样，由这里严格把关：
 *   - 规格、分类只能是账本里有的；对不上的不记，告诉用户
 *   - 金额必须大于 0、不超过 1000 万；份数是 1~9999 的整数
 *   - 日期不能是以后，也不能早于一年前；没说就是今天
 */
(function (root) {
  'use strict';

  var MAX_FEN = 1000000000;          // 1000 万元
  var PERIODS = { am: '早市', noon: '午市', pm: '晚市' };
  var LOAN = { borrow: '我借了别人的钱', repay: '我还了别人的钱', lend: '别人借了我的钱', collect: '别人还了我的钱' };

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
  function okPeriod(v) { return PERIODS[v] ? v : null; }
  function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max || 40) : ''; }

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
   * 返回 { reply, ask, items: [...], skipped: ['为什么没记'] }
   */
  function normalize(obj, ctx) {
    var out = { reply: '', ask: '', items: [], skipped: [] };
    if (!obj || typeof obj !== 'object') { out.skipped.push('没看懂 AI 回的内容'); return out; }
    out.reply = str(obj.reply, 120);
    out.ask = str(obj.ask, 120);
    var list = Array.isArray(obj.items) ? obj.items.slice(0, 20) : [];
    var outCats = {}, inCats = {}, buyCats = {}, prodIds = {};
    ctx.lifeOut.forEach(function (c) { outCats[c[0]] = c[1]; });
    ctx.lifeIn.forEach(function (c) { inCats[c[0]] = c[1]; });
    ctx.purchaseCats.forEach(function (c) { buyCats[c[0]] = c[1]; });
    ctx.products.forEach(function (p) { prodIds[p.id] = p; });

    list.forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var kind = it.kind, date = okDate(it.date, ctx.today), note = str(it.note, 40);
      if (kind === 'sale') {
        var f = findSku(ctx, it), qty = Number(it.qty);
        if (!f) { out.skipped.push('没找到「' + (str(it.name, 20) || str(it.sku, 20) || '这个商品') + '」，先去「店铺」加上'); return; }
        if (!(qty >= 1 && qty <= 9999 && Math.floor(qty) === qty)) { out.skipped.push(f.p.name + '的份数不对'); return; }
        out.items.push({ kind: 'sale', productId: f.p.id, productName: f.p.name, unit: f.p.unit || '份', skuId: f.s.id, skuName: f.s.name,
          qty: qty, priceFen: f.s.priceFen, date: date, period: okPeriod(it.period) });
        return;
      }
      var fen = toFen(it.amount);
      if (kind === 'income' || kind === 'purchase' || kind === 'life' || kind === 'loan') {
        if (isNaN(fen)) { out.skipped.push((note || '有一笔') + '的金额不对，没记'); return; }
      }
      if (kind === 'income') {
        out.items.push({ kind: 'income', amountFen: fen, date: date, period: okPeriod(it.period), note: note });
      } else if (kind === 'purchase') {
        var cat = buyCats[it.cat] ? it.cat : 'other';
        if (cat === 'other' && !note) note = str(it.name, 20) || '其他';
        var pid = it.product === 'once' ? '__once' : (prodIds[it.product] ? it.product : '');
        out.items.push({ kind: 'purchase', cat: cat, amountFen: fen, note: note, product: pid, date: date });
      } else if (kind === 'life') {
        var dir = it.dir === 'in' ? 'in' : 'out', cats = dir === 'in' ? inCats : outCats;
        out.items.push({ kind: 'life', dir: dir, cat: cats[it.cat] ? it.cat : 'other', amountFen: fen, note: note, date: date });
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

  /** AI 回的文字 → JSON（偶尔会包一层 ```json``` 或多说几句） */
  function parse(text) {
    if (typeof text !== 'string') return null;
    try { return JSON.parse(text); } catch (e) { /* 再试试找大括号 */ }
    var a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { return null; }
  }

  /** 给 DeepSeek 的说明书 */
  function systemPrompt(ctx) {
    var prods = ctx.products.map(function (p) {
      return '- ' + p.name + '（单位：' + (p.unit || '份') + '）：' + p.skus.map(function (s) {
        return (s.name && s.name !== '默认' ? s.name : p.name) + ' ' + yuanText(s.priceFen) + ' [sku=' + s.id + ']';
      }).join('，') + ' [product=' + p.id + ']';
    }).join('\n');
    function cats(list) { return list.map(function (c) { return c[1] + '=' + c[0]; }).join('，'); }
    var P = ctx.periods || {};
    return [
      '你是「摆摊账本」里的记账小助手。这家人摆摊卖福鼎肉片这类小吃，也用这个账本记家里的开销。',
      '用户会用大白话（常常是语音转的字，可能有错别字）说要记的账，或者问账上的数。你要把话拆成一笔一笔的账，只回一个 JSON 对象，不要回别的。',
      '',
      '今天是 ' + ctx.today + '（' + ctx.weekday + '），现在 ' + ctx.nowHM + '。',
      '时段：早市从 ' + (P.am || '02:00') + '，午市从 ' + (P.noon || '10:30') + '，晚市从 ' + (P.pm || '16:00') + ' 开始。',
      '',
      '摊上卖的东西（sku 是规格编号，记卖货时必须用这里的编号）：',
      prods || '（还没有商品）',
      '',
      '摊上进货的分类（cat 用等号后面的编号）：' + cats(ctx.purchaseCats),
      '家里支出的分类：' + cats(ctx.lifeOut),
      '家里收入的分类：' + cats(ctx.lifeIn),
      '',
      'JSON 格式：',
      '{"reply":"一两句话回用户","ask":"拿不准要问的话，没有就空字符串","items":[ ...每一笔... ]}',
      '每一笔是下面五种之一（date 是 YYYY-MM-DD，没说就是今天；“昨天”“前天”“周一”要换算成日期）：',
      '1. 摊上卖货：{"kind":"sale","sku":"规格编号","qty":份数,"period":"am|noon|pm|null","date":"..."}',
      '2. 摊上营业额（只说了收了多少钱、没说卖了几份）：{"kind":"income","amount":元,"period":"am|noon|pm|null","note":"","date":"..."}',
      '3. 摊上进货花钱（肉、粉、燃气、调料、打包盒、做摊子用的东西）：{"kind":"purchase","cat":"分类编号","amount":元,"note":"买了什么","product":"商品编号；不确定写空字符串；摊车广告这类一次性的写 once","date":"..."}',
      '4. 家里的支出或收入：{"kind":"life","dir":"out|in","cat":"分类编号","amount":元,"note":"","date":"..."}',
      '5. 借钱还钱：{"kind":"loan","cat":"borrow(我借别人的)|repay(我还别人)|lend(别人借我的)|collect(别人还我)","who":"对方名字","amount":元,"date":"..."}',
      '',
      '规矩：',
      '- 只记用户明确说了的，不要编。数量、金额没说清楚就不要放进 items，在 ask 里问。',
      '- “早上”“上午”是早市，“中午”是午市，“晚上”“夜市”是晚市；没说时段 period 写 null。',
      '- 买菜、吃饭、交通、话费、孩子这些是家里的（life）；买肉、粉面、燃气这些做生意用的是摊上进货（purchase）。分不清时按家里的记，并在 reply 里说一声。',
      '- 用户说的是“收了 300 块”“卖了 300 块钱”这种总钱数，用 income；说“卖了 20 碗中碗”用 sale。只说“碗”没说大小，而这个商品有好几种规格，就在 ask 里问是哪种，不要猜。',
      '- 用户要改、要删前面记过的账：items 留空，reply 告诉他点记账卡片上的「改」或「删」。',
      '- 用户问账上的数（今天赚了多少等），用下面「账上的数」回答，items 留空。没有的数就说不知道，不要编。',
      '- reply 像家里人说话：口语、简短、实在，可以夸一句或提醒一句，不超过 40 个字，不用表情符号。',
      '',
      '账上的数：',
      ctx.summary || '（暂无）'
    ].join('\n');
  }

  var AiCore = { normalize: normalize, parse: parse, systemPrompt: systemPrompt, toFen: toFen, okDate: okDate, PERIODS: PERIODS, LOAN: LOAN };
  root.AiCore = AiCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = AiCore; // 给测试用
})(typeof window !== 'undefined' ? window : globalThis);
